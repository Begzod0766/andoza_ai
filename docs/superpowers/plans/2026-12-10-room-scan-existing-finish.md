# Room scan phase 2 — current wall and floor finish: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A vision model reads the room's old wall and floor finish from scan frames or Studio photos; the Studio draws it as «Hozirgi holat», suggests stripping in Demontaj as «AI taklifi», and the estimate never prices it.

**Architecture:** Backend: `services/room_finish.py` (parse, wall mapping, analysis with limits, temp-file lifecycle) behind two multipart endpoints in `routers/room_scan_review.py`; result in `room.room_scan["finish_analysis"]`. Frontend: pure libs `lib/existingFinish.ts` (what the 3D draws) and `lib/demolitionSuggestions.ts` (the rule table), wired into the design slice, the 3D scene, the Demontaj panel and the scan review sheet. The estimate reads neither `existingFinish` nor `demolitionSuggestions`.

**Tech Stack:** FastAPI, SQLAlchemy async, fakeredis, pytest; React 18 + TS, zustand, react-query, vitest + Testing Library, i18next, three.js / r3f.

**Spec:** `docs/superpowers/specs/2026-12-10-room-scan-existing-finish-design.md` (owner-approved 2026-12-10, builder-check calls included).

## Global Constraints

- Never call a paid model. Every test mocks `call_llm` (or `get_client`). No prod key, no prod DB, no S3 writes.
- No migration: everything is JSON in `room.room_scan` and `room.state.designState`.
- Don't change catalog seeds. Don't touch the mobile repo.
- Limits: photos 3 per room/day and 10 per user/day; scan frames 3 per room/day and 40 per user/day (own pool). Model failure gives the try back.
- Images are deleted right after the analysis (also on failure). Only the result is kept.
- All new UI text in uz/ru/en (`frontend/src/i18n/locales/{uz,ru,en}.json`); any new estimate text also in `backend/app/services/smeta_locale.json` (uz/ru/en).
- Touch targets ≥ 44 px (`h-11`/`min-h-[44px]`); muted text is `text-ink-muted`, never `text-gray-*` in new code.
- Confidence threshold: `FINISH_CONFIDENCE_MIN = 0.5` (backend and frontend constants, same value).
- Python: `cd backend && python -m pytest`; frontend: `cd frontend && ~/.local/node/bin/npx vitest run <file>` (node lives at `~/.local/node/bin`).
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Stage only named files. Never stage `docs/handoff/*`, `docs/partners/*`.

## Data contracts (shared by every task)

`room.room_scan["finish_analysis"]` (server writes, both clients read):
```json
{ "source": "scan_frames"|"photos", "analyzed_at": "ISO",
  "walls": { "<studio wall id>"|"ALL": { "kind": "paint"|"oboy"|"tile"|"other", "color": "#RRGGBB",
             "accent_color"?: "#RRGGBB", "tile_height_mm"?: int, "confidence": 0..1 } },
  "floor": { "type": "laminate"|"parquet"|"tile"|"linoleum"|"concrete", "color": "#RRGGBB", "confidence": 0..1 } | null }
```
Also on `room_scan`: `finish_status: "pending"|"done"|"failed"` and `finish_status_at` (ISO), `finish_review_done: bool`.

`designState.existingFinish` (frontend type `ExistingFinish`): `{ analyzedAt: string; walls: Record<string, FinishWall>; floor?: FinishFloor }` where `FinishWall = { kind; color; accentColor?; tileHeightMm? }`, `FinishFloor = { type; color }` (camelCase, confidence dropped once accepted).

`designState.demolitionSuggestions` (type `DemolitionSuggestions`): `{ walls?: Record<string, WallStrip>; floor?: FloorStrip; dismissed?: string[] }` — dismissed keys are `"wall:<id>"` / `"floor"`.

`designState.demolition.wallStripHeightMm?: Record<string, number>` — tile strip height per wall id.

## Review Focus

1. A photo from a phone gallery is 4000 px / 5 MB HEIC-or-JPEG → the browser downscales to ≤1280 px JPEG before upload; the server refuses > 3 MB per image and non-jpeg/png/webp with a clear 4xx. (Task 4, Task 9)
2. The model answers with prose instead of the tool, or with junk values (`"kind":"marble"`, colour `"beige"`, confidence 7) → treated as failure / clamped, never stored as-is; the try is refunded. (Task 2, Task 3)
3. A wall index outside `raw.captured.walls`, or a room with no `raw` (old scans) on the frames endpoint → 422, nothing charged. (Task 4)
4. The Studio has the room open and saves while the analysis lands → existingFinish is applied by the Studio from `finish_analysis` keyed on `analyzed_at`, so a save never wipes it and re-applying never undoes the user's unticks. (Task 9)
5. User ticks an «AI taklifi» row, then removes the new finish → the ticked strip stays in `demolition` (it is the user's now); an unticked suggestion disappears. (Task 6)

---

### Task 1: LLM layer — `tool_choice`, vision model setting, budget refund

**Files:**
- Modify: `backend/app/services/llm.py`, `backend/app/config.py`
- Test: `backend/tests/test_llm_params.py`, `backend/tests/test_llm_budget.py`

**Interfaces:**
- Produces: `call_llm(..., tool_choice: str | None = None)` — when set, sends `{"type":"function","function":{"name": tool_choice}}`. `settings.AI_MODEL_VISION: str = ""` and `vision_model() -> str` in llm.py: the setting if non-empty, else `"gemini-2.5-flash-lite"` when `AI_MODEL_BUILDER` starts with `gemini`, else `"gpt-4o-mini"`. `async refund_budget(user_id: str, pool: str) -> None` — `DECR` the same key `_budget_key` builds, never below 0.

- [ ] Step 1: failing tests — `test_tool_choice_forces_named_function` (mock client, assert `kwargs["tool_choice"] == {"type":"function","function":{"name":"report_finish"}}`), `test_no_tool_choice_by_default` (key absent), `test_vision_model_defaults` (openai → `gpt-4o-mini`, gemini builder → `gemini-2.5-flash-lite`, explicit env wins), `test_refund_budget_gives_one_back` (incr 3×, refund, `get` == 2) and `test_refund_never_negative`.
- [ ] Step 2: run, expect FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: `cd backend && python -m pytest tests/test_llm_params.py tests/test_llm_budget.py -q` → PASS.
- [ ] Step 5: commit `feat(llm): tool_choice, AI_MODEL_VISION and budget refund for the finish analysis`.

### Task 2: Finish answer parsing and wall-index mapping (pure)

**Files:**
- Create: `backend/app/services/room_finish.py`
- Test: `backend/tests/test_room_finish.py`

**Interfaces:**
- Produces:
  - `FINISH_CONFIDENCE_MIN = 0.5`
  - `FINISH_TOOL: dict` — Anthropic-style tool `report_finish` whose `input_schema` is `{walls: [{image_index:int, kind, color, accent_color?, tile_height_mm?, confidence}], floor: {type, color, confidence} | null}`. `image_index` is the 0-based order of images in the request.
  - `parse_finish_answer(tool_input: dict, n_images: int) -> tuple[list[dict], dict | None]` — returns per-image wall results (only valid entries) and the floor. Rules: kind ∉ {paint,oboy,tile,other} → drop entry; colour must match `^#[0-9A-Fa-f]{6}$` else drop; `accent_color` kept only for `oboy`; `tile_height_mm` kept only for `tile`, int, 300 ≤ h < 3500, else dropped; confidence clamped to [0,1] (non-number → 0); `image_index` out of range → drop; floor type ∉ {laminate,parquet,tile,linoleum,concrete} or bad colour → None. Raises `FinishAnswerError` when `tool_input` is not a dict or has neither walls nor floor.
  - `captured_wall_ids(raw: dict, geometry: dict) -> list[str | None]` — for each `raw["captured"]["walls"][i]` the Studio wall id it lies on. Studio coordinates: rebuild `ScanSurface`s from the dumps (`dims`, `t`, `c`), run the converter's own `_build_corners` → `_straighten_traced` → `_min_corner` to get `origin` (import these from `room_scan_converter`, do not copy); midpoint = `_world_to_plane(t) - origin`; nearest edge of `geometry["vertices"]` (fallback: the converter's straightened corners) via `_nearest_wall`; id = `geometry["walls"][idx]["id"]`. Returns `[]` when raw has no captured walls.
  - `merge_walls(per_image: list[tuple[str, dict]]) -> dict[str, dict]` — several results on one id: keep the higher confidence.
- [ ] Step 1: failing tests: `test_parse_keeps_valid_wall_and_floor`, `test_parse_drops_unknown_kind_and_bad_colour`, `test_parse_accent_only_for_oboy_and_height_only_for_tile`, `test_parse_clamps_confidence`, `test_parse_drops_out_of_range_image_index`, `test_parse_rejects_empty_answer` (raises). Mapping: `test_captured_walls_map_to_studio_ids` — convert `tests/fixtures/captured_room_rect.json` with `convert_captured_room`, assert every captured wall maps to a distinct id in `{"0","1","2","3"}` and that each mapped edge is the one whose midpoint is nearest (compute expected in the test from geometry); `test_mapping_survives_dropped_walls` on `captured_room_real_scan1.json` (len(captured) ≠ len(geometry walls), all results are valid ids); `test_merge_keeps_higher_confidence`.
- [ ] Step 2: run, FAIL. Step 3: implement. Step 4: `python -m pytest tests/test_room_finish.py -q` PASS.
- [ ] Step 5: commit `feat(room-scan): parse the finish answer and map captured walls to Studio walls`.

### Task 3: The analysis service — limits, one vision call, images deleted

**Files:**
- Modify: `backend/app/services/room_finish.py`
- Test: `backend/tests/test_room_finish_analysis.py`

**Interfaces:**
- Consumes: Task 1 (`call_llm(tool_choice=...)`, `vision_model()`, `refund_budget`, `check_and_increment_budget_for`), Task 2.
- Produces:
  - `LIMITS = {"photos": (3, 10), "scan_frames": (3, 40)}` — (per room, per user) a day. Pools: user `f"finish_{source}"`, room `f"finish_{source}:{room_id}"` (both through `check_and_increment_budget_for(user_id, pool, limit)`).
  - `async charge_finish(user_id: str, room_id: str, source: str) -> None` — room pool first, then user pool; if the user pool raises, refund the room pool, re-raise `BudgetExceededError`.
  - `async refund_finish(user_id, room_id, source) -> None` — refunds both.
  - `FINISH_WORK_DIR: Path` — `Path(tempfile.gettempdir()) / "andoza-finish"` (module attribute so tests monkeypatch it).
  - `async analyze_finish(*, user_id: str, room_id: str, source: Literal["photos","scan_frames"], images: list[tuple[bytes, str]], wall_ids: list[str | None] | None) -> dict` — writes each image to a fresh `mkdtemp(dir=FINISH_WORK_DIR)`, reads them back for one `call_llm(model=vision_model(), tools=[FINISH_TOOL], tool_choice="report_finish", messages=[one user message: text prompt + every image as an `image` block, in order], max_tokens=800, max_retries=2)`, deletes the dir in `finally`. No tool-use block → `FinishAnswerError`. Builds the `finish_analysis` dict (contract above): photos → every wall result merged into key `"ALL"` (highest confidence); frames → `wall_ids[image_index]` via `merge_walls`, entries whose id is None dropped. Returns it. Does **not** charge (the router does, so a 4xx before the call is free); on any exception it calls `refund_finish` and re-raises.
  - Prompt (Uzbek-agnostic English, builder's wording): classify the visible wall finish (paint / wallpaper→`oboy` / ceramic tile / other), the dominant colour as hex, wallpaper accent colour, tile top height in mm if the tile stops below the ceiling, the floor type and colour; ignore furniture; low confidence when unsure.
- [ ] Step 1: failing tests (fakeredis via `patch("app.services.llm.get_redis")`, `call_llm` patched with `AsyncMock` returning `LLMMessage([ToolUseBlock(name="report_finish", input=...)])`):
  - `test_photos_result_is_room_level_ALL`
  - `test_frames_result_is_per_studio_wall` (wall_ids `["0","0","2"]`, two results on "0" → higher confidence kept)
  - `test_images_deleted_after_analysis` — monkeypatch `FINISH_WORK_DIR` to `tmp_path`; inside the mock assert the files exist; after the call `list(tmp_path.rglob("*")) == []`
  - `test_images_deleted_when_model_fails` (mock raises) and the error propagates
  - `test_one_call_with_all_images` (assert one await, `len(image blocks) == len(images)`, `tool_choice == "report_finish"`)
  - `test_plain_text_answer_is_failure_and_refunds` (TextBlock only → `FinishAnswerError`; room and user counters back to 0 after a prior `charge_finish`)
  - `test_room_limit_photos` — 3 `charge_finish` ok, 4th raises `BudgetExceededError`; another room id still ok
  - `test_user_limit_photos` — 10 across 4 rooms ok, 11th raises, and the room counter of the refused room is refunded
  - `test_frames_have_their_own_pool` — after photos are exhausted, frames still charge; frames user limit 40
  - `test_result_never_contains_image_bytes` (json.dumps(result) has no `base64`/`data:`)
- [ ] Steps 2–4: FAIL → implement → `python -m pytest tests/test_room_finish_analysis.py -q` PASS.
- [ ] Step 5: commit `feat(room-scan): finish analysis with room and user limits; images deleted after`.

### Task 4: Endpoints `/room-scan/frames`, `/room-scan/photos`, `/room-scan/finish-review`

**Files:**
- Modify: `backend/app/routers/room_scan_review.py`
- Test: `backend/tests/test_room_scan_finish_router.py` (pattern: `test_room_scan_review_router.py` mocked DB)

**Interfaces:**
- Consumes: Task 3.
- Produces (the mobile contract — copy into the PR description verbatim):
  - `POST /api/v1/rooms/{room_id}/room-scan/frames` multipart: repeated `frames` (files, `image/jpeg`, ≤ 3 MB each, ≤ 1280 px long side — the server does not resize) and one `wall_indexes` form field, a JSON array of ints, same length and order as `frames`; each int is an index into `room_scan.raw.captured.walls` (the final uploaded CapturedRoom's `walls` list). At most 2 frames per index, at most 24 frames, at least 1. Errors: 404 no scan; 422 bad JSON / length mismatch / index out of range / >2 per wall / room has no `raw.captured.walls`; 413 frame too big; 415 type; 429 `{"detail": <Uzbek budget message>}`; 502 `{"detail": "Tahlil qilib bo'lmadi, keyinroq urinib ko'ring"}` on model failure. 200 → `{"finish_analysis": {...}, "finish_review_done": false}`.
  - `POST /api/v1/rooms/{room_id}/room-scan/photos` multipart: repeated `photos`, 3–6 files, jpeg/png/webp, ≤ 3 MB each. Same errors/200 shape; result keyed `"ALL"`.
  - Both: validate everything, then `charge_finish`, then set `room_scan.finish_status="pending"`, `finish_status_at=now`, `await db.commit()` (so a polling Studio sees it), run `analyze_finish`, write `finish_analysis`, `finish_status="done"`, clear `finish_review_done` (False) so the sheet opens for the new result; on failure `finish_status="failed"`, commit, 502. Assign a new dict to `room.room_scan` each time (JSON mutation tracking).
  - `POST /api/v1/rooms/{room_id}/room-scan/finish-review` (no body) → sets `finish_review_done=True`, returns `{"finish_review_done": true}`; 404 without scan.
- [ ] Step 1: failing tests: `test_photos_writes_room_level_analysis` (patch `app.routers.room_scan_review.analyze_finish` and `charge_finish`), `test_photos_needs_3_to_6` (2 → 422, 7 → 422, nothing charged), `test_photos_rejects_big_and_wrong_type` (413/415), `test_frames_maps_indexes_to_wall_ids` (room built from `captured_room_rect.json` via `convert_captured_room`, `room_scan.raw = conv.raw`; assert `analyze_finish` got `wall_ids` from `captured_wall_ids`), `test_frames_rejects_bad_index_and_mismatch` (422, not charged), `test_frames_without_raw_is_422`, `test_over_limit_is_429_with_uzbek_message`, `test_model_failure_is_502_and_status_failed`, `test_finish_review_sets_flag`, `test_new_analysis_reopens_review` (finish_review_done True before → False after).
- [ ] Steps 2–4: FAIL → implement → `python -m pytest tests/test_room_scan_finish_router.py tests/test_room_scan_review_router.py -q` PASS.
- [ ] Step 5: commit `feat(room-scan): /room-scan/frames, /photos and /finish-review endpoints`.

### Task 5: Estimate — never prices the current state; tile strip to its height

**Files:**
- Modify: `backend/app/services/smeta.py` (`_wall_strip_areas`, around line 956)
- Test: `backend/tests/test_smeta_existing_finish.py`

**Interfaces:**
- Consumes: `designState.demolition.wallStripHeightMm` (contract above).
- Produces: `_wall_strip_areas` — for a wall whose resolved strip is `tile` and `wallStripHeightMm[wall_id]` (else `["ALL"]`) is a positive number: area = `length × min(ceiling, max(TILE_BAND_MIN_M, h/1000))` − `_band_opening_m2(el, band)` for its openings. Otherwise unchanged. Line labels unchanged; if the formula text gains a height note, add its uz/ru/en to `smeta_locale.json`.
- [ ] Step 1: failing tests using the existing smeta test helpers (find how `test_smeta_*extra*`/demolition tests build a Room and compute lines; reuse): `test_estimate_same_with_or_without_existing_finish` (room with oboy/tile existingFinish vs none → identical line list and total), `test_suggestions_alone_are_not_priced` (only `demolitionSuggestions` → no `demontaj` / `chiqindi` line), `test_ticked_strip_is_priced` (same strip in `demolition` → line present), `test_tile_strip_priced_to_its_height` (3 m wall, 2.7 ceiling, h=1500 → area = 3×1.5 minus the door's part below 1.5 m), `test_strip_without_height_is_full_wall` (unchanged).
- [ ] Steps 2–4: FAIL (only the height test should fail; the others pin behaviour) → implement → `python -m pytest tests/test_smeta_existing_finish.py -q` PASS, then `python -m pytest tests -q -k smeta` PASS.
- [ ] Step 5: commit `feat(smeta): tile strip priced to the old tile's height; current state never priced`.

### Task 6: Frontend libs — `existingFinish` and `demolitionSuggestions`

**Files:**
- Create: `frontend/src/lib/existingFinish.ts`, `frontend/src/lib/demolitionSuggestions.ts`
- Modify: `frontend/src/store/types.ts` (DesignState: `existingFinish?: ExistingFinish | null`, `demolitionSuggestions?: DemolitionSuggestions | null`, `renderFloorColor?: string` — render-only, documented "set by effectiveDesignState, never saved"), `frontend/src/lib/demolition.ts` (`DemolitionState.wallStripHeightMm?`; `withWallStrip` drops the wall's height when its strip is removed or is not `tile`; new `withWallStripHeight(state, key, mm | null)`), `frontend/src/lib/api/rooms.ts` (types `FinishAnalysis`, `RoomScan.finish_analysis?`, `finish_status?`, `finish_status_at?`, `finish_review_done?`)
- Test: `frontend/src/lib/existingFinish.test.ts`, `frontend/src/lib/demolitionSuggestions.test.ts`

**Interfaces:**
- Produces (`lib/existingFinish.ts`):
  - types `FinishWall`, `FinishFloor`, `ExistingFinish` (contract above); `FINISH_CONFIDENCE_MIN = 0.5`.
  - `fromAnalysis(a: FinishAnalysis, only?: { walls: string[]; floor: boolean }): ExistingFinish` — `only` absent = items with confidence ≥ 0.5.
  - `isWallUntouched(c: WallCovering | undefined): boolean` — untagged `plaster` (or undefined).
  - `wallTouched(ds, wallId): boolean` = `!isWallUntouched(resolveWallCovering(ds.wallCoverings, wallId))`; `floorTouched(ds) = ds.floorConfigured === true`.
  - `oldWallOf(ef, wallId): FinishWall | undefined` — own key, else `ALL`.
  - `coveringFor(w: FinishWall): WallCovering` — paint → `{kind:'paint',color}`; oboy → `{kind:'oboy', patternId:'tekstura', baseColor:color, accentColor: accentColor ?? color}`; tile → `{kind:'texture', finish:'tile', url: genericTileUrl(color), color, repeatX:4, repeatY:4, offsetX:0, offsetY:0, rotation:0, tileHeightMm, aboveColor:'#F4F2EE'}`; other → paint in its colour.
  - `genericTileUrl(color: string): string` — memoised canvas data URL (200×200 square tile with 4 px lighter grout); returns `''` when no canvas (jsdom) — callers then fall back to paint.
  - `floorTypeFor(t): FloorType` — linoleum → laminate, others same.
  - `effectiveDesignState(ds: DesignState, view: ViewStage, stages: readonly PhaseKey[], wallIds: readonly string[]): DesignState` — starts from `stagedDesignState(ds, view, stages)`; returns it unchanged when `ds.existingFinish` is absent. For `ALL` and each wall id with an old wall: `stripped` = `ds.demolition?.walls?.[id] ?? ds.demolition?.walls?.ALL` is set. Early stage (`!drawnAt('boyoq', view, stages)`): not stripped → old covering; stripped → `{kind:'plaster'}` at `demontaj`, else keep the staged value. `boyoq`+ and `full`: `wallTouched(ds,id)` → staged value, else old covering. Floor (old floor present): early (`!drawnAt('pol',…)`): not stripped (`ds.demolition?.floor`) → old floor; else staged. `pol`+/full: `floorTouched` → staged, else old floor. "Old floor" = `floorType: floorTypeFor(type), floorConfigured: true, floorTexture: null, floorPattern: null, renderFloorColor: color`. Wall coverings are written per wall id (plus ALL) so the renderer's own-key-then-ALL lookup sees them.
- Produces (`lib/demolitionSuggestions.ts`):
  - `wallSuggestion(old: FinishWall['kind'], picked: WallCovering): WallStrip | null` — oboy → `paint_wallpaper` for any pick; tile → `tile` for any pick; paint/other → null.
  - `floorSuggestion(old: FinishFloor['type']): FloorStrip | null` — laminate/parquet/linoleum → `board`; tile → `tile`; concrete → null.
  - `deriveSuggestions(ds: DesignState, wallIds: readonly string[]): DemolitionSuggestions | null` — per wall id: old wall present, wall touched, no strip for that wall (own or ALL) in `demolition`, `"wall:<id>"` not dismissed → `walls[id]`. Floor likewise with `floorTouched` and `"floor"`. Keeps `dismissed`. Null when empty and nothing dismissed.
  - `acceptSuggestion(ds, key: string /* "wall:<id>" | "floor" */): Pick<DesignState,'demolition'|'demolitionSuggestions'>` — copies the strip into `demolition` (via `withWallStrip`/`withFloorStrip`; for a `tile` wall strip whose old wall has `tileHeightMm`, also `withWallStripHeight`).
  - `dismissSuggestion(ds, key): Pick<DesignState,'demolitionSuggestions'>` — adds the key to `dismissed`, removes the entry.
- [ ] Step 1: failing tests — existingFinish: `fromAnalysis keeps only confident items`, `fromAnalysis with explicit selection`, `coveringFor maps paint/oboy/tile`, `effectiveDesignState shows old finish on an untouched wall at full`, `a new pick wins at full and removing it brings the old back` (spec "Done means"), `at Suvoq an unstripped old finish shows even under a new pick`, `a ticked strip shows plaster at Demontaj`, `floor: old floor until floorConfigured; hidden-floor stages show the old floor unless stripped`, `linoleum draws as laminate with its colour`, `no existingFinish → identical to stagedDesignState`. demolitionSuggestions: one `it` per table row (oboy→paint, oboy→tile pick, tile→paint, tile→oboy, tile→new tile, paint→paint none, paint→oboy none, laminate/parquet/linoleum→board, floor tile→tile, concrete→none), `no suggestion on an untouched wall`, `removing the new finish removes an unticked suggestion`, `accept copies into demolition and the suggestion goes`, `accept tile carries the tile height`, `dismiss keeps it away`, `a wall already stripped by ALL gets no suggestion`. demolition: `withWallStrip removing a strip drops its height`.
- [ ] Steps 2–4: FAIL → implement → `npx vitest run src/lib/existingFinish.test.ts src/lib/demolitionSuggestions.test.ts src/lib/demolition*.test.ts` PASS.
- [ ] Step 5: commit `feat(studio): existing-finish view and Demontaj suggestion rules`.

### Task 7: Store + 3D wiring + «Hozirgi holat» chips

**Files:**
- Modify: `frontend/src/store/slices/designSlice.ts` (every setter that changes `wallCoverings`, `floorConfigured`, `floorType`, `existingFinish` or `demolition` recomputes `demolitionSuggestions = deriveSuggestions(next, wallIds)` with wall ids from `state.geometry.walls`), `frontend/src/pages/studio/three-d/ThreeDCanvasScene.tsx` (use `effectiveDesignState` where `stagedDesignState` is used now), the floor renderer(s) that read `FLOOR_COLORS[floorType]` (`FloorCeiling.tsx` and the N-wall/polygon floor path — find with `grep -rn FLOOR_COLORS src/pages/studio`) to prefer `renderFloorColor`, the wall picker (`design-panel/WallFloorTargetPanel.tsx` or the wall finish section it hosts) and floor picker (`FloorSection.tsx`/`FloorControls.tsx`).
- Test: `frontend/src/store/slices/designSlice.existingFinish.test.ts`, a component test next to the picker you change.

**Interfaces:**
- Consumes: Task 6.
- Produces: store action `restoreExistingFinish(target: string /* wall id | 'ALL' | 'floor' */): void` — wall: set its covering to untagged `{kind:'plaster'}` (ALL clears per-wall overrides like `setWallCovering('ALL')`); floor: `floorConfigured:false, floorTexture:null, floorPattern:null`. `setExistingFinish(ef: ExistingFinish | null): void`.
- UI: when `existingFinish` has an old finish for the target: the picker shows a «Hozirgi holat» chip (h-11, selected when the target is untouched) that calls `restoreExistingFinish`; the target card shows a small «Hozirgi holat» label with kind + swatch and a «Boshqacha» button that opens an inline editor (kind chips + colour input) writing back through `setExistingFinish`. i18n keys under `studio.existing_finish.*` (uz/ru/en): `current_state` «Hozirgi holat» / «Текущее состояние» / «Current state», `other` «Boshqacha» / «Изменить» / «Change», `kind.paint|oboy|tile|other`, `floor.laminate|parquet|tile|linoleum|concrete`, `tile_to` «Kafel {{m}} m gacha».
- [ ] Step 1: failing tests: store — `picking a new covering over old oboy writes a suggestion`, `restoreExistingFinish brings the old finish back and drops the unticked suggestion`, `ticked strip survives restoring`. Component — `the chip shows only with an existing finish and restores it on tap`.
- [ ] Steps 2–4: FAIL → implement → run those tests plus `npx vitest run src/lib/stageView src/pages/studio/three-d` PASS.
- [ ] Step 5: commit `feat(studio): draw the room's current finish and restore it with «Hozirgi holat»`.

### Task 8: Demontaj «AI taklifi» rows

**Files:**
- Modify: `frontend/src/components/studio/design-panel/DemontajSection.tsx`
- Test: `frontend/src/components/studio/design-panel/DemontajSection.test.tsx`

**Interfaces:**
- Consumes: Task 6 `acceptSuggestion` / `dismissSuggestion`, store `setDesignState`.
- UI: above the wall rows, one row per suggestion: wall label (or «Pol»), strip label, an «AI taklifi» chip, an unticked checkbox (≥44 px hit area) that calls `acceptSuggestion`, and a «Kerak emas» button that calls `dismissSuggestion`. Picking `tile` manually on a wall whose old finish is tile with a height also sets `wallStripHeightMm`. i18n: `studio.dp.ai_suggestion` «AI taklifi» / «Предложение ИИ» / «AI suggestion», `studio.dp.ai_suggestion_dismiss` «Kerak emas» / «Не нужно» / «Not needed», `studio.dp.ai_suggestion_hint` (one line: counts only once ticked).
- [ ] Step 1: failing tests: `shows an unticked AI taklifi row per suggestion`, `ticking copies into demolition`, `Kerak emas removes it`, `manual tile pick carries the old tile height`.
- [ ] Steps 2–4: FAIL → implement → PASS.
- [ ] Step 5: commit `feat(studio): Demontaj shows stripping as an unticked «AI taklifi»`.

### Task 9: Scan review sheet «Devor va pol», photo fallback, auto-apply, polling; privacy line

**Files:**
- Modify: `frontend/src/components/studio/ScanReviewSheet.tsx` (split the new part into `frontend/src/components/studio/ScanFinishSection.tsx`), `frontend/src/lib/api/rooms.ts` (`uploadFinishPhotos(roomId, files: Blob[])`, `markFinishReviewed(roomId)`), `frontend/src/pages/studio/ThreeDPage.tsx` (the ⋮ «Skanerdagi narsalar» row and the sheet are available whenever the room has a scan, not only scanned objects), the Studio's room query owner (`StudioPage.tsx`) for polling, `frontend/src/i18n/locales/{uz,ru,en}.json` (also the privacy text under `landing.privacy`), `frontend/src/pages/landing/privacyContent.ts` (`PRIVACY_UPDATED = "2026-12-10"`).
- Create: `frontend/src/lib/downscaleImage.ts` (`downscaleToJpeg(file: File, maxPx = 1280, quality = 0.85): Promise<Blob>` via `createImageBitmap` + canvas).
- Test: `frontend/src/components/studio/ScanFinishSection.test.tsx`, extend `ScanReviewSheet.test.tsx`, `frontend/src/pages/PrivacyPage.test.tsx`.

**Interfaces:**
- Consumes: Task 6 `fromAnalysis`, Task 7 `setExistingFinish`, Task 4 endpoints.
- Behaviour:
  - Auto-apply: a hook `useApplyFinishAnalysis(room)` (in `ScanFinishSection.tsx` or `features/studio/`) — when `room_scan.finish_analysis` exists and `designState.existingFinish?.analyzedAt !== analysis.analyzed_at`, call `setExistingFinish(fromAnalysis(analysis))` once.
  - Auto-open: the sheet opens by itself when (objects unanswered, as today) OR (`finish_analysis` exists and `finish_review_done !== true`) — even with no objects, even after the furniture review. Closing a self-opened sheet with a finish part marks `finish-review` too.
  - Section with analysis: rows «Hamma devorlar» / wall label, and «Pol», with swatch and text like «Oboy, och bej» (kind name + colour as a swatch; no colour naming needed beyond the swatch) / «Kafel 1.5 m gacha». Ticked = currently in `existingFinish`; low confidence unticked. Unticking/ticking updates `existingFinish` immediately (`setExistingFinish(fromAnalysis(a, selection))` preserving any «Boshqacha» edits), «Boshqacha» opens the same inline editor as Task 7. The footer «Xonaga qo'shish» marks both reviews.
  - Section without analysis: «Xonani haqiqiy ko'rinishga keltirish — 3–6 ta rasm qo'shing», a 44 px button wrapping `<input type="file" accept="image/*" multiple>` (no `capture`); picked files accumulate (one at a time works) with thumbnails and a remove ×; «Tahlil qilish» enabled at 3–6; uploading shows «Tahlil qilinmoqda…»; 429 shows the server's message and a 502/other shows «Tahlil qilib bo'lmadi, keyinroq urinib ko'ring»; success invalidates `["room", roomId]`.
  - `finish_status === "pending"` and `finish_status_at` < 3 min old: the section shows «Tahlil qilinmoqda…» and the room query refetches every 4 s until it changes.
  - i18n under `studio.scan_review.finish.*` (uz/ru/en): `title` «Devor va pol», `all_walls` «Hamma devorlar», `add_photos` «Xonani haqiqiy ko'rinishga keltirish — 3–6 ta rasm qo'shing», `pick` «Rasm qo'shish», `analyze` «Tahlil qilish», `analyzing` «Tahlil qilinmoqda…», `failed` «Tahlil qilib bo'lmadi, keyinroq urinib ko'ring», `count` «{{n}} / 6 ta rasm».
  - Privacy (uz/ru/en): one line — photos and scan frames sent for finish analysis are deleted right after the analysis; only the result (finish type and colour) is kept.
- [ ] Step 1: failing tests: `opens by itself with an analysis and no objects`, `opens again when an analysis arrives after the furniture review`, `lists walls and floor; low confidence unticked`, `unticking removes it from existingFinish`, `auto-apply writes confident items once per analyzed_at`, `without analysis offers the photo step; input has accept image/* multiple and no capture`, `photos accumulate one at a time; analyze enabled at 3, disabled at 7`, `shows Tahlil qilinmoqda while uploading and the failure text on 502`, `privacy page mentions photos deleted after analysis` (all three locales have the key).
- [ ] Steps 2–4: FAIL → implement → run the sheet/section/privacy tests PASS.
- [ ] Step 5: commit `feat(studio): «Devor va pol» in the scan sheet with the photo fallback; privacy line`.

### Task 10: Verification, screenshots, PR (controller)

- [ ] `cd backend && python -m pytest -q` → all pass.
- [ ] `cd frontend && ~/.local/node/bin/npx vitest run` → all pass; `~/.local/node/bin/npx tsc -b` clean; delete `vite.config.js`, `vite.config.d.ts`, `*.tsbuildinfo`, `pwaWorkbox.js/.d.ts`, `seoMeta.js/.d.ts` artefacts.
- [ ] Local backend + local dev server; a scanned room with a hand-made `finish_analysis` fixture (local DB only). Mobile 375×812 screenshots into `docs/qa/img-2026-12-10-skaner-qoplama/`: old finish in the room, «Devor va pol» list, photo step, Demontaj «AI taklifi».
- [ ] PR to master with the `/room-scan/frames` contract, limits, estimate checks, untested items (real model needs the owner's go-ahead). Do not merge.
