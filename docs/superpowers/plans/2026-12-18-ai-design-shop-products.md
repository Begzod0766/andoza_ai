# AI design picks real shop products — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The AI room design puts approved seller wallpapers and 3D-faced floor products on walls and floor, and ties its paint colour to a shop paint, so the Studio and the smeta show buyable products with shop prices.

**Architecture:** Each wallpaper / floor product stores a short description (`ai_colors`, `ai_pattern`, `ai_tone`), computed from pixels (free) and optionally a vision call (paid, opt-in). `design_room` sends two labelled menus (`O1…`, `P1…`), the model answers with labels, `validate_plan` maps them to real rows (closest product when a label is invented or missing), and the plan carries everything the Studio's hand-pick paths need. The frontend applies the new kinds through those same paths.

**Tech Stack:** FastAPI, SQLAlchemy async, Alembic, Celery, Pillow; React/TS, zustand, vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-ai-design-shop-products-design.md`

## Global Constraints

- Wallpapers offered: `kind='oboy'`, `status='approved'`, `store_id IS NOT NULL`, store open (`in_open_shop`). The 81 admin-library wallpapers are never offered.
- Floors offered: `materials.category IN ('laminat','parket','plitka')`, `material_live()`, `texture_url` not null (3D face).
- Paint: `category='boyoq'`, `material_live()`; exact `color_hex` match first, else cheapest base (no `color_hex`), else any.
- Pattern vocabulary (fixed): `plain, texture, stripes, geometric, floral, damask, kids, wood, stone, marble, concrete, tile_plain, mosaic`. Tone: `light, mid, dark`.
- Paid vision only behind `--vision` (script) or `settings.AI_DESCRIBE_VISION` (task, default `False`).
- Script is a dry-run unless `--apply`.
- Menu cap per kind: 40 lines (`MAX_SHOP_MENU`).
- Do not touch `ThreeDCanvasScene.tsx`, `roomLightRig.ts`, `wallpaperPhotoTone.ts`.
- Old plans (`oboy` pattern, `floor.type`) keep applying unchanged.

## Review Focus

- A request in Uzbek colour words («to'q yashil», «oq», «bej») with no exact match → closest by colour, and an Uzbek note naming what is missing.
- Model returns an `O`/`P` label that is not in the menu → closest product substituted, warning, never an invented id.
- No usable wallpaper/floor in the shop at all → the plan falls back to paint / generic floor as today (no crash, no empty menu line).
- Product described by colour only (no `ai_pattern`) → still offered and listed with colours only.
- Plan applied to other rooms / undone → surfaces link follows the design and undo restores it.

---

### Task 1: Description columns + colour extraction

**Files:**
- Create: `backend/alembic/versions/1786000074_shop_product_ai_description.py`
- Modify: `backend/app/models/wallpaper.py`, `backend/app/models/material.py`
- Create: `backend/app/services/product_description.py`
- Test: `backend/tests/test_product_description.py`

**Interfaces — Produces:**
- columns on both tables: `ai_colors: list[str] | None` (JSONB), `ai_pattern: str | None` (String 16), `ai_tone: str | None` (String 8), `ai_described_at: datetime | None`.
- `PATTERNS: tuple[str, ...]`, `TONES`
- `dominant_colors(data: bytes, k: int = 3) -> list[str]` — hex, dominant first (Pillow quantize on a 64px copy, drop clusters < 8 %).
- `tone_of(hexes: list[str]) -> str` — luminance of the first colour: > 0.66 light, < 0.33 dark.
- `hex_distance(a: str, b: str) -> float` — Lab ΔE76.
- `color_words_uz(hexes) -> str` — e.g. «och kulrang, oq» (nearest named colour from a fixed table).
- `parse_pattern_answer(text: str) -> str | None`
- `async describe_pattern(image: PreparedImage, kind: str) -> str | None` (paid; one `call_llm` with the image, `max_tokens=20`, `temperature=0`).

- [ ] Tests: a solid green PNG gives `["#xxxxxx"]` near `#2e7d32` (ΔE < 5), tone `dark`; a half-white/half-black image gives two colours; `parse_pattern_answer('{"pattern":"floral"}') == "floral"`, unknown → None; `color_words_uz(["#ffffff"])` contains «oq».
- [ ] Implement, migration up/down, run `pytest tests/test_product_description.py`.
- [ ] Commit.

### Task 2: Backfill script

**Files:**
- Create: `backend/scripts/describe_shop_products.py`
- Test: `backend/tests/test_describe_shop_products_script.py`

**Interfaces — Consumes:** Task 1. **Produces:** `eligible_wallpapers_query()`, `eligible_floors_query()` (in `app/services/product_description.py`, reused by Task 4), `async describe_row(kind, row, image_bytes, vision: bool) -> dict`.

- [ ] Tests: `main(["--limit","1"])` on a fake loader prints a table and calls no writer; `--apply` calls the writer; `--vision` without the flag is never called (spy on `describe_pattern`).
- [ ] Flags: `--apply`, `--vision`, `--kind {oboy,floor,all}`, `--only-missing`, `--limit N`, `--no-colors` (skip image download; table of eligible rows only — the prod dry-run shape). Prints counts and the estimated vision calls.
- [ ] Commit.

### Task 3: Celery describe task + hooks

**Files:**
- Create: `backend/app/tasks/product_describe.py`, `backend/app/services/product_describe_queue.py`
- Modify: `backend/app/routers/admin_moderation.py` (approve wallpaper / material), `backend/app/services/wallpaper_photo.py` (after `image_rev` bump), `backend/app/routers/wallpapers.py` (admin upload with a store, approved at once), `backend/app/routers/seller_materials.py` + `admin_materials.py` (image/texture change on a live row), `backend/app/config.py` (`AI_DESCRIBE_VISION: bool = False`)
- Test: `backend/tests/test_product_describe_task.py`

**Interfaces — Produces:** `enqueue_describe_after_commit(db, kind: Literal["oboy","material"], row_id: str) -> None` (never raises); `describe_product_task(kind, row_id)`.

- [ ] Tests: `run_describe("oboy", id)` writes colours for an eligible row, skips a rejected one; vision is not called when `AI_DESCRIBE_VISION` is False; approve endpoint queues the task after commit.
- [ ] Commit.

### Task 4: Menus, labels, closest pick, paint tie-up

**Files:**
- Create: `backend/app/services/ai_design_shop.py`
- Modify: `backend/app/services/ai_designer.py` (`_SYSTEM`, `build_user_message`, `validate_plan`, `design_room`), `backend/app/routers/ai.py` (`_run_design` loads products), `backend/app/services/ai_design_text.py` if `reconcile_summary` drops the note
- Test: `backend/tests/test_ai_design_shop.py`, extend `backend/tests/test_ai_designer.py`

**Interfaces — Produces:**
- `ShopProduct` dict shape (what the plan carries, the frontend reads):
  - wallpaper: `{"type":"shop_oboy","id":uuid,"name","store_name","price_uzs","url","thumb_url","width_cm","rapport_cm","colors":[…],"pattern"}`
  - floor: `{"type":"shop_floor","id":uuid,"name","store_name","price_uzs","unit","category","floor_type":"laminate|parquet|tile","material":<MaterialOut dict>,"colors","pattern"}`
  - paint: `{"type":"paint","color":hex,"material_id":uuid|None,"name","store_name","price_uzs","unit","image_url"}`
- `shop_menus(wallpapers, floors, prompt, room_type) -> ShopMenus(o_lines, p_lines, o_by_label, p_by_label)`; cap `MAX_SHOP_MENU = 40`, ranking by request colour/tone/pattern words, then variety.
- `closest(items, colors: list[str], pattern: str|None) -> dict` (min ΔE to any colour, pattern match bonus).
- `tie_paint(color: str, paints: list[dict]) -> dict|None`.
- `design_room(prompt, room, furniture_items, *, user_id, image=None, shop: ShopCatalog | None = None)`; `ShopCatalog(wallpapers, floors, paints)`.

- [ ] Tests: label `O2` maps to its row; `O99` → closest to the model's `colors` hint, warning «… eng yaqini …» in `warnings` and summary; floor `P1` sets `floor_type` from category (`plitka→tile`, `laminat→laminate`, `parket→parquet`); paint `#2e7d32` with an exact `color_hex` product picks it, otherwise the cheapest base; old `oboy`/floor type plans still validate; empty shop → menu lines absent and old schema still offered; a hammom request ranks plitka first.
- [ ] Measure: `scripts/eval_ai_design.py`-style one request before/after (prompt chars/tokens from `call_llm` usage), recorded in the PR.
- [ ] Commit.

### Task 5: Frontend apply

**Files:**
- Modify: `frontend/src/lib/api/ai.ts` (types), `frontend/src/lib/aiDesign.ts` (`RoomDesign.surfaces?`, `designRoomState`, `applyDesignPlan`, `snapshotDesign/restoreDesign`), `frontend/src/lib/applyToRooms.ts` (send `surfaces` when changed)
- Test: `frontend/src/lib/__tests__/aiDesignShop.test.ts`

**Interfaces — Consumes:** Task 4 shapes. **Behaviour:**
- `shop_oboy` → `wallCoverings.ALL = {kind:'texture', url, color:'#ffffff', repeatX: wallpaperRepeatX(width_cm), repeatY:1, offsetX:0, offsetY:0, rotation:0}`; open room then `applyWallpaperRapport(url, width_cm, rapport_cm)`. Wall surface link cleared (`surfaces.ALL` removed) — the smeta prices it by URL.
- `shop_floor` → `floorType`, `floorConfigured`, `floorTexture:null`, `floorPattern = shopFloorPattern(material, floorType, null, null)`, `surfaces.floor = id`; open room then `applyShopFloorProduct(material)` (reads the photo aspect, as the ring does).
- `paint` with `material_id` → `surfaces.ALL = material_id` (as `applySurface('walls'…)` / AddObjectSheet does for ALL).
- [ ] Tests: each kind sets the expected covering/pattern/surfaces; an old plan leaves `surfaces` untouched; restoreDesign puts surfaces back.
- [ ] Commit.

### Task 6: Result card

**Files:** Modify `frontend/src/components/studio/AiBuilderSheet.tsx`, i18n `uz/ru/en` keys. Test: `frontend/src/components/studio/AiBuilderSheet.shop.test.tsx`.

- [ ] A `ShopLine` (thumbnail 40 px, name, store name, price «85 000 so'm / rulon|m²|dona») under Devor (wallpaper or paint) and Pol.
- [ ] Test renders a plan with all three and finds names, store and formatted price.
- [ ] Commit.

### Task 7: Verify

- [ ] `pytest`, `vitest`, `tsc -b` (then `git checkout --` the tracked artefacts).
- [ ] Prod dry-run `--no-colors` in its own container (read-only) after… no: before deploy, the script is not in the image; run the dry-run locally against a read-only copy of prod rows (SELECT over SSH into a local file), record the table.
- [ ] Phone 375×812 screenshots for the three requests into `side-session-notes/ai-dizayn-dokon-shots/`.
- [ ] PR, notes file.
