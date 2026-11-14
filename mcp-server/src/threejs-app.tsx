/**
 * Three.js App Component
 *
 * Renders interactive 3D scenes using Three.js with streaming code preview.
 * Receives all MCP App props from the wrapper.
 */
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import type { App } from "@modelcontextprotocol/ext-apps";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { ViewProps } from "./mcp-app-wrapper.tsx";
import {
  createSetupScene,
  type ObjectState,
  type SceneBridge,
  type SceneState,
} from "./scene-setup.ts";
import { applyStudioLighting, fonts, makeText, TextGeometry } from "./studio.ts";

// =============================================================================
// Types
// =============================================================================

interface ThreeJSToolInput {
  code?: string;
  height?: number;
  /** Up to two follow-up requests, shown as buttons under the scene. */
  actions?: string[];
  /** Transform lines copied from the card's note; re-applied after the code runs. */
  userTransforms?: string;
}

/**
 * idle: nothing to show. syncing: sending. synced: the chat got the note and
 * the server remembered the transforms. partial: the note went through but
 * the server call failed (the next render may lose the arrangement). failed:
 * the chat refused the note.
 */
type SyncStatus = "idle" | "syncing" | "synced" | "partial" | "failed";

type ThreeJSAppProps = ViewProps<ThreeJSToolInput>;

// =============================================================================
// Constants
// =============================================================================

// Default demo code shown when no code is provided
const DEFAULT_THREEJS_CODE = `const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setSize(width, height);
// Transparent background - scene composites over host UI
renderer.setClearColor(0x000000, 0);

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0x00ff88 })
);
// Start with an isometric-ish rotation to show 3 faces
cube.rotation.x = 0.5;
cube.rotation.y = 0.7;
scene.add(cube);

// Better lighting: key light + fill light + ambient
const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
keyLight.position.set(1, 1, 2);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0x8888ff, 0.4);
fillLight.position.set(-1, 0, -1);
scene.add(fillLight);
scene.add(new THREE.AmbientLight(0x404040, 0.5));

camera.position.z = 3;

function animate() {
  requestAnimationFrame(animate);
  cube.rotation.x += 0.01;
  cube.rotation.y += 0.01;
  renderer.render(scene, camera);
}
animate();`;

// =============================================================================
// Streaming Preview
// =============================================================================

function LoadingShimmer({ height, code }: { height: number; code?: string }) {
  const preRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
  }, [code]);

  return (
    <div
      style={{
        width: "100%",
        height,
        borderRadius: "var(--border-radius-lg, 8px)",
        padding: 16,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        touchAction: "none",
        background:
          "linear-gradient(135deg, var(--color-background-secondary, light-dark(#f0f0f5, #2a2a3c)) 0%, var(--color-background-tertiary, light-dark(#e5e5ed, #1e1e2e)) 100%)",
      }}
    >
      <div
        style={{
          color: "var(--color-text-tertiary, light-dark(#666, #888))",
          fontFamily: "var(--font-sans, system-ui)",
          fontSize: 12,
          marginBottom: 8,
        }}
      >
        Three.js
      </div>
      {code && (
        <pre
          ref={preRef}
          style={{
            margin: 0,
            padding: 0,
            flex: 1,
            overflow: "auto",
            color: "var(--color-text-ghost, light-dark(#777, #aaa))",
            fontFamily: "var(--font-mono, monospace)",
            fontSize: "var(--font-text-xs-size, 11px)",
            lineHeight: "var(--font-text-xs-line-height, 1.4)",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {code}
        </pre>
      )}
    </div>
  );
}

// =============================================================================
// Three.js Execution
// =============================================================================

// Visibility-aware animation controller
function createAnimationController() {
  let isVisible = true;
  let pendingCallbacks: FrameRequestCallback[] = [];
  let rafIds: number[] = [];

  const visibilityAwareRAF = (callback: FrameRequestCallback): number => {
    if (isVisible) {
      const id = requestAnimationFrame(callback);
      rafIds.push(id);
      return id;
    } else {
      // Queue callback for when visible again
      pendingCallbacks.push(callback);
      return -1;
    }
  };

  const setVisible = (visible: boolean) => {
    isVisible = visible;
    if (visible && pendingCallbacks.length > 0) {
      // Resume queued animations
      const callbacks = pendingCallbacks;
      pendingCallbacks = [];
      callbacks.forEach((cb) => visibilityAwareRAF(cb));
    }
  };

  const cleanup = () => {
    rafIds.forEach((id) => cancelAnimationFrame(id));
    rafIds = [];
    pendingCallbacks = [];
  };

  return { visibilityAwareRAF, setVisible, cleanup };
}

/**
 * A clock the card controls: scene code reads it for motion, and the card's
 * play / pause / speed buttons appear the first time it's read.
 */
class PlaybackClock {
  running = true;
  speed = 1;
  used = false;
  onUse: (() => void) | null = null;
  private elapsed = 0;
  private last = performance.now();
  private deltaMark = 0;

  private tick() {
    const now = performance.now();
    if (this.running) this.elapsed += ((now - this.last) / 1000) * this.speed;
    this.last = now;
  }
  private markUsed() {
    if (this.used) return;
    this.used = true;
    this.onUse?.();
  }
  /** Seconds of playback so far (stops while paused, scales with speed). */
  getElapsedTime(): number {
    this.markUsed();
    this.tick();
    return this.elapsed;
  }
  /** Seconds of playback since the last getDelta call. */
  getDelta(): number {
    this.markUsed();
    this.tick();
    const delta = this.elapsed - this.deltaMark;
    this.deltaMark = this.elapsed;
    return delta;
  }
  get elapsedTime(): number {
    return this.getElapsedTime();
  }
  play() {
    this.tick();
    this.running = true;
  }
  pause() {
    this.tick();
    this.running = false;
  }
  setSpeed(speed: number) {
    this.tick();
    this.speed = speed;
  }
}

const SPEEDS = [0.25, 0.5, 1, 2, 4];

const threeContext = {
  THREE,
  OrbitControls,
  TransformControls,
  EffectComposer,
  RenderPass,
  UnrealBloomPass,
  applyStudioLighting,
  makeText,
  fonts,
  TextGeometry,
};

type SceneContext = typeof threeContext & {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  requestAnimationFrame: (callback: FrameRequestCallback) => number;
  setupScene: ReturnType<typeof createSetupScene>;
  clock: PlaybackClock;
  loadImage: ImageLoader;
};

type SceneRunner = (ctx: SceneContext) => Promise<void>;

declare global {
  interface Window {
    __threejsRun?: (run: SceneRunner) => void;
  }
}

// The user code runs inside its own async arrow so it can declare names such
// as `width` without clashing with the globals.
const SCENE_GLOBALS =
  "const { THREE, OrbitControls, TransformControls, EffectComposer, RenderPass, UnrealBloomPass, setupScene, applyStudioLighting, makeText, fonts, TextGeometry, loadImage, clock, canvas, width, height, requestAnimationFrame } = ctx;";

// =============================================================================
// Photos: the `loadImage` global
// =============================================================================
// Scene code can't load pictures itself (the iframe runs under the host's
// content security policy, and most sites don't allow cross-origin texture
// use), so loadImage asks the server's hidden fetch_image tool for the bytes
// and decodes them in memory, which no policy restricts. Decoded pictures are
// cached for the life of the card: a resize or fullscreen re-runs the scene
// code, and that must not fetch again.

type ImageSubject = string | { name?: string; url?: string };
type ImageCrop = "none" | "square" | "circle";
type ImageOptions = { crop?: ImageCrop };
type ImageLoader = (
  subject: ImageSubject,
  options?: ImageOptions,
) => Promise<THREE.CanvasTexture | null>;

type FetchedImageResult = {
  found: boolean;
  mimeType?: string;
  data?: string;
  source?: string;
  page?: string;
  credit?: string;
  error?: string;
};

type DecodedImage = {
  canvas: HTMLCanvasElement;
  info: { source?: string; page?: string; credit?: string };
};

const imageCache = new Map<string, Promise<DecodedImage | null>>();

function imageArguments(subject: ImageSubject): { name?: string; url?: string } {
  if (typeof subject === "string") {
    const s = subject.trim();
    return /^https?:\/\//i.test(s) ? { url: s } : { name: s };
  }
  return { name: subject?.name?.trim(), url: subject?.url?.trim() };
}

async function fetchDecodedImage(
  app: App,
  args: { name?: string; url?: string },
): Promise<DecodedImage | null> {
  const result = await app.callServerTool({ name: "fetch_image", arguments: args });
  const image = result.structuredContent as FetchedImageResult | undefined;
  if (result.isError || !image?.found || !image.data || !image.mimeType) {
    console.warn(
      `[threejs] loadImage(${JSON.stringify(args)}): ${image?.error ?? "no image"}`,
    );
    return null;
  }
  const bytes = Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(
    new Blob([bytes], { type: image.mimeType }),
  );
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { source, page, credit } = image;
  return { canvas, info: { source, page, credit } };
}

/** A center crop of the picture, square or in a circle with a transparent outside. */
function cropImage(source: HTMLCanvasElement, crop: ImageCrop): HTMLCanvasElement {
  if (crop === "none") return source;
  const size = Math.min(source.width, source.height);
  const sx = (source.width - size) / 2;
  // Faces sit in the upper part of a portrait, so crop from the top.
  const sy = source.height > source.width ? (source.height - size) * 0.2 : 0;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d")!;
  if (crop === "circle") {
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    g.clip();
  }
  g.drawImage(source, sx, sy, size, size, 0, 0, size, size);
  return canvas;
}

function createImageLoader(app: App): ImageLoader {
  return async (subject, options = {}) => {
    const args = imageArguments(subject);
    if (!args.name && !args.url) return null;
    const key = JSON.stringify(args);
    let pending = imageCache.get(key);
    if (!pending) {
      pending = fetchDecodedImage(app, args).catch((e) => {
        console.warn("[threejs] loadImage failed", e);
        imageCache.delete(key); // a transient failure: try again next time
        return null;
      });
      imageCache.set(key, pending);
    }
    const decoded = await pending;
    if (!decoded) return null;
    const texture = new THREE.CanvasTexture(
      cropImage(decoded.canvas, options.crop ?? "none"),
    );
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.userData = { ...decoded.info };
    return texture;
  };
}

/** The user's transforms as the lines the model copies into `userTransforms`. */
function transformLines(changed: Record<string, ObjectState>): string {
  const vec = (v: number[], digits: number) =>
    v.map((n) => n.toFixed(digits)).join(", ");
  return Object.entries(changed)
    .map(
      ([name, s]) =>
        `${name}.position.set(${vec(s.position, 2)}); ${name}.rotation.set(${vec(s.rotation, 3)}); ${name}.scale.set(${vec(s.scale, 2)});`,
    )
    .join("\n");
}

const TRANSFORM_LINE =
  /(\w+)\.(position|rotation|scale)\.set\(\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*\)/g;

/**
 * Parses the `userTransforms` tool argument, which the model copies from the
 * card's note: `chair.position.set(2.10, 0.00, -0.80); chair.rotation.set(…`.
 * Returns transforms by object name, or null when there are none.
 */
function parseUserTransforms(
  text: string | undefined,
): Record<string, Partial<ObjectState>> | null {
  if (typeof text !== "string") return null;
  const result: Record<string, Partial<ObjectState>> = {};
  for (const m of text.matchAll(TRANSFORM_LINE)) {
    const [, name, part, x, y, z] = m;
    const v = [Number(x), Number(y), Number(z)] as [number, number, number];
    if (v.some((n) => Number.isNaN(n))) continue;
    (result[name] ??= {})[part as keyof ObjectState] = v;
  }
  return Object.keys(result).length > 0 ? result : null;
}

/**
 * Describes what the user did in the card for the model. The transform lines
 * come back verbatim in the next call's `userTransforms`, and the card
 * re-applies them, so the model only has to copy, not edit code.
 */
function describeSceneState(state: SceneState): string {
  const changed = Object.entries(state.changed);
  if (changed.length === 0 && !state.selected) {
    return `3D card: the scene is showing. Objects the user can click: ${state.names.join(", ")}. The user hasn't moved or selected anything yet.`;
  }
  const lines: string[] = [];
  if (changed.length > 0) {
    lines.push(
      "3D card: the user rearranged the scene by hand.",
      `On your next show_threejs_scene call, pass this exact text as the userTransforms argument (the card re-applies it after your code runs), and keep passing it on every later call until the user asks to move or reset those objects:`,
      transformLines(state.changed),
      `These are the objects' current positions: place anything new relative to them ("next to the chair" means next to the chair's position above).`,
    );
    const unchanged = state.names.filter((n) => !(n in state.changed));
    if (unchanged.length > 0) lines.push(`Unchanged: ${unchanged.join(", ")}.`);
  } else {
    lines.push(
      `3D card: the user clicked an object. Objects the user can click: ${state.names.join(", ")}. Nothing has been moved by hand.`,
    );
  }
  lines.push(
    state.selected
      ? `Selected object: ${state.selected}. The user clicked it (or its label), so when they say "this", "it", "this part" or "the selected one", they mean ${state.selected}: answer about ${state.selected}, or change only ${state.selected}, unless they say otherwise.`
      : "No object is selected.",
  );
  return lines.join("\n");
}

let loggedRunMode = false;
function logRunMode(mode: string) {
  if (loggedRunMode) return;
  loggedRunMode = true;
  console.info(`[threejs] scene code runs via ${mode}`);
}

/**
 * Runs the scene code with `new Function`. If the host's Content Security
 * Policy blocks eval, that throws an EvalError and the code runs from an
 * inline <script> instead. The policy has to allow inline scripts anyway,
 * because this whole app is one inline bundle.
 */
async function executeThreeCode(
  code: string,
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  visibilityAwareRAF: (callback: FrameRequestCallback) => number,
  cleanups: (() => void)[],
  bridge: SceneBridge,
  clock: PlaybackClock,
  loadImage: ImageLoader,
): Promise<void> {
  const ctx: SceneContext = {
    ...threeContext,
    canvas,
    width,
    height,
    requestAnimationFrame: visibilityAwareRAF,
    setupScene: createSetupScene(cleanups, bridge),
    clock,
    loadImage,
  };
  let run: SceneRunner;
  try {
    run = new Function(
      "ctx",
      `${SCENE_GLOBALS}\nreturn (async () => {\n${code}\n})();`,
    ) as SceneRunner;
  } catch (e) {
    if (e instanceof EvalError) return runInScriptTag(code, ctx);
    throw e; // a syntax error in the scene code
  }
  logRunMode("new Function");
  await run(ctx);
}

function runInScriptTag(code: string, ctx: SceneContext): Promise<void> {
  logRunMode("an inline <script> (the host blocks eval)");
  return new Promise<void>((resolve, reject) => {
    let started = false;
    window.__threejsRun = (run) => {
      started = true;
      run(ctx).then(resolve, reject);
    };
    // Syntax errors in an inserted script surface as a window error event.
    const onError = (event: ErrorEvent) => {
      event.preventDefault();
      reject(event.error ?? new Error(event.message));
    };
    window.addEventListener("error", onError);

    const script = document.createElement("script");
    script.textContent = `window.__threejsRun(function (ctx) {\n${SCENE_GLOBALS}\nreturn (async () => {\n${code}\n})();\n});`;
    try {
      // Inline scripts run synchronously when inserted.
      document.head.appendChild(script);
    } finally {
      window.removeEventListener("error", onError);
      script.remove();
      delete window.__threejsRun;
    }
    if (!started) {
      reject(
        new Error(
          "The scene code didn't run. The host's security policy may block it.",
        ),
      );
    }
  });
}

// =============================================================================
// Main Component
// =============================================================================

export default function ThreeJSApp({
  app,
  toolInputs,
  toolInputsPartial,
  toolResult,
  hostContext,
  callServerTool: _callServerTool,
  sendMessage,
  openLink: _openLink,
  sendLog: _sendLog,
  onSceneError,
  onSceneRendering,
}: ThreeJSAppProps) {
  const [error, setError] = useState<string | null>(null);
  const [sync, setSync] = useState<SyncStatus>("idle");
  const [sending, setSending] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  // What the user did in the scene; kept across re-runs of the same code and
  // dropped when new code arrives.
  const sceneStateRef = useRef<SceneState | null>(null);
  const lastCodeRef = useRef<string | null>(null);
  const syncTimerRef = useRef<number | undefined>(undefined);
  // Pictures for scene code, fetched through the server (see loadImage).
  const loadImage = useMemo(() => createImageLoader(app), [app]);
  // Playback: one clock per scene run; the bar shows once the scene reads it.
  const clockRef = useRef<PlaybackClock>(new PlaybackClock());
  const [clockUsed, setClockUsed] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const togglePlay = useCallback(() => {
    const clock = clockRef.current;
    if (clock.running) clock.pause();
    else clock.play();
    setPlaying(clock.running);
  }, []);
  const cycleSpeed = useCallback(() => {
    const clock = clockRef.current;
    const next = SPEEDS[(SPEEDS.indexOf(clock.speed) + 1) % SPEEDS.length];
    clock.setSpeed(next);
    setSpeed(next);
  }, []);
  const [currentDisplayMode, setCurrentDisplayMode] = useState<
    "inline" | "fullscreen"
  >("inline");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const animControllerRef = useRef<ReturnType<
    typeof createAnimationController
  > | null>(null);

  // The scene comes from the tool input, or else from the copy the server puts
  // in the tool result's _meta. Until either arrives, show the placeholder.
  const resultScene = (
    toolResult?._meta as { threejs?: ThreeJSToolInput } | undefined
  )?.threejs;
  const sceneInput = toolInputs ?? resultScene ?? null;
  const height = sceneInput?.height ?? toolInputsPartial?.height ?? 400;
  const code = sceneInput ? sceneInput.code || DEFAULT_THREEJS_CODE : null;
  const partialCode = toolInputsPartial?.code;
  const isStreaming = !sceneInput && !!toolInputsPartial;
  const actions = (
    Array.isArray(sceneInput?.actions) ? sceneInput.actions : []
  )
    .filter((a): a is string => typeof a === "string" && a.trim() !== "")
    .slice(0, 2);
  // The server merges what the model passed with what it remembers, and puts
  // the result in the tool result, so that copy wins over the tool input.
  const userTransforms =
    resultScene?.userTransforms ?? sceneInput?.userTransforms;

  // The merged transforms only arrive with the tool result, which follows the
  // tool input almost at once. Wait briefly for it so the scene doesn't render
  // twice, but never wait on a host that doesn't send results.
  const [resultTimedOut, setResultTimedOut] = useState(false);
  useEffect(() => {
    if (!toolInputs || toolResult) return;
    const id = window.setTimeout(() => setResultTimedOut(true), 1500);
    return () => window.clearTimeout(id);
  }, [toolInputs, toolResult]);
  const hasScene =
    !isStreaming && !!code && (toolResult !== null || resultTimedOut);

  // Pass what the user did in the card to the model (debounced; each update
  // replaces the previous one, and the host sends the latest with the user's
  // next message) and to the server, which answers the model's
  // get_scene_state calls from it and re-applies the transforms on the next
  // render. Copilot doesn't always hand the context note to the model, so
  // the server copy is what makes "what does this part do?" work.
  const syncSceneState = useCallback(
    (state: SceneState) => {
      window.clearTimeout(syncTimerRef.current);
      const transforms = transformLines(state.changed);
      const quiet = !state.selected && transforms === "";
      syncTimerRef.current = window.setTimeout(async () => {
        if (!quiet) setSync("syncing");
        let contextOk = true;
        try {
          await app.updateModelContext({
            content: [{ type: "text", text: describeSceneState(state) }],
            structuredContent: { threejsScene: state },
          });
        } catch {
          contextOk = false;
        }
        let serverOk = true;
        try {
          const result = await app.callServerTool({
            name: "remember_scene_state",
            arguments: {
              transforms,
              selected: state.selected,
              names: state.names,
            },
          });
          serverOk = !result.isError;
        } catch (e) {
          console.warn("[threejs] remember_scene_state failed", e);
          serverOk = false;
        }
        if (quiet) return;
        setSync(
          contextOk && serverOk
            ? "synced"
            : contextOk || serverOk
              ? "partial"
              : "failed",
        );
      }, 400);
    },
    [app],
  );

  // "Synced" fades out after a moment; the others stay until the next attempt.
  useEffect(() => {
    if (sync !== "synced") return;
    const id = window.setTimeout(() => setSync("idle"), 2500);
    return () => window.clearTimeout(id);
  }, [sync]);

  // An action button sends its text to the chat as the user's next message.
  const runAction = useCallback(
    async (text: string) => {
      setSending(text);
      setSendError(null);
      try {
        const result = await sendMessage({
          role: "user",
          content: [{ type: "text", text }],
        });
        if (result?.isError) setSendError("The chat didn't accept that.");
      } catch {
        setSendError("Couldn't send that to the chat.");
      } finally {
        setSending(null);
      }
    },
    [sendMessage],
  );

  const safeAreaInsets = hostContext?.safeAreaInsets;
  const containerStyle = {
    paddingTop: safeAreaInsets?.top,
    paddingRight: safeAreaInsets?.right,
    paddingBottom: safeAreaInsets?.bottom,
    paddingLeft: safeAreaInsets?.left,
  };

  // Copilot supports fullscreen but doesn't send availableDisplayModes, so hide
  // the button only when a host lists its modes without fullscreen.
  const displayModes = hostContext?.availableDisplayModes;
  const canFullscreen = displayModes
    ? displayModes.includes("fullscreen")
    : true;
  const isFullscreen = currentDisplayMode === "fullscreen";
  const dims = hostContext?.containerDimensions;
  const hostHeight = dims && "height" in dims ? dims.height : 0;

  // Copilot never sends host context changes, so no fullscreen height arrives.
  // Fall back to the iframe's own height.
  const [windowHeight, setWindowHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setWindowHeight(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const canvasHeight = isFullscreen
    ? hostHeight > 0
      ? hostHeight
      : windowHeight
    : height;

  // Sync display mode from host context
  useEffect(() => {
    if (
      hostContext?.displayMode === "inline" ||
      hostContext?.displayMode === "fullscreen"
    ) {
      setCurrentDisplayMode(hostContext.displayMode);
    }
  }, [hostContext?.displayMode]);

  const toggleFullscreen = useCallback(async () => {
    const newMode = isFullscreen ? "inline" : "fullscreen";
    try {
      const result = await app.requestDisplayMode({ mode: newMode });
      if (result.mode === newMode) {
        setCurrentDisplayMode(result.mode);
      }
    } catch {
      // ignore
    }
  }, [isFullscreen, app]);

  // Escape key exits fullscreen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isFullscreen) toggleFullscreen();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen, toggleFullscreen]);

  // Visibility-based pause/play
  useEffect(() => {
    if (!containerRef.current) return;

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        animControllerRef.current?.setVisible(entry.isIntersecting);
      });
    });
    observer.observe(containerRef.current);

    return () => observer.disconnect();
  }, [hasScene]); // the container only exists once the scene is shown

  // Track container width for resize handling
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const w = Math.round(entries[0].contentRect.width);
      if (w > 0) setContainerWidth(w);
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [hasScene]);

  useEffect(() => {
    if (!code || !canvasRef.current || !containerRef.current) return;

    // Prevent touch events from propagating to the parent scroll view.
    // Three.js OrbitControls uses pointer events, which don't suppress native
    // scroll gesture recognition on touch devices.
    const canvas = canvasRef.current;
    const preventDefault = (e: TouchEvent) => e.preventDefault();
    canvas.addEventListener("touchstart", preventDefault, { passive: false });
    canvas.addEventListener("touchmove", preventDefault, { passive: false });

    // Cleanup previous animation
    animControllerRef.current?.cleanup();
    animControllerRef.current = createAnimationController();

    setError(null);
    onSceneError(null);
    onSceneRendering(true);

    const w = containerWidth || containerRef.current.offsetWidth || 800;
    // Things the scene sets up outside the canvas (setupScene's handle and
    // toolbar) register their teardown here.
    const sceneCleanups: (() => void)[] = [];
    // New code is a new scene: forget the user's edits. The same code re-run
    // (a resize or fullscreen) gets them back.
    if (lastCodeRef.current !== code) {
      lastCodeRef.current = code;
      sceneStateRef.current = null;
      setSync("idle");
    }
    // A fresh scene starts from the transforms that came with the tool call
    // (the server's memory plus what the model passed back), so the user's
    // arrangement carries across renders. What the user did in this card wins.
    const passedBack = parseUserTransforms(userTransforms);
    const live = sceneStateRef.current;
    const bridge: SceneBridge = {
      restore:
        passedBack || live
          ? {
              changed: { ...passedBack, ...live?.changed },
              selected: live?.selected ?? null,
            }
          : null,
      onChange: (state) => {
        sceneStateRef.current = state;
        syncSceneState(state);
      },
    };
    // A fresh clock per run, keeping the user's play state and speed.
    const previous = clockRef.current;
    const clock = new PlaybackClock();
    clock.running = previous.running;
    clock.speed = previous.speed;
    clock.onUse = () => setClockUsed(true);
    clockRef.current = clock;
    setClockUsed(false);
    executeThreeCode(
      code,
      canvasRef.current,
      w,
      canvasHeight,
      animControllerRef.current.visibilityAwareRAF,
      sceneCleanups,
      bridge,
      clock,
      loadImage,
    ).catch((e) => {
      const msg = e instanceof Error ? e.message : "Unknown error";
      setError(msg);
      onSceneError(msg);
      onSceneRendering(false);
    });

    return () => {
      sceneCleanups.forEach((cleanup) => cleanup());
      canvas.removeEventListener("touchstart", preventDefault);
      canvas.removeEventListener("touchmove", preventDefault);
      animControllerRef.current?.cleanup();
      onSceneRendering(false);
    };
  }, [code, canvasHeight, containerWidth, syncSceneState, userTransforms, loadImage]);

  if (!hasScene) {
    return (
      <div style={containerStyle}>
        <LoadingShimmer height={height} code={partialCode} />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`threejs-container${isFullscreen ? " fullscreen" : ""}${hostContext?.deviceCapabilities?.touch ? " touch-device" : ""}`}
      style={containerStyle}
    >
      {/* The stage holds the canvas and everything laid over it, so the bars
          setupScene adds (it appends to the canvas's parent) stay on the
          canvas and never cover the action buttons below. */}
      <div className="scene-stage" style={{ height: canvasHeight }}>
      <canvas
        id="threejs-canvas"
        ref={canvasRef}
        style={{
          width: "100%",
          height: canvasHeight,
          borderRadius: isFullscreen ? 0 : "var(--border-radius-lg, 8px)",
          display: "block",
          touchAction: "none",
        }}
      />
      {error && <div className="error-overlay">Error: {error}</div>}
      {clockUsed && (
        <div className="scene-bar scene-playback">
          <button
            type="button"
            title={playing ? "Pause" : "Play"}
            onClick={togglePlay}
          >
            {playing ? "❚❚" : "▶"}
          </button>
          <button type="button" title="Playback speed" onClick={cycleSpeed}>
            {speed}×
          </button>
        </div>
      )}
      {sync !== "idle" && (
        <div
          className={`sync-badge ${sync}`}
          style={{
            top: 10 + (safeAreaInsets?.top ?? 0),
            right: (canFullscreen ? 58 : 10) + (safeAreaInsets?.right ?? 0),
          }}
        >
          {sync === "syncing" && "Syncing with Copilot…"}
          {sync === "synced" && "Synced with Copilot ✓"}
          {sync === "partial" && "Partly synced with Copilot"}
          {sync === "failed" && "Not synced with Copilot"}
        </div>
      )}
      <button
        className={`fullscreen-btn${canFullscreen ? " available" : ""}`}
        title={isFullscreen ? "Exit fullscreen" : "Toggle fullscreen"}
        onClick={toggleFullscreen}
        style={{
          top: 10 + (safeAreaInsets?.top ?? 0),
          right: 10 + (safeAreaInsets?.right ?? 0),
        }}
      >
        <svg
          className="expand-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
        </svg>
        <svg
          className="collapse-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
        </svg>
      </button>
      </div>
      {!isFullscreen && actions.length > 0 && (
        <div className="actions-row">
          {actions.map((text) => (
            <button
              key={text}
              type="button"
              className="action-btn"
              disabled={sending !== null}
              onClick={() => runAction(text)}
            >
              {sending === text ? "Sending…" : text}
            </button>
          ))}
          {sendError && <span className="action-error">{sendError}</span>}
        </div>
      )}
    </div>
  );
}
