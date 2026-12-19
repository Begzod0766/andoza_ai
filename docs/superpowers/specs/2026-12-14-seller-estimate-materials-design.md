# Seller building materials (catalogue step 7 of 7) — design

2026-12-14. Owner's plan «hammasini ketma ketlikda»: shops can sell every product the Studio's
estimate uses. Steps 1–6 covered finishes, openings, ceiling, electrical, plumbing, plinth/radiator.
This step: the estimate-only building materials, which today only an admin can price.

## Intent
A shop that sells plaster, putty, primer, tile adhesive, grout, waterproofing, glass backsplash,
screed mix or silicone adds them from the app; after admin approval the Studio user sees them where
the estimate uses them, picks one, and the estimate buys whole packs of it at the shop's price.

Non-goals: new estimate lines (a membrane by the m², per-tile-size grout norms), 3D changes beyond the
skinali colour, the website seller form (the web session adds it from the hand-over note).
Anti-goals: an invented density (kg↔litre), a price per kg the shop never stated, a key priced by the
wrong product (a 100 mm fan pricing a 150 mm one).

## Approaches
1. **One kind per smeta key (chosen).** Category = smeta key (as the ceiling step), common validator
   «pack + optional consumption». The admin queue and the shop list show plain names; the engine
   already reads these keys; the seller picks a type in the app's chooser.
2. One category `qurilish_aralashma` with a variant smeta_key (as `santex_qism`). Fewer enum values,
   but the units differ (bag, bucket, roll, m²), so the form would branch per variant anyway and the
   admin queue would show one vague category.
3. Seller sets a free smeta_key. Rejected: the seller would have to know engine keys.

## Kinds (all: photo optional, brand optional, admin approval, smeta_key = category)
| kind | sale unit | pack (required) | consumption per m² (optional) | other |
|---|---|---|---|---|
| suvoq (plaster) | qop | 1–60 kg | 3–20 kg/m² for a 10 mm layer | |
| shpatlyovka (putty) | qop | 1–60 kg | 0.3–5 kg/m² | |
| grunt (primer) | dona | 1–60 kg or litre | 0.03–1 kg or l/m²; **required for litre** | |
| plitka_yelimi (tile adhesive) | qop | 1–60 kg | 1–10 kg/m² | |
| zatirka (grout) | dona | 0.5–60 kg | 0.05–2 kg/m² | colour optional |
| gidro_mastika (waterproofing mastic) | dona | 1–60 kg | 0.3–5 kg/m² | |
| gidro_lenta (waterproofing tape) | rulon | 1–100 m | — | |
| skinali (glass backsplash) | m2 | — (price per m²) | — | colour optional |
| styajka (screed mix) | dona | 5–60 kg | — (the norm is per cm of thickness) | |
| silikon (sanitary silicone) | dona | — (price per tube) | — | colour optional |

New column `materials.consumption_m2 Numeric(6,3)` (how much of the pack unit one m² takes); 10 enum
values. Reviewed on approved rows: price, pack_qty, pack_unit, consumption_m2 (colour/brand stay approved).
Litre primer: smeta_keys accepts `litr` as an alternative pack unit for `grunt` only.

## Estimate
- These 10 keys join PICKABLE_SMETA_KEYS; picks (surfaces["smeta:<key>"]) override the cheapest
  product for those keys everywhere (one merged catalog at the top of compute_estimate).
- No pick → cheapest approved (by price per kg/l/m) → norm, as before.
- Whole packs, as today (`_bag_from_shop`): the shop's pack size and pack price. The product's own
  consumption replaces the norm's when given (plaster scaled by the chosen layer, as the norm is).
- Primer in litres: litres = m² × the product's l/m², whole cans.
- Shower slope screed: uses the shop's bag size when the product states it (it used the norm's).

## Studio (ShopPickList, «shop · pack · price»)
- Suvoq stage: plaster (exists). Shpaklovka stage: primer, putty.
- Floor: screed mix under «Styajka kerak» when ticked; adhesive + grout when the floor is tile.
- Wall tile and tile backsplash: adhesive + grout. Skinali backsplash: skinali list; a pick with a
  colour paints the backsplash in that colour.
- Santexnika → Jihozlar in a bathroom: mastic, tape, silicone.
- `unitSize`: «25 kg», «10 l», «10 m» (+ «· 1.2 kg/m²» when given).

## App
One card «Qurilish materiallari» → type chooser (10) → one form per type sharing a widget: name, brand,
pack size (+ kg/litre for primer), pack price, consumption (optional; required for litre primer),
colour (grout, skinali, silicone), photo optional. uz/ru/en. Paint form: a note when the name matches
the Studio's enamel regex (`enamel|emal|эмал|alkyd|алкид|пф-?\s?115|pf-?\s?115`, case-insensitive).

## Still admin-only (and why)
- ventilyator — priced per duct Ø (100/125/150); one key, one product would price every size.
- issiq_pol, termoregulyator — a heating kit (mat sold as fixed-area sets + thermostat), electrical, not a mix.
- uzo, avtomat_32 — breakers: electrical devices, outside this materials step.
- lyuk, gipsokarton_nam, shtorka_vanna, dush_shisha, parda_hammom — sized bathroom products; a pick
  would need size matching like doors (a later step if the owner wants).
- Waterproofing membrane by the m²: the engine has no membrane line (mastic + tape only).
