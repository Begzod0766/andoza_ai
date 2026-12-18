# Studio colour accuracy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A material in the Studio shows on screen at its own colour (photo mean or paint hex, ±10 % luminance, no hue shift), day and night, without the room going flat.

**Architecture:** One calibration in `lib/roomLightRig.ts`: Khronos PBR Neutral tone mapping at an exposure matched to the old ACES 1.15 in the shadows and mid-tones (so sky, HDRI backdrops, emissive bulbs and UI keep their look), plus one gain on every analytic room light (sun, fills, lamps, lights-off fill) solved so a white Lambert wall away from the sun lands on its albedo. All light ratios stay as today, so the shading structure is unchanged; only the curve and the level move. #585's wallpaper gain falls to exactly 1 and is removed.

**Tech Stack:** three 0.165, react-three-fiber 8, vitest, Vite.

**Spec:** `docs/superpowers/specs/2026-12-18-studio-colour-accuracy-design.md`

## Global Constraints

- Phone layout 375×812 is primary.
- three 0.165 and react-three-fiber 8: no upgrade. Frontend only.
- Do not touch `radialMenuItems.tsx`, `SurfaceRadialMenu.tsx`, `LoginBackground.tsx`.
- No paid AI render; measure the canvas capture only.
- Screenshots go to the side-session notes folder, never the repo.

## Derivation (decided here, implemented in Task 2)

- Neutral is `x − 0.04` for 0.08 < x < 0.76 and has a toe below 0.08.
- `STUDIO_TONE_MAPPING_EXPOSURE = 1.5`. This matches `aces(x, 1.15)` within ±0.025 for linear x ∈ [0.05, 0.4].
- `ROOM_WHITE_SCREEN_GAIN K`: the exposure × irradiance / π that a white wall gets. Solve it minimax so photo means sRGB 0.4–1.0 come back within ±6.5 %. K ≈ 1.175.
- `ROOM_LIGHT_GAIN = K·π / (exposure · luminance(referenceWallIrradiance))` ≈ 2.0 (as built). Every analytic studio light (fills, sun, wall shape fill) is multiplied by it; the lamps get their own daylight gain (0.33) instead, and full strength with the scene light off.

## Review Focus

- A white tile or white furniture in the sun patch must not clip to a flat blob. Neutral's shoulder must keep a gradient; check in the screenshots.
- The lights-off mode (`sceneLightOn=false`) with lamps must not blow out (lamps keep ×1 there, fills unchanged). Check it in the browser.
- The moonrise sky backdrop must look like the same moonrise: horizon about 172, zenith deep navy. `backgroundIntensity` is re-solved for the new curve.
- On the shared page (`BrandedSky`) and the walkthrough (HDRI env 0.35), the HDRI backdrop stays unscaled by the light gain. It sees only the exposure, which is matched to ACES.
- Dark materials (sRGB < 100) are crushed by Neutral's toe. They come out darker than the photo. Measure and report it.

---

### Task 1: Before-measurement harness (scratch only, not committed)

- [ ] Add a dev-only route page, uncommitted, that mounts the real `Wall`/`RoomScene`, `SceneLighting`, `MoonriseSky` and the renderer settings. Render at 375×812 and read canvas pixels for each surface listed in the spec at 13:00 and 22:42.
- [ ] Record the before table in the notes folder.

### Task 2: Calibration in `lib/roomLightRig.ts` + tests

**Files:** Modify `src/lib/roomLightRig.ts` and `src/lib/moonriseSky.ts` (add `neutralToneMap`). Test `src/lib/__tests__/roomColourCalibration.test.ts`, which replaces `wallpaperPhotoTone.test.ts`.

**Produces:** `STUDIO_TONE_MAPPING` (`THREE.NeutralToneMapping`), `STUDIO_TONE_MAPPING_EXPOSURE`, `ROOM_LIGHT_GAIN`, `referenceWallIrradiance()`, `renderedSurfaceSrgb(albedoSrgb, irradiance?)` and `neutralToneMap(rgb, exposure)`.

- [ ] Write the tests:
  - `neutralToneMap` matches the GLSL at 0, 0.05, 0.5 and 2.
  - The four shop papers (Jakon 135/138/137, Jahon 154/154/150, Begi 165/170/171, Elpe 173/177/177) come back within ±10 % luma.
  - Paint #FFFFFF is ≥ 230; #808080 and a saturated colour (#C0392B) are within ±10 %, with hue within 5°.
  - `ROOM_LIGHT_GAIN` equals the solve.
  - The exposure matches ACES 1.15 within 0.03 on [0.05, 0.4].
- [ ] Implement and run `npx vitest run src/lib/__tests__/roomColourCalibration.test.ts`. Expect PASS.

### Task 3: Wire it in

- [ ] Use `STUDIO_TONE_MAPPING` and `STUDIO_TONE_MAPPING_EXPOSURE` in `ThreeDCanvasScene`, `SharedRoomPage` and `WalkthroughPage`.
- [ ] Multiply by `ROOM_LIGHT_GAIN`:
  - in `SceneLighting`: sun, hemisphere and ambient;
  - in `ThreeDCanvasScene`: the lights-off fill;
  - in `LightingComponents`: the four emitters.
- [ ] Re-solve `MOONRISE_BACKGROUND_INTENSITY` so the horizon still tone-maps to 172. Scale `MOONRISE_ENVIRONMENT_INTENSITY` so its on-screen specular is unchanged.
- [ ] Delete `lib/wallpaperPhotoTone.ts` and the wallpaper material colour in `WallComponents`.
- [ ] Update `moonriseSky.test.ts` and `defaultRoomLights.test.ts` to the new pipeline. Re-pin values only after checking that each still states its intent.
- [ ] Run the full vitest suite, `tsc --noEmit` and lint. Commit.

### Task 4: After-measurement, screenshots, PR

- [ ] Re-run the harness for the same table.
- [ ] Make composites: photo | before | after, at 13:00 and 22:42, plus furniture before/after.
- [ ] Judge the anti-goals by eye.
- [ ] Open the PR with the table, then wait for CI.

## As built — changes found during execution

- **Wall shape fill replaces `shadeCovering`.** The per-wall 0.92/0.82 colour factors darkened paint before it reached the light, so paint could never meet its colour. Two shadowless level directional lights (`WALL_SHAPE_FILL_INTENSITY` 0.25 × ambient) light walls A/C and not B/D; K is solved jointly over both kinds of wall.
- **Lamp daylight gain.** Under the linear Neutral mid-range, the default IES array would make the floor a third brighter than its photo; `ROOM_DAYLIGHT_LAMP_GAIN` = 0.33 via `LampGainContext` (1 with the scene light off).
- **Plaster data maps pinned linear.** R3F 8's `applyProps` sets `colorSpace = sRGB` on every RGBA8 texture prop, including normal and ARM maps, which tilted the plaster normals ~30° and made a level light read on the wrong wall. `pinLinear` in `plasterMaterial.ts` fixes it for the plaster maps.
- `defaultRoomLights.test.ts` "what the default array does on screen" now runs the new pipeline (Neutral @1.5, gained fills, daylight lamp gain).
