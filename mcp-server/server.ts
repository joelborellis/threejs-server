/**
 * Three.js MCP Server
 *
 * Provides tools for rendering interactive 3D scenes using Three.js.
 */
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import {
  McpServer,
  type ReadResourceResult,
} from "@modelcontextprotocol/server";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Works both from source (server.ts) and compiled (dist/server.js). Derived
// from import.meta.url rather than import.meta.filename/dirname, which are
// undefined on Node older than 20.11.
const SERVER_FILE = fileURLToPath(import.meta.url);
const DIST_DIR = SERVER_FILE.endsWith(".ts")
  ? path.join(path.dirname(SERVER_FILE), "dist")
  : path.dirname(SERVER_FILE);

// Default code example for the Three.js view
const DEFAULT_THREEJS_CODE = `const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setSize(width, height);
renderer.setClearColor(0x000000, 0); // Transparent background

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0x00ff88 })
);
scene.add(cube);

scene.add(new THREE.DirectionalLight(0xffffff, 1));
scene.add(new THREE.AmbientLight(0x404040));

camera.position.z = 3;

function animate() {
  requestAnimationFrame(animate);
  cube.rotation.x += 0.01;
  cube.rotation.y += 0.01;
  renderer.render(scene, camera);
}
animate();`;

const THREEJS_DOCUMENTATION = `# Three.js view Documentation

## Available Globals
- \`THREE\` - Three.js library (r181)
- \`canvas\` - Pre-created canvas element
- \`width\`, \`height\` - Canvas dimensions in pixels
- \`OrbitControls\` - Interactive camera controls
- \`setupScene\` - Registers the scene with the card: named objects become clickable and editable, labels can be pinned on them, the card adds view buttons, and it tells you what the user changed (see below)
- \`clock\` - A pausable clock for motion: \`clock.getElapsedTime()\` / \`clock.getDelta()\` in seconds. The card shows play / pause / speed buttons when a scene uses it (see below)
- \`applyStudioLighting\` - Image-based reflections and tone mapping in one call (see below)
- \`makeText\`, \`TextGeometry\`, \`fonts\` - 3D text from bundled typefaces (see below)
- \`TransformControls\` - The raw move/rotate/scale handle, for custom setups
- \`EffectComposer\`, \`RenderPass\`, \`UnrealBloomPass\` - Post-processing effects

## Basic Template (Transparent Background)
\`\`\`javascript
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setSize(width, height);
renderer.setClearColor(0x000000, 0); // Transparent - blends with host UI

// Add objects here...

camera.position.z = 5;
renderer.render(scene, camera);
\`\`\`

## Transparent vs Solid Background
- **Transparent (default)**: Use \`alpha: true\` and \`setClearColor(0x000000, 0)\`
- **Solid color**: Use \`setClearColor(0x1a1a2e)\` (omit alpha param)

## Example: Rotating Cube
\`\`\`javascript
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setSize(width, height);
renderer.setClearColor(0x000000, 0);

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0x00ff88 })
);
scene.add(cube);

scene.add(new THREE.DirectionalLight(0xffffff, 1));
scene.add(new THREE.AmbientLight(0x404040));

camera.position.z = 3;

function animate() {
  requestAnimationFrame(animate);
  cube.rotation.x += 0.01;
  cube.rotation.y += 0.01;
  renderer.render(scene, camera);
}
animate();
\`\`\`

## Example: Interactive OrbitControls
\`\`\`javascript
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setSize(width, height);
renderer.setClearColor(0x000000, 0);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

const sphere = new THREE.Mesh(
  new THREE.SphereGeometry(1, 32, 32),
  new THREE.MeshStandardMaterial({ color: 0xff6b6b, roughness: 0.4 })
);
scene.add(sphere);

scene.add(new THREE.DirectionalLight(0xffffff, 1));
scene.add(new THREE.AmbientLight(0x404040));

camera.position.z = 4;

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
\`\`\`

## Studio lighting
\`applyStudioLighting(scene, renderer)\` renders a neutral studio room into an environment map
and sets it as \`scene.environment\`, so metals, glass and glossy materials reflect something.
It also switches the renderer to ACES filmic tone mapping. Call it once, right after creating
the renderer and scene, in every scene. Keep a DirectionalLight for shape and shadows. Use
\`MeshStandardMaterial\` / \`MeshPhysicalMaterial\` with \`metalness\` and \`roughness\` so the
reflections show. Options: \`{ intensity: 1, toneMapping: true }\`.

## 3D text
\`makeText(text, options)\` returns a centered Mesh of extruded text from a bundled typeface
(no font files needed). Options: \`size\` (letter height, default 1), \`depth\` (default size/4),
\`font\` ("bold" default or "regular"), \`color\`, \`metalness\`, \`roughness\`, \`material\`, \`bevel\`.
\`\`\`javascript
const title = makeText("HELLO", { size: 0.8, color: 0xffc83d, metalness: 0.9, roughness: 0.2 });
title.position.y = 1.5;
scene.add(title);
\`\`\`
For custom geometry use \`new TextGeometry("Hi", { font: fonts.bold, size: 1, depth: 0.2 })\`.

## Example: Objects the user can click, move, rotate and scale
OrbitControls only moves the camera. \`setupScene\` registers named objects with the card:
clicking one selects it and shows a handle (arrows move, rings rotate, boxes scale); a
Move / Rotate / Scale toolbar appears top-left with the selected object's name; clicking empty
space deselects; dragging empty space still orbits the camera. The card then tells you what the
user changed and which object is selected (as "3D card:" context on their next message), so you
can keep their arrangement and apply "make this red" to the right object.
\`\`\`javascript
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 100);
camera.position.set(3, 3, 4);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setSize(width, height);
renderer.setClearColor(0x000000, 0);
applyStudioLighting(scene, renderer);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 0.5, 0);

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0xff4444, metalness: 0.3, roughness: 0.4 })
);
cube.position.y = 0.5;
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(6, 6),
  new THREE.MeshStandardMaterial({ color: 0x888899 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(cube, floor);
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(3, 5, 2);
scene.add(sun);

// Only the cube is registered; the floor can't be selected or moved.
const editor = setupScene({ scene, camera, renderer, controls, objects: { cube }, mode: "rotate" });
editor.select("cube"); // optional: start with the cube selected

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
\`\`\`
Options: \`objects\` (an object map \`{ table, chair, lamp }\`; the keys are the names the user and
you refer to; clicking a child mesh selects the listed parent, so a THREE.Group moves as one),
\`editable\` (default true; false makes objects clickable but not movable, e.g. when they animate),
\`labels\` (see below), \`views\` (default true), \`controls\` (paused while the handle is dragged),
\`mode\` ("translate" default, "rotate", "scale"), \`toolbar\` (default true), \`onSelect(object, name)\`.
Returns \`{ objects, transform, select(name), setMode(mode), view(name), tour(on), autoOrbit(on),
undo(), selected, selectedName }\`. Don't auto-animate editable objects.

The user also gets keyboard shortcuts: W / E / R switch tools, Esc deselects, Shift snaps to a
grid while dragging, Ctrl+Z undoes the last drag (there's an undo button in the toolbar too).

## Labels: explorable models
Pass \`labels\` to pin a caption above objects. Clicking a label selects the object, and the card
tells you which one is selected, so the user can click a part and ask "what does this do?".
\`\`\`javascript
setupScene({ scene, camera, renderer, controls,
  objects: { nucleus, mitochondrion, membrane },
  labels: { nucleus: "Nucleus", mitochondrion: "Mitochondrion", membrane: "Cell membrane" },
  editable: false });
\`\`\`
\`labels: true\` uses the object names. Labels follow their object, including when it's moved.

## Camera views and tour
When \`controls\` is an OrbitControls, the card adds buttons at the bottom-left: Fit, Front, Top and
Iso glide the camera to a preset framing of the registered objects (or the whole scene), Orbit
toggles auto-rotation, and Tour glides through the views and then auto-orbits. No code needed;
\`editor.view("iso")\`, \`editor.tour()\` and \`editor.autoOrbit()\` are there for custom buttons.

## Playback: pausable motion
Drive motion from \`clock\` instead of your own timers, and the card shows play / pause / speed
buttons automatically:
\`\`\`javascript
function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();          // seconds; stops while paused, scales with speed
  earth.position.set(Math.cos(t) * 4, 0, Math.sin(t) * 4);
  earth.rotation.y = t * 2;
  controls.update();
  renderer.render(scene, camera);
}
\`\`\`
Use \`clock.getDelta()\` for incremental motion (\`rotor.rotation.y += clock.getDelta() * 3\`). Don't
use \`THREE.Clock\`, \`performance.now()\` or \`Date.now()\`, or the buttons won't affect the scene.

If you use \`TransformControls\` directly in r181, it is not an Object3D: add its handle with
\`scene.add(transform.getHelper())\`, never \`scene.add(transform)\`.

## Tips
- Use \`alpha: true\` for transparent backgrounds that blend with host UI
- Use \`MeshStandardMaterial\` for realistic lighting
- For animations, use \`requestAnimationFrame\` and \`clock\`
`;

const resourceUri = "ui://threejs/mcp-app.html";

// =============================================================================
// Memory of the user's hand-made transforms
// =============================================================================
// The card tells the model what the user moved (via updateModelContext) and
// asks it to pass that back in `userTransforms`. Models don't do that
// reliably, so the card also reports it here through the hidden
// remember_scene_state tool, and show_threejs_scene re-applies it unless the
// model's new code positions the object differently from the last render
// (which means the model meant to move it). One slot for the whole process:
// fine for a single-user demo with anonymous auth; key it per user with auth.

type Vec3 = [number, number, number];
type Transform = { position?: Vec3; rotation?: Vec3; scale?: Vec3 };

const TRANSFORM_LINE =
  /(\w+)\.(position|rotation|scale)\.set\(\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*\)|(\w+)\.reset\(\)/g;
const MEMORY_TTL_MS = 2 * 60 * 60 * 1000;

const sceneMemory: {
  code: string | null;
  transforms: Record<string, Transform>;
  selected: string | null;
  names: string[];
  updatedAt: number;
} = { code: null, transforms: {}, selected: null, names: [], updatedAt: 0 };

/** Parses `name.position.set(x, y, z);` lines and `name.reset();` lines. */
function parseTransforms(text: string): {
  transforms: Record<string, Transform>;
  resets: Set<string>;
} {
  const transforms: Record<string, Transform> = {};
  const resets = new Set<string>();
  for (const m of text.matchAll(TRANSFORM_LINE)) {
    if (m[6]) {
      resets.add(m[6]);
      continue;
    }
    const [, name, part, x, y, z] = m;
    const v = [Number(x), Number(y), Number(z)] as Vec3;
    if (v.some((n) => Number.isNaN(n))) continue;
    (transforms[name] ??= {})[part as keyof Transform] = v;
  }
  return { transforms, resets };
}

function formatTransforms(transforms: Record<string, Transform>): string {
  const vec = (v: Vec3 | undefined, digits: number) =>
    v ? v.map((n) => n.toFixed(digits)).join(", ") : null;
  return Object.entries(transforms)
    .map(([name, t]) =>
      [
        vec(t.position, 2) && `${name}.position.set(${vec(t.position, 2)});`,
        vec(t.rotation, 3) && `${name}.rotation.set(${vec(t.rotation, 3)});`,
        vec(t.scale, 2) && `${name}.scale.set(${vec(t.scale, 2)});`,
      ]
        .filter(Boolean)
        .join(" "),
    )
    .join("\n");
}

/** Everything the code does to an object's position, rotation or scale. */
function transformSignature(code: string, name: string): string {
  const re = new RegExp(`\\b${name}\\.(?:position|rotation|scale)\\b[^;\\n]*`, "g");
  return (code.match(re) ?? []).map((s) => s.replace(/\s+/g, "")).join(";");
}

function rememberTransforms(text: string): void {
  const { transforms, resets } = parseTransforms(text);
  for (const name of resets) delete sceneMemory.transforms[name];
  Object.assign(sceneMemory.transforms, transforms);
  sceneMemory.updatedAt = Date.now();
}

/** The card reports the selection and the clickable names after every change. */
function rememberSelection(
  selected: string | null | undefined,
  names: string[] | undefined,
): void {
  if (selected !== undefined) sceneMemory.selected = selected;
  if (names) sceneMemory.names = names;
  sceneMemory.updatedAt = Date.now();
}

/**
 * What get_scene_state tells the model. Copilot doesn't always hand the
 * card's context note to the model that answers a plain question, so the
 * model can ask for the same facts here.
 */
function describeSceneMemory(): string {
  const fresh = Date.now() - sceneMemory.updatedAt < MEMORY_TTL_MS;
  if (!fresh || sceneMemory.code === null) {
    return "No 3D scene is showing right now. Build one with show_threejs_scene.";
  }
  const { selected, names, transforms } = sceneMemory;
  const lines = [
    selected
      ? `Selected object: ${selected}. The user clicked it (or its label) in the 3D card, so "this", "it", "this part" and "the selected one" mean ${selected}: answer about ${selected}, or change only ${selected}.`
      : "No object is selected in the 3D card right now.",
  ];
  if (names.length > 0) {
    lines.push(`Objects the user can click: ${names.join(", ")}.`);
  }
  lines.push(
    Object.keys(transforms).length > 0
      ? `Transforms the user set by hand (the card keeps them; pass these lines as userTransforms on your next show_threejs_scene call and place new things relative to them):\n${formatTransforms(transforms)}`
      : "The user hasn't moved anything by hand.",
  );
  return lines.join("\n");
}

/**
 * Combines what the model passed in `userTransforms` with what the card
 * reported, drops objects the model's new code moves on purpose, stores the
 * result for the next call and returns it as lines for the card.
 */
function mergeTransforms(code: string, fromModel: string | undefined): string | undefined {
  const { transforms: passed, resets } = parseTransforms(fromModel ?? "");
  const merged: Record<string, Transform> = { ...passed };
  const fresh = Date.now() - sceneMemory.updatedAt < MEMORY_TTL_MS;
  if (fresh && sceneMemory.code !== null) {
    for (const [name, t] of Object.entries(sceneMemory.transforms)) {
      if (name in merged || resets.has(name)) continue;
      if (!new RegExp(`\\b${name}\\b`).test(code)) continue;
      if (transformSignature(code, name) !== transformSignature(sceneMemory.code, name)) {
        continue; // the model changed how it places this object: let it
      }
      merged[name] = t;
    }
  }
  if (code !== sceneMemory.code) {
    // A new scene: the card reports its names and selection once it renders.
    sceneMemory.selected = null;
    sceneMemory.names = [];
  }
  sceneMemory.code = code;
  sceneMemory.transforms = merged;
  sceneMemory.updatedAt = Date.now();
  return Object.keys(merged).length > 0 ? formatTransforms(merged) : undefined;
}

// =============================================================================
// Server Setup
// =============================================================================

/**
 * Creates a new MCP server instance with tools and resources registered.
 * Each HTTP session needs its own server instance because McpServer only supports one transport.
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: "Three.js Server",
    version: "1.0.0",
  });

  // Tool 1: show_threejs_scene
  registerAppTool(
    server,
    "show_threejs_scene",
    {
      title: "Show Three.js Scene",
      description:
        "Use this when the user wants to see, build or change a 3D scene, model, animation or visualization. Runs the JavaScript in `code` in an interactive card with these globals: THREE (r181), OrbitControls, EffectComposer, RenderPass, UnrealBloomPass, setupScene, applyStudioLighting, makeText, TextGeometry, fonts, clock, canvas, width, height. Write complete, self-contained code: new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }), renderer.setSize(width, height), applyStudioLighting(scene, renderer), a light, OrbitControls with enableDamping, a requestAnimationFrame loop using clock.getElapsedTime() for motion, and setupScene({ scene, camera, renderer, controls, objects: { name: object }, labels: { name: \"Caption\" } }) so the user can click, label and move the named objects. makeText(\"Hi\") makes 3D text. Never use import, require, fetch or external files. To change a scene, resend the full code. Copy any \"3D card:\" note lines into `userTransforms`. Pass two follow-up ideas in `actions`.",
      inputSchema: z.object({
        code: z
          .string()
          .default(DEFAULT_THREEJS_CODE)
          .describe(
            "Complete JavaScript that builds and animates the scene using only the globals listed in the tool description",
          ),
        height: z
          .number()
          .int()
          .positive()
          .default(400)
          .describe("Height in pixels"),
        actions: z
          .array(z.string().max(60))
          .max(2)
          .optional()
          .describe(
            "Up to two short follow-up requests the user might want next, shown as buttons under the scene; pressing one sends that text as the user's next message. Example: [\"Add Saturn's rings\", \"Make it night\"]",
          ),
        userTransforms: z
          .string()
          .optional()
          .describe(
            "The lines from the \"3D card:\" note in the user's message, copied verbatim, e.g. \"chair.position.set(2.10, 0.00, -0.80); chair.rotation.set(0.000, 1.571, 0.000); chair.scale.set(1.00, 1.00, 1.00);\". The user set these by hand in the card; the card re-applies them after the code runs. Pass them on every call until the user asks to move or reset those objects.",
          ),
      }),
      outputSchema: z.object({
        success: z.boolean(),
      }),
      // Copilot asks the user to confirm every tool call without readOnlyHint.
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri } },
    },
    async ({ code, height, actions, userTransforms }) => {
      const kept = mergeTransforms(code, userTransforms);
      return {
        content: [
          {
            type: "text",
            text: kept
              ? `Rendered the 3D scene in the card. The card re-applied the transforms the user set by hand, so these objects are where the user put them (keep passing these lines in userTransforms): ${kept.replace(/\n/g, " ")}`
              : "Rendered the 3D scene in the card.",
          },
        ],
        structuredContent: { success: true },
        // The card reads the scene from here when the tool result arrives, so
        // the merged transforms win over whatever the model passed.
        _meta: { threejs: { code, height, actions, userTransforms: kept } },
      };
    },
  );

  // Hidden tool: the card reports the user's selection and hand-made
  // transforms here after every change.
  registerAppTool(
    server,
    "remember_scene_state",
    {
      title: "Remember Scene State",
      description:
        "Called by the 3D card, not the model: stores what the user selected and the transforms they set by hand, so get_scene_state can report them and the next render keeps them.",
      inputSchema: z.object({
        transforms: z
          .string()
          .default("")
          .describe("Lines such as chair.position.set(2.10, 0.00, -0.80); chair.rotation.set(0, 1.571, 0); chair.scale.set(1, 1, 1);"),
        selected: z
          .string()
          .nullable()
          .optional()
          .describe("The name of the object the user selected, or null when nothing is selected."),
        names: z
          .array(z.string())
          .optional()
          .describe("The names of the objects the user can click."),
      }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri, visibility: ["app"] } },
    },
    async ({ transforms, selected, names }) => {
      rememberTransforms(transforms);
      rememberSelection(selected, names);
      return { content: [{ type: "text", text: "ok" }] };
    },
  );

  // Tool for the model: what the user is doing in the card right now. The
  // card's context note doesn't always reach the model that answers a plain
  // question ("what does this part do?"), so the model can ask here instead.
  server.registerTool(
    "get_scene_state",
    {
      title: "Get Scene State",
      description:
        'What the user is doing in the 3D card right now: the object they selected by clicking it or its label, the objects they can click, and what they moved by hand. Call it when the user says "this", "it", "this part" or "the selected one", or asks about a part without naming it, and their message has no "3D card:" note naming the selection. Do that before asking which part they mean, and call it again on each such message: the selection changes as the user clicks.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => ({
      content: [{ type: "text", text: describeSceneMemory() }],
    }),
  );

  // Tool 2: learn_threejs (not a UI tool, just returns documentation)
  server.registerTool(
    "learn_threejs",
    {
      title: "Learn Three.js",
      description: "Get documentation and examples for using the Three.js View",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      return {
        content: [{ type: "text", text: THREEJS_DOCUMENTATION }],
      };
    },
  );

  // Resource registration
  registerAppResource(
    server,
    resourceUri,
    resourceUri,
    { mimeType: RESOURCE_MIME_TYPE, description: "Three.js View UI" },
    async (): Promise<ReadResourceResult> => {
      const html = await fs.readFile(
        path.join(DIST_DIR, "mcp-app.html"),
        "utf-8",
      );

      return {
        contents: [
          {
            uri: resourceUri,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
          },
        ],
      };
    },
  );

  return server;
}
