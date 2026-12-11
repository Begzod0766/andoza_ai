# Room scan phase 2: the room's current finish from photos

Date: 2026-12-10. Status: draft for the owner's approval.
Follows `2026-12-09-room-scan-existing-contents-design.md` (phase 1, shipped in #522).

## Intent

After a scan, the Studio should show the room **as the user sees it today**: the old wall finish (paint colour, wallpaper, tile) and the old floor, not grey plaster. The user then designs the renovation starting from that look.

Phase 1 brought in the furniture as «Sizniki». Phase 2 brings in the finishes. The estimate still prices only real work and purchases: the old finish never costs anything, and stripping it is a Demontaj line only when the user takes it.

## Owner decisions (2026-12-10)

1. **Approach A, «hozirgi holat» (current state).**
   - The detected old finish is stored **apart from** the design, like owned furniture.
   - The Studio shows it on a wall or floor until the user picks a new finish there.
   - The estimate never prices it.
2. **Both capture paths, with the app as the main one.**
   - **Main path (mobile app):** during the LiDAR scan the app saves 1–2 frames per wall by itself, each tied to its wall. The result is per wall.
   - **Fallback (Studio):** the «Skanerda topildi» sheet gets an «Xonani haqiqiy ko'rinishga keltirish — rasm qo'shing» step. The user takes or uploads 3–6 photos, and the result is one answer for the whole room. This path serves old scans, Android and the web.
   - Both paths go to one backend analysis and land in one place.

Calls marked **(builder-check call)** were settled by the orchestrator after a builder review against the code (master 00a36db). The owner may overrule them while reading.

## Goals

- A new scan on a LiDAR iPhone opens a Studio that already looks like the real room: walls in their real colour or wallpaper look, bathroom tile to its real height, the real floor type and colour. The user takes no extra step.
- Rooms scanned before, Android users and web users can get the same look, room-level, from a few photos in the Studio.
- When the user picks a new finish over an old one, the stripping is suggested in Demontaj («AI taklifi»). It counts in the estimate only once the user ticks it.

## Non-goals

- A photo texture on the wall (the photo itself as wallpaper). Perspective and lighting make it look wrong. It can come later, since the per-wall frames make it possible.
- Detecting the ceiling, doors, radiators or electrics.
- Furniture from photos (phase 3, phones without LiDAR).

## Anti-goals (a failure even if it works)

- The estimate charges the user for their own old wallpaper or floor.
- A Demontaj line appears in the estimate without the user ticking it.
- Photos of someone's home are kept after the analysis.
- Paid AI calls without a limit, or used during development without the owner's go-ahead.

## Constraints

- **Paid AI.** Use the existing OpenAI-compatible layer (`backend/app/services/llm.py`, `call_llm`), which already sends images.
  - Add a setting `AI_MODEL_VISION` with a cheap vision model as default.
  - Use the existing budget helpers (`check_and_increment_budget_for`) with limits of **3 analyses per room per day and 10 per user per day** (orchestrator's call).
  - Tests mock the model. A real call during development needs the owner's explicit go-ahead.
- **Photos are deleted right after the analysis.** Only the result is kept. The privacy policy (#517) needs one line about this, in the PR.
- No migration: the result lives in JSON (`room.room_scan`, `designState`).
- The server is the source of truth, as everywhere in the Studio.
- The mobile release stays on hold until the owner says «reliz» in the mobile session. The mobile PR is not merged before that.
- Merge only on the owner's word. Don't change catalog seeds.

## Approaches considered

| | Where photos come from | Result | Picked? |
|---|---|---|---|
| 1. Studio only | The user uploads photos in the Studio sheet | One answer per room | As the fallback |
| 2. App only, wall by wall | The app captures frames during the LiDAR scan | Per wall | As the main path |
| 3. Photo as texture | Either | The photo is put on the wall | No: looks wrong |

The owner picked **2 as the main path and 1 as the fallback**, both feeding one analysis.

Approach B for storage was also turned down: putting the old finish into the design itself as a normal choice would make the estimate price it unless every finish type had an exception.

## Design

### Data

**The raw analysis lives on the room**, so both paths and both clients read the same thing. It is stored in `room.room_scan["finish_analysis"]`:

```json
{
  "source": "scan_frames" | "photos",
  "analyzed_at": "...",
  "walls": {
    "<studio wall id>" | "ALL": {
      "kind": "paint" | "oboy" | "tile" | "other",
      "color": "#RRGGBB",
      "accent_color": "#RRGGBB",
      "tile_height_mm": 1500,
      "confidence": 0.0
    }
  },
  "floor": {
    "type": "laminate" | "parquet" | "tile" | "linoleum" | "concrete",
    "color": "#RRGGBB",
    "confidence": 0.0
  }
}
```

- `accent_color` is set for `oboy` only; `tile_height_mm` for `tile` only, and only when the tile stops below the ceiling.
- `"ALL"` is the key for room-level results from the fallback path.

**The accepted current state lives in the design**, in `designState.existingFinish`. It has the same shape (walls by id or `"ALL"`, plus floor) and is written once the user confirms in the sheet.
- The 3D reads it.
  - **Applied automatically (builder-check call).** The owner accepted "no extra step" on the main path. So when an analysis arrives, items at or above the confidence threshold are written to `designState.existingFinish` straight away (by the Studio on load, or by the server into the saved design, builder's call). The sheet then shows them as a review: «Boshqacha» corrects, unticking removes. Low-confidence items are not applied and show unticked.
  - The finish review has its own flag, `room_scan.finish_review_done`, separate from the furniture's `review_done`. The sheet opens by itself when an analysis exists and that flag is not set, **even in a room with no scanned objects**, and also when an analysis arrives after the furniture review was already done.
- The estimate **never reads it**. A test pins this: the same room with and without `existingFinish` gives the same estimate.

### How the Studio shows it

- **"No new pick" (builder-check call):** a wall is untouched when its covering is untagged `plaster` (the default `{ALL: {kind:'plaster'}}` included), and the floor when `floorConfigured` isn't true. The wall and floor pickers get a «Hozirgi holat» chip that returns to that state (it brings the old finish back). Picking plaster on purpose in Suvoq/Shpaklovka is stage-tagged and counts as a pick.
- On a wall with no new finish picked, the Studio draws the old finish:
  - `paint`: the exact colour.
  - `oboy`: a generic wallpaper pattern in the detected base and accent colours. Either the closest catalog oboy by colour, or the existing `oboy` covering kind with a default `patternId` (builder's call).
  - `tile`: a generic tile in the detected colour, up to `tile_height_mm`, with paint above.
- On a floor with no new floor finish picked, the Studio draws the detected type in its colour. `linoleum` uses a laminate look; there is no linoleum floor type.
- The moment the user picks a new finish on a wall or the floor, the new one is shown instead. The old one stays stored, so removing the new pick brings the old one back.
- A small «Hozirgi holat» label marks old finishes on the wall and floor cards, with one action: «Boshqacha» to correct the detection by hand (kind and colour).
- **Stage views (corrected and settled after the builder check):** `stagedDesignState` (`lib/stageView.ts`) draws bare masonry, plaster or putty at the early stages, and hides the floor until Pol, whatever the room's `RoomState` is. New rule:
  - At Quvurlar, Demontaj, Suvoq and Shpaklovka, a wall or floor with an old finish shows that old finish, unless its strip is ticked in Demontaj. Demontaj is the "before" picture.
  - A ticked strip shows bare plaster from Suvoq on (and at Demontaj itself, as "after stripping", builder's call).
  - At Bo'yoq, Pol and full view, the new pick if any, else the old finish.
  **(builder-check call)**

### Demontaj suggestions

When the user picks a new finish over an old one, a suggestion is written to `designState.demolitionSuggestions`, never to `designState.demolition` directly. The phase 1 doc already reserved this.

**Rules for when stripping is suggested (orchestrator's call):**

| Old | New | Suggestion |
|---|---|---|
| oboy | anything | strip the wall: `paint_wallpaper` |
| tile | paint or oboy | strip the wall: `tile` |
| tile | new tile | strip the wall: `tile` |
| paint | paint or oboy | none |
| laminate, parquet or linoleum | any new floor | strip the floor: `board` |
| floor tile | any new floor | strip the floor: `tile` |
| concrete | anything | none |

- The Demontaj panel shows a suggestion as an unticked row with an «AI taklifi» chip. Ticking it copies it into `designState.demolition`, and only then does the estimate count it. Dismissing it removes the suggestion.
- Removing the new finish removes its suggestion if the user has not ticked it.

### Backend

- **`POST /rooms/{id}/room-scan/frames`** (main path), multipart: up to 2 JPEGs per wall, max 1280 px, each with the index of a wall in the room's **final** `raw.captured.walls` (the list the server already stores). **How the phone gets that index (builder-check call):** walls seen live during the scan are not the final ones, and multi-room scans are rebuilt by `StructureBuilder`. So the phone keeps each candidate frame with its camera pose (transform + intrinsics) during the scan. After processing, it casts the camera's centre ray against the final `CapturedRoom` walls, in the same coordinate frame on the phone, and sends the hit wall's index in the uploaded list. For a multi-room flat, use the per-room `CapturedRoom` that is uploaded for that room. If that frame can't be matched reliably, the mobile session reports it and the contract falls back to sending the pose for server-side matching. Frames are kept only until the analysis runs; the builder decides where (local temp dir or S3 with a short expiry). The endpoint then runs the analysis.
- **`POST /rooms/{id}/room-scan/photos`** (fallback), multipart: 3–6 photos with no wall link. It runs the same analysis with a room-level result (`"ALL"`).
- **Analysis**, a service function:
  - One vision call per room, all images together, with a strict JSON answer per the schema above. Use the existing tool-call mechanism in `call_llm`.
  - **Map `raw.captured.walls` indexes to Studio wall ids geometrically (corrected after the builder check).** The converter merges, straightens and drops walls, so the counts differ and there is no index map to reuse. Take each captured wall's midpoint in Studio coordinates (recompute the converter's origin shift from `raw.captured.walls`) and pick the nearest Studio edge, the way `_nearest_wall` does for openings. Two captured walls on one edge: take the higher-confidence result.
  - `call_llm` gains a `tool_choice` argument so the answer is forced into the JSON tool. A plain-text reply counts as a failure.
  - Write `room_scan["finish_analysis"]`, then delete the images.
  - **Limits (builder-check call):**
    - Photos (fallback): 3 per room and 10 per user a day, as above.
    - Scan frames (main path): their own pool, 3 per room a day and 40 per user a day, so a big flat or a re-scan doesn't silently lose the main path.
    - The per-room limit puts the room id into the budget key.
    - A model failure gives the try back (decrement on failure).
    - Over the limit: return the Uzbek budget message (`BudgetExceededError`). For frames the app does nothing visible, and the Studio sheet offers the photo fallback.
  - `AI_FEATURES_ENABLED` is already `true` on prod with a key set (checked 2026-12-10), so no prod config change is needed.
  - Model failure: return a clear error, and the Studio says «Tahlil qilib bo'lmadi, keyinroq urinib ko'ring».
- Low confidence (below a threshold the builder sets, for example 0.5): the item is stored, and the Studio sheet shows it unticked.

### Studio sheet

The phase 1 «Skanerda topildi» sheet gets a second part, «Devor va pol»:
- **If `finish_analysis` exists**, it lists each wall (or «Hamma devorlar») and the floor with a colour swatch and kind, for example «Oboy, och bej» or «Kafel 1.5 m gacha, oq». Each row is ticked or unticked, with «Boshqacha» to correct it. «Xonaga qo'shish» writes the ticked ones to `designState.existingFinish` together with the furniture.
- **If it does not exist**, it shows «Xonani haqiqiy ko'rinishga keltirish — 3–6 ta rasm qo'shing» with a photo button (`<input type=file accept="image/*" multiple>`, **without** `capture`, so the phone offers camera and gallery). **Corrected after the builder check:** inside the Android app, `webview_file_chooser.dart` today opens only the camera, one shot. The sheet therefore lets the user add photos one at a time until 3–6 are collected, so it works without a mobile change. The mobile session also fixes the chooser (gallery and multiple) in its PR, which ships with the next release, then «Tahlil qilinmoqda…», then the list.
- It stays reachable later from ⋮ «Skanerdagi narsalar». A user can redo the analysis within the daily limit.

### Mobile (main path)

In `ios/Runner/RoomScan/RoomScanViewController.swift` (and `MultiRoomScanViewController.swift` for flats):
- During the scan, read frames from `RoomCaptureSession.arSession`.
- For each detected wall, keep the best 1–2 frames: the wall near the frame centre, the camera roughly facing it, 1–4 m away, sharp (not moving fast).
- Downscale to ≤1280 px JPEG and keep them in memory or a temp folder tied to the wall's RoomPlan index.
- After the room is uploaded (the existing flow), upload the frames to `/room-scan/frames`. The Studio then opens as today.
- The analysis runs on the server. If it is not ready when the Studio opens, the sheet shows «Tahlil qilinmoqda…» and fills in when ready, by polling the room or a short retry.
- Delete the local frames after a successful upload.
- **No new screen and no extra step for the user.** Only a short line on the scan screen: «Devorlar rangini ham olyapmiz».

### Estimate

- `existingFinish` is never priced.
- `demolitionSuggestions` is never priced.
- Only ticked Demontaj (`designState.demolition`) is priced, as today.
- The phase 1 move-out line already fires on explicit finish or Demontaj picks. No change.
- **Tile that stops below the ceiling (builder-check call):** today `_wall_strip_areas` prices any wall strip as the full wall height. When the old finish is tile with `tile_height_mm` and a `tile` strip is ticked, the strip carries that height (`designState.demolition.wallStripHeightMm[wallId]`), and the smeta prices tile stripping for that height only. The paint above needs no strip. Without a height, behaviour is unchanged.

## Left to the builder

- The exact prompt, the confidence threshold, and how `oboy` maps to a pattern.
- Where frames are kept before the analysis.
- How the Studio waits for an analysis that is still running.
- The frame-scoring heuristic on iOS.

## Work split

- **Web + backend sub-session:** the endpoints, the analysis, the limits, `existingFinish` and `demolitionSuggestions` in the store, the 3D drawing, the sheet's «Devor va pol» part with the photo fallback, the Demontaj «AI taklifi» rows, the privacy-policy line, and tests. It defines the `/room-scan/frames` contract in its PR first.
- **Mobile session** (`local_9e61260e…`), after the web PR's contract is fixed: frame capture during the scan and the upload, plus the Android file-chooser fix (gallery and multiple). Its PR is not merged and is not released until the owner says «reliz».

## Done means

- Two PRs, `andoza_ai` and `andoza_ai_mobile`. Neither is merged.
- Tests, with the vision model mocked:
  - schema parsing;
  - wall-index mapping;
  - limits (room and user);
  - images deleted after the analysis;
  - the estimate is the same with or without `existingFinish`;
  - each Demontaj suggestion rule;
  - a suggestion counts only after ticking;
  - removing a new finish brings the old one back.
- Mobile 375×812 screenshots: a room showing its old finish, the «Devor va pol» list, the photo fallback, and Demontaj with an «AI taklifi» row.
- One real analysis on a sample photo only if the owner allows it. Otherwise the report says it is untested with the real model.

## Addendum 2026-12-11 — floor and ceiling frames

Owner's office check (room d69defc2): the carpet was read as «tile» or not at all, the black
open-grid ceiling was never analysed, the dark back wall came out light grey.

- `POST /rooms/{id}/room-scan/frames` takes two more optional fields: `surface_frames` (JPEG files)
  and `surfaces` (JSON list, `"floor"` or `"ceiling"` per file, ≤ 2 of each). `frames` and
  `wall_indexes` are optional now, but one of the two parts must be there. Apps from before
  ignore the new fields; this server ignores nothing old.
- Floor/ceiling frames get their own call (`report_surfaces`, detail `high`), run alongside the
  wall call; its floor wins. A failing surface call keeps the walls.
- `finish_analysis.ceiling = {kind: plain|grid|panels|stretch|other, color, confidence} | null`;
  `floor.type` may be `carpet`.
- The wall prompt asks for the colour covering the largest wall area and to ignore TVs, screens,
  lights, windows, doors, furniture, reflections and highlights.
- Cost (gpt-4o-mini): walls ~2.8k tokens a frame (low); floor/ceiling ~25.5k a frame (high),
  ≤ 4 frames ≈ 102k tokens ≈ $0.016. A typical scan (8 wall + 4 surface frames) ≈ 125k input
  tokens ≈ $0.02.
- Studio: the old ceiling draws in its colour until a ceiling is designed (Bo'yoq on); a stretch
  film as the stretch design. Carpet draws as a plain floor and suggests the «board» strip.

## Addendum 2026-12-11 — wall patterns (#4)

The owner's office walls are light grey concrete-look panels with vertical walnut strips, and
one dark grey panelled wall; one colour per wall drew them flat.

- Each wall entry may carry `pattern = {type: stripes|panels, accent_color, accent_kind:
  wood|paint|stone|other, accent_width_m (stripes only), spacing_m, orientation:
  vertical|horizontal}`. Absent for a plain wall. The wall's `color` stays the base colour, so old
  clients keep drawing the base.
- stripes: strips `accent_width_m` wide, `spacing_m` from centre to centre (width < spacing).
  panels: panels `spacing_m` wide with joints in `accent_color`.
- The model is asked for `wall_pattern` (Gemini reads a property called `pattern` as the regex
  keyword it rejects); junk (`none`, bad hex, width ≥ spacing, spacing outside 0.1–6 m) drops the
  pattern and keeps the wall.
- Wall frames stay at `low` detail: at 512 px a 0.5 m strip is ~60 px wide.
- Studio: the pattern draws as a procedural texture (one period, repeated every `spacing_m`);
  the scan sheet's «Boshqacha» edits type, accent colour and kind, width, spacing, direction.
- Cost: output grows by ~50 tokens a wall entry, max_tokens is 300 + 140 n; about $0.0003 a scan.
- Not done: a single horizontal band (dado) — not repeating; tile height already covers the usual case.

## Addendum 2026-12-11 — patterns kept, opposite wall inferred

Office re-scan (room 1687f83a): `patterns_given 4, patterns_kept 2`, and the 10.75 m wall lost the
walnut strips its twin kept.

- `_parse_pattern` fills in rather than drops: a missing or named accent colour comes from
  `accent_kind` (wood `#7A5230`, stone `#8C8C88`) or the base darkened to 65 %; stripes without a
  spacing get 0.6 m, without a width 0.15 m (< 0.4 × spacing); lengths are clamped to the ranges; a
  width ≥ spacing is read as width + gap; "0.6 m" strings, type synonyms (strips, slats, panel…) and
  `#RGB` / missing `#` / alpha hex are accepted. Unknown types and "none" still mean no pattern.
- `merge_walls`: a pattern seen on any frame of the wall survives a more confident plain frame.
- `infer_opposite_patterns` (scan frames, with the room geometry): a pattern with confidence ≥ 0.5
  is copied onto a wall that is parallel (≤ 10°), across the room (> 0.5 m apart), overlapping ≥ 60 %
  of the shorter, ≥ 1.5 m long, analysed itself (kind paint/other) and of the same base colour
  (RGB distance ≤ 30). The copy carries `"inferred": true`; the Studio ignores the extra key.
  Logged as `finish_patterns` (patterns, inferred).
