"""A short description of a shop wallpaper or floor product, for the AI designer (spec 2026-12-18).

The AI room design chooses real products by what they look like, so each eligible product keeps:

  * ``ai_colors``: 1-3 dominant colours of its picture, dominant first. Worked out from the pixels:
    free and the same every time;
  * ``ai_tone``: light / mid / dark, from the dominant colour;
  * ``ai_pattern``: one word from PATTERNS. Read by one vision call, which costs money, so it runs
    only when asked for (the backfill script's ``--vision``, the task's ``AI_DESCRIBE_VISION``).

Which products are eligible is decided here too, so the backfill, the task and the designer agree:
an approved seller wallpaper in an open shop (never the admin library's), and a live laminat /
parket / plitka product with a 3D face.
"""
from __future__ import annotations

import io
import json
import math
import re
from datetime import datetime, timezone

from PIL import Image
from sqlalchemy import Select, select
from sqlalchemy.orm import selectinload

PATTERNS = (
    "plain", "texture", "stripes", "geometric", "floral", "damask", "kids",
    "wood", "stone", "marble", "concrete", "tile_plain", "mosaic",
)
TONES = ("light", "mid", "dark")
FLOOR_CATEGORIES = ("laminat", "parket", "plitka")
# How the studio and the old plan name a floor, by the shop's category.
FLOOR_TYPE_OF = {"laminat": "laminate", "parket": "parquet", "plitka": "tile"}
MAX_COLORS = 3
# A colour that covers less of the picture than this is a detail, not one of its colours.
_MIN_SHARE = 0.08
_SAMPLE_PX = 64


# --- which products ----------------------------------------------------------------------------

def eligible_wallpapers_query() -> Select:
    """Seller wallpapers the designer may offer: kind oboy, approved, with a shop that is open."""
    from app.models.store import in_open_shop
    from app.models.wallpaper import Wallpaper

    return (
        select(Wallpaper)
        .options(selectinload(Wallpaper.store))
        .where(
            Wallpaper.kind == "oboy", Wallpaper.status == "approved",
            Wallpaper.store_id.is_not(None), in_open_shop(Wallpaper),
        )
    )


def eligible_floors_query() -> Select:
    """Floor products the designer may offer: live laminat / parket / plitka. Whether one has a 3D
    face is a property (Material.texture_url), checked by ``has_face`` on each row."""
    from app.models.material import Material
    from app.models.store import material_live

    return (
        select(Material)
        .options(selectinload(Material.store))
        .where(Material.category.in_(FLOOR_CATEGORIES), material_live())
    )


def paints_query() -> Select:
    from app.models.material import Material
    from app.models.store import material_live

    return select(Material).options(selectinload(Material.store)).where(Material.category == "boyoq", material_live())


def has_face(material) -> bool:
    """A floor product the Studio can lay in 3D: a face photo, and for a tile its size."""
    if not material.texture_url:
        return False
    if material.category == "plitka":
        return bool(material.tile_w_mm and material.tile_h_mm)
    return True


# --- colours -----------------------------------------------------------------------------------

def _hex(rgb: tuple[int, int, int]) -> str:
    return "#{:02x}{:02x}{:02x}".format(*rgb)


def _rgb(hex_: str) -> tuple[int, int, int]:
    h = hex_.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def dominant_colors(data: bytes, k: int = MAX_COLORS) -> list[str]:
    """The picture's dominant colours, dominant first; those under 8 % of it left out (at least one
    is always given). Raises on bytes Pillow cannot read."""
    with Image.open(io.BytesIO(data)) as im:
        im = im.convert("RGB")
        im.thumbnail((_SAMPLE_PX, _SAMPLE_PX))
        return _dominant(im, k)


def _dominant(im: Image.Image, k: int) -> list[str]:
    q = im.quantize(colors=6, method=Image.Quantize.MEDIANCUT)
    palette = q.getpalette() or []
    counts = sorted(q.getcolors() or [], reverse=True)
    total = sum(c for c, _ in counts) or 1
    picked: list[str] = []
    for count, index in counts:
        rgb = tuple(palette[index * 3: index * 3 + 3])
        if len(rgb) < 3:
            continue
        hex_ = _hex(rgb)  # type: ignore[arg-type]
        if picked and count / total < _MIN_SHARE:
            break
        # Two shades of one colour are one colour here.
        if any(hex_distance(hex_, p) < 12 for p in picked):
            continue
        picked.append(hex_)
        if len(picked) >= k:
            break
    return picked


# A pixel this close (ΔE) to the picture's border colour, and reached from the border, is background.
_BACKGROUND_DE = 12.0


def object_colors(data: bytes, k: int = MAX_COLORS) -> list[str]:
    """The colours of the object in a product picture (a furniture model's thumbnail), dominant first:
    transparent pixels, and the plain background around the object (pixels like the border's colour,
    reached from the border), are left out. Free: from the pixels alone. [] for bytes Pillow cannot read
    or a picture with no object in it."""
    try:
        with Image.open(io.BytesIO(data)) as im:
            im = im.convert("RGBA")
            im.thumbnail((_SAMPLE_PX, _SAMPLE_PX))
            w, h = im.size
            px = list(im.getdata())
    except Exception:  # noqa: BLE001 — not a picture
        return []
    if not px:
        return []
    keep = [a >= 128 for (_, _, _, a) in px]
    border = [i for i in range(len(px)) if (i < w or i >= len(px) - w or i % w in (0, w - 1)) and keep[i]]
    if border:
        # The border's own colour: its commonest shade (a photo's plain backdrop).
        counts: dict[tuple[int, int, int], int] = {}
        for i in border:
            r, g, b, _ = px[i]
            q = (r // 8 * 8, g // 8 * 8, b // 8 * 8)
            counts[q] = counts.get(q, 0) + 1
        bg = _hex(max(counts, key=counts.__getitem__))
        is_bg = [keep[i] and hex_distance(_hex(px[i][:3]), bg) < _BACKGROUND_DE for i in range(len(px))]
        seen = [False] * len(px)
        stack = [i for i in border if is_bg[i]]
        for i in stack:
            seen[i] = True
        while stack:
            i = stack.pop()
            x, y = i % w, i // w
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < w and 0 <= ny < h:
                    j = ny * w + nx
                    if not seen[j] and is_bg[j]:
                        seen[j] = True
                        stack.append(j)
        background = sum(seen)
        # A picture that is all one colour is the object itself (a close-up), not a backdrop.
        if background < 0.9 * sum(keep):
            keep = [keep[i] and not seen[i] for i in range(len(px))]
    pixels = [px[i][:3] for i in range(len(px)) if keep[i]]
    if not pixels:
        return []
    strip = Image.new("RGB", (len(pixels), 1))
    strip.putdata(pixels)
    return _dominant(strip, k)


def _lab(hex_: str) -> tuple[float, float, float]:
    def lin(c: float) -> float:
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (lin(c) for c in _rgb(hex_))
    x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047
    y = r * 0.2126 + g * 0.7152 + b * 0.0722
    z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883

    def f(t: float) -> float:
        return t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116

    fx, fy, fz = f(x), f(y), f(z)
    return 116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)


def hex_distance(a: str, b: str) -> float:
    """How far apart two colours look (CIE76 ΔE: about 2 is barely seen, 50 is another colour)."""
    la, lb = _lab(a), _lab(b)
    return math.dist(la, lb)


def match_distance(a: str, b: str) -> float:
    """How far a product's colour is from an asked one, for choosing: hue and saturation count three
    times as much as lightness, so a dark grey is not "dark green" and a light green is nearer to
    it than a grey is (ΔE alone, at low lightness, says the opposite)."""
    la, lb = _lab(a), _lab(b)
    return math.sqrt((0.5 * (la[0] - lb[0])) ** 2 + (1.5 * (la[1] - lb[1])) ** 2 + (1.5 * (la[2] - lb[2])) ** 2)


def tone_of(colors: list[str]) -> str | None:
    """light / mid / dark by the dominant colour's lightness."""
    if not colors:
        return None
    lightness = _lab(colors[0])[0]
    return "light" if lightness >= 70 else "dark" if lightness < 40 else "mid"


# Uzbek colour names the menu and the summary use, each with a typical shade.
_COLOR_NAMES: tuple[tuple[str, str], ...] = (
    ("oq", "#f7f7f5"), ("sut rang", "#efe9dc"), ("bej", "#d9c7a7"), ("qum rang", "#c9b38c"),
    ("och kulrang", "#c8c8c6"), ("kulrang", "#8f8f8d"), ("to'q kulrang", "#4d4d4c"), ("qora", "#1c1c1c"),
    ("jigarrang", "#7a5233"), ("to'q jigarrang", "#4a2f1d"), ("yong'oq", "#9a6b43"), ("och yog'och", "#c8a477"),
    ("sariq", "#e3c14d"), ("oltin", "#c9a24b"), ("to'q sariq", "#d9822b"), ("to'q sariq", "#e0501a"), ("terrakota", "#b5573a"),
    ("qizil", "#b8312f"), ("bordo", "#6e1f2b"), ("pushti", "#e7b3bd"), ("och pushti", "#f2d6da"),
    ("binafsha", "#6f4a8e"), ("lavanda", "#b9a7d1"), ("ko'k", "#3767b0"), ("to'q ko'k", "#1f3157"),
    ("havorang", "#9cc3e0"), ("firuza", "#3aa5a0"), ("yashil", "#4f8a4b"), ("to'q yashil", "#24452c"),
    ("och yashil", "#a9c99a"), ("zaytun", "#7d7a45"), ("yalpiz", "#bfe0cf"),
)


def color_name(hex_: str) -> str:
    return min(_COLOR_NAMES, key=lambda n: hex_distance(hex_, n[1]))[0]


_FAMILY = {"zaytun": "yashil", "yalpiz": "yashil", "havorang": "ko'k", "firuza": "ko'k", "lavanda": "binafsha",
           "bordo": "qizil", "terrakota": "qizil", "sut rang": "bej", "qum rang": "bej", "yong'oq": "jigarrang",
           "och yog'och": "jigarrang", "oltin": "sariq", "to'q sariq": "sariq", "qora": "kulrang", "oq": "oq"}


def color_family(hex_: str) -> str:
    """The colour's family: «to'q yashil», «och yashil» and «zaytun» are all yashil."""
    name = color_name(hex_)
    return _FAMILY.get(name, name.split()[-1])


def color_words_uz(colors: list[str] | None) -> str:
    """«och kulrang, oq»: the colours by name, each once."""
    names: list[str] = []
    for c in colors or []:
        n = color_name(c)
        if n not in names:
            names.append(n)
    return ", ".join(names)


_CYRILLIC = re.compile(r"[А-Яа-яЁё]")
_BRAND_WORD = re.compile(r"[A-Za-z][A-Za-z'-]{2,}")
# «Avazzo parketi»: the kind of product after a brand, in the possessive.
_KIND_OF_BRAND = {"parket": "parketi", "laminat": "laminati", "plitka": "kafeli", "kafel": "kafeli",
                  "oboy": "oboyi", "bo'yoq": "bo'yog'i"}


def uz_product_name(name: str, kind: str, colors: list[str] | None = None) -> str:
    """A shop product's name as the AI design's Uzbek text says it. A seller's Russian name («Паркетная
    доска Avazzo 10110747A5242111», prod 2026-12-19) becomes its brand, kind and colour («Avazzo parketi
    (och yog'och)»); a name with no Cyrillic is the seller's own and is kept."""
    name = (name or "").strip()
    if not _CYRILLIC.search(name):
        return name
    brand = [w for w in name.split() if _BRAND_WORD.fullmatch(w)][:2]
    colour = color_words_uz((colors or [])[:1])
    if brand:
        said = f"{' '.join(brand)} {_KIND_OF_BRAND.get(kind, kind)}"
        return f"{said} ({colour})" if colour else said
    return " ".join(w for w in (colour, kind) if w)


# Uzbek (and Russian / English) words a request uses for a colour, to the typical shade.
_REQUEST_COLORS: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(p, re.I), hex_) for p, hex_ in (
        (r"to.?q\s+yashil|тёмно-зел|темно-зел|dark green|emerald|zumrad", "#24452c"),
        (r"och\s+yashil|салатов|light green|yalpiz|mint", "#a9c99a"),
        (r"yashil|зел[её]н|green|zaytun|olive", "#4f8a4b"),
        (r"to.?q\s+ko.?k|тёмно-син|темно-син|navy", "#1f3157"),
        (r"havorang|голуб|light blue|sky", "#9cc3e0"),
        (r"ko.?k|син|blue", "#3767b0"),
        (r"firuza|бирюз|turquoise|teal", "#3aa5a0"),
        (r"bordo|бордо|burgundy", "#6e1f2b"),
        (r"qizil|красн|\bred\b", "#b8312f"),
        (r"pushti|розов|pink", "#e7b3bd"),
        (r"binafsha|lavanda|фиолет|лаванд|purple|lilac", "#8a6aa8"),
        (r"sariq|жёлт|желт|yellow", "#e3c14d"),
        (r"oltin|zarhal|золот|gold", "#c9a24b"),
        (r"terrakota|терракот|terracotta", "#b5573a"),
        (r"to.?q\s+jigarrang|венге|wenge|yong.?oq|орех|walnut", "#4a2f1d"),
        (r"jigarrang|коричн|brown", "#7a5233"),
        (r"bej|бежев|beige|qum\s+rang|sut\s+rang|krem|cream", "#d9c7a7"),
        (r"to.?q\s+kulrang|графит|graphite|antrasit|anthracite", "#4d4d4c"),
        (r"kulrang|сер|gr[ae]y", "#9a9a98"),
        (r"qora|чёрн|черн|black", "#1c1c1c"),
        (r"\boq\b|бел|white", "#f7f7f5"),
    )
)


def colors_in_request(prompt: str) -> list[str]:
    """The colours a request names, as typical shades, in the order the table has them, each once;
    a more exact name wins over the general one it contains («to'q yashil» is not also «yashil»)."""
    text = (prompt or "").replace("ʻ", "'").replace("’", "'").replace("‘", "'")
    found: list[str] = []
    spans: list[tuple[int, int]] = []
    for pattern, hex_ in _REQUEST_COLORS:
        for m in pattern.finditer(text):
            if any(a <= m.start() < b for a, b in spans):
                continue
            spans.append(m.span())
            if hex_ not in found:
                found.append(hex_)
    return found


_REQUEST_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(p, re.I), pattern) for p, pattern in (
        (r"gul(li|dor)?\b|guldor|цвет(оч|ы)|floral|flower", "floral"),
        (r"damask|дамаск", "damask"),
        (r"geometr|геометр", "geometric"),
        (r"yo.?l(li|-yo.?l)|полос|stripe", "stripes"),
        (r"bolalar|детск|kids", "kids"),
        (r"marmar|мрамор|marble", "marble"),
        (r"beton|бетон|concrete", "concrete"),
        (r"tosh\b|камен|stone", "stone"),
        (r"mozaik|мозаик|mosaic", "mosaic"),
        (r"yog.?och|дерев|\bwood", "wood"),
        (r"tekstura|фактур|texture", "texture"),
        (r"naqshsiz|oddiy|однотон|plain", "plain"),
    )
)


def patterns_in_request(prompt: str) -> list[str]:
    text = (prompt or "").replace("ʻ", "'").replace("’", "'")
    return [pattern for rx, pattern in _REQUEST_PATTERNS if rx.search(text)]


PATTERN_WORDS_UZ = {
    "plain": "naqshsiz", "texture": "tekstura", "stripes": "yo'l-yo'l", "geometric": "geometrik",
    "floral": "gulli", "damask": "damask", "kids": "bolalar", "wood": "yog'och", "stone": "tosh",
    "marble": "marmar", "concrete": "beton", "tile_plain": "oddiy kafel", "mosaic": "mozaika",
}
TONE_WORDS_UZ = {"light": "och", "mid": "o'rtacha", "dark": "to'q"}


# --- the pattern, by vision ----------------------------------------------------------------------

_PATTERN_SYSTEM = (
    "You classify the surface pattern of a wallpaper or floor product photo. Answer only JSON: "
    '{"pattern": "<one of: ' + ", ".join(PATTERNS) + '>"}. '
    "plain = one flat colour; texture = fine non-figurative relief or fabric; tile_plain = plain tiles with joints; "
    "wood = boards or wood grain; kids = cartoon or children's motifs."
)


def parse_pattern_answer(text: str) -> str | None:
    """The pattern in a model's reply, or None for anything unreadable or unknown."""
    m = re.search(r"\{.*\}", text or "", re.S)
    if not m:
        return None
    try:
        data = json.loads(m.group(0))
    except json.JSONDecodeError:
        return None
    value = data.get("pattern") if isinstance(data, dict) else None
    value = value.strip().lower() if isinstance(value, str) else None
    return value if value in PATTERNS else None


async def describe_pattern(image, kind: str) -> str | None:
    """One paid vision call: the pattern of *image* (a PreparedImage). *kind* is "oboy" or a floor
    category, said to the model as a hint. LLM errors pass through."""
    from app.config import settings
    from app.services.llm import call_llm

    response = await call_llm(
        model=settings.AI_MODEL_VISION or settings.AI_MODEL_BUILDER,
        system=_PATTERN_SYSTEM,
        messages=[{"role": "user", "content": [
            {"type": "image", "source": {"type": "base64", "media_type": image.media_type, "data": image.data_b64}},
            {"type": "text", "text": f"Product kind: {'wallpaper' if kind == 'oboy' else kind}."},
        ]}],
        max_tokens=30,
        user_id=None,
        model_type="builder",
        timeout=60.0,
        max_retries=2,
        temperature=0,
    )
    answer = "".join(b.text for b in response.content if getattr(b, "type", None) == "text")
    return parse_pattern_answer(answer)


async def describe_image(data: bytes, kind: str, *, vision: bool) -> dict:
    """The description columns for a picture: colours and tone always, the pattern only with
    *vision*. A floor's pattern needs no vision when the category says it (a board is wood)."""
    colors = dominant_colors(data)
    out: dict = {"ai_colors": colors, "ai_tone": tone_of(colors), "ai_described_at": datetime.now(timezone.utc)}
    if kind in ("laminat", "parket"):
        out["ai_pattern"] = "wood"
    elif vision:
        from app.services.design_image import prepare_design_image

        image = prepare_design_image(data, _sniff(data))
        out["ai_pattern"] = await describe_pattern(image, kind)
    return out


def _sniff(data: bytes) -> str:
    if data[:4] == b"\x89PNG":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return "image/jpeg"


# --- reading and writing rows ------------------------------------------------------------------

def picture_key(kind: str, row) -> str | None:
    """The storage key of the picture to describe: a wallpaper's own image, a floor's 3D face."""
    from app.core.storage import storage_key_from

    if kind == "oboy":
        return storage_key_from(row.storage_key) if row.storage_key else None
    # A floor's face is its texture_key (a catalogue face file, or the shop's own photo): the same
    # object Material.texture_url hands out, by key rather than by URL.
    if not row.texture_url or not row.texture_key:
        return None
    return storage_key_from(row.texture_key)


async def load_picture(kind: str, row) -> bytes | None:
    """The picture's bytes, or None when it has none (a /media URL is read from local storage)."""
    from app.core.storage import download_file

    key = picture_key(kind, row)
    if not key:
        return None
    if key.startswith("http") or key.startswith("/media/"):
        # A local-storage URL (/media/<key>, or absolute): its key after /media/.
        if "/media/" not in key:
            return None
        key = key.split("/media/", 1)[1].split("?", 1)[0]
    return await download_file(key)


async def save_description(kind: str, row_id, values: dict) -> None:
    """Write the description columns of one row (only those in *values*)."""
    from sqlalchemy import update

    from app.database import AsyncSessionLocal
    from app.models.material import Material
    from app.models.wallpaper import Wallpaper

    model = Wallpaper if kind == "oboy" else Material
    allowed = {k: v for k, v in values.items() if k in ("ai_colors", "ai_pattern", "ai_tone", "ai_described_at")}
    async with AsyncSessionLocal() as db:
        await db.execute(update(model).where(model.id == row_id).values(**allowed))
        await db.commit()
