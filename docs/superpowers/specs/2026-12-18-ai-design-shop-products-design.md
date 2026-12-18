# AI design picks real shop products — design

Date: 2026-12-18. Owner approved direction in chat: «1: Do'kon mahsulotlari», «A: Eng yaqinini olsin», «1: Ta'rif + yorliq», «Faqat do'kon oboylari».

## Intent and why

Today the AI design (`backend/app/services/ai_designer.py`, applied by `frontend/src/lib/aiDesign.ts` `applyDesignPlan`) picks furniture and lights from the catalogue, but invents the walls and floor: paint as a hex, wallpaper as a procedural pattern (`OBOY_PATTERNS`: yolli, damask…), floor as a type plus a laying pattern. None of that can be bought, the estimate (smeta) shows generic prices, and sellers' products never reach a room through AI.

The owner wants the AI design to put **real seller products** on walls and floor, so what the user sees can be bought and the smeta carries shop prices. Sellers get sales through AI.

## Goals

- The AI plan's wall wallpaper and floor are real approved products: a `wallpapers` row (kind `oboy`, **with a `store_id` — seller wallpapers only, owner's decision; the 81 admin-library wallpapers without a shop are not offered**) or a `materials` row (`laminat`, `parket`, `plitka`) that has a 3D face (`texture_key`).
- Paint: the model picks a colour, and it is tied to a real shop paint product (`materials` category `boyoq`) — paint is tinted in the shop, so a white/base product with any colour is honest. Prefer a product whose `color_hex` matches when one exists.
- **When nothing matches, take the closest** (owner's choice A). The plan's summary says so in plain Uzbek: «Do'konda to'q yashil oboy yo'q, eng yaqini: Jakon (och yashil, geometrik)». Never fall back to an invented pattern for wallpaper or floor when at least one usable product exists.
- Every wallpaper and floor product carries a stored **description** (colour + pattern) so the model can choose by style. New uploads get one automatically.
- Applied in Studio exactly as if the user picked that product by hand from the ring (same 3D look, same smeta link, same price).
- Works for text, image and Pinterest design (all go through `design_room`).

## Non-goals

- Furniture and lights: unchanged (already from the catalogue).
- Budget-limited design, 3 variants, chat edits, auto-render: later features.
- Ceiling, skirting, doors, windows: unchanged in this work.
- Products without a 3D face (62 floor products today): not offered to the model.

## Anti-goals (failure even if it "works")

- The model invents an id or a product appears that is not approved/active → must be impossible (labels mapped back on the server, like furniture `F1…`).
- Style ignored: a «gulli» request gets stripes while a floral product exists.
- Design gets noticeably slower or several times more expensive per request.
- A seller's product shows up that the seller or admin rejected or hid.
- Studio shows a different look than picking the same product from the ring.

## Data today (prod, 2026-12-18)

| What | Count | Notes |
|---|---|---|
| Wallpapers `kind='oboy'`, approved | 127 (46 seller → offered, 81 admin → not offered) | no colour or pattern columns; image + width + price only |
| Floor with 3D face | 22 plitka, 19 laminat, 10 parket | `materials.texture_key` not null |
| Paint `boyoq` | 16 | 3 have `color_hex`, 13 are uncoloured bases |

## Approaches considered

1. **Stored description + labels (chosen).** Each wallpaper/floor product gets a short description computed once: dominant colour(s) from the image (free, deterministic) and a pattern kind from a one-time vision call. Design requests send the model a compact labelled list («O7: Jakon — och kulrang, mayda geometrik, 100 sm, 85 000») and it answers with labels, mapped back server-side. Style-aware, "closest" falls out naturally. Cost: a one-time paid vision pass over ~178 products (run only with the owner's permission) plus one small call per new upload; a migration.
2. **Colour matching only.** The model keeps saying colour + pattern words; the server picks the nearest-colour product. No paid step, but blind to pattern — rejected because of the "gulli → stripes" anti-goal.
3. **Show images to the model per request.** Most accurate, but every design gets several times slower and pricier — rejected.

## Decided how (as decided)

- **Description fields.** Add to both `wallpapers` and `materials` (only used for the three floor categories and wallpaper): `ai_colors` (1–3 hex, dominant first), `ai_pattern` (one of a fixed list, e.g. `plain`, `texture`, `stripes`, `geometric`, `floral`, `damask`, `kids`, `wood`, `stone`, `marble`, `concrete`, `tile_plain`, `mosaic`), `ai_tone` (`light`/`mid`/`dark`), `ai_described_at`. Colours from pixels; pattern from one vision call (`call_llm` with an image — `design_image.py` already prepares images for the model).
- **Backfill script** `backend/scripts/describe_shop_products.py`: dry-run by default (prints the table, writes nothing, calls no paid API unless `--vision`), `--apply` writes. Runs in its own container on prod. Paid vision runs only with the owner's explicit word.
- **New uploads.** After a wallpaper/floor product is approved (or its image changes, incl. flattening `image_rev`), a Celery task describes it. Failure leaves it undescribed; undescribed products are still offered with colour only.
- **Prompt menu.** `design_room` adds two labelled menus next to the furniture one: wallpapers `O1…` and floors `P1…`, each line name + colours as words + pattern + width/size + price. Order and trim so the prompt stays small: if a menu would exceed a cap (builder picks, ~60 lines), pre-filter by the request (colour/tone/pattern words) and room type, keeping variety. Paint: the model still returns a hex; the server ties it to a paint product (exact `color_hex` match first, else the cheapest base of the requested finish, else any approved paint).
- **Plan schema.** `walls.main` gains `{"type": "shop_oboy", "id": "O7"}`; `floor` gains `{"type": "shop_floor", "id": "P3"}`; paint keeps `{"type":"paint","color":…}` plus the server-added `material_id`. Server maps labels back to real ids in `validate_plan`; unknown labels are dropped and the closest product (by colour distance, then pattern) is used instead, with a warning in the summary.
- **"Closest" note.** The model is told: if nothing fits the request exactly, pick the closest and add one sentence naming what is missing. `reconcile_summary` keeps it; if the server had to substitute, it writes the note itself.
- **Frontend apply.** `designRoomState` handles the new kinds by reusing the hand-pick paths: wallpaper → the same covering + smeta link as the ring's shop wallpaper pick (`radialMenuItems.tsx` `applyWallpaper(url, …, width_cm, rapport_cm)`); floor → `applyShopFloorProduct(material)`; paint → covering colour + `applySurface('walls', material_id)` as the paint picker does. Old plans (procedural `oboy`, floor type) still apply as before.
- **Result card.** The AI result sheet (`AiBuilderSheet.tsx`) lists the chosen wallpaper/floor/paint with thumbnail, shop name and price, like furniture.

## Calls I made (orchestrator), for the owner to check

- Undescribed products are still offered with colour only (description task failed or not run yet).
- A hidden, rejected or inactive product is never offered, and a store that is inactive hides its products too.
- Old saved AI plans keep applying as before.
- The describe step re-runs when a wallpaper's image changes (incl. flattening).
- Paint with no exact colour match is tied to the cheapest approved base paint.

## Left to the builder

- Exact pattern list wording and the colour-name vocabulary (Uzbek words for the summary, English or neutral for the prompt).
- Menu cap and pre-filter scoring.
- Where in the approval flow the describe task hooks in (seller approve, admin create, image replace, flatten).
- Whether `ai_*` fields show in the admin panel (read-only is enough).

## Testing / done means

- Unit tests: label mapping, invented label dropped and substituted, closest-by-colour, paint tie-up, old plan kinds still apply.
- Backfill dry-run table on prod (no paid call) attached to the PR; `--vision` run only after the owner says yes.
- Phone (375×812) screenshots: three requests — «to'q yashil gulli oboy» (closest note expected), «yorug' skandinav, yog'och pol», «hammom, oq kafel» — each showing the applied room, the result card with prices, and the smeta lines with shop prices.
- One request's latency and token count before/after in the PR.
