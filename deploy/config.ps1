# Azure resource names for threejs-mcp. Dot-source this from the other scripts:
#   . "$PSScriptRoot/config.ps1"
# Nothing here is secret: the server uses anonymous auth and needs no secrets.
# Adapted from the keepsong-mcp deploy scripts (ElevenLabs-music-mcp/deploy).

$Deploy = @{
    Subscription   = "083988ac-0bc4-4fde-9006-b0d10c9d3b5c"   # gametolearn Subscription
    Location       = "eastus"                                 # same region as the registry
    ResourceGroup  = "microsoft-agentways"
    LogWorkspace   = "microsoft-agentways-logs"               # Log Analytics, created by first-run.ps1
    Environment    = "microsoft-agentways-env"                # Container Apps environment (Consumption)
    App            = "threejs-mcp"
    Registry       = "gtlcr"                                  # existing registry (resource group ContainerServices)
    RegistryServer = "gtlcr.azurecr.io"
    Image          = "threejs-mcp"
    SourceDir      = "mcp-server"                             # Dockerfile and build context, relative to the repo root
    Cpu            = "0.25"
    Memory         = "0.5Gi"
    Port           = 3001                                     # main.ts reads PORT; the image sets it too
}

# The Azure CLI on Windows streams ACR build logs through a cp1252 console and crashes on
# Vite's check-mark "built" line (UnicodeEncodeError), abandoning the log stream mid-build.
# UTF-8 mode fixes it.
$env:PYTHONUTF8 = "1"
$env:PYTHONIOENCODING = "utf-8"
# az writes progress and warnings to stderr; never let those become terminating errors.
$PSNativeCommandUseErrorActionPreference = $false

function Use-DeploySubscription {
    az account set --subscription $Deploy.Subscription | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "az account set failed - run 'az login' first." }
}

function Install-ContainerAppExtension {
    # `az containerapp` lives in an extension. Without it the CLI prompts to install it on
    # first use, which fails in a non-interactive run.
    az extension add --name containerapp --upgrade --yes 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "az extension add --name containerapp failed." }
}

function Get-GitSha {
    $sha = (git rev-parse --short=12 HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or -not $sha) { throw "Not a git checkout." }
    return $sha
}

function Get-AppFqdn {
    return (az containerapp show -g $Deploy.ResourceGroup -n $Deploy.App --query "properties.configuration.ingress.fqdn" -o tsv).Trim()
}

<#
    Export the server folder to a temp build context and build from there. `az acr build` walks
    the whole source tree before applying .dockerignore, and node_modules on Windows contains
    paths longer than MAX_PATH, which makes the upload fail. Tracked files under
    $Deploy.SourceDir only, with that prefix stripped so the Dockerfile sits at the context
    root. -IncludeUncommitted adds untracked-but-not-ignored files (e.g. before the first
    commit of a new file, or with deploy.ps1 -Force).
#>
function New-BuildContext {
    param([switch]$IncludeUncommitted)
    # Not under the user profile: az.cmd is a batch file and breaks on paths with
    # parentheses or spaces (e.g. C:\Users\Name(org)\...). The repo's parent folder is safe.
    $root = if ($env:THREEJS_BUILD_ROOT) { $env:THREEJS_BUILD_ROOT } else { Resolve-Path "$PSScriptRoot/../.." }
    $ctx = Join-Path $root "threejs-mcp-build-$([guid]::NewGuid().ToString('n'))"
    if ($ctx -match '[()\s]') { throw "Build context path '$ctx' contains parentheses or spaces; set THREEJS_BUILD_ROOT to a plain path (e.g. C:\build)." }
    New-Item -ItemType Directory -Path $ctx | Out-Null
    $src = $Deploy.SourceDir.TrimEnd('/', '\')
    $files = if ($IncludeUncommitted) { git ls-files -co --exclude-standard -- $src } else { git ls-files -- $src }
    foreach ($rel in $files) {
        $inside = $rel.Substring($src.Length + 1)   # "mcp-server/src/x.ts" -> "src/x.ts"
        $dest = Join-Path $ctx $inside
        $dir = Split-Path $dest -Parent
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
        Copy-Item -LiteralPath $rel -Destination $dest
    }
    if (-not (Test-Path (Join-Path $ctx "Dockerfile"))) {
        throw "No Dockerfile in $src. Is it tracked by git? (first-run.ps1 and deploy.ps1 -Force include untracked files.)"
    }
    return $ctx
}

function Invoke-AcrBuild {
    param([string]$Tag, [switch]$IncludeUncommitted)
    $ctx = New-BuildContext -IncludeUncommitted:$IncludeUncommitted
    try {
        Write-Host "==> Building $($Deploy.RegistryServer)/$($Deploy.Image):$Tag in ACR (cloud build from $ctx)"
        # `az acr build --file` is read relative to the current directory, not the context
        # (the CLI adds it to the upload separately), so pass its full path.
        $dockerfile = Join-Path $ctx "Dockerfile"
        # Tee the stream so we can pick up the run id ("Queued a build with ID: xyz").
        $output = az acr build --registry $Deploy.Registry --image "$($Deploy.Image):$Tag" --file $dockerfile $ctx 2>&1 | ForEach-Object { Write-Host $_; "$_" }
        $exit = $LASTEXITCODE
        $queued = $output | Select-String -Pattern "Queued a build with ID:\s*(\S+)" | Select-Object -First 1
        $runId = if ($queued) { $queued.Matches[0].Groups[1].Value } else { $null }
        if (-not $runId) { throw "az acr build did not start a run (see the output above)." }
        if ($exit -ne 0) {
            # The CLI's log stream can die (console encoding) while the build carries on in
            # ACR, so the exit code alone isn't the verdict - follow THIS run to its end.
            Write-Host "==> Log stream ended early; following run $runId in ACR"
            do {
                Start-Sleep -Seconds 10
                $status = (az acr task show-run -r $Deploy.Registry --run-id $runId --query status -o tsv).Trim()
                Write-Host "   run ${runId}: $status"
            } while ($status -in @("Queued", "Running", "Started"))
            if ($status -ne "Succeeded") {
                throw "ACR build run $runId ended with status $status. Logs: az acr task logs -r $($Deploy.Registry) --run-id $runId"
            }
        }
        # Belt and braces: the tag must exist before anything tries to pull it.
        az acr repository show -n $Deploy.Registry --image "$($Deploy.Image):$Tag" --query digest -o tsv | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Image $($Deploy.Image):$Tag is not in the registry after the build." }
    } finally {
        Remove-Item -LiteralPath $ctx -Recurse -Force -ErrorAction SilentlyContinue
    }
}
