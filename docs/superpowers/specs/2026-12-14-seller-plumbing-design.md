# Seller plumbing parts (catalogue step 5) — design (2026-12-14)

## Intent
Shops add the plumbing parts the estimate prices — mixers, traps, towel rails, water heaters,
WC frames, taps, hoses and the water-inlet parts — from the app. After admin approval they show in
the Studio's plumbing panel with shop name and price, and the estimate prices the line with the
product the user picked; with no pick the cheapest approved product prices it (as admin rows
do today). Same mechanism as steps 3–4 (`seller_kinds.py`, variant = the row's `smeta_key`,
picks in `surfaces["smeta:<key>"]`).

Non-goals: the big fixtures (bath, tray, toilet, sink, bidet: furniture type `hammom`); pipes
(`pipe:*`, per metre, a later step); bath/shower glass and curtains, sanitary silicone, revision
hatch, RCD (not plumbing parts); new 3D geometry; the website seller form (web session).

## Approaches
1. **Six kinds, variant = `smeta_key`** (chosen) — the electrical pattern. Each kind is one card
   in the app's plumbing chooser; the estimate already reads exactly these keys.
2. One kind per smeta key (27 categories): a chooser of 27 and 27 enum values; a seller cannot
   move a mixer from basin to kitchen on edit.
3. One `santexnika` category for everything: breaks "category = kind" in the router, app, queue.

## Kinds (`SELLER_KINDS`)
All: unit `dona`, photo optional, name, price, brand optional, admin approval; the variant (and
own fields) are reviewed on an approved row.

| kind | seller picks (→ `smeta_key`) | own fields |
|---|---|---|
| smesitel (mixer) | smesitel_rakovina, smesitel_oshxona, smesitel_vanna, smesitel_dush, smesitel_bide | color_hex optional (app chips: chrome, black, gold, white, bronze) |
| sifon (trap / drain) | sifon_rakovina, sifon_oshxona, sifon_vanna, sifon_dush, trap_pol, gofra_unitaz, sifon_kir, sifon_idish | — |
| sochiq_quritgich (towel rail) | sochiq_quritgich (water), sochiq_quritgich_el (electric) | size required: one of the Studio's 500×500, 500×600, 500×800, 600×800, 600×1000 (width_mm, height_mm); color_hex optional |
| boyler (water heater) | fixed `boyler` | volume_l required, 10–300 |
| installyatsiya (WC frame) | fixed `installyatsiya` | — |
| santex_qism (taps and other parts) | kran_kir, kran_idish, podvodka, kollektor, hisoblagich_suv, filtr_suv, reduktor, klapan_teskari | — |

Migration 1786000070: six enum values + `volume_l` Integer. Additive.

## Estimate
New pickable keys: every variant above plus `boyler`, `installyatsiya` (the two rail keys were
already pickable). The picks go into the catalog `_plumbing_lines` reads, so a pick prices its
part line (and the collector line) in place of the cheapest; no pick → cheapest → norm.

## Studio
- Jihozlar stage: «Do'kondan santexnika qismlari» — a `ShopPickList` for each part the room
  needs (mirrors `FIXTURE_PARTS`: the mixers/traps/hoses of the placed fixtures, a frame for a
  wall-hung toilet, a floor trap instead of the tray trap when the floor drain is on, the
  washing machine's / dishwasher's tap and trap). Rails as before; the boiler list under the
  water-heater switch when it is on.
- Quvurlar stage: the collector list under the collector scheme, the four inlet-part lists under
  the water-inlet switch when on.
- A picked towel rail's colour tints the 3D rail (procedural, already one material). Mixers are
  part of the fixture GLB: their colour shows only as the list's swatch.
- `unitSize`: a rail's "500×800 mm", a heater's "80 L".

## App
Tenth card «Santexnika» → sheet with six types → `AddPlumbingScreen(kind)`: variant chips,
colour chips (mixer, rail), rail size chips, heater litres. uz/ru/en.
Also: the shop list shows each kind's own unit (ceiling board per sheet, profile / strip /
cornice per piece, cable per metre, film per m²; every new kind per piece).

## Calls made (builder)
- Category names: `smesitel`, `sifon`, `sochiq_quritgich`, `boyler`, `installyatsiya`, `santex_qism`.
- Volume bounds 10–300 L; rail sizes fixed to the Studio's five so the size reads true in 3D.
- Picking a rail does not resize the rails in the room (the estimate prices all rails of the
  kind by the pick, as before).
