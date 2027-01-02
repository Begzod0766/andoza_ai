import type { TFunction } from "i18next";
import i18n from "@/i18n";
import { fixtureDisplayName } from "@/lib/fixtureName";

/**
 * The estimate's lines in the UI language.
 *
 * The backend (app/services/smeta.py) writes every line's label, unit and warning in Uzbek,
 * and stores them so in the saved estimate's JSONB. Rather than change what is stored (old
 * estimates would stay Uzbek), the page translates the fixed parts here: the line's own name
 * ("Suvoq", "Grunt", ...), the labels the estimate makes up on its own ("Suvoq (gips) 30 kg
 * qop"), the unit and the warning sentences. A product's name after "Suvoq: " is the shop's
 * own and stays as the shop wrote it. Text this file does not know is shown unchanged, so a
 * new backend label is never lost, only left untranslated. Keep these in step with smeta.py.
 */

/** "Suvoq: <product>" and the like: the line's name before the colon. */
const LABEL_HEADS = {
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
  // A shop's stretch film and radiator the user picked (2026-12-14): "<head>: <product>".
  "Natyajnoy shift": "natyajnoy_shift",
  "Radiator": "radiator",
  "Santexnika": "santexnika",
  // A shop's pipe: "Kanalizatsiya quvuri Ø50: <product>".
  "Kanalizatsiya quvuri Ø50": "pipe_drain_50",
  "Kanalizatsiya quvuri Ø110": "pipe_drain_110",
  "Suv quvuri PPR Ø20": "pipe_water_20",
  // Tile work (spec 2026-11-10): a shop's product follows the colon.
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
  // A fixture's own parts (2026-11-13): a shop's product follows the colon.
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
  "Suv hisoblagichi": "water_meter",
  "Dag'al filtr": "water_filter",
  "Bosim reduktori": "pressure_reducer",
  "Teskari klapan": "check_valve",
  "Namga chidamli gipsokarton (quti)": "frame_box_board",
  "Fartuk plitkasi": "backsplash_tile",
  "Skinali (shisha fartuk)": "skinali",
  "Quti profili (karkas)": "frame_box_profile",
  "Elektr sochiq quritgich": "el_towel_rail",
  "Namga chidamli rozetka (IP44)": "socket_ip44",
  // The ceiling's finish (2026-11-18): a shop's product follows the colon.
  "Shift grunti": "shift_grunt",
  "Shift bo'yog'i": "shift_paint",
  "Namga chidamli shift bo'yog'i": "shift_paint_wet",
  "Qiyalik styajkasi aralashmasi": "slope_mix",
  "Styajka aralashmasi": "screed_mix",
  "Kir yuvish mashinasi rozetkasi (IP44)": "washer_socket",
  // The wall devices (2026-11-18)
  "Rozetka (bitta)": "el_socket1",
  "Rozetka (ikkitalik)": "el_socket2",
  "Media rozetka (TV, internet)": "el_socket_media",
  "Kuch rozetkasi (plita, 32 A)": "el_socket_power",
  "Kalit (bitta)": "el_switch1",
  "Kalit (ikkitalik)": "el_switch2",
  "Elektr qutisi (shchit)": "el_panel",
  "Avtomat 32 A (plita liniyasi)": "el_breaker_32",
} as const;

/** Labels the estimate writes in full, with no product name in them. */
const WHOLE_LABELS = {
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
  "Fitinglar": "fittings",  // the set per point of estimates made before 2026-11-11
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
  "Tortuvchi ventilyator": "fan",
  "Tortuvchi ventilyator Ø100": "fan_100",
  "Tortuvchi ventilyator Ø125": "fan_125",
  "Tortuvchi ventilyator Ø150": "fan_150",
  "Elektr kabel (ventilyator)": "fan_cable",
  "Ish: ventilyatorni o'rnatish": "work_fan",
  "Sochiq quritgich": "towel_rail",
  "Ish: sochiq quritgichni o'rnatish": "work_towel_rail",
  "Ish: gidroizolyatsiya": "work_wp",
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
} as const;

/** Uzbek light fixture names (smeta.py's LIGHT_TYPE_NAMES) -> the studio's light type. */
const LIGHT_NAMES = {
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
} as const;

const has = <T extends object>(table: T, key: string): key is Extract<keyof T, string> =>
  Object.prototype.hasOwnProperty.call(table, key);

/** A name the estimate made up itself (not a product's), translated; otherwise as it is. */
function localizeName(name: string, t: TFunction): string {
  if (has(WHOLE_LABELS, name)) return t(`smeta.line.${WHOLE_LABELS[name]}`);
  if (has(LIGHT_NAMES, name)) return t(`studio.lib.light.${LIGHT_NAMES[name]}.name`);
  return name;
}

/** The fixture's plain Uzbek name in "Ish: eski <name>ni olib chiqib tashlash" (smeta.py FIXTURE_WORK_NAMES). */
const FIXTURE_WORK_ROLES = {
  vanna: "bathtub", rakovina: "sink", unitaz: "toilet", dush: "shower", bide: "bidet", moyka: "kitchen_sink",
} as const;

export function localizeLabel(label: string, t: TFunction): string {
  let m = /^Ish: eski (\S+)ni olib chiqib tashlash$/.exec(label);
  if (m) {
    if (!has(FIXTURE_WORK_ROLES, m[1])) return label;
    const lng = (t as unknown as { lng?: string }).lng ?? i18n.language;
    const word = !lng || lng.startsWith("uz") ? m[1] : t(`smeta.line.fixture_${FIXTURE_WORK_ROLES[m[1]]}`).toLowerCase();
    return t("smeta.line.work_remove_fixture", { fixture: word });
  }
  m = /^Ish: olib chiqib tashlash — ([\s\S]+)$/.exec(label);
  if (m) return `${t("smeta.line.work_remove_item")} — ${localizeName(m[1], t)}`;
  m = /^Suvoq \(gips\) (\S+) kg qop$/.exec(label);
  if (m) return t("smeta.line.suvoq_bag", { kg: m[1] });
  m = /^Grunt \(asosiy qatlam\) (\S+) kg qop$/.exec(label);
  if (m) return t("smeta.line.grunt_bag", { kg: m[1] });
  m = /^Shift grunti \(asosiy qatlam\) (\S+) kg qop$/.exec(label);
  if (m) return t("smeta.line.shift_grunt_bag", { kg: m[1] });
  m = /^Shpatlyovka (\S+) kg qop$/.exec(label);
  if (m) return t("smeta.line.putty_bag", { kg: m[1] });
  m = /^Plintus \((\S+) m dona\)$/.exec(label);
  if (m) return t("smeta.line.plintus_piece", { m: m[1] });
  m = /^Galtel (.+) \((\S+) m dona\)$/.exec(label);
  if (m) return t("smeta.line.galtel_piece", { profile: m[1], m: m[2] });
  // "Oboy devor A" or "Oboy devor A: <product>": the wall's letter is a value, not a word.
  m = /^Oboy devor (\S+?)(?:: (.+))?$/.exec(label);
  if (m) return t("smeta.line.oboy_devor", { wall: m[1] }) + (m[2] !== undefined ? `: ${m[2]}` : "");
  // A towel rail by its size (2026-11-15): "Sochiq quritgich (50×80)"; the size is a value.
  m = /^(Sochiq quritgich|Elektr sochiq quritgich) \((\d+×\d+)\)$/.exec(label);
  if (m && has(WHOLE_LABELS, m[1])) return `${localizeName(m[1], t)} (${m[2]})`;
  if (has(WHOLE_LABELS, label)) return localizeName(label, t);
  // The head is everything before the first ": ", so "Shift profili: X" reads as "Shift profili".
  const colon = label.indexOf(": ");
  if (colon > 0) {
    const head = label.slice(0, colon);
    if (has(LABEL_HEADS, head)) {
      const name = label.slice(colon + 2);
      // A fixture reads by what it is in en/ru: "Rakovina 3" → "Sink 3" (lib/fixtureName).
      if (head === "Santexnika") return `${t("smeta.line.santexnika")}: ${fixtureDisplayName(name, t)}`;
      return `${t(`smeta.line.${LABEL_HEADS[head]}`)}: ${localizeName(name, t)}`;
    }
  }
  return label;
}

/** Units counted in whole things, which take the plural of the quantity. */
const COUNTED_UNITS = new Set(["qop", "dona", "rulon", "quti", "list", "komplekt", "nuqta"]);
const MEASURE_UNITS = { "litr": "litr", "m": "m", "m²": "m2", "m2": "m2", "kg": "kg" } as const;

export function localizeUnit(unit: string, quantity: number, t: TFunction): string {
  if (COUNTED_UNITS.has(unit)) {
    return t(`smeta.unit.${unit as "qop" | "dona" | "rulon" | "quti" | "list" | "komplekt" | "nuqta"}`, { count: quantity });
  }
  if (has(MEASURE_UNITS, unit)) return t(`smeta.unit.${MEASURE_UNITS[unit]}`);
  return unit;
}

/**
 * The formula vocabulary: smeta.py writes the working under each line as Uzbek words around
 * numbers ("34.7 m² × 8.5 kg/m² = 295.1 kg → 13 qop", "Devor 0: ... = 6 polosa; ..."). The
 * numbers are the estimate's and stay exactly as stored; only the words and units around them
 * are put in the UI language. First the fixed phrases (some carry a value of their own), then
 * every unit that follows a number. Each Uzbek locale value equals the Uzbek source, so an
 * Uzbek reader sees the stored text unchanged. Keep these in step with smeta.py.
 */
const FORMULA_PHRASES: ReadonlyArray<[RegExp, (t: TFunction, ...groups: string[]) => string]> = [
  // Waterproofing (spec 2026-11-10): "Pol 5.00 m² + devor tagi … + ho'l zona …".
  [/^Pol (?=\d)/g, (t) => `${t("smeta.formula.wp_floor")} `],
  [/ \+ devor tagi /g, (t) => ` + ${t("smeta.formula.wp_base")} `],
  [/ \+ ho'l zona /g, (t) => ` + ${t("smeta.formula.wp_wet")} `],
  [/Joylashtirilgan sxema bo'yicha o'lchangan \((\S+) m, zaxira bilan\)/g, (t, m) => t("smeta.formula.measured", { m })],
  [/\(teshiklar (\S+) m² polosaga ta'sir qilmaydi\)/g, (t, area) => `(${t("smeta.formula.openings", { area })})`],
  [/ — o'lchamiga qarab chop etiladi/g, (t) => ` — ${t("smeta.formula.printed")}`],
  [/(\S+) m lenta(?![\p{L}'])/gu, (t, m) => t("smeta.formula.strip", { m })],
  [/\(yuqori\/pastki karkas\)/g, (t) => `(${t("smeta.formula.frame")})`],
  // A heated floor (2026-11-18): "4.50 m² − 1.67 m² (jihozlar ostida) = …".
  [/\(jihozlar ostida\)/g, (t) => `(${t("smeta.formula.under_fixtures")})`],
  [/\((isrof|chiqindi|zaxira)\)/g, (t, word) => `(${t(`smeta.formula.${word as "isrof" | "chiqindi" | "zaxira"}`)})`],
  // "Devor 0: ..." opens a wallpaper wall's working; "(devor 1, 3)" names the painted walls.
  [/^Devor (\S+?):/g, (t, wall) => `${t("smeta.formula.wall_head", { wall })}:`],
  [/\(devor ([^)]+)\)/g, (t, walls) => `(${t("smeta.formula.walls", { walls, count: walls.split(",").length })})`],
  [/(?<![\p{L}'])Perimetr(?![\p{L}'])/gu, (t) => t("smeta.formula.perimeter")],
  [/ − eshiklar /g, (t) => ` − ${t("smeta.formula.doors")} `],
  // The pipe scheme (spec 2026-11-11): "Magistral 6.00 m + tik 1.20 m = …".
  [/^Magistral (?=\d)/g, (t) => `${t("smeta.formula.trunk")} `],
  [/ \+ tik bo'laklar (?=\d)/g, (t) => ` + ${t("smeta.formula.branch_pieces")} `],
  // A drain chase (2026-11-13): "Tik bo'laklar 1.20 m × 60 000 so'm".
  [/^Tik bo'laklar (?=\d)/, (t) => `${t("smeta.formula.branch_pieces_head")} `],
  [/ \+ tik (?=\d)/g, (t) => ` + ${t("smeta.formula.branch_pipes")} `], // estimates saved on 2026-11-11
  // A fan's sizing (2026-11-14): "13.5 m³ × 6 = 81 m³/soat → Ø100".
  [/(?<=\d) m³\/soat/g, (t) => ` ${t("smeta.formula.m3h")}`],
  [/(?<=\d) m³(?=\s|$)/g, (t) => ` ${t("smeta.formula.m3")}`],
  [/ so'm$/g, (t) => ` ${t("smeta.formula.som")}`],
  // A price per running metre (kitchen re-check 2026-11-19 R4): "10 000 000 so'm ÷ 4.00 m = 2 500 000 so'm/m × …".
  [/ so'm\/m(?= )/g, (t) => ` ${t("smeta.formula.som")}/${t("smeta.unit.m")}`],
  [/ so'm(?= ÷ )/g, (t) => ` ${t("smeta.formula.som")}`],
];

/** Things counted in whole units: the word takes the plural of the number before it. */
const FORMULA_COUNTED = {
  qop: "smeta.unit.qop", dona: "smeta.unit.dona", rulon: "smeta.unit.rulon", quti: "smeta.unit.quti",
  list: "smeta.unit.list", komplekt: "smeta.unit.komplekt", polosa: "smeta.formula.polosa", qatlam: "smeta.formula.qatlam", nuqta: "smeta.formula.nuqta",
  // What a fitting's count is made of (spec 2026-11-11).
  tarmoq: "smeta.formula.tarmoq", stoyak: "smeta.formula.stoyak", burchak: "smeta.formula.burchak", uch: "smeta.formula.uch", unitaz: "smeta.formula.unitaz", liniya: "smeta.formula.liniya", ulanish: "smeta.formula.ulanish",
  "xona burchagi": "smeta.formula.xona_burchagi", "magistral uchi": "smeta.formula.magistral_uchi",
  // What a fixture part's count is made of (2026-11-13).
  rakovina: "smeta.formula.rakovina", moyka: "smeta.formula.moyka", vanna: "smeta.formula.vanna", dush: "smeta.formula.dush", bide: "smeta.formula.bide", smesitel: "smeta.formula.smesitel", mashina: "smeta.formula.mashina",
  // Paint bought in whole cans (2026-11-18).
  banka: "smeta.formula.banka",
  // A radiator's sections (part D, 2026-12-06).
  seksiya: "smeta.formula.seksiya", radiator: "smeta.formula.radiator",
} as const;

/** A unit right after a number. Longer units first, so "m²/litr" is never read as "m²". */
const FORMULA_UNIT = /(\d+(?:\.\d+)?) (kg\/m²|m²\/litr|m²\/kg|m²\/quti|m²\/list|qop|dona|rulon|quti|list|komplekt|polosa|qatlam|nuqta|xona burchagi|magistral uchi|tarmoq|stoyak|burchak|uch|unitaz|liniya|ulanish|rakovina|moyka|vanna|dush|bide|smesitel|mashina|banka|seksiya|radiator|litr|m²|kg|sm|m)(?=$|[\s);,:])/g;

function formulaUnit(unit: string, count: number, t: TFunction): string {
  if (has(FORMULA_COUNTED, unit)) return t(FORMULA_COUNTED[unit], { count });
  const per = (name: "litr" | "quti" | "list") =>
    name === "litr" ? t("smeta.unit.litr") : t(`smeta.unit.${name}`, { count: 1 });
  switch (unit) {
    case "kg/m²": return `${t("smeta.unit.kg")}/${t("smeta.unit.m2")}`;
    case "m²/litr": return `${t("smeta.unit.m2")}/${per("litr")}`;
    case "m²/kg": return `${t("smeta.unit.m2")}/${t("smeta.unit.kg")}`;
    case "m²/quti": return `${t("smeta.unit.m2")}/${per("quti")}`;
    case "m²/list": return `${t("smeta.unit.m2")}/${per("list")}`;
    case "litr": return t("smeta.unit.litr");
    case "m²": return t("smeta.unit.m2");
    case "kg": return t("smeta.unit.kg");
    case "m": return t("smeta.unit.m");
    // A screed's thickness (2026-12-06): "(5 sm)" is "(5 cm)" in English (phone QA #4).
    case "sm": return t("smeta.formula.cm");
    default: return unit;
  }
}

/** A number and its unit, or a number's thousands, never split over two lines: on a phone
 *  «(5 sm)» broke into «(5» and «sm)» (phone QA 2026-12-06 c, #4). */
export function keepUnitsTogether(text: string): string {
  return text.replace(/(\d) (?=\d{3}(?!\d)|[^\s\d×÷=+−→≈(-])/g, "$1\u00a0");
}

/** A decimal without its trailing zeros: "9.0" → "9", "8.20" → "8.2" (phone QA 2026-12-06 b, #3). */
export function trimDecimals(text: string): string {
  return text.replace(/\b(\d+)\.(\d+)\b/g, (_match, whole: string, frac: string) => {
    const kept = frac.replace(/0+$/, "");
    return kept ? `${whole}.${kept}` : whole;
  });
}

/** A line's formula in the UI language, its decimals without trailing zeros. Unknown words stay as they are. */
export function localizeFormula(formula: string, t: TFunction): string {
  let out = trimDecimals(formula);
  for (const [pattern, render] of FORMULA_PHRASES) {
    out = out.replace(pattern, (_match, ...groups: unknown[]) =>
      render(t, ...groups.filter((g): g is string => typeof g === "string")));
  }
  return out.replace(FORMULA_UNIT, (_match, number: string, unit: string) =>
    `${number} ${formulaUnit(unit, Number(number), t)}`);
}

/** Every sentence the estimate's warnings are built from (smeta.py, smeta_ai.py). */
const WARNING_KEYS = [
  "market_unconfirmed",
  "norm_missing", "stand_in", "pick_for_exact", "paint_fallback", "pick_paint",
  "wallpaper_missing", "pick_material", "texture_pricing", "furniture_approx", "made_price_partial", "made_price_missing", "light_approx",
  "galtel_approx", "cable_measured", "cable_points", "cable_guess", "confirm_electrician",
  "ceiling_board", "ceiling_frame", "ceiling_strip", "ai_price", "plumbing_norm", "fittings_norm", "wall_tile_norm", "tile_norm",
  "extras_norm", "fan_cable_len", "stretch_ceiling",
] as const;

/** A warning is one or more fixed sentences joined by spaces: each known one is translated. */
export function localizeWarning(warning: string, t: TFunction): string {
  const uz = (key: (typeof WARNING_KEYS)[number]) => t(`smeta.warning.${key}`, { lng: "uz" });
  // The longest first, so a sentence is never half-replaced by a shorter one inside it.
  const keys = [...WARNING_KEYS].sort((a, b) => uz(b).length - uz(a).length);
  let out = warning;
  for (const key of keys) {
    const source = uz(key);
    if (out.includes(source)) out = out.split(source).join(t(`smeta.warning.${key}`));
  }
  return out;
}
