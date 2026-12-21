"""Enforce explicit furnishing requests after vision matching and variant substitutions."""
from __future__ import annotations

import re
from types import SimpleNamespace

from app.services.ai_designer import (
    ONE_PER_ROOM, ROLE_NAMES_UZ, _fit_budget, budget_in_prompt, display_name, fits_room_by_category, furniture_budget, infer_role,
)
from app.services.ai_design_shop import Wanted, closest, floor_entry
from app.services.ai_design_text import describe_plan
from app.services.product_description import color_name, match_distance

# Check the product itself: vision sometimes labels a second coffee table "decor" or a hall mirror "TV".
_ROLE = {
    "sofa": r"\b(?:divan|sofa|couch|диван)",
    "coffee_table": r"(?:jurnal|kofe|coffee|журнальн\w*|кофейн\w*)\s*(?:stol|table|стол)",
    "tv_unit": r"\b(?:televizor|tv\b|тв\b|телевизор)",
    "rug": r"\b(?:gilam|rug\b|carpet|ков[её]р)",
    "desk": r"\b(?:ish (?:stol|joy)|yozuv stol|desk|workstation|рабоч\w* (?:мест|стол)|письменн\w* стол)",
    "bed": r"\b(?:karavot|krovat|bed\b|кроват)",
}
_HALL = re.compile(r"yo.?lak mebel|dahliz mebel|прихож|hallway", re.I)
_BOOTH = re.compile(r"\bpw[ -]?sofa\b|baland yonli|work booth|privacy booth|akustik kabina", re.I)
_THREE = re.compile(r"\b(?:uch|3|three|тр[её]х)[ -]*(?:kishilik|o.?rinli|seat|мест)", re.I)
_SMALL = re.compile(r"\b(?:bir|ikki|1|2|two|двух)[ -]*(?:kishilik|o.?rinli|seat|мест)", re.I)
_FLOORS = {"laminat": r"\b(?:laminat|ламинат)", "parket": r"\b(?:parket|parquet|паркет)",
           "plitka": r"\b(?:plitka|kafel|tiles?\b|плитк)"}


def _requests(prompt: str) -> tuple[set[str], set[str]]:
    wanted, banned = set(), set()
    for clause in re.split(r"[.,;!?\n]", prompt.lower()):
        negative = re.search(r"qo.?yma|qo.?shma|kerak emas|bo.?lmasin|olib tashla|ishlatma", clause)
        for role, pattern in _ROLE.items():
            match = re.search(pattern, clause)
            if not match:
                continue
            before, after = clause[:match.start()], clause[match.end():]
            if negative or re.search(r"\b(no|without|без|не ставь)\s+(?:a |an )?$", before) or re.match(r"\w*?siz\b", after):
                banned.add(role)
            else:
                wanted.add(role)
    if "desk" in banned:
        banned.add("desk_chair")
    return wanted - banned, banned


def _role(item: dict) -> str:
    name = item.get("name_uz") or ""
    if _HALL.search(name):
        return "hall"
    for role in ("desk", "coffee_table", "tv_unit", "rug"):
        if re.search(_ROLE[role], name, re.I):
            return role
    return infer_role(item.get("category"), name)


def align_furniture(plan: dict, prompt: str, room: dict, furniture: list[dict], budget: int | None = None) -> None:
    if room.get("room_type") != "mehmonxona" or not furniture:
        return
    wanted, banned = _requests(prompt)
    banned.add("hall")
    if "bed" not in wanted:
        banned.add("bed")
    fixed = set(room.get("owned_roles") or [])
    required = (wanted & {"sofa", "tv_unit", "coffee_table", "rug"}) - fixed
    if budget is None:
        budget = budget_in_prompt(prompt)
    pool = {str(f["id"]): f for f in furniture}
    max_width = 100 * max((w["length"] for w in room.get("walls", []) if not w.get("openings") and w.get("length")),
                          default=max(room.get("width") or 4, room.get("depth") or 3))
    selected: dict[str, list[dict]] = {}
    for piece in plan.get("furniture") or []:
        item = pool.get(str(piece.get("id")))
        if not item:
            continue
        actual = _role(item)
        if _BOOTH.search(item.get("name_uz") or "") and not _BOOTH.search(prompt):
            if "sofa" not in fixed and "sofa" not in banned:
                required.add("sofa")
            continue
        role = actual if actual in _ROLE or actual == "hall" else piece.get("role") or actual
        if role in required and actual != role:
            continue
        if role == "sofa" and role not in fixed and role not in banned:
            required.add(role)
        if role in banned or actual in banned or (role in ONE_PER_ROOM and role in fixed):
            continue
        if role in selected and role in (*ONE_PER_ROOM, "rug"):
            continue
        selected.setdefault(role, []).append({**piece, "role": role})

    # Prefer an exact catalog role over a generated label. Treat width as a proxy
    # only when the seller didn't specify capacity. Dimensions in this catalog are cm.
    for role in ("sofa", "tv_unit", "coffee_table", "rug"):
        if role not in required:
            continue
        current = selected.get(role, [{}])[0]
        options = [f for f in furniture if f.get("room_type") in (None, "mehmonxona")
                   and fits_room_by_category(f, "mehmonxona") and _role(f) == role
                   and (not _BOOTH.search(f["name_uz"]) or _BOOTH.search(prompt))
                   and (budget is None or 0 < (f.get("price_uzs") or 0) <= budget)
                   and (f.get("footprint_w") or 0) <= max_width]
        if role == "sofa" and _THREE.search(prompt):
            options = [f for f in options if not _SMALL.search(f["name_uz"])
                       and (_THREE.search(f["name_uz"]) or 190 <= (f.get("footprint_w") or 0) <= 300)]
        if not options:
            selected.pop(role, None)
            plan.setdefault("warnings", []).append(f"Mos mahsulot topilmadi: {ROLE_NAMES_UZ[role]}")
            continue
        want = current.get("want_color")
        beige_sofa = role == "sofa" and re.search(r"(?:bej|beige|беж\w*)\s+(?:divan|sofa|диван)", prompt, re.I)
        if beige_sofa:
            want = "#dccbb4"

        def rank(item):
            w = item.get("footprint_w") or 0
            colors = item.get("colors") or []
            # The third swatch may only be a small cushion or the legs.
            # It must not make bright orange upholstery win a neutral request.
            if role == "sofa":
                colors = colors[:1]
            colour = min((match_distance(want, c) for c in colors if want), default=40)
            return (role == "sofa" and not _SMALL.search(prompt) and w < 180,
                    role == "tv_unit" and w > 250, role == "coffee_table" and w > 115,
                    colour, str(item["id"]) != str(current.get("id")), item.get("price_uzs") or 0)

        match = min(options, key=rank)
        if beige_sofa and match.get("colors"):
            shade = match["colors"][0]
            if match_distance(want, shade) > 12:
                note = f"Bej rangga mos divan topilmadi. Katalogdan {color_name(shade)} divan tanlandi."
                plan["image_notes"] = " ".join(filter(None, [note, plan.get("image_notes")]))
        if str(match["id"]) != str(current.get("id")):
            selected[role] = [{"id": str(match["id"]), "role": role, "colors": match.get("colors") or [],
                               "name": display_name(match["name_uz"], match.get("category"), match.get("colors"))}]

    limit = furniture_budget(room.get("area") or 12)[1]
    roles = sorted(selected, key=lambda key: key not in required)
    plan["furniture"] = [piece for role in roles for piece in selected[role]][:limit]
    if budget is not None:
        capped = SimpleNamespace(furniture=plan["furniture"])
        _fit_budget(capped, {key: item.get("price_uzs") for key, item in pool.items()}, budget,
                    plan.setdefault("warnings", []).append)
        plan.update(vars(capped))


def floor_request(prompt: str) -> str | None:
    matches = [key for key, pattern in _FLOORS.items() if re.search(pattern, prompt, re.I)]
    if len(matches) == 1 and not re.search(r"ishlatma|kerak emas|bo.?lmasin|\b(?:no|without|без)\b", prompt, re.I):
        return matches[0]
    return None


def align_floor(plan, concept, prompt, shop, taken):
    """Variety must not replace the requested material with a different category."""
    category = floor_request(prompt) or concept.floor.get("category")
    if not shop or not category or (plan.get("floor") or {}).get("category") == category:
        return
    used = {(other.get("floor") or {}).get("id") for other in taken}
    pool = [f for f in shop.floors if f.get("category") == category]
    colors = [concept.floor["color"]] if concept.floor.get("color") else []
    item = closest([f for f in pool if f["id"] not in used] or pool, Wanted(colors, [], None))
    if item:
        plan["floor"] = floor_entry(item)


def card_copy(plan, concept):
    """Derive material claims from the actual purchase list after all substitutions."""
    plan["summary"] = describe_plan(SimpleNamespace(**plan))
    floor = plan.get("floor") or {}
    category = floor.get("category") or {"laminate": "laminat", "parquet": "parket", "tile": "plitka"}.get(floor.get("type"))
    name = concept.name
    if any(k != category and re.search(pattern, name, re.I) for k, pattern in _FLOORS.items()):
        name = {"safe": "Asosiy", "bold": "Yorqin", "unexpected": "Noodatiy"}[concept.kind] + " dizayn"
    idea = describe_plan(SimpleNamespace(walls=plan.get("walls") or {}, floor=floor, lights=[], furniture=[]))
    return name, idea or name


def image_brief(prompt, room):
    wanted, banned = _requests(prompt)
    names = {"sofa": "one three-seat sofa" if _THREE.search(prompt) else "a sofa",
             "tv_unit": "TV opposite the sofa" if "sofa" in wanted else "TV",
             "coffee_table": "one small coffee table", "rug": "one rug", "desk": "desk",
             "bed": "bed", "desk_chair": "office chair"}
    brief = []
    if wanted:
        brief.append("Include " + ", ".join(names[k] for k in sorted(wanted)) + ".")
    if banned:
        brief.append("Exclude " + ", ".join(names[k] for k in sorted(banned)) + ".")
    flooring = {"laminat": "laminate", "parket": "parquet", "plitka": "tile"}.get(floor_request(prompt))
    if flooring:
        brief.append(f"Use {flooring} flooring throughout, overriding other floor suggestions.")
    walls = room.get("walls") or []
    if walls:
        openings = {"eshik": "door", "deraza": "window", "balkon": "balcony door"}
        layout = [f"wall {i + 1}: " + (", ".join(openings.get(kind, "opening") for kind in wall.get("openings") or []) or "solid")
                  for i, wall in enumerate(walls)]
        brief.append("Clockwise layout, leave openings clear, no extra openings. " + "; ".join(layout) + ".")
    return " ".join(brief)
