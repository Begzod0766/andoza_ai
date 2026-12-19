# Seller doors and windows — design (catalogue step 2, 2026-12-14)

Owner's plan «hammasini ketma ketlikda boshla sub sessiyalarda», step 2 of 7: shops upload doors
(«Eshik») and windows («Deraza»); the Studio offers them on a door or window opening and the
estimate prices the one picked. Step 1 (paint, #561) built `app/services/seller_kinds.py`; this
adds two entries to it.

## What exists today

- The estimate prices only the fitting work: «Ish: eshik o'rnatish» per door and «Ish: deraza
  o'rnatish» per m² of window (`smeta._install_work_lines`). There is no product line for the
  door or the window itself, and no smeta key for one (`smeta_keys.KEY_PACK_UNIT`).
- The Studio draws doors from built-in panel styles (`doorStyles.ts`) and windows from sash
  layouts (`windowStyles.ts`). A door also has a kind (`doorKinds.ts`: opening, hinged,
  double_hinged, sliding, double_sliding).
- `materials` has the `eshik` and `deraza` categories (demo seed rows), read by nothing.

## Decisions (made here, with why)

1. **Fields.** Both kinds: photo (required — it is what the Studio draws), price per piece
   (`unit = dona`), width × height in mm (required — the Studio matches openings by it), colour
   (optional `color_hex`), brand (optional).
   - Door: `door_kind` hinged | double_hinged | sliding | double_sliding (the Studio's own words,
     minus `opening`, which has no leaf to sell) and `door_use` ichki | kirish (interior vs.
     entrance — a different product and price class).
   - Window: `window_opening` fixed | casement | tilt_turn | sliding (opening scheme),
     `frame_material` pvc | aluminum | wood, `glazing` 1 | 2 | 3 (panes).
   - Sizes: door 300–3000 × 1500–3000 mm, window 300–3000 × 300–3000 mm.
   New nullable columns with CHECKs, one migration.
2. **No fixed smeta key, no stand-in price.** A door is picked by hand per opening, like paint
   or tile, so `smeta_key` stays None. Unlike paint there is no median fallback: an opening
   without a shop pick gets no product line, exactly as today. A median door on every unpicked
   opening would change every existing estimate with a guessed price.
3. **Estimate line.** Each opening may carry `shop_material_id`. The routers load those rows
   with the surfaces' (`picked_product_ids`). Per approved product: «Eshik: <name>» /
   «Deraza: <name>», qty = number of openings that picked it, unit dona, at the shop's price.
   A door product prices only a door; a window product a window or a balcony door (a glazed
   unit). Wrong category, not approved, or not `dona` → no line.
4. **Fit.** The Studio lists approved products whose width and height are each within ±100 mm
   of the opening's. Shop doors are standard sizes and an opening drawn by hand is rarely exact;
   100 mm is one standard step (700 → 800). Rows with no size (admin/demo rows) are not listed.
   The current pick stays listed (and priced) even if the opening is resized out of the range.
5. **Look.** Picking a door lays its photo on both faces of the existing leaf (the panel
   mouldings are hidden — the photo has its own); size, hinge, swing, kind stay the opening's.
   Picking a window lays its photo on a plane filling the sash area in place of the procedural
   sashes; frame lining and sill stay. «Olib tashlash» clears the pick; choosing a built-in
   style from the ring also clears it (the store's `updateElement`), so the two never mix.
   The element keeps `shop_material_id` and `shop_photo_url` (the photo is drawn on load with no
   extra request, like a floor's `textureUrl`).
6. **Review.** Admin approval as every seller material: pending until approved; an edit of an
   approved row's price, size, kind or scheme sends it back. Photo of an approved row cannot be
   swapped (as before).
7. **App.** Two more cards in «Nima qo'shasiz?» («Eshik», «Deraza»), one form screen for both
   (`add_opening_screen.dart`), as the tile/board screen serves two kinds. uz/ru/en.
8. **Website.** The admin moderation queue shows the new fields. The website seller form
   (#562) is the web session's; if it lists rows by category it must not break on the new
   ones — checked and noted in the PR.

## Not in this step

- A 3D model of the product; per-m² custom windows; a door's frame/casing as a separate item.
- Resizing the opening to the product's size on pick.
- Old app builds (1.0.9) parse an unknown category as tile: a door added from a newer app or
  the website shows in an old app's list as a tile; an edit there is refused by the server
  (family change), so nothing is corrupted.
