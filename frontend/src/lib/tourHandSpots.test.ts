import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { getCamera, fitFramingToAspect } from "@/pages/studio/three-d/helpers";
import { roomExtents } from "@/lib/roomDims";
import { wallDefsFromVertices } from "@/lib/wallDefsFromVertices";
import { tourHandSpot, type TourHandRoom } from "./tourHandSpots";

type Vec3 = [number, number, number];
const FOV = 68;
/** The phone's 3D box in the WebView (iPhone 14 Pro, 390 × 844 with the header over it). */
const VIEW = { width: 390, height: 780 };

/** prod ac3dbc02, the classroom scan: five walls, turned ~34° off the axes (backend fixture). */
const CLASSROOM: TourHandRoom = {
  vertices: [[5113, 8436], [354, 5204], [0, 4055], [2751, 0], [8290, 3763]],
  wallIds: ["0", "1", "2", "3", "4"],
  heightM: 3.16,
};
const RECT: TourHandRoom = {
  vertices: [[0, 0], [4500, 0], [4500, 3600], [0, 3600]],
  wallIds: ["A", "B", "C", "D"],
  heightM: 2.7,
};

/** The camera the Studio stands at for this room on a phone: the corner view, fitted to the narrow canvas. */
function studioCamera(room: TourHandRoom, pose?: { position: Vec3; target: Vec3 }): THREE.PerspectiveCamera {
  const geometry = { walls: room.wallIds.map((id) => ({ id, length: 0, elements: [] })), vertices: room.vertices };
  const { W, D } = roomExtents(geometry as never);
  const aspect = VIEW.width / VIEW.height;
  const fitScale = aspect >= 1.6 ? 1 : Math.min(1.6 / aspect, 2.2);
  const p = pose ?? fitFramingToAspect(getCamera("corner", W, D, room.heightM), fitScale, Math.max(W, D) * 4 + 6);
  const camera = new THREE.PerspectiveCamera(FOV, aspect, 0.05, 200);
  camera.position.set(...p.position);
  camera.lookAt(...p.target);
  camera.updateMatrixWorld(true);
  return camera;
}

function toScreen(p: THREE.Vector3, camera: THREE.Camera) {
  const v = p.clone().project(camera);
  return { x: ((v.x + 1) / 2) * VIEW.width, y: ((1 - v.y) / 2) * VIEW.height };
}

/** Whether a screen point lies inside a screen polygon (even-odd). */
function inside(pt: { x: number; y: number }, poly: { x: number; y: number }[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/** The screen outline of every wall facing the camera (its inner face, floor to top). */
function wallFaces(room: TourHandRoom, camera: THREE.PerspectiveCamera) {
  const defs = Object.values(wallDefsFromVertices(room.vertices, room.wallIds));
  return defs
    .filter((w) => w.normal.dot(new THREE.Vector3(camera.position.x - w.midX, 0, camera.position.z - w.midZ)) > 0)
    .map((w) => {
      const h = w.length / 2;
      const a = new THREE.Vector3(w.midX - w.dirX * h, 0, w.midZ - w.dirZ * h);
      const b = new THREE.Vector3(w.midX + w.dirX * h, 0, w.midZ + w.dirZ * h);
      const up = new THREE.Vector3(0, room.heightM, 0);
      return [a, b, b.clone().add(up), a.clone().add(up)].map((p) => toScreen(p, camera));
    });
}

function floorOutline(room: TourHandRoom, camera: THREE.PerspectiveCamera) {
  const n = room.vertices.length;
  const cx = room.vertices.reduce((s, [x]) => s + x, 0) / n / 1000;
  const cz = room.vertices.reduce((s, [, z]) => s + z, 0) / n / 1000;
  return room.vertices.map(([x, z]) => toScreen(new THREE.Vector3(x / 1000 - cx, 0, z / 1000 - cz), camera));
}

describe("tourHandSpot", () => {
  it("the turned classroom on a phone: the old fixed spot (30% down the view) is off the walls — the bug", () => {
    const camera = studioCamera(CLASSROOM);
    const old = { x: VIEW.width / 2, y: 0.3 * VIEW.height };
    expect(wallFaces(CLASSROOM, camera).some((face) => inside(old, face))).toBe(false);
    const oldFloor = { x: VIEW.width / 2, y: 0.78 * VIEW.height };
    expect(inside(oldFloor, floorOutline(CLASSROOM, camera))).toBe(false);
  });

  for (const [name, room] of [["turned classroom", CLASSROOM], ["plain rectangle", RECT]] as const) {
    it(`${name}: the wall spot lands on a wall the camera sees, inside the view`, () => {
      const camera = studioCamera(room);
      const spot = tourHandSpot("wall", room, camera, VIEW);
      expect(spot).not.toBeNull();
      expect(spot!.x).toBeGreaterThan(0);
      expect(spot!.x).toBeLessThan(VIEW.width);
      expect(spot!.y).toBeGreaterThan(0);
      expect(spot!.y).toBeLessThan(VIEW.height);
      expect(wallFaces(room, camera).some((face) => inside(spot!, face))).toBe(true);
    });

    it(`${name}: the floor spot lands on the floor, inside the view`, () => {
      const camera = studioCamera(room);
      const spot = tourHandSpot("floor", room, camera, VIEW);
      expect(spot).not.toBeNull();
      expect(inside(spot!, floorOutline(room, camera))).toBe(true);
    });
  }

  it("follows the camera: turned to another side, the spots are worked out again and still land", () => {
    const camera = studioCamera(CLASSROOM, { position: [5, 4.5, -6], target: [0, 0.8, 0] });
    const wall = tourHandSpot("wall", CLASSROOM, camera, VIEW);
    expect(wall).not.toBeNull();
    expect(wallFaces(CLASSROOM, camera).some((face) => inside(wall!, face))).toBe(true);
    const floor = tourHandSpot("floor", CLASSROOM, camera, VIEW);
    expect(floor).not.toBeNull();
    expect(inside(floor!, floorOutline(CLASSROOM, camera))).toBe(true);
  });

  it("no room outline, or a camera looking away from the room: no spot (the page falls back)", () => {
    const camera = studioCamera(RECT);
    expect(tourHandSpot("wall", { ...RECT, vertices: [] }, camera, VIEW)).toBeNull();
    const away = studioCamera(RECT, { position: [0, 1.5, 0], target: [0, 30, 0.01] });
    expect(tourHandSpot("floor", RECT, away, VIEW)).toBeNull();
  });
});
