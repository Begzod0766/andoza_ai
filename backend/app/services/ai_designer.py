"""A design for the whole room from one sentence.

The user writes what they want ("a dark, moody room", "light Scandinavian", "classic with
gold") and the model chooses what the studio can actually apply: the wall colour or
wallpaper, the floor, the light fittings and a few pieces of furniture from the shop
catalog. It answers with one JSON plan; the studio shows it and applies it on a tap.

Why one call and a fixed menu, not an agent with tools:
  * every choice is an id from a list we hand over, so the answer can be checked
    mechanically and anything invented is dropped, never applied;
  * furniture goes by a short label (F1, F2...) mapped back to the real id here,
    which keeps the prompt small and a made-up id impossible;
  * one request is fast and costs one call, not up to 25.

The model decides WHAT and roughly WHERE ("against wall B", "in the centre"); the exact
positions, avoiding the other pieces, are worked out by the studio, which knows the room's
walls and each model's size.
"""
from __future__ import annotations

import copy
import json
import random
import re
from dataclasses import dataclass, field
from typing import Any

import structlog

from app.config import settings
from app.services import ai_design_shop as shop_
from app.services.ai_design_shop import ShopCatalog, ShopMenus
from app.services.ai_design_text import _ANY_COLOUR, clean_image_notes, describe_plan, names_swapped_out, reconcile_summary
from app.services.design_presets import load_presets, trim_profiles
from app.services.design_image import PreparedImage
from app.services.llm import call_llm
from app.services.product_description import _lab, color_family, color_name, color_words_uz, hex_distance, match_distance
from app.services.smeta import LIGHT_TYPE_NAMES

log = structlog.get_logger(__name__)

FLOOR_TYPES = ("parquet", "tile", "laminate", "concrete")
# The laying patterns exist for wood-like floors; a tile or concrete floor has none.
FLOOR_PATTERNS = ("herringbone", "double_herringbone", "chevron", "wood_strip", "brick_bond", "stake_bond")
WOOD_FLOORS = ("parquet", "laminate")
OBOY_PATTERNS = ("yolli", "damask", "geometrik", "gul", "tekstura", "bolalar")
LIGHT_TYPES = tuple(LIGHT_TYPE_NAMES)
WALL_MOUNTED_LIGHTS = ("bra", "bath")

# What a piece of furniture is FOR; the studio lays pieces out by role (sofa with a coffee table in
# front, chairs around the dining table...), grouped lounge / dining / sleep / work / storage / extra.
FURNITURE_ROLES = (
    "sofa", "armchair", "coffee_table", "tv_unit",
    "dining_table", "dining_chair",
    "bed", "nightstand",
    "desk", "desk_chair",
    "wardrobe", "shelf",
    "decor", "rug",
    "bathtub", "sink", "toilet", "shower", "bidet",
)
# A kitchen set (infer_role "kitchen_set") is not offered to the model: it is placed and cut to its wall by the studio.

# Name rules, first match wins; Latin, Uzbek and Russian names. Cyrillic "тв" is matched with
# lookarounds, not \b: JavaScript's \b knows only ASCII letters. "tumbochka" is a bedside table, so it must not reach "tumba" (a TV stand).
# "ish" must start a word: "ovqatlanish stuli" is a dining chair, not a desk chair.
# A Russian name that is just "Стол <model>" is an office shop's desk: a dining table says
# "обеденный" or "кухонный", and "Стол-книжка" / "Стол-трансформер" are folding tables.
# A kitchen set by name (prod 2026-11-18: "Oshxona to'plami 1..3"); the same as the frontend's KITCHEN_SET_NAME / isKitchenSet.
KITCHEN_SET_NAME = r"oshxona\s+(?:to.?plami|garnituri)|кухонн\S*\s+гарнитур|(?<![а-яё])гарнитур|kitchen\s+(?:set|unit)"
_ROLE_BY_NAME: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(pattern, re.I), role) for pattern, role in (
        # A whole kitchen set first: made to measure, sold by the running metre; its name may well say "moyka".
        (KITCHEN_SET_NAME, "kitchen_set"),
        # Plumbing fixtures next (the shop files them under "boshqa"); only the word "ванна" itself.
        (r"^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:(?<![а-яё])ванна(?![а-яё])|\bvanna\b(?!\s+xona)|bathtub)", "bathtub"),
        (r"^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:rakovina|umivalnik|moyka|раковин|умывальник|мойк|\bsink\b|washbasin)", "sink"),
        (r"^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:unitaz|унитаз|\btoilet\b|\bwc\b)", "toilet"),
        (r"^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:\bdush(?!anba)|(?<![а-яё])душ(?!ист)|shower)", "shower"),
        (r"^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:\bbide\b|(?<![а-яё])биде(?![а-яё])|bidet)", "bidet"),
        (r"gilam|rug|carpet|kovrolin|ков[её]р|ковр|палас", "rug"),
        (r"jurnal|kofe|coffee|журнальн|кофейн", "coffee_table"),
        (r"tumbochka|nightstand|prikrovat|тумбочк|прикроватн", "nightstand"),
        (r"\btv\b|televizor|tumba|(?<![а-яё])тв(?![а-яё])|телевизор|тумб", "tv_unit"),
        (r"\bish stuli|ofis stuli|kompyuter stuli|kreslo-kompyuter|office chair|desk chair|(офисн|компьютерн)\S*\s+(стул|кресл)", "desk_chair"),
        (r"yozuv|kompyuter|desk|\bish stoli|(компьютерн|письменн|офисн|рабоч)\S*\s+стол|^\s*стол(?![-а-яё])(?!.*(?:обеден|кухон))", "desk"),
        (r"kreslo|armchair|кресл|bir\s+kishilik\s+divan|bir\s+o.?rinli\s+divan", "armchair"),
        (r"shkaf|garderob|wardrobe|шкаф|гардероб", "wardrobe"),
        (r"javon|komod|stellaj|vitrina|bookcase|стеллаж|комод|витрин", "shelf"),
    )
)
# The admin's "shkaf" holds wardrobes and open shelving alike; one whose name says neither
# ("LOFT", "Quadro") is read as a shelf: a shelf stands anywhere, a wardrobe in a living room or
# study does not. A bedroom's wardrobe is picked by name (the frontend's WARDROBE_NAME), not by this.
# The seller's types of 2026-12-12 (mirrors ROLE_BY_CATEGORY in frontend/src/lib/furnitureRole.ts): an
# office piece is a desk, a kitchen or bathroom piece named for nothing else a cabinet (a shelf).
_ROLE_BY_CATEGORY = {
    "divan": "sofa", "karavot": "bed", "stol": "dining_table", "stul": "dining_chair", "shkaf": "shelf",
    "ofis": "desk", "oshxona": "shelf", "hammom": "shelf",
}


def infer_role(category: str | None, name: str) -> str:
    """The role of a catalog piece from its name, then its category; anything else is decor."""
    for pattern, role in _ROLE_BY_NAME:
        if pattern.search(name or ""):
            return role
    return _ROLE_BY_CATEGORY.get(category or "", "decor")


# What a piece is, in plain Uzbek: said for a catalog entry whose own name is a file's ("table1").
ROLE_NAMES_UZ = {
    "sofa": "Divan", "armchair": "Kreslo", "coffee_table": "Jurnal stoli", "tv_unit": "TV tumba",
    "dining_table": "Ovqat stoli", "dining_chair": "Ovqat stuli", "bed": "Karavot", "nightstand": "Tumbochka",
    "desk": "Yozuv stoli", "desk_chair": "Ish stuli", "wardrobe": "Kiyim shkafi", "shelf": "Javon",
    "decor": "Bezak", "rug": "Gilam", "bathtub": "Vanna", "sink": "Rakovina", "toilet": "Unitaz",
    "shower": "Dush", "bidet": "Bide", "kitchen_set": "Oshxona to'plami",
}
# A name nobody wrote for a buyer: one lower-case Latin word run into a number or an underscore
# ("table1", "chair_02", "sofa-3"). Prod 2026-12-18 showed «table1» in the summary and the card.
_RAW_NAME = re.compile(r"[a-z]+(?:[_-]?[a-z]+)*(?:[_-]?\d+)|[a-z]+(?:_[a-z0-9]+)+")


# A shop's placeholder name: a kind of piece and a number («Divan 2», «Kreslo 1», «Vanna 2 (shishali)»).
# Prod 2026-12-19 showed «Divan 2», «Kreslo 1», «Gilam 1» in the AI design's text.
_GENERIC_NAME = re.compile(
    r"(divan|kreslo|gilam|stol|stul|shkaf|televizor|vanna|rakovina|dush|unitaz|bide|karavot|krovat|tumba|"
    r"tumbochka|javon|stellaj|komod|oshxona to'plami|yo'lak mebeli|ish joyi)\s+\d+(?:\s*(\([^)]*\)))?",
    re.I,
)


def display_name(name: str, category: str | None, colors: list[str] | None = None) -> str:
    """*name* as the user reads it: a raw catalog name ("table1") becomes what the piece is, a shop's
    placeholder («Divan 2») what it is in its colour («kulrang divan»)."""
    generic = _GENERIC_NAME.fullmatch((name or "").strip())
    if generic:
        colour = color_name(colors[0]) if colors else ""
        said = " ".join(w for w in (colour, generic.group(1).lower()) if w)
        return f"{said} {generic.group(2)}" if generic.group(2) else said
    if _RAW_NAME.fullmatch((name or "").strip()):
        role = infer_role(category, name)
        if role == "decor" and category:
            role = _ROLE_BY_CATEGORY.get(category, role)
        return ROLE_NAMES_UZ.get(role, name)
    return name


MAX_LIGHTS = 6
MAX_FURNITURE = 8
MAX_PER_ITEM = 2
# A room has one of these; a second sofa or bed is a repeat, not a design.
# By what the piece is for, not its shop category: the shops file armchairs under "divan".
# A coffee table and a TV unit too (prod 2026-12-19: two coffee tables in one variant).
ONE_PER_ROOM = ("sofa", "bed", "coffee_table", "tv_unit")


def owned_roles(state_furniture: object, items_by_id: dict[str, dict]) -> frozenset[str]:
    """Roles of the room's own pieces that stay («Sizniki»): the designer adds no second one.
    Category and name come from the catalog row, else from the entry's own name."""
    from app.services.owned_items import owned_status

    roles: set[str] = set()
    for entry in state_furniture if isinstance(state_furniture, list) else []:
        if owned_status(entry) != "stays":
            continue
        row = items_by_id.get(str(entry.get("furniture_id"))) or {}
        name = row.get("name_uz") or row.get("name") or entry.get("name") or ""
        roles.add(infer_role(row.get("category") or entry.get("category"), str(name)))
    return frozenset(roles)
# Light fittings sold as furniture: the plan's own lights already cover them.
_LIGHT_LIKE = re.compile(r"torsher|lyustra|\bbra\b|chiroq|lampa|svetilnik|светиль|люстр|\bбра\b|торшер", re.I)


def furniture_budget(area: float) -> tuple[int, int]:
    """How many pieces a room of *area* m2 can carry: (at least, at most). A small room must not be
    crammed and a big one should not stay bare."""
    for limit, lo, hi in ((4.0, 1, 2), (6.0, 2, 3), (9.0, 3, 4), (14.0, 4, 5), (22.0, 5, 7)):
        if area < limit:
            return lo, hi
    return 6, MAX_FURNITURE
MAX_CATALOG_IN_PROMPT = 60
MIN_FITTING_PIECES = 8

_HEX = re.compile(r"^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")


def zones_for(wall_ids: list[str]) -> list[str]:
    """Where in THIS room a piece can go, by the room's own wall ids.

    "center"; "wall_<id>" for each wall; "corner_<a>_<b>" for each pair of neighbouring walls
    (the last wall meets the first). A drawn or scanned room has walls W1..Wn, a plain one A-D:
    the model is told the real names, so its answer needs no translating.
    """
    zones = ["center", *(f"wall_{w}" for w in wall_ids)]
    if len(wall_ids) >= 3:
        zones += [f"corner_{a}_{b}" for a, b in zip(wall_ids, wall_ids[1:] + wall_ids[:1])]
    return zones


class DesignError(Exception):
    """The model's answer had nothing usable in it."""


@dataclass
class DesignPlan:
    title: str = ""
    summary: str = ""
    walls: dict[str, Any] = field(default_factory=dict)
    floor: dict[str, Any] | None = None
    lights: list[dict[str, str]] = field(default_factory=list)
    furniture: list[dict[str, str]] = field(default_factory=list)
    # The ceiling profile, skirting and cornice, in the shape the studio applies for a ready-made
    # style (frontend DesignTrim): {"ceiling": {"design": id}, "skirting": {"id": id},
    # "cornice": {"id": id} | None}. A key that is missing leaves that part as it is; a None
    # cornice takes it off. None when the model chose no trim at all.
    trim: dict[str, Any] | None = None
    warnings: list[str] = field(default_factory=list)
    # Image designs only: what the picture had and what the catalog lacked. Kept out of
    # summary because reconcile_summary (rightly) rejects a summary naming things the
    # plan does not apply, and these notes are about exactly such things.
    image_notes: str = ""
    # The id of the ready-made style the plan started from (the room type's default included);
    # None when there was none, as with an image and no named style.
    style: str | None = None
    # Where a shop product was put in as the closest to what was asked (spec 2026-12-18): one plain
    # Uzbek sentence each, also at the end of the summary.
    shop_notes: list[str] = field(default_factory=list)
    # The shop's wallpapers and floors the plan did not take: a summary naming one is wrong.
    other_shop_names: list[str] = field(default_factory=list)
    # Image designs: the picture's accent colour (a green armchair, cushions) and where the plan holds
    # it: {"color": hex, "held": "furniture" | "wall" | None}. None when the picture had none.
    accent: dict[str, Any] | None = None
    # The names of pieces the model chose that the server swapped for one of the picture's colour: a
    # summary naming one speaks of a piece that is not in the room.
    swapped_names: list[str] = field(default_factory=list)
    # The user's budget for the furniture, so'm (tahlil 15), and what the plan's pieces cost together.
    # None when no budget was given; the total is then None too.
    budget_uzs: int | None = None
    furniture_total_uzs: int | None = None

    def is_empty(self) -> bool:
        return not (self.walls or self.floor or self.lights or self.furniture or self.trim)


def _hex(value: Any) -> str | None:
    """'#RRGGBB' from '#abc', 'ABC123', '#aabbcc'; None for anything else."""
    if not isinstance(value, str):
        return None
    m = _HEX.match(value.strip())
    if not m:
        return None
    digits = m.group(1).lower()
    if len(digits) == 3:
        digits = "".join(c * 2 for c in digits)
    return f"#{digits}"


def extract_json(text: str) -> dict:
    """The JSON object in a model's reply, which may be fenced or have words around it."""
    cleaned = text.strip()
    fenced = re.search(r"```(?:json)?\s*(.*?)```", cleaned, re.S)
    if fenced:
        cleaned = fenced.group(1).strip()
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start == -1 or end <= start:
        raise DesignError("AI javobida reja topilmadi")
    try:
        data = json.loads(cleaned[start : end + 1])
    except json.JSONDecodeError as exc:
        raise DesignError("AI javobi o'qib bo'lmadi") from exc
    if not isinstance(data, dict):
        raise DesignError("AI javobi reja emas")
    return data


SUMMARY_MAX = 600


def _clip_summary(text: str) -> str:
    """The summary, cut at a full sentence if it is too long. A text with no sentence end to cut at is
    dropped (the plan's own description is written instead): half a sentence helps nobody."""
    text = text.strip()
    if len(text) <= SUMMARY_MAX:
        return text
    cut = text[:SUMMARY_MAX]
    end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "), cut.rfind(".") if cut.endswith(".") else -1)
    return cut[: end + 1].strip() if end >= SUMMARY_MAX // 3 else ""


# A budget the user wrote into the request: «byudjet 15 mln», «10 000 000 so'mgacha», «8 million
# so'mlik». Only a number with a money word counts, never a room size or a count of pieces.
_BUDGET = re.compile(
    r"(\d{1,3}(?:[ .,]\d{3})+(?![.,]?\d)|\d+(?:[.,]\d+)?)\s*"
    r"(mln|million|миллион\w*|млн|mlrd|ming|тыс\w*)?\s*"
    r"(so['ʻ’`]?m\w*|sum\b|сум\w*|uzs)?",
    re.I,
)
_BUDGET_WORD = re.compile(r"b[yi]?u?d[jg]e?t|бюджет", re.I)
_MULTIPLIER = (("mln", 1_000_000), ("million", 1_000_000), ("миллион", 1_000_000), ("млн", 1_000_000),
               ("mlrd", 1_000_000_000), ("ming", 1_000), ("тыс", 1_000))
# Below this no budget is meant: «2 ming so'm» for a whole room's furniture is a typo, not a wish.
MIN_BUDGET_UZS = 100_000


def budget_in_prompt(prompt: str) -> int | None:
    """The furniture budget the request names, so'm, or None. A number counts when it carries a
    multiplier (mln, ming) or a currency (so'm, сум), or stands right after the word «byudjet»."""
    if not prompt:
        return None
    best: int | None = None
    for m in _BUDGET.finditer(prompt):
        digits, mult, money = m.group(1), m.group(2), m.group(3)
        after_word = bool(_BUDGET_WORD.search(prompt[max(0, m.start() - 20):m.start()]))
        if not (mult or money or after_word):
            continue
        raw = re.sub(r"\s", "", digits)
        if mult:
            # «1,5 mln» / «1.5 mln»: a decimal point; thousands are written with spaces.
            try:
                value = float(raw.replace(",", "."))
            except ValueError:
                continue
            key = mult.lower()
            amount = int(value * next(v for k, v in _MULTIPLIER if key.startswith(k)))
        else:
            amount = int(re.sub(r"[.,]", "", raw) or 0)
        if amount >= MIN_BUDGET_UZS:
            best = amount if best is None else max(best, amount)
    return best


def _fit_budget(plan: DesignPlan, prices: dict[str, int | None], budget: int, warn) -> None:
    """Keep the plan's furniture within *budget* so'm: in the plan's order (its main piece first) each
    piece stays while the running total allows it. A piece whose price is unknown is left out: it is
    never counted as free (tahlil 15)."""
    kept: list[dict] = []
    total = 0
    unpriced = over = 0
    for entry in plan.furniture:
        price = prices.get(str(entry.get("id")))
        if not price or price <= 0:
            unpriced += 1
            continue
        if total + price > budget:
            over += 1
            continue
        kept.append(entry)
        total += price
    if unpriced:
        warn(f"Narxi noma'lum {unpriced} ta mebel byudjet sababli qo'shilmadi")
    if over:
        warn(f"Byudjetdan oshgani uchun {over} ta mebel qo'shilmadi")
    plan.furniture = kept
    plan.budget_uzs = budget
    plan.furniture_total_uzs = total


def validate_plan(
    data: dict, furniture_by_label: dict[str, dict], wall_ids: list[str], max_furniture: int = MAX_FURNITURE,
    starting_preset: dict | None = None, fixed_roles: frozenset[str] = frozenset(),
    shop: ShopMenus | None = None, paints: list[dict] | None = None, prompt: str = "",
    avoid_paints: frozenset[str] = frozenset(), accent_wall: str | None = None,
    wants: tuple[shop_.Wanted, shop_.Wanted] | None = None, budget_uzs: int | None = None,
) -> DesignPlan:
    """Keep only what the studio can apply; note what was dropped. Never raises on a bad
    field, only when nothing at all is left. *wall_ids* are the room's own wall ids;
    *starting_preset* is the ready-made style the model was told to start from, if any."""
    zones = set(zones_for(wall_ids))
    first_wall_zone = f"wall_{wall_ids[0]}" if wall_ids else "center"
    plan = DesignPlan(
        title=str(data.get("title") or "")[:80].strip(),
        summary=_clip_summary(str(data.get("summary") or "")),
        image_notes=data["image_notes"].strip()[:600] if isinstance(data.get("image_notes"), str) else "",
    )
    warn = plan.warnings.append

    # --- walls ---
    walls = data.get("walls") if isinstance(data.get("walls"), dict) else {}
    main = walls.get("main") if isinstance(walls.get("main"), dict) else {}
    wall_want, floor_want = wants if wants is not None else shop_.wants_for(prompt)
    # The «Do'konda … yo'q» note is for a wish of the user's: a concept's own colours are no wish, its
    # wallpaper's pattern is (the picture shows it).
    wall_asked = shop_.Wanted([], wall_want.patterns, None) if wants is not None else wall_want
    floor_asked = shop_.Wanted([], [], None) if wants is not None else floor_want
    k_menu = shop.k_by_label if shop else {}

    def paint_for(color: str) -> dict | None:
        """The paint the model chose from the menu when it can be this colour, else the server's."""
        chosen = k_menu.get(main.get("paint")) if isinstance(main.get("paint"), str) else None
        if chosen is not None and shop_.paint_fits(chosen, color):
            return chosen
        return shop_.tie_paint(color, paints or [], avoid_paints)

    o_menu = shop.o_by_label if shop else {}
    p_menu = shop.p_by_label if shop else {}
    if o_menu and main.get("type") == "paint" and shop_.asks_wallpaper(prompt, wall_want):
        # Wallpaper was asked for and the shop has some: the model's paint becomes the closest
        # wallpaper (its colour stands in for a colour the request did not name).
        paint = _hex(main.get("color"))
        main = {"type": "shop_oboy", "want_color": paint} if paint else {"type": "shop_oboy"}
    if o_menu and main.get("type") in ("shop_oboy", "oboy"):
        # A shop's wallpaper, never an invented pattern while the shop has one (an old-style answer is
        # turned into the closest product).
        if main.get("type") == "shop_oboy":
            want = shop_._model_want(main, wall_want)
            label = main.get("id") if main.get("id") is not None else ""
        else:
            old = shop_.from_old_oboy(main)
            want = shop_.Wanted(wall_want.colors or old.colors, wall_want.patterns or old.patterns, wall_want.tone)
            label = None
        item = shop_.pick(label, o_menu, want, "oboy", plan.shop_notes, warn, asked=wall_asked)
        plan.walls["main"] = shop_.wallpaper_entry(item)
    elif main.get("type") == "shop_oboy" and _hex(main.get("want_color")):
        # No wallpaper offered (none in the shop, or a bathroom): the colour it wanted, painted.
        color = _hex(main.get("want_color"))
        plan.walls["main"] = shop_.paint_entry(color, paint_for(color))
    elif main.get("type") == "shop_oboy":
        warn("Do'konda oboy yo'q, devor o'zgarmadi")
    elif main.get("type") == "oboy" and main.get("pattern") in OBOY_PATTERNS:
        base, accent = _hex(main.get("base_color")), _hex(main.get("accent_color"))
        if base and accent:
            plan.walls["main"] = {"type": "oboy", "pattern": main["pattern"], "base_color": base, "accent_color": accent}
        else:
            warn("Oboy ranglari noto'g'ri, o'tkazib yuborildi")
    elif main.get("type") == "paint" or ("color" in main and "type" not in main):
        color = _hex(main.get("color"))
        if color:
            plan.walls["main"] = shop_.paint_entry(color, paint_for(color))
        else:
            warn("Devor rangi noto'g'ri, o'tkazib yuborildi")
    elif main:
        warn("Devor turi noma'lum, o'tkazib yuborildi")
    accent = walls.get("accent")
    if isinstance(accent, dict) and accent.get("wall") in wall_ids and _hex(accent.get("color")):
        plan.walls["accent"] = {"wall": accent["wall"], "color": _hex(accent["color"])}

    # --- floor ---
    floor = data.get("floor")
    old_shop_floor = isinstance(floor, dict) and floor.get("type") in shop_.OLD_FLOOR_CATEGORY
    if p_menu and isinstance(floor, dict) and (floor.get("type") == "shop_floor" or old_shop_floor):
        if floor.get("type") == "shop_floor":
            item = shop_.pick(
                floor.get("id") if floor.get("id") is not None else "", p_menu,
                shop_._model_want(floor, floor_want), "pol", plan.shop_notes, warn, asked=floor_asked,
            )
        else:
            # An old-style floor (a type and a tint): the closest product of that kind.
            category = shop_.OLD_FLOOR_CATEGORY[floor["type"]]
            tint = _hex(floor.get("tint"))
            same = [i for i in p_menu.values() if i.get("category") == category]
            want = shop_.Wanted(floor_want.colors or ([tint] if tint else []), floor_want.patterns, floor_want.tone)
            item = shop_.pick(None, p_menu, want, "pol", plan.shop_notes, warn, candidates=same or None, asked=floor_asked)
        plan.floor = shop_.floor_entry(item)
    elif isinstance(floor, dict) and floor.get("type") == "shop_floor":
        warn("Do'konda pol yo'q, pol o'zgarmadi")
    elif isinstance(floor, dict) and floor.get("type") in FLOOR_TYPES:
        ftype = floor["type"]
        pattern = floor.get("pattern") if floor.get("pattern") in FLOOR_PATTERNS else None
        tint = _hex(floor.get("tint"))
        if ftype not in WOOD_FLOORS:
            if pattern or tint:
                warn("Plitka va beton polga naqsh qo'llanmaydi")
            pattern = tint = None
        elif tint and not pattern:
            pattern = "wood_strip"  # a tint is a property of the laid boards
        plan.floor = {"type": ftype, "pattern": pattern, "tint": tint}
    elif floor:
        warn("Pol turi noma'lum, o'tkazib yuborildi")

    chosen_names = {str(e.get("name")) for e in (plan.walls.get("main"), plan.floor) if isinstance(e, dict) and e.get("name")}
    plan.other_shop_names = [
        str(i["name"]) for i in [*o_menu.values(), *p_menu.values()] if i.get("name") and i["name"] not in chosen_names
    ]

    # --- lights ---
    for raw in (data.get("lights") if isinstance(data.get("lights"), list) else []):
        if len(plan.lights) >= MAX_LIGHTS:
            warn(f"Chiroqlar {MAX_LIGHTS} tagacha cheklandi")
            break
        if not isinstance(raw, dict) or raw.get("type") not in LIGHT_TYPES:
            warn("Noma'lum chiroq turi o'tkazib yuborildi")
            continue
        ltype = raw["type"]
        zone = raw.get("zone") if raw.get("zone") in zones else None
        if ltype in WALL_MOUNTED_LIGHTS:
            zone = zone if zone and zone.startswith("wall_") else first_wall_zone
        elif ltype == "floor_lamp":
            zone = _floor_lamp_zone(zone, wall_ids, [l["zone"] for l in plan.lights if l["type"] == "floor_lamp"])
        else:
            zone = zone or "center"
        plan.lights.append({"type": ltype, "zone": zone})

    # --- furniture ---
    counts: dict[str, int] = {}
    kinds: list[str | None] = []
    for raw in (data.get("furniture") if isinstance(data.get("furniture"), list) else []):
        if len(plan.furniture) >= max_furniture:
            warn(f"Mebel {max_furniture} tagacha cheklandi")
            break
        label = raw.get("id") if isinstance(raw, dict) else None
        item = furniture_by_label.get(label) if isinstance(label, str) else None
        if item is None:
            warn("Katalogda yo'q mebel o'tkazib yuborildi")
            continue
        if plan.lights and (item.get("category") == "lampa" or _LIGHT_LIKE.search(item["name"])):
            warn("Chiroq turidagi mebel o'tkazib yuborildi")
            continue
        category = item.get("category")
        role = raw.get("role") if raw.get("role") in FURNITURE_ROLES else infer_role(category, item["name"])
        if role in ONE_PER_ROOM and role in fixed_roles:
            warn("Xonada sizning o'z mebelingiz bor — ikkinchisi qo'shilmadi")
            continue
        if role in ONE_PER_ROOM and role in kinds:
            warn("Bir xil turdagi ikkinchi mebel o'tkazib yuborildi")
            continue
        # The picture's colour of this piece, when the model said it: a piece of that colour, if the
        # menu has one; failing that a quiet one, never a loud piece of another colour.
        asked_item = item
        item = _closer_in_colour(item, role, _hex(raw.get("want_color")), furniture_by_label,
                                 {f["id"] for f in plan.furniture})
        if item is not asked_item:
            plan.swapped_names.append(asked_item["name"])
        label = next((lb for lb, it in furniture_by_label.items() if it is item), label)
        if counts.get(label, 0) >= MAX_PER_ITEM:
            continue
        counts[label] = counts.get(label, 0) + 1
        plan.furniture.append(_piece_entry(item, role, _hex(raw.get("want_color"))))
        kinds.append(role)

    accent_hex = _hex(data.get("image_accent"))
    if accent_hex:
        _carry_accent(plan, accent_hex, furniture_by_label, wall_ids, accent_wall, max_furniture)

    if budget_uzs is not None:
        _fit_budget(plan, {str(i["id"]): i.get("price_uzs") for i in furniture_by_label.values()}, budget_uzs, warn)

    plan.trim = _validate_trim(data.get("trim"), warn)
    # The model names the ceiling by design only; kept from the starting style, it keeps that
    # style's colour and light strip too (the dark style's dark border ceiling).
    preset_ceiling = (starting_preset or {}).get("trim", {}).get("ceiling") or {}
    if plan.trim and plan.trim.get("ceiling", {}).get("design") == preset_ceiling.get("design") and preset_ceiling.get("settings"):
        plan.trim["ceiling"]["settings"] = copy.deepcopy(preset_ceiling["settings"])

    if plan.is_empty():
        raise DesignError("AI mos tavsiya topa olmadi. Boshqacha yozib ko'ring.")
    return plan


# A piece's colour this near (match_distance) to the picture's is "that colour"; a colour this grey
# (Lab chroma) is a quiet one that goes with any room.
FURNITURE_CLOSE = 30.0
QUIET_CHROMA = 18.0
# The roles that carry a picture's accent colour: an armchair, a rug, a cushion or vase (decor).
_ACCENT_ROLES = ("armchair", "rug", "decor")


def _piece_entry(item: dict, role: str, want: str | None = None) -> dict:
    """A piece as the plan holds it; its colours when they are known, and the picture's colour of it
    (``want_color``) so that a variant kept apart from another swaps it for one of that colour."""
    entry = {"id": item["id"], "name": item["name"], "role": role}
    if item.get("colors"):
        entry["colors"] = list(item["colors"])
    if want:
        entry["want_color"] = want
    return entry


def _chroma(hex_: str) -> float:
    _, a, b = _lab(hex_)
    return (a * a + b * b) ** 0.5


def _colour_gap(item: dict, want: str) -> float:
    """How far *item* is from *want*: its nearest colour, a later (smaller) colour counting a little less."""
    colors = item.get("colors") or []
    return min(match_distance(c, want) + 6 * n for n, c in enumerate(colors[:3])) if colors else 999.0


def _role_of(item: dict) -> str:
    return infer_role(item.get("category"), item.get("name") or "")


def _closer_in_colour(item: dict, role: str, want: str | None, by_label: dict[str, dict], taken: set) -> dict:
    """*item*, or the piece of the same role nearer to the picture's colour *want*: one of that colour
    when the menu has one, else the quietest near one (a grey sofa, not the orange one for a blue picture)."""
    if not want or not item.get("colors"):
        return item
    same = [i for i in by_label.values()
            if i.get("colors") and i["id"] not in taken and (i is item or _role_of(i) == role)]
    if item not in same:
        same.append(item)
    best = min(same, key=lambda i: _colour_gap(i, want))
    if _colour_gap(best, want) <= FURNITURE_CLOSE:
        return best
    if _chroma(item["colors"][0]) < QUIET_CHROMA:
        return item
    quiet = [i for i in same if _chroma(i["colors"][0]) < QUIET_CHROMA]
    return min(quiet, key=lambda i: _colour_gap(i, want)) if quiet else item


def _floor_lamp_zone(zone: str | None, wall_ids: list[str], taken: list[str]) -> str:
    """A floor lamp stands in a corner (prod 2026-12-19: one stood in the middle of the room): the
    corner it was given, else a corner of the wall it was given, else a free corner."""
    corners = [z for z in zones_for(wall_ids) if z.startswith("corner_")]
    if not corners:
        return zone or "center"
    if zone in corners:
        return zone
    if zone and zone.startswith("wall_"):
        wall = zone[len("wall_"):]
        own = [c for c in corners if wall in c[len("corner_"):].split("_")]
        free = [c for c in own if c not in taken]
        if free or own:
            return (free or own)[0]
    return next((c for c in corners if c not in taken), corners[0])


def _carry_accent(
    plan: DesignPlan, accent: str, by_label: dict[str, dict], wall_ids: list[str], accent_wall: str | None,
    max_furniture: int,
) -> None:
    """Make the picture's accent colour (a green armchair, cushions) show in the room: a piece of the plan
    that has it already; else a piece of an accent role swapped for (or, with room, joined by) one of that
    colour; else an accent wall in it. ``plan.accent`` says which, and the image notes say it plainly."""
    family = color_family(accent)
    # Of the accent's colour: near it and of its family (a grey sofa is near a greyish sage, and no accent).
    near = lambda i: any(match_distance(c, accent) <= FURNITURE_CLOSE and color_family(c) == family  # noqa: E731
                         for c in (i.get("colors") or []))
    held: str | None = None
    if any(near(f) for f in plan.furniture):
        held = "furniture"
    else:
        taken = {f["id"] for f in plan.furniture}
        offers = [i for i in by_label.values() if near(i) and i["id"] not in taken and _role_of(i) in _ACCENT_ROLES]
        for n, piece in enumerate(plan.furniture):
            match = next((i for i in offers if _role_of(i) == piece["role"]), None)
            if match is not None:
                plan.furniture[n] = _piece_entry(match, piece["role"])
                held = "furniture"
                break
        if held is None and offers and len(plan.furniture) < max_furniture:
            role_rank = {r: k for k, r in enumerate(_ACCENT_ROLES)}
            pick = min(offers, key=lambda i: role_rank.get(_role_of(i), 9))
            plan.furniture.append(_piece_entry(pick, _role_of(pick)))
            held = "furniture"
    if held is None:
        main = plan.walls.get("main") or {}
        wall_colours = [main.get("color"), *(main.get("colors") or []), (plan.walls.get("accent") or {}).get("color")]
        if any(isinstance(c, str) and match_distance(c, accent) <= FURNITURE_CLOSE for c in wall_colours):
            held = "wall"
        elif "accent" not in plan.walls and wall_ids:
            wall = accent_wall if accent_wall in wall_ids else wall_ids[-1]
            plan.walls["accent"] = {"wall": wall, "color": accent}
            held = "wall"
    plan.accent = {"color": accent, "held": held}
    _honest_accent_notes(plan, accent, held)


_SENTENCE = re.compile(r"(?<=[.!?])\s+")


def _honest_accent_notes(plan: DesignPlan, accent: str, held: str | None) -> None:
    """The image notes say where the accent went: a sentence claiming it was taken, when it went to the
    walls or nowhere, is replaced by one that says so («yashil aksentlar olindi» over a room with none)."""
    if held == "furniture":
        return
    family = color_family(accent)
    word = color_name(accent)
    kept = [s for s in _SENTENCE.split(plan.image_notes or "") if s and family not in s.lower() and word not in s.lower()]
    line = (f"Rasmdagi {word} aksent do'kon mebelida topilmadi, u devorga o'tkazildi." if held == "wall"
            else f"Rasmdagi {word} aksent do'kon mebelida topilmadi.")
    plan.image_notes = " ".join([*kept, line]).strip()


def _validate_trim(raw: Any, warn) -> dict[str, Any] | None:
    """The model's trim ({"ceiling": id, "skirting": id, "cornice": id or null}) in the studio's shape.
    An unknown profile is dropped with a warning, so that part stays as the room has it; a null
    ceiling or skirting means the same. Only a null cornice is applied: a room without one."""
    if not isinstance(raw, dict):
        return None
    profiles = trim_profiles()
    trim: dict[str, Any] = {}
    for kind, wrap in (("ceiling", "design"), ("skirting", "id"), ("cornice", "id")):
        if kind not in raw:
            continue
        value = raw[kind]
        if value is None:
            if kind == "cornice":
                trim["cornice"] = None
        elif isinstance(value, str) and value in profiles[kind]:
            trim[kind] = {wrap: value}
        else:
            warn("Noma'lum shift yoki plintus profili o'tkazib yuborildi")
    return trim or None


# The furniture styles (backend/app/schemas/admin_catalog.py FURNITURE_STYLES) as the menu names
# them, and how a request names them. Neoklassika is matched before klassik, which it contains.
STYLE_LABELS: dict[str, str] = {
    "neoklassika": "Neoklassika", "klassik": "Klassik", "zamonaviy": "Zamonaviy", "hitech": "Hi-Tech",
    "minimalist": "Minimalist", "skandinav": "Skandinav", "loft": "Loft", "milliy": "Milliy",
}
# Every apostrophe a request may carry in o', g' and the like: ASCII, the Uzbek okina (ʻ), the
# curly quotes (’ ‘), the modifier apostrophe (ʼ) and a backtick.
_APOS = "['ʻ’‘ʼ`]"
_STYLE_WORDS: dict[str, re.Pattern[str]] = {
    "neoklassika": re.compile(r"neo[-\s]?klassi|neoclassic", re.I),
    "klassik": re.compile(r"(?<!neo)(?<!neo-)(?<!neo )klassi|(?<!neo)classic", re.I),
    "zamonaviy": re.compile(r"zamonaviy|modern", re.I),
    "hitech": re.compile(r"hi[-\s]?tech|xay[-\s]?tek|хай[-\s]?тек", re.I),
    "minimalist": re.compile(r"minimal", re.I),
    "skandinav": re.compile(r"skandinav|scandi", re.I),
    "loft": re.compile(r"\bloft", re.I),
    "milliy": re.compile(rf"milliy|sharqona|o{_APOS}?zbekona", re.I),
}


def styles_in_prompt(prompt: str) -> set[str]:
    """The furniture styles a request names ("hi-tech uslubida" → {"hitech"})."""
    return {style for style, words in _STYLE_WORDS.items() if words.search(prompt or "")}


def first_style_in_prompt(prompt: str) -> str | None:
    """The style a request names first, by where it appears in the text ("loft va minimalist" →
    loft); two matches at the same place go by FURNITURE_STYLES order (_STYLE_WORDS keeps it).
    Position, not FURNITURE_STYLES order, decides: in that order minimalist comes before loft, and
    the user who wrote "loft va minimalist" asked for a loft room."""
    found = [
        (m.start(), n, style)
        for n, (style, words) in enumerate(_STYLE_WORDS.items())
        if (m := words.search(prompt or ""))
    ]
    return min(found)[2] if found else None


def preset_for_style(style: str) -> dict | None:
    """The ready-made style for a furniture style: the preset with that id first (every furniture
    style has one), then the first preset whose furnitureStyle it is ("dark" is a zamonaviy preset,
    but zamonaviy has its own)."""
    presets = load_presets()
    if style in presets:
        return presets[style]
    return next((p for p in presets.values() if p["furnitureStyle"] == style), None)


_PRESET_WALLS = "ABCD"  # presets are written for a plain room, walls A-D


def _room_zone(zone: str, wall_of: dict[str, str]) -> str | None:
    """A preset zone in this room's wall ids ("corner_CD" → "corner_W3_W4"); None when the room lacks
    one of its walls."""
    if zone == "center":
        return zone
    if zone.startswith("wall_"):
        wall = wall_of.get(zone[5:])
        return f"wall_{wall}" if wall else None
    if zone.startswith("corner_") and len(zone) == 9:
        a, b = wall_of.get(zone[7]), wall_of.get(zone[8])
        return f"corner_{a}_{b}" if a and b else None
    return None


# Moods that name a ready-made style of their own rather than a furniture style, as a request
# names them, and how the starting plan is labelled. Not a bare "to'q": "to'q yashil devorlar" asks
# for a dark green wall, not the dark style. Nor a dark colour in English ("dark green walls") or
# Russian ("тёмно-зелёные"), nor curtains that darken the room ("затемняющие шторы",
# "qorong'ilashtiruvchi parda"). Uzbek is matched in Cyrillic too ("қоронғи хона").
_DARK_COLOURS = r"green|blue|navy|brown|gr[ae]y|black|red|wood|walnut|oak|olive|purple|beige|teal"
_MOOD_WORDS: dict[str, re.Pattern[str]] = {
    "dark": re.compile(
        rf"qorong{_APOS}?i(?!lash)|қоронғи(?!лаш)"
        rf"|\bdark\b(?![\s-]+(?:{_DARK_COLOURS}))|(?<![а-яё])т[её]мн(?!о-)",
        re.I,
    ),
}
MOOD_LABELS: dict[str, str] = {"dark": "Qorong'i"}


def _starting_choice(prompt: str) -> tuple[str, dict] | None:
    """The plan label and ready-made style the request names first: a furniture style's preset or a
    mood's own. Position decides, as between styles ("qorong'i loft" is the dark style, "loft,
    qorong'i" the loft one); at the same place a furniture style goes first."""
    found = [
        (m.start(), n, kind, key)
        for kind, words in ((0, _STYLE_WORDS), (1, _MOOD_WORDS))
        for n, (key, pattern) in enumerate(words.items())
        if (m := pattern.search(prompt or ""))
    ]
    if not found:
        return None
    _, _, kind, key = min(found, key=lambda f: (f[0], f[2], f[1]))
    if kind == 0:
        preset = preset_for_style(key)
        return (STYLE_LABELS.get(key, key), preset) if preset else None
    preset = load_presets().get(key)
    return (MOOD_LABELS[key], preset) if preset else None


# The ready-made style a room type starts from when the request names no style or mood: only a
# suggestion, the request's own colours and materials come first (_DEFAULT_PLAN_RULE).
# The room a request names ("zamonaviy mehmonxona", "уютная гостиная", "cozy bedroom"), for a room
# whose own type is unset. First match wins, as in room_type.GUESS_RULES ("bolalar yotoqxonasi" is
# bolalar). Not GUESS_RULES itself: it matches a bare "zal", and a request says "go'zal" (beautiful).
_PROMPT_ROOM_TYPES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (room_type, re.compile(pattern, re.I)) for room_type, pattern in (
        ("bolalar", r"bolalar|детск|\bkids?\b|children|nursery"),
        ("yotoqxona", r"yotoq|спальн|bedroom"),
        ("oshxona", r"oshxona|кухн|kitchen"),
        ("kabinet", r"kabinet|ish xona|кабинет|\bstudy\b|home office"),
        ("hammom", r"hammom|\bvanna|ванн|санузел|bathroom"),
        ("balkon", r"balkon|балкон|balcony"),
        ("dahliz", r"dahliz|koridor|коридор|прихож|hallway|corridor"),
        ("ofis", r"\bofis|офис|office"),
        ("sinf", r"\bsinf|класс|classroom|o[\'ʻ‘]quv"),
        ("mehmonxona", rf"mehmon|(?<![\w{_APOS[1:-1]}])zal(?:da|ga|ni|i)?\b|гостин|living room|lounge"),
    )
)


def room_type_in_prompt(prompt: str) -> str | None:
    """The room type a request names, or None."""
    for room_type, pattern in _PROMPT_ROOM_TYPES:
        if pattern.search(prompt or ""):
            return room_type
    return None


_ROOM_TYPE_PRESETS: dict[str, str] = {
    "mehmonxona": "zamonaviy", "oshxona": "zamonaviy",
    "yotoqxona": "skandinav", "bolalar": "skandinav", "balkon": "skandinav",
    "kabinet": "minimalist", "hammom": "minimalist",
    "ofis": "minimalist", "sinf": "minimalist", "dahliz": "zamonaviy",
}


# Not the style's name: labelled "Zamonaviy", the plan has the model write "Zamonaviy uslubda" for a
# request that named no style.
_ROOM_TYPE_PLAN_LABEL = "xona turi uchun taklif"


def _room_type_choice(room_type: str | None) -> tuple[str, dict] | None:
    """The plan label and ready-made style *room_type* starts from; None for a room of no known type."""
    preset = load_presets().get(_ROOM_TYPE_PRESETS.get(room_type or "", ""))
    return (_ROOM_TYPE_PLAN_LABEL, preset) if preset else None


def starting_preset(prompt: str, room_type: str | None = None) -> dict | None:
    """The ready-made style the model starts from for *prompt*: the one it names, else the room
    type's own, else None."""
    choice = _starting_choice(prompt) or _room_type_choice(room_type)
    return choice[1] if choice else None


def furniture_styles_for_prompt(prompt: str, room_type: str | None = None) -> set[str]:
    """The furniture styles whose pieces the menu puts first: those the request names, or, when it
    names none, the furniture style of the ready-made style it starts from (a dark room is furnished
    zamonaviy, a bedroom with no style skandinav)."""
    named = styles_in_prompt(prompt)
    if named:
        return named
    preset = starting_preset(prompt, room_type)
    return {preset["furnitureStyle"]} if preset and preset.get("furnitureStyle") else set()


def accent_wall_for(walls: list[dict], avoid: set[str] | frozenset[str] = frozenset()) -> str | None:
    """The wall an accent colour suits in this room: the one facing the door (seen on coming in), else
    a longest wall, the studio's first choice for the bed or sofa (its alongWalls tries the longest wall
    first). Never a wall with a window, nor the door's own; at random between equals, and a wall of the
    last design (*avoid*) only when no other is left. The presets all said wall C: prod put the accent
    on C in 6 designs of 6 (2026-12-18). None when no wall will do."""
    def has(w: dict, kinds: tuple[str, ...]) -> bool:
        return any(k in str(o).lower() for o in w.get("openings") or [] for k in kinds)

    # The room's elements are typed in Uzbek ("eshik", "deraza"); English kept for older data.
    window, door = ("deraza", "window"), ("eshik", "door", "arka")
    free = [w for w in walls if not has(w, window) and not has(w, door)]
    if not free:
        return None
    fresh = [w for w in free if w["id"] not in avoid] or free
    doors = [i for i, w in enumerate(walls) if has(w, door)]
    if len(walls) == 4 and doors:
        facing = [walls[(i + 2) % 4] for i in doors]
        facing = [w for w in facing if w in fresh]
        if facing:
            return random.choice(facing)["id"]
    longest = max(float(w.get("length") or 0) for w in fresh)
    return random.choice([w for w in fresh if float(w.get("length") or 0) >= longest - 0.05])["id"]


def _starting_plan(preset: dict, wall_ids: list[str], accent_wall: str | None = None) -> dict:
    """The preset's walls, floor, lights and trim as the model answers them: walls and zones in this
    room's own wall ids, by position (A is the first wall, B the second...), anything on a wall the room
    does not have left out; trim by profile id. The accent goes on *accent_wall* (accent_wall_for) when
    one is given, not on the preset's own. Works on a copy: the presets are cached."""
    wall_of = dict(zip(_PRESET_WALLS, wall_ids))
    walls = copy.deepcopy(preset["walls"])
    accent = walls.get("accent")
    if accent:
        if accent_wall in wall_ids:
            accent["wall"] = accent_wall
        elif accent.get("wall") in wall_of:
            accent["wall"] = wall_of[accent["wall"]]
        else:
            del walls["accent"]
    lights = []
    for light in preset["lights"]:
        zone = _room_zone(light["zone"], wall_of)
        if zone:
            lights.append({**light, "zone": zone})
    trim = preset["trim"]
    return {
        "walls": walls,
        "floor": copy.deepcopy(preset["floor"]),
        "lights": lights,
        "trim": {
            "ceiling": trim["ceiling"]["design"] if trim.get("ceiling") else None,
            "skirting": trim["skirting"]["id"] if trim.get("skirting") else None,
            "cornice": trim["cornice"]["id"] if trim.get("cornice") else None,
        },
    }


# The catalog files pieces under five rooms only: an office and a classroom are furnished like a study.
_CATALOG_ROOM_TYPE = {"bolalar": "yotoqxona", "kabinet": "mehmonxona", "ofis": "mehmonxona", "sinf": "mehmonxona"}
_KIDS_NAME = re.compile(r"bolalar|детск|kids", re.I)
_PREFERRED_PIECES = {
    "bolalar": lambda i: bool(_KIDS_NAME.search(i.get("name_uz") or "")),
}
# Roles a room type always offers, whatever room the catalog files the piece under, ahead of the
# rest: a study borrows living-room pieces, but its desk may be filed under the bedroom. (A
# children's room needs no entry: it takes bedroom pieces, and beds and desks are filed there.)
_ALWAYS_ROLES = {
    "kabinet": ("desk", "desk_chair", "shelf"),
    "ofis": ("desk", "desk_chair", "shelf"),
    "sinf": ("desk", "desk_chair", "shelf"),
}
MAX_ALWAYS_PER_ROLE = 3
# A study's shelf is one for books: not a chest of drawers or a display case (infer_role's "shelf"
# takes those too), and not a kitchen's or a bathroom's. A book cupboard ("kitob shkafi") is one.
_STUDY_SHELF = re.compile(r"javon|stellaj|kitob|bookcase|стеллаж|книж|для книг", re.I)
_WET_ROOM_NAME = re.compile(r"oshxona|hammom|vanna|кухон|ванн", re.I)


def _always_role(item: dict, roles: tuple[str, ...]) -> str | None:
    name = item.get("name_uz") or ""
    role = infer_role(item.get("category"), name)
    if role in ("desk", "desk_chair") and role in roles:
        return role
    if "shelf" in roles and _STUDY_SHELF.search(name) and not _WET_ROOM_NAME.search(name) \
            and item.get("room_type") not in ("oshxona", "hammom"):
        return "shelf"
    return None


def always_offered(items: list[dict], room_type: str | None, prompt: str = "", has_image: bool = False) -> list[dict]:
    """The pieces *room_type* always offers from any room (_ALWAYS_ROLES): up to
    MAX_ALWAYS_PER_ROLE of each role, those of a style the request names first."""
    roles = _ALWAYS_ROLES.get(room_type or "", ())
    if not roles:
        return []
    wanted = furniture_styles_for_prompt(prompt, None if has_image else room_type)
    by_role: dict[str, list[dict]] = {role: [] for role in roles}
    for item in items:
        role = _always_role(item, roles)
        if role:
            by_role[role].append(item)
    return [
        item for role in roles
        for item in sorted(by_role[role], key=lambda i: 0 if wanted & set(i.get("styles") or []) else 1)[:MAX_ALWAYS_PER_ROLE]
    ]


# The catalog rooms a seller's type is made for, when the piece is filed under no room (the Studio's
# lib/furnitureRoomFit CATEGORY_ROOMS, #555): taken as "every room", an office desk was offered for the
# bathroom. A children's piece is a children's room's alone (the Studio's mebelForRoom): not the parents'
# bedroom's, nor a room of no known type's.
_CATEGORY_ROOMS = {"ofis": {"mehmonxona", "yotoqxona"}}
_KIDS_ONLY_CATEGORY = "bolalar"


def fits_room_by_category(item: dict, room_type: str | None) -> bool:
    """May *item* be offered for a room of *room_type* at all, by its seller's type?"""
    category = item.get("category")
    if category == _KIDS_ONLY_CATEGORY:
        return room_type == "bolalar"
    rooms = _CATEGORY_ROOMS.get(category or "")
    if rooms and item.get("room_type") is None and room_type is not None:
        return _CATALOG_ROOM_TYPE.get(room_type, room_type) in rooms
    return True


def furniture_menu(
    items: list[dict], room_type: str | None, prompt: str = "", has_image: bool = False,
    with_prices: bool = False,
) -> tuple[list[str], dict[str, dict]]:
    """The catalog as short labelled lines for the prompt, and the label -> item map.

    Pieces made for this room type (and those for every room) come first, so a long catalog is
    cut where it matters least; among them, pieces of a style the request names come first, so
    they are not the ones cut. With a photo the room type's own style does not count: the photo is
    the style. Each line names the piece's styles; an unstyled piece suits any.
    """
    wanted = furniture_styles_for_prompt(prompt, None if has_image else room_type)
    # The catalog has no children's room or study (schemas/admin_catalog.py ROOM_TYPES): a children's
    # room takes bedroom pieces, children's ones first; a study takes living-room pieces, plus its
    # desk, desk chair and shelf from any room, those first.
    catalog_type = _CATALOG_ROOM_TYPE.get(room_type or "", room_type)
    preferred = _PREFERRED_PIECES.get(room_type or "")

    def always_rank(i: dict) -> int:
        return 0 if i["id"] in always else 1

    def rank(i: dict) -> int:
        # A room of no known type is any room: every room's pieces fit it.
        return 0 if catalog_type is None or i.get("room_type") in (None, catalog_type) or always_rank(i) == 0 else 1

    def preferred_rank(i: dict) -> int:
        return 0 if preferred and preferred(i) else 1

    def style_rank(i: dict) -> int:
        return 0 if wanted & set(i.get("styles") or []) else 1

    # Shuffled first, so a catalog bigger than the prompt shows a different slice, and a different
    # choice, each time (the sort is stable and keeps this room type's pieces in front).
    # Lamps are the plan's lights, not furniture: offered here, a model picks a torsher twice.
    pool = [
        i for i in items
        if i.get("category") != "lampa" and not _LIGHT_LIKE.search(i["name_uz"]) and fits_room_by_category(i, room_type)
    ]
    random.shuffle(pool)
    always = {i["id"] for i in always_offered(pool, room_type, prompt, has_image)}
    pool.sort(key=lambda i: (rank(i), always_rank(i), preferred_rank(i), style_rank(i)))
    # With enough pieces made for this room (or for every room), the others are not offered at all:
    # a dressing table has no place in a living room.
    fitting = [i for i in pool if rank(i) == 0]
    chosen = (fitting if len(fitting) >= MIN_FITTING_PIECES else pool)[:MAX_CATALOG_IN_PROMPT]
    by_label: dict[str, dict] = {}
    lines: list[str] = []
    for n, item in enumerate(chosen, start=1):
        label = f"F{n}"
        colors = [c for c in (item.get("colors") or []) if isinstance(c, str)][:3]
        name = display_name(item["name_uz"], item.get("category"), colors)
        by_label[label] = {
            "id": item["id"], "name": name, "category": item["category"], "styles": item.get("styles") or [],
            "colors": colors, "price_uzs": item.get("price_uzs"),
        }
        size = ""
        if item.get("footprint_w") and item.get("footprint_d"):
            # The catalog stores footprints in centimetres.
            size = f", {item['footprint_w'] / 100:g}x{item['footprint_d'] / 100:g} m"
        where = {"pol": "polga", "devor": "devorga", "shift": "shiftga"}.get(item.get("placement") or "", "")
        styles = [STYLE_LABELS[st] for st in (item.get("styles") or []) if st in STYLE_LABELS]
        style = f", uslub: {', '.join(styles)}" if styles else ""
        colour = f", rangi: {color_words_uz(colors)}" if colors else ""
        price = ""
        if with_prices:
            p = item.get("price_uzs")
            price = f", narxi {round(p / 1000):,} ming so'm".replace(",", " ") if p else ", narxi noma'lum"
        lines.append(f"{label}: {name} ({item['category']}{size}{', ' + where if where else ''}{colour}{style}{price})")
    return lines, by_label


_SYSTEM = """Siz andoza.ai ilovasidagi tajribali interyer dizayneri-assistentsiz. Foydalanuvchi xonasi uchun
bitta mos, uyg'un dizayn tanlaysiz. FAQAT JSON qaytaring, boshqa hech qanday matn yozmang.

Qoidalar:
- Barcha tanlovlar faqat quyida berilgan ro'yxatlardan bo'lsin. Ro'yxatda yo'q narsani o'ylab topmang.
- Ranglar '#RRGGBB' ko'rinishida. Atmosferaga mos, bir-biri bilan uyg'un palitra tuzing: devor, pol, mebel va yorug'lik BIR G'OYAGA xizmat qilsin.
- Atmosfera yorug'ligini (iliq/sovuq, yorqin/xira) chiroq turi va devor rangi orqali bering. Qorong'i atmosfera: to'q devor, to'q pol, kam va iliq chiroqlar. Yorqin: och ranglar, ko'proq yorug'lik.
- Devorni bo'yoq (paint) yoki oboy bilan qoplang. Bitta devorni boshqa rangda (accent) ajratish mumkin;
  aksent uchun xabardagi "Aksent uchun mos devor" qatoridagi devorni oling.
  Xabarda "Do'kon bo'yoqlari" ro'yxati bo'lsa, bo'yoq mahsulotini shu ro'yxatdan tanlang: "paint": "K<n>" (baza istalgan rangga
  tus beriladi; o'z rangi bor bo'yoqni faqat shu rang uchun oling). Ro'yxatning birinchi qatorini avtomatik tanlamang.
  Xabarda "Do'kon oboylari" ro'yxati bo'lsa, oboy FAQAT shu ro'yxatdan: {"type": "shop_oboy", "id": "O<n>"}; naqshli "oboy" turini ishlatmang.
  Foydalanuvchi "oboy" yoki gulli/chiziqli/geometrik naqsh so'rasa, devorga bo'yoq EMAS, shop_oboy qo'ying.
- Pol: xabarda "Do'kon pollari" ro'yxati bo'lsa, polni FAQAT shu ro'yxatdan oling: {"type": "shop_floor", "id": "P<n>"}. Hammom va oshxonada kafel.
- Do'kon mahsulotini so'rovdagi rang va naqshga qarab tanlang (qatordagi ranglar va naqsh). Aynan mosi bo'lmasa, ENG YAQININI oling
  va summary'da bitta jumla bilan ayting: "Do'konda <so'ralgan narsa> yo'q, eng yaqini: <mahsulot nomi>". shop_oboy va shop_floor'ga
  o'zingiz xohlagan rangni "want_color" ('#RRGGBB') va naqshni "want_pattern" qilib ham yozing.
- Chiroq: odatda 1 ta asosiy (markazda) va 1-3 ta yordamchi. Devor chiroqlari (bra, bath) faqat devorga: zone = wall_<devor id>.
- Mebel: xona turi va o'lchamiga mos narsalar tanlang; soni xabarda "Mebel soni" qatorida beriladi, undan oshirmang va kamaytirmang. Faqat xona turiga mos narsalarni oling va bir xil turdan (masalan ikkita divan) ikkitasini tanlamang. Mebellarni TURLICHA tanlang: har safar bir xil to'plamga yopishib qolmang, katalogdagi boshqa mos narsalarga ham e'tibor bering. Chiroq turini (lyustra, torsher, bra) mebel sifatida qaytadan tanlamang.
  Har bir mebelga vazifa (role) bering, "Vazifalar" qatoridan. Joyini o'zimiz hisoblaymiz.
  Mebel qatorida "uslub: ..." bo'lsa, u shu uslubga mos. So'rovda yoki rasmda uslub aniq bo'lsa (masalan neoklassika, hi-tech, milliy), mebelni avval shu uslubdagilardan tanlang. Uslubi yozilmagan mebel hamma uslubga mos. Mos uslubdagi mebel bo'lmasa, eng yaqinini oling.
  Vazifalar: sofa (divan), armchair (kreslo), coffee_table (jurnal stoli), tv_unit (TV tumba), dining_table (ovqat stoli), dining_chair (ovqat stuli, bitta model tanlang: sonini o'zimiz belgilaymiz), bed (karavot), nightstand (tumbochka), desk (yozuv stoli), desk_chair (ish stuli), wardrobe (shkaf), shelf (javon, stellaj), decor (bezak), rug (gilam), bathtub (vanna), sink (rakovina), toilet (unitaz), shower (dush, dush kabina), bidet (bide).
- Shift profili (trim.ceiling), plintus (trim.skirting) va galtel (trim.cornice): faqat xabardagi ro'yxatlardan. cornice null bo'lsa galtel qo'yilmaydi.
- Bolalar xonasi: yumshoq pastel ranglar (to'yingan, qichituvchi emas), yorqinlik yuqori, qarama-qarshilik past.
- title: 2-4 so'zli nom.
- summary: 2-3 jumla, O'zbek tilida, nima uchun shunday tanlaganingizni tushuntiring. Uni ENG OXIRIDA, hamma narsani tanlab bo'lgach yozing.
  summary FAQAT siz yuqorida tanlagan narsalarni tasvirlasin: devor va pol rangini/materialini, tanlangan chiroq va mebel nomlarini.
  Bitta jumlada tanlangan mebelni nomi bilan sanang (masalan "Chester divan, Barokko kreslo"). Ichki belgilarni
  (F1, F2, O1, P1, K1, wall_A, corner_C_D, led_panel) summary'da yozmang. Do'kon oboyi va polini nomi bilan ayting.
  Tanlamagan narsangizni (ro'yxatdagi boshqa mebel, boshqa rang, boshqa pol) tilga olmang va va'da bermang.
  Chiroqning RANGINI tanlab bo'lmaydi; mebelning rangi faqat katalog qatoridagi "rangi" — boshqa rang bermang ("oltin chiroq" demang).
  Agar so'rovdagi biror narsani bajarib bo'lmasa (masalan, "oltin detallar"), buni yashirmang: nima qilganingizni ayting
  (masalan, "oltin rang faqat devor aksentida aks etdi") yoki shu narsa haqida jim turing.

JSON shakli:
{
  "title": "...",
  "walls": {
    "main": {"type": "paint", "color": "#RRGGBB", "paint": "K1"}  yoki  {"type": "shop_oboy", "id": "O1", "want_color": "#RRGGBB", "want_pattern": "<naqsh>"}
            yoki (faqat do'kon oboylari ro'yxati bo'lmasa) {"type": "oboy", "pattern": "<oboy naqshi>", "base_color": "#RRGGBB", "accent_color": "#RRGGBB"},
    "accent": {"wall": "<devor id>", "color": "#RRGGBB"}   (ixtiyoriy, bo'lmasa null; devor id "Devorlar" ro'yxatidan)
  },
  "floor": {"type": "shop_floor", "id": "P1", "want_color": "#RRGGBB"}  yoki (do'kon pollari bo'lmasa, yoki beton pol) {"type": "<pol turi>", "pattern": "<yog'och pol naqshi yoki null>", "tint": "#RRGGBB yoki null"},
  "lights": [{"type": "<chiroq turi>", "zone": "<zona>"}],
  "furniture": [{"id": "F1", "role": "<vazifa>", "want_color": "#RRGGBB (rasm bo'lsa: shu mebelning rasmdagi rangi)"}],
  "trim": {"ceiling": "<shift profili yoki null>", "skirting": "<plintus profili yoki null>", "cornice": "<galtel profili yoki null>"},
  "image_accent": "#RRGGBB yoki null (faqat rasm bo'lsa: rasmdagi aksent rang — kreslo, yostiq, gilam)",
  "summary": "..."
}
Pol naqshi va tint faqat parquet va laminate uchun; plitka va beton uchun null."""


_IMAGE_DEFAULT_PROMPT = "Rasmdagi interyer uslubini shu xonada takrorlang."
_IMAGE_INSTRUCTIONS = (
    "Foydalanuvchi ilhom rasmini yubordi. Rasmdan uslubni o'qing: devor rangi yoki oboy, "
    "pol turi va naqshi, chiroqlar kayfiyati, mebel turlari. Faqat yuqoridagi menyudan eng "
    "yaqinini tanlang. Foydalanuvchi matni rasmdan ustun turadi. summary faqat tanlangan "
    "dizaynni tasvirlasin. JSON ga qo'shimcha \"image_notes\" maydonini qo'shing: unda "
    "rasmdan nimani olganingizni va katalogda nima topilmaganini ochiq ayting (1-3 gap). "
    "Rasmda xona bo'lmasa ham, undagi ranglar va kayfiyatdan foydalaning.\n"
    "Mebelni rasmdagi rangiga qarab tanlang: katalog qatoridagi \"rangi\" rasmdagiga eng yaqin bo'lsin "
    "(rasmda oq divan bo'lsa, oq yoki och divan; to'q sariq yoki qizilini EMAS). Mos rangli bo'lmasa, neytral "
    "(oq, bej, kulrang) mebelni oling. Har bir mebelga rasmdagi rangini \"want_color\" qilib yozing. "
    "Rasmda aksent rang (masalan yashil kreslo, yostiqlar, gilam) bo'lsa, uni \"image_accent\": \"#RRGGBB\" "
    "qilib yozing va shu rangdagi kreslo yoki gilamni katalogdan oling. "
    "Rasmda naqshli oboy bo'lsa, do'kon oboylaridan naqshi bir xilini (geometrik, gulli, yo'l-yo'l) oling."
)


# A bedroom this small has no room for a double bed and a passage around it: the model, left alone,
# still picks the 160-180 cm bed and a full wardrobe. Under 10 m2, or under 2.6 m across.
_SMALL_BEDROOM_TYPES = ("yotoqxona", "bolalar")
_SMALL_BEDROOM_AREA = 10.0
_SMALL_BEDROOM_SIDE = 2.6
_SMALL_BEDROOM_LINE = (
    "Xona kichik: bir kishilik karavot (eni 120 sm gacha) va tor shkaf tanlang, "
    "mebelni kamroq oling, o'tish joyi qolsin."
)


def _is_small_bedroom(room: dict, area: float) -> bool:
    if room.get("room_type") not in _SMALL_BEDROOM_TYPES:
        return False
    return area < _SMALL_BEDROOM_AREA or min(room["width"], room["depth"]) < _SMALL_BEDROOM_SIDE


def build_user_message(
    prompt: str, room: dict, light_menu: str, furniture_lines: list[str], has_image: bool = False,
    shop: ShopMenus | None = None, variant_lines: list[str] | None = None,
    avoid_accent: frozenset[str] = frozenset(), budget_uzs: int | None = None,
) -> str:
    walls = "; ".join(
        f"{w['id']} {w['length']:g} m" + (f" ({', '.join(w['openings'])})" if w["openings"] else "")
        for w in room["walls"]
    )
    room_type = room.get("room_type") or "xona turi noma'lum"
    area = room.get("area") or room["width"] * room["depth"]
    lo, hi = furniture_budget(area)
    profiles = trim_profiles()
    accent_wall = accent_wall_for(room["walls"], avoid_accent)
    return "\n".join([
        f"Foydalanuvchi so'rovi: {prompt.strip()}",
        "",
        *([*variant_lines, ""] if variant_lines else []),
        f"Xona: {room['name']} ({room_type}), "
        f"o'lchami {room['width']:g} x {room['depth']:g} m, shift {room['ceiling_h']:g} m.",
        f"Devorlar (id va uzunligi): {walls}",
        f"Mebel soni: {lo}-{hi} ta (xona {area:.1f} m2).",
        *(
            [f"Byudjet: tanlangan mebel jami narxi {budget_uzs:,} so'mdan oshmasin (narxi noma'lum mebelni olmang).".replace(",", " ")]
            if budget_uzs else []
        ),
        *([_SMALL_BEDROOM_LINE] if _is_small_bedroom(room, area) else []),
        *(
            [
                f"Sizniki (foydalanuvchining o'z mebellari, xonada qoladi): {', '.join(sorted(room['owned_roles']))}. "
                "Ularni o'zgartirmang va shu turdagi (divan, karavot) ikkinchisini qo'shmang."
            ]
            if room.get("owned_roles") else []
        ),
        f"Zonalar: {', '.join(zones_for([w['id'] for w in room['walls']]))}",
        *([f"Aksent uchun mos devor (aksent qo'ysangiz): {accent_wall}"] if accent_wall else []),
        "",
        *(
            [f"Pol turlari: {', '.join(FLOOR_TYPES)}", f"Yog'och pol naqshlari: {', '.join(FLOOR_PATTERNS)}"]
            if not (shop and shop.p_lines) else ["Pol turlari: faqat beton uchun concrete; qolgani do'kon pollaridan"]
        ),
        *(
            [f"Oboy naqshlari: {', '.join(p for p in OBOY_PATTERNS if p != 'bolalar')} (bolalar: faqat bolalar xonasi uchun)"]
            if not (shop and shop.o_lines) else []
        ),
        f"Chiroq turlari: {light_menu}",
        f"Shift profillari: {', '.join(profiles['ceiling'])}",
        f"Plintus profillari: {', '.join(profiles['skirting'])}",
        f"Galtel profillari: {', '.join(profiles['cornice'])}",
        "",
        *_style_guidance(
            prompt, [w["id"] for w in room["walls"]], room.get("room_type"), has_image,
            accent_wall=accent_wall, variant=bool(variant_lines),
        ),
        *(["Do'kon oboylari (nomi — ranglari, naqshi; rulon eni; narxi ming so'm/rulon):", *shop.o_lines, ""] if shop and shop.o_lines else []),
        *(["Do'kon pollari (nomi — ranglari, naqshi; turi; narxi ming so'm/m²):", *shop.p_lines, ""] if shop and shop.p_lines else []),
        *(["Do'kon bo'yoqlari (nomi — rangi; do'kon; narxi ming so'm):", *shop.k_lines, ""] if shop and shop.k_lines else []),
        "Mebel katalogi:",
        *(furniture_lines or ["(katalogda mebel yo'q: furniture bo'sh qolsin)"]),
    ])


# «Boshqa variant»: the same request again, after the designs it gave. Without this the model, at
# temperature 0.7 and held to a named style's plan, gave the same walls, accent, floor and lights three
# times running (prod 2026-12-18, minimalism and Scandinavian requests).
_VARIANT_RULE = (
    "Bu \"Boshqa variant\" so'rovi: foydalanuvchi oldingi variant(lar)ni ko'rdi va BOSHQASINI istaydi. "
    "So'rov va uslubdan chiqmang, lekin oldingilarni TAKRORLAMANG: devorga sezilarli boshqa rang (yoki oboy), "
    "boshqa pol, boshqa chiroqlar to'plami va boshqa mebel tanlang."
)
_VARIANT_PLAN_RULE = (
    "Bu reja uslubning shift va plintusini beradi; devor, pol va chiroqlarni shu uslub ruhida, lekin oldingi "
    "variantlardan farqli tanlang."
)
_MAX_AVOID = 3


def variant_lines(avoid: list[dict], catalog: ShopCatalog | None) -> list[str]:
    """The lines telling the model which designs the user has already seen, by name, not by label. The
    entries come from the client: only a colour code, one of this room's wall ids... is said, nothing else
    of theirs reaches the prompt (a product only by the catalog's own name, a light only by its type)."""
    names: dict[str, str] = {}
    if catalog is not None:
        for item in [*catalog.wallpapers, *catalog.floors, *catalog.paints]:
            names[str(item.get("id"))] = str(item.get("name") or "")
    lines = [_VARIANT_RULE, "Oldingi variantlar:"]
    for n, a in enumerate(avoid, start=1):
        bits: list[str] = []
        if a.get("wallpaper_id") and names.get(str(a["wallpaper_id"])):
            bits.append(f"devor «{names[str(a['wallpaper_id'])]}» oboyi")
        elif wall := _hex(a.get("wall_color")):
            paint = names.get(str(a.get("paint_id") or ""))
            bits.append(f"devor bo'yoq {wall}" + (f" («{paint}»)" if paint else ""))
        accent_wall = str(a.get("accent_wall") or "")
        if re.fullmatch(r"[A-Za-z]\w{0,3}", accent_wall):
            accent = _hex(a.get("accent_color"))
            bits.append(f"aksent {accent_wall} devor" + (f" {accent}" if accent else ""))
        if a.get("floor_id") and names.get(str(a["floor_id"])):
            bits.append(f"pol «{names[str(a['floor_id'])]}»")
        elif a.get("floor_type") in (*FLOOR_TYPES, "shop_floor"):
            bits.append(f"pol {a['floor_type']}")
        lights = [t for t in (a.get("lights") or []) if t in LIGHT_TYPES]
        if lights:
            bits.append("chiroqlar: " + ", ".join(lights))
        if bits:
            lines.append(f"{n}) " + "; ".join(bits))
    return lines if len(lines) > 2 else [_VARIANT_RULE]


_STARTING_PLAN_RULE = (
    "Shu rejadan boshlang. So'rovda aniq aytilgan narsalarni o'zgartiring, qolganini saqlang. "
    "Pol turi va naqshini, chiroq turlarini sababsiz almashtirmang."
)
_NO_STYLE_GUIDANCE = (
    "Pol turini xona turi va atmosferaga qarab tanlang, har doim parket emas: oshxona va hammomda plitka, "
    "loft yoki sanoat ruhida beton.",
    "Qandil faqat klassik va neoklassik ruhda.",
    "So'ralmagan accent devor qo'ymang.",
)
# A room type's plan is a suggestion, not the user's choice: the request's colours and materials
# win over it, and none of it is held "without reason" as a named style's plan is.
_DEFAULT_PLAN_RULE = (
    "Uslub aytilmagan: quyidagi reja xona turiga qarab taklif qilingan boshlang'ich nuqta, xolos. "
    "So'rovdagi rang, atmosfera va material istaklari (masalan iliq ranglar, yorqin, to'q, yog'och) undan ustun: "
    "devor, pol va ranglarni shularga moslab o'zgartiring. So'rovda aytilmagan narsalarda shu rejaga tayaning."
)
_GOLD_WORDS = re.compile(r"oltin|zarhal|gold|золот", re.I)
_GOLD_LINE = "Oltin talab qilingan: aksent yoki oboy accent_color uchun haqiqiy oltin tus (#C9A24B yoki #B8860B)"
# Whole words only: "pochta", "ochiq oshxona" (an open kitchen) and "kam yorug'lik" (little light)
# do not ask for light colours.
_LIGHT_WORDS = re.compile(
    rf"\boch\b|\bochroq\b|\bochiq rang|\byorug{_APOS} rang|\byorug{_APOS}roq|светл|\blight\b", re.I,
)
_LIGHT_LINE = "Aksent ham och va asosiy rangga yaqin bo'lsin"
# Kitchens and bathrooms are tiled whatever the style: a preset's wooden floor is not kept there.
_TILE_ROOMS = ("oshxona", "hammom")
# Words of colour or mood in a request with no style. The room type's plan then sends no wall colours:
# the model, given a grey wall, keeps it for "iliq ranglar". Not "sokin": a calm room keeps the
# plan's calm walls (left to choose, the model painted a calm study dark grey).
_MOOD_COLOUR_WORDS = re.compile(r"\biliq\w*|\byorqin\w*|\bto'q(?:roq)?\b|\bquyuq\w*")


def _asks_for_colours(prompt: str) -> bool:
    """Whether *prompt* names a colour, a light or dark tone, or a mood ("iliq ranglar", "sokin")."""
    text = re.sub(_APOS, "'", (prompt or "").lower())
    return bool(
        _MOOD_COLOUR_WORDS.search(text) or _ANY_COLOUR.search(text)
        or _LIGHT_WORDS.search(text) or _GOLD_WORDS.search(text)
    )


def _room_type_plan(preset: dict, wall_ids: list[str], prompt: str, room_type: str | None) -> dict:
    """The room type's starting plan as a suggestion: never an accent wall nobody asked for, and no
    wall colours at all when the request has colours or a mood of its own. A wet room is tiled; a dry
    one is not (the minimalist study's tile becomes laminate)."""
    start = _starting_plan(preset, wall_ids)
    if room_type in _TILE_ROOMS:
        start["floor"] = {"type": "tile", "pattern": None, "tint": None}
    elif start["floor"].get("type") == "tile":
        start["floor"] = {"type": "laminate", "pattern": None, "tint": None}
    start["walls"].pop("accent", None)
    if _asks_for_colours(prompt):
        del start["walls"]
    return start


def _style_guidance(
    prompt: str, wall_ids: list[str], room_type: str | None = None, has_image: bool = False,
    accent_wall: str | None = None, variant: bool = False,
) -> list[str]:
    """The starting plan of the style or mood the request names; when it names none, the room type's
    own as a suggestion, with the general guidance (only that guidance for a room of no known type,
    or with a photo, which is the style itself); then the gold and light-colour lines when the request asks for them. Ends with
    a blank line."""
    choice = _starting_choice(prompt)
    default = None if choice or has_image else _room_type_choice(room_type)
    lines: list[str] = []
    if choice:
        label, preset = choice
        start = _starting_plan(preset, wall_ids, accent_wall)
        if room_type in _TILE_ROOMS:
            start["floor"] = {"type": "tile", "pattern": None, "tint": None}
        if variant:
            # Another design of the same style: the style's walls, floor and lights are what repeated.
            for key in ("walls", "floor", "lights"):
                start.pop(key, None)
        lines += [
            f"Boshlang'ich reja ({label}):",
            json.dumps(start, ensure_ascii=False),
            _VARIANT_PLAN_RULE if variant else _STARTING_PLAN_RULE,
        ]
    elif default:
        label, preset = default
        start = _room_type_plan(preset, wall_ids, prompt, room_type)
        if variant:
            for key in ("walls", "floor", "lights"):
                start.pop(key, None)
        # The rule first, so the model reads the plan as the suggestion it is.
        lines += [
            _DEFAULT_PLAN_RULE,
            f"Boshlang'ich reja ({label}):",
            json.dumps(start, ensure_ascii=False),
            *_NO_STYLE_GUIDANCE,
        ]
    else:
        lines += list(_NO_STYLE_GUIDANCE)
    if _GOLD_WORDS.search(prompt or ""):
        lines.append(_GOLD_LINE)
    if _LIGHT_WORDS.search(prompt or ""):
        lines.append(_LIGHT_LINE)
    return [*lines, ""]


def menu_labels(by_label: dict[str, dict], menus: ShopMenus | None) -> dict[str, str]:
    """Every label the prompt used (F, O, P, K) and the name it stands for: the summary says names."""
    labels = {label: item["name"] for label, item in by_label.items()}
    return {**labels, **(menus.labels() if menus else {})}


async def design_room(
    prompt: str, room: dict, furniture_items: list[dict], *, user_id: str,
    image: PreparedImage | None = None, shop: ShopCatalog | None = None,
    avoid: list[dict] | None = None, wants: tuple[shop_.Wanted, shop_.Wanted] | None = None,
    budget_uzs: int | None = None,
) -> DesignPlan:
    """The plan for *room* from *prompt*, and from *image* when the user sent an
    inspiration picture. Raises DesignError when the answer is unusable;
    BudgetExceededError and provider errors pass through for the router to report.

    With an image the daily limit is the router's own pool, so it is not counted
    against the text designer's here (user_id=None).

    *avoid* are the designs the user has already seen for this request («Boshqa variant»): their
    wallpaper and floor are not offered again, the model is told what they were, and it answers at a
    higher temperature.

    *budget_uzs*, or else a budget the request's words name (``budget_in_prompt``), caps what the chosen
    furniture costs together: the model sees the prices and is told the cap, and validation drops what
    would go over it (tahlil 15).

    *wants* (walls, floor), when given, is what the plan's shop products are held to instead of what the
    request's words ask: a three-variant concept's own wall and floor (its name «Terrakota Yashil» is not
    a wish for a green floor)."""
    avoid = [a for a in (avoid or []) if isinstance(a, dict)][-_MAX_AVOID:]
    avoid_ids = frozenset(str(a[k]) for a in avoid for k in ("wallpaper_id", "floor_id", "paint_id") if a.get(k))
    avoid_paints = frozenset(str(a["paint_id"]) for a in avoid if a.get("paint_id"))
    avoid_accent = frozenset(str(a["accent_wall"]) for a in avoid if a.get("accent_wall"))
    variant = variant_lines(avoid, shop) if avoid else None
    budget = budget_uzs if budget_uzs is not None else budget_in_prompt(prompt)
    lines, by_label = furniture_menu(
        furniture_items, room.get("room_type"), prompt, has_image=image is not None, with_prices=budget is not None,
    )
    light_menu = ", ".join(f"{k} ({v})" for k, v in LIGHT_TYPE_NAMES.items())
    message_prompt = prompt if image is None else (prompt or _IMAGE_DEFAULT_PROMPT)
    menus = shop_.shop_menus(shop, prompt, room.get("room_type"), avoid_ids=avoid_ids, wants=wants)
    extra = {"variant_lines": variant, "avoid_accent": avoid_accent, "budget_uzs": budget}
    if image is None:
        content: str | list[dict] = build_user_message(message_prompt, room, light_menu, lines, shop=menus, **extra)
    else:
        text = build_user_message(message_prompt, room, light_menu, lines, has_image=True, shop=menus, **extra)
        content = [
            {"type": "image", "source": {"type": "base64", "media_type": image.media_type, "data": image.data_b64}},
            {"type": "text", "text": text + "\n\n" + _IMAGE_INSTRUCTIONS},
        ]
    response = await call_llm(
        model=settings.AI_MODEL_BUILDER,
        system=_SYSTEM,
        messages=[{"role": "user", "content": content}],
        max_tokens=2500,
        user_id=user_id if image is None else None,
        model_type="builder",
        timeout=60.0,
        max_retries=2,
        temperature=0.95 if avoid else 0.7,
    )
    text = "".join(b.text for b in response.content if getattr(b, "type", None) == "text")
    usage = getattr(response, "usage", None)
    log.info(
        "ai_design.answered", chars=len(text),
        input_tokens=getattr(usage, "input_tokens", None), output_tokens=getattr(usage, "output_tokens", None),
        shop_wallpapers=len(menus.o_lines), shop_floors=len(menus.p_lines),
    )
    area = room.get("area") or room["width"] * room["depth"]
    start = starting_preset(message_prompt, None if image else room.get("room_type"))
    plan = validate_plan(
        extract_json(text), by_label, [w["id"] for w in room["walls"]], furniture_budget(area)[1],
        starting_preset=start, fixed_roles=frozenset(room.get("owned_roles") or ()),
        shop=menus, paints=shop.paints if shop else None, prompt=prompt, avoid_paints=avoid_paints,
        accent_wall=accent_wall_for(room["walls"], avoid_accent), wants=wants, budget_uzs=budget,
    )
    plan.style = start["id"] if start else None
    # Three-concept runs reconcile the original request after substitutions in the runner.
    # The single-plan path also covers image upload, Pinterest and a fallback from a failed draw.
    if wants is None and room.get("room_type") == "mehmonxona":
        from app.services.ai_concept_fidelity import align_furniture

        result = {"furniture": plan.furniture, "warnings": plan.warnings}
        align_furniture(result, prompt, room, furniture_items, budget)
        if result["furniture"] != plan.furniture:
            plan.furniture = result["furniture"]
            if budget is not None:
                plan.furniture_total_uzs = result["furniture_total_uzs"]
            plan.summary = describe_plan(plan)
    # The summary must say only what the plan holds: the model promises colours it cannot apply and
    # pieces that validation dropped. Where it does, those sentences go, or when nothing honest is
    # left, the plan's own description is shown instead.
    wrong = reconcile_summary(
        plan, [item["name"] for item in by_label.values()], {item["name"]: item["styles"] for item in by_label.values()},
        menu_labels(by_label, menus),
    )
    if wrong:
        # Trimmed: only the false sentences went, the model's other words are kept.
        replaced = plan.summary == describe_plan(plan)
        log.info("ai_design.summary_replaced" if replaced else "ai_design.summary_trimmed", problems=wrong)
    if plan.swapped_names and names_swapped_out(plan.summary, plan):
        log.info("ai_design.summary_replaced", problems=["names a piece swapped for its colour"])
        plan.summary = describe_plan(plan)
    if plan.image_notes:
        plan.image_notes = clean_image_notes(plan.image_notes, menu_labels(by_label, menus), plan)
    # The closest-product notes the server wrote itself, unless the model already said it.
    if plan.shop_notes and "eng yaqin" not in plan.summary.lower():
        plan.summary = " ".join([plan.summary.strip(), *plan.shop_notes]).strip()
    return plan
