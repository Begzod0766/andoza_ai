# AI design: AI-drawn inspiration + 3 variants — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tap in the Studio's AI panel gives three visibly different designs — safe, bold, unexpected — each with an inspiration picture the AI drew, an idea sentence and a rough price; tapping a card applies it, «Qaytarish» puts the room back.

**Architecture:** `POST /rooms/{id}/ai-concepts` charges the `ai_concept` pool and starts a Celery task. The task makes one text call (3 concepts), then per concept in parallel: draw the picture (image model) → keep it in storage → run it through the existing image-design pipeline (`design_room(..., image=...)`) with the concept text as the prompt. Each variant is written to an `ai_concept_sets` row the moment it is ready; the Studio polls that row and fills the cards one by one. Diversity is enforced server-side as variants finish: a later variant never repeats an earlier one's floor or wall covering.

**Tech Stack:** FastAPI, SQLAlchemy async, Alembic, Celery + Redis, Pillow, openai SDK (text, vision, images), Gemini REST (`generateContent`) via httpx; React/TS, zustand, TanStack Query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-ai-design-ai-inspiration-design.md` (owner-approved 2026-12-19; its decisions are not reopened here).

## Global Constraints

- Starts only after the `ai-design-fixes` PR is merged; rebase on the new master first, re-read `ai_designer.py`, `AiBuilderSheet.tsx`, `lib/api/ai.ts` and the newest Alembic revision before Task 1.
- Keys: only `OPENAI_API_KEY` and `GEMINI_API_KEY`. No new provider, no new pip/npm dependency (openai SDK and httpx are already there).
- Settings (in `backend/app/config.py`): `AI_CONCEPT_DAILY_LIMIT: int = 5` (0 = feature off, panel works as today), `AI_IMAGE_MODEL: str` (default = winner of Task 0), `AI_IMAGE_QUALITY: str = "medium"`, `AI_INSPIRATION_RETENTION_DAYS: int = 30`.
- One tap = 1 text + 3 image + 3 vision calls, counted once in the `ai_concept` pool. Concept and vision calls pass `user_id=None` (not the builder pool). Admins (`user.is_admin`) have no limit.
- Who: `registered_user("ai_design")`. Guests and anyone refused with `ai_concepts_off` keep today's single design.
- Storage key: `ai-inspiration/<room_id>/<set_id>/<kind>.jpg`, ~1024 px long side (portrait 1024×1536 or square 1024², whichever the model offers cheapest), JPEG.
- Kinds and copy (fixed): `safe` «Xavfsiz», `bold` «Jasur», `unexpected` «Kutilmagan».
- Image prompt always appends: interior photo, room type, approximate proportions, and «no text, no letters, no logos, no people, no faces».
- Failure rules: one variant fails → others shown, that card gets «Qayta urinish» (retry = that card's image + plan only, no pool charge). All three images fail → refund the pool, run today's single text design (builder pool), return it as the set's `fallback_plan`.
- Limit hit → the panel silently uses the single design and shows «Bugungi 3 variantli dizaynlar tugadi».
- «Boshqa variant» = a new set (new concepts told to avoid the previous set's names and palettes), charged 1.
- Applying happens only on a card tap (never automatically); undo uses `snapshotDesign`/`restoreDesign`.
- No internal labels (O1, P1), raw catalog names or English prompt text ever reach the user; the image prompt is server-only.
- Never commit `docs/handoff/*`, `docs/partners/*`; stage files by name. `vite.config.js/.d.ts` and tsbuildinfo: restore after typecheck, never delete.
- Paid calls in local testing ≤ 40 in total, counted in `scratchpad/paid-calls.log` (one line per call) and written in the PR.
- Phone first: Studio ring UI at 375×812.

## Review Focus

- **A worker restart mid-set** (deploy recreates `worker`): the set must not spin forever — a set still `running` 5 minutes after `created_at` is reported as failed variants with «Qayta urinish». Test in Task 4.
- **The image provider refuses a prompt** (safety filter) or returns no image → that variant fails cleanly, others continue; all three refused → fallback + refund. Test in Task 3.
- **Shop has only one floor / one paint** → diversity cannot be enforced; variants keep the same product without crashing, and the log says so. Test in Task 2.
- **User taps a second card, then «Qaytarish»** → room returns to the state before the *first* tap, not the first card. Test in Task 7.
- **Panel reopened later / on another visit** → latest set of this room (≤ 30 days) is shown with its pictures, no new charge. Test in Tasks 5 and 7.

---

### Task 0: Image model comparison (paid, ≤ 15 calls)

**Files:**
- Create: `backend/scripts/compare_image_models.py`
- Output (not committed): `<shared-notes>/ai-inspiration-shots/compare/*.jpg`, `<shared-notes>/ai-inspiration-compare.md`

**Interfaces:**
- Produces: the value of `AI_IMAGE_MODEL` and `AI_IMAGE_QUALITY`; the comparison table for the PR.

- [ ] **Step 1: Pick one candidate per provider for free.** `GET https://api.openai.com/v1/models` and `GET https://generativelanguage.googleapis.com/v1beta/models` (listing is free). OpenAI: the cheapest `gpt-image-*` model listed (expect `gpt-image-1-mini`, fall back to `gpt-image-1`). Gemini: the `*flash*image*` model listed (expect `gemini-2.5-flash-image`). Read both providers' current per-image price from their pricing pages and write it into the script's `PRICES` dict.
- [ ] **Step 2: Write the script.** `--models a,b --prompts 5 --out DIR [--dry-run]`. For each of the 5 acceptance prompts (spec «Qabul sinovi»), one concept call (Task 2's `generate_concepts`, so Task 0 runs after Task 2 Step 3 — or a copy of its prompt if run first), then render one concept per prompt rotating `safe, bold, unexpected, safe, bold` with each model. Every paid call appends a line to `scratchpad/paid-calls.log`. Records: seconds per image, bytes, price from `PRICES`, and whether the provider refused.
- [ ] **Step 3: Run `--dry-run`** (prints the planned calls: 5 text + 10 image = 15) and only then the real run.
- [ ] **Step 4: Score** each image 0–5 (looks like a real interior; follows the concept palette and materials; no text/people/logos; reads well at 300 px card width). Write the table (model | avg quality | $/image | avg s | refusals) and the 10 images into the shared notes. Pick the winner: highest quality whose $/image ≤ 2× the cheaper one; set the default in config (Task 1).

### Task 1: Settings, model and migration

**Files:**
- Modify: `backend/app/config.py`, `backend/.env.example`
- Create: `backend/app/models/ai_concept.py`, `backend/alembic/versions/<next>_ai_concept_sets.py` (next free number after the newest `17860000xx`)
- Modify: `backend/app/models/__init__.py`
- Test: `backend/tests/test_ai_concept_model.py`

**Interfaces:**
- Produces: `AiConceptSet` (table `ai_concept_sets`): `id: UUID pk`, `user_id: UUID FK users ON DELETE CASCADE`, `room_id: UUID FK rooms ON DELETE CASCADE`, `prompt: str`, `room_type: str | None`, `status: str` (`running | done | fallback | failed`), `variants: JSONB list` (see below), `fallback_plan: JSONB | None`, `avoid: JSONB list` (previous concepts' names/palettes), `created_at`, `updated_at`; index `(room_id, created_at desc)`.
- Variant dict: `{"kind", "status": "pending|drawing|planning|ready|failed", "name", "idea", "palette": [hex…], "image_key": str|None, "image_url": str|None, "plan": dict|None, "price_uzs": int|None, "error": str|None, "concept": dict}` — `concept` holds the server-only fields (image prompt, wanted wall/floor) and is stripped from every API answer.

- [ ] **Step 1:** Failing test: the model round-trips a row with three variants; `variants` defaults to `[]`; deleting the room deletes the row.
- [ ] **Step 2:** Run `cd backend && pytest tests/test_ai_concept_model.py -v` → FAIL (no module).
- [ ] **Step 3:** Model, migration (upgrade + downgrade), settings listed in Global Constraints, `.env.example` lines.
- [ ] **Step 4:** Test passes; `alembic heads` shows one head.
- [ ] **Step 5:** Commit.

### Task 2: Concepts and diversity (pure services)

**Files:**
- Create: `backend/app/services/ai_concepts.py`
- Test: `backend/tests/test_ai_concepts.py`

**Interfaces:**
- Consumes: `call_llm`, `extract_json` (`ai_designer`), `ShopCatalog`, `closest`, `Wanted`, `tie_paint`, `wallpaper_entry`, `floor_entry`, `paint_entry` (`ai_design_shop`), `hex_distance`.
- Produces:
  - `@dataclass Concept: kind: str; name: str; idea: str; palette: list[str]; wall: dict; floor: dict; image_prompt: str` — `wall = {"kind": "paint"|"wallpaper", "color": hex, "pattern": str|None}`, `floor = {"category": "laminat"|"parket"|"plitka", "color": hex}`.
  - `shop_brief(shop: ShopCatalog | None) -> str` — counts and short lists: wallpaper patterns × tones, floor categories × colour words, paint colours. No product names, no labels. ≤ 1 200 chars.
  - `async generate_concepts(prompt: str, room: dict, shop: ShopCatalog | None, avoid: list[dict]) -> list[Concept]` — one `call_llm(model=settings.AI_MODEL_BUILDER, user_id=None, temperature=1.0, max_tokens=1500, timeout=40, max_retries=2)`; always returns 3, ordered `safe, bold, unexpected`. Raises `DesignError` if the answer has no usable concept.
  - `wall_key(plan: dict) -> tuple` — `("oboy", id)` or `("paint", material_id, colour bucket)` where two hexes with `hex_distance < 10` share a bucket.
  - `diversify(plan: dict, concept: Concept, taken: list[dict], shop: ShopCatalog) -> list[str]` — mutates *plan* so its floor id and `wall_key` differ from every plan in *taken*; returns log notes. Floor: closest **other** floor of the same category to `concept.floor.color`, else of any category. Wallpaper: closest other wallpaper. Paint: recolour to the concept's palette wall colour via `tie_paint`; if still a clash, the next palette colour. If no alternative exists, leave it and note it.
  - `approx_price(plan: dict, room: dict, furniture_prices: dict[str, int]) -> int | None` — floor `area × price` (unit m²) + wallpaper `ceil(wall_area × 1.1 / (width_cm/100 × 10.05)) × price` + paint `ceil(wall_area / 25) × price` + sum of furniture prices; `None` when nothing has a price. `wall_area = perimeter × ceiling_h − 1.6 m² per door/window`.

Concept prompt decisions (exact copy is the implementer's, these are fixed): the user's words and style word are *inspiration*, not a lock to the 9 presets; `safe` = closest classic reading of the request; `bold` = a strong colour or pattern, an accent wall or wallpaper, high contrast — explicitly «not just dark»; `unexpected` = keeps the request's mood but pairs an unexpected colour/material (examples in the prompt: terracotta + sage, emerald + brass, mustard + navy, wallpaper with a wood floor); all three must differ in wall colour family **and** floor material/colour; at least one uses wallpaper when the shop has any; `image_prompt` in English, describes the room only; avoid-list from `avoid`.

- [ ] **Step 1: Failing tests** (fake `call_llm`):
  - `test_three_concepts_in_kind_order` — answer lists them shuffled → returned `safe, bold, unexpected`.
  - `test_missing_concept_is_filled_from_the_others` — answer has 2 → 3 returned, the third's kind present, palette distinct.
  - `test_avoid_list_reaches_the_prompt` — names from `avoid` appear in the user message.
  - `test_shop_brief_has_no_labels_or_names` — no `O1`, `P1`, no product name.
  - `test_diversify_swaps_repeated_floor_for_same_category` — taken has floor F1 (laminat), plan has F1 → plan gets the closest other laminat to the concept colour.
  - `test_diversify_swaps_repeated_wallpaper` and `test_diversify_recolours_same_paint_bucket`.
  - `test_diversify_with_single_floor_keeps_it_and_notes` (Review Focus).
  - `test_approx_price_4x3_room` — 4×3 m, h 2.7, floor 100 000/m², paint 200 000 → `12×100 000 + ceil((14×2.7)/25)×200 000 = 1 600 000`.
- [ ] **Step 2:** `pytest tests/test_ai_concepts.py -v` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit.

### Task 3: Image generation service

**Files:**
- Create: `backend/app/services/image_gen.py`
- Test: `backend/tests/test_image_gen.py`

**Interfaces:**
- Produces:
  - `class ImageRefused(Exception)`, `class ImageGenError(Exception)`.
  - `inspiration_prompt(concept: Concept, room: dict) -> str` — `concept.image_prompt` + room type in English + «about W×D m, ceiling H m» + the no-text/no-people clause.
  - `async generate_image(prompt: str, *, model: str | None = None, quality: str | None = None) -> bytes` — JPEG bytes, long side ≤ 1024 (re-encode with Pillow, reuse `prepare_design_image` for the shrink). `gpt-image*`/`dall-e*` → `get_client()`-style `AsyncOpenAI(api_key=settings.OPENAI_API_KEY).images.generate(model, prompt, size, quality, n=1)` (b64). `gemini*`/`imagen*` → `POST …/v1beta/models/{model}:generateContent` with `GEMINI_API_KEY` header (`x-goog-api-key`, never in the URL), `responseModalities: ["IMAGE"]`, take the first `inlineData`. Timeout 60 s, 1 retry on 429/5xx. A safety block / no image part → `ImageRefused`; other failures → `ImageGenError`. Logs model, seconds, bytes — never the key.
- [ ] **Step 1: Failing tests** with `respx`/monkeypatched clients (whichever the repo already uses in `test_llm_*`): OpenAI b64 → JPEG bytes ≤ 1024 px; Gemini inlineData → JPEG; Gemini `finishReason: SAFETY` → `ImageRefused`; 500 twice → `ImageGenError`; prompt contains «no text» and the room size; key is sent as a header, not in the URL.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit.

### Task 4: The Celery task

**Files:**
- Create: `backend/app/services/ai_design_inputs.py` (moved out of `routers/ai.py`)
- Modify: `backend/app/routers/ai.py` (`_run_design` uses the moved function; behaviour unchanged)
- Create: `backend/app/tasks/ai_concepts.py`
- Test: `backend/tests/test_ai_concept_task.py`; existing `test_ai_design_*` stay green

**Interfaces:**
- Produces:
  - `async load_design_inputs(room: Room, prompt: str, room_type: str | None, db, request: Request | None) -> tuple[dict, list[dict], ShopCatalog | None]` — exactly the summary / furniture / shop part of today's `_run_design`.
  - Celery `run_concept_set(set_id: str)` and `retry_concept_variant(set_id: str, kind: str)`; both `asyncio.run` an async body with their own DB session (pattern: `tasks/media.py`), not retried by Celery.
  - `async run_set(set_id, *, session_factory, draw=generate_image, design=design_room) -> None` and `async run_variant(...)` — injectable for tests.
- Behaviour: load row + room → `load_design_inputs` → `generate_concepts(avoid=row.avoid)` → write 3 `pending` variants → `asyncio.gather` per variant: `drawing` → `generate_image` → `upload_file` → `planning` → `prepare_design_image` → `design_room(concept.name + ". " + concept.idea + " " + user prompt, …, user_id=<no count>, image=…, shop=…)` → under an `asyncio.Lock`: `diversify` against variants already `ready`, `approx_price`, status `ready`, commit. Variant failure → `failed` + short Uzbek `error`, commit. After gather: all images failed → `refund_budget(user, "ai_concept")`, `design_room(prompt, …, user_id=user)` → `status="fallback"`, `fallback_plan`; else `status="done"`. Concept call fails → same fallback path.
- [ ] **Step 1: Failing tests** (fake draw/design/LLM, sqlite or the repo's async test DB):
  - `test_variants_become_ready_one_by_one` — commits observed in order; first ready never changes later.
  - `test_later_variant_does_not_repeat_floor`.
  - `test_one_image_fails_others_ready` — set `done`, one variant `failed`, no refund.
  - `test_all_images_refused_falls_back_and_refunds` (Review Focus).
  - `test_retry_redraws_only_that_variant_and_charges_nothing`.
  - `test_api_router_design_still_uses_same_inputs` — existing router tests unchanged.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS + `pytest tests/test_ai_design_*.py -q` green. **Step 5:** Commit.

### Task 5: Endpoints, limit, cleanup, account deletion

**Files:**
- Create: `backend/app/routers/ai_concepts.py`; register in `backend/app/main.py` under `/api/v1`
- Modify: `backend/celery_app.py` (beat `cleanup_ai_inspiration` at 05:00), `backend/app/tasks/maintenance.py`, `backend/app/services/account_deletion.py`
- Test: `backend/tests/test_ai_concepts_router.py`, `backend/tests/test_ai_inspiration_cleanup.py`

**Interfaces:**
- Produces (JSON, `concept` stripped, `image_url` absolute via `absolute_media_url`):
  - `POST /rooms/{room_id}/ai-concepts` body `{prompt: 3..500, room_type?: str, previous_set_id?: uuid}` → `202 {set: ConceptSetOut}`. Order of checks: AI on → own room → feature on (`AI_CONCEPT_DAILY_LIMIT > 0` and the image model's key set, else `503 {"detail": "ai_concepts_off"}`) → pool (non-admin; over → `429 {"detail": "ai_concepts_limit"}`) → insert row (`avoid` = previous set's names + palettes) → `run_concept_set.delay`.
  - `GET /ai-concepts/{set_id}` → `ConceptSetOut` (owner only, else 404). A `running` set older than 5 min is answered with its unfinished variants as `failed` (and saved so).
  - `GET /rooms/{room_id}/ai-concepts/latest` → latest set ≤ retention, or `204`.
  - `POST /ai-concepts/{set_id}/variants/{kind}/retry` → `202 ConceptSetOut`; only for a `failed` variant; no pool charge; at most 2 retries per variant (`409` after).
  - `ConceptSetOut = {id, status, prompt, variants: [{kind, status, name, idea, palette, image_url, plan, price_uzs, error}], fallback_plan, created_at}`.
  - `async cleanup_ai_inspiration_async(now=None, session_factory=None) -> dict` — deletes rows older than `AI_INSPIRATION_RETENTION_DAYS` or whose room is `deleted`, and their files (`delete_file`, errors logged, row still deleted).
  - `account_deletion`: add every `image_key` of the user's sets to `keys`.
- [ ] **Step 1: Failing tests:** guest 403; other user's room 404; limit 5 → 6th is 429 `ai_concepts_limit`; admin not limited; limit 0 → 503 `ai_concepts_off`; `previous_set_id` fills `avoid`; status strips `concept`; stale running set → failed variants; latest returns newest; retry only on failed, 3rd retry 409; cleanup removes old + deleted-room rows and files, keeps fresh; account deletion lists the keys.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS; full `cd backend && pytest -q` green. **Step 5:** Commit.

### Task 6: Frontend API and polling hook

**Files:**
- Modify: `frontend/src/lib/api/ai.ts` (types + calls), re-export in `frontend/src/lib/api/index.ts` if that is the pattern
- Create: `frontend/src/hooks/useAiConceptSet.ts`
- Test: `frontend/src/hooks/useAiConceptSet.test.ts`

**Interfaces:**
- Produces:
  - `type ConceptKind = "safe" | "bold" | "unexpected"`; `interface AiConceptVariant { kind; status: "pending"|"drawing"|"planning"|"ready"|"failed"; name: string; idea: string; palette: string[]; image_url: string | null; plan: AiDesignPlan | null; price_uzs: number | null; error: string | null }`; `interface AiConceptSet { id; status: "running"|"done"|"fallback"|"failed"; prompt; variants: AiConceptVariant[]; fallback_plan: AiDesignPlan | null; created_at }`.
  - `startAiConcepts(roomId, prompt, roomType?, previousSetId?) : Promise<AiConceptSet>`; `getAiConceptSet(setId)`; `getLatestAiConcepts(roomId): Promise<AiConceptSet | null>`; `retryAiConceptVariant(setId, kind)`.
  - `useAiConceptSet(set: AiConceptSet | null): { set: AiConceptSet | null; refresh(): void }` — polls `getAiConceptSet` every 2 s while `status === "running"`, stops on done/fallback/failed, unmount, or after 150 s; network errors keep the last state and retry.
- [ ] **Step 1: Failing tests** (fake timers, mocked api): polls until done; stops on unmount; keeps last state on a failed poll; stops after 150 s.
- [ ] **Step 2:** `cd frontend && ~/.local/node/bin/npx vitest run src/hooks/useAiConceptSet.test.ts` → FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit.

### Task 7: The three cards in the AI panel

**Files:**
- Create: `frontend/src/components/studio/AiConceptCards.tsx`
- Modify: `frontend/src/components/studio/AiBuilderSheet.tsx`, i18n files (`uz`, `ru`, `en` — wherever `ai.*` keys live)
- Test: `frontend/src/components/studio/AiConceptCards.test.tsx`, additions to `AiBuilderSheet.test.tsx`

**Interfaces:**
- Consumes: Task 6 API + hook; `applyDesignPlan`, `snapshotDesign`, `restoreDesign`, the sheet's existing `commit()` / `revert()` / undo bar.
- Produces: `AiConceptCards({ set, appliedKind, onApply(kind), onRetry(kind) })`.

UI decisions:
- Text request, a style card and a room-type button go through `startAiConcepts` for a registered user; on `ai_concepts_off` → today's `aiDesign` silently; on `ai_concepts_limit` → today's `aiDesign` plus the small line «Bugungi 3 variantli dizaynlar tugadi». Guests (the `gate("ai_design")` path) and the image / Pinterest tabs are unchanged.
- Cards: horizontal scroll-snap row, card width ~78vw (max 300 px) on 375 px, picture 4:3 on top, then kind label, name, one idea line, «~4 850 000 so'm» (`price_uzs`, hidden when null), and «Qo'llash». Pending: skeleton + step text («Rasm chizilmoqda…», «Mahsulotlar tanlanmoqda…»). Failed: short error + «Qayta urinish».
- Tap «Qo'llash» → `commit(variant.plan, parts)` (the sheet's existing undo keeps the snapshot from before the *first* apply), sheet closes, the undo bar appears with three 40 px thumbnails to switch variant without reopening plus «Qaytarish». The applied card shows «Qo'llangan».
- «Boshqa variant» → `startAiConcepts(..., previousSetId)`.
- Opening the panel on a room with a recent set shows it (`getLatestAiConcepts`) — no request, no charge.
- Fallback set → handled exactly like today's single plan.
- [ ] **Step 1: Failing tests:** three cards render with labels «Xavfsiz / Jasur / Kutilmagan»; pending card shows skeleton, ready card shows picture + price; tapping one applies its plan; tapping a second then «Qaytarish» restores the state before the first (Review Focus); failed card's «Qayta urinish» calls retry; `ai_concepts_limit` falls back to `aiDesign` and shows the line; `ai_concepts_off` falls back silently; latest set shown on open without a POST; no card text contains `O1`/`P1`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS; `npx vitest run` whole suite; `npx tsc -b` then `git checkout frontend/vite.config.js frontend/vite.config.d.ts frontend/*.tsbuildinfo`. **Step 5:** Commit.

### Task 8: Local end-to-end, screenshots, PR (paid, ≤ 25 calls)

- [ ] **Step 1:** Local stack (`docker compose up postgres redis api worker`, frontend via launch config `frontend`), local keys from the main checkout's `backend/.env`, `AI_IMAGE_MODEL` = Task 0 winner. Never point anything at prod.
- [ ] **Step 2:** Studio at 375×812, 4×3 m room: one set for «yorug' va shinam yotoqxona» (7 calls), «Boshqa variant» (7), one forced retry by temporarily breaking one variant (2), one set for «jasur, kutilmagan ranglar» (7) → 23; Task 0's 15 → 38 ≤ 40. Log every call in `paid-calls.log`.
- [ ] **Step 3:** Screenshots into `<shared-notes>/ai-inspiration-shots/`: cards filling, all ready, applied card in 3D, switched card, after «Qaytarish», failed card with retry, limit line.
- [ ] **Step 4:** `cd backend && pytest -q`; `cd frontend && npx vitest run && npx tsc -b` (restore tracked files). Copy the spec into the commit (`docs/superpowers/specs/2026-12-18-ai-design-ai-inspiration-design.md`) with this plan.
- [ ] **Step 5:** Push, open one PR (body: what, the comparison table, cost of one 3-variant design, paid-call count, screenshots path, not verified). CI green. **Do not merge.** Hand-over note `<shared-notes>/ai-inspiration-pr<N>.md`.
