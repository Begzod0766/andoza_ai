# Studio colour accuracy — design

Date: 2026-12-18. Owner-approved choices: **A** (colours must look as in the shop) and **approach 2** (fix the Studio's light and tone mapping once, not per material).

## Why

Two separate bugs had the same root:
- the AI render came out dark (#558);
- shop wallpapers were about 30% darker than their photo (#585).

In both, the Studio shows a material darker and duller than it really is. The owner expects the same cause elsewhere:
- shop floor photos;
- tiles;
- ceilings;
- the 111 catalogue floor and wall products (#559);
- paint, where white #FFFFFF shows as about 187/255;
- furniture;
- the image sent to the AI render.

Studio's purpose is choosing materials. A user must be able to trust that the colour on screen is the colour they will buy.

## Goals

- A photo-textured surface under plain white light shows on screen within **±10% luminance** of its photo's mean colour, with no visible hue shift. This covers wallpaper, shop floor, tile, laminate, ceiling and the catalogue faces.
- Paint shows within ±10% of its hex: #FFFFFF reads as white, not grey.
- Furniture GLB colours stay recognisable and are not washed out.
- Day (13:00) and night (22:42) give the same material colour. The sky may differ; the material must not.
- The AI render source image (the canvas capture) carries the corrected colours.
- The same tone mapping is used by every Studio-like view of a room: Studio, shared room page and walkthrough.

## Non-goals

- Realistic light falloff, dark corners or night mood (owner chose A over B).
- Changing the AI render prompt, the provider or the panorama stitching.
- Fixing the light bands inside wallpaper photos (#582 «Fotoni tekislash» covers that).
- The login page background (decorative, not a material view).

## Anti-goals (failure even if the numbers pass)

- The room looks flat or like cardboard: walls and floor lose all shading.
- Whites clip, so bright tiles or white furniture become featureless blobs.
- Furniture looks noticeably worse than today.
- Two code paths for colour remain, for example #585's wallpaper gain left on top of the new global fix, which would double-correct.

## Current state

- `ThreeDCanvasScene.tsx` (~line 895) uses `ACESFilmicToneMapping` at exposure 1.15 (`STUDIO_TONE_MAPPING_EXPOSURE` in `lib/moonriseSky.ts`). `SharedRoomPage` uses ACES 1.15 and `WalkthroughPage` uses ACES 1.1.
- Lighting: ambient 1.0 white plus a hemisphere sky fill of 0.35 × daylight (floor 0.55), from `lib/roomLightRig.ts`. The sun is pinned to the sky (`skyPinnedSun`). Three's Lambert divides irradiance by π, so a wall away from the sun returns about 0.36 of its albedo before ACES lowers the mid-tones again.
- Photo textures are correctly sRGB. Colour space is not the problem (#585 measured it).
- #585 added `lib/wallpaperPhotoTone.ts`: a per-channel gain of about 1.93, applied only to photo wallpaper, solved against the live rig and the ACES formula.
- Render source: `useCanvasCapture.ts` and `panorama360.ts` read the same renderer, so they inherit whatever the screen shows.

## Approaches considered

1. **Per-surface calibration** (extend #585 to every material). Low risk and furniture is untouched. But every new material type needs remembering, the same bug returns when one is forgotten, and paint and render need their own patches. Not chosen.
2. **Fix the light and tone mapping once (chosen).**
   - Switch to three's `NeutralToneMapping` (Khronos PBR Neutral, built for colour-accurate product display; available in three 0.165).
   - Normalise the light rig so a diffuse surface's on-screen value equals its albedo under white light.
   - Every surface, furniture, paint and the render capture are corrected at once, and future materials are right by default.
   - Cost: the whole Studio's look shifts, slightly brighter with softer contrast, so it needs before/after approval.
3. **Unlit surfaces** (`MeshBasicMaterial`). Colour is exact but all shading is lost, which breaks an anti-goal. Rejected.

## The design (approach 2)

1. **Measure first (audit).**
   - Build a local scene with the Studio's own `Wall`, `FloorCeiling`, `SceneLighting`, sky and renderer at 375×812.
   - For each surface type, record the source colour (photo mean or hex) and the canvas pixel mean at a wall or floor centre away from the sun patch, at 13:00 and 22:42.
   - Surface types: paint (white, mid-grey, a saturated colour), shop wallpaper, procedural wallpaper, shop floor photo, tile, laminate, a catalogue face (#559), ceiling, one furniture GLB (light, dark, saturated), and the render capture image.
   - The resulting before table goes in the PR.
2. **Tone mapping.** `NeutralToneMapping` in the Studio canvas, `SharedRoomPage` and `WalkthroughPage`, from one shared constant so they cannot drift again.
3. **Light normalisation.**
   - Scale the fill (ambient plus hemisphere) so a white Lambert surface away from the sun lands at its albedo after tone mapping. Neutral is linear below about 0.8, so exposure × irradiance / π ≈ 1 is the target.
   - The sun patch and lamps may still brighten locally; Neutral compresses highlights without clipping.
   - Keep the constants in `lib/roomLightRig.ts` with the derivation in a comment, so the calibration lives in one place.
4. **Remove the special case.** Retire #585's per-channel wallpaper gain, or have it fall to exactly 1. After this change it would double-correct. Its tests become tests of the global calibration.
5. **Measure again.** The same table after the change must meet the goals, with screenshots for each row (photo | before | after) at 13:00 and 22:42.
6. **Render.** Confirm the render source image now has the corrected colours by measuring the capture. Do one paid render only with the owner's explicit permission; otherwise compare source captures only.

## Constraints

- Phone layout is primary: check at 375×812.
- three 0.165 and react-three-fiber 8: no upgrade.
- No backend or data change. This is frontend only.
- The owner approves before/after screenshots before merge.
- Another session may be touching the wall ring UI, so stay out of `radialMenuItems.tsx` and `SurfaceRadialMenu.tsx`.

## Left to the builder

- Exact fill intensities and exposure, as long as the derivation is written down and the measured goals hold.
- Whether the sun patch stays as strong as today. Keep it visibly warmer and brighter, but not blown out.
- How to keep subtle shading (for example a little more hemisphere than ambient) without breaking ±10%.
- Test shape: pure-function tests of the calibration math, plus the measured table in the PR.

## Open risks

- Some GLB furniture was authored to look right under ACES and may look flatter under Neutral. Show before/after of 3 to 4 typical pieces.
- The AI render may look different (brighter source). That is the intent, but call it out.
