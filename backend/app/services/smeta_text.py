"""The estimate's text in the reader's language, for the PDF.

``app.services.smeta`` writes every line's label, unit, warning and formula in Uzbek and the
saved estimate keeps them so. The web page translates them in
``frontend/src/lib/smetaLineText.ts``; this module is the same code for the PDF, which the
backend draws itself (the PDF route recomputes the estimate, so there is no page text to send).

One vocabulary, not two: the words come from the frontend's own locale files. ``smeta_locale.json``
next to this module is the part of ``frontend/src/i18n/locales/{uz,ru,en}.json`` these functions
use, copied verbatim (the Docker image is built from ``backend/`` alone, so it cannot read the
frontend's files at run time). ``tests/test_smeta_text.py`` fails when the copy and the frontend
differ; to refresh it run, from ``backend/``::

    python -m app.services.smeta_text ../frontend/src/i18n/locales

The patterns below mirror smetaLineText.ts one for one; change both together. Numbers are never
touched, and text that is not known is returned unchanged.
"""
from __future__ import annotations

import json
import math
import re
import sys
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path

LANGUAGES = ("uz", "ru", "en")
DEFAULT_LANGUAGE = "uz"

_LOCALE_PATH = Path(__file__).with_name("smeta_locale.json")


# ---------------------------------------------------------------------------
# The copied locale part and i18next-style lookups
# ---------------------------------------------------------------------------

def extract_locale(locale: dict) -> dict:
    """The part of one frontend locale file the estimate text uses."""
    smeta = locale["smeta"]
    out = {key: smeta[key] for key in ("line", "unit", "formula", "warning", "toifa")}
    for key, value in smeta.items():
        if key in ("sarlavha", "dokon", "taqsimot") or key.startswith("qator_"):
            out[key] = value
    lights = locale["studio"]["lib"]["light"]
    out["light"] = {
        key: value["name"] for key, value in lights.items() if isinstance(value, dict) and "name" in value
    }
    return {"smeta": out}


@lru_cache(maxsize=1)
def _locales() -> dict[str, dict]:
    return json.loads(_LOCALE_PATH.read_text(encoding="utf-8"))


def _lang(lang: str | None) -> str:
    return lang if lang in LANGUAGES else DEFAULT_LANGUAGE


def _plural_form(lang: str, count: float) -> str:
    """CLDR plural category, as i18next picks it (Intl.PluralRules)."""
    if not (isinstance(count, (int, float)) and math.isfinite(count)) or count != int(count):
        return "other"  # a fraction is "other" in all three languages
    n = abs(int(count))
    if lang == "ru":
        if n % 10 == 1 and n % 100 != 11:
            return "one"
        if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
            return "few"
        return "many"
    return "one" if n == 1 else "other"


def _lookup(lang: str, path: str) -> str | None:
    node = _locales()[lang]["smeta"]
    for part in path.split("."):
        if not isinstance(node, dict) or part not in node:
            return None
        node = node[part]
    return node if isinstance(node, str) else None


def t(key: str, lang: str, count: float | None = None, **values: object) -> str:
    """``key`` (a dotted path under the locale's smeta part) in *lang*, i18next-style:
    ``{{name}}`` is filled from *values*, and *count* picks the plural form (and fills
    ``{{count}}``). A missing translation falls back to Uzbek, then to the key itself."""
    lang = _lang(lang)
    template = None
    for candidate_lang in (lang, DEFAULT_LANGUAGE):
        if count is not None:
            form = _plural_form(candidate_lang, count)
            template = _lookup(candidate_lang, f"{key}_{form}") or _lookup(candidate_lang, f"{key}_other")
        template = template or _lookup(candidate_lang, key)
        if template is not None:
            break
    if template is None:
        return key
    if count is not None:
        values = {"count": _format_count(count), **values}
    return re.sub(r"\{\{\s*(\w+)\s*\}\}", lambda m: str(values.get(m.group(1), m.group(0))), template)


def _format_count(count: float) -> str:
    return str(int(count)) if count == int(count) else str(count)


# ---------------------------------------------------------------------------
# Labels
# ---------------------------------------------------------------------------

# "Suvoq: <product>" and the like: the line's name before the colon.
_LABEL_HEADS = {
    "Suvoq": "suvoq",
    "Grunt": "grunt",
    "Shpatlyovka": "shpatlyovka",
    "Bo'yoq": "boyoq",
    "Laminat": "laminat",
    "Parket": "parket",
    "Plitka": "plitka",
    "Plintus": "plintus",
    "Galtel": "galtel",
    "Jihoz": "jihoz",
    "Chiroq": "chiroq",
    "Shift": "shift",
    "Shift profili": "shift_profili",
    "LED lenta": "led_lenta",
    # A shop's stretch film the user picked (2026-12-14): "Natyajnoy shift: <product>".
    "Natyajnoy shift": "natyajnoy_shift",
    # A shop's radiator the user picked (2026-12-14): "Radiator: <product>".
    "Radiator": "radiator",
    "Santexnika": "santexnika",
    # A shop's pipe: "Kanalizatsiya quvuri Ø50: <product>".
    "Kanalizatsiya quvuri Ø50": "pipe_drain_50",
    "Kanalizatsiya quvuri Ø110": "pipe_drain_110",
    "Suv quvuri PPR Ø20": "pipe_water_20",
    # Tile work (spec 2026-11-10): a shop's product follows the colon.
    "Devor plitkasi": "wall_tile",
    "Plitka yelimi": "tile_adhesive",
    "Zatirka": "grout",
    "Gidroizolyatsiya mastikasi": "wp_mastic",
    "Gidroizolyatsiya lentasi": "wp_tape",
    "Tortuvchi ventilyator": "fan",
    "Tortuvchi ventilyator Ø100": "fan_100",
    "Tortuvchi ventilyator Ø125": "fan_125",
    "Tortuvchi ventilyator Ø150": "fan_150",
    "Sochiq quritgich": "towel_rail",
    # A fixture's own parts (2026-11-13): a shop's product follows the colon.
    "Rakovina smesiteli": "mixer_sink",
    "Oshxona smesiteli": "mixer_kitchen",
    "Vanna va dush smesiteli": "mixer_bath",
    "Dush smesiteli": "mixer_shower",
    "Gigiyenik smesitel": "mixer_bidet",
    "Rakovina sifoni": "trap_sink",
    "Oshxona sifoni": "trap_kitchen",
    "Vanna sifoni": "trap_bath",
    "Dush poddoni sifoni": "trap_shower",
    "Unitaz gofrasi": "toilet_gofra",
    "Ulash shlangi (podvodka)": "hose",
    "Installyatsiya (osma unitaz uchun)": "frame",
    "Suv isitgich (boyler)": "heater",
    "Kir yuvish mashinasi krani": "washer_tap",
    "Kir yuvish mashinasi sifoni": "washer_trap",
    "Idish yuvish mashinasi krani (uchlik bilan)": "dish_tap",
    "Idish yuvish mashinasi sifoni (chiqishli)": "dish_trap",
    "Idish yuvish mashinasi rozetkasi (IP44)": "dish_socket",
    "UZO (difavtomat 30 mA)": "uzo",
    "Revizion lyuk (plitka ostiga)": "hatch",
    "Sanitariya silikoni": "silicone",
    "Issiq pol mati (elektr)": "heated_mat",
    "Issiq pol termoregulyatori": "heated_thermostat",
    "Vanna shtorkasi (shisha)": "bath_glass",
    "Dush to'sig'i (shisha)": "shower_glass",
    "Parda va tayoqcha (vanna, dush)": "bath_curtain",
    "Kollektor (sovuq suv)": "collector_cold",
    "Kollektor (issiq suv)": "collector_hot",
    "Pol trapi": "floor_drain",
    "Fartuk plitkasi": "backsplash_tile",
    "Skinali (shisha fartuk)": "skinali",
    "Elektr sochiq quritgich": "el_towel_rail",
    "Namga chidamli rozetka (IP44)": "socket_ip44",
    # The ceiling's finish (2026-11-18): a shop's product follows the colon.
    "Shift grunti": "shift_grunt",
    "Shift bo'yog'i": "shift_paint",
    "Namga chidamli shift bo'yog'i": "shift_paint_wet",
    "Qiyalik styajkasi aralashmasi": "slope_mix",
    "Styajka aralashmasi": "screed_mix",
    "Kir yuvish mashinasi rozetkasi (IP44)": "washer_socket",
    # The wall devices (2026-11-18)
    "Rozetka (bitta)": "el_socket1",
    "Rozetka (ikkitalik)": "el_socket2",
    "Media rozetka (TV, internet)": "el_socket_media",
    "Kuch rozetkasi (plita, 32 A)": "el_socket_power",
    "Kalit (bitta)": "el_switch1",
    "Kalit (ikkitalik)": "el_switch2",
    "Elektr qutisi (shchit)": "el_panel",
    "Avtomat 32 A (plita liniyasi)": "el_breaker_32",
    "Suv hisoblagichi": "water_meter",
    "Dag'al filtr": "water_filter",
    "Bosim reduktori": "pressure_reducer",
    "Teskari klapan": "check_valve",
    "Namga chidamli gipsokarton (quti)": "frame_box_board",
    "Quti profili (karkas)": "frame_box_profile",
}

# Labels the estimate writes in full, with no product name in them.
_WHOLE_LABELS = {
    "Ish: mebelni chiqarish va qaytarish": "work_move_furniture",
    "Kir yuvish mashinasi": "owned_washer",
    "Idish yuvish mashinasi": "owned_dishwasher",
    "Devor foto-bosma (individual)": "foto_bosma",
    "Shift gipsokartoni": "shift_board",
    "Shift profili (karkas)": "shift_frame",
    "LED lenta (shift nishi)": "led_niche",
    "Elektr kabel": "kabel",
    "Elektr kabel (taxminiy)": "kabel_approx",
    "Bo'yoq (material tanlanmagan)": "boyoq_none",
    "Kanalizatsiya quvuri Ø50": "pipe_drain_50",
    "Kanalizatsiya quvuri Ø110": "pipe_drain_110",
    "Suv quvuri PPR Ø20": "pipe_water_20",
    "Fitinglar": "fittings",  # the set per point of estimates made before 2026-11-11
    "PPR troynik Ø20": "fit_tee_20",
    "PPR burchak Ø20": "fit_elbow_20",
    "Suv rozetkasi Ø20": "fit_outlet_20",
    "Sharli kran Ø20": "fit_valve_20",
    "Kanalizatsiya troynigi Ø50": "fit_tee_50",
    "Kanalizatsiya burchagi Ø50": "fit_elbow_50",
    "Kanalizatsiya troynigi Ø110/50": "fit_tee_110_50",
    "Kanalizatsiya burchagi Ø110": "fit_elbow_110",
    "Devor plitkasi": "wall_tile",
    "Pol plitkasi": "floor_tile",
    "Plitka yelimi": "tile_adhesive",
    "Zatirka": "grout",
    "Ish: pol plitkasini terish": "work_floor_tile",
    "Ish: devor plitkasini terish": "work_wall_tile",
    "Gidroizolyatsiya mastikasi": "wp_mastic",
    "Gidroizolyatsiya lentasi": "wp_tape",
    "Ish: gidroizolyatsiya": "work_wp",
    "Tortuvchi ventilyator": "fan",
    "Tortuvchi ventilyator Ø100": "fan_100",
    "Tortuvchi ventilyator Ø125": "fan_125",
    "Tortuvchi ventilyator Ø150": "fan_150",
    "Elektr kabel (ventilyator)": "fan_cable",
    "Ish: ventilyatorni o'rnatish": "work_fan",
    "Sochiq quritgich": "towel_rail",
    "Ish: sochiq quritgichni o'rnatish": "work_towel_rail",
    "Ish: nuqtani ulash": "work_point",
    "Ish: vanna o'rnatish": "work_bathtub",
    "Ish: rakovina o'rnatish": "work_sink",
    "Ish: moyka o'rnatish": "work_kitchen_sink",
    "Ish: unitaz o'rnatish": "work_toilet",
    "Ish: dush o'rnatish": "work_shower",
    "Ish: bide o'rnatish": "work_bidet",
    "Rakovina smesiteli": "mixer_sink",
    "Oshxona smesiteli": "mixer_kitchen",
    "Vanna va dush smesiteli": "mixer_bath",
    "Dush smesiteli": "mixer_shower",
    "Gigiyenik smesitel": "mixer_bidet",
    "Rakovina sifoni": "trap_sink",
    "Oshxona sifoni": "trap_kitchen",
    "Vanna sifoni": "trap_bath",
    "Dush poddoni sifoni": "trap_shower",
    "Unitaz gofrasi": "toilet_gofra",
    "Ulash shlangi (podvodka)": "hose",
    "Ish: smesitel o'rnatish": "work_mixer",
    "Ish: eski santexnikani demontaj qilish": "work_demolish_fixtures",
    "Ish: eski quvurlarni demontaj qilish": "work_demolish_pipes",
    "Ish: shtroba (suv quvuri)": "work_chase_water",
    "Ish: shtroba (kanalizatsiya Ø50)": "work_chase_drain",
    "Installyatsiya (osma unitaz uchun)": "frame",
    "Suv isitgich (boyler)": "heater",
    "Ish: installyatsiya o'rnatish": "work_frame",
    "Boyler ulash to'plami": "heater_kit",
    "Elektr kabel (boyler)": "heater_cable",
    "Ish: boyler o'rnatish": "work_heater",
    "Kir yuvish mashinasi krani": "washer_tap",
    "Kir yuvish mashinasi sifoni": "washer_trap",
    "Idish yuvish mashinasi krani (uchlik bilan)": "dish_tap",
    "Idish yuvish mashinasi sifoni (chiqishli)": "dish_trap",
    "Idish yuvish mashinasi rozetkasi (IP44)": "dish_socket",
    "UZO (difavtomat 30 mA)": "uzo",
    "Potensiallarni tenglash qutisi (KUP) va kabel": "bonding_kit",
    "Ish: potensiallarni tenglash": "work_bonding",
    "Ish: quvurlarni bosim bilan sinash (opressovka)": "work_pressure_test",
    "Revizion lyuk (plitka ostiga)": "hatch",
    "Ish: revizion lyuk o'rnatish": "work_hatch",
    "Sanitariya silikoni": "silicone",
    "Issiq pol mati (elektr)": "heated_mat",
    "Issiq pol termoregulyatori": "heated_thermostat",
    "Vanna shtorkasi (shisha)": "bath_glass",
    "Dush to'sig'i (shisha)": "shower_glass",
    "Parda va tayoqcha (vanna, dush)": "bath_curtain",
    "Kollektor (sovuq suv)": "collector_cold",
    "Kollektor (issiq suv)": "collector_hot",
    "Ish: kollektorni yig'ish": "work_collector",
    "Ish: vanna shtorkasini o'rnatish": "work_bath_glass",
    "Ish: dush shishasini o'rnatish": "work_shower_glass",
    "Ish: parda tayoqchasini o'rnatish": "work_bath_curtain",
    "Gofra quvur va datchik (issiq pol)": "heated_kit",
    "Avtomat 16 A (issiq pol)": "heated_breaker",
    "Elektr kabel (issiq pol)": "heated_cable",
    "Ish: issiq pol matini yotqizish": "work_heated_mat",
    "Ish: termoregulyatorni o'rnatish": "work_heated_thermostat",
    "Elektr kabel (idish yuvish mashinasi)": "dish_cable",
    "Ish: idish yuvish mashinasini ulash": "work_dish",
    "Ish: idish yuvish mashinasi rozetkasini o'rnatish": "work_dish_socket",
    "Ish: kir yuvish mashinasini ulash": "work_washer",
    "Pol trapi": "floor_drain",
    "Ish: trap o'rnatish": "work_floor_drain",
    "Suv hisoblagichi": "water_meter",
    "Dag'al filtr": "water_filter",
    "Bosim reduktori": "pressure_reducer",
    "Teskari klapan": "check_valve",
    "Ish: suv kirish uzelini yig'ish": "work_water_inlet",
    "Namga chidamli gipsokarton (quti)": "frame_box_board",
    "Quti profili (karkas)": "frame_box_profile",
    "Ish: gipsokarton quti yig'ish": "work_frame_box",
    "Fartuk plitkasi": "backsplash_tile",
    "Skinali (shisha fartuk)": "skinali",
    "Ish: fartuk plitkasini terish": "work_backsplash_tile",
    "Ish: skinali o'rnatish": "work_skinali",
    "Elektr sochiq quritgich": "el_towel_rail",
    "Namga chidamli rozetka (IP44)": "socket_ip44",
    "Elektr kabel (sochiq quritgich)": "el_rail_cable",
    "Ish: elektr sochiq quritgichni o'rnatish": "work_el_towel_rail",
    "Qiyalik styajkasi aralashmasi": "slope_mix",
    "Ish: dush zonasini trapga qiyalatish": "work_shower_slope",
    "Kir yuvish mashinasi rozetkasi (IP44)": "washer_socket",
    "Elektr kabel (kir yuvish mashinasi)": "washer_cable",
    "Ish: kir yuvish mashinasi rozetkasini o'rnatish": "work_washer_socket",
    "Rozetka (bitta)": "el_socket1",
    "Rozetka (ikkitalik)": "el_socket2",
    "Media rozetka (TV, internet)": "el_socket_media",
    "Kuch rozetkasi (plita, 32 A)": "el_socket_power",
    "Kalit (bitta)": "el_switch1",
    "Kalit (ikkitalik)": "el_switch2",
    "Elektr qutisi (shchit)": "el_panel",
    "Avtomat 32 A (plita liniyasi)": "el_breaker_32",
    "Elektr kabel 3×6 mm² (plita liniyasi)": "el_power_cable",
    "Ish: elektr nuqtalarini o'rnatish": "work_el_points",
    "Ish: elektr qutisini o'rnatish": "work_el_panel",
    "Ish: shtroba (elektr kabeli)": "work_chase_el",
    "Ish: kabel yotqizish": "work_cable",
    "Ish: qandil yoki osma chiroq o'rnatish": "work_light_hanging",
    "Ish: shift chirog'ini o'rnatish": "work_light_ceiling",
    "Ish: spot chiroq o'rnatish": "work_light_spot",
    "Ish: LED lenta o'rnatish": "work_led_strip",
    "Devor plitkasi (o'rtacha narx)": "wall_tile_avg",
    "Pol plitkasi (o'rtacha narx)": "floor_tile_avg",
    "Parket (o'rtacha narx)": "floor_parket_avg",
    "Fartuk plitkasi (o'rtacha narx)": "backsplash_tile_avg",
    "Shift bo'yog'i (material tanlanmagan)": "shift_paint_none",
    "Namga chidamli shift bo'yog'i (material tanlanmagan)": "shift_paint_wet_none",
    "Ish: shiftni bo'yash": "work_ceiling_paint",
    "Ish: devorni suvoqlash": "work_plaster",
    "Ish: devorni gruntlash": "work_primer",
    "Ish: devorni shpatlyovkalash": "work_putty",
    "Ish: devorni bo'yash": "work_wall_paint",
    "Ish: oboy yopishtirish": "work_wallpaper",
    "Ish: laminat yotqizish": "work_laminate",
    "Ish: parket yotqizish": "work_parquet",
    "Ish: devordan eski oboy yoki bo'yoqni olib tashlash": "work_strip_wall_finish",
    "Ish: devordan eski plitkani ko'chirish": "work_strip_wall_tile",
    "Ish: poldan eski laminat yoki linoleumni olib tashlash": "work_strip_floor_board",
    "Ish: poldan eski plitkani ko'chirish": "work_strip_floor_tile",
    "Ish: styajka quyish": "work_screed",
    "Styajka aralashmasi": "screed_mix",
    "Qurilish chiqindisini olib chiqish": "debris",
    "Ish: plintus o'rnatish": "work_skirting",
    "Ish: gipsokarton shift yig'ish": "work_board_ceiling",
    "Ish: galtel o'rnatish": "work_galtel",
    "Ish: eshik o'rnatish": "work_door",
    "Ish: deraza o'rnatish": "work_window",
    "Ish: mebel yig'ish": "work_furniture_assembly",
    "Ish: oshxona garniturasini yig'ish": "work_kitchen_set",
    "Natyajnoy shift (mat)": "stretch_matte",
    "Natyajnoy shift (yaltiroq)": "stretch_glossy",
    "Ish: natyajnoy shift o'rnatish": "work_stretch",
    "Ish: natyajnoy shiftga chiroq teshigi": "work_stretch_hole",
    "Radiator seksiyasi (bimetall)": "radiator_section",
    "Radiator ulash to'plami (kran, kronshteyn, quvur)": "radiator_kit",
    "Ish: radiator o'rnatish": "work_radiator",
}

# Uzbek light fixture names (smeta.py's LIGHT_TYPE_NAMES) -> the studio's light type.
_LIGHT_NAMES = {
    "Osma chiroq": "pendant",
    "Qandil": "chandelier",
    "Shift chirog'i": "ceiling",
    "Downlight": "downlight",
    "Spot chiroq": "spotlight",
    "IES spot": "ies",
    "LED panel": "led_panel",
    "LED chiziqli": "led_linear",
    "Trek (shina)": "track",
    "LED trek chirog'i": "led_track",
    "Bra": "bra",
    "Vanna chirog'i": "bath",
    "Torsher": "floor_lamp",
}


def _localize_name(name: str, lang: str) -> str:
    if name in _WHOLE_LABELS:
        return t(f"line.{_WHOLE_LABELS[name]}", lang)
    if name in _LIGHT_NAMES:
        return t(f"light.{_LIGHT_NAMES[name]}", lang)
    return name


# A plumbing fixture's own word in a shop name, by role (frontend/src/lib/fixtureName.ts).
_FIXTURE_WORD = {
    "bathtub": re.compile(r"\S*(?:ванна|vanna|bathtub)\S*", re.I),
    "sink": re.compile(r"\S*(?:rakovina|umivalnik|moyka|раковин|умывальник|мойк|sink|washbasin)\S*", re.I),
    "toilet": re.compile(r"\S*(?:unitaz|унитаз|toilet|\bwc\b)\S*", re.I),
    "shower": re.compile(r"\S*(?:dush|душ|shower)\S*", re.I),
    "bidet": re.compile(r"\S*(?:bide|биде|bidet)\S*", re.I),
}


def fixture_display_name(name: str, lang: str) -> str:
    """A fixture's shop name (Uzbek: "Vanna 1") in *lang*: the fixture word becomes what the piece
    is ("Bathtub 1", "Ванна 1"), the model kept. Uzbek, and a piece that is no fixture, unchanged."""
    lang = _lang(lang)
    if lang == DEFAULT_LANGUAGE:
        return name
    from app.services.ai_designer import infer_role  # ai_designer imports app.services.smeta

    role = infer_role(None, name)
    word = _FIXTURE_WORD.get(role)
    if word is None:
        return name
    rest = re.sub(r"\s+", " ", word.sub("", name, count=1)).strip()
    label = t(f"line.fixture_{role}", lang)
    return f"{label} {rest}" if rest else label


# The fixture's plain Uzbek name in "Ish: eski <name>ni olib chiqib tashlash" (smeta.FIXTURE_WORK_NAMES)
# -> the word the fixture vocabulary (line.fixture_*) uses for it.
_FIXTURE_WORK_ROLES = {
    "vanna": "bathtub", "rakovina": "sink", "unitaz": "toilet", "dush": "shower", "bide": "bidet", "moyka": "kitchen_sink",
}


def localize_label(label: str, lang: str) -> str:
    if m := re.fullmatch(r"Ish: eski (\S+)ni olib chiqib tashlash", label):
        role = _FIXTURE_WORK_ROLES.get(m[1])
        if role is None:
            return label
        word = m[1] if _lang(lang) == DEFAULT_LANGUAGE else t(f"line.fixture_{role}", lang).lower()
        return t("line.work_remove_fixture", lang, fixture=word)
    if m := re.fullmatch(r"Ish: olib chiqib tashlash — (.+)", label, flags=re.DOTALL):
        return f"{t('line.work_remove_item', lang)} — {_localize_name(m[1], lang)}"
    if m := re.fullmatch(r"Suvoq \(gips\) (\S+) kg qop", label):
        return t("line.suvoq_bag", lang, kg=m[1])
    if m := re.fullmatch(r"Grunt \(asosiy qatlam\) (\S+) kg qop", label):
        return t("line.grunt_bag", lang, kg=m[1])
    if m := re.fullmatch(r"Shift grunti \(asosiy qatlam\) (\S+) kg qop", label):
        return t("line.shift_grunt_bag", lang, kg=m[1])
    if m := re.fullmatch(r"Shpatlyovka (\S+) kg qop", label):
        return t("line.putty_bag", lang, kg=m[1])
    if m := re.fullmatch(r"Plintus \((\S+) m dona\)", label):
        return t("line.plintus_piece", lang, m=m[1])
    if m := re.fullmatch(r"Galtel (.+) \((\S+) m dona\)", label, flags=re.DOTALL):
        return t("line.galtel_piece", lang, profile=m[1], m=m[2])
    # "Oboy devor A" or "Oboy devor A: <product>": the wall's letter is a value, not a word.
    if m := re.fullmatch(r"Oboy devor (\S+?)(?:: (.+))?", label, flags=re.DOTALL):
        return t("line.oboy_devor", lang, wall=m[1]) + (f": {m[2]}" if m[2] is not None else "")
    # A towel rail by its size (2026-11-15): "Sochiq quritgich (50×80)"; the size is a value.
    if (m := re.fullmatch(r"(Sochiq quritgich|Elektr sochiq quritgich) \((\d+×\d+)\)", label)) and m[1] in _WHOLE_LABELS:
        return f"{_localize_name(m[1], lang)} ({m[2]})"
    if label in _WHOLE_LABELS:
        return _localize_name(label, lang)
    # The head is everything before the first ": ", so "Shift profili: X" reads as "Shift profili".
    colon = label.find(": ")
    if colon > 0:
        head = label[:colon]
        if head in _LABEL_HEADS:
            name = label[colon + 2:]
            if head == "Santexnika":  # a fixture reads by what it is: "Rakovina 3" -> "Sink 3"
                return f"{t('line.santexnika', lang)}: {fixture_display_name(name, lang)}"
            return f"{t(f'line.{_LABEL_HEADS[head]}', lang)}: {_localize_name(name, lang)}"
    return label


# ---------------------------------------------------------------------------
# Units
# ---------------------------------------------------------------------------

# Units counted in whole things, which take the plural of the quantity.
_COUNTED_UNITS = {"qop", "dona", "rulon", "quti", "list", "komplekt", "nuqta"}
_MEASURE_UNITS = {"litr": "litr", "m": "m", "m²": "m2", "m2": "m2", "kg": "kg"}


def localize_unit(unit: str, quantity: float, lang: str) -> str:
    if unit in _COUNTED_UNITS:
        return t(f"unit.{unit}", lang, count=quantity)
    if unit in _MEASURE_UNITS:
        return t(f"unit.{_MEASURE_UNITS[unit]}", lang)
    return unit


# ---------------------------------------------------------------------------
# Formulas
# ---------------------------------------------------------------------------

# JavaScript's \p{L}: a letter (a word character that is neither a digit nor "_").
_LETTER = r"[^\W\d_]"

_FORMULA_PHRASES: list[tuple[re.Pattern[str], Callable[..., str]]] = [
    # Waterproofing (spec 2026-11-10): "Pol 5.00 m² + devor tagi … + ho'l zona …".
    (re.compile(r"\APol (?=\d)"), lambda lang: f"{t('formula.wp_floor', lang)} "),
    (re.compile(r" \+ devor tagi "), lambda lang: f" + {t('formula.wp_base', lang)} "),
    (re.compile(r" \+ ho'l zona "), lambda lang: f" + {t('formula.wp_wet', lang)} "),
    (re.compile(r"Joylashtirilgan sxema bo'yicha o'lchangan \((\S+) m, zaxira bilan\)"),
     lambda lang, m: t("formula.measured", lang, m=m)),
    (re.compile(r"\(teshiklar (\S+) m² polosaga ta'sir qilmaydi\)"),
     lambda lang, area: f"({t('formula.openings', lang, area=area)})"),
    (re.compile(r" — o'lchamiga qarab chop etiladi"),
     lambda lang: f" — {t('formula.printed', lang)}"),
    (re.compile(rf"(\S+) m lenta(?!{_LETTER}|')"),
     lambda lang, m: t("formula.strip", lang, m=m)),
    (re.compile(r"\(yuqori/pastki karkas\)"),
     lambda lang: f"({t('formula.frame', lang)})"),
    # A heated floor (2026-11-18): "4.50 m² − 1.67 m² (jihozlar ostida) = …".
    (re.compile(r"\(jihozlar ostida\)"), lambda lang: f"({t('formula.under_fixtures', lang)})"),
    (re.compile(r"\((isrof|chiqindi|zaxira)\)"),
     lambda lang, word: f"({t(f'formula.{word}', lang)})"),
    # "Devor 0: ..." opens a wallpaper wall's working; "(devor 1, 3)" names the painted walls.
    (re.compile(r"\ADevor (\S+?):"),
     lambda lang, wall: f"{t('formula.wall_head', lang, wall=wall)}:"),
    (re.compile(r"\(devor ([^)]+)\)"),
     lambda lang, walls: f"({t('formula.walls', lang, count=len(walls.split(',')), walls=walls)})"),
    (re.compile(rf"(?<!{_LETTER})(?<!')Perimetr(?!{_LETTER}|')"),
     lambda lang: t("formula.perimeter", lang)),
    (re.compile(r" − eshiklar "),
     lambda lang: f" − {t('formula.doors', lang)} "),
    # The pipe scheme (spec 2026-11-11): "Magistral 6.00 m + tik 1.20 m = …".
    (re.compile(r"\AMagistral (?=\d)"), lambda lang: f"{t('formula.trunk', lang)} "),
    (re.compile(r" \+ tik bo'laklar (?=\d)"), lambda lang: f" + {t('formula.branch_pieces', lang)} "),
    # A drain chase (2026-11-13): "Tik bo'laklar 1.20 m × 60 000 so'm".
    (re.compile(r"\ATik bo'laklar (?=\d)"), lambda lang: f"{t('formula.branch_pieces_head', lang)} "),
    (re.compile(r" \+ tik (?=\d)"), lambda lang: f" + {t('formula.branch_pipes', lang)} "),  # estimates saved on 2026-11-11
    # A fan's sizing (2026-11-14): "13.5 m³ × 6 = 81 m³/soat → Ø100".
    (re.compile(r"(?<=\d) m³/soat"), lambda lang: f" {t('formula.m3h', lang)}"),
    (re.compile(r"(?<=\d) m³(?=\s|\Z)"), lambda lang: f" {t('formula.m3', lang)}"),
    (re.compile(r" so'm\Z"),
     lambda lang: f" {t('formula.som', lang)}"),
    # A price per running metre (kitchen re-check 2026-11-19 R4): "10 000 000 so'm ÷ 4.00 m = 2 500 000 so'm/m × …".
    (re.compile(r" so'm/m(?= )"), lambda lang: f" {t('formula.som', lang)}/{t('unit.m', lang)}"),
    (re.compile(r" so'm(?= ÷ )"), lambda lang: f" {t('formula.som', lang)}"),
]

# Things counted in whole units: the word takes the plural of the number before it.
_FORMULA_COUNTED = {
    "qop": "unit.qop", "dona": "unit.dona", "rulon": "unit.rulon", "quti": "unit.quti",
    "list": "unit.list", "komplekt": "unit.komplekt", "polosa": "formula.polosa", "qatlam": "formula.qatlam", "nuqta": "formula.nuqta",
    # What a fitting's count is made of (spec 2026-11-11).
    "tarmoq": "formula.tarmoq", "stoyak": "formula.stoyak", "burchak": "formula.burchak", "uch": "formula.uch", "unitaz": "formula.unitaz", "liniya": "formula.liniya", "ulanish": "formula.ulanish",
    "xona burchagi": "formula.xona_burchagi", "magistral uchi": "formula.magistral_uchi",
    # What a fixture part's count is made of (2026-11-13).
    "rakovina": "formula.rakovina", "moyka": "formula.moyka", "vanna": "formula.vanna", "dush": "formula.dush", "bide": "formula.bide", "smesitel": "formula.smesitel", "mashina": "formula.mashina",
    # Paint bought in whole cans (2026-11-18).
    "banka": "formula.banka",
    # A radiator's sections (part D, 2026-12-06).
    "seksiya": "formula.seksiya", "radiator": "formula.radiator",
}

# A unit right after a number. Longer units first, so "m²/litr" is never read as "m²".
_FORMULA_UNIT = re.compile(
    r"([0-9]+(?:\.[0-9]+)?) (kg/m²|m²/litr|m²/kg|m²/quti|m²/list|qop|dona|rulon|quti|list|komplekt|polosa|qatlam|nuqta|xona burchagi|magistral uchi|tarmoq|stoyak|burchak|uch|unitaz|liniya|ulanish|rakovina|moyka|vanna|dush|bide|smesitel|mashina|banka|seksiya|radiator|litr|m²|kg|sm|m)"
    r"(?=\Z|[\s);,:])"
)


def _formula_unit(unit: str, count: float, lang: str) -> str:
    if unit in _FORMULA_COUNTED:
        return t(_FORMULA_COUNTED[unit], lang, count=count)

    def per(name: str) -> str:
        return t("unit.litr", lang) if name == "litr" else t(f"unit.{name}", lang, count=1)

    m2 = t("unit.m2", lang)
    return {
        "kg/m²": f"{t('unit.kg', lang)}/{m2}",
        "m²/litr": f"{m2}/{per('litr')}",
        "m²/kg": f"{m2}/{t('unit.kg', lang)}",
        "m²/quti": f"{m2}/{per('quti')}",
        "m²/list": f"{m2}/{per('list')}",
        "litr": t("unit.litr", lang),
        "m²": m2,
        "kg": t("unit.kg", lang),
        "m": t("unit.m", lang),
        # A screed's thickness (2026-12-06): "(5 sm)" is "(5 cm)" in English (phone QA #4).
        "sm": t("formula.cm", lang),
    }.get(unit, unit)


_DECIMAL = re.compile(r"\b(\d+)\.(\d+)\b")


def trim_decimals(text: str) -> str:
    """A decimal without its trailing zeros: "9.0" → "9", "8.20" → "8.2" (phone QA 2026-12-06 b, #3)."""
    def keep(m: re.Match) -> str:
        frac = m[2].rstrip("0")
        return f"{m[1]}.{frac}" if frac else m[1]
    return _DECIMAL.sub(keep, text)


def localize_formula(formula: str, lang: str) -> str:
    """A line's formula in *lang*, its decimals without trailing zeros. Unknown words stay as they are."""
    out = trim_decimals(formula)
    for pattern, render in _FORMULA_PHRASES:
        out = pattern.sub(lambda m, render=render: render(lang, *(g for g in m.groups() if g is not None)), out)
    return _FORMULA_UNIT.sub(
        lambda m: f"{m[1]} {_formula_unit(m[2], float(m[1]), lang)}", out,
    )


# ---------------------------------------------------------------------------
# Warnings
# ---------------------------------------------------------------------------

def localize_warning(warning: str, lang: str) -> str:
    """A warning is one or more fixed sentences joined by spaces: each known one is translated."""
    keys = list(_locales()[DEFAULT_LANGUAGE]["smeta"]["warning"])
    # The longest first, so a sentence is never half-replaced by a shorter one inside it.
    keys.sort(key=lambda k: len(t(f"warning.{k}", DEFAULT_LANGUAGE)), reverse=True)
    out = warning
    for key in keys:
        source = t(f"warning.{key}", DEFAULT_LANGUAGE)
        if source in out:
            out = out.replace(source, t(f"warning.{key}", lang))
    return out


# ---------------------------------------------------------------------------
# The PDF's own fixed text (headers, totals, footer) — no web-page counterpart
# ---------------------------------------------------------------------------

PDF_TEXT: dict[str, dict[str, str]] = {
    "room": {"uz": "Xona", "ru": "Комната", "en": "Room"},
    "date": {"uz": "Sana", "ru": "Дата", "en": "Date"},
    "category": {"uz": "Toifa", "ru": "Категория", "en": "Category"},
    "share": {"uz": "Ulushi", "ru": "Доля", "en": "Share"},
    "amount_uzs": {"uz": "Summa (UZS)", "ru": "Сумма (UZS)", "en": "Amount (UZS)"},
    "col_item": {"uz": "Material / Xizmat", "ru": "Материал / Услуга", "en": "Material / Service"},
    "col_formula": {"uz": "Formula", "ru": "Формула", "en": "Formula"},
    "col_qty": {"uz": "Miqdor", "ru": "Кол-во", "en": "Qty"},
    "col_unit": {"uz": "Birlik", "ru": "Ед.", "en": "Unit"},
    "col_price": {"uz": "Narx (UZS)", "ru": "Цена (UZS)", "en": "Price (UZS)"},
    "col_total": {"uz": "Jami (UZS)", "ru": "Итого (UZS)", "en": "Total (UZS)"},
    "market_price": {"uz": "Bozor narxi", "ru": "Рыночная цена", "en": "Market price"},
    "price_source": {"uz": "Narx manbasi", "ru": "Источник цен", "en": "Price source"},
    "price_source_catalog": {"uz": "do'konlar katalogi narxlari", "ru": "цены каталога магазинов",
                             "en": "shop catalogue prices"},
    "price_source_market": {"uz": "katalog va internetdagi do'kon narxlari ({count} qator)",
                            "ru": "каталог и цены магазинов из интернета ({count} строк)",
                            "en": "catalogue and online shop prices ({count} lines)"},
    "group_total": {"uz": "Jami: {group}", "ru": "Итого: {group}", "en": "Total: {group}"},
    "total": {"uz": "Taxminiy xarajat (jami):", "ru": "Ориентировочные расходы (итого):",
              "en": "Estimated cost (total):"},
    "total_min": {"uz": "Minimal variant (−10%):", "ru": "Минимальный вариант (−10%):",
                  "en": "Minimum option (−10%):"},
    "total_max": {"uz": "Maksimal variant (taxminiy qismlar uchun kengroq):",
                  "ru": "Максимальный вариант (шире для ориентировочных частей):",
                  "en": "Maximum option (wider for the approximate parts):"},
    "total_approx": {"uz": "   shundan ~taxminiy:", "ru": "   из них ~ориентировочно:",
                     "en": "   of which ~approximate:"},
    "disclaimer": {
        "uz": "Bu taxminiy hisob. Yakuniy narx material tanlovi, bozor o'zgarishi "
              "va ishchi haqiga qarab farq qilishi mumkin. "
              "\"~taxminiy\" belgili qatorlar jami summaga kiritilgan, lekin "
              "ularning narxi aniq emas — final xarajat farq qilishi mumkin.",
        "ru": "Это ориентировочный расчёт. Итоговая цена может отличаться в зависимости от выбора "
              "материалов, изменения рынка и оплаты работы. "
              "Строки с пометкой \"~ориентировочно\" включены в общую сумму, но их цена "
              "не точная — итоговые расходы могут отличаться.",
        "en": "This is an approximate estimate. The final price can differ with the choice of "
              "materials, market changes and labour costs. "
              "Lines marked \"~approximate\" are included in the total, but their price "
              "is not exact — the final cost can differ.",
    },
    "electrical_warning": {
        "uz": "Elektr ishlari narxi taxminiy — elektrik ustasi bilan tasdiqlang.",
        "ru": "Стоимость электромонтажа ориентировочная — согласуйте с мастером-электриком.",
        "en": "The electrical work price is approximate — confirm it with an electrician.",
    },
    "made_by": {"uz": "Tuzilgan", "ru": "Составлено", "en": "Made by"},
    # Under the totals of a guest's PDF (spec 2026-11-20 mehmon rejimi); the web page shows
    # the same words from its own locale key smeta.guestPricesNote.
    "guest_prices_note": {
        "uz": "Narxlar taxminiy. Ro'yxatdan o'tsangiz, aniqlashtiriladi.",
        "ru": "Цены ориентировочные. После регистрации они будут уточнены.",
        "en": "Prices are approximate. Sign up to get them refined.",
    },
}


def pdf_text(key: str, lang: str, **values: object) -> str:
    """One of the PDF's fixed texts in *lang* (Uzbek when *lang* is not supported)."""
    text = PDF_TEXT[key][_lang(lang)]
    return text.format(**values) if values else text


def _main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: python -m app.services.smeta_text <frontend/src/i18n/locales>", file=sys.stderr)
        return 2
    src = Path(argv[1])
    data = {
        lang: extract_locale(json.loads((src / f"{lang}.json").read_text(encoding="utf-8")))
        for lang in LANGUAGES
    }
    _LOCALE_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {_LOCALE_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(_main(sys.argv))
