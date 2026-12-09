# Room scan → «Sizniki» furniture (phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A LiDAR-scanned room's stored `room_scan.objects` become confirmed catalog models marked «Sizniki» in the Studio, with Qoladi / Almashtiriladi / Olib tashlanadi choices, and the estimate prices them by the spec's rules.

**Architecture:** The backend matches each scan object to a catalog row (pure function) and serves the proposals at `GET /rooms/{id}/room-scan/matches`; `POST /rooms/{id}/room-scan/review` records that the review happened and sets the stage to «tayyor» on import. The Studio shows a one-time review sheet, writes confirmed items into `state.furniture` / `state.washers` with `owned: true` (JSON state, no migration), and lets the user keep / replace / remove each one. `smeta.py` skips owned items as purchases and adds removal / move-out work lines.

**Tech Stack:** FastAPI + SQLAlchemy async (backend, pytest with mocked DB), React 18 + TS + zustand/zundo + three.js (frontend, vitest + jsdom).

**Spec:** `docs/superpowers/specs/2026-12-09-room-scan-existing-contents-design.md` (read it first; every task implicitly includes it).

## Global Constraints

- No DB migration. New fields live in `room.state` JSON (`furniture[]`, `washers[]`) and `room.room_scan` JSON (`review_done`).
- Do not change catalog seed rows (`backend/app/seed_data/**`).
- No paid AI calls anywhere in this phase.
- No mobile (`andoza_ai_mobile`) changes.
- New norm keys go into `backend/app/data/extra_works_norms.json` (with a `_source_…` note saying "starting value, owner to review") **and** `backend/app/services/norm_catalog.py` CATALOG["extra_works"] (test_norm_overrides enforces this).
- Line labels are Uzbek and start «Ish: …» for work.
- Owned-field names (exact): `owned: true`, `scanIndex: number`, `removed: true`, `replacedBy: string` (id of the replacing placed item / washer).
- Status of an owned entry: `removed === true` → "removed"; else `replacedBy` set → "replaced"; else → "stays". An entry without `owned === true` is never treated as owned.
- Coordinates: studio `PlacedFurniture.x/y` are **mm in a frame centred on the MEAN of the room's vertices** (planPolygon.ts header; backend `plumbing._room_walls` uses the same frame). Scan objects `x, y` are metres in the API-vertex frame (bbox min corner origin). So `x_mm = round((obj.x − meanX) * 1000)`, same for y. Rotation: radians, front direction = `(sin r, cos r)` (lib/plumbingPoints.ts, backend `plumbing.fixture_points`). The studio applies `model_yaw` itself in an inner group, so the placement rotation does NOT add `model_yaw`; catalog footprints are already turned.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Stage only files you touched by name.
- Backend tests: `cd backend && /private/tmp/claude-501/s/881682831621/scratchpad/venv/bin/python -m pytest tests/<file> -q -p no:cacheprovider`.
- Frontend tests: `cd frontend && npx vitest run <path>`; type check `npx tsc --noEmit -p tsconfig.json` (node at `~/.local/node/bin`, add to PATH). Delete any `tsc -b` artefacts (`vite.config.js/.d.ts`, `*.tsbuildinfo`, `pwaWorkbox.js/.d.ts`, `seoMeta.js/.d.ts`) if they appear.

## Review Focus

1. **A room with plumbing points already saved (`"plumbing" in state`) that contain points with `fixtureId` = an owned toilet's id** (the studio saved them before the fix) → the estimate must not price those points. Test in Task 3.
2. **An owned item that is replaced, then set back to Qoladi** → the replacement item is deleted and only one item stands; the estimate shows no purchase and no removal. Test in Task 6.
3. **A scan object at a position outside the polygon or with zero/negative size** (RoomPlan noise) → matcher still returns a sane placement clamped inside the room, never crashes. Test in Task 1.
4. **A room re-scanned after review (new upload overwrites `room_scan` without `review_done`)** → the sheet shows again for the new objects; already-imported owned entries whose `scanIndex` no longer matches are left alone. Covered by `upload_room_scan` rewriting `room_scan` (no change) + Task 7 test that the sheet opens when `review_done` is absent even if owned entries exist.
5. **Undo right after «Xonaga qo'shish»** → all imported items disappear in one step. Test in Task 6.

---

## Backend

### Task 1: Scan-object → catalog matcher (pure)

**Files:**
- Create: `backend/app/services/room_scan_match.py`
- Create: `backend/tests/fixtures/room_scan_old_room.json` (hand-made copy of an old scanned room: `geometry` with 4–6 walls ids "0".."n" and `vertices` in metres, `room_type: "mehmonxona"`, `room_scan.objects` with one each of sofa, bed, storage (low, 0.5 m high), storage under a television, table, chair, refrigerator, stove, television, washer, sink, toilet, fireplace, other; one object `confidence: "low"`)
- Test: `backend/tests/test_room_scan_match.py`

**Interfaces:**
- Produces:
  - `@dataclass CatalogPick(furniture_id: str, name: str, category: str, placement: str, footprint_w: float|None, footprint_d: float|None, height_cm: float|None, price_uzs: int|None, thumbnail_key: str|None)`; `CatalogPick.from_row(row) -> CatalogPick`.
  - `@dataclass ScanMatch(index: int, category: str, kind: Literal["furniture","washer","kitchen_sink","unrecognised"], label: str, size_m: dict[str,float], confidence: str, default_checked: bool, size_differs: bool, x_mm: int, y_mm: int, rotation: float, scale: float|None, wall_id: str|None, position_mm: int|None, match: CatalogPick|None, alternatives: list[CatalogPick])`.
  - `match_scan_objects(objects: list[dict], rows: list, geometry: dict, kitchen: bool) -> list[ScanMatch]` — `rows` are Furniture-like objects (attributes as the ORM model); caller has already filtered to active, approved, has-GLB rows.
  - Constants: `SIZE_TOLERANCE = 0.35`, `SCALE_TOLERANCE = 0.12`, `SNAP_DEG = 10.0`, `WALL_TOUCH_M = 0.25`, `MAX_ALTERNATIVES = 8`, `SCAN_LABELS` (Uzbek label per RoomPlan category: sofa «Divan», bed «Karavot», storage «Shkaf», table «Stol», chair «Stul», refrigerator «Muzlatkich», stove «Plita», television «Televizor», washer «Kir yuvish mashinasi», sink «Rakovina» / «Moyka» in a kitchen, toilet «Unitaz», bathtub «Vanna», fireplace «Kamin», stairs «Zina», other «Boshqa narsa»).

Rules the tests pin (decisions, not open):
- Candidate rows per category: sofa→`category=="divan"`; bed→`karavot`; table→`stol`; chair→`stul`; storage→`shkaf`, except a storage whose plane footprint overlaps a detected television's → rows whose `infer_role(category,name)=="tv_unit"` (any category); refrigerator→`boshqa` with name `/muzlatkich|холодильник|refrigerator|fridge/i`; stove→`boshqa` name `/plita|плита|stove|cooker|duxovka/i` and not `/vityajka|вытяжк|hood/i`; television→`boshqa` name `/televizor|телевизор|\btv\b/i` and not `/tumba|тумб|stand|stol|стол/i`; toilet/bathtub→ any row with `infer_role == "toilet"/"bathtub"`; sink outside a kitchen → `infer_role == "sink"`; sink in a kitchen → `kind="kitchen_sink"`, washer → `kind="washer"` (no catalog row, `match=None`); fireplace/stairs/other → `kind="unrecognised"`, `default_checked=False`.
- Wall-hung rows (`placement=="devor"`) are candidates only when the object touches a wall (centre-to-wall distance ≤ depth/2 + `WALL_TOUCH_M`). `placement=="shift"` rows are never candidates.
- Score: sort each side pair (row long/short vs object long/short) so either orientation fits; `score = |ln(rl/ol)| + |ln(rs/os)| + 0.5*|ln(rh/oh)|` (height term skipped when either height missing); rows without footprints are skipped. Best = lowest score; `alternatives` = next best up to `MAX_ALTERNATIVES` (best first, best excluded).
- `size_differs = |row_long/obj_long − 1| > SIZE_TOLERANCE`. `scale = round(obj_long/row_long, 2)` only when `|obj_long/row_long − 1| ≤ SCALE_TOLERANCE` and ≠ 1.0, else `None`.
- No candidate row at all → `kind="furniture"`, `match=None`, `default_checked=False`.
- `default_checked = confidence != "low" and match is not None` (washer/kitchen_sink: `confidence != "low"`).
- Placement: `x_mm,y_mm` per Global Constraints, clamped inside the polygon (move to the nearest point 0.1 m inside the nearest wall if outside). Width axis = `(cos rot, sin rot)` from the stored `rotation`. If the object touches a wall whose direction is within 20° of the width axis → front = that wall's inward normal; else front = the perpendicular of the width axis that points toward the room centre. `rotation = atan2(front_x, front_z)`, then snapped to the nearest wall-normal direction when within `SNAP_DEG`.
- Washer / kitchen sink: `wall_id` = nearest wall (use `app.services.plumbing._room_walls` / `_wall_walk`), `position_mm` = distance of the object's centre projected on that wall, measured along the wall walk, clamped to `[0, length_mm]` and rounded with `_js_round`.

- [ ] **Step 1: Write the failing tests** in `test_room_scan_match.py` (load the fixture; build rows with `SimpleNamespace(id=uuid4(), category=…, name_uz=…, placement="pol", footprint_w=…, footprint_d=…, height_cm=…, price_uzs=…, thumbnail_key=None, model_yaw=0)`):
  - `test_sofa_maps_to_the_nearest_divan_either_orientation` (object 2.1×0.9; rows 2.0×0.9 and 0.9×2.05 and 1.5×0.8 → picks one of the first two by score, alternatives contain the rest)
  - `test_each_furniture_category_reads_its_own_catalog_category` (bed→karavot, table→stol, chair→stul, storage→shkaf)
  - `test_low_storage_prefers_a_low_chest_over_a_tall_wardrobe` (0.8×0.45×0.5 object; rows komod 80×45×55 and shkaf 80×50×200 → komod)
  - `test_storage_under_a_tv_matches_a_tv_stand`
  - `test_appliances_are_matched_by_name_inside_boshqa` (refrigerator→"Muzlatkich …", stove→"Gaz plita …" not "Oshxona vityajkasi", television→"Televizor …" not "TV tumba")
  - `test_toilet_bathtub_and_bathroom_sink_match_fixture_rows`
  - `test_washer_becomes_a_washer_entry_on_its_wall` (kind "washer", match None, wall_id in geometry ids, 0 ≤ position_mm ≤ wall length)
  - `test_sink_in_a_kitchen_becomes_a_kitchen_sink_entry` (kitchen=True → kind "kitchen_sink")
  - `test_fireplace_stairs_other_are_unrecognised_and_unticked`
  - `test_no_catalog_row_gives_no_match_and_unticked`
  - `test_wall_hung_row_only_for_an_object_touching_a_wall`
  - `test_far_off_size_is_flagged_size_differs_but_still_offered` (object 3.0 m, only row 1.5 m → match set, size_differs True, scale None)
  - `test_small_difference_gets_a_scale_override` (object 2.1, row 2.0 → scale 1.05)
  - `test_low_confidence_is_unticked`
  - `test_position_is_in_the_studio_frame_centred_on_the_vertex_mean`
  - `test_object_against_a_wall_faces_into_the_room` (sofa centred 0.45 m from wall "0" → front · inward normal of wall "0" > 0.99)
  - `test_outside_or_degenerate_object_is_clamped_inside_and_does_not_crash` (Review Focus 3: x far outside, width 0)
- [ ] **Step 2: Run, expect FAIL** (`ModuleNotFoundError: app.services.room_scan_match`).
- [ ] **Step 3: Implement** `room_scan_match.py` to the rules above.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(scan): match scanned objects to catalog models`.

### Task 2: Matches + review endpoints

**Files:**
- Create: `backend/app/routers/room_scan_review.py` (register it where `rooms.router` is registered — find with `grep -rn "rooms.router\|include_router" backend/app`)
- Test: `backend/tests/test_room_scan_review_router.py` (copy the mocked-db pattern of `tests/test_room_scan_router.py` and `tests/test_room_rows.py`)

**Interfaces:**
- Consumes: `match_scan_objects`, `CatalogPick` (Task 1); `_get_owned_room` from `app.routers.rooms`; `smeta._is_kitchen`; `absolute_media_url` for thumbnails (the same way `routers/catalog.py` builds `thumbnail_url`).
- Produces:
  - `GET /rooms/{room_id}/room-scan/matches` → `200 {"review_done": bool, "items": [ScanMatch as JSON, with match/alternatives serialised as {"furniture_id","name","category","placement","footprint_w","footprint_d","height_cm","price_uzs","thumbnail_url"}]}`; `404` if the room has no `room_scan`; `{"review_done": …, "items": []}` when it has no objects. Rows queried: `Furniture.is_active.is_(True)`, `status=="approved"`, `glb_key IS NOT NULL`.
  - `POST /rooms/{room_id}/room-scan/review` body `{"imported": bool}` → sets `room.room_scan = {**room.room_scan, "review_done": True}` (new dict so SQLAlchemy sees the change); when `imported` is true and the room has **no** `RoomState` row, creates one with `current_state="tayyor"`; an existing row is never changed. Returns `{"review_done": true, "stage": <current_state or null>}`. `404` without `room_scan`.

- [ ] **Step 1: Failing tests:** `test_matches_lists_every_object_with_its_proposal` (uses the Task 1 fixture), `test_matches_404_without_a_scan`, `test_review_marks_done`, `test_import_sets_tayyor_when_no_stage_row`, `test_import_leaves_an_existing_stage_alone` (row "xom" stays "xom"), `test_later_without_import_sets_no_stage`.
- [ ] **Step 2: Run, expect FAIL (404 route).**
- [ ] **Step 3: Implement the router.**
- [ ] **Step 4: Run, expect PASS**, plus `tests/test_room_scan_router.py` still green.
- [ ] **Step 5: Commit** `feat(scan): matches and review endpoints; import sets «tayyor» once`.

### Task 3: Estimate rules for owned items + new norms

**Files:**
- Create: `backend/app/services/owned_items.py`
- Modify: `backend/app/services/smeta.py` (`_furniture_lines`, `_assembly_work_lines`, `_plumbing_lines`, `_derived_points`, `_demolition_lines` call site, `compute_estimate`), `backend/app/services/washer.py` (`valid_washers` gains `include_owned: bool = False`)
- Modify: `backend/app/data/extra_works_norms.json`, `backend/app/services/norm_catalog.py`
- Test: `backend/tests/test_smeta_owned.py`

**Interfaces:**
- Produces (in `owned_items.py`):
  - `owned_status(entry: object) -> Literal["stays","replaced","removed"] | None`
  - `is_owned(entry: object) -> bool`
  - `scan_reviewed(room) -> bool` — `getattr(room, "room_scan", None)` is a dict with `review_done is True`.
  - `explicit_finish_picked(room) -> bool` — True when any of: a `designState.wallCoverings` value whose `kind != "plaster"`; `floorConfigured is True`; `demolition` dict with a non-empty `walls` pick or a `floor` pick; `plaster` or `screed` is a dict; `ceiling` is a dict; `room.surfaces` has any truthy value.
- New norms (extra_works, starting values, flag for owner): `work_remove_item_uzs = 100000` («Ish: eski mebel yoki texnikani olib chiqib tashlash», so'm/dona), `work_move_furniture_uzs = 50000` («Ish: mebelni chiqarish va qaytarish», so'm/dona).

Rules (exact):
- Owned furniture entries (any status) and owned washers (any status) bring **no** purchase line, no assembly line, no plumbing fixture line, no parts, no install work, no mixer, no points (derived or washer), no washer/dishwasher work or socket. Saved `plumbing` points whose `fixtureId` is an owned entry's id are dropped.
- Replaced or removed owned furniture whose role (`_fixture_role`) is a plumbing role → one line per role: label `f"Ish: eski {name}ni olib chiqib tashlash"` with `name = _work_names(kitchen)[role]`, qty = count, price `plumbing_norms work_demolition_fixture_uzs[role]`, category `"santexnika"`. Replaced/removed owned **kitchen_sink** washers count as role `"sink"` here.
- Replaced or removed other owned furniture and owned washing machines/dishwashers → lines `f"Ish: olib chiqib tashlash — {label}"` (label = catalog name / entry name / «Kir yuvish mashinasi» / «Idish yuvish mashinasi»), qty per distinct label, price `work_remove_item_uzs`, category `"demontaj"`.
- Owned furniture that **stays**, not a plumbing fixture, counted → when `explicit_finish_picked(room)` and count > 0: one line «Ish: mebelni chiqarish va qaytarish», qty = count, unit "dona", price `work_move_furniture_uzs`, category `"demontaj"`.
- `plumbingDemolition is True`: when `scan_reviewed(room)` → only the «Ish: eski quvurlarni demontaj qilish» line; otherwise today's two lines unchanged. Owned removals above are priced whether or not the checkbox is ticked. Never both for the same fixture.
- A replacing (new, not owned) item is priced exactly as today.

- [ ] **Step 1: Failing tests** in `test_smeta_owned.py` (use `SimpleNamespace` rooms like `tests/test_furniture_pricing.py` / `test_smeta_bathroom_e2e.py`; call `compute_estimate` where a whole-estimate assertion is needed):
  - `test_an_owned_sofa_that_stays_adds_no_purchase` (sum of `jihoz` lines == 0)
  - `test_an_owned_toilet_that_stays_adds_no_lines_at_all` (room with no plumbing and only the owned toilet → `_plumbing_lines(room) == []`; compute_estimate has no santexnika line)
  - `test_saved_points_of_an_owned_toilet_are_not_priced` (Review Focus 1)
  - `test_an_owned_washer_that_stays_adds_nothing`
  - `test_replaced_sofa_prices_the_new_one_and_one_removal`
  - `test_removed_sofa_prices_only_the_removal`
  - `test_replaced_toilet_prices_new_fixture_as_today_plus_fixture_demolition` (the new toilet's purchase, «Ish: unitaz o'rnatish», parts unchanged vs a room with just the new toilet; plus «Ish: eski unitazni olib chiqib tashlash» at `work_demolition_fixture_uzs.toilet`; no `work_remove_item_uzs` line)
  - `test_removed_kitchen_sink_uses_the_sink_demolition_norm`
  - `test_checkbox_in_a_reviewed_room_prices_only_old_pipes` (reviewed room, new toilet + checkbox → no «Ish: eski santexnikani demontaj qilish», yes old pipes)
  - `test_checkbox_and_owned_removal_never_double_count` (reviewed room, replaced owned toilet + checkbox → exactly one toilet removal amount in all lines)
  - `test_unreviewed_room_keeps_todays_checkbox_lines`
  - `test_move_out_fires_only_on_an_explicit_pick` (owned staying sofa: plaster default walls → no line; paint wall → one line qty 1; demolition floor pick → line; default `floorType` without `floorConfigured` → no line)
  - `test_move_out_is_one_line_per_room` (2 owned sofas + bed → one line qty 3)
  - `test_new_norms_are_named_for_the_admin` (`norm_catalog.CATALOG["extra_works"]` has both keys)
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** `owned_items.py`, the smeta changes, the norms.
- [ ] **Step 4: Run** the new file + `tests/test_smeta_*.py tests/test_furniture_pricing.py tests/test_norm_overrides.py tests/test_admin_norms.py` → PASS.
- [ ] **Step 5: Commit** `feat(smeta): owned scan items — no purchase, removal and move-out work`.

### Task 4: AI designer respects owned items (backend)

**Files:**
- Modify: `backend/app/services/ai_designer.py` (`validate_plan` gains `fixed_roles: frozenset[str] = frozenset()`; `build_user_message` gains an owned-items line; `design_room` reads `room.get("owned_roles")`)
- Modify: the router that builds the `room` dict for `design_room` (`grep -n "design_room(" backend/app/routers/*.py`): add `room["owned_roles"]` = roles (`infer_role(category, name)`) of `state.furniture` entries with `owned_status == "stays"`, resolving category/name from the catalog row or entry name.
- Test: `backend/tests/test_ai_designer_owned.py`

**Interfaces:**
- Consumes: `owned_status` (Task 3).
- Produces: `validate_plan(..., fixed_roles=frozenset({"sofa"}))` drops any furniture whose role is in `ONE_PER_ROOM` and in `fixed_roles`, with warning «Xonada sizning o'z mebelingiz bor — ikkinchisi qo'shilmadi».

- [ ] **Step 1: Failing tests:** `test_no_second_sofa_when_an_owned_sofa_stays`, `test_owned_removed_sofa_does_not_block_a_new_one` (router-level helper returns no "sofa"), `test_prompt_tells_the_model_about_owned_pieces` (`build_user_message` text contains «Sizniki»).
- [ ] **Step 2: Run, expect FAIL.**  **Step 3: Implement.**  **Step 4: PASS + `tests/test_ai_designer.py`, `tests/test_ai_design_*` green.**
- [ ] **Step 5: Commit** `feat(ai-design): owned pieces stay fixed, no duplicate sofa/bed`.

## Frontend

### Task 5: Owned fields in the store, 3D and plumbing

**Files:**
- Modify: `frontend/src/store/types.ts` (`PlacedFurniture` and `Washer` gain `owned?: true; scanIndex?: number; removed?: true; replacedBy?: string`)
- Create: `frontend/src/lib/ownedItems.ts`
- Modify: `frontend/src/lib/washer.ts` (`saneWashers` keeps the four fields; `washerPoints`/`withWasherPoints` skip owned washers), `frontend/src/lib/plumbingPoints.ts` (`withFixturePoints` skips owned entries), `frontend/src/features/studio/StudioFurniture.tsx` (render filters at the `DraggableFurnitureModels` filter ~line 1374 and `FurnitureModels` ~289: skip `isHidden`), plan views `features/studio/MebelPlanView.tsx`, `PlanFurniture.tsx` and the collision obstacle list (~line 973): skip hidden; the washer renderer(s) (`grep -rn "washers" frontend/src/pages/studio/three-d frontend/src/features --include=*.tsx`): skip hidden.
- Modify: `frontend/src/store/slices/furnitureSlice.ts`, `frontend/src/store/slices/washerSlice.ts` (new actions below)
- Test: `frontend/src/lib/__tests__/ownedItems.test.ts`, `frontend/src/store/slices/__tests__/ownedChoice.test.ts`

**Interfaces:**
- Produces (`lib/ownedItems.ts`): `type OwnedStatus = 'stays'|'replaced'|'removed'`; `ownedStatus(e: {owned?: true; removed?: true; replacedBy?: string}): OwnedStatus | null`; `isHidden(e) : boolean` (owned and status ≠ 'stays'); `ownedChoiceLabel: Record<OwnedStatus,string>` = `{stays:'Qoladi', replaced:'Almashtiriladi', removed:'Olib tashlanadi'}`.
- Store actions (each one `set()` = one undo step, `isDirty: true`, plumbing recomputed with `withFixturePoints` like `placeFurniture`):
  - `setOwnedFurnitureChoice(id: string, choice: 'stays'|'removed')` — 'removed' sets `removed: true`; 'stays' clears `removed` and, if `replacedBy`, deletes that replacing item and clears `replacedBy`. If the item had `replacedBy` and choice is 'removed', the replacing item is deleted too.
  - `replaceOwnedFurniture(id: string, furnitureId: string): string` — places a new item (same path as `placeFurniture`, so name/price snapshots come along) at the old one's `x, y, rotation, wallId, elevationMm, onCeiling`, sets old `replacedBy = newId`, clears `removed`; replaces an earlier replacement if one exists; returns the new id.
  - `setOwnedWasherChoice(id: string, choice: 'stays'|'removed')`, `replaceOwnedWasher(id: string): string` (new washer same `wallId, positionMm, kind, widthMm`, not owned) — same semantics.

- [ ] **Step 1: Failing tests:** `ownedStatus` table; `saneWashers keeps owned fields`; `withFixturePoints gives an owned toilet no points`; `washer points skip an owned washer`; slice tests `replace then undo restores one owned item`, `replace then Qoladi leaves only the owned item` (Review Focus 2), `removed item is hidden but kept in state`.
- [ ] **Step 2: FAIL.**  **Step 3: Implement.**  **Step 4: PASS** + `npx vitest run src/lib src/store` green, `tsc` clean.
- [ ] **Step 5: Commit** `feat(studio): owned items in the store — hidden when removed/replaced, no plumbing points`.

### Task 6: Scan import (API + pure builder + store action)

**Files:**
- Modify: `frontend/src/lib/api/rooms.ts` (`RoomScan` gains `review_done?: boolean`; add `getScanMatches(roomId): Promise<ScanMatchesResponse>` and `markScanReviewed(roomId, imported: boolean): Promise<{review_done: true; stage: string|null}>` with the Task 2 shapes as TS types `ScanMatchItem`, `ScanCatalogPick`)
- Create: `frontend/src/lib/scanImport.ts`
- Modify: `frontend/src/store/slices/furnitureSlice.ts` (action `importScanItems`)
- Test: `frontend/src/lib/__tests__/scanImport.test.ts`, `frontend/src/store/slices/__tests__/importScanItems.test.ts`

**Interfaces:**
- Produces:
  - `type ScanPick = { index: number; furnitureId: string | null }` (`furnitureId` = the chosen match or alternative; ignored for washer/kitchen_sink).
  - `buildScanEntries(items: ScanMatchItem[], picks: ScanPick[], catalog: CatalogFurniture[], newId: () => string): { furniture: PlacedFurniture[]; washers: Washer[] }` — furniture entry `{id, furniture_id, x: x_mm, y: y_mm, rotation, owned: true, scanIndex: index, name, ...(scale ? {scaleOverride: scale} : {})}` plus `wallId/elevationMm` for a `placement=="devor"` row and `onCeiling` never (use the same helper `placeFurniture` uses for hung pieces — find it in furnitureSlice / lib/furnitureMount); washer entry `{id, wallId: wall_id, positionMm: position_mm, owned: true, scanIndex, ...(kind==='kitchen_sink' ? {kind:'kitchen_sink'} : {})}`. Items whose `index` is not in `picks`, unrecognised items and furniture with no pick are skipped. An index already present as `scanIndex` in the current state is skipped (no double import).
  - store `importScanItems(entries: {furniture: PlacedFurniture[]; washers: Washer[]})` — one `set()` (one undo step), plumbing recomputed.
- [ ] **Step 1: Failing tests:** builder mapping (furniture fields, scale only when given, washer/kitchen sink, skips, no double import); store: `import then undo removes all in one step` (Review Focus 5).
- [ ] **Step 2: FAIL.**  **Step 3: Implement.**  **Step 4: PASS.**
- [ ] **Step 5: Commit** `feat(studio): build owned entries from scan matches`.

### Task 7: Review sheet + ⋮ entry

**Files:**
- Create: `frontend/src/components/studio/ScanReviewSheet.tsx`
- Modify: `frontend/src/pages/studio/three-d/ThreeDPage.tsx` (state + mount, exclusive with `showPanel` / `openingSheet` like OpeningSheet), `frontend/src/pages/studio/three-d/ToolsDrawerPanel.tsx` (new optional prop `scanItems?: () => void` → row «Skanerdagi narsalar» with `MENU_ROW`/`MENU_ICON`), `frontend/src/pages/studio/StudioPage.tsx` only if needed to refresh the room query after review (`queryClient.invalidateQueries(['room', roomId])`).
- Test: `frontend/src/components/studio/ScanReviewSheet.test.tsx`

**Behaviour (decided):**
- Look: copy `OpeningSheet.tsx` (fixed bottom, `rounded-t-3xl`, `max-h-[60vh]` scroll body, grab + ✕, swipe-down closes, no backdrop, `role="dialog"`).
- Auto-opens once on Studio entry when `room.room_scan?.objects?.length > 0` and `room.room_scan.review_done !== true` (fetches `getScanMatches`). Title «Skanerda topildi». Each line: thumbnail (`thumbnail_url`, fallback emoji 🪑), label + size «Divan · 2.1 m», chip «o'lchami farq qiladi» when `size_differs`, chip «tanilmadi» for unrecognised (no controls), «Katalogda mos model yo'q» when `match` null; a checkbox (default `default_checked`), «Boshqa model» (expands the `alternatives` row of thumbnails; tapping one makes it the pick), and «O'chirish» (unticks and greys the line).
- «Xonaga qo'shish (N)» → `importScanItems(buildScanEntries(...))`, then `markScanReviewed(roomId, true)`, close. «Keyinroq» → `markScanReviewed(roomId, false)`, close.
- The ⋮ row «Skanerdagi narsalar» shows only for rooms with scan objects; it reopens the sheet. When owned items exist, the sheet shows a second section «Sizniki» listing every owned furniture item and washer with the three choice chips (Qoladi / Almashtiriladi / Olib tashlanadi) wired to the Task 5 actions (Almashtiriladi on furniture opens the Task 8 picker; on a washer calls `replaceOwnedWasher`). Already-imported scan indices are not offered again in the review list.
- [ ] **Step 1: Failing tests** (mock the two API calls): `opens with the found items, low confidence unticked`, `Xonaga qo'shish imports ticked items and marks reviewed (imported=true)`, `Keyinroq marks reviewed with imported=false and imports nothing`, `unrecognised line has no checkbox`, `Boshqa model swaps the pick`, `does not auto-open when review_done`, `owned section lists items with three choices`.
- [ ] **Step 2: FAIL.**  **Step 3: Implement.**  **Step 4: PASS**, tsc clean.
- [ ] **Step 5: Commit** `feat(studio): scan review sheet and «Skanerdagi narsalar» menu row`.

### Task 8: «Sizniki» marker and choices on the furniture card; replace picker

**Files:**
- Modify: `frontend/src/features/studio/FurnitureCard.tsx` (new optional props `owned?: OwnedStatus | null; onOwnedChoice?: (c: 'stays'|'replaced'|'removed') => void`), `frontend/src/features/studio/StudioFurniture.tsx` (pass them for the selected item), `frontend/src/components/studio/AddObjectSheet.tsx` (new optional prop `onPick?: (furnitureId: string) => void`; in swap mode, when given, «+» calls `onPick(id)` and `onClose()` instead of `placeFurniture`), `ThreeDPage.tsx` / `ThreeDOverlaySheets.tsx` (state `ownedReplace: {id, category, x, y, rotation} | null` → opens AddObjectSheet in swap mode with `initialCategory` = the owned item's catalog category, `onPick` → `replaceOwnedFurniture(id, furnitureId)`).
- Test: `frontend/src/features/studio/__tests__/FurnitureCardOwned.test.tsx`, `frontend/src/components/studio/__tests__/AddObjectSheetPick.test.tsx`

**Behaviour:** an owned card shows a small pill «Sizniki» next to the name and a 3-chip segmented row (current status highlighted). Qoladi/Olib tashlanadi call the store action directly; Almashtiriladi opens the picker. A removed/replaced owned item is hidden in 3D, so it is reached again only from the ⋮ sheet's «Sizniki» section (Task 7). The price line on an owned card reads «Sizniki — xarid yo'q» instead of a price.
- [ ] **Step 1: Failing tests:** card renders pill + chips only when `owned`; chip click calls `onOwnedChoice`; AddObjectSheet with `onPick` does not call `placeFurniture`.
- [ ] **Step 2: FAIL.**  **Step 3: Implement.**  **Step 4: PASS**, tsc clean.
- [ ] **Step 5: Commit** `feat(studio): «Sizniki» marker with Qoladi / Almashtiriladi / Olib tashlanadi`.

### Task 9: AI design / ready-made styles respect owned items (frontend)

**Files:**
- Modify: `frontend/src/lib/aiDesign.ts` (`designRoomState`)
- Test: `frontend/src/lib/__tests__/aiDesignOwned.test.ts`

**Behaviour:** hidden owned items (removed/replaced) are not in `taken`; owned items that stay are kept (already true: not `fromDesign`) and block space (already true); a new design piece whose role (`inferRole` from `lib/furnitureRole.ts`) is `sofa` or `bed` (`ONE_PER_ROOM_ROLES = ['sofa','bed']`, exported) is dropped when a staying owned item has that role.
- [ ] **Step 1: Failing tests:** `no second sofa when an owned sofa stays`, `a removed owned sofa frees its space and its role`, `owned items survive applying a design`, `new pieces do not overlap an owned bed`.
- [ ] **Step 2: FAIL.**  **Step 3: Implement.**  **Step 4: PASS.**
- [ ] **Step 5: Commit** `feat(ai-design): ready-made styles keep owned pieces fixed, no duplicate sofa/bed`.

## Task 10: Verification and QA (controller, not a subagent)

- Full backend suite (background) and full `npx vitest run`, `npx tsc --noEmit`, delete tsc artefacts.
- Local backend + local dev server with an old scanned room built from `tests/fixtures/room_scan_old_room.json`; 375×812 screenshots into `docs/qa/img-2026-12-09-skaner-mebel/`: review sheet, room with owned items, Qoladi / Almashtiriladi / Olib tashlanadi, estimate lines.
- One PR to master, not merged.
