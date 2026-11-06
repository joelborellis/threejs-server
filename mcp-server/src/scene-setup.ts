/**
 * setupScene: registers a scene with the card. The named objects become
 * selectable (click) and, by default, editable with a TransformControls handle
 * (move / rotate / scale), while dragging empty space still orbits the camera.
 * Optional labels pin a caption above each object, and when camera controls
 * are given the card adds view buttons (Fit, Front, Top, Iso), auto-orbit and
 * a tour. Every change is reported to the card, which passes it on to the
 * model, and the user's transforms survive a re-run of the same code.
 * Exposed to scene code as a global so the model doesn't write this itself.
 */
import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import {
  CSS2DObject,
  CSS2DRenderer,
} from "three/examples/jsm/renderers/CSS2DRenderer.js";

export type Mode = "translate" | "rotate" | "scale";
export type ViewName = "fit" | "front" | "side" | "top" | "iso";

/** What the view buttons need from the camera controls (OrbitControls has it all). */
export interface CameraControls {
  enabled: boolean;
  target?: THREE.Vector3;
  update?: () => void;
  autoRotate?: boolean;
  autoRotateSpeed?: number;
}

export interface SetupSceneOptions {
  scene: THREE.Scene;
  camera: THREE.Camera;
  renderer: THREE.WebGLRenderer;
  /** Camera controls (usually OrbitControls), paused while a handle is dragged. */
  controls?: CameraControls;
  /**
   * Objects the user may select and change, by name: `{ table, chair, lamp }`.
   * Clicking a child mesh selects the listed parent, so a Group moves as one.
   * An array works too; names then come from `object.name`.
   */
  objects?:
    | Record<string, THREE.Object3D | undefined>
    | (THREE.Object3D | undefined)[];
  /** Let the user move, rotate and scale the objects. Default true. */
  editable?: boolean;
  /** Starting tool. Default "translate". */
  mode?: Mode;
  /** Show the toolbar (tools and the selected object's name). Default true. */
  toolbar?: boolean;
  /**
   * Captions pinned above objects. `true` labels every registered object with
   * its name; a map gives the text per name: `{ core: "Core: fusion happens here" }`.
   * Clicking a label selects its object.
   */
  labels?: boolean | Record<string, string>;
  /** Show the view buttons (Fit, Front, Top, Iso, Orbit, Tour). Default true with controls. */
  views?: boolean;
  /** Called when the selection changes. */
  onSelect?: (object: THREE.Object3D | null, name: string | null) => void;
}

export interface SceneHandle {
  /** The registered objects by name. */
  objects: Record<string, THREE.Object3D>;
  /** The handle, or null when the scene isn't editable. */
  transform: TransformControls | null;
  select(target: THREE.Object3D | string | null): void;
  setMode(mode: Mode): void;
  /** Glide the camera to a preset view. */
  view(name: ViewName): void;
  /** Start or stop the tour through the views. */
  tour(on?: boolean): void;
  /** Turn auto-orbit on or off. */
  autoOrbit(on?: boolean): void;
  /** Undo the last drag. Returns false when there's nothing to undo. */
  undo(): boolean;
  readonly selected: THREE.Object3D | null;
  readonly selectedName: string | null;
}

type Vec3 = [number, number, number];

export interface ObjectState {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

/** What the user did to the scene; the card sends this to the model. */
export interface SceneState {
  /** Names of all registered objects. */
  names: string[];
  /** Current transforms of the objects the user changed. */
  changed: Record<string, ObjectState>;
  selected: string | null;
}

/** How setupScene talks to the card. */
export interface SceneBridge {
  /**
   * Transforms to put back: the user's edits when the same code runs again
   * (e.g. after fullscreen), or the ones that came with the tool call for a
   * new scene. Parts may be missing in the latter.
   */
  restore: {
    changed: Record<string, Partial<ObjectState>>;
    selected: string | null;
  } | null;
  onChange(state: SceneState): void;
}

const MODES: { mode: Mode; label: string; key: string }[] = [
  { mode: "translate", label: "Move", key: "w" },
  { mode: "rotate", label: "Rotate", key: "e" },
  { mode: "scale", label: "Scale", key: "r" },
];

// Pointer movement (px) above which a press counts as a drag, not a click.
const CLICK_SLOP = 4;
const SELECTION_COLOR = 0xffc83d;
const UNDO_LIMIT = 50;
const VIEW_GLIDE_MS = 900;
const TOUR_STEP_MS = 2600;
const TOUR_ORDER: ViewName[] = ["fit", "front", "side", "top", "iso"];

// Camera directions for the presets, relative to the subject's center.
const VIEW_DIRECTIONS: Record<ViewName, Vec3> = {
  fit: [1, 0.8, 1],
  iso: [1, 0.8, 1],
  front: [0, 0.3, 1],
  side: [1, 0.3, 0],
  top: [0, 1, 0.001],
};

/** Returns setupScene bound to one scene run; `cleanups` runs when that run ends. */
export function createSetupScene(
  cleanups: (() => void)[],
  bridge: SceneBridge,
) {
  return function setupScene(options: SetupSceneOptions): SceneHandle {
    const { scene, camera, renderer, controls } = options;
    const dom = renderer.domElement;
    const stage = dom.parentElement ?? document.body;
    const objects = nameObjects(options.objects);
    const names = Object.keys(objects);
    const registered = new Set(Object.values(objects));
    const nameOf = (object: THREE.Object3D | null) =>
      object ? (names.find((n) => objects[n] === object) ?? null) : null;
    const editable = options.editable !== false && names.length > 0;

    // Put back what the user did before the code re-ran.
    const changed = new Set<string>();
    for (const [name, state] of Object.entries(bridge.restore?.changed ?? {})) {
      const object = objects[name];
      if (!object) continue;
      if (state.position) object.position.fromArray(state.position);
      if (state.rotation) object.rotation.set(...state.rotation);
      if (state.scale) object.scale.fromArray(state.scale);
      changed.add(name);
    }

    const snapshot = (): SceneState => ({
      names,
      changed: Object.fromEntries(
        [...changed].map((name) => [name, stateOf(objects[name])]),
      ),
      selected: nameOf(selected),
    });
    const emit = () => bridge.onChange(snapshot());

    // Work the card does each frame, hooked into the scene's own render call
    // so it stays in step with the scene's loop: camera glides before the
    // frame, labels after it.
    const frameTasks = new Set<() => void>();
    let labelRenderer: CSS2DRenderer | null = null;
    const originalRender = renderer.render;
    renderer.render = function (
      this: THREE.WebGLRenderer,
      s: THREE.Object3D,
      c: THREE.Camera,
    ) {
      if (s === scene) for (const task of [...frameTasks]) task();
      originalRender.call(this, s, c);
      if (s === scene && labelRenderer) labelRenderer.render(scene, c);
    } as typeof renderer.render;
    cleanups.push(() => {
      delete (renderer as { render?: unknown }).render;
    });

    // The handle, only when editing is on.
    const undoStack: { name: string; state: ObjectState }[] = [];
    let transform: TransformControls | null = null;
    if (editable) {
      transform = new TransformControls(camera, dom);
      transform.setMode(options.mode ?? "translate");
      scene.add(transform.getHelper());
      transform.addEventListener("dragging-changed", (event) => {
        if (controls) controls.enabled = !event.value;
        const name = nameOf(selected);
        if (!selected || !name) return;
        if (event.value) {
          undoStack.push({ name, state: stateOf(selected) });
          if (undoStack.length > UNDO_LIMIT) undoStack.shift();
          updateToolbar();
        } else {
          changed.add(name);
          emit();
        }
      });
    }
    const setSnap = (on: boolean) => {
      transform?.setTranslationSnap(on ? 0.5 : null);
      transform?.setRotationSnap(on ? THREE.MathUtils.degToRad(15) : null);
      transform?.setScaleSnap(on ? 0.25 : null);
    };
    const undo = () => {
      const last = undoStack.pop();
      if (!last) return false;
      const object = objects[last.name];
      object.position.fromArray(last.state.position);
      object.rotation.set(...last.state.rotation);
      object.scale.fromArray(last.state.scale);
      changed.add(last.name);
      updateToolbar();
      emit();
      return true;
    };

    // A box around the selected object, so selection shows even without a handle.
    const box = new THREE.BoxHelper(new THREE.Object3D(), SELECTION_COLOR);
    box.material.depthTest = false;
    box.material.transparent = true;
    box.material.opacity = 0.85;
    box.renderOrder = 999;
    box.frustumCulled = false;
    box.onBeforeRender = () => box.update();
    const cardObjects = new Set<THREE.Object3D>([box]);
    if (transform) cardObjects.add(transform.getHelper());

    let selected: THREE.Object3D | null = null;
    const select = (target: THREE.Object3D | string | null) => {
      const object =
        typeof target === "string" ? (objects[target] ?? null) : target;
      selected = object;
      if (object) {
        transform?.attach(object);
        box.setFromObject(object);
        scene.add(box);
      } else {
        transform?.detach();
        scene.remove(box);
      }
      updateToolbar();
      for (const [name, el] of labelElements) {
        el.classList.toggle("selected", objects[name] === object);
      }
      options.onSelect?.(object, nameOf(object));
      emit();
    };

    // A click (not a drag) on a registered object selects it; on empty space,
    // it clears the selection. Presses that start on the handle are ignored.
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let press: { x: number; y: number; onHandle: boolean } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      stopTour();
      // TransformControls has already run its own pointerdown, so `axis` is
      // set when the press is on the handle.
      press = { x: e.clientX, y: e.clientY, onHandle: transform?.axis != null };
    };
    const onPointerUp = (e: PointerEvent) => {
      const start = press;
      press = null;
      if (!start || start.onHandle || names.length === 0) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP) {
        return;
      }
      const rect = dom.getBoundingClientRect();
      pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects([...registered], true)[0];
      select(hit ? registeredAncestor(hit.object) : null);
    };
    const registeredAncestor = (object: THREE.Object3D) => {
      let current: THREE.Object3D | null = object;
      while (current && !registered.has(current)) current = current.parent;
      return current ?? object;
    };
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointerup", onPointerUp);

    // Labels: HTML captions that follow their object, drawn after each frame.
    const labelElements = new Map<string, HTMLDivElement>();
    const labelObjects: CSS2DObject[] = [];
    const labelSpec = options.labels;
    if (labelSpec && names.length > 0) {
      labelRenderer = new CSS2DRenderer();
      labelRenderer.setSize(dom.clientWidth, dom.clientHeight);
      labelRenderer.domElement.className = "scene-labels";
      stage.appendChild(labelRenderer.domElement);
      scene.updateMatrixWorld(true);
      const entries: [string, string][] =
        labelSpec === true
          ? names.map((n) => [n, n])
          : Object.entries(labelSpec).filter(([n]) => n in objects);
      for (const [name, text] of entries) {
        const object = objects[name];
        const el = document.createElement("div");
        el.className = "scene-label";
        el.textContent = text;
        el.addEventListener("pointerdown", (e) => e.stopPropagation());
        el.addEventListener("click", () => select(object));
        const label = new CSS2DObject(el);
        label.center.set(0.5, 1);
        label.position.copy(topOf(object));
        object.add(label);
        labelElements.set(name, el);
        labelObjects.push(label);
      }
    }

    // Camera views, auto-orbit and the tour, when the controls allow it.
    const target = controls?.target;
    const perspective = camera as THREE.PerspectiveCamera;
    const hasViews =
      options.views !== false && !!target && perspective.isPerspectiveCamera;
    let glide: (() => void) | null = null;
    const goTo = (position: THREE.Vector3, lookAt: THREE.Vector3) => {
      if (!target) return;
      if (glide) frameTasks.delete(glide);
      const fromPos = camera.position.clone();
      const fromTarget = target.clone();
      const start = performance.now();
      glide = () => {
        const t = Math.min(1, (performance.now() - start) / VIEW_GLIDE_MS);
        const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        camera.position.lerpVectors(fromPos, position, k);
        target.lerpVectors(fromTarget, lookAt, k);
        camera.lookAt(target);
        if (t >= 1 && glide) {
          frameTasks.delete(glide);
          glide = null;
        }
      };
      frameTasks.add(glide);
    };
    const subjectBounds = () => {
      const bounds = new THREE.Box3();
      const pool = names.length > 0 ? Object.values(objects) : [scene];
      for (const root of pool) {
        root.traverse((o) => {
          if (!(o as THREE.Mesh).isMesh) return;
          for (let p: THREE.Object3D | null = o; p; p = p.parent) {
            if (cardObjects.has(p)) return;
          }
          bounds.expandByObject(o);
        });
      }
      if (bounds.isEmpty()) {
        bounds.setFromCenterAndSize(
          new THREE.Vector3(),
          new THREE.Vector3(2, 2, 2),
        );
      }
      return bounds;
    };
    const view = (name: ViewName) => {
      if (!hasViews || !target) return;
      const bounds = subjectBounds();
      const center = bounds.getCenter(new THREE.Vector3());
      const radius = bounds.getSize(new THREE.Vector3()).length() / 2;
      const vFov = THREE.MathUtils.degToRad(perspective.fov);
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * perspective.aspect);
      const distance = (radius / Math.sin(Math.min(vFov, hFov) / 2)) * 1.08;
      const direction = new THREE.Vector3(...VIEW_DIRECTIONS[name]).normalize();
      goTo(center.clone().addScaledVector(direction, distance), center);
    };
    const autoOrbit = (on = !controls?.autoRotate) => {
      if (!controls) return;
      controls.autoRotate = on;
      if (on && controls.autoRotateSpeed === undefined) {
        controls.autoRotateSpeed = 1.5;
      }
      updateViewBar();
    };
    let tourTimer: number | undefined;
    let tourOn = false;
    const stopTour = () => {
      if (!tourOn) return;
      tourOn = false;
      window.clearTimeout(tourTimer);
      updateViewBar();
    };
    const tour = (on = !tourOn) => {
      if (!on) return stopTour();
      if (!hasViews) return;
      tourOn = true;
      autoOrbit(false);
      let step = 0;
      const next = () => {
        if (!tourOn) return;
        if (step >= TOUR_ORDER.length) {
          tourOn = false;
          autoOrbit(true);
          return;
        }
        view(TOUR_ORDER[step++]);
        tourTimer = window.setTimeout(next, TOUR_STEP_MS);
      };
      next();
      updateViewBar();
    };

    // Bars: tools top-left, views bottom-left (the card's own controls are on the right).
    const bar =
      options.toolbar === false || names.length === 0
        ? null
        : createToolbar(stage, editable, (mode) => setMode(mode), undo);
    const viewBar = hasViews
      ? createViewBar(stage, { view, autoOrbit, tour })
      : null;
    const setMode = (mode: Mode) => {
      transform?.setMode(mode);
      updateToolbar();
    };
    function updateToolbar() {
      if (!bar) return;
      const name = nameOf(selected);
      bar.label.textContent = name
        ? name
        : editable
          ? "Click an object to edit it"
          : "Click an object to select it";
      bar.label.style.fontWeight = name ? "600" : "normal";
      for (const button of bar.buttons) {
        button.classList.toggle("active", button.dataset.mode === transform?.mode);
      }
      if (bar.undo) bar.undo.disabled = undoStack.length === 0;
    }
    function updateViewBar() {
      if (!viewBar) return;
      viewBar.orbit.classList.toggle("active", !!controls?.autoRotate);
      viewBar.tour.classList.toggle("active", tourOn);
    }
    updateToolbar();
    updateViewBar();

    // Keyboard: W/E/R tools, Esc deselects, Shift snaps, Ctrl+Z undoes.
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.key === "Shift") return setSnap(true);
      if (e.key === "Escape" && selected) {
        e.stopPropagation();
        return select(null);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (undo()) e.preventDefault();
        return;
      }
      if (!editable || e.ctrlKey || e.metaKey || e.altKey) return;
      const mode = MODES.find((m) => m.key === e.key.toLowerCase());
      if (mode) setMode(mode.mode);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift") setSnap(false);
    };
    const onBlur = () => setSnap(false);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);

    cleanups.push(() => {
      stopTour();
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      if (transform) {
        transform.detach();
        scene.remove(transform.getHelper());
        transform.dispose();
      }
      scene.remove(box);
      box.geometry.dispose();
      box.material.dispose();
      for (const label of labelObjects) label.removeFromParent();
      labelRenderer?.domElement.remove();
      bar?.root.remove();
      viewBar?.root.remove();
    });

    // Tell the card what's registered (which also clears stale state from an
    // earlier scene). Re-selecting restores the selection after a re-run.
    if (bridge.restore?.selected && objects[bridge.restore.selected]) {
      select(bridge.restore.selected);
    } else if (names.length > 0) {
      emit();
    }

    return {
      objects,
      transform,
      select,
      setMode,
      view,
      tour,
      autoOrbit,
      undo,
      get selected() {
        return selected;
      },
      get selectedName() {
        return nameOf(selected);
      },
    };
  };
}

function nameObjects(
  input: SetupSceneOptions["objects"],
): Record<string, THREE.Object3D> {
  const objects: Record<string, THREE.Object3D> = {};
  const entries: [string, unknown][] = Array.isArray(input)
    ? input.map((o, i) => [o?.name || `object${i + 1}`, o])
    : Object.entries(input ?? {});
  for (const [name, value] of entries) {
    if (value && (value as THREE.Object3D).isObject3D) {
      const object = value as THREE.Object3D;
      if (!object.name) object.name = name;
      objects[name] = object;
    } else {
      console.warn(
        `[threejs] setupScene: "${name}" is not a THREE.Object3D, skipped`,
      );
    }
  }
  return objects;
}

function stateOf(object: THREE.Object3D): ObjectState {
  return {
    position: object.position.toArray() as Vec3,
    rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
    scale: object.scale.toArray() as Vec3,
  };
}

/** The top-center of an object's bounds, in its own local space. */
function topOf(object: THREE.Object3D): THREE.Vector3 {
  const bounds = new THREE.Box3().setFromObject(object);
  if (bounds.isEmpty()) return new THREE.Vector3();
  const top = new THREE.Vector3(
    (bounds.min.x + bounds.max.x) / 2,
    bounds.max.y,
    (bounds.min.z + bounds.max.z) / 2,
  );
  return object.worldToLocal(top);
}

function makeButton(text: string, title: string, onClick: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.title = title;
  button.addEventListener("click", onClick);
  return button;
}

function createToolbar(
  stage: HTMLElement,
  editable: boolean,
  onMode: (mode: Mode) => void,
  onUndo: () => void,
) {
  const root = document.createElement("div");
  root.className = "scene-bar scene-toolbar";
  const buttons = editable
    ? MODES.map(({ mode, label, key }) => {
        const button = makeButton(label, `${label} (${key.toUpperCase()})`, () =>
          onMode(mode),
        );
        button.dataset.mode = mode;
        root.appendChild(button);
        return button;
      })
    : [];
  const undo = editable ? makeButton("↶", "Undo (Ctrl+Z)", onUndo) : null;
  if (undo) {
    undo.className = "scene-undo";
    root.appendChild(undo);
  }
  const label = document.createElement("span");
  label.className = "scene-toolbar-label";
  root.appendChild(label);
  stage.appendChild(root);
  return { root, buttons, undo, label };
}

function createViewBar(
  stage: HTMLElement,
  actions: {
    view: (name: ViewName) => void;
    autoOrbit: () => void;
    tour: () => void;
  },
) {
  const root = document.createElement("div");
  root.className = "scene-bar scene-views";
  const views: [ViewName, string][] = [
    ["fit", "Fit"],
    ["front", "Front"],
    ["top", "Top"],
    ["iso", "Iso"],
  ];
  for (const [name, text] of views) {
    root.appendChild(makeButton(text, `${text} view`, () => actions.view(name)));
  }
  const orbit = makeButton("Orbit", "Auto-orbit", () => actions.autoOrbit());
  const tour = makeButton("Tour", "Tour the views", () => actions.tour());
  root.append(orbit, tour);
  stage.appendChild(root);
  return { root, orbit, tour };
}
