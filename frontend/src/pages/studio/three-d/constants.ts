import { DOOR_JAMB_DEPTH_MM } from "@/lib/newRoomFromWall";

/**
 * Module-level constants, lookup tables and small type aliases shared across
 * the 3D studio's room-rendering components. Split out of ThreeDPage.tsx —
 * see that file's header comment for the full picture.
 */

/**
 * Vertical field of view, degrees.
 *
 * 45 was too tight to see a room from inside it — the user asked for the view
 * a 0.6x zoom gives, and a zoom factor is a ratio of tangents:
 * 2 * atan(tan(45/2) / 0.6) = 68. Wide enough to take in a wall and both its
 * corners from across a small room, without the bulge a phone-camera 90 has.
 */
export const CAMERA_FOV = 68

// Walls are WIDTHLESS planes: surfaces sit exactly on the room boundary, so
// corners share their edge precisely (welded), and from outside the camera
// sees straight into the room (backface-culled) — dollhouse style.
export const WALL_T = 0;

// An exterior section only. The measured room, the wall UVs and every
// opening remain on the original, single-sided interior planes.
export const CUT_EDGE_M = 0.08;
export const BASE_DEPTH_M = 0.12;
export const CUT_EDGE_COLOR = '#e1d8ca';


// ─── Surface color defaults ───────────────────────────────────────────────────

export const CEILING_DEFAULT = "#D5D3CE";


// ─── Floor with canvas texture ────────────────────────────────────────────────

export const FLOOR_COLORS: Record<string, string> = {
  parquet: "#C9AB7E",
  laminate: "#B8906A",
  tile: "#D8D8D0",
  concrete: "#9E9E9E",
};

/** The floor's base colour as drawn: the room's old floor colour when effectiveDesignState put it
 *  there («Hozirgi holat», render-only), else the type's colour. */
export function floorBaseColor(ds: { floorType: string; renderFloorColor?: string }): string {
  return ds.renderFloorColor ?? FLOOR_COLORS[ds.floorType] ?? FLOOR_COLORS.parquet;
}


// Bare-screed placeholder shown until the user actually visits Pol and picks
// something — a plank/tile pattern no one chose read as a rendering bug
// (z-fighting/UV artifact), not as "here's your default floor".
export const UNCONFIGURED_FLOOR_COLOR = "#DCD7CC";


// ─── Wall with door/window openings ──────────────────────────────────────────

export const WALLPAPER_WIDTH_M = 1.06 // standard roll width


// ─── Opening reveal (wall-thickness illusion) ────────────────────────────────
// Interior walls render as widthless planes (WALL_T = 0), so an opening pasted
// onto the wall plane reads as paper. EVERY opening — window, balcony door and
// door alike — therefore gets a reveal: flat surfaces extending this far
// OUTWARD (away from the room) from the interior wall face, which fakes a
// 200 mm-thick wall, with the opening's own frame and its sash/leaf sitting at
// the reveal's outer edge.
// Reveal depth in metres — the doorway's jamb, which is also the gap between
// two rooms sharing a wall. One source: lib/newRoomFromWall's DOOR_JAMB_DEPTH_MM.
export const OPENING_REVEAL_D = DOOR_JAMB_DEPTH_MM / 1000;

// Wall-normal offset (from the interior wall plane, outward) at which the
// window sashes and glass are centred: 5 mm inside the reveal's exterior
// edge, so the flat sash faces sit just in front of the flat frame ring that
// WallComponents places flush with that edge (2 mm of clear separation — no
// coplanar faces). Shared by WallComponents and DoorLeaves so both agree.
// (A door leaf is a real 40 mm slab, so DoorLeaves derives its own recess
// from LEAF_T instead — see DOOR_LEAF_RECESS there.)
export const WINDOW_SASH_RECESS = OPENING_REVEAL_D - 0.005;

/**
 * How deep THIS opening's reveal is, metres.
 *
 * `OPENING_REVEAL_D` everywhere except an opening in a partition shared with
 * a neighbouring room, which carries the measured gap between the two faces
 * (`revealDepthMm`, set by lib/borrowedOpenings on the geometry the shell is
 * rendered from). Rooms already in users' flats stand 20, 100 or 150 mm apart,
 * not the 200 mm of `DOOR_JAMB_DEPTH_MM`, and the user can type any wall
 * thickness; a fixed reveal over- or under-shoots every one of those, so the
 * one lining a shared doorway gets spans the real partition instead. The
 * frame, the leaf and the sash all hang from this same depth so they stay at
 * the lining's outer edge.
 */
export function openingRevealDepth(el: { revealDepthMm?: number }): number {
  return el.revealDepthMm && el.revealDepthMm > 0 ? el.revealDepthMm / 1000 : OPENING_REVEAL_D;
}


// ─── Wall-mounted electrical devices ─────────────────────────────────────────

// Plate sizes from the Chameleon range these are modelled on (see
// Faceplates.tsx): the 80 mm square plate carries one gang OR two — a
// two-gang switch is two rockers on one plate, not a wider plate — and two
// sockets side by side need the 150 mm one.
export const ELECTRICAL_DIMS: Record<string, { w: number; h: number }> = {
  switch1:      { w: 0.081, h: 0.081 },
  switch2:      { w: 0.081, h: 0.081 },
  socket1:      { w: 0.081, h: 0.081 },
  socket2:      { w: 0.152, h: 0.081 },
  socket_media: { w: 0.152, h: 0.081 },
  // a cooker's 32 A outlet: one socket on the square plate
  socket_power: { w: 0.081, h: 0.081 },
  // panel is a cabinet, not a thin faceplate
  panel:        { w: 0.40, h: 0.50 },
  // a split unit's indoor half — a long shallow box, not a faceplate
  ac:           { w: 0.90, h: 0.30 },
}


/** For meshes that must stay in the scene but out of every pick. */
export const noRaycast = () => {}


export type RoomSide = 'north' | 'south' | 'east' | 'west';


// Flat approximation of each floor finish — the real per-type PBR textures
// (WoodFloor) are only built for the active room; a sibling preview gets a
// representative colour instead of loading a second full material pipeline.
export const SIBLING_FLOOR_COLOR_BY_TYPE: Record<string, string> = {
  parquet: '#C9A06B',
  tile: '#E8E8E8',
  laminate: '#B98D5D',
  concrete: '#9B9B9B',
}

export const SIBLING_FLOOR_COLOR_DEFAULT = '#D9C9A8'



// ─── View presets ─────────────────────────────────────────────────────────────

export type ViewPreset = "corner" | "front" | "back" | "top";
