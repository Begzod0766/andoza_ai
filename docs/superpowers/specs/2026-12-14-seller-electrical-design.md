# Seller electrical products (catalogue step 4) — design (2026-12-14)

## Intent
Shops add their electrical goods from the app: sockets, switches, cable, distribution panels and
the light fixtures of the Studio's light layer. After admin approval they show in the Studio
(«Montaj» list of placed devices, the selected light's settings) with shop name and price, and
the estimate prices the line with the product the user picked; with no pick the cheapest approved
product prices it, as admin rows do today. Steps 1–3 built the mechanism (`seller_kinds.py`).

Non-goals: 3D lamp models (already the furniture type `lampa`); breakers/RCD (`avtomat_32`,
`uzo`) and other keys not named in the step; new 3D geometry; the website seller form (web
session, note in the shared folder).

## Approaches
1. **One category per kind, the variant chosen by the seller is the row's `smeta_key`** (chosen).
   Five kinds — `rozetka`, `vyklyuchatel`, `kabel`, `shchit`, `chiroq` — each one card in the
   chooser; a socket kind covers single/double/media/32 A/IP44 by its key. The engine already
   reads exactly these keys, so nothing in pricing changes except the picks.
2. One category per smeta key (as ceiling did: category = key). 9 + 13 categories, a chooser of
   22 entries and 22 enum values; a seller cannot move a socket from single to double on edit.
3. One shared `elektr_mat` category. No migration for categories, but "category = kind" breaks in
   the router, the app and the moderation queue (two rules everywhere).

## Kinds (`SELLER_KINDS`)
All five: photo optional (Studio lists show text, swatch, price), name, price, brand optional,
admin approval as other kinds; the variant is reviewed on an approved row (edit → back to review).

| kind | unit / price | seller chooses (→ `smeta_key`) | own fields |
|---|---|---|---|
| rozetka | dona | `rozetka` single, `rozetka_2` double, `rozetka_media` TV/internet, `rozetka_kuch` 32 A cooker, `rozetka_ip44` moisture-proof | color_hex optional |
| vyklyuchatel | dona | `vyklyuchatel` 1-key, `vyklyuchatel_2` 2-key | color_hex optional |
| kabel | m (per metre) | cross-section `cable_mm2` 1.5 / 2.5 / 4 / 6 (3-core); 6 → `kabel_kuch` (the cooker line's 3×6), else `kabel` | cable_mm2 required |
| shchit | dona | fixed `shchit` | `panel_modules` required, 2–72 |
| chiroq | dona | `light:<type>`, one of the Studio's 13 light types | color_hex optional |

Why the cable key is derived: the seller knows the cross-section, not our estimate lines; the
engine's only special cable is 3×6 mm² for the cooker. Two new columns: `cable_mm2`
(Numeric 3,1) and `panel_modules` (Integer) — the Studio shows them ("3×2.5 mm²", "12 modul").
Migration 1786000069: five enum values + two columns, additive.

Form plumbing: the request gets a `smeta_key` form field (the variant). Kinds with a fixed key or
none refuse a different key; ceiling kinds keep their fixed key.

## Estimate
New pickable keys (surfaces["smeta:<key>"]): the 9 electrical keys and the 13 `light:<type>`.
A pick replaces the cheapest product for that key in the device lines, the cable lines and the
light lines; with no pick, the cheapest approved product (seller or admin), else the norm — as today.

## Studio
- «Montaj» list: under each placed device group (single socket, double, …, panel) a
  «Do'kondan tanlang» `ShopPickList` for its key; at the end a cable list (`kabel`) and, when a
  cooker socket is placed, a 3×6 cable list (`kabel_kuch`). Nothing shows when no shop sells one.
- Light settings of the selected light: a `ShopPickList` for `light:<its type>`; the pick holds
  for every light of that type in the room (the estimate prices lights by type) — said in the title.
- `unitSize` shows a cable's "3×2.5 mm²" and a panel's module count.

## App
Ninth card «Elektr» → second sheet with five types → `AddElectricalScreen(kind)` with the kind's
variant chips, colour (socket, switch, light), cross-section chips (cable), module count (panel).
Edit from the list goes straight to the form. uz/ru/en via AppLocalizations.

## Left to the builder
Copy, icons, field order; bounds above are the calls.
