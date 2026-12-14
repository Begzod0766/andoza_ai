# Seller plinths and radiators (catalogue step 6) — design

2026-12-14. Owner's plan «hammasini ketma ketlikda boshla sub sessiyalarda»: shops upload every kind of
product the 3D Studio uses. Step 6: floor skirting (plintus), the trim/cornice profiles, radiators.
Product calls below were made by the implementing session (the coordinator delegated them); each says why.

## What exists

- Skirting: the Studio draws one of `SKIRTING_PROFILES` (`lib/trimProfiles.ts`) with a height/width the
  user sets (`designState.skirting = {id, heightMm, widthMm}`); the 3D board is one fixed colour. The
  estimate prices it from `catalog["plintus"]` — the cheapest approved product with smeta key
  `plintus` (admin seed rows, category `dekorativ`) — else the norm, approximate.
- Cornice: already a seller kind (`galtel`, step 3) and already listed under the cornice panel
  (`ShopPickList smetaKey="galtel"`). Not duplicated. Its 3D has no colour today.
- Radiators: `designState.radiators = [{id, wallId, positionMm, sections}]`, drawn by repeating one CC BY
  section GLB (`lib/radiator.ts`); the estimate prices sections × the norm «Radiator seksiyasi
  (bimetall)», plus a kit and fitting per radiator. **There is no radiator smeta key** — so this step adds
  one: `radiator`.

## Approaches considered

1. **Two seller kinds, each its own category, priced through the existing pick mechanism
   (`surfaces["smeta:<key>"]`)** — chosen. Same pattern as steps 3–5; the estimate, the shop list and
   moderation already understand it.
2. One shared «isitish/trim» category with a sub-type field — rejected: breaks «category = kind»
   everywhere (seller list, moderation, website form), as step 3 found.
3. Radiator priced as a cheapest stand-in like the plinth — rejected: a steel panel and a bimetal section
   are priced on different bases, and the type is the user's choice (same call as the stretch film).

## Backend

Migration `1786000071`: enum values `plintus`, `radiator`; columns `body_material String(16)`,
`sections Integer`, `heat_w Integer` (all nullable, additive; downgrade drops the columns).

| kind | unit | smeta_key | fields |
|---|---|---|---|
| `plintus` | dona | `plintus` (fixed) | body_material ∈ mdf, pvc, wood, aluminum, polyurethane (req.); height_mm 30–200 × width_mm (thickness) 10–40 (req., the Studio's skirting ranges, so the size reads true in 3D); length per piece m 0.5–4 (pack_qty, pack_unit m; a shop selling by the metre enters 1); colour, brand optional |
| `radiator` | dona | `radiator` (fixed, new) | body_material ∈ aluminum, bimetal, steel (req.); aluminium/bimetal: sections 1–40 (req.; the piece as sold — 1 = sold per section), no size; steel panel: width_mm 300–3000 × height_mm 200–1000 (req.), no sections; heat_w 50–10000 optional; colour, brand optional |

Photo optional for both (the Studio lists show text with a swatch). Admin approval like every kind.
Reviewed on approved rows: price, body_material, sizes, length, sections (colour/brand/heat stay approved).

Estimate:
- `plintus` and `radiator` join `PICKABLE_SMETA_KEYS`.
- Plinth: a pick prices the skirting line (any floor type) instead of the cheapest; no pick → cheapest
  approved → norm, as before. (The picks are now read before the floor lines.)
- Radiator, only when picked: a sectional product replaces the section line —
  «Radiator: <name>», all the room's sections × (price ÷ the product's sections), exact; a panel
  replaces it with «Radiator: <name>», one per radiator × price. Kit and fitting lines stay. No pick →
  the norm, as before.

## Studio

- Pol → Plintus: «Do'kondan tanlang» list (`smeta:plintus`) under the sliders. Picking a plinth sets the
  skirting's height/thickness to the product's (clamped to the slider ranges) and its colour
  (`designState.skirting.color`); the 3D board takes that colour. Clearing the pick drops the colour.
  Changing the profile or the sliders keeps the colour.
- Shift → Galtel: the existing list now also colours the 3D cornice (`designState.cornice.color`).
- Montaj → Isitish: «Do'kondagi radiatorlar» list (`smeta:radiator`) when the room has radiators.
  The pick's colour → `designState.radiatorColor`, tinting the sections. A steel panel pick also sets each
  radiator's sections to the panel's width (round(width ÷ 80 mm)), so the 3D radiator is as wide as the
  panel; a sectional pick leaves the sections (it is priced per section).
- `ShopPickList` shows «10 seksiya» / «800×500 mm» / «2.5 m · 80 mm» for these.

## App

Two cards, «Plintus» and «Radiator», not one «Plintus va radiator» card with a chooser: the sheet has 10
cards in 5 pairs, so two more keep the grid even (6 pairs), each card opens its form in one tap, and the
two products have nothing in common for a seller to look for under one name. One form screen
(`AddPlinthRadiatorScreen`, by kind), as plumbing does. uz/ru/en.

## Website

The web session adds the kinds to `materialKinds.ts` after this merges; here the types, field keys and
labels are added so such rows list and delete without breaking (note in the shared folder).

## Not in this step

Estimate-only materials (step 7). Panel radiator height in 3D (the section model keeps its 570 mm).
