# Room scan: bring the room's existing contents into the Studio (2026-12-09)

## Intent

Today a user can scan a room on an iPhone with LiDAR. Only the room's shape reaches the Studio: walls, doors and windows. The owner wants the Studio to show the user's room as it is now. That means the furniture and appliances in it, the wallpaper or paint on the walls and the floor covering, everything except people.

**Why (as proposed to the owner and not corrected).** The user sees their own room before planning the renovation. They decide what stays, what goes and what is new. The estimate (smeta) then prices only the work that will really be done and only what will really be bought.

**The owner asked for every side to be thought through, the estimate most of all.** The owner chose approach A (below).

**Owner decisions, 2026-12-09:**
1. **The review happens in the Studio, not in a native mobile screen.** The app shows the Studio in a WebView, so the review sheet reaches app users too, with no store release.
2. **A scanned room is a lived-in room.** It starts at the «tayyor» stage, not «xom». The estimate then adds plaster, putty and the like only when the user picks them, and old finishes come off through Demontaj.

Calls marked **(builder-check call)** below were settled by the orchestrator after a builder review. The owner may overrule them while reading.

### A reversal of an earlier decision, on purpose

Scanned furniture was removed once before, at the owner's request. The record is in `frontend/src/pages/studio/three-d/RoomScanOverlay.tsx` (header) and `andoza_ai_mobile/lib/features/room_scan/room_scan_converter.dart` step 7. RoomPlan's guesses were drawn as boxy "ghost" placeholders and were often wrong. This design brings furniture back on different terms:

- every detection becomes a **real catalog model**, never a ghost box;
- the user **confirms or corrects** every detection before anything is placed;
- nothing scanned is ever **priced as a purchase** unless the user replaces it.

If the builder finds a way this would bring the old problem back, stop and ask.

## What exists today (do not rebuild it)

- **Mobile:**
  - `RoomScanService` uploads RoomPlan's `room_json` and `.usdz` to `POST /rooms/{id}/room-scan`.
  - The mobile converter drops `objects` (step 7) on purpose.
- **Backend:**
  - `routers/rooms.py` → `upload_room_scan` re-converts the scan (`services/room_scan_converter.py`). The server is the source of truth.
  - It **already stores every detected object** in `room.room_scan["objects"]`:
    - `category` (RoomPlan: table, chair, sofa, bed, storage, refrigerator, stove, sink, toilet, bathtub, washer, television, fireplace, stairs, other);
    - `x, y` (metres, room plane);
    - `width, depth, height`;
    - `rotation`;
    - `confidence`.
  - Rooms scanned in the past therefore already hold their objects on prod.
  - There is also a per-object Object Capture USDZ → GLB path: `POST /rooms/{id}/room-scan/objects`, called "Phase 6". It is not used by the Studio today.
- **Studio:**
  - `RoomScanOverlay.tsx` is retired: a no-op kept so the call sites need no change.
  - Placed furniture is `PlacedFurniture` in `frontend/src/store/types.ts`: `furniture_id`, `x`, `y`, `rotation`, `name`, `unitPriceUzs`, `fromDesign`, …
- **Catalog:** `Furniture` rows carry `category`, `room_type`, `placement`, `footprint_w`, `footprint_d`, `height_cm`, `model_yaw`, `price_uzs`, `is_active` and `status`.
- **Estimate (`backend/app/services/smeta.py`):**
  - `_furniture_lines` prices **every** placed item as a purchase («Jihoz: …»), at the catalog price or `FURNITURE_FALLBACK_PRICE_UZS` (2 000 000, flagged approximate).
  - The Demontaj stage (#497) already prices old-finish stripping from `designState.demolition`:
    - walls `paint_wallpaper` / `tile` → `work_strip_wall_*`;
    - floor `board` / `tile` → `work_strip_floor_*`;
    - plus debris.
  - Plumbing demolition (`_demolition_lines`) already prices removing an old bathtub, shower, toilet, sink or bidet (`work_demolition_fixture_uzs.*`) and old pipes.
  - Norms (prices) are editable on the admin «Normalar» page (`services/norm_catalog.py`).
- **AI:**
  - `routers/ai.py` has `/rooms/{id}/ai-design/image`: an inspiration photo becomes a whole-room design. It runs on an OpenAI-compatible vision model, `services/llm.py`, `services/design_image.py`.
  - Its prompt-to-catalog mapping (`ai_designer.py`) is the closest prior art for the photo analysis below.

## Goals

1. After a LiDAR scan, the user reviews what was found and confirms it. The room then opens in the Studio with:
   - catalog models standing where the real furniture and appliances stand, close in size and turned the same way;
   - the old wall finish and floor covering filled in.
2. Each existing item is marked **«Sizniki»** (yours). The user chooses for each one:
   - **Qoladi** (stays): the default;
   - **Almashtiriladi** (replaced);
   - **Olib tashlanadi** (removed).
3. The estimate follows those choices exactly (see the estimate rules below). An owned item that stays never adds a purchase price.
4. Photos taken during the scan let AI fill the Demontaj stage: what is on each wall (paint, wallpaper or tile) and on the floor (laminate/linoleum or tile). Each answer comes with a confidence the user can see and change.
5. It also works for rooms scanned in the past. Their stored `room_scan.objects` can be imported from the Studio, so nothing needs to be scanned again.
6. People and small things (vases, books, clothes) never come in.

## Non-goals

- The user's exact furniture as a 3D copy. That is Tripo or Object Capture, paid or slow. It may be offered later per item.
- Recognising brands or prices of the existing items.
- Changing how a manually drawn room works.
- Android or non-LiDAR furniture detection in phase 1. That is phase 3.

## Anti-goals (failure even if it "works")

- A ghost box, a floating model or a wrong-sized model shows up without the user having confirmed it.
- The estimate gets more expensive because the user's own sofa is priced as a purchase.
- The estimate silently drops work: owned furniture that stays still has to be moved out of the way during the renovation, and that work must be priced.
- AI guesses about finishes are applied as facts. Each guess must be visible and correctable, and a low-confidence guess must not be applied without the user seeing it.
- A scan that once worked (walls, doors, windows) gets worse.

## Approaches (owner picked A)

- **A — LiDAR for objects and shape, photos with AI for finishes, in phases (chosen).** It builds on what exists: the stored objects, the Demontaj pricing and the vision model. Each phase ships value on its own. Android gets furniture only in phase 3.
- **B — everything from photos with AI.** One path for every phone. But positions and sizes are guesses, and every scan costs an AI call. Rejected as the main path; it becomes phase 3's fallback.
- **C — LiDAR objects only.** Smallest. No finishes and no Demontaj link, so little estimate value. Rejected.

## Phases

### Phase 1 — existing furniture and appliances (LiDAR)

**Matching an object to a catalog model (backend, a pure, tested function):**
- RoomPlan category → catalog rows, as a table in code. The seed categories are `divan`, `karavot`, `shkaf`, `stol`, `stul`, `santexnika`, `boshqa`, `lampa`, … Appliances live inside `boshqa` and are matched by name the way `infer_role` does (muzlatkich, plita, TV, …). For example:
  - `sofa` → `divan`;
  - `bed` → `karavot`;
  - `storage` → `shkaf`, or a low chest of drawers or nightstand by name when the box is low;
  - `refrigerator`, `stove`, `television` → `boshqa` by name (a TV stand only if a box under the TV was also detected);
  - `table` → `stol`; `chair` → `stul`;
  - `toilet`, `bathtub`, and `sink` outside a kitchen → the `santexnika` fixtures the Studio already knows;
  - `washer`, and `sink` in a kitchen → **not furniture.** They become `state.washers` entries (`kind`: `washer` / `kitchen_sink`; see `backend/app/services/washer.py`, `frontend/src/lib/washer.ts`), with the same `owned` / `removed` / `replacedBy` fields added there **(builder-check call)**.
- `fireplace`, `stairs` and `other` are not placed. They are listed in the review as «tanilmadi» (not recognised).
- Among active, approved rows of that category, pick the nearest footprint (`footprint_w` × `footprint_d`, either orientation) and height. A wall-hung row (`placement`) is only matched when the object touches a wall.
- If no row is within a tolerance (builder's call, around ±35% on the longest side), the item is still offered with the closest model and marked «o'lchami farq qiladi» (size differs). No ghost box.
- Scale: do not stretch models by default. Use `scaleOverride` only when the size difference is small (builder's call), so models never look distorted.
- Rotation: RoomPlan yaw plus the row's `model_yaw`. Snap to the nearest wall direction when within a few degrees.

**Review sheet (in the Studio; owner decision 1):**
- When a room's `room_scan.objects` has not been reviewed yet, the Studio opens a bottom sheet (#511 style) on entry: «Skanerda topildi: Divan 2.1 m, Karavot 1.6 m, Shkaf, Muzlatkich…».
  - Each line shows a thumbnail of the matched catalog model and three controls: keep, change model (opens a catalog picker of the same category), delete.
  - Low-confidence lines are unticked by default.
  - «Xonaga qo'shish» places the ticked ones. «Keyinroq» closes the sheet and leaves a small ⋮ entry to reopen it.
- Mark the review done in the room (for example `room_scan.review_done: true`) so the sheet shows only once.
- **This needs no mobile change.** A new scan already opens the Studio after upload, so the sheet appears by itself. The same goes for rooms scanned in the past and for every room of a multi-room flat scan, each on its first open. If the builder finds the app does not open the Studio after a scan, a minimal mobile change is allowed, but the mobile release stays on hold.
- Confirmed items become `PlacedFurniture` entries with a new field, `owned: true`, and a reference back to the scan object (`scanIndex`). Washers and kitchen sinks become `state.washers` entries instead (see above).
- **The scan import sets the room's stage to «tayyor»** when the room has none yet (owner decision 2). A room whose stage the user has already set is left alone.

**The AI designer and ready-made styles (builder-check call):**
- They must treat owned items that stay as fixed.
- They must not add a second item of a one-per-room kind (`ONE_PER_ROOM`: bed, sofa, …) when an owned one stays. Otherwise the estimate would price a duplicate.
- They must not place a new item on top of an owned one.
- Applying a design never deletes owned items, as today, since only `fromDesign` items are replaced.
- This touches `ai_designer.py` and `lib/aiDesign.ts` and is in phase 1.

**«Sizniki» in the Studio:**
- An owned item looks like any other model, with a small «Sizniki» marker in its selection card or sheet.
- Its sheet offers Qoladi / Almashtiriladi / Olib tashlanadi:
  - **Almashtiriladi** opens the catalog picker of the same category. The new item takes the old one's place and is a normal, priced item. The old one is kept in state as `replacedBy` so the estimate can price its removal.
  - **Olib tashlanadi** hides it in 3D and keeps it in state as removed, for the estimate.
- Undo and redo cover all of this.

### Phase 2 — old finishes from photos (AI)

- **Capture:** during or right after the scan, the app asks for 3–6 photos: each wall roughly, and the floor. It reuses the media upload the app already has.
- **Backend:** a new endpoint runs the vision model once per room. The prompt says to ignore people and small things. It returns, per wall (matched to walls by the photo's heading if available; otherwise one answer for all walls) and for the floor:
  - finish type: `paint` | `wallpaper` | `tile` | `none` for walls, `board` | `tile` | `none` for the floor;
  - a confidence;
  - for wallpaper or paint, the dominant colour.
- **Result:**
  - fills `designState.demolition` as **suggestions**, shown in the Demontaj panel with an «AI taklifi» (AI suggestion) chip;
  - a suggestion below a confidence threshold (builder's call) is shown but not ticked;
  - the existing colours can also show as the room's «hozirgi holati» (current state) look in the first Studio view, before any new finish is picked.
- **Cost:** each analysis is one paid AI call. It needs the owner's go-ahead before it goes live, plus a per-user daily limit like `photo_model.py`'s allowance.

### Phase 3 — phones without LiDAR (later, own design pass)

- Room size entered by hand (exists).
- Furniture from the same photos, with AI: category, rough size and the wall it stands against. It goes through the same review screen and the same `owned` rules.

## Estimate rules (all phases)

| The user's choice | Purchase line | Work lines |
|---|---|---|
| Owned, **Qoladi** | none | «Ish: mebelni chiqarish va qaytarish» (move out and back) **once per room**, only if the user **explicitly** picked a wall, floor or ceiling finish or a Demontaj item. Lines the estimate adds by default do not count. Priced per item or per room from a new norm, `work_move_furniture_*`, editable in «Normalar» **(builder-check call)** |
| Owned, **Almashtiriladi** | the new catalog item, priced as today | «Ish: eski … ni olib chiqib tashlash» (removal, per item) from a new norm. For plumbing fixtures, the existing `work_demolition_fixture_uzs.*` instead, never both |
| Owned, **Olib tashlanadi** | none | the same removal line as above |
| Not owned (placed by the user) | as today | as today |
| AI-suggested old finish, **accepted** | — | the existing Demontaj stripping and debris lines (#497) |

Further rules:
- New norm keys go into `norm_catalog.py` with Uzbek labels and sensible starting prices (builder's call, flagged for the owner to review in «Normalar»).
- `_furniture_lines` must skip `owned` items that are not replaced. A test pins that an owned sofa adds 0 so'm of purchase.
- **Owned plumbing fixtures (toilet, sink, bathtub, shower; also an owned washer or kitchen sink in `state.washers`) (builder-check call):**
  - **Qoladi:** adds nothing at all. No purchase, no «Ish: … o'rnatish», no parts (`FIXTURE_PARTS`), no mixer work, and no derived points, pipes, fittings or «nuqtani ulash». It is already connected. `_plumbing_lines`, `_fixture_role` and `_derived_points` must skip it. A test pins that importing an owned toilet into a room with no plumbing adds 0 lines.
  - **Almashtiriladi:** the new fixture is priced exactly as today (purchase, installation, parts, mixer, its points). In addition there is one removal line for the old one, from the existing `work_demolition_fixture_uzs.<kind>`.
  - **Olib tashlanadi:** only the removal line, `work_demolition_fixture_uzs.<kind>`.
  - Pipes and points of new work count only when the user works in Quvurlar (`state.plumbing` exists) or places a new or replacing fixture, as today.
- **Plumbing demolition and the existing `plumbingDemolition` checkbox (builder-check call):**
  - Removing an owned fixture that is replaced or removed is priced **whether or not** the checkbox is ticked. It is real work the user chose item by item.
  - In a room with reviewed scan data, the checkbox no longer counts «one old fixture per new one». Fixture removals come only from the owned items. That avoids charging for removing an old sink that never existed.
  - The checkbox keeps only its «eski quvurlarni demontaj qilish» (old pipes) line.
  - Rooms without scan data keep today's behaviour unchanged.
  - Never price the same old fixture twice.
- The estimate text («Smeta» page and PDF) groups these lines under the existing categories. No new section is needed, except that removal and moving lines read clearly («Ish: …»).

## Constraints

- **The server stays the source of truth for scans.** Matching runs on the backend (one tested function used by both mobile and web) and is exposed as an endpoint. For example, `GET /rooms/{id}/room-scan/matches` returns the proposed catalog match per object.
- **No migration is needed for phase 1** if `owned`, `scanIndex`, `replacedBy` and `removed` live in `room.state.furniture` entries (JSON). If a migration turns out to be needed, it must be small and safe.
- **Mobile:** iOS 17+ RoomPlan only for phase 1. The mobile release stays on hold until the owner says «reliz» in the mobile session.
- **Merging to master deploys prod with migrations.** Merge only on the owner's word.
- **Paid AI** (phase 2 and 3) needs the owner's explicit go-ahead before it is switched on in prod.
- **Seeds:** do not change existing catalog rows. If a category has no model at all (for example, no TV), report it rather than add models.

## Scope of this plan

**Plan and build phase 1 only.** Phase 2 gets its own short plan once phase 1 has shipped.

One note for phase 2 already: AI suggestions must be stored apart from accepted choices, for example `designState.demolitionSuggestions`, so the estimate never reads them. Accepting a suggestion copies it into `designState.demolition` **(builder-check call)**.

## Work split

- **Web + backend sub-session (phase 1):**
  - the matching function and endpoint;
  - `owned` in the store and the Studio sheet;
  - the Studio review sheet, for new and old scans;
  - the «tayyor» stage on import;
  - the AI-designer guard;
  - the estimate rules and new norms;
  - tests.
- **Mobile session:** nothing in phase 1, unless the builder finds the app does not open the Studio after a scan. Phase 2 adds photo capture.

## Left to the builder

- Exact tolerances, the confidence threshold and the snapping angle.
- The marker's look, within the #511 bottom-sheet style.
- Starting prices for the new norms (flag them for the owner).
- How the Studio review sheet is reached after its first, one-time banner.

## Done means (phase 1)

- One PR to `andoza_ai` (backend + Studio), not merged.
- Tests:
  - matching (each category, appliances by name in `boshqa`, no match, wall-hung, washer → `state.washers`);
  - an owned item adds no purchase;
  - an owned toilet that stays adds no plumbing lines at all;
  - each Qoladi / Almashtiriladi / Olib tashlanadi estimate case;
  - plumbing removal is not double-counted with the checkbox;
  - the move-out line fires only on explicit picks;
  - the scan import sets «tayyor» only when no stage is set;
  - the AI designer adds no duplicate one-per-room item.
- 375×812 screenshots: the review sheet, a room with owned items, each of the three choices and the estimate lines. Use an old scanned room's stored objects (local copy, no prod writes).
