# Three.js Scene Builder — MCP server + Microsoft 365 Copilot agent

A Microsoft 365 Copilot declarative agent that builds interactive 3D scenes. Copilot writes Three.js
code, and the [Three.js MCP App](mcp-server/README.md) renders it as a card in the chat that you can
orbit, zoom and open full screen.

The layout follows Microsoft's MCP Apps samples: the Agents Toolkit project at the root, the MCP
server in a subfolder.

| Path | What it is |
|---|---|
| `mcp-server/` | The MCP server and its widget: `show_threejs_scene` and `learn_threejs` tools, plus the `ui://threejs/mcp-app.html` card. Based on the `threejs-server` example from `modelcontextprotocol/ext-apps`. |
| `appPackage/` | The agent: `declarativeAgent.json`, `instruction.txt` (how the agent writes scenes), `ai-plugin.json` (the MCP server runtime, anonymous auth), `manifest.json`, icons |
| `env/.env.dev` | `MCP_SERVER_URL`: the dev tunnel URL the agent calls. Provision fills in the app IDs |
| `m365agents.yml` | Agents Toolkit lifecycle (provision, publish) |
| `.vscode/` | "Preview in Copilot" launch configs, and `mcp.json` for the toolkit |
| `deploy/` | Azure Container Apps deployment: `first-run.ps1` creates the app once, `deploy.ps1` ships the current commit; `config.ps1` holds the resource names |

Auth is **None** (anonymous), which Microsoft supports for development. Add Entra SSO before
sharing it more widely; the Keepsong MCP server has a working example.

## Prerequisites

- Node 20 or later, and [Bun](https://bun.sh), which the server's build and serve scripts use
- [Dev tunnels CLI](https://learn.microsoft.com/azure/developer/dev-tunnels/get-started), signed in
  with `devtunnel user login`
- VS Code with Microsoft 365 Agents Toolkit 6.12 or later, signed in to a Microsoft 365 tenant with
  Copilot and custom app upload
- Azure CLI, signed in with `az login`, only to deploy the server to Azure Container Apps (see below)

## Run it

1. **Create the tunnel (once).** It's persistent, so the URL stays the same between sessions:

   ```powershell
   devtunnel create threejs-copilot -a        # -a: anonymous access, the agent uses no auth
   devtunnel port create threejs-copilot -p 3001
   ```

2. **Each session, start the server and host the tunnel** (two terminals):

   ```powershell
   cd mcp-server; npm install; npm run start:copilot     # production build + serve on :3001
   devtunnel host threejs-copilot
   ```

   `start:copilot` builds the minified widget (about 1.4 MB). `npm run start:http` builds an
   unminified development version (about 12 MB), which is fine for basic-host but too heavy for
   Copilot.

3. **Check the URL.** `devtunnel host` prints `https://<tunnel-id>-3001.<region>.devtunnels.ms`. The
   tunnel `threejs-copilot` got the id `r8pjg5cz`, so the MCP URL is
   `https://r8pjg5cz-3001.use2.devtunnels.ms/mcp`, already in `env/.env.dev` (`MCP_SERVER_URL`) and
   `.vscode/mcp.json`. It only changes if the tunnel is deleted or expires (after 30 days unused).
   Then update both files and provision again.

4. **Provision** (first time, and after any change to `appPackage/` or `env/`): Agents Toolkit →
   Lifecycle → **Provision**, environment `dev`.

5. **Try it.** Open https://m365.cloud.microsoft/chat, pick **threejs-copilot dev**, type
   `-developer on` to see tool calls and errors, then try a conversation starter.

## Test without Copilot

basic-host (from `modelcontextprotocol/ext-apps`) connects to `http://localhost:3001/mcp` by
default. Pick `show_threejs_scene` and paste
[mcp-server/test-input-setupscene.json](mcp-server/test-input-setupscene.json) as the input: a cube,
a chrome ball and gold 3D letters you can click and move, with two action buttons. basic-host shows
the context updates the card sends in its model-context panel and logs the messages the buttons
send. [mcp-server/test-input-orbitcontrols.json](mcp-server/test-input-orbitcontrols.json) is the
plain orbit-only scene. To test through the tunnel, start basic-host with
`SERVERS='["https://r8pjg5cz-3001.use2.devtunnels.ms/mcp"]'`.

## Deploy to Azure (Container Apps)

The server can run as the Azure Container App `threejs-mcp` instead of on the laptop behind the
tunnel. The image is built in the cloud by `az acr build` from
[mcp-server/Dockerfile](mcp-server/Dockerfile) (no local Docker), pushed to the `gtlcr` registry
and pulled by the app's managed identity. Resource names live in
[deploy/config.ps1](deploy/config.ps1): resource group `microsoft-agentways` in East US, with its
own Log Analytics workspace and Consumption environment.

```powershell
pwsh deploy/first-run.ps1   # once: resource group, workspace, environment, app, AcrPull role
pwsh deploy/deploy.ps1      # every ship: build <git sha>, update, wait for healthy, print rollback
```

Both scripts print the MCP URL,
`https://threejs-mcp.<environment domain>.eastus.azurecontainerapps.io/mcp`, and `GET /health` on
the same host returns `{"ok":true}`. The app runs exactly one replica (min and max 1): the server
keeps the user's hand-made transforms in process memory, so a second replica or a scale-to-zero
restart would lose them. Auth is still anonymous, as with the tunnel: anyone with the URL can call
the tools.

The agent still points at the tunnel. To switch it, set `MCP_SERVER_URL` in `env/.env.dev` and the
url in `.vscode/mcp.json` to the Azure MCP URL and provision again; after that the tunnel is no
longer needed.

## How the server was adapted for Copilot

Copilot hosts MCP Apps differently from basic-host
([supported capabilities](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/plugin-mcp-apps#supported-mcp-apps-capabilities-in-copilot)):

- **Both tools set `readOnlyHint: true`**, so Copilot doesn't ask the user to confirm each call.
- **The scene code also comes back in the tool result** (`_meta.threejs`), as a fallback for when the
  card doesn't receive the tool input.
- **The code runs without `eval` if it has to.** The card runs it with `new Function`. If the host's
  security policy blocks that, the card runs it from an inline `<script>` instead. The browser console
  logs which way it ran: `[threejs] scene code runs via …`.
- **The fullscreen button shows** even though Copilot doesn't list its display modes. In fullscreen
  the canvas takes the card's height, because Copilot doesn't send size changes.
- **No inner scrollbar** (`overflow: hidden`), because Copilot already scrolls the card.

## What the card adds on top of Three.js

Scene code gets a few globals beyond Three.js itself, so the agent's code stays short and the card
can talk back to Copilot:

- **`setupScene({ scene, camera, renderer, controls, objects: { table, chair, lamp } })`**
  ([mcp-server/src/scene-setup.ts](mcp-server/src/scene-setup.ts)). The named objects become
  clickable. Clicking one shows a selection box and, unless `editable: false`, a TransformControls
  handle (arrows move, rings rotate, boxes scale) with a Move / Rotate / Scale toolbar top-left.
  Clicking empty space deselects, and dragging empty space still orbits the camera. The user's
  transforms survive a fullscreen toggle, which re-runs the code.
- **The card reports back, two ways.** After every drag or selection the card calls
  `updateModelContext` with lines like `chair.position.set(1.20, 0.00, -0.50); …` and the selected
  object's name, and sends the same facts to the server through the hidden `remember_scene_state`
  tool. In the Copilot desktop app the context note reaches the model when it goes on to call a tool
  (click the chair, say "make this red", and only the chair changes) but not reliably when it just
  answers: in the cell scene, "what does this part do?" came back with "I'm not receiving which part
  you selected" although the card showed "Synced with Copilot". So the server also exposes a
  model-visible `get_scene_state` tool that returns the selection, the clickable names and the
  hand-made transforms, and the instructions tell the agent to call it whenever the user refers to
  a part without naming it and no note names the selection. The "Synced with Copilot" pill next to
  the fullscreen button covers both reports ("Partly synced" if one of them failed).
- **The user's arrangement survives re-renders, without trusting the model.** In Copilot the model
  reads the note (ask "where is the chair?" after a drag and it answers with the new spot) but
  regenerates its code with the old position and doesn't fill the tool's `userTransforms` parameter.
  So `show_threejs_scene` merges the server's memory (from `remember_scene_state`) with whatever the
  model passed, puts the result in the tool result's `_meta`, and the card re-applies it by object
  name after the code runs. The server lets go of an object when the model's new code positions it
  differently from the last render (the user asked to move it), or when the model passes
  `chair.reset();`. The memory is one slot per server process, which is fine for a single-user demo
  with anonymous auth; key it per user once there is auth. The tool result text also tells the model
  which transforms were kept, so its reply and later turns stay accurate.
- **Two follow-up buttons.** The tool's `actions` parameter (up to two short requests) renders as
  buttons under the scene. Pressing one calls `sendMessage`, which sends that text as the user's
  next chat message. Microsoft's UX guidelines allow at most two actions at the bottom of a card.
- **Labels.** `setupScene({ …, labels: { nucleus: "Nucleus" } })` pins a crisp HTML caption above
  each part (CSS2DRenderer, drawn after every frame through a hook on `renderer.render`, so it stays
  in step with the scene's own loop). Clicking a label selects the part, which syncs to Copilot like
  any selection, so "what does this do?" works. `labels: true` uses the object names.
- **Camera views and tour.** When the scene passes OrbitControls, the card adds Fit, Front, Top and
  Iso (a 900 ms glide to a framing computed from the registered objects' bounds), an Orbit toggle
  and a Tour that glides through the views and then auto-orbits. A press on the canvas stops the
  tour. The agent writes nothing for this.
- **Playback.** Scene code gets a `clock` global; the first time it reads it, play / pause and a
  speed button (0.25× to 4×) appear bottom-right. The agent is told to drive all motion from it.
- **Keyboard and undo.** W / E / R switch tools, Esc deselects, Shift snaps while dragging (0.5
  units, 15°, 0.25 scale), Ctrl+Z undoes the last drag, and the toolbar has an undo button.
- **`applyStudioLighting(scene, renderer)`** ([mcp-server/src/studio.ts](mcp-server/src/studio.ts))
  renders a neutral studio room into an environment map and turns on ACES tone mapping, so metals,
  glass and glossy materials reflect something. No external files.
- **`makeText("HELLO", { size: 1, color: 0xffc83d })`** returns a mesh of extruded 3D text from a
  bundled typeface (Helvetiker regular and bold, about 130 KB). `TextGeometry` and `fonts` are also
  available.
- **`await loadImage("Nino Farina", { crop: "circle" })`** returns a `THREE.CanvasTexture` of a real
  picture, or `null`. Scene code can't load images itself (the card's iframe runs under the host's
  Content Security Policy, and most sites don't allow cross-origin texture use), so the card calls
  the hidden `fetch_image` tool and the server finds and fetches the picture: a name becomes the lead
  image of its English Wikipedia article (REST summary endpoint), an https URL is fetched directly or
  through the page's `og:image`. Only public https hosts, images up to 1.5 MB, 10 s timeout. The
  bytes come back base64 in `structuredContent` and the card decodes them with `createImageBitmap`,
  which no policy restricts; each picture is its own call, so nothing big rides in the scene's tool
  result (Cowork caps that at 64 KiB). Decoded pictures are cached in the card across re-runs.
  `texture.userData` carries `source`, `page` and `credit` for attribution. The agent is told to use
  it for photos, headshots and posters, with a plain fallback mesh when it returns null.

The headless test in the scratchpad (`make-host.mjs` + `run-tests.ps1`) drives the built card in
Edge under a strict and a permissive CSP and checks all of the above: labels, views, playback,
keyboard, undo, the exact text of the context update, the hidden server call and the message an
action button sends. `memory-check.mjs` exercises the server's memory over HTTP: transforms kept,
dropped and reset, and the selection as `get_scene_state` reports it.
