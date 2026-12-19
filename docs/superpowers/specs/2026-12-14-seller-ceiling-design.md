# Seller ceiling materials (catalogue step 3) — design (2026-12-14)

## Intent
Shops add the ceiling's materials themselves from the app: stretch-ceiling film (natyajnoy),
gypsum board (gipsokarton), frame profile (profil), LED strip (led_lenta) and cornice (galtel).
After admin approval they show in the Studio «Shift» panel's shop lists with the shop name and
price, and the estimate prices the line with the product the user picked. Steps 1–2 (paint,
doors/windows) built the mechanism (`seller_kinds.py`); this step adds five entries to it.

Non-goals: new 3D geometry; cornice colour in 3D (the cornice has no colour today); a moisture-
resistant board (`gipsokarton_nam` is a separate plumbing line); the website seller form (web
session, note left in the shared folder).

## Approaches
1. **One new `Material.category` per kind, equal to its smeta key** (chosen). `category` stays
   the kind's identity everywhere (router, app enum, web list, moderation queue), as for every
   earlier kind. Cost: one migration adding five enum values.
2. One shared category `shift`, kind told by `smeta_key`. Fewer enum values, but breaks
   "category = kind" in the router, the app and the web form; every reader needs a second rule.
3. Reuse `gips` / `elektr_mat` (what admin rows use). No migration, but two kinds share `gips`
   and the film has no fitting category at all.

## Kinds (backend `SELLER_KINDS`)
All five: photo optional (the Studio lists show text, a swatch and the price only), name, price,
brand optional (≤80), admin approval like the other kinds, each its own family (no switching).

| kind | sold as | own fields | smeta key / estimate |
|---|---|---|---|
| natyajnoy | `m2`, price per m² | finish matte\|glossy (req), color_hex (req) | new key `natyajnoy` (sale unit m2) |
| gipsokarton | `dona` = one sheet | sheet width_mm×height_mm (req, 500–1500 × 1500–4000), thickness_mm (opt, 6–25); pack_qty = w×h m², pack_unit m2 (derived) | `gipsokarton` |
| profil | `dona` = one piece | pack_qty length m (req, 0.5–6), pack_unit m | `profil` |
| led_lenta | `dona` = one roll | pack_qty length m (req, 0.5–100), pack_unit m | `led_lenta` |
| galtel | `dona` = one strip | pack_qty length m (req, 0.5–4), pack_unit m, color_hex (opt) | `galtel` |

Why "piece + length" for profile, strip and cornice: that is how the engine already reads a shop
product for these keys (seed rows: profile 3 m dona, strip 5 m dona; `_price_per`, `_galtel_line`
buys whole strips). A shop that sells by the metre enters length 1 m. One shape keeps three forms
the same.

Reviewed on an approved row (edit sends it back to review): price plus film finish/colour, board
size/thickness, length.

## Estimate
- Board, profile, strip, cornice: unchanged engine. A picked product (`surfaces["smeta:<key>"]`)
  prices the line exactly; otherwise the cheapest approved product, as today.
- Film: `natyajnoy` joins `PICKABLE_SMETA_KEYS`. Picked → line «Natyajnoy shift: <name>», film
  price per m², shop source, not approximate in price (the baguette note stays). Not picked → the
  admin norm price by finish as today. **No cheapest stand-in for the film**: its colour and gloss
  are the user's own choice, and the admin norm is already per finish.

## Studio
- `ShopPickList` shows each product's pack ("3 m", "1.2×2.5 m") and a colour swatch when it has
  one, next to price and shop name (already there). Takes an optional `onPick`.
- Stretch design: a «Do'kondan tanlang» film list. Picking a film sets the ceiling's finish and
  colour from it, so the 3D ceiling shows it (the slab already takes finish and colour). A hand
  change of finish or colour clears the film pick (the estimate would otherwise price a film the
  ceiling no longer shows). A colour outside the five presets is shown as an extra swatch.
- Board/profile/strip/cornice lists: unchanged place, now fed by seller rows too.

## App
- Eighth card «Shift» in «Nima qo'shasiz?». It opens a second sheet with the five types, then one
  form screen (`AddCeilingScreen(kind)`) that shows each kind's fields. Edit from the product list
  goes straight to the form (`sellerMaterialRoute`). uz/ru/en via AppLocalizations.

## Website
Kind-driven form (`materialKinds.ts`) belongs to the web session; new rows show in the web list
under their raw category until it adds them. Note with the fields above goes to the shared notes.

## Left to the builder
Exact copy, icons, field order; bounds above are the calls.
