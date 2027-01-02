import * as THREE from "three";
import { FLOOR, FOV, LIGHT, fitCamera, sceneColors, type MeshSpec } from "./scene";

/** 16:9, enough for a picture 80 mm high on paper. */
const SIZE = { width: 1600, height: 900 };

/**
 * The cabinets as a picture for the PDF, drawn apart from the view on the page: the same whichever
 * pane is open, however small the view is or if it is hidden. null where there is nothing to draw,
 * or no WebGL to draw it with.
 */
export function cabinetPicture(specs: MeshSpec[], thumbnail = false): string | null {
  if (specs.length === 0) return null;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  const box = new THREE.BoxGeometry(1, 1, 1);
  const paints = new Map<string, THREE.MeshStandardMaterial>();
  const floor = new THREE.GridHelper(FLOOR.size, FLOOR.squares, ...sceneColors("day").grid);
  try {
    renderer.setPixelRatio(1);
    const { width, height } = thumbnail ? { width: 400, height: 400 } : SIZE;
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping; // as the view on the page has it
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xffffff, LIGHT.sun);
    sun.position.set(...LIGHT.sunAt);
    scene.add(new THREE.AmbientLight(0xffffff, LIGHT.ambient), sun);
    if (thumbnail) scene.background = new THREE.Color(0xffffff);
    else scene.add(floor);
    for (const { position, size, color } of specs) {
      if (!paints.has(color)) paints.set(color, new THREE.MeshStandardMaterial({ color }));
      const mesh = new THREE.Mesh(box, paints.get(color));
      mesh.position.set(...position);
      mesh.scale.set(...size);
      scene.add(mesh);
    }
    const camera = new THREE.PerspectiveCamera(FOV, width / height, 0.1, 1000);
    const { position, target } = fitCamera(specs, FOV, camera.aspect);
    camera.position.set(...position);
    camera.lookAt(...target);
    renderer.render(scene, camera);
    return thumbnail ? renderer.domElement.toDataURL("image/jpeg", 0.85) : renderer.domElement.toDataURL("image/png");
  } catch {
    return null;
  } finally {
    box.dispose();
    floor.dispose();
    for (const paint of paints.values()) paint.dispose();
    renderer.dispose();
    renderer.forceContextLoss(); // a browser keeps only a handful of them
  }
}
