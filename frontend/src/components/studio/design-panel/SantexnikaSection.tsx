import { useMemo, useState } from "react";
import { nanoid } from "nanoid";
import { useTranslation } from "react-i18next";
import { useNamedFurniture } from "@/hooks/useShownFurniture";
import { useRoomStore } from "@/store/roomStore";
import type { PlumbingKind, PlumbingPoint } from "@/store/roomStore";
import { inferRole } from "@/lib/furnitureRole";
import { plumbingSummary, roomRiser } from "@/lib/plumbingRuns";
import { routeOf } from "@/lib/pipeScheme";
import { isElectricRail, withRailPoints } from "@/lib/towelRail";
import { ShopPickList } from "./ShopPickList";
import { plumbingPartKeys, WATER_INLET_KEYS, type PlumbingSmetaKey } from "@/lib/plumbingParts";
import type { TKey } from "@/i18n";
import { PlumbingEstimate } from "./PlumbingEstimate";
import { PlumbingFixtures } from "./PlumbingFixtures";
import { WallChips } from "./WallChips";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useWallItemClashes } from "@/features/studio/wallItemClashes";
import { removeFixture, type FixtureSel } from "@/features/studio/fixtureSelection";
import { useBoilerHomeless, useFixtureClearances, useFixtureOverlaps, useHatchBlockers } from "@/features/studio/fixtureClearance";
import { isDishwasher, isKitchenSink, withWasherPoints } from "@/lib/washer";
import { effectiveRoomType } from "@/lib/roomType";
import { wallNumber } from "@/lib/wallLabel";
import { formatDecimal } from "@/lib/utils";
import { fixtureDisplayName } from "@/lib/fixtureName";
import { FurnitureFitWarnings } from "./FurnitureFitWarnings";
import { PIPE_COLOUR } from "@/lib/pipeScheme";
import { screenChoice, screenedBaths, screenedShowers } from "@/lib/showerScreens";

const KINDS: PlumbingKind[] = ["drain", "cold", "hot"];

/**
 * The two plumbing stages (spec 2026-11-08, split 2026-11-18), shown in a bathroom or kitchen only.
 * Quvurlar, before the plaster: the drain and water points (the fixtures' own and any added by
 * hand), the riser, the pipe runs and the switches the estimate prices them by, summed up.
 * Jihozlar, after the floor: the fixtures and their clearance, towel rails, machines, the water
 * heater, the bath and shower screens and the fan. One component, so both read the same store.
 */
export function SantexnikaSection({ part, bathroom = false }: {
  /** Which of the two stages this is. */
  part: "quvurlar" | "jihozlar";
  /** The room is a bathroom: the towel rail and the extractor fan are offered (spec 2026-11-10). */
  bathroom?: boolean;
}) {
  const { t } = useTranslation();
  const pipes = part === "quvurlar";
  const ventFan = useRoomStore((s) => s.designState.ventFan);
  const plumbingDemolition = useRoomStore((s) => s.designState.plumbingDemolition);
  const pipesInWall = useRoomStore((s) => s.designState.pipesInWall);
  const collector = useRoomStore((s) => s.designState.waterScheme === "collector");
  const pipeAvoid = useRoomStore((s) => s.designState.pipeAvoid);
  const waterTrunk = useRoomStore((s) => s.designState.waterTrunk);
  const route = useMemo(() => routeOf({ pipeAvoid, waterTrunk }), [pipeAvoid, waterTrunk]);
  const waterHeater = useRoomStore((s) => s.designState.waterHeater);
  const floorDrain = useRoomStore((s) => s.designState.floorDrain);
  const waterInlet = useRoomStore((s) => s.designState.waterInlet);
  const bathScreen = useRoomStore((s) => screenChoice(s.designState.bathScreen));
  const showerScreen = useRoomStore((s) => screenChoice(s.designState.showerScreen));
  const setDesignState = useRoomStore((s) => s.setDesignState);
  const towelRails = useRoomStore((s) => s.towelRails);
  const addTowelRail = useRoomStore((s) => s.addTowelRail);
  /** Machines and rails touching a piece of furniture (2026-11-15): a warning on their row. */
  const clashes = useWallItemClashes();
  const clearances = useFixtureClearances();
  const hatchBlocked = useHatchBlockers();
  const overlapping = useFixtureOverlaps();
  const boilerHomeless = useBoilerHomeless();
  const clashNote = (id: string) => clashes[id] && (
    <p role="alert" className="basis-full text-[11px] text-red-500">{t("studio.santexnika.clash", { names: clashes[id].join(", ") })}</p>
  );
  const washers = useRoomStore((s) => s.washers);
  const addWasher = useRoomStore((s) => s.addWasher);
  /** The last "add a washing machine" found no place for one. */
  const [noWasherRoom, setNoWasherRoom] = useState(false);
  // A dishwasher (2026-11-16): offered in a kitchen, listed and removable in any room.
  const kitchen = useRoomStore((s) => effectiveRoomType(s.roomType, s.name) === "oshxona");
  const addDishwasher = useRoomStore((s) => s.addDishwasher);
  const [noDishRoom, setNoDishRoom] = useState(false);
  const dishwashers = washers.filter(isDishwasher);
  // A kitchen sink (kitchen QA 2026-11-18 K1): the catalog sells none, so a kitchen adds one here.
  const sinks = washers.filter(isKitchenSink);
  const addKitchenSink = useRoomStore((s) => s.addKitchenSink);
  const [noSinkRoom, setNoSinkRoom] = useState(false);
  const washingMachines = washers.filter((m) => !isDishwasher(m) && !isKitchenSink(m));
  /** The last "add a rail" found no wall with room for one. */
  const [noRailRoom, setNoRailRoom] = useState(false);
  const furniture = useNamedFurniture();
  const catalog = useRoomStore((s) => s.catalogFurniture);
  const plumbing = useRoomStore((s) => s.plumbing);
  const geometry = useRoomStore((s) => s.geometry);
  const addPlumbing = useRoomStore((s) => s.addPlumbing);
  const removePlumbing = useRoomStore((s) => s.removePlumbing);
  const plumbingRiser = useRoomStore((s) => s.plumbingRiser);
  const setPlumbingRiser = useRoomStore((s) => s.setPlumbingRiser);
  /** The distance being typed, until it is committed (blur or Enter); null shows the riser's own. */
  const [riserDraft, setRiserDraft] = useState<string | null>(null);
  const showPipeRuns = useRoomStore((s) => s.showPipeRuns);
  const setShowPipeRuns = useRoomStore((s) => s.setShowPipeRuns);
  // The runs stay drawn until the box is unticked, also after the panel closes: on a phone the open
  // panel covers half the 3D (mobile QA 2026-11-09 #3, the user's call).
  const [kind, setKind] = useState<PlumbingKind>("drain");
  const [wallId, setWallId] = useState(geometry.walls[0]?.id ?? "A");
  const [heightCm, setHeightCm] = useState("50");
  /** Where along the wall a hand point goes (kitchen QA 2026-11-18 K5); empty = the wall's middle. */
  const [posCm, setPosCm] = useState("");
  /** The hand point's form, folded until asked for (2026-11-23): the fixtures' points come by themselves. */
  const [extraOpen, setExtraOpen] = useState(false);

  const byId = new Map(catalog.map((c) => [c.id, c]));
  // The parts the estimate prices for the room's fixtures and machines (2026-12-14): a shop list for each.
  const partKeys = plumbingPartKeys({
    fixtures: furniture.map((f) => {
      const row = byId.get(f.furniture_id);
      const name = row?.name_uz ?? f.name ?? f.furniture_id;
      return { role: inferRole(row?.category ?? null, name), name };
    }),
    kitchen, kitchenSinks: sinks.length, machines: washingMachines.length, dishwashers: dishwashers.length,
    floorDrain: floorDrain === true,
  });
  /** «Do'kondan: Rakovina smesiteli»: a shop list for one plumbing part (seller catalogue step 5). */
  const partList = (key: PlumbingSmetaKey) => (
    <ShopPickList key={key} smetaKey={key}
      title={t("studio.santexnika.part_shop", { name: t(`dokon.admin.smeta_key.${key}` as TKey) })} />
  );
  /** A picked rail's colour tints the 3D rails of its kind (towelRail.railColour); cleared with the pick. */
  const railPick = (kind: "water" | "electric") => (product: { color_hex?: string | null } | null) => {
    const { [kind]: _old, ...rest } = useRoomStore.getState().designState.railColors ?? {};
    setDesignState({ railColors: product?.color_hex ? { ...rest, [kind]: product.color_hex } : rest });
  };
  // A floor drain is offered only with a shower in the room (spec 2026-11-13).
  const hasShower = furniture.some((f) => {
    const row = byId.get(f.furniture_id);
    return inferRole(row?.category ?? null, row?.name_uz ?? f.name ?? f.furniture_id) === "shower";
  });
  // A rail's two points are worked out from it, never saved: shown and summed with the rest.
  // A washing machine's two likewise (spec 2026-11-13).
  const points = withWasherPoints(withRailPoints(plumbing, towelRails, geometry), washers, geometry);
  const riser = roomRiser(geometry, plumbingRiser);
  const sum = plumbingSummary(geometry, points, riser, collector, route);
  /** Sets the riser by hand, kept on its wall (roomRiser clamps it). */
  const placeRiser = (wallId: string, positionMm: number) =>
    setPlumbingRiser(roomRiser(geometry, { wallId, positionMm }));
  function commitRiserDraft() {
    if (riserDraft == null) return;
    const cm = Number(riserDraft.replace(",", "."));
    setRiserDraft(null);
    if (Number.isFinite(cm)) placeRiser(riser.wallId, Math.round(cm * 10));
  }
  // A row names its piece, numbered when there are two (2026-11-23): where it stands is seen in the 3D, and
  // «A devor · chetidan 65 sm · 100 sm balandda» was the text the user found too much. Two rails on one wall
  // (#359) are told apart by number.
  const numbered = (label: string, i: number, n: number) => (n > 1 ? `${label} ${i + 1}` : label);
  const where = (p: PlumbingPoint) => t("studio.santexnika.where", { wall: wallNumber(p.wallId), cm: Math.round(p.heightMm / 10) });

  // The room's walls can change under an open panel (another room, a resize): the picker keeps to them.
  const pickedWall = geometry.walls.some((w) => w.id === wallId) ? wallId : (geometry.walls[0]?.id ?? "A");

  function add() {
    // Read the walls as they are now, not as they were when the panel last drew.
    const walls = useRoomStore.getState().geometry.walls;
    const target = walls.some((w) => w.id === wallId) ? wallId : (walls[0]?.id ?? "A");
    const wall = walls.find((w) => w.id === target);
    const cm = Number(heightCm.replace(",", "."));
    const lengthMm = wall?.length ?? 0;
    const along = posCm.trim() === "" ? NaN : Number(posCm.replace(",", "."));
    addPlumbing({
      id: nanoid(), kind, wallId: target, heightMm: Number.isFinite(cm) ? Math.max(0, Math.round(cm * 10)) : 0,
      positionMm: Number.isFinite(along) ? Math.min(lengthMm, Math.max(0, Math.round(along * 10))) : Math.round(lengthMm / 2),
      diameterMm: kind === "drain" ? 50 : 20,
    });
  }

  const field = "w-full rounded-lg border border-line bg-card px-2 py-1.5 text-[12px] text-ink";
  // The pieces the panel itself adds: one row each, named, with its own controls and a × a finger can hit.
  const rowClass = "flex flex-wrap items-center gap-2 rounded-lg border border-line bg-card px-3 py-2";
  const nameClass = "min-w-0 flex-1 text-[13px] text-ink";
  // A row names its piece and says what it touches (PR2, 2026-11-24): its own controls (water or electric, size,
  // width) are on its card in the 3D, a tap on it there. It is deleted by a press and hold on it there, and by
  // the row's ×, as a fixture in the list above is (phone QA 2026-12-21 F3: the hold alone was found by nobody).
  // Its red is a mouse's hover only (phone QA after #618): a phone keeps :hover where the finger was, so the next
  // row's ×, slid up under it once a row went, stayed red.
  const fixtureRow = (sel: FixtureSel, name: string) => (
    <li key={sel.id} aria-label={name} className={rowClass}>
      <span className={nameClass}>{name}</span>
      {clashNote(sel.id)}
      <button type="button" onClick={() => removeFixture(sel)} aria-label={t("studio.santexnika.remove_named", { name })}
        className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg leading-none text-ink-muted [@media(hover:hover)]:hover:text-red-500">×</button>
    </li>
  );
  const railRows = towelRails.map((r, i) => fixtureRow({ kind: "rail", id: r.id }, numbered(t("studio.santexnika.rail"), i, towelRails.length)));
  const sinkRows = sinks.map((m, i) => fixtureRow({ kind: "machine", id: m.id }, numbered(t("studio.santexnika.sink"), i, sinks.length)));
  const washerRows = washingMachines.map((m, i) => fixtureRow({ kind: "machine", id: m.id }, numbered(t("studio.santexnika.washer"), i, washingMachines.length)));
  const dishRows = dishwashers.map((m, i) => fixtureRow({ kind: "machine", id: m.id }, numbered(t("studio.santexnika.dish"), i, dishwashers.length)));
  /** One short "+ name" button each, in a row (2026-11-23): was a full-width button under each list. */
  const addChip = (key: "rail_add" | "washer_add" | "dish_add" | "sink_add", label: string, onClick: () => void) => (
    <button key={key} type="button" onClick={onClick} aria-label={t(`studio.santexnika.${key}`)}
      className="min-h-11 rounded-2xl border border-line px-3 text-[12px] font-semibold text-ink hover:border-brand/50 hover:text-accent">
      + {label}
    </button>
  );
  const noRoom = (on: boolean, key: "rail_no_room" | "washer_no_room" | "dish_no_room" | "sink_no_room") => on && <p key={key} role="alert" className="text-[11px] text-red-500">{t(`studio.santexnika.${key}`)}</p>;
  // A kitchen's sink (K1), in both stages: its points come with it in Quvurlar, it is fitted in Jihozlar.
  const sinkAdd = kitchen && addChip("sink_add", t("studio.santexnika.sink"), () => setNoSinkRoom(!addKitchenSink()));
  const machines = (rows: React.ReactNode[], adds: React.ReactNode[], alerts: React.ReactNode[]) => (rows.flat().length > 0 || adds.some(Boolean)) && (
    <div className="space-y-1.5">
      {rows.flat().length > 0 && <ul className="space-y-1">{rows}</ul>}
      {adds.some(Boolean) && <div className="flex flex-wrap gap-1.5">{adds}</div>}
      {alerts}
    </div>
  );
  return (
    <section className="space-y-3 text-ink [&_input[type=checkbox]]:size-5 [&_input[type=checkbox]]:accent-brand">
      <div>
        <h3 className="text-base font-semibold">{t(pipes ? "studio.lib.stage.quvurlar" : "studio.lib.stage.jihozlar")}</h3>
        <p className="mt-1 text-sm text-ink-muted">
          {t(pipes ? "studio.santexnika.auto_hint" : "studio.santexnika.fixture_help")}
        </p>
      </div>
      {pipes ? (<>
      {/* The fixtures first (QA 2026-11-18 #5): the points below are theirs. A kitchen's catalog has
          none (kitchen QA 2026-11-18 K1): its sink is added below instead, so the picker is left out. */}
      <PlumbingFixtures optional={kitchen} />
      {machines([sinkRows], [sinkAdd], [noRoom(noSinkRoom, "sink_no_room")])}
      {points.length > 0 && (
      <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={showPipeRuns} onChange={(e) => setShowPipeRuns(e.target.checked)} />
        {t("studio.santexnika.show_3d")}
      </label>
      )}
      {plumbingRiser && <p className="text-xs text-ink-muted">{t("studio.santexnika.manual")}</p>}
      <details className="group rounded-2xl border border-line">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          {t("studio.santexnika.advanced")}
          <span aria-hidden="true" className="text-lg text-ink-muted group-open:rotate-180">⌄</span>
        </summary>
        <div className="space-y-3 border-t border-line p-3 text-sm [&_label]:min-h-11 [&_label]:text-[13px] [&_input:not([type=checkbox])]:min-h-11 [&_input:not([type=checkbox])]:text-base">
      <div>
        <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-ink-muted">{t("studio.santexnika.connections")}</span>
        <ul className="space-y-1">
          {points.map((p) => (
            <li key={p.id} aria-label={`${t(`studio.santexnika.${p.kind}`)}, ${where(p)}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2">
              <span className="flex items-center gap-2 text-[12px] text-ink">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: PIPE_COLOUR[p.kind] }} />
                {t(`studio.santexnika.${p.kind}`)} · {where(p)}
                {p.fixtureId && <span className="text-[10px] text-ink-muted">({t("studio.santexnika.own")})</span>}
                {p.railId && <span className="text-[10px] text-ink-muted">({t("studio.santexnika.rail_own")})</span>}
                {p.washerId && <span className="text-[10px] text-ink-muted">({t(sinks.some((d) => d.id === p.washerId) ? "studio.santexnika.sink_own" : dishwashers.some((d) => d.id === p.washerId) ? "studio.santexnika.dish_own" : "studio.santexnika.washer_own")})</span>}
              </span>
              {!p.fixtureId && !p.railId && !p.washerId && (
                <button type="button" onClick={() => removePlumbing(p.id)} className="text-[11px] font-medium text-red-500 hover:text-red-600">
                  {t("studio.santexnika.remove")}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <button type="button" aria-expanded={extraOpen} onClick={() => setExtraOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between rounded-full border border-line px-4 text-[12px] font-semibold text-ink hover:border-brand/50">
        {t("studio.santexnika.extra_point")}
        <span aria-hidden="true" className="text-ink-muted">{extraOpen ? "−" : "+"}</span>
      </button>
      {extraOpen && (<>
      {/* The kind has a row to itself: in a third of the panel «Канализация» was cut short (mobile QA 2026-11-11 #7). */}
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 text-[10px] text-ink-muted">{t("studio.santexnika.kind")}
          <select aria-label={t("studio.santexnika.kind")} value={kind} onChange={(e) => setKind(e.target.value as PlumbingKind)} className={field}>
            {KINDS.map((k) => <option key={k} value={k}>{t(`studio.santexnika.${k}`)}</option>)}
          </select>
        </label>
        <label className="text-[10px] text-ink-muted">{t("studio.santexnika.wall")}
          <select aria-label={t("studio.santexnika.wall")} value={pickedWall} onChange={(e) => setWallId(e.target.value)} className={field}>
            {geometry.walls.map((w) => <option key={w.id} value={w.id}>{wallNumber(w.id)}</option>)}
          </select>
        </label>
        <label className="text-[10px] text-ink-muted">{t("studio.santexnika.height")}
          <input aria-label={t("studio.santexnika.height")} inputMode="decimal" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} className={field}
            // On a phone the keyboard came up over the field (mobile QA 2026-11-09 #4).
            onFocus={(e) => e.currentTarget.scrollIntoView?.({ block: "center", behavior: "smooth" })} />
        </label>
        <label className="col-span-2 text-[10px] text-ink-muted">{t("studio.santexnika.point_pos")}
          <input aria-label={t("studio.santexnika.point_pos")} inputMode="decimal" value={posCm} onChange={(e) => setPosCm(e.target.value)} className={field}
            placeholder={String(Math.round((geometry.walls.find((w) => w.id === pickedWall)?.length ?? 0) / 20))}
            onFocus={(e) => e.currentTarget.scrollIntoView?.({ block: "center", behavior: "smooth" })} />
        </label>
      </div>
      <button type="button" onClick={add} className="w-full rounded-full border border-line py-2 text-[12px] font-semibold text-ink hover:border-brand/50 hover:text-accent">
        {t("studio.santexnika.add")}
      </button>
      </>)}


      {/* The riser the user moves (2026-11-13): the pipes start here. Also dragged along the walls in 3D. */}
      <div className="space-y-1.5">
        <span className="block text-[10px] font-bold uppercase tracking-widest text-ink-muted">{t("studio.santexnika.main_pipe")}</span>
        <p className="text-xs text-ink-muted">{t("studio.santexnika.main_pipe_hint")}</p>
        {!plumbingRiser && <p className="text-xs font-medium text-accent">✓ {t("studio.santexnika.automatic")}</p>}
        <WallChips label={t("studio.santexnika.riser_wall")} walls={geometry.walls} value={riser.wallId}
          onPick={(id) => placeRiser(id, riser.positionMm)} />
        <div>
          <label className="block text-[10px] text-ink-muted">{t("studio.santexnika.riser_pos")}
            <input aria-label={t("studio.santexnika.riser_pos")} inputMode="decimal" className={field}
              value={riserDraft ?? String(Math.round(riser.positionMm / 10))}
              onChange={(e) => setRiserDraft(e.target.value)} onBlur={commitRiserDraft}
              onKeyDown={(e) => { if (e.key === "Enter") commitRiserDraft(); }}
              onFocus={(e) => e.currentTarget.scrollIntoView?.({ block: "center", behavior: "smooth" })} />
          </label>
        </div>
        <button type="button" disabled={!plumbingRiser} onClick={() => { setRiserDraft(null); setPlumbingRiser(null); }}
          className="w-full rounded-full border border-line py-2 text-[12px] font-semibold text-ink hover:border-brand/50 hover:text-accent disabled:opacity-50 disabled:hover:border-line disabled:hover:text-ink">
          {t("studio.santexnika.riser_auto")}
        </button>
      </div>

      {/* Tees until a collector is picked (2026-11-18): the estimate reads only an exact "collector". */}
      {/* Chips, not a native select (2026-12-08): the OS picker is oversized on the phone. */}
      <div className="space-y-1.5 text-[12px] text-ink">
        <h4 className="text-sm font-semibold">{t("studio.santexnika.scheme_title")}</h4>
        <p className="text-xs text-ink-muted">{t("studio.santexnika.scheme_help")}</p>
        <SegmentedControl size="sm" block aria-label={t("studio.santexnika.water_scheme")}
          value={collector ? "collector" : "tee"}
          onChange={(v) => setDesignState({ waterScheme: v === "collector" ? "collector" : undefined })}
          options={[
            { value: "tee", label: t("studio.santexnika.water_scheme_tee") },
            { value: "collector", label: t("studio.santexnika.water_scheme_collector") },
          ]} />
        <p className="text-[11px] text-ink-muted">
          {t(collector ? "studio.santexnika.water_scheme_collector_hint" : "studio.santexnika.water_scheme_tee_hint")}
        </p>
        {collector && partList("kollektor")}
      </div>
      <div>
        <h4 className="text-sm font-semibold">{t("studio.santexnika.work")}</h4>
        <p className="text-xs text-ink-muted">{t("studio.santexnika.estimate_hint")}</p>
      </div>
      {/* For the estimate (2026-11-13): the old plumbing taken out (off unless ticked), the walls
          chased for the pipes (on unless unticked). smeta.py reads exactly true / exactly false. */}
      <label className="flex items-center gap-2 text-[12px] text-ink">
        <input type="checkbox" checked={plumbingDemolition === true} onChange={(e) => setDesignState({ plumbingDemolition: e.target.checked })} />
        {t("studio.santexnika.demolition")}
      </label>
      <label className="flex items-center gap-2 text-[12px] text-ink">
        <input type="checkbox" checked={pipesInWall !== false} onChange={(e) => setDesignState({ pipesInWall: e.target.checked })} />
        {t("studio.santexnika.in_wall")}
      </label>
      {hasShower && (
        <label className="flex items-center gap-2 text-[12px] text-ink">
          {/* Off unless ticked: the estimate reads only an exact true (smeta.py _fixture_part_lines). */}
          <input type="checkbox" checked={floorDrain === true} onChange={(e) => setDesignState({ floorDrain: e.target.checked })} />
          {t("studio.santexnika.floor_drain")}
        </label>
      )}
      <label className="flex items-center gap-2 text-[12px] text-ink">
        {/* Off unless ticked: the estimate reads only an exact true (smeta.py _water_inlet_lines). */}
        <input type="checkbox" checked={waterInlet === true} onChange={(e) => setDesignState({ waterInlet: e.target.checked })} />
        {t("studio.santexnika.water_inlet")}
      </label>
      {waterInlet === true && WATER_INLET_KEYS.map(partList)}

      <p className="text-[11px] font-medium text-ink">
        {t("studio.santexnika.summary", { dp: sum.drain.points, dm: formatDecimal(sum.drain.m, 1), wp: sum.water.points, wm: formatDecimal(sum.water.m, 1) })}
      </p>
        </div>
      </details>
      </>) : (<>
      <PlumbingFixtures optional={kitchen} title={false}>
        {/* A fixture out of the room or in the door's swing (2026-11-18): a warning only. */}
        <FurnitureFitWarnings />
        {/* Free floor in front of a fixture (2026-11-18): a warning only, nothing is moved. */}
        {clearances.map((c) => (
          <p key={c.id} role="alert" className="mt-1.5 text-[11px] text-red-500">
            {t("studio.santexnika.clearance", { name: fixtureDisplayName(c.name, t), free: c.freeCm, need: c.needCm })}
          </p>
        ))}
        {/* Pieces standing in each other (mobile QA 2026-11-18): the room has no floor for both. A warning only. */}
        {overlapping.map(([a, b]) => (
          <p key={`${a}|${b}`} role="alert" className="mt-1.5 text-[11px] text-red-500">
            {t("studio.santexnika.overlap", { a: fixtureDisplayName(a, t), b: fixtureDisplayName(b, t) })}
          </p>
        ))}
        {/* The riser box's hatch must stay reachable (2026-11-18): a warning only. */}
        {hatchBlocked.length > 0 && (
          <p role="alert" className="mt-1.5 text-[11px] text-red-500">
            {t("studio.santexnika.hatch_blocked", { names: hatchBlocked.map((n) => fixtureDisplayName(n, t)).join(", ") })}
          </p>
        )}
      </PlumbingFixtures>

      {/* The panel's own pieces (2026-11-23): one list, one row of "+" buttons. Adding a rail is for a bathroom,
          a sink and a dishwasher for a kitchen; one already standing is listed, and removable, in any room. */}
      {machines(
        [railRows, sinkRows, washerRows, dishRows],
        [
          bathroom && addChip("rail_add", t("studio.santexnika.rail"), () => setNoRailRoom(!addTowelRail())),
          addChip("washer_add", t("studio.santexnika.washer"), () => setNoWasherRoom(!addWasher())),
          kitchen && addChip("dish_add", t("studio.santexnika.dish"), () => setNoDishRoom(!addDishwasher())),
          sinkAdd,
        ],
        [
          noRoom(noRailRoom, "rail_no_room"), noRoom(noWasherRoom, "washer_no_room"),
          noRoom(noDishRoom, "dish_no_room"), noRoom(noSinkRoom, "sink_no_room"),
        ],
      )}
      <details className="group rounded-2xl border border-line">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          {t("studio.santexnika.advanced")}
          <span aria-hidden="true" className="text-lg text-ink-muted group-open:rotate-180">⌄</span>
        </summary>
        <div className="space-y-3 border-t border-line p-3 text-sm [&_label]:min-h-11 [&_label]:text-[13px] [&_input:not([type=checkbox])]:min-h-11 [&_input:not([type=checkbox])]:text-base">
      <p className="text-xs text-ink-muted">{t("studio.santexnika.estimate_hint")}</p>
      {/* A shop product of the user's own for each kind of rail in the room (2026-11-15). */}
      {towelRails.some((r) => !isElectricRail(r)) && <ShopPickList smetaKey="sochiq_quritgich" title={t("studio.santexnika.rail_shop")} onPick={railPick("water")} />}
      {towelRails.some(isElectricRail) && <ShopPickList smetaKey="sochiq_quritgich_el" title={t("studio.santexnika.rail_shop_el")} onPick={railPick("electric")} />}
      {/* The shop's mixers, traps, hoses, frames and machine taps for the parts the room needs (2026-12-14). */}
      {partKeys.map(partList)}

      <label className="flex items-center gap-2 text-[12px] text-ink">
        {/* Off unless ticked: the estimate reads only an exact true (smeta.py _water_heater_lines). */}
        <input type="checkbox" checked={waterHeater === true} onChange={(e) => setDesignState({ waterHeater: e.target.checked })} />
        {t("studio.santexnika.water_heater")}
      </label>
      {waterHeater === true && partList("boyler")}
      {/* No wall takes the heater (2026-11-18): it is priced but cannot be drawn, so say so. */}
      {boilerHomeless && (
        <p role="alert" className="text-[11px] text-red-500">{t("studio.santexnika.boiler_homeless")}</p>
      )}
      {/* A bath's and a shower's screen (2026-11-18): none until picked; a cabin or a shower panel has its own glass. */}
      {([
        ["bathScreen", "screen_bath", bathScreen, screenedBaths(furniture, catalog).length > 0],
        ["showerScreen", "screen_shower", showerScreen, screenedShowers(furniture, catalog).length > 0],
      ] as const).map(([key, label, value, shown]) => shown && (
        <div key={key} className="space-y-1.5 text-[12px] text-ink">
          <p>{t(`studio.santexnika.${label}`)}</p>
          <SegmentedControl size="sm" block aria-label={t(`studio.santexnika.${label}`)}
            value={value ?? "none"}
            onChange={(v) => setDesignState({ [key]: screenChoice(v) ?? undefined })}
            options={[
              { value: "none", label: t("studio.santexnika.screen_none") },
              { value: "glass", label: t("studio.santexnika.screen_glass") },
              { value: "curtain", label: t("studio.santexnika.screen_curtain") },
            ]} />
        </div>
      ))}

      {/* The shops' sanitary silicone and, in a bathroom, its waterproofing (seller catalogue step 7). */}
      <ShopPickList smetaKey="silikon" title={t("studio.dp.shop_silicone")} />
      {bathroom && <ShopPickList smetaKey="gidro_mastika" title={t("studio.dp.shop_mastic")} />}
      {bathroom && <ShopPickList smetaKey="gidro_lenta" title={t("studio.dp.shop_tape")} />}
      {bathroom && (
        <label className="flex items-center gap-2 text-[12px] text-ink">
          {/* On unless switched off: the estimate reads only an exact false (smeta.py _fan_lines). */}
          <input type="checkbox" checked={ventFan !== false} onChange={(e) => setDesignState({ ventFan: e.target.checked })} />
          {t("studio.santexnika.fan")}
        </label>
      )}
        </div>
      </details>
      </>)}
      <PlumbingEstimate geometry={geometry} points={points} riser={riser} />
    </section>
  );
}
