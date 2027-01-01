"""Public API: compute_estimate and recompute_totals.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

from typing import TYPE_CHECKING

from app.services.smeta.constants import (
    BUILDING_PICKABLE_KEYS,
    ELECTRICAL_PICKABLE_KEYS,
    FINISH_STAND_IN_NOTE,
    _is_wall_surface_key,
    PAINT_FALLBACK_PRICE_PER_LITER_UZS,
    _picked_products,
    PLUMBING_PICKABLE_KEYS,
    stage_index,
    STAGE_SHPAKLOVKA,
    STAGE_SUVOQ,
)
from app.services.smeta.models import ComputedEstimate, ComputedLine
from app.services.smeta.helpers import _design_state, _finish_work_line, _float
from app.services.smeta.tile_areas import _tile_above_areas, _tile_wall_areas
from app.services.smeta.furniture import _assembly_work_lines, _furniture_lines, split_made_furniture
from app.services.smeta.wall_prep import (
    _grunt_line,
    _painted_wall_areas,
    _plaster_line,
    plaster_thickness_mm,
    _putty_line,
    _texture_wall_areas,
    _wallpaper_wall_m2,
)
from app.services.smeta.extra_works import _extra_work_lines
from app.services.smeta.tiles import (
    _backsplash_lines,
    _floor_tile_area_m2,
    _tile_work_lines,
    _wall_tile_lines,
    _waterproofing_lines,
)
from app.services.smeta.finishes import (
    _laminate_lines,
    _paint_only_line,
    _PaintMaterialLike,
    _shop_wallpaper_lines,
    _texture_line,
    _wallpaper_lines,
)
from app.services.smeta.floors import (
    _designed_floor_lines,
    _galtel_line,
    _galtel_work_line,
    _install_work_lines,
    _door_model_lines,
    _opening_product_lines,
    _tile_lines,
)
from app.services.smeta.plumbing_parts import _heated_floor_lines, _owned_work_lines
from app.services.smeta.plumbing import _plumbing_lines
from app.services.smeta.electrical import (
    _ceiling_finish_lines,
    _electrical_device_lines,
    _electrical_line,
    _fan_lines,
    _light_lines,
    _light_work_lines,
)
from app.services.smeta.ceiling import (
    _ceiling_construction_lines,
    _is_stretch_ceiling,
    _radiator_lines,
    _stretch_ceiling_lines,
)

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.norm import Norm
    from app.models.room import Room


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def recompute_totals(lines: list[ComputedLine]) -> ComputedEstimate:
    """Roll a (possibly post-processed) line list up into a full
    ComputedEstimate. Shared by compute_estimate's own return and by the
    router's async AI-price-backfill pass (app.services.smeta_ai) — that
    pass mutates a line's price in place after compute_estimate returns
    and needs the exact same totals formula re-applied, not a hand-rolled
    duplicate that could drift from it.
    """
    total_exact_uzs = sum(ln.subtotal_uzs for ln in lines if not ln.is_approximate)
    total_approx_uzs = sum(ln.subtotal_uzs for ln in lines if ln.is_approximate)
    total_uzs = total_exact_uzs + total_approx_uzs
    total_min = int(total_uzs * 0.9)
    # Wider band on the approximate portion — its price is a guess, so the
    # upper bound should reflect that it could run considerably higher.
    total_max = int((total_exact_uzs + total_approx_uzs * 1.3) * 1.1)
    # has_electrical: any electrical line at all (none with no point placed).
    # electrical_confirmed: one not flagged approximate.
    has_electrical = any(ln.category == "elektr" for ln in lines)
    electrical_confirmed = any(
        ln.category == "elektr" and not ln.is_approximate for ln in lines
    )

    return ComputedEstimate(
        lines=lines,
        total_exact_uzs=total_exact_uzs,
        total_approx_uzs=total_approx_uzs,
        total_uzs=total_uzs,
        total_min=total_min,
        total_max=total_max,
        has_electrical=has_electrical,
        electrical_confirmed=electrical_confirmed,
    )


def compute_estimate(
    room: "Room",
    materials_map: dict[str, "Material"],
    norms_map: dict[str, "Norm"],
    current_state: str | None = None,
    floor_state: str | None = None,
    ceiling_state: str | None = None,
    wiring_meters: float | None = None,
    catalog: "dict[str, Material] | None" = None,
) -> ComputedEstimate:
    """Compute a full smeta for *room*.

    Parameters
    ----------
    room:
        SQLAlchemy Room ORM instance with all area fields populated.
    materials_map:
        Mapping of ``str(material.id)`` to Material ORM objects.
        Should contain every material referenced by ``room.surfaces``.
    norms_map:
        Mapping of ``norm.material_key`` to Norm ORM objects.
    current_state:
        Construction-progress stage (see STAGE_ORDER). Callers should always
        pass the room's real RoomState (routers default to "xom" — raw
        shell — when a room has none yet). Prep stages already completed
        (suvoq / grunt+shpatlyovka) are skipped — this is the "delta"
        mechanic. Omitting it (``None``) is treated as "xom", the safest
        default: every prep line is included rather than silently skipped.
        See app.services.delta.compute_delta for the full
        current-vs-finished comparison built on top of this.
    floor_state / ceiling_state:
        Optional per-surface overrides. When a surface's stage is already
        "tayyor" (finished), its material line is skipped entirely — the
        surface already exists and needs no further material spend.
    wiring_meters:
        The cable run measured off the room's placed electrical layout
        (``room_electrical.wiring_meters``, a Numeric that arrives as
        Decimal). Callers must load it eagerly and pass it in — this
        function is sync and pure and never touches the DB. Omitting it
        falls back to the per-point average estimate.

    catalog:
        The shop products the estimate prices its own lines from, by ``smeta_key``
        ("suvoq", "grunt", "shpatlyovka", "plintus", "kabel", "gipsokarton", "profil",
        "led_lenta", "light:<type>"): the cheapest active product for each, see
        app.services.estimate_catalog; and, under furniture_catalog_key(id), the shop
        Furniture rows placed in the room (priced and named from the row), and under
        made_catalog_key(id) the pieces built in /mebel (see split_made_furniture). A line whose key is missing (or whose product
        does not say how much a pack holds) keeps the norm/constant price and its
        "taxminiy" flag, exactly as before.

    Returns
    -------
    ComputedEstimate
        All line items and rolled-up totals.  No DB writes.
    """
    surfaces: dict[str, str] = room.surfaces or {}
    # The building materials the user picked in the studio (2026-12-14, seller step 7) price their keys
    # everywhere the estimate uses them, in place of the cheapest.
    catalog = {**(catalog or {}), **{k: v for k, v in _picked_products(surfaces, materials_map).items()
                                     if k in BUILDING_PICKABLE_KEYS}}
    room, made = split_made_furniture(room, catalog)
    lines: list[ComputedLine] = []

    # Identify wall vs floor surfaces
    wall_mids = {
        v for k, v in surfaces.items()
        if _is_wall_surface_key(k) and v
    }
    floor_mid: str | None = surfaces.get("floor")

    wall_materials: list = [
        materials_map[mid] for mid in wall_mids if mid in materials_map
    ]
    wall_categories: set[str] = {m.category for m in wall_materials}

    # Wall surfaces map: wall_key -> material_id (includes 'ALL' key)
    wall_surfaces_map: dict[str, str] = {
        k: v for k, v in surfaces.items()
        if _is_wall_surface_key(k) and v
    }

    wall_coverings_state: dict = _design_state(room).get("wallCoverings", {})
    has_any_oboy = any(
        isinstance(c, dict) and c.get("kind") == "oboy"
        for c in wall_coverings_state.values()
    )
    # Mirrors has_any_oboy: a painted wall recorded only in wallCoverings
    # (the normal studio flow — see DesignPanel's paint picker) must trigger
    # prep and the paint finish line even when `surfaces` never resolved to
    # a real boyoq Material at all. Before this, "boyoq" in wall_categories
    # was the ONLY paint gate — derived solely from `surfaces` — so a room
    # painted through the studio's actual paint picker got no prep and no
    # paint line whatsoever, because nothing in that flow ever wrote to
    # `surfaces`.
    has_any_paint = any(
        isinstance(c, dict) and c.get("kind") == "paint"
        for c in wall_coverings_state.values()
    ) or bool(_tile_above_areas(room))
    # Same reasoning again for a custom-uploaded photo wallpaper ("texture"
    # kind) — it needs plaster/primer/putty under it exactly like oboy does,
    # even though its finish line itself can't be priced deterministically
    # (see _texture_line below).
    has_any_texture = any(
        isinstance(c, dict) and c.get("kind") == "texture"
        for c in wall_coverings_state.values()
    )
    needs_wall_prep = bool(wall_categories) or has_any_oboy or has_any_paint or has_any_texture

    # Demolition, screed and debris the client chose in the studio (2026-12-06), first in the order
    # work is done and whatever the stage.
    lines.extend(_extra_work_lines(room, catalog))

    # ------------------------------------------------------------------ #
    # 0. Wall prep (suvoq → shpaklovka) — delta-gated, computed ONCE      #
    #    regardless of whether the finish is paint or wallpaper, so       #
    #    mixed-finish rooms never double-count prep material.             #
    # ------------------------------------------------------------------ #
    # The plaster chosen in the Suvoq stage (a layer, or the shop product): a line of its own
    # even before any wall finish is picked (phone QA 2026-12 K11). Primer and putty still
    # come with a finish only.
    plaster_mm = plaster_thickness_mm(room)
    plaster_pick = _picked_products(surfaces, materials_map).get("suvoq")
    plaster_chosen = plaster_mm is not None or plaster_pick is not None
    if (needs_wall_prep or plaster_chosen) and _float(room.net_wall_area) > 0:
        idx = stage_index(current_state)
        net_wall = _float(room.net_wall_area)
        if idx < stage_index(STAGE_SUVOQ):
            lines.append(_plaster_line(room, norms_map, plaster_pick or catalog.get("suvoq"), plaster_mm))
            lines.append(_finish_work_line("Ish: devorni suvoqlash", net_wall, "m²", "work_plaster_m2_uzs", "suvoq"))
        if needs_wall_prep and idx < stage_index(STAGE_SHPAKLOVKA):
            lines.append(_grunt_line(room, norms_map, catalog.get("grunt")))
            lines.append(_finish_work_line("Ish: devorni gruntlash", net_wall, "m²", "work_primer_m2_uzs", "grunt"))
            tiled_m2 = sum(a for _, a in _tile_wall_areas(room))
            putty = _putty_line(room, norms_map, catalog.get("shpatlyovka"), tiled_m2)
            if putty is not None:
                lines.append(putty)
                lines.append(_finish_work_line(
                    "Ish: devorni shpatlyovkalash", net_wall - tiled_m2, "m²", "work_putty_m2_uzs", "shpatlyovka",
                ))

    # ------------------------------------------------------------------ #
    # 1. Paint (boyoq) finish — triggered by EITHER a resolved boyoq       #
    #    Material in `surfaces` OR a "paint" kind recorded in the studio's #
    #    wallCoverings state (the normal flow — see has_any_paint above).  #
    #    A group that resolves no boyoq material at all (neither its own  #
    #    nor a same-room fallback) still gets a line, flagged approximate #
    #    at a hardcoded per-litre price — never silently dropped.         #
    # ------------------------------------------------------------------ #
    if has_any_paint or "boyoq" in wall_categories:
        boyoq_materials_in_room = [m for m in wall_materials if m.category == "boyoq"]
        fallback_boyoq_mat = boyoq_materials_in_room[0] if boyoq_materials_in_room else None
        boyoq_norm = norms_map.get("boyoq")
        painted_m2 = 0.0
        for mat_id, area, wall_ids in _painted_wall_areas(room, wall_surfaces_map, materials_map):
            if area <= 0:
                continue
            painted_m2 += area
            material = materials_map.get(mat_id) if mat_id else None
            if material is not None and material.category == "boyoq":
                lines.append(_paint_only_line(material, boyoq_norm, area, wall_ids))
            elif fallback_boyoq_mat is not None:
                lines.append(_paint_only_line(fallback_boyoq_mat, boyoq_norm, area, wall_ids))
            elif catalog.get("finish:boyoq") is not None:
                lines.append(_paint_only_line(
                    catalog["finish:boyoq"], boyoq_norm, area, wall_ids,
                    is_approximate=True, warning=FINISH_STAND_IN_NOTE,
                ))
            else:
                stand_in = _PaintMaterialLike(
                    "Bo'yoq (material tanlanmagan)", PAINT_FALLBACK_PRICE_PER_LITER_UZS,
                )
                lines.append(_paint_only_line(
                    stand_in, boyoq_norm, area, wall_ids,
                    is_approximate=True,
                        warning=(
                            "Material tanlanmagan — taxminiy narx ishlatildi. "
                            "Devor uchun bo'yoq tanlang."
                        ),
                    ))
        # The painter's work over every painted wall at once (the ceiling's is its own line).
        lines.append(_finish_work_line("Ish: devorni bo'yash", painted_m2, "m²", "work_wall_paint_m2_uzs", "boyoq"))

    # ------------------------------------------------------------------ #
    # 2. Wallpaper (oboy) finish — per-wall from design state             #
    # ------------------------------------------------------------------ #
    if has_any_oboy:
        oboy_norm = norms_map.get("oboy")
        lines.extend(_wallpaper_lines(
            room, wall_surfaces_map, materials_map, oboy_norm, norms_map, catalog.get("finish:oboy"),
        ))

    # ------------------------------------------------------------------ #
    # 2b. Custom photo wallpaper ("texture") — no catalog price exists;   #
    #     always emitted needing an AI price (see recompute_totals /      #
    #     app.services.smeta_ai for how the router backfills it).         #
    # ------------------------------------------------------------------ #
    # A kitchen backsplash (spec 2026-11-14): its own lines; a tiled wall it covers is not tiled twice.
    splash_lines, splash_tile_m2, splash_cover = _backsplash_lines(room, catalog or {})
    tiled = [(wall, max(0.0, area - splash_cover.get(wall, 0.0))) for wall, area in _tile_wall_areas(room)]
    wall_tile_m2 = sum(area for _, area in tiled)
    if has_any_texture:
        # A shop's wallpaper from the library is priced by the roll; a user's own photo
        # has no price and keeps the AI-priced placeholder.
        shop_lines, priced_urls = _shop_wallpaper_lines(room, catalog)
        lines.extend(shop_lines)
        for url, area, wall_ids in _texture_wall_areas(room):
            if area <= 0 or url in priced_urls:
                continue
            lines.append(_texture_line(url, area, wall_ids))
        # Wall tile is a texture to the studio, but it is bought by the square metre.
        if wall_tile_m2 > 0:
            lines.extend(_wall_tile_lines(room, tiled, catalog, materials_map))

    # Hanging the wallpaper, a shop's roll or the user's own print alike (2026-12-05).
    lines.append(_finish_work_line("Ish: oboy yopishtirish", _wallpaper_wall_m2(room), "m²", "work_wallpaper_m2_uzs", "oboy"))

    # ------------------------------------------------------------------ #
    # 3. Floor covering — skipped entirely when floor_state is finished   #
    # ------------------------------------------------------------------ #
    floor_already_done = floor_state == "tayyor"
    floor_mat = materials_map.get(floor_mid) if floor_mid else None
    # The shop products the user picked in the studio for the estimate's own lines; a plinth pick
    # (2026-12-14) prices the skirting in place of the cheapest one.
    picked = _picked_products(surfaces, materials_map)
    plinth = picked.get("plintus") or catalog.get("plintus")
    if floor_mat is None and not floor_already_done:
        lines.extend(_designed_floor_lines(room, norms_map, {**catalog, "plintus": plinth} if plinth else catalog))
    if floor_mat is not None and not floor_already_done:
        if floor_mat.category in ("laminat", "parket"):
            laminat_norm = norms_map.get("laminat") or norms_map.get("parket")
            if _float(room.floor_area) > 0:
                lines.extend(_laminate_lines(room, floor_mat, laminat_norm, norms_map, plinth))
        elif floor_mat.category == "plitka":
            if _float(room.floor_area) > 0:
                lines.extend(_tile_lines(room, floor_mat, norms_map, plinth))

    # 3a. Tile work: adhesive, grout and laying, for the floor and wall tile together.
    lines.extend(splash_lines)
    lines.extend(_tile_work_lines(_floor_tile_area_m2(room, floor_mat, floor_already_done), wall_tile_m2, catalog, splash_tile_m2))
    # 3a'. A bathroom is waterproofed whatever it is finished in.
    lines.extend(_waterproofing_lines(room, catalog, floor_already_done))
    # 3a''. An electric heated floor under the tile, when ticked (2026-11-18).
    lines.extend(_heated_floor_lines(room, catalog or {}, floor_already_done))

    # ------------------------------------------------------------------ #
    # 3b. Ceiling construction — skipped entirely when ceiling_state is   #
    #     finished, same reasoning as floor_already_done above.           #
    # ------------------------------------------------------------------ #
    ceiling_catalog = {**catalog, **picked}
    ceiling_already_done = ceiling_state == "tayyor"
    if not ceiling_already_done and _is_stretch_ceiling(room):
        # A stretch ceiling is the ceiling's finish: no board, primer or paint under it (part D).
        lines.extend(_stretch_ceiling_lines(room, picked.get("natyajnoy")))
    elif not ceiling_already_done:
        lines.extend(_ceiling_construction_lines(room, norms_map, ceiling_catalog, set(picked)))
        lines.extend(_ceiling_finish_lines(room, norms_map, ceiling_catalog, ceiling_state))

    # The cornice the studio draws (a choice of its own, made by the user or a ready-made
    # style), so it is listed whatever stage the ceiling itself is at.
    galtel = _galtel_line(room, ceiling_catalog.get("galtel"))
    if galtel is not None:
        lines.append(galtel)
        lines.append(_galtel_work_line(room))
    # 3c. The shop doors and windows picked for the openings (2026-12-14) and fitting the room's
    # doors and windows (2026-12-05), whatever the stage.
    lines.extend(_opening_product_lines(room, materials_map))
    lines.extend(_door_model_lines(room, catalog))
    lines.extend(_install_work_lines(room))

    # ------------------------------------------------------------------ #
    # 4. Furniture ("jihoz") — every distinct item the user has placed     #
    # ------------------------------------------------------------------ #
    furniture = _furniture_lines(room, catalog)
    lines.extend(furniture)
    lines.extend(made)
    lines.extend(_assembly_work_lines(room, catalog, furniture))
    # A towel rail the user picked from a shop (2026-11-15), and every other plumbing part (2026-12-14),
    # prices its line in place of the cheapest.
    plumbing_picks = {k: v for k, v in picked.items() if k in PLUMBING_PICKABLE_KEYS}
    lines.extend(_plumbing_lines(room, {**catalog, **plumbing_picks}))
    lines.extend(_owned_work_lines(room, catalog))
    # 4a. Heating radiators placed in the studio (part D, 2026-12-06), in any room.
    lines.extend(_radiator_lines(room, picked.get("radiator")))

    # ------------------------------------------------------------------ #
    # 4b. Light fixtures — the purchase price of each placed light. Separate #
    #     from the electrical line below, which only prices the wiring.    #
    # ------------------------------------------------------------------ #
    # The electrical products the user picked in the studio (2026-12-14) price their lines in
    # place of the cheapest: lights by type here, the cable and the wall devices below.
    elec_catalog = {**catalog, **{k: v for k, v in picked.items() if k in ELECTRICAL_PICKABLE_KEYS}}
    lines.extend(_light_lines(room, elec_catalog))
    lines.extend(_light_work_lines(room, catalog))
    # 4b'. A bathroom's extractor fan, with the electrics but not of the wiring plan.
    lines.extend(_fan_lines(room, catalog, norms_map))

    # ------------------------------------------------------------------ #
    # 5. Electrical — measured cable run when the room has a placed plan,  #
    #    otherwise actual point counts from state, otherwise a guess.      #
    # ------------------------------------------------------------------ #
    elec_line = _electrical_line(room, norms_map, wiring_meters, elec_catalog.get("kabel"))
    if elec_line is not None:
        lines.append(elec_line)
        # 5a. The electrician's chase for that cable and the laying of it, by the same metres and
        #     as approximate as the cable itself.
        for label, key in (("Ish: shtroba (elektr kabeli)", "electrics.work_chase_m_uzs"),
                           ("Ish: kabel yotqizish", "electrics.work_cable_m_uzs")):
            lines.append(_finish_work_line(label, elec_line.qty, "m", key, "elektr",
                                           is_approximate=elec_line.is_approximate, file="bathroom_extras"))
    # 5b. The devices on those points, and the work of fitting them.
    lines.extend(_electrical_device_lines(room, elec_catalog))

    lines = [ln for ln in lines if ln is not None]  # a work line with nothing to work
        # Totals — total_uzs is the FULL expected spend (exact + approximate).
    # Silently dropping approximate lines here used to understate the total
    # and (via app.services.delta) could zero out delta_savings_uzs whenever
    # the only difference between two stages was an approximately-priced
    # prep line with no matching Norm row.
    return recompute_totals(lines)
