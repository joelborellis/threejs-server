/**
 * Looks: studio lighting (image-based reflections with no external files)
 * and 3D text from a bundled typeface. Exposed to scene code as globals.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
import { Font, type FontData } from "three/examples/jsm/loaders/FontLoader.js";
import helvetikerRegular from "three/examples/fonts/helvetiker_regular.typeface.json";
import helvetikerBold from "three/examples/fonts/helvetiker_bold.typeface.json";

export { TextGeometry, Font };

/** Bundled typefaces, ready for TextGeometry. */
export const fonts = {
  regular: new Font(helvetikerRegular as unknown as FontData),
  bold: new Font(helvetikerBold as unknown as FontData),
};

export interface StudioOptions {
  /** Strength of the reflections. Default 1. */
  intensity?: number;
  /** Switch the renderer to ACES filmic tone mapping unless it already has tone mapping. Default true. */
  toneMapping?: boolean;
}

/**
 * Gives metals, glass and glossy materials something to reflect: a neutral
 * studio room rendered into an environment map. Keep a DirectionalLight for
 * shape and shadows. Returns the environment texture.
 */
export function applyStudioLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  { intensity = 1, toneMapping = true }: StudioOptions = {},
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = texture;
  scene.environmentIntensity = intensity;
  if (toneMapping && renderer.toneMapping === THREE.NoToneMapping) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
  }
  return texture;
}

export interface TextOptions {
  /** Letter height in scene units. Default 1. */
  size?: number;
  /** Extrusion depth. Default a quarter of the size. */
  depth?: number;
  /** "bold" (default) or "regular". */
  font?: keyof typeof fonts;
  color?: THREE.ColorRepresentation;
  metalness?: number;
  roughness?: number;
  /** Use your own material instead of the default MeshStandardMaterial. */
  material?: THREE.Material;
  /** Rounded edges. Default true. */
  bevel?: boolean;
  curveSegments?: number;
}

/**
 * A centered mesh of extruded 3D text. Line breaks work. Position it like
 * any mesh: `const title = makeText("Hello", { size: 1 }); title.position.y = 2;`
 */
export function makeText(text: string, options: TextOptions = {}): THREE.Mesh {
  const {
    size = 1,
    depth = size * 0.25,
    font = "bold",
    color = 0xffffff,
    metalness = 0.3,
    roughness = 0.35,
    bevel = true,
    curveSegments = 6,
  } = options;
  const geometry = new TextGeometry(text, {
    font: fonts[font] ?? fonts.bold,
    size,
    depth,
    curveSegments,
    bevelEnabled: bevel,
    bevelThickness: size * 0.03,
    bevelSize: size * 0.02,
    bevelSegments: 3,
  });
  geometry.center();
  const material =
    options.material ??
    new THREE.MeshStandardMaterial({ color, metalness, roughness });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = text;
  mesh.castShadow = true;
  return mesh;
}
