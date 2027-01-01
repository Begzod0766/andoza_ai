"""Pure deterministic smeta (estimate) calculation engine.

All monetary arithmetic is done in tiyin (UZS × 100) to avoid floating-point
rounding errors.  The public surface is a single function:

    compute_estimate(room, materials_map, norms_map) -> ComputedEstimate

No database access, no I/O — call it from within a router after loading the
required ORM objects.

Delta mechanic
---------------
``compute_estimate`` accepts optional ``current_state`` / ``floor_state`` /
``ceiling_state`` parameters (construction-progress stage, see
``STAGE_ORDER`` below). Every caller is expected to pass the room's real
``RoomState`` (routers load it and default to "xom" when the room has none
yet — see ``app.routers.estimate`` and ``app.routers.room_state``).  When
omitted (``None``), ``stage_index()`` treats it as "xom" (raw shell) — the
safest default, since it includes every prep line rather than silently
skipping one.

Prep lines whose stage is already behind the room's current progress are
skipped — this is the core of the "delta" mechanic implemented in
``app.services.delta``.  The paint/wallpaper finish line itself is never
skipped: choosing a finish is the whole point of the tool, independent of
how far the room's substrate prep has progressed.

The engine is split into the modules below (2026-12-20, a refactor with no change to the
code); this package re-exports every name they define, so ``from app.services.smeta import X``
keeps working for any X the single smeta.py used to have. Each module imports only from the
ones above it:

    catalog_prices   furniture and light fallback prices
    constants        pack sizes, fallback prices, waste factors, pickable keys, stages
    models           ComputedLine, ComputedEstimate
    helpers          numbers, room geometry, line building, shop product of a line
    tile_areas       which walls are tiled and the areas a tile band covers
    furniture        furniture, kitchen set, assembly work; fixture roles
    wall_prep        plaster, primer, putty; painted / texture / wallpaper wall areas
    extra_works      demolition, screed, debris
    tiles            wall and floor tile, backsplash, waterproofing
    finishes         wallpaper, texture, paint, laminate, skirting
    floors           designed floors, galtel, door/window installation, tile floors
    plumbing_parts   plumbing prices, rails, safety, heated floor, collectors, parts
    plumbing         the plumbing line items
    electrical       vent fan, lights, electrical devices, cable run, ceiling finish
    ceiling          stretch ceiling, radiators, ceiling construction
    estimate         compute_estimate, recompute_totals
"""
from app.services.smeta.catalog_prices import (  # noqa: F401
    DEFAULT_LIGHT_TYPE,
    FURNITURE_CATALOG_PRICES_UZS,
    FURNITURE_FALLBACK_BY_NAME,
    FURNITURE_FALLBACK_BY_ROLE,
    furniture_fallback_price,
    FURNITURE_FALLBACK_PRICE_UZS,
    _furniture_role,
    LIGHT_CATALOG_PRICES_UZS,
    LIGHT_FALLBACK_PRICE_UZS,
    LIGHT_TYPE_NAMES,
)
from app.services.smeta.constants import (  # noqa: F401
    APPROXIMATE_NORM_NOTE,
    BUILDING_PICKABLE_KEYS,
    DOOR_WIDTH_DEFAULT_M,
    DRYWALL_SHEET_M2,
    DRYWALL_SHEET_PRICE_UZS,
    DRYWALL_WASTE,
    ELEC_AVG_RUN_M,
    ELEC_CABLE_PRICE_UZS,
    ELEC_SLACK,
    ELECTRICAL_PICKABLE_KEYS,
    EXTRAS_NORM_NOTE,
    FAN_CABLE_NOTE,
    FINISH_STAND_IN_NOTE,
    FULL_DROP_CEILING_DESIGNS,
    GALTEL_PIECE_M,
    GALTEL_PIECE_PRICE_UZS,
    _is_wall_surface_key,
    LAMINAT_WASTE_DEFAULT,
    LED_STRIP_PRICE_PER_M_UZS,
    NON_WALL_SURFACE_KEYS,
    PACK_M2,
    PAINT_FALLBACK_PRICE_PER_LITER_UZS,
    _PER_PACK_UNITS,
    PICKABLE_SMETA_KEYS,
    PICKED_PRODUCT_PREFIX,
    _picked_products,
    PLASTER_BAG_KG,
    PLASTER_BAG_PRICE_UZS,
    PLASTER_NORM_LAYER_MM,
    PLASTER_RATE_KG_M2,
    PLINTH_PIECE_M,
    PLINTH_PIECE_PRICE_UZS,
    PLUMBING_PICKABLE_KEYS,
    PRIMER_BAG_KG,
    PRIMER_BAG_PRICE_UZS,
    PRIMER_RATE_KG_M2,
    PROFILE_PRICE_PER_M_UZS,
    PUTTY_BAG_KG,
    PUTTY_BAG_PRICE_UZS,
    PUTTY_RATE_KG_M2,
    RING_ONLY_CEILING_DESIGNS,
    ROLL_AREA_M2,
    ROLL_LENGTH_M,
    ROLL_WIDTH_M,
    stage_index,
    STAGE_ORDER,
    STAGE_SHPAKLOVKA,
    STAGE_SUVOQ,
    TILE_NORM_NOTE,
    TILE_WASTE,
    WALL_TILE_NORM_NOTE,
    WASTE_FACTORS,
)
from app.services.smeta.models import (  # noqa: F401
    ComputedEstimate,
    ComputedLine,
)
from app.services.smeta.helpers import (  # noqa: F401
    _design_state,
    _door_widths_m,
    _finish_work_line,
    _float,
    _floor_covering_area_m2,
    _is_bathroom,
    _is_kitchen,
    load_finish_work_norms,
    _make_line,
    _named,
    _OPENING_GAP_MM,
    _pack_of,
    _plumbing_geometry,
    _price_per,
    _qty_text,
    _resolve_element_positions,
    _riser_footprint_m2,
    _round2,
    _shop,
    _SOLD_BY_PACK_UNITS,
    _source,
    _tile_boxes,
    _store_name,
    _to_metres,
)
from app.services.smeta.tile_areas import (  # noqa: F401
    _band_opening_m2,
    _is_tile,
    _opening_span_m,
    _tile_above_areas,
    _tile_band_m,
    TILE_BAND_MIN_M,
    _tile_wall_areas,
    _tiled_walls,
)
from app.services.smeta.furniture import (  # noqa: F401
    ASSEMBLED_FURNITURE_ROLES,
    _assembly_work_lines,
    _BATH_OWN_GLASS,
    FIXTURE_PART_LABELS,
    FIXTURE_PART_WORDS,
    FIXTURE_PARTS,
    _fixture_role,
    FIXTURE_WORK_NAMES,
    furniture_catalog_key,
    _furniture_lines,
    _kitchen_set_line,
    made_catalog_key,
    _made_line,
    MADE_PRICE_MISSING,
    MADE_PRICE_PARTIAL,
    _OWN_GLASS,
    _OWN_MIXER,
    PIPE_LABELS,
    PLUMBING_NORM_WARNING,
    PLUMBING_RESERVE,
    PLUMBING_ROLES,
    _RoomWithoutMade,
    split_made_furniture,
    _WALL_HUNG,
    _work_names,
)
from app.services.smeta.wall_prep import (  # noqa: F401
    _backsplash_over_paint,
    _bag_from_shop,
    _consumption,
    _grunt_line,
    _painted_wall_areas,
    _plaster_line,
    plaster_thickness_mm,
    _primer_from_shop,
    _putty_line,
    _texture_wall_areas,
    _wallpaper_wall_m2,
)
from app.services.smeta.extra_works import (  # noqa: F401
    _extra_work_lines,
    _FLOOR_STRIP,
    _screed_mix_line,
    SCREED_MM_MAX,
    SCREED_MM_MIN,
    screed_thickness_mm,
    _strip_band_m,
    _WALL_STRIP,
    _wall_strip_areas,
)
from app.services.smeta.tiles import (  # noqa: F401
    _backsplash_lines,
    _covering_tile_size,
    _floor_tile_area_m2,
    _floor_tile_size,
    _GONE,
    opening_product_ids,
    _openings,
    _packed_line,
    picked_product_ids,
    _surface_key,
    _tile_stand_in,
    _tile_work_lines,
    _uuid_text,
    _wall_tile_line,
    _wall_tile_lines,
    _wall_tile_product,
    wall_tile_product_ids,
    _WALL_TILE_URL_SIZE,
    WallpaperRoll,
    _waterproofing_lines,
    _wet_fixtures,
    _WET_FOOTPRINT_CM,
)
from app.services.smeta.finishes import (  # noqa: F401
    _laminate_lines,
    _PAINT_CAN,
    paint_can,
    _paint_can_l,
    _paint_litres,
    _paint_only_line,
    _PaintMaterialLike,
    _plinth_line,
    _shop_wallpaper,
    _shop_wallpaper_lines,
    _skirting_lines,
    _texture_line,
    wallpaper_catalog_key,
    _wallpaper_lines,
)
from app.services.smeta.floors import (  # noqa: F401
    BOARD_FLOOR_KEY,
    _designed_floor_lines,
    _DESIGNED_FLOORS,
    _galtel_line,
    _galtel_work_line,
    _install_work_lines,
    _norm_floor_tile_line,
    _OPENING_PRODUCT,
    _opening_product_lines,
    PARQUET_AVG_LABEL,
    _tile_lines,
    _WINDOW_LIKE,
)
from app.services.smeta.plumbing_parts import (  # noqa: F401
    _chase_lines,
    _collector_lines,
    _demolition_lines,
    _electric_rail_lines,
    _fixed_footprint_m2,
    _FIXED_ON_FLOOR,
    _fixture_part_lines,
    _frame_box_lines,
    _heated_floor_lines,
    _owned_fixture_removal_lines,
    _owned_plumbing_removals,
    _owned_work_lines,
    _part_kind,
    _piece_line,
    plumbing_prices,
    _rail_lines,
    _safety_lines,
    _screen_lines,
    _shower_slope_lines,
    _shower_zones,
    _SOCKET_LABELS,
    _washer_socket_lines,
    _water_heater_lines,
    _water_inlet_lines,
    WATER_INLET_PARTS,
)
from app.services.smeta.plumbing import (  # noqa: F401
    _derived_points,
    _fitting_formula,
    PLUMBING_FITTING_LABELS,
    PLUMBING_FITTINGS_WARNING,
    _plumbing_lines,
    _saved_riser,
)
from app.services.smeta.electrical import (  # noqa: F401
    _ceiling_finish_lines,
    _electrical_device_lines,
    _ELECTRICAL_DEVICES,
    _electrical_line,
    _fan_line,
    _fan_lines,
    fan_size,
    _LAMP_WORK_GROUP,
    _light_lines,
    _LIGHT_WORK_GROUP,
    _LIGHT_WORK_LABELS,
    _light_work_lines,
    _NOT_FITTED_LIGHTS,
)
from app.services.smeta.ceiling import (  # noqa: F401
    _ceiling_construction_lines,
    _ceiling_light_count,
    _is_stretch_ceiling,
    _NO_CEILING_HOLE_LIGHTS,
    _picked_radiator_line,
    _radiator_lines,
    RADIATOR_MAX_SECTIONS,
    STRETCH_CEILING_DESIGN,
    _stretch_ceiling_lines,
    _stretch_finish,
    STRETCH_FINISH_LABELS,
    STRETCH_NOTE,
    valid_radiators,
)
from app.services.smeta.estimate import (  # noqa: F401
    compute_estimate,
    recompute_totals,
)
