# Scan → Studio: checks, generic boxes, tiered ceiling, lights, radiator (2026-12-19)

Follow-up to `2026-12-19-scan-quality-design.md` (#594, #595). The backend now flags doubtful scan
results (`room_scan.checks`), keeps a size-mismatched object `generic`, and reads a two-level ceiling,
lights and radiators. This change makes the Studio use them. Phone view (375×812, Flutter WebView) first.

## Why

Room f6bae692: a curtain drawn as a 2.5 m window, marble wallpaper drawn as tile, a rectangular table
drawn as an oval catalog table, a plain ceiling instead of a two-level one with a chandelier and spots,
no radiator. The owner should fix each doubt with one tap, and what the Studio cannot match should look
honest (a plain box of the scanned size), not like a wrong product.

## Goals

1. **Check cards** in «Skanerda topildi» (ScanReviewSheet), at the top: each `unconfirmed` check with
   the owner's own scan frame of that wall (when there is one), one line of text and three buttons:
   `window_floor_to_ceiling` → «Deraza / Parda / Balkon eshigi»; `tile_in_dry_room` →
   «Oboy / Kafel / Boshqa». One tap answers it; the card goes away.
   - Saved on the server: `POST /rooms/{id}/room-scan/checks/answer` `{code, wall_id, element_id?, answer}`
     → the check gets `status: "answered"`, `answer`, `answered_at`. A finish answer also rewrites
     `finish_analysis.walls[wall_id]` (kind = answer, `confidence` 0.9, no `unconfirmed`), so the data
     says what the owner said.
   - Applied in the Studio (the store saves geometry and design as it always does): Parda → the window
     is removed; Balkon eshigi → the opening becomes `balkon` (sill 0); Deraza → nothing changes.
     Oboy / Kafel / Boshqa → the wall's old finish (`existingFinish`) takes that kind and is ticked.
   - The frame: when the scan frames are analysed, each check whose wall has a frame gets a 640 px JPEG
     of it in our storage (`frame_key`, `frame_url`). Older checks have none: the card shows text only.
   - Unanswered checks also open the sheet by themselves once (like the other open questions).
2. **Generic object** (`generic: true`, no catalog match of its size): the line reads «Oddiy quti» with
   the scanned size, ticked by default; the owner can still pick a catalog model. Imported, it becomes a
   neutral box of the scanned size at the scanned spot: `designState.scanBoxes` (owned, never priced, not
   movable — like the scan's equipment boxes), drawn by the same 3D layer.
3. **Tiered ceiling**: `finish_analysis.ceiling.tiered` → the old ceiling (`existingFinish.ceiling.tiered`)
   draws as the `double_layer` design; the review row says «Ikki pog'onali».
   **Lights**: `finish_analysis.lights {chandeliers, spots}` → a «Chiroqlar» row (ticked = placed). When
   the analysis is applied and the room has no lights, they are placed by themselves: chandeliers in the
   middle of the room (along its long axis when more than one), spots evenly on a ring 0.5 m in from the
   walls. They carry `fromScan: true`, so unticking the row removes exactly them, and `owned: true`:
   they are already in the room, so the estimate neither buys, fits nor wires them (like owned furniture).
   **Radiator**: the `radiator` equipment type is drawn (white box) and named in the review; the server
   puts a wall radiator under the nearest window of its wall (centred, under the sill) when there is one.

## Non-goals

- No change to how the AI reads the frames (#595), no new AI call, no prod writes.
- A scanned radiator is not a Studio `designState.radiators` entry (those are new radiators and priced).
- A generic box cannot be moved or resized in v1.
- Existing rooms are not recomputed (f6bae692 keeps its old analysis until a new scan).

## Approaches

- **A (chosen)**: answers saved by a small endpoint, applied to geometry / existingFinish through the
  store on the client. The store already owns and saves geometry; a server-side geometry edit would race
  the Studio's own save.
- B: the endpoint edits `room.geometry` too. Rejected: the open Studio would overwrite it on its next save.
- C: answers only in the client store. Rejected: the check would come back on another device.

Generic box: a new store list (chosen) vs a `PlacedFurniture` with a fake catalog id (rejected: every
furniture path — models, pricing, picker — would need to know about it).

## Native (Flutter)

Nothing: frames are already uploaded with `wall_indexes`; the WebView shows the sheet.

## Tests

Backend (pytest): the answer endpoint (each answer, wrong code/answer 422, unknown check 404, finish wall
rewritten), frame thumbnails attached to checks (fake storage), radiator snapped under a window.
Frontend (vitest): check cards and their effect on the store, generic line → scanBoxes, tiered → double_layer,
light layout and the lights row, radiator colour/label. Phone screenshots of the sheet with mocked data.
