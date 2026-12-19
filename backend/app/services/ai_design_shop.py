"""The shop's wallpapers, floors and paints in an AI room design (spec 2026-12-18).

The model gets two short labelled menus next to the furniture one: wallpapers ``O1…`` and floors
``P1…``, each line a product's name, its colours in words, its pattern, size and price. It answers
with a label; the label is mapped back to the real row here, so an invented id can never reach a
room. When the label is unknown, or the request asked for a colour or pattern the chosen product
does not have while another one does, the closest product is used instead and the plan says so in
plain Uzbek («Do'konda … yo'q, eng yaqini: …»).

The paint stays a colour the model picks; it is tied to a shop paint product: the one the model chose
from a short third menu (``K1…``, bases and paints of that colour), else one whose colour is that
colour, else a base picked at random (paint is tinted in the shop), else the cheapest paint. Not the
cheapest base every time: prod (2026-12-18) put the same «Inoria» enamel in all 12 painted designs.

Each product reaches the plan as everything the Studio needs to apply it as a hand pick (the
wallpaper's URL and roll width, the floor's MaterialOut), plus what the result card shows.
"""
from __future__ import annotations

import re
import random
from dataclasses import dataclass, field
from typing import Any

from app.services.product_description import (
    FLOOR_TYPE_OF,
    PATTERN_WORDS_UZ,
    color_family,
    color_words_uz,
    colors_in_request,
    hex_distance,
    match_distance,
    patterns_in_request,
)

MAX_SHOP_MENU = 30
MAX_PAINT_MENU = 12
# ΔE between what was asked and the nearest colour of a product: under this it is "that colour".
CLOSE_COLOR = 22.0
# The old procedural wallpaper patterns, as the shop's pattern words.
OLD_OBOY_PATTERN = {"yolli": "stripes", "damask": "damask", "geometrik": "geometric", "gul": "floral",
                    "tekstura": "texture", "bolalar": "kids"}
OLD_FLOOR_CATEGORY = {"laminate": "laminat", "parquet": "parket", "tile": "plitka"}
_WET_ROOMS = ("hammom", "oshxona")
_LIGHT_WORDS = re.compile(r"\boch\b|yorug|yorqin|светл|\blight\b|\bbright", re.I)
_DARK_WORDS = re.compile(r"to.?q\b|qorong|т[её]мн|\bdark\b", re.I)


@dataclass
class ShopCatalog:
    """What the router hands the designer: plain dicts (see the module docstring for the keys)."""
    wallpapers: list[dict] = field(default_factory=list)
    floors: list[dict] = field(default_factory=list)
    paints: list[dict] = field(default_factory=list)


@dataclass
class ShopMenus:
    o_lines: list[str]
    p_lines: list[str]
    o_by_label: dict[str, dict]
    p_by_label: dict[str, dict]
    k_lines: list[str] = field(default_factory=list)
    k_by_label: dict[str, dict] = field(default_factory=dict)

    def labels(self) -> dict[str, str]:
        """Every shop label of the menus and the product name it stands for."""
        return {label: str(item["name"]) for menu in (self.o_by_label, self.p_by_label, self.k_by_label)
                for label, item in menu.items() if item.get("name")}


@dataclass
class Wanted:
    """What a request asks of a surface: colours (typical shades), patterns, a tone."""
    colors: list[str]
    patterns: list[str]
    tone: str | None

    @classmethod
    def from_prompt(cls, prompt: str) -> "Wanted":
        colors = colors_in_request(prompt)
        # A named colour carries its own lightness ("to'q yashil"): its "to'q" is not a second wish.
        tone = None if colors else (
            "dark" if _DARK_WORDS.search(prompt or "") else "light" if _LIGHT_WORDS.search(prompt or "") else None
        )
        return cls(colors, patterns_in_request(prompt), tone)


# --- matching ----------------------------------------------------------------------------------

def color_gap(item: dict, colors: list[str]) -> float | None:
    """How far the item is from the nearest asked colour (its nearest colour), or None when either
    side has no colour to compare."""
    own = item.get("colors") or []
    if not own or not colors:
        return None
    return min(match_distance(a, b) for a in own for b in colors)


def score(item: dict, want: Wanted) -> float:
    """Lower is closer: colour gap, then pattern, then tone."""
    s = 0.0
    gap = color_gap(item, want.colors)
    if want.colors:
        s += gap if gap is not None else 60.0
        # The same colour family (a light green for «to'q yashil») is nearer than any grey.
        families = {color_family(c) for c in want.colors}
        if any(color_family(c) in families for c in item.get("colors") or []):
            s -= 20.0
    if want.patterns:
        s += 0.0 if item.get("ai_pattern") in want.patterns else 25.0 if item.get("ai_pattern") else 15.0
    if want.tone:
        s += 0.0 if item.get("tone") == want.tone else 12.0 if item.get("tone") else 6.0
    return s


def closest(items: list[dict], want: Wanted) -> dict | None:
    """The item nearest to *want*; the cheapest of equals. None for no items."""
    if not items:
        return None
    return min(items, key=lambda i: (score(i, want), i.get("price_uzs") or 0))


def satisfies(item: dict, want: Wanted) -> tuple[bool, bool]:
    """(colour ok, pattern ok): what was asked and is known to be there; unknown counts as ok only
    for the pattern of a product never read by vision."""
    gap = color_gap(item, want.colors)
    color_ok = not want.colors or (gap is not None and gap <= CLOSE_COLOR)
    pattern_ok = not want.patterns or item.get("ai_pattern") in want.patterns or item.get("ai_pattern") is None
    return color_ok, pattern_ok


def describe_item(item: dict) -> str:
    """«och yashil, geometrik»: the item's colours and pattern in words."""
    words = [w for w in (color_words_uz(item.get("colors")), PATTERN_WORDS_UZ.get(item.get("ai_pattern") or "")) if w]
    return ", ".join(words)


def asked_words(want: Wanted, surface: str) -> str:
    """«to'q yashil gulli oboy»: what was asked, said back."""
    colours = color_words_uz(want.colors)
    patterns = " ".join(PATTERN_WORDS_UZ[p] for p in want.patterns if p in PATTERN_WORDS_UZ)
    return " ".join(w for w in (colours, patterns, surface) if w)


def closest_note(item: dict, want: Wanted, surface: str) -> str:
    detail = describe_item(item)
    return f"Do'konda {asked_words(want, surface)} yo'q, eng yaqini: {item['name']}" + (f" ({detail})." if detail else ".")


# --- menus -------------------------------------------------------------------------------------

def _price(item: dict) -> str:
    """«95k»: thousands of so'm, short (the menu header says the unit)."""
    price = item.get("price_uzs")
    return f"{round(price / 1000):g}k" if price else ""


def _line(label: str, item: dict, extra: str) -> str:
    """«O3: Jakon — och yashil, oq, geometrik; 106sm; 95k». Short on purpose: up to 60 lines go in every
    request. The colour names carry the tone ("to'q yashil"), so it is not repeated."""
    bits = [describe_item(item) or "tavsifsiz", extra, _price(item)]
    return f"{label}: {item['name'][:40]} — " + "; ".join(b for b in bits if b)


def _ranked(items: list[dict], want: Wanted, cap: int) -> list[dict]:
    """Closest first when the request asks something, keeping variety: the rest round-robin by pattern."""
    if not items:
        return []
    asked = bool(want.colors or want.patterns or want.tone)
    ordered = sorted(items, key=lambda i: (score(i, want) if asked else 0.0, i.get("price_uzs") or 0))
    if len(ordered) <= cap:
        return ordered
    head = ordered[: cap // 2] if asked else []
    rest = [i for i in ordered if i not in head]
    by_pattern: dict[str, list[dict]] = {}
    for item in rest:
        by_pattern.setdefault(item.get("ai_pattern") or "-", []).append(item)
    mixed: list[dict] = []
    while len(head) + len(mixed) < cap and any(by_pattern.values()):
        for group in by_pattern.values():
            if group and len(head) + len(mixed) < cap:
                mixed.append(group.pop(0))
    return head + mixed


def _without(items: list[dict], ids: set[str]) -> list[dict]:
    """*items* less those of *ids*, unless that would leave none."""
    kept = [i for i in items if str(i.get("id")) not in ids]
    return kept or items


def paint_menu(paints: list[dict], avoid_ids: set[str] | frozenset[str] = frozenset(), cap: int = MAX_PAINT_MENU) -> list[dict]:
    """Up to *cap* shop paints, one per name, in a new order each time: the model is not to read the
    first line as the answer. A paint of the last design goes last."""
    seen: set[str] = set()
    unique = []
    for p in paints:
        key = str(p.get("name") or "").strip().lower()
        if key and key not in seen:
            seen.add(key)
            unique.append(p)
    random.shuffle(unique)
    unique.sort(key=lambda p: str(p.get("id")) in avoid_ids)
    return unique[:cap]


def _paint_line(label: str, item: dict) -> str:
    colour = f"rangi {color_words_uz([item['color_hex']])}" if item.get("color_hex") else "baza, istalgan rangga tus beriladi"
    bits = [colour, item.get("store_name") or "", _price(item)]
    return f"{label}: {str(item['name'])[:40]} — " + "; ".join(b for b in bits if b)


def shop_menus(
    catalog: ShopCatalog | None, prompt: str, room_type: str | None, cap: int = MAX_SHOP_MENU,
    avoid_ids: set[str] | frozenset[str] = frozenset(), wants: tuple[Wanted, Wanted] | None = None,
) -> ShopMenus:
    """The labelled wallpaper, floor and paint menus for *prompt* in a room of *room_type*. A wet room
    is offered tiles only (when the shop has any); a dry one boards first, tiles after. A bathroom is
    offered no wallpaper. *avoid_ids* are the products of the designs the user has already seen
    («Boshqa variant»): their wallpaper and floor are not offered again while another one is."""
    if catalog is None:
        return ShopMenus([], [], {}, {})
    want, floor_want = wants if wants is not None else wants_for(prompt)
    # No wallpaper in a bathroom (the studio paints a bathroom's walls): its walls get paint.
    walls = [] if room_type == "hammom" else _ranked(_without(catalog.wallpapers, set(avoid_ids)), want, cap)
    floors = _without(list(catalog.floors), set(avoid_ids))
    tiles = [f for f in floors if f.get("category") == "plitka"]
    if room_type in _WET_ROOMS and tiles:
        floors = tiles
    ranked_floors = _ranked(floors, floor_want, cap)
    if room_type not in _WET_ROOMS:
        ranked_floors.sort(key=lambda f: f.get("category") == "plitka")
    o_by_label = {f"O{n}": item for n, item in enumerate(walls, start=1)}
    p_by_label = {f"P{n}": item for n, item in enumerate(ranked_floors, start=1)}

    def wall_extra(i: dict) -> str:
        return f"{i['width_cm']:g}sm" if i.get("width_cm") else ""

    def floor_extra(i: dict) -> str:
        kind = {"laminat": "laminat", "parket": "parket", "plitka": "kafel"}.get(i.get("category") or "", "")
        size = f" {i['tile_w_mm'] // 10}x{i['tile_h_mm'] // 10}sm" if i.get("tile_w_mm") and i.get("tile_h_mm") else ""
        return kind + size

    k_by_label = {f"K{n}": item for n, item in enumerate(paint_menu(catalog.paints, avoid_ids), start=1)}
    return ShopMenus(
        [_line(label, item, wall_extra(item)) for label, item in o_by_label.items()],
        [_line(label, item, floor_extra(item)) for label, item in p_by_label.items()],
        o_by_label, p_by_label,
        [_paint_line(label, item) for label, item in k_by_label.items()], k_by_label,
    )


# --- the plan's entries ------------------------------------------------------------------------

def wallpaper_entry(item: dict) -> dict:
    return {
        "type": "shop_oboy", "id": item["id"], "name": item["name"], "store_name": item.get("store_name"),
        "price_uzs": item.get("price_uzs"), "url": item["url"], "width_cm": item.get("width_cm"),
        "rapport_cm": item.get("rapport_cm"), "colors": item.get("colors") or [], "ai_pattern": item.get("ai_pattern"),
    }


def floor_entry(item: dict) -> dict:
    return {
        "type": "shop_floor", "id": item["id"], "name": item["name"], "store_name": item.get("store_name"),
        "price_uzs": item.get("price_uzs"), "unit": item.get("unit"), "category": item.get("category"),
        "floor_type": FLOOR_TYPE_OF.get(item.get("category") or "", "tile"),
        "image_url": item.get("image_url"), "colors": item.get("colors") or [], "ai_pattern": item.get("ai_pattern"),
        "material": item.get("material"), "pattern": None, "tint": None,
    }


def paint_fits(paint: dict, color: str) -> bool:
    """Can *paint* be *color*: a base (tinted in the shop to any colour), or a paint of that colour."""
    return not paint.get("color_hex") or hex_distance(paint["color_hex"], color) < 3


def tie_paint(color: str, paints: list[dict], avoid_ids: set[str] | frozenset[str] = frozenset()) -> dict | None:
    """The shop paint for *color*: one of exactly that colour (ΔE < 3, the cheapest), else a base (no
    colour of its own: tinted in the shop) picked at random, one of *avoid_ids* only when no other
    base is left, else the cheapest paint. None when the shop has none."""
    if not paints:
        return None
    exact = [p for p in paints if p.get("color_hex") and hex_distance(p["color_hex"], color) < 3]
    if exact:
        return min(exact, key=lambda p: p.get("price_uzs") or 0)
    bases = _without([p for p in paints if not p.get("color_hex")], set(avoid_ids))
    if bases:
        return random.choice(bases)
    return min(paints, key=lambda p: p.get("price_uzs") or 0)


def paint_entry(color: str, paint: dict | None) -> dict:
    entry: dict[str, Any] = {"type": "paint", "color": color}
    if paint:
        entry.update({
            "material_id": paint["id"], "name": paint["name"], "store_name": paint.get("store_name"),
            "price_uzs": paint.get("price_uzs"), "unit": paint.get("unit"), "image_url": paint.get("image_url"),
        })
    return entry


def _model_want(raw: dict, fallback: Wanted) -> Wanted:
    """What the model said it wanted for this surface ("want_color", "want_pattern"), filling in
    what the request did not say."""
    from app.services.product_description import PATTERNS

    colors = list(fallback.colors)
    pattern = list(fallback.patterns)
    hint = raw.get("want_color")
    if not colors and isinstance(hint, str) and re.fullmatch(r"#?[0-9a-fA-F]{6}", hint.strip()):
        colors = ["#" + hint.strip().lstrip("#").lower()]
    hint_p = raw.get("want_pattern")
    if not pattern and isinstance(hint_p, str) and hint_p in PATTERNS:
        pattern = [hint_p]
    return Wanted(colors, pattern, fallback.tone)


def pick(
    label: Any, by_label: dict[str, dict], want: Wanted, surface: str, notes: list[str], warn,
    candidates: list[dict] | None = None, asked: Wanted | None = None,
) -> dict | None:
    """The product for a label the model gave: the labelled one when it fits what was asked, else
    the closest of the menu, with a note. With no label at all (an old-style answer turned into a
    product) the closest of *candidates* (default: the whole menu) is taken without a warning.
    None when the menu is empty. *asked* is what the request itself said of this surface: the
    «eng yaqini» note is for a wish of the user's, never for a colour the model chose on its own."""
    items = list(by_label.values())
    if not items:
        return None
    chosen = by_label.get(label) if isinstance(label, str) else None
    if chosen is None:
        if label is not None:
            warn("Do'konda yo'q mahsulot o'rniga eng yaqini qo'yildi")
        chosen = closest(candidates or items, want)
    color_ok, pattern_ok = satisfies(chosen, want)
    if not (color_ok and pattern_ok):
        # Another product has what was asked: the request wins over the model's pick.
        better = [i for i in items if all(satisfies(i, want))]
        if better:
            chosen = closest(better, want)
        else:
            best = closest(items, want)
            if best is not None and score(best, want) < score(chosen, want):
                chosen = best
            if asked is None or asked.colors or asked.patterns:
                notes.append(closest_note(chosen, asked if asked and (asked.colors or asked.patterns) else want, surface))
    return chosen


_WALLPAPER_WORD = re.compile(r"oboy(?!siz)|обо[иь]|wallpaper", re.I)
# A wall pattern only a wallpaper has (paint is plain).
_WALLPAPER_PATTERNS = ("stripes", "geometric", "floral", "damask", "kids")


def asks_wallpaper(prompt: str, wall: Wanted) -> bool:
    """The request wants wallpaper on the walls: it says «oboy» or names a wallpaper pattern."""
    return bool(_WALLPAPER_WORD.search(prompt or "")) or any(p in _WALLPAPER_PATTERNS for p in wall.patterns)


def from_old_oboy(main: dict) -> Wanted:
    """What an old-style wallpaper answer (pattern + base colour) asks for."""
    colors = [c for c in (main.get("base_color"), main.get("accent_color")) if isinstance(c, str)]
    pattern = OLD_OBOY_PATTERN.get(main.get("pattern") or "")
    return Wanted([c if c.startswith("#") else "#" + c for c in colors][:1], [pattern] if pattern else [], None)


_FLOOR_CLAUSE = re.compile(r"\bpol(?:i|ga|da|ni)?\b|kafel|plitka|laminat|parket|(?<![а-яё])пол(?![а-яё])|плитк|кафел|ламинат|паркет|\bfloor|\btiles?\b", re.I)
_WALL_CLAUSE = re.compile(r"oboy|devor|обо[иь]|стен|\bwall|bo.?yoq|краск|\bpaint", re.I)
_ACCENT_CLAUSE = re.compile(r"aksent|accent|акцент|urg.?u", re.I)
_CLAUSE_SPLIT = re.compile(r"[,.;!?\n]|\s+va\s+|\s+и\s+|\s+and\s+", re.I)


def wants_for(prompt: str) -> tuple[Wanted, Wanted]:
    """(walls, floor): what the request asks of each. A clause naming the floor («oq kafel», «yog'och
    pol») speaks of the floor, one naming the walls («to'q yashil oboy») of the walls; a clause naming
    neither («yorug' skandinav») of both."""
    wall = Wanted([], [], None)
    floor = Wanted([], [], None)
    for clause in filter(None, (c.strip() for c in _CLAUSE_SPLIT.split(prompt or ""))):
        if _ACCENT_CLAUSE.search(clause) and not (_FLOOR_CLAUSE.search(clause) or _WALL_CLAUSE.search(clause)):
            # «yashil aksent»: a detail's colour (a chair, cushions), neither the walls' nor the floor's.
            # Prod 2026-12-19 read it as a green floor: «Do'konda yashil yog'och pol yo'q».
            continue
        w = Wanted.from_prompt(clause)
        is_floor, is_wall = bool(_FLOOR_CLAUSE.search(clause)), bool(_WALL_CLAUSE.search(clause))
        targets = [floor] if is_floor and not is_wall else [wall] if is_wall and not is_floor else [wall, floor]
        for t in targets:
            t.colors += [c for c in w.colors if c not in t.colors]
            t.patterns += [p for p in w.patterns if p not in t.patterns]
            t.tone = t.tone or w.tone
    # A floor asks for floor patterns only; a wall for wall ones.
    floor.patterns = [p for p in floor.patterns if p in ("wood", "stone", "marble", "concrete", "mosaic", "tile_plain", "plain")]
    wall.patterns = [p for p in wall.patterns if p not in ("wood", "stone", "concrete", "mosaic", "tile_plain")]
    return wall, floor
