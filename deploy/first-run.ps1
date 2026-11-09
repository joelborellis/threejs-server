<#
.SYNOPSIS
    One-time creation of the threejs-mcp Container App in a new resource group.

.DESCRIPTION
    Creates the resource group, a Log Analytics workspace and a Consumption Container Apps
    environment, builds the image in ACR (no local Docker), creates the app (external ingress
    on 3001, one replica, system-assigned identity), grants the identity AcrPull and switches
    the image pull to it. Idempotent enough to re-run: existing resources are updated, not
    duplicated.

    The server uses anonymous auth, so there are no secrets to set.

.EXAMPLE
    pwsh deploy/first-run.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
. "$PSScriptRoot/config.ps1"
Set-Location (Resolve-Path "$PSScriptRoot/..")

Use-DeploySubscription
Install-ContainerAppExtension
$sha = Get-GitSha
$image = "$($Deploy.RegistryServer)/$($Deploy.Image):$sha"

Write-Host "==> Resource group $($Deploy.ResourceGroup) in $($Deploy.Location)"
az group create --name $Deploy.ResourceGroup --location $Deploy.Location | Out-Null
if ($LASTEXITCODE -ne 0) { throw "az group create failed." }

Write-Host "==> Log Analytics workspace $($Deploy.LogWorkspace)"
az monitor log-analytics workspace create -g $Deploy.ResourceGroup -n $Deploy.LogWorkspace -l $Deploy.Location | Out-Null
if ($LASTEXITCODE -ne 0) { throw "az monitor log-analytics workspace create failed." }
$workspaceId = (az monitor log-analytics workspace show -g $Deploy.ResourceGroup -n $Deploy.LogWorkspace --query customerId -o tsv).Trim()
$workspaceKey = (az monitor log-analytics workspace get-shared-keys -g $Deploy.ResourceGroup -n $Deploy.LogWorkspace --query primarySharedKey -o tsv).Trim()
if (-not $workspaceId -or -not $workspaceKey) { throw "Could not read the Log Analytics workspace id or key." }

Write-Host "==> Container Apps environment $($Deploy.Environment)"
$envState = az containerapp env show -g $Deploy.ResourceGroup -n $Deploy.Environment --query properties.provisioningState -o tsv 2>$null
if ($envState -and $envState.Trim() -eq "Succeeded") {
    Write-Host "   exists"
} else {
    az containerapp env create -g $Deploy.ResourceGroup -n $Deploy.Environment -l $Deploy.Location `
        --logs-workspace-id $workspaceId --logs-workspace-key $workspaceKey | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "az containerapp env create failed." }
}

# Uncommitted files are included here so the first run works before the deploy files are committed.
Invoke-AcrBuild -Tag $sha -IncludeUncommitted

$state = az containerapp show -g $Deploy.ResourceGroup -n $Deploy.App --query "properties.provisioningState" -o tsv 2>$null
if ($state -and $state.Trim() -eq "Failed") {
    # A failed create (e.g. image missing) leaves an app with no ingress; start over.
    Write-Host "==> Removing previous failed container app before recreating it"
    az containerapp delete -g $Deploy.ResourceGroup -n $Deploy.App --yes | Out-Null
    $state = $null
}
if (-not $state) {
    Write-Host "==> Creating container app $($Deploy.App)"
    # Admin credentials for the very first pull; switched to the managed identity below
    # once AcrPull is granted (the identity doesn't exist until the app does).
    $acrUser = (az acr credential show -n $Deploy.Registry --query username -o tsv).Trim()
    $acrPass = (az acr credential show -n $Deploy.Registry --query "passwords[0].value" -o tsv).Trim()
    az containerapp create `
        --name $Deploy.App `
        --resource-group $Deploy.ResourceGroup `
        --environment $Deploy.Environment `
        --image $image `
        --target-port $Deploy.Port `
        --ingress external `
        --min-replicas 1 --max-replicas 1 `
        --cpu $Deploy.Cpu --memory $Deploy.Memory `
        --system-assigned `
        --registry-server $Deploy.RegistryServer `
        --registry-username $acrUser --registry-password $acrPass `
        --env-vars "NODE_ENV=production" "PORT=$($Deploy.Port)" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "az containerapp create failed." }
} else {
    Write-Host "==> Container app exists; updating image to $image"
    az containerapp update -g $Deploy.ResourceGroup -n $Deploy.App --image $image | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "az containerapp update failed." }
}

Write-Host "==> Granting the app's managed identity AcrPull on $($Deploy.Registry)"
$principalId = (az containerapp show -g $Deploy.ResourceGroup -n $Deploy.App --query identity.principalId -o tsv).Trim()
$acrId = (az acr show -n $Deploy.Registry --query id -o tsv).Trim()
# A brand-new identity can take a moment to show up in Entra; retry the assignment briefly.
$granted = $false
for ($i = 0; $i -lt 6 -and -not $granted; $i++) {
    az role assignment create --assignee-object-id $principalId --assignee-principal-type ServicePrincipal `
        --role "AcrPull" --scope $acrId 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) {
        $granted = $true
    } else {
        Write-Host "   identity not visible yet, retrying"
        Start-Sleep -Seconds 10
    }
}
if (-not $granted) { throw "az role assignment create (AcrPull) failed." }
# Pull with the identity from now on (no stored registry password).
az containerapp registry set -g $Deploy.ResourceGroup -n $Deploy.App `
    --server $Deploy.RegistryServer --identity system | Out-Null
if ($LASTEXITCODE -ne 0) { throw "az containerapp registry set failed." }

$fqdn = Get-AppFqdn
Write-Host ""
Write-Host "Done. MCP URL:  https://$fqdn/mcp"
Write-Host "Health:         https://$fqdn/health"
Write-Host "Logs:           az containerapp logs show -g $($Deploy.ResourceGroup) -n $($Deploy.App) --follow"
Write-Host ""
Write-Host "Next: point the agent at it (MCP_SERVER_URL in env/.env.dev and the url in .vscode/mcp.json), then provision again."
