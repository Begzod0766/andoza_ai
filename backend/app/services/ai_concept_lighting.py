"""Use the same living-room lighting concept for the inspiration image and placed fixtures."""
import re

# Keep an explicit fixture choice ahead of a style preference.
_STYLES = {
    "safe": ("ceiling", "a low-profile flush ceiling light"),
    "bold": ("track", "a ceiling track with directional heads"),
    "unexpected": ("pendant", "a suspended pendant"),
}
_SPECIFIC = re.compile(r"qandil|lyustra|chandelier|люстр|pendant|osma chiroq|track|trek|трек|spot|led|bra\b|downlight|faqat|only|только|yoritishsiz|chiroqsiz|без свет", re.I)
_FLOOR = re.compile(r"torsher|торшер|floor lamp|pol chiro", re.I)
_NO_FLOOR = re.compile(r"(?:no |without |без )(?:a )?(?:floor lamp|торшер)|(?:torsher|pol chiro\w*).{0,14}(?:kerak emas|siz\b|qo.yma|bo.lmasin)", re.I)
_WARM = re.compile(r"iliq|warm|т[её]пл|2700|3000", re.I)


def _style(kind, prompt, room_type):
    if room_type != "mehmonxona" or _SPECIFIC.search(prompt):
        return None
    return _STYLES.get(kind)


def lighting_brief(kind, prompt, room_type=None):
    style = _style(kind, prompt, room_type)
    if not style:
        return ""
    lamp = ", one floor lamp beside the sofa" if _FLOOR.search(prompt) and not _NO_FLOOR.search(prompt) else ""
    tone = " with warm light" if _WARM.search(prompt) else ""
    return f" Lighting: {style[1]}{lamp}{tone}."


def refine_lighting(plan, kind, prompt, room_type=None):
    if room_type != "mehmonxona":
        return
    style = _style(kind, prompt, room_type)
    lights = plan.get("lights") or []
    overhead = [light for light in lights if light.get("type") not in ("floor_lamp", "bra", "bath")]
    if style:
        main = next((light for light in overhead if light.get("zone") == "center"), None)
        if main:
            main["type"] = style[0]
        elif not overhead and re.search(r"shift|ceiling|потол", prompt, re.I):
            lights.append({"type": style[0], "zone": "center"})
    plan["lights"] = lights
    if _NO_FLOOR.search(prompt):
        lights[:] = [light for light in lights if light["type"] != "floor_lamp"]
    elif _FLOOR.search(prompt):
        lamps = [light for light in lights if light["type"] == "floor_lamp"]
        if not lamps and len(lights) < 6:
            lights.append({"type": "floor_lamp", "zone": "center"})
        elif len(lamps) > 1 and re.search(r"(?:bitta|1 ta|one|один)\s+(?:torsher|floor lamp|торшер|pol chiro)", prompt, re.I):
            lights[:] = [light for light in lights if light["type"] != "floor_lamp" or light is lamps[0]]
    if _WARM.search(prompt):
        for lamp in lights:
            lamp["colorK"] = 2700 if "2700" in prompt else 3000
