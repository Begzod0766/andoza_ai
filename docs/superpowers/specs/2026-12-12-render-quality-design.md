# Render quality: fix what we send (approach A)

Date: 2026-12-12. Owner approved approach A in chat.

## Why

The owner noticed that some renders come out badly. All 59 saved renders on prod were reviewed (2026-12-12). Each was compared with the room's Studio thumbnail where one exists (47).

- Only 1 render is clean. 4 failed outright.
- **Straight furniture rendered curved: 23 renders.** The service's auto-prompt reads panorama distortion as shape: "curved" appears in 29 of 59 prompts. Examples: "curved kitchen island" for a rectangular island; "curved chaise" for a straight sofa.
- **Invented lights and fixtures: 24.** Rows of 5–7 identical ceiling lights, LED coves, AC units, a ceiling fan. The room's own chandeliers are dropped or melted.
- **Camera inside furniture: 7.** A giant sofa, table or armchair wraps the bottom of the panorama.
- **Wrong object or room type: 4.** A cabinet became a "shower enclosure"; bedrooms were described as living rooms.
- **Empty or near-empty room rendered: 17.** No furniture existed at render time.
- **Floor or rug pattern breaks near the floor pole: 31.** This is mostly the service itself; approach A only softens it.
- Re-running the same prompt gives near-identical results, so retrying does not help.

The full per-render table is in this session's notes. The renders are in the orchestrator scratchpad (`scratchpad/all/`), which is not durable.

## Goal

Renders that match the Studio room: same furniture, same shapes, same materials and colours, no invented fixtures, never shot from inside an object. The 360° output stays.

## Non-goals

- Changing provider, or switching to flat perspective renders. That is approach B, a possible later test on one room.
- The floor-pole pattern breakdown. Only reduce it if prompt wording helps; no image post-processing.
- Resolution. A 4K upscale already runs automatically after every render (`RenderSheet.tsx`, `void upscale(first, 1)`).
- Refunding the daily allowance for failed renders.

## Anti-goals

- No new per-render cost. Today it is 1 render, plus the 1-cent auto-prompt when the user writes none, plus 1 upscale. A scene-built prompt replaces the auto-prompt call, so cost goes down slightly.
- The user's own prompt text must never be silently overwritten.
- No regression for rooms without furniture data, such as old or legacy rooms.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | Fix our input: write the prompt from Studio scene data, place the camera in free space, warn about empty rooms | Cheap and fully ours. Fixes curved, wrong-type and camera-inside. Only partly fixes invented lights and the floor pole |
| B | 3–4 flat perspective renders instead of 360 | Likely the bigger quality jump, but loses the 360 viewer and costs per image |
| C | Another render provider | Unknown quality, new integration and billing |

The owner picked A, with B possibly tested later on one room.

## Design

### 1. Scene-built prompt (main fix)

The Studio knows exactly what is in the room. Build the prompt from that data on the frontend when the user has not written one, and send it as `prompt`. When the server receives a prompt, it skips `auto_prompt` (`tasks/media.py::_render_room_image`).

Content, in this order, comma-separated, English (the service's language):
- Room type ("bedroom", "kitchen", "bathroom", "living room"), from the room's type.
- Walls: finish and colour per wall. Name the wallpaper or paint if the catalogue has a name; otherwise give its main colour as a plain colour word.
- Floor: material and pattern (herringbone parquet, large-format tiles, carpet).
- Ceiling and its actual light fixtures only, by type and count ("one crystal chandelier", "two pendant lights").
- Furniture: each item by catalogue category and main material or colour, with an explicit shape word, "straight" or "rectangular", unless the catalogue item really is curved or round.
- Fixed closing guards: "straight walls and straight furniture edges as in the image, keep the exact furniture and fixtures shown, no added lights, no added appliances, no ceiling fan".

Limits:
- Keep the prompt under the 2000-character limit (`_MAX_PROMPT_CHARS`).
- Merge duplicates into counts ("4 dining chairs").

Builder decides:
- The colour-to-word mapping.
- Where catalogue category and material names come from.
- Whether the backend accepts a separate negative prompt. Check the MyArchitectAI OpenAPI at `portal.myarchitectai.com/openapi.json`. If it supports one, put the guards there instead.

UI:
- The prompt box in the render sheet shows the scene-built text pre-filled, so the user can see and edit it.
- If the user edits it, their text is sent as-is.
- Keep the existing behaviour of showing the prompt that was actually used.

### 2. Camera in free space

Today the 360 camera stands at the room's pole of inaccessibility (`lib/roomCentre.ts`), at 1.35 m eye height, ignoring furniture. Change the panorama capture point:
- Start from the current centre point.
- If it falls inside, or within 0.4 m of, any furniture item's floor footprint taller than about 0.3 m, move to the nearest free point that is inside the floor outline, at least 0.5 m from walls and at least 0.4 m from every footprint.
- Low items such as rugs do not count.
- If no free point exists, keep the centre point.

This applies to the render capture, and to the 360 view so both match. The builder decides the search method (a grid search over the floor is fine).

### 3. Empty-room hint

If the room has no furniture when the user opens Render, show a short hint above the button: «Xonada mebel yo'q — render bo'sh xona bo'lib chiqadi.» The user can still render. uz, ru and en strings are needed.

## Testing

- Unit tests for the prompt builder: a curved catalogue item stays curved and a straight one gets "straight"; light-fixture counts are correct; length stays under the limit.
- Unit tests for the free-point search: L-shaped room, sofa at the centre, room packed with furniture.
- Backend: a given prompt skips `auto_prompt`, as today.
- No paid renders without the owner's permission.
- After merge, the owner renders 2–3 of the worst rooms from the review (the kitchen with the island, the living room with the chandelier, the room where the camera was inside the sofa) and we compare.

## Left to the builder

- Exact prompt wording within the content above.
- The free-point search method.
- Where the builder lives (frontend lib next to `panoramaSnap.ts` is the natural place).
- How the prompt box pre-fills.
