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
- \`loadImage\` - A real photo as a texture, found by name or URL through the server (see below)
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

## Photos
\`await loadImage(subject, options)\` returns a \`THREE.Texture\` of a real picture, or \`null\`
when none is found (so always handle null). The subject is a name, looked up as the lead image of
its English Wikipedia article (\`"Nino Farina"\`, \`"Eiffel Tower"\`), or an https URL of an image or
of a web page (its og:image is used). The card fetches it through the server; scene code never
loads files itself. Options: \`crop\`: \`"none"\` (default), \`"square"\` (center crop) or \`"circle"\`
(center crop with a transparent outside, for portrait discs). The texture's \`userData\` has
\`source\`, \`page\` and \`credit\` for attribution; \`texture.image\` is a canvas with \`width\` and
\`height\`. Pictures stay cached in the card, so a resize doesn't fetch again.
\`\`\`javascript
const photo = await loadImage("Nino Farina", { crop: "circle" });
const portrait = new THREE.Mesh(
  new THREE.CircleGeometry(0.4, 48),
  photo
    ? new THREE.MeshBasicMaterial({ map: photo, transparent: true })
    : new THREE.MeshStandardMaterial({ color: 0x8899aa }) // fallback when no photo
);
portrait.position.set(0, 2.2, 0.01);
scene.add(portrait);
\`\`\`
Each picture is one round trip, so keep it to a handful per scene. Pictures from Wikipedia carry
free licenses; a label with \`userData.credit\` is a fair way to credit them.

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
// Photos for the card
// =============================================================================
// Scene code can't load pictures itself: the card's iframe runs under the
// host's content security policy, and most sites don't allow cross-origin
// texture use anyway. So the card's `loadImage` helper asks the hidden
// fetch_image tool, and the server finds and fetches the picture. A name is
// looked up on Wikipedia (the article's lead image); an https URL is fetched
// directly, or through its og:image tag when it points at a web page. The
// bytes go back base64-encoded and the card decodes them in memory.

const IMAGE_MAX_BYTES = 1_500_000;
const IMAGE_PAGE_MAX_BYTES = 512_000;
const IMAGE_TIMEOUT_MS = 10_000;
const IMAGE_USER_AGENT =
  "threejs-scene-builder/1.0 (MCP server; fetches pictures for a 3D card)";
const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

type FetchedImage = {
  mimeType: string;
  /** Base64-encoded image bytes. */
  data: string;
  bytes: number;
  /** The image URL that was fetched. */
  source: string;
  /** The page the image came from, for attribution. */
  page?: string;
  /** A short credit line, e.g. "Wikipedia: Giuseppe Farina". */
  credit?: string;
};

type ImageLookup =
  | { found: true; image: FetchedImage }
  | { found: false; error: string };

/** Accepts only public https URLs, so the server can't be pointed at itself or the network it runs in. */
function publicHttpsUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost") ||
    !host.includes(".") ||
    host.startsWith("[") ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host)
  ) {
    return null;
  }
  return url;
}

function fetchWithTimeout(url: string | URL, accept: string): Promise<Response> {
  return fetch(url, {
    headers: { "user-agent": IMAGE_USER_AGENT, accept },
    redirect: "follow",
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
  });
}

/** Reads a response body up to a byte limit; null when it's larger. */
async function readBounded(res: Response, limit: number): Promise<Buffer | null> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = res.body?.getReader();
  if (!reader) return Buffer.from(await res.arrayBuffer());
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** The og:image of an HTML page, resolved against the page URL. */
function extractOgImage(html: string, page: URL): URL | null {
  const metas = html.match(/<meta\s[^>]*>/gi) ?? [];
  for (const meta of metas) {
    if (!/(?:property|name)\s*=\s*["'](?:og:image(?::secure_url)?|twitter:image)["']/i.test(meta)) continue;
    const content = meta
      .match(/content\s*=\s*["']([^"']+)["']/i)?.[1]
      ?.replace(/&amp;/g, "&")
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"');
    if (!content) continue;
    try {
      const url = publicHttpsUrl(new URL(content.trim(), page).href);
      if (url) return url;
    } catch {
      // not a URL: try the next tag
    }
  }
  return null;
}

/** Fetches an image URL, or the og:image of a page URL. */
async function fetchImage(url: URL, depth = 0): Promise<ImageLookup> {
  const res = await fetchWithTimeout(url, "image/*,text/html;q=0.5");
  if (!res.ok) {
    return { found: false, error: `${url.hostname} answered ${res.status}` };
  }
  const finalUrl = publicHttpsUrl(res.url || url.href);
  if (!finalUrl) return { found: false, error: "The URL redirected somewhere that isn't public https" };
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type.startsWith("text/html")) {
    if (depth > 0) return { found: false, error: "The page's og:image is another page" };
    const body = await readBounded(res, IMAGE_PAGE_MAX_BYTES);
    const ogImage = body && extractOgImage(body.toString("utf-8"), finalUrl);
    if (!ogImage) return { found: false, error: `${finalUrl.hostname} has no og:image tag to use` };
    const result = await fetchImage(ogImage, depth + 1);
    return result.found
      ? { found: true, image: { ...result.image, page: finalUrl.href, credit: finalUrl.hostname } }
      : result;
  }
  if (!IMAGE_TYPES.has(type)) {
    return { found: false, error: `${finalUrl.hostname} returned ${type || "no content type"}, not an image` };
  }
  const body = await readBounded(res, IMAGE_MAX_BYTES);
  if (!body) return { found: false, error: `The image is larger than ${Math.round(IMAGE_MAX_BYTES / 1000)} KB` };
  return {
    found: true,
    image: {
      mimeType: type,
      data: body.toString("base64"),
      bytes: body.byteLength,
      source: finalUrl.href,
      credit: finalUrl.hostname,
    },
  };
}

type WikipediaSummary = {
  type?: string;
  title?: string;
  thumbnail?: { source?: string; width?: number; height?: number };
  content_urls?: { desktop?: { page?: string } };
};

/** The lead image of the English Wikipedia article for a name, at thumbnail size. */
async function fetchWikipediaImage(name: string): Promise<ImageLookup> {
  const title = encodeURIComponent(name.trim().replace(/\s+/g, "_"));
  const res = await fetchWithTimeout(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${title}?redirect=true`,
    "application/json",
  );
  if (res.status === 404) return { found: false, error: `Wikipedia has no article called "${name}"` };
  if (!res.ok) return { found: false, error: `Wikipedia answered ${res.status}` };
  const summary = (await res.json()) as WikipediaSummary;
  if (summary.type === "disambiguation") {
    return { found: false, error: `"${name}" is ambiguous on Wikipedia; use the full article title` };
  }
  const thumb = summary.thumbnail?.source && publicHttpsUrl(summary.thumbnail.source);
  if (!thumb) return { found: false, error: `The Wikipedia article "${summary.title ?? name}" has no lead image` };
  thumb.search = ""; // drop the API's tracking parameters
  const result = await fetchImage(thumb);
  return result.found
    ? {
        found: true,
        image: {
          ...result.image,
          page: summary.content_urls?.desktop?.page,
          credit: `Wikipedia: ${summary.title ?? name}`,
        },
      }
    : result;
}

async function lookupImage(name: string | undefined, url: string | undefined): Promise<ImageLookup> {
  try {
    if (url?.trim()) {
      const parsed = publicHttpsUrl(url.trim());
      if (!parsed) return { found: false, error: "Only public https URLs can be fetched" };
      return await fetchImage(parsed);
    }
    if (name?.trim()) return await fetchWikipediaImage(name);
    return { found: false, error: "Pass a name or a URL" };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { found: false, error: `Couldn't fetch the image: ${msg}` };
  }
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
        // Copilot ignores description text beyond 1,024 characters, and screens
        // every new or changed tool definition at runtime, so keep this short
        // and plain. Details live in learn_threejs and the agent instructions.
        "Use this to show, build or change a 3D scene, model or animation. Runs the JavaScript in `code` in an interactive card. Globals: THREE (r181), OrbitControls, EffectComposer, RenderPass, UnrealBloomPass, setupScene, applyStudioLighting, makeText, TextGeometry, fonts, loadImage, clock, canvas, width, height. Write complete code: new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }), renderer.setSize(width, height), applyStudioLighting(scene, renderer), a light, OrbitControls with enableDamping, a requestAnimationFrame loop using clock.getElapsedTime() for motion, and setupScene({ scene, camera, renderer, controls, objects: { name: object }, labels: { name: \"Caption\" } }) so the user can click, label and move them. makeText(\"Hi\") makes 3D text; await loadImage(\"name or https URL\") gives a picture texture or null. Never use import, require, fetch or external files. To change a scene, resend the full code. Copy any \"3D card:\" note lines into `userTransforms`. Pass two follow-up ideas in `actions`.",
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

  // Hidden tool: the card's loadImage helper asks for a picture here. Each
  // picture is its own call, so the bytes never ride in the scene's tool
  // result (hosts cap what they inline into the card).
  registerAppTool(
    server,
    "fetch_image",
    {
      title: "Fetch Image",
      description:
        "Called by the 3D card, not the model: fetches a picture for the card's loadImage helper, by subject name (the lead image of its Wikipedia article) or by https URL of an image or web page, and returns the image bytes base64-encoded.",
      inputSchema: z.object({
        name: z
          .string()
          .max(200)
          .optional()
          .describe("A name to look up on Wikipedia, e.g. \"Nino Farina\" or \"Eiffel Tower\"."),
        url: z
          .string()
          .max(2000)
          .optional()
          .describe("An https URL of an image, or of a web page whose og:image to use."),
      }),
      outputSchema: z.object({
        found: z.boolean(),
        mimeType: z.string().optional(),
        data: z.string().optional().describe("Base64-encoded image bytes."),
        bytes: z.number().optional(),
        source: z.string().optional(),
        page: z.string().optional(),
        credit: z.string().optional(),
        error: z.string().optional(),
      }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri, visibility: ["app"] } },
    },
    async ({ name, url }) => {
      const result = await lookupImage(name, url);
      if (!result.found) {
        return {
          content: [{ type: "text", text: result.error }],
          structuredContent: { found: false, error: result.error },
        };
      }
      const { image } = result;
      return {
        content: [
          {
            type: "text",
            text: `Fetched ${image.mimeType} (${Math.round(image.bytes / 1000)} KB) from ${image.source}`,
          },
        ],
        structuredContent: { found: true, ...image },
      };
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
