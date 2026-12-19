# Seller paint («bo'yoq») — design (2026-12-14)

Step 1 of 7 of the seller catalogue queue: a shop adds its own wall paint from the app,
an admin approves it, then the Studio wall paint picker offers it and the estimate prices
the walls painted with it at the shop's price.

## What exists
- `/seller/materials` takes `plitka | parket | laminat` only, photo required.
- Paint in the estimate is **not** a `smeta_key` product: a wall's paint is the `boyoq`
  Material the user picked in the Studio (`surfaces[wall]`), else the median shop paint
  (`finish:boyoq`, `estimate_catalog.pick_median_finishes`), else a fixed fallback price.
  `Material.smeta_key`'s own comment says paint/wallpaper/floor carry none.
- Admin/demo paints are `unit="litr"`, `price_uzs` per litre; the can size comes from the
  name ("2,5 л") or `pack_qty`+`pack_unit="litr"`.
- The Studio wall picker already lists approved `boyoq` rows (`WallSection`, `AddObjectSheet`)
  through `MaterialSwatch` (colour, name, price per unit), without the shop's name.

## Approaches considered
1. **Paint as a per-litre row** (`unit=litr`, price ÷ pack): every consumer stays as is, but
   the seller's pack price is rounded away, and a kg pack has no honest per-litre form.
2. **Paint sold by the can** (`unit=dona`, `price_uzs` = the pack's price, `pack_qty` +
   `pack_unit` litr|kg) — **chosen**. It is the existing "sold by pack" convention
   (`_SOLD_BY_PACK_UNITS`), keeps the seller's price exact, and carries kg packs. Cost: the
   paint line and the median stand-in learn the can form.
3. A new `paints` table: duplicate of the materials catalogue, every reader rewired. Rejected.

## Decisions (my calls)
- Fields: colour hex (required, the 3D wall colour), finish `matte | satin | glossy`
  (mat / yarim-mat / glyanets), pack size + unit (litr | kg), price per pack, brand
  (optional, a new nullable `brand` column), coverage
  m² per litre/kg (optional for litre packs, **required for kg packs** — the norm is per litre
  and turning kg into litres would need a density we would be inventing), photo optional.
- Estimate: a can-sold paint buys whole cans: need = m² × coats ÷ coverage (its own, else the
  norm's); the line is `N banka × pack price`. The median stand-in compares litre cans by
  price per litre; kg cans stay out of the median (not comparable), but price walls they are
  picked for.
- Finish → `pbr_roughness` (0.85 / 0.5 / 0.2) so a later Studio change can shade by it.
- The paint line of a can-sold paint is `N dona` at the can's price; the formula reads
  "… ÷ 9.0 m²/litr = 1.5 litr → 1 banka (2.5 litr)" (kg: "m²/kg … kg"), translated in both
  `smeta_text.py` and the web `smetaLineText.ts`.
- `unit_cost` fix found on the way: a row priced per the very unit its pack counts in (an admin
  paint "per litre" that also names its can) is compared by its own price, not divided again.
- Reusable mechanism: `app/services/seller_kinds.py` — a registry `SELLER_KINDS[kind]` with the
  Material category, the sale unit rule, the allowed pack units, the estimate hook
  (`smeta_key`, or `None` for products picked by hand, whose estimate key is
  `finish:<category>`), and its field validator. `seller_materials.py` asks the registry
  instead of hard-coding tile/board. Steps 2–7 add entries (e.g. `plintus` → `smeta_key
  "plintus"`, pack m), and the registry checks each fixed key with `smeta_key_problem`.
- Approval: unchanged — pending, `is_active=false`, admin queue (which now shows the colour,
  finish and pack of a paint).
- Studio: `MaterialSwatch` shows the shop's name and, for a can-sold paint, the can's price and
  size ("99 000 so'm · 2.5 l"). Seller paints sit in the same «Do'kondan tanlang» strip under
  the palette, as admin paints already do.
- App: 5th card «Bo'yoq» → `/business/add-paint`, form: optional photo, colour (presets +
  hex field), finish chips, pack size + l/kg, price per pack, brand, coverage (optional; required
  for kg). The list on the shop's products screen shows paint like tile/board.

## Non-goals
- Website seller forms (web session). Ceiling paint picking (the ceiling still uses the
  median). Paint subscriptions, stock, tint bases.
