import { useTranslation } from "react-i18next";
import { ArrowDownToLine, Camera, Home, PanelLeft, PanelRight, RotateCcw, Sparkles, Square } from "lucide-react";
import { VIEW_CHOICES, type ViewChoice } from "@/lib/viewPresets";
import { CAMERA_CHOICES, cameraLabel, cameraTitle, RENDER_ASPECTS, type RenderAspect } from "@/lib/roomCameras";
import { AiDesignerButton, CameraButton, LockButton } from "./CanvasButtons";
import { MoveRoomsButton } from "./RoomSlide";
import { cameraRowRightInset, showsEditingCorners } from "./cameraViewChrome";

export interface CameraBarProps extends CameraViewProps {
  /** Whether the camera button has its list open. */
  listOpen: boolean;
  onToggleList(): void;
  /** Stand at a camera: null for the 360 one (ThreeDPage's `enterCamera`). */
  onPick(station: number | null): void;
  panorama: boolean;
  /** 1-based fixed camera, or null. */
  cameraStation: number | null;
  aspect: RenderAspect;
  onAspect(aspect: RenderAspect): void;
  /** The 360 camera's Render: the render sheet. */
  onRender360(): void;
  /** A fixed camera's Render: its still (RoomCameras' `requestViewCapture`). */
  onRenderStill(): void;
  /** How many pictures are saved for the room; the button shows from one. */
  savedCount: number;
  onOpenGallery(): void;
  viewLocked: boolean;
  onToggleLock(): void;
  /** "Move rooms" — a flat of several rooms, and not while locked. */
  showMoveRooms: boolean;
  moveRoomsOn: boolean;
  onToggleMoveRooms(): void;
  /** Opens the AI designer — its button stands right after move-rooms. */
  onOpenAi(): void;
  /** The lock's tour text ("restored" while the tour holds a lock it lifted). */
  lockTourVariant?: string;
  /** Whether the Flat toggle stands in the bottom-right corner (a flat of several rooms). */
  flatShown: boolean;
  /**
   * The phone (spec 2026-12-01): the camera, the AI designer and the lock stand in the header
   * (PhoneTopTools), and the rest of the row under it, away from the thumb — Render is never tapped
   * by accident. Flat stands at the top right there, so the row stops short of it.
   */
  compact?: boolean;
  /** ⟲: back to the opening view (spec 2026-12-04, 6A). */
  onResetView(): void;
}

const VIEW_ICONS: Record<ViewChoice, typeof Home> = {
  overview: Home, front: Square, left: PanelLeft, right: PanelRight, top: ArrowDownToLine,
};
const VIEW_LABEL_KEYS = {
  overview: "studio.lib.camera.umumiy", front: "studio.lib.camera.old", left: "studio.lib.camera.chap",
  right: "studio.lib.camera.ong", top: "studio.lib.camera.yuqori",
} as const satisfies Record<ViewChoice, string>;

/** What the camera list needs beyond the cameras themselves (spec 2026-12-04, 6A + 6b). */
export interface CameraViewProps {
  /** The ready view last picked; null once the user moved the camera themselves. */
  view: ViewChoice | null;
  onView(view: ViewChoice): void;
  /** False where turning the free camera means nothing (move-rooms mode). */
  showViews: boolean;
  /** 6b: a free still of the view on screen. */
  onSnapshot(): void;
  /**
   * «✨ Render»: to the 360 camera with the render sheet already open. It only opens the sheet —
   * the credit is spent by the sheet's own button (#365), never by this row.
   */
  onRender(): void;
}

/**
 * The camera list, in two groups (tester item 6, spec 2026-12-04):
 *  - «Ko'rinish»: ready views that only turn the free camera (lib/viewPresets) — the user keeps
 *    turning it with a finger afterwards;
 *  - «Rasm uchun»: a still of the view on screen (6b), the 360 camera and the four corner cameras,
 *    the corners as one row of numbered buttons so the list stays short on a phone.
 * On a card rather than as loose chips: group titles over the 3D room would not read. `place`
 * puts it beside its button — rising from the desktop's bottom row (`bottom-full`), dropping from
 * the phone's header (`fixed`, across the screen under the header: anchored to its button it ran
 * off the right edge). Laid over the room, so opening it moves nothing.
 */
export function CameraList({ place, onPick, panorama, cameraStation, view, onView, showViews, onSnapshot, onRender }: {
  place: string;
  onPick(station: number | null): void;
  panorama: boolean;
  cameraStation: number | null;
} & CameraViewProps) {
  const { t } = useTranslation();
  const free = !panorama && cameraStation == null;
  const row = (active: boolean) =>
    `h-11 w-full pl-2 pr-4 rounded-xl flex items-center gap-2.5 whitespace-nowrap text-[13px] font-bold transition-colors ${
      active ? "bg-brand text-white" : "text-brand hover:bg-brand/5"
    }`;
  const badge = (active: boolean) =>
    `w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-[11px] ${active ? "bg-white/20" : "bg-brand/10"}`;
  const title = "px-2 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400";
  const c360 = CAMERA_CHOICES.find((c) => c.station == null)!;
  const corners = CAMERA_CHOICES.filter((c) => c.station != null);

  return (
    <div
      data-testid="camera-list"
      className={`${place} z-10 flex min-w-[13rem] flex-col gap-1 rounded-2xl bg-white/95 p-1.5 shadow-xl ring-1 ring-black/5 animate-[radialpop_120ms_ease-out]`}
    >
      {showViews && (
        <div role="group" aria-label={t("studio.lib.camera.guruh_korinish")} className="flex flex-col">
          <p aria-hidden className={title}>{t("studio.lib.camera.guruh_korinish")}</p>
          {VIEW_CHOICES.map((v) => {
            const active = free && view === v;
            const Icon = VIEW_ICONS[v];
            return (
              <button key={v} type="button" onClick={() => onView(v)} aria-pressed={active} className={row(active)}>
                <span className={badge(active)}><Icon className="w-4 h-4" aria-hidden /></span>
                {t(VIEW_LABEL_KEYS[v])}
              </button>
            );
          })}
        </div>
      )}
      <div role="group" aria-label={t("studio.lib.camera.guruh_rasm")} className="flex flex-col">
        <p aria-hidden className={title}>{t("studio.lib.camera.guruh_rasm")}</p>
        <button type="button" onClick={onSnapshot} className={row(false)}>
          <span className={badge(false)}><Camera className="w-4 h-4" aria-hidden /></span>
          {t("studio.lib.camera.shu_korinish")}
        </button>
        {/* Straight to the render (mobile brief 2026-12-05): it was four taps away — the list, the
            360 camera, the Render button under it, then the sheet's button. This row stands at the
            360 camera and opens the sheet; the 360 row below stays for looking round without one. */}
        <button type="button" onClick={onRender} data-testid="camera-list-render" className={row(false)}>
          <span className={badge(false)}><Sparkles className="w-4 h-4" aria-hidden /></span>
          {t("render.nomi")}
          <span className="ml-auto rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-semibold leading-none">
            {t("render.bir_kredit")}
          </span>
        </button>
        <button type="button" onClick={() => onPick(null)} title={cameraLabel(c360)} aria-pressed={panorama} className={row(panorama)}>
          <span className={badge(panorama)}>{c360.badge}</span>
          {cameraTitle(c360)}
        </button>
        <div className="flex items-center gap-1.5 pl-2 pr-1">
          <span className="mr-auto pr-2 text-[13px] font-bold text-brand">{t("studio.lib.camera.burchakdan")}</span>
          {corners.map((c) => {
            const active = cameraStation === c.station;
            return (
              <button
                key={c.n}
                type="button"
                onClick={() => onPick(c.station)}
                title={cameraLabel(c)}
                aria-label={cameraLabel(c)}
                aria-pressed={active}
                className={`h-11 w-11 shrink-0 rounded-full text-[13px] font-bold transition-colors ${
                  active ? "bg-brand text-white" : "bg-brand/10 text-brand hover:bg-brand/15"
                }`}
              >
                {c.badge}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Bottom-left: the cameras.
 *
 * One button, and everything else behind it. The five cameras and the two
 * picture shapes used to sit in the corner permanently — nine controls lying
 * across the room the user was trying to look at, in the one view whose whole
 * job is to be looked at. So the button opens a list, the list closes the
 * moment a camera is chosen, and the only thing left on screen after that is
 * the one control that camera still needs: render.
 *
 * Two things keep the row still under the user's thumb (QA 2026-11-05 re-check
 * R3, R5):
 *  - The list is laid OVER the row, above the button, rather than being part
 *    of it. As a column inside the row it made the row's first item as wide as
 *    its widest chip, the row re-wrapped, and the same tap point landed on a
 *    different button with the list open.
 *  - The row stops short of the bottom-right corner buttons
 *    (`cameraRowRightInset`), and what does not fit wraps UPWARD
 *    (`flex-wrap-reverse`), so nothing slides under Flat or the arc and the
 *    first line stays where it was.
 *
 * Because the row wraps UPWARD, on a phone whatever did not fit on the first
 * line ("My renders", the 9:16 toggle, Render) and the "fixed" hint stand
 * above the camera button — exactly where the list rises (QA 2026-11-06 1.2,
 * #174). So while the list is open every other item is hidden IN PLACE
 * (`invisible`): the row keeps its shape, nothing moves under the thumb, a
 * hidden item takes no taps, and the list opens over clear space. Picking a
 * camera (or tapping the button again) closes the list and brings them back.
 */
export function CameraBar(p: CameraBarProps) {
  const { t } = useTranslation();
  const cornersShown = showsEditingCorners({ panorama: p.panorama, cameraStation: p.cameraStation });
  const inset = p.compact
    ? (cornersShown && p.flatShown ? 'right-[9.5rem]' : 'right-3')
    : cameraRowRightInset({ cornersShown, flatShown: p.flatShown });
  // Everything but the camera button, while its list is open (see above). On a phone the list
  // drops from the header over this row, so all of it steps aside.
  const hide = p.listOpen ? "invisible" : "";
  const free = !p.panorama && p.cameraStation == null;
  const place = p.compact ? `top-16 left-3 ${inset}` : `bottom-5 left-4 ${inset}`;

  return (
    <div
      data-testid="camera-bar"
      className={`absolute ${place} z-20 flex flex-col items-start gap-2 pointer-events-none`}
    >
      {/* A fixed camera does not turn: the shot is the same every time, so a
          drag does nothing — which looked like the view had frozen (QA #18). */}
      {p.cameraStation != null && (
        <p className={`${hide} max-w-full rounded-full bg-black/55 px-3 py-1.5 text-[12px] font-medium leading-tight text-white backdrop-blur-sm`}>
          {t("render.kadr.qotirilgan")}
        </p>
      )}

      <div
        data-testid="camera-row"
        className={`relative flex w-full ${p.compact ? 'flex-wrap' : 'flex-wrap-reverse'} items-center gap-2 [&>*]:pointer-events-auto`}
      >
        {!p.compact && <div className="relative">
          <CameraButton
            active={p.listOpen || p.panorama || p.cameraStation != null}
            expanded={p.listOpen}
            onClick={p.onToggleList}
            tourId="camera"
          />
          {/* Rises from the button rather than running across the foot of the
              screen: a column keeps it clear of the arc menu in the opposite
              corner, and it reads as having come OUT of the button it is
              anchored to. Absolutely placed, so opening it moves nothing. */}
          {p.listOpen && (
            <CameraList
              place="absolute bottom-full left-0 mb-2 w-max" onPick={p.onPick} panorama={p.panorama} cameraStation={p.cameraStation}
              view={p.view} onView={p.onView} showViews={p.showViews} onSnapshot={p.onSnapshot} onRender={p.onRender}
            />
          )}
        </div>}

        {/* ⟲ (tester item 6): back to the opening view, once the free camera has left it — after a
            ready view or the user's own turning. Not at a picture camera: the list leads out of
            that. Icon-only, so it carries its name. */}
        {free && p.view !== "overview" && (
          <button
            type="button"
            onClick={p.onResetView}
            aria-label={t("studio.lib.camera.qaytarish")}
            title={t("studio.lib.camera.qaytarish")}
            className={`${hide} ${p.compact ? "h-11 w-11" : "h-12 w-12"} shrink-0 rounded-full bg-white/95 text-brand shadow-lg ring-1 ring-black/5 flex items-center justify-center`}
          >
            <RotateCcw className="w-5 h-5" aria-hidden />
          </button>
        )}

        {/* The lock: taps and holds in the 3D view open nothing while it
            is on, so the room can be turned without a menu popping up. */}
        {!p.compact && <LockButton locked={p.viewLocked} onClick={p.onToggleLock} className={hide} tourId="lock" tourVariant={p.lockTourVariant} />}

        {/* Move rooms: X / Z arrows on a tapped room (RoomSlide.tsx). */}
        {p.showMoveRooms && <MoveRoomsButton active={p.moveRoomsOn} onClick={p.onToggleMoveRooms} className={hide} />}

        {/* The AI designer, out of the ⋮ menu (2026-11-22). */}
        {!p.compact && <AiDesignerButton onClick={p.onOpenAi} className={hide} tourId="ai" />}

        {/* The pictures already made for this room, from any camera: looking
            at one again must not cost another render. */}
        {/* On a phone only with a camera chosen: in the free view it is a ⋮ row (owner's brief
            2026-12-02 «B3»: no second row of buttons over the 3D). */}
        {p.savedCount > 0 && (!p.compact || p.panorama || p.cameraStation != null) && (
          <button
            onClick={p.onOpenGallery}
            title={t("render.saqlangan")}
            className={`${hide} px-4 h-12 rounded-full bg-white/95 text-brand text-[13px] font-bold shadow-lg ring-1 ring-black/5 flex items-center gap-1.5 whitespace-nowrap`}
          >
            {t("render.renderlarim")}
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-brand text-white text-[11px] leading-5 text-center">
              {p.savedCount}
            </span>
          </button>
        )}

        {/* The picture, once a camera is chosen — and only then, because it is
            the picture from THAT camera it would make. The 360 camera goes
            to the render sheet: a paid picture, so «Render · kredit».
            A fixed one takes its own free still (ViewStillSheet), so
            «Rasmga olish», and it is asked which shape. One word "Render"
            for both was the confusion in tester item 7 (spec 2026-12-04). */}
        {p.panorama && (
          <button
            onClick={p.onRender360}
            title={t("render.sarlavha")}
            aria-label={t("render.nomi_aria")}
            className={`${hide} pl-3.5 pr-2 h-12 rounded-full bg-brand text-white text-[13px] font-bold shadow-lg ring-1 ring-brand/40 flex items-center gap-1.5 whitespace-nowrap`}
          >
            <Sparkles className="w-4 h-4" aria-hidden />
            {t("render.nomi")}
            {/* It costs a credit — said on the button, not only inside the sheet (tester item 7). */}
            <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold leading-none">
              {t("render.kredit_belgi")}
            </span>
          </button>
        )}

        {p.cameraStation != null && (
          <>
            {/* Portrait or landscape. Both framings of the same view — the
                horizontal angle is fixed, so switching turns the picture
                rather than cropping the room out of its sides. */}
            <div className={`${hide} flex items-center rounded-full bg-white/95 shadow-lg ring-1 ring-black/5 overflow-hidden`}>
              {RENDER_ASPECTS.map((a) => (
                <button
                  key={a.label}
                  onClick={() => p.onAspect(a)}
                  aria-pressed={p.aspect.label === a.label}
                  className={`px-2.5 h-12 text-[12px] font-bold transition-colors ${
                    p.aspect.label === a.label ? 'bg-brand text-white' : 'text-brand'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
            <button
              onClick={p.onRenderStill}
              title={`${p.aspect.width} x ${p.aspect.height}`}
              className={`${hide} pl-3.5 pr-4 h-12 rounded-full bg-brand text-white text-[13px] font-bold shadow-lg ring-1 ring-brand/40 flex items-center gap-1.5 whitespace-nowrap`}
            >
              <Camera className="w-4 h-4" aria-hidden />
              {t("render.kadr.olish")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
