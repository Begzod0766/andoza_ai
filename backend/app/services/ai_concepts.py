"""Three design concepts for one request, and keeping the three plans apart.

Spec 2026-12-18 «AI o'zi chizgan ilhom va 3 ta variant»: a designer looks for inspiration first, then
designs. One text call writes three short concepts — safe, bold, unexpected — each with a palette,
what it wants of the walls and floor, and an English prompt for the picture the AI then draws. The
picture goes through the image-design pipeline, which picks real shop products for it.

The owner's main complaint was repetition, so variety wins over likeness to the picture: as each
plan is ready, ``diversify`` makes sure it repeats neither the floor nor the wall covering of a plan
already shown, taking the next-closest shop product of the same kind instead.

The shop is described to the concept call only as counts and colour words (``shop_brief``): no
product names, no menu labels, so a concept is buildable without tying it to a product yet.
"""
from __future__ import annotations

import math
import re
from dataclasses import asdict, dataclass, field
from types import SimpleNamespace
from typing import Any

import structlog

from app.config import settings
from app.services.ai_design_shop import (
    ShopCatalog,
    Wanted,
    closest,
    floor_entry,
    paint_entry,
    tie_paint,
    wallpaper_entry,
)
from app.services.ai_design_text import describe_plan
from app.services.ai_designer import DesignError, extract_json
from app.services.llm import call_llm
from app.services.product_description import (
    FLOOR_CATEGORIES,
    PATTERN_WORDS_UZ,
    color_words_uz,
    hex_distance,
    match_distance,
)

log = structlog.get_logger(__name__)

KINDS = ("safe", "bold", "unexpected")
KIND_NAMES_UZ = {"safe": "Xavfsiz", "bold": "Jasur", "unexpected": "Kutilmagan"}
# Two wall colours nearer than this read as the same colour in a room.
SAME_COLOUR = 10.0
_HEX = re.compile(r"^#?[0-9a-fA-F]{6}$")
_NAME_MAX = 40
_IDEA_MAX = 160
_PROMPT_MAX = 700


@dataclass
class Concept:
    kind: str
    name: str
    idea: str
    palette: list[str]
    # {"kind": "paint" | "wallpaper", "color": hex, "pattern": str | None}
    wall: dict[str, Any]
    # {"category": "laminat" | "parket" | "plitka", "color": hex}
    floor: dict[str, Any]
    image_prompt: str
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "Concept":
        return cls(**{k: data[k] for k in ("kind", "name", "idea", "palette", "wall", "floor", "image_prompt")})


# Used when the model gave fewer than three, or two that look the same: one per kind, each from a
# different colour family so it never repeats another of the set.
_SPARE: dict[str, list[dict]] = {
    "safe": [
        {"name": "Oq devor va eman", "idea": "Tabiiy yorug'lik oq devorlar va och rangli eman polga iliq tus beradi.",
         "palette": ["#f3efe7", "#d8c3a5", "#8b6b4a"], "wall": {"kind": "paint", "color": "#f3efe7", "pattern": None},
         "floor": {"category": "laminat", "color": "#c8a77e"},
         "image_prompt": "a calm room with warm white walls, light oak floor, soft daylight, linen textiles"},
        {"name": "Sokin bej tuslari", "idea": "Kulrangga moyil och bej devorlar yong'oq rangidagi parket bilan uyg'unlashadi.",
         "palette": ["#e4ddd3", "#b9aa98", "#6d5a48"], "wall": {"kind": "paint", "color": "#e4ddd3", "pattern": None},
         "floor": {"category": "parket", "color": "#9a7656"},
         "image_prompt": "a cosy room with greige walls, walnut-tone parquet floor, simple modern furniture"},
    ],
    "bold": [
        {"name": "Zumrad va jez", "idea": "To'q zumrad rangli devor fonida jez bezaklar va yog'och pol yanada ajralib turadi.",
         "palette": ["#1f5e4f", "#e9e2d4", "#b08a4a"], "wall": {"kind": "paint", "color": "#1f5e4f", "pattern": None},
         "floor": {"category": "parket", "color": "#7a5634"},
         "image_prompt": "a bold room with deep emerald green walls, dark wood floor, brass accents, velvet sofa"},
        {"name": "Ko'k va xantal rangi", "idea": "To'q ko'k devorlar fonida xantal rangidagi bezaklar ko'zga tashlanadi.",
         "palette": ["#24345c", "#d9a53a", "#efe9de"], "wall": {"kind": "paint", "color": "#24345c", "pattern": None},
         "floor": {"category": "laminat", "color": "#b58e62"},
         "image_prompt": "a high-contrast room with navy blue walls, mustard yellow accents, honey oak floor"},
    ],
    "unexpected": [
        {"name": "G'isht rang va yashil", "idea": "G'isht rangidagi devor mayin kulrang-yashil matolar bilan uyg'unlashadi.",
         "palette": ["#b8644a", "#9caf88", "#efe6da"], "wall": {"kind": "paint", "color": "#b8644a", "pattern": None},
         "floor": {"category": "plitka", "color": "#d9cbb8"},
         "image_prompt": "an unexpected room with terracotta walls, sage green textiles, pale stone tile floor"},
        {"name": "Naqshli gulqog'oz va yog'och", "idea": "Geometrik naqshli gulqog'oz tabiiy yog'och pol bilan uyg'unlashadi.",
         "palette": ["#d8cfc0", "#4f6d7a", "#a47b55"], "wall": {"kind": "wallpaper", "color": "#d8cfc0", "pattern": "geometric"},
         "floor": {"category": "laminat", "color": "#a47b55"},
         "image_prompt": "a room with geometric patterned wallpaper in muted blue and beige, natural wood floor"},
    ],
}


# --- the shop, in words ---------------------------------------------------------------------------

def shop_brief(shop: ShopCatalog | None) -> str:
    """What the shop has, as the concept call sees it: kinds and colours, never a product's name or a
    menu label. Kept short (≤ 1 200 characters)."""
    if shop is None or not (shop.wallpapers or shop.floors or shop.paints):
        return "Do'kon ma'lumoti yo'q: istalgan bo'yoq rangi va oddiy laminat/parket/kafel."
    lines: list[str] = []
    if shop.wallpapers:
        kinds: dict[str, set[str]] = {}
        for w in shop.wallpapers:
            pattern = PATTERN_WORDS_UZ.get(w.get("ai_pattern") or "", "naqsh noma'lum")
            words = color_words_uz((w.get("colors") or [])[:1])
            if words:
                kinds.setdefault(pattern, set()).add(words)
        parts = [f"{p} ({', '.join(sorted(c)[:4])})" for p, c in sorted(kinds.items())]
        lines.append(f"Oboylar: {len(shop.wallpapers)} ta — " + ("; ".join(parts) if parts else "turli"))
    else:
        lines.append("Oboylar: yo'q (faqat bo'yoq).")
    if shop.floors:
        by_cat: dict[str, set[str]] = {}
        for f in shop.floors:
            words = color_words_uz((f.get("colors") or [])[:1])
            by_cat.setdefault(f.get("category") or "pol", set()).update([words] if words else [])
        parts = [f"{cat} {len([f for f in shop.floors if f.get('category') == cat])} ta ({', '.join(sorted(c)[:4])})"
                 for cat, c in sorted(by_cat.items())]
        lines.append("Pol: " + "; ".join(parts))
    if shop.paints:
        lines.append(f"Bo'yoq: {len(shop.paints)} ta, istalgan rangga tonlanadi.")
    return "\n".join(lines)[:1200]


# --- the concept call -----------------------------------------------------------------------------

_SYSTEM = (
    "Siz tajribali interyer dizaynerisiz. Foydalanuvchining so'zlari ilhom manbai, qolip emas. "
    "Bitta so'rovga uchta BUTUNLAY BOSHQACHA konsepsiya taklif qilasiz:\n"
    "- safe (Asosiy variant): so'rovning eng yaqin, klassik talqini.\n"
    "- bold (Yorqin ranglar): kuchli rang yoki naqsh, aksent devor yoki oboy, yuqori kontrast. "
    "Faqat rangni to'qlashtirish yetarli emas: to'yingan rang juftligi yoki naqsh kerak.\n"
    "- unexpected (Noodatiy uyg‘unlik): so'rov ruhini saqlab, kutilmagan rang yoki material juftligi "
    "(masalan g'isht rang + kulrang-yashil, zumrad + jez, xantal + to'q ko'k, naqshli oboy + yog'och pol).\n"
    "Har uchala variantda ham mijozning aniq talablari ustun. Talab qilingan mebel, sig'im, pol turi va taqiqlarni "
    "image_prompt ichida ham aniq yozing. Masalan, mijoz laminat so'rasa faqat laminat rangini o'zgartiring. "
    "Qolgan ranglar, naqshlar va materiallar bir-biridan farq qilsin. "
    "Do'konda oboy bo'lsa, kamida bittasi oboy ishlatsin. Faqat do'konda bor turdagi pol (laminat, parket, plitka) tanlang. "
    "name va idea uchun tabiiy o'zbek tilida, lotin yozuvida yozing. "
    "Nomda asosiy rang yoki materialni aniq ayting. Tavsifda ranglar va materiallar qanday uyg'unlashishini "
    "bitta sodda, tugallangan gapda ifodalang. Masalan, «Yashil naqshlar» — «Och yog'och pol fonida "
    "gulqog'ozning yashil naqshlari yaqqol ko'rinadi.» So'zma-so'z tarjima, mavhum shior va sifatlar ro'yxatidan qoching. "
    "Sage green — kulrang-yashil, brass — jez, wallpaper — gulqog'oz. "
    "image_prompt ingliz tilida, faqat xonaning o'zini tasvirlaydi "
    "(devorlar, pol, mebel, yorug'lik, kayfiyat), matn, logotip yoki odamsiz. "
    "Faqat JSON qaytaring."
)

_FORMAT = (
    'JSON: {"concepts": [{"kind": "safe|bold|unexpected", "name": "≤ 4 so\'z", "idea": "1 jumla", '
    '"palette": ["#rrggbb", "#rrggbb", "#rrggbb"], '
    '"wall": {"kind": "paint|wallpaper", "color": "#rrggbb", "pattern": "plain|stripes|geometric|floral|damask|texture|null"}, '
    '"floor": {"category": "laminat|parket|plitka", "color": "#rrggbb"}, '
    '"image_prompt": "English, one paragraph"}]}'
)


_STYLE_NOTE_MAX = 300
_FLOOR_KIND_UZ = {"parquet": "parket", "laminate": "laminat", "tile": "kafel", "concrete": "beton"}


def style_brief(style: dict | None) -> str:
    """The ready-made style card the set was asked from, as the concept call reads it: its name, its
    description (the card's own words, sent by the studio) and its palette — walls, accent, floor — from
    the preset itself. Prod 2026-12-19: only the word «Skandinav» reached the concepts. "" for none."""
    from app.services.ai_designer import STYLE_LABELS
    from app.services.design_presets import load_presets

    if not isinstance(style, dict):
        return ""
    preset = load_presets().get(str(style.get("id") or ""))
    if preset is None:
        return ""
    label = STYLE_LABELS.get(preset.get("furnitureStyle") or "", preset["id"].capitalize())
    walls = preset.get("walls") or {}
    bits = []
    main = (walls.get("main") or {}).get("color")
    if main:
        bits.append(f"devor {color_words_uz([main])} {main}")
    accent = (walls.get("accent") or {}).get("color")
    if accent:
        bits.append(f"aksent {color_words_uz([accent])} {accent}")
    floor = preset.get("floor") or {}
    if floor.get("type"):
        tint = floor.get("tint")
        bits.append(f"pol {_FLOOR_KIND_UZ.get(floor['type'], floor['type'])}" + (f" {color_words_uz([tint])} {tint}" if tint else ""))
    note = _clip(style.get("note"), _STYLE_NOTE_MAX)
    line = f"Uslub kartasi: {label}" + (f" — {note}" if note else "")
    return line + (f" Palitrasi: {'; '.join(bits)}." if bits else "") + " Uchala konsepsiya shu uslub ruhida bo'lsin."


def _user_message(prompt: str, room: dict, shop: ShopCatalog | None, avoid: list[dict], style: dict | None = None) -> str:
    openings = sum(len(w.get("openings") or []) for w in room.get("walls") or [])
    lines = [
        f"So'rov: {prompt.strip()}",
        f"Xona turi: {room.get('room_type') or 'belgilanmagan'}; o'lchami taxminan "
        f"{room.get('width', 4):.1f}×{room.get('depth', 3):.1f} m, shift {room.get('ceiling_h', 2.7):.1f} m; "
        f"eshik/deraza: {openings} ta.",
        "Do'konda bor narsalar:",
        shop_brief(shop),
    ]
    brief = style_brief(style)
    if brief:
        lines.insert(1, brief)
    if avoid:
        seen = "; ".join(
            f"«{a.get('name')}» ({', '.join((a.get('palette') or [])[:3])})" for a in avoid[:6] if a.get("name")
        )
        if seen:
            lines.append(f"Foydalanuvchi bularni ko'rgan, ulardan boshqacha bo'lsin: {seen}.")
    lines.append(_FORMAT)
    return "\n".join(lines)


def _hex(value: Any) -> str | None:
    if isinstance(value, str) and _HEX.match(value.strip()):
        return "#" + value.strip().lstrip("#").lower()
    return None


def _clip(text: Any, limit: int) -> str:
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _parse_concept(raw: Any, available: set[str]) -> Concept | None:
    """One concept from the answer, cleaned; None when it has no kind, name or wall colour."""
    if not isinstance(raw, dict) or raw.get("kind") not in KINDS:
        return None
    wall = raw.get("wall") if isinstance(raw.get("wall"), dict) else {}
    floor = raw.get("floor") if isinstance(raw.get("floor"), dict) else {}
    wall_color = _hex(wall.get("color"))
    name = _clip(raw.get("name"), _NAME_MAX)
    if not (name and wall_color):
        return None
    palette = [h for h in (_hex(c) for c in raw.get("palette") or []) if h][:5] or [wall_color]
    category = floor.get("category") if floor.get("category") in FLOOR_CATEGORIES else None
    if category not in available:
        category = next(iter(sorted(available)), "laminat") if available else (category or "laminat")
    pattern = wall.get("pattern") if isinstance(wall.get("pattern"), str) and wall.get("pattern") != "null" else None
    return Concept(
        kind=raw["kind"],
        name=name,
        idea=_clip(raw.get("idea"), _IDEA_MAX),
        palette=palette,
        wall={"kind": "wallpaper" if wall.get("kind") == "wallpaper" else "paint", "color": wall_color, "pattern": pattern},
        floor={"category": category, "color": _hex(floor.get("color")) or palette[-1]},
        image_prompt=_clip(raw.get("image_prompt") or name, _PROMPT_MAX),
    )


def _looks_like(a: Concept, b: Concept) -> bool:
    return a.wall["kind"] == b.wall["kind"] and hex_distance(a.wall["color"], b.wall["color"]) < SAME_COLOUR


def _spare(kind: str, taken: list[Concept], available: set[str]) -> Concept:
    """A ready concept for *kind* that looks like none of *taken*."""
    options = [Concept(kind=kind, **{**s, "wall": dict(s["wall"]), "floor": dict(s["floor"])}) for s in _SPARE[kind]]
    for c in options:
        if available and c.floor["category"] not in available:
            c.floor["category"] = sorted(available)[0]
    return next((c for c in options if not any(_looks_like(c, t) for t in taken)), options[-1])


async def generate_concepts(
    prompt: str, room: dict, shop: ShopCatalog | None, avoid: list[dict] | None = None, style: dict | None = None,
) -> list[Concept]:
    """Three concepts for *prompt* in *room*, ordered safe, bold, unexpected. One paid text call, not
    counted in the builder pool (the caller charged the ai_concept pool). A kind the model left out,
    or one that looks like another, is replaced from the spare list. Raises DesignError when the answer
    has no usable concept at all."""
    response = await call_llm(
        model=settings.AI_MODEL_BUILDER,
        system=_SYSTEM,
        messages=[{"role": "user", "content": _user_message(prompt, room, shop, avoid or [], style)}],
        max_tokens=1500,
        user_id=None,
        model_type="builder",
        timeout=40.0,
        max_retries=2,
        temperature=1.0,
    )
    text = "".join(b.text for b in response.content if getattr(b, "type", None) == "text")
    data = extract_json(text)
    available = {f.get("category") for f in (shop.floors if shop else [])} & set(FLOOR_CATEGORIES)
    parsed = [c for c in (_parse_concept(r, available) for r in data.get("concepts") or []) if c]
    if not parsed:
        raise DesignError("AI konsepsiyalari o'qib bo'lmadi")
    out: list[Concept] = []
    for kind in KINDS:
        mine = next((c for c in parsed if c.kind == kind), None)
        if mine is None or any(_looks_like(mine, t) for t in out):
            log.info("ai_concepts.spare", kind=kind, reason="missing" if mine is None else "same_as_other")
            mine = _spare(kind, out, available)
        out.append(mine)
    return out


# --- holding a plan to its concept ------------------------------------------------------------------

# The wallpaper patterns a concept may ask for that paint or a plain paper cannot stand in for.
_PATTERNED = ("stripes", "geometric", "floral", "damask")


def concept_wants(concept: Concept) -> tuple[Wanted, Wanted]:
    """(walls, floor): what the concept's plan is held to in the shop — its wall colour (and its
    wallpaper's pattern), its floor colour — instead of what words in its name or idea would ask."""
    pattern = concept.wall.get("pattern") if concept.wall.get("kind") == "wallpaper" else None
    wall = Wanted([concept.wall["color"]], [pattern] if pattern in _PATTERNED else [], None)
    floor_colour = concept.floor.get("color")
    return wall, Wanted([floor_colour] if floor_colour else [], [], None)


def _described(w: dict) -> bool:
    """A shop wallpaper the designer may pick by its look: its colours read and its pattern labelled."""
    return bool(w.get("colors")) and bool(w.get("ai_pattern"))


def fit_concept_walls(plan: dict, concept: Concept, taken: list[dict], shop: ShopCatalog | None) -> list[str]:
    """A concept that wants a patterned wallpaper («geometrik oboy») gets one of the shop's, the closest in
    colour of that pattern, among wallpapers described and labelled; one another variant shows is not
    taken again while another is left. Prod 2026-12-19: both bold concepts asked for a geometric paper
    and got stripes or paint. Nothing changes when the walls have that pattern already or the shop has
    none of it. Returns what was done (for the log)."""
    pattern = concept.wall.get("pattern") if concept.wall.get("kind") == "wallpaper" else None
    if pattern not in _PATTERNED or shop is None:
        return []
    walls = plan.setdefault("walls", {})
    main = walls.get("main") or {}
    if main.get("type") == "shop_oboy" and main.get("ai_pattern") == pattern:
        return []
    of_pattern = [w for w in shop.wallpapers if _described(w) and w.get("ai_pattern") == pattern]
    if not of_pattern:
        log.info("ai_concepts.no_wallpaper_of_pattern", kind=concept.kind, pattern=pattern)
        return []
    used = {t[1] for t in (wall_key(p) for p in taken) if t[0] == "oboy"}
    fresh = [w for w in of_pattern if w["id"] not in used] or of_pattern
    pick = closest(fresh, Wanted([concept.wall["color"]], [pattern], None))
    if pick is None:
        return []
    accent = walls.get("accent")
    walls["main"] = wallpaper_entry(pick)
    if accent:
        walls["accent"] = accent
    plan["summary"] = describe_plan(SimpleNamespace(**plan))
    return [f"wallpaper {main.get('id') or main.get('type')} -> {pick['id']} ({pattern})"]


# --- keeping the plans apart ------------------------------------------------------------------------

def wall_key(plan: dict) -> tuple:
    """What the walls look like, for telling two plans apart: a wallpaper by its product, paint by its
    colour (``("paint", hex)``; two colours nearer than SAME_COLOUR are the same)."""
    main = (plan.get("walls") or {}).get("main") or {}
    if main.get("type") == "shop_oboy":
        return ("oboy", main.get("id"))
    if main.get("type") == "oboy":
        return ("oboy", main.get("pattern"), main.get("base_color"))
    if main.get("color"):
        return ("paint", main["color"])
    return ("none",)


def _same_walls(a: tuple, b: tuple) -> bool:
    if a[0] == "paint" and b[0] == "paint":
        return hex_distance(a[1], b[1]) < SAME_COLOUR
    return a == b and a != ("none",)


def _floor_id(plan: dict) -> str | None:
    floor = plan.get("floor") or {}
    return floor.get("id") if floor.get("type") == "shop_floor" else None


def _furniture_offers(furniture: list[dict], room_type: str | None) -> list[dict]:
    """The design inputs' pieces as a plan holds them, the room's own kind of piece only (no lamps)."""
    from app.services.ai_designer import _LIGHT_LIKE, display_name, infer_role

    out = []
    for f in furniture or []:
        name = f.get("name_uz") or ""
        if f.get("category") == "lampa" or _LIGHT_LIKE.search(name):
            continue
        if room_type and f.get("room_type") not in (None, room_type):
            continue
        colors = list(f.get("colors") or [])
        out.append({"id": str(f["id"]), "name": display_name(name, f.get("category"), colors),
                    "role": infer_role(f.get("category"), name), "colors": colors})
    return out


def _diversify_furniture(plan: dict, taken: list[dict], offers: list[dict], notes: list[str]) -> bool:
    """A piece another variant shows is swapped for another piece of its role, the nearest in colour
    (prod 2026-12-19: Stellaj Chicago and JS-moon in two of three variants)."""
    shown = {str(f.get("id")) for t in taken for f in t.get("furniture") or []}
    pieces = plan.get("furniture") or []
    changed = False
    for n, piece in enumerate(pieces):
        if str(piece.get("id")) not in shown:
            continue
        in_plan = {str(f.get("id")) for f in pieces}
        role = piece.get("role")
        others = [o for o in offers if o["role"] == role and o["id"] not in shown and o["id"] not in in_plan]
        if not others:
            notes.append(f"furniture {piece.get('id')} repeats: no other {role}")
            continue
        # Towards the picture's colour of the piece when the plan kept it, else the piece's own.
        want = piece.get("want_color")
        colours = [want] if want else (piece.get("colors") or next((o["colors"] for o in offers if o["id"] == str(piece.get("id"))), []))
        pick = min(others, key=lambda o: (
            min((match_distance(a, b) + 6 * k for a in colours[:1] for k, b in enumerate(o["colors"][:3])), default=50.0)))
        pieces[n] = {**piece, "id": pick["id"], "name": pick["name"], "colors": pick["colors"]}
        notes.append(f"furniture {piece.get('id')} -> {pick['id']}")
        changed = True
    return changed


def diversify(
    plan: dict, concept: Concept, taken: list[dict], shop: ShopCatalog | None,
    furniture: list[dict] | None = None, room_type: str | None = None,
) -> list[str]:
    """Change *plan* (a DesignPlan as a dict) so that neither its floor product nor its wall covering
    repeats one of *taken*, the plans already shown. Floor: the closest other shop floor of the same
    category to the concept's floor colour, else of any category. Wallpaper: the closest other one.
    Paint: the concept's palette colours in turn. A piece of furniture another plan shows: another of
    its role from *furniture* (the design inputs' pieces). Where the shop has no other, it is left and
    noted. When anything changed, the summary is rewritten from the plan so it names what is applied."""
    notes: list[str] = []
    if not taken:
        return notes
    changed = False

    taken_floors = {f for f in (_floor_id(t) for t in taken) if f}
    fid = _floor_id(plan)
    if fid and fid in taken_floors and shop is not None:
        others = [f for f in shop.floors if f["id"] not in taken_floors and f["id"] != fid]
        category = (plan.get("floor") or {}).get("category")
        same_cat = [f for f in others if f.get("category") == category]
        want = Wanted([concept.floor.get("color")] if concept.floor.get("color") else [], [], None)
        pick = closest(same_cat or others, want)
        if pick is not None:
            plan["floor"] = floor_entry(pick)
            changed = True
            notes.append(f"floor {fid} -> {pick['id']}")
        else:
            notes.append(f"floor {fid} repeats: the shop has no other")

    taken_walls = [wall_key(t) for t in taken]
    key = wall_key(plan)
    if any(_same_walls(key, t) for t in taken_walls):
        walls = plan.setdefault("walls", {})
        main = walls.get("main") or {}
        if main.get("type") == "shop_oboy" and shop is not None:
            used = {t[1] for t in taken_walls if t[0] == "oboy"} | {main.get("id")}
            want = Wanted([concept.wall["color"]], [concept.wall["pattern"]] if concept.wall.get("pattern") else [], None)
            pick = closest([w for w in shop.wallpapers if w["id"] not in used], want)
            if pick is not None:
                walls["main"] = wallpaper_entry(pick)
                changed = True
                notes.append(f"wallpaper {main.get('id')} -> {pick['id']}")
            else:
                notes.append("wallpaper repeats: the shop has no other")
        elif main.get("type") == "paint" or main.get("color"):
            for colour in [concept.wall["color"], *concept.palette]:
                if not any(_same_walls(("paint", colour), t) for t in taken_walls):
                    walls["main"] = paint_entry(colour, tie_paint(colour, shop.paints if shop else []))
                    changed = True
                    notes.append(f"paint {main.get('color')} -> {colour}")
                    break
            else:
                notes.append("paint colour repeats: no other in the palette")

    if furniture and _diversify_furniture(plan, taken, _furniture_offers(furniture, room_type), notes):
        changed = True

    if changed:
        plan["summary"] = describe_plan(SimpleNamespace(**plan))
    if notes:
        log.info("ai_concepts.diversify", kind=concept.kind, notes=notes)
    return notes


# --- the rough price --------------------------------------------------------------------------------

_M2 = re.compile(r"m2|m²|kv|м2|м²|кв", re.I)
# One can of paint covers about this much wall in two coats; a roll of wallpaper is 10.05 m long.
_PAINT_M2_PER_CAN = 25.0
_ROLL_M = 10.05
_OPENING_M2 = 1.6


def approx_price(plan: dict, room: dict, furniture_prices: dict[str, int]) -> int | None:
    """A rough total in so'm of what the plan buys from the shop: floor area × the floor's m² price,
    wallpaper rolls or paint cans for the walls, and the furniture. None when nothing has a price."""
    walls = room.get("walls") or []
    perimeter = sum(float(w.get("length") or 0) for w in walls) or 2 * (room.get("width", 4) + room.get("depth", 3))
    openings = sum(len(w.get("openings") or []) for w in walls)
    wall_area = max(perimeter * float(room.get("ceiling_h") or 2.7) - _OPENING_M2 * openings, 0.0)
    area = float(room.get("area") or room.get("width", 4) * room.get("depth", 3))
    total = 0
    priced = False

    floor = plan.get("floor") or {}
    if floor.get("price_uzs") and (floor.get("unit") is None or _M2.search(str(floor.get("unit")))):
        total += round(area * floor["price_uzs"])
        priced = True

    main = (plan.get("walls") or {}).get("main") or {}
    if main.get("type") == "shop_oboy" and main.get("price_uzs"):
        width = float(main.get("width_cm") or 53) / 100
        total += math.ceil(wall_area * 1.1 / (width * _ROLL_M)) * main["price_uzs"]
        priced = True
    elif main.get("type") == "paint" and main.get("price_uzs"):
        total += math.ceil(wall_area / _PAINT_M2_PER_CAN) * main["price_uzs"]
        priced = True

    for piece in plan.get("furniture") or []:
        price = furniture_prices.get(str(piece.get("id")))
        if price:
            total += price
            priced = True
    return total if priced else None
