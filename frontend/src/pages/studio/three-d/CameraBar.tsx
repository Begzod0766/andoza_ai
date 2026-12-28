import { SlidersHorizontal } from 'lucide-react'
import { useStudioDisplay } from '@/lib/studioDisplay'
import { createPortal } from "react-dom";
import { MenuHeader } from "@/components/studio/StudioDismiss"
import { useTranslation } from "react-i18next";
import { ArrowDownToLine, Camera, Home, PanelLeft, PanelRight, Sparkles, Square } from "lucide-react";
import { VIEW_CHOICES, type ViewChoice } from "@/lib/viewPresets";
import { CAMERA_CHOICES, cameraLabel, cameraTitle, RENDER_ASPECTS, type RenderAspect } from "@/lib/roomCameras";
import { showsEditingCorners } from "./cameraViewChrome";
import { isEmbeddedApp } from "@/lib/embedded";

export interface CameraBarProps extends CameraViewProps {
  cameraSlot?: HTMLDivElement | null;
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
  /** Whether the Flat toggle stands at the top right (a flat of several rooms): the row stops short of it. */
  flatShown: boolean;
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
export function CameraList({ onClose, place, onPick, panorama, cameraStation, view, onView, showViews, onSnapshot, onRender }: {
  onClose?: () => void;
  place: string;
  onPick(station: number | null): void;
  panorama: boolean;
  cameraStation: number | null;
} & CameraViewProps) {
  const { t } = useTranslation();
  const free = !panorama && cameraStation == null;
  const row = "h-11 w-full pl-2 pr-4 rounded-xl flex items-center gap-2.5 whitespace-nowrap text-[13px] font-semibold";
  const badge = "w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-[11px] bg-slate-500/10";
  const title = "px-2 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400";
  const c360 = CAMERA_CHOICES.find((c) => c.station == null)!;
  const corners = CAMERA_CHOICES.filter((c) => c.station != null);

  return (
    <div
      data-testid="camera-list"
      className={`${place} studio-glass-menu z-10 flex min-w-[13rem] max-h-[calc(100dvh-6rem-env(safe-area-inset-bottom,0px))] overflow-y-auto overscroll-contain flex-col gap-1 rounded-2xl bg-white text-slate-900 mx-auto max-w-md p-2 shadow-xl ring-1 ring-black/5 animate-[radialpop_120ms_ease-out]`}
    >
      {onClose && <MenuHeader title={t("studio.three_d.kameralar")} close={onClose} />}
      {showViews && (
        <div role="group" aria-label={t("studio.lib.camera.guruh_korinish")} className="grid grid-cols-3 gap-1.5">
          {VIEW_CHOICES.map((v) => {
            const active = free && view === v;
            const Icon = VIEW_ICONS[v];
            return (
              <button key={v} type="button" onClick={() => onView(v)} aria-pressed={active} className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-xs font-semibold">
                <span className={badge}><Icon className="w-4 h-4" aria-hidden /></span>
                {t(VIEW_LABEL_KEYS[v])}
              </button>
            );
          })}
        </div>
      )}
      <button type="button" data-testid="studio-quality-open" className={row + ' min-h-11'}
        onClick={() => { onClose?.(); useStudioDisplay.getState().show(true) }}>
        <span className={badge}><SlidersHorizontal className="size-4" aria-hidden /></span>
        {t('localPhoto.menu')}
      </button>
      <div role="group" aria-label={t("studio.lib.camera.guruh_rasm")} className="flex flex-col gap-1">
        <p aria-hidden className={title}>{t("studio.lib.camera.guruh_rasm")}</p>
        <button type="button" onClick={onSnapshot} className={row}>
          <span className={badge}><Camera className="w-4 h-4" aria-hidden /></span>
          {t("studio.lib.camera.shu_korinish")}
        </button>
        {/* Straight to the render (mobile brief 2026-12-05): it was four taps away — the list, the
            360 camera, the Render button under it, then the sheet's button. This row stands at the
            360 camera and opens the sheet; the 360 row below stays for looking round without one. */}
        <button type="button" onClick={onRender} data-testid="camera-list-render" className={row}>
          <span className={badge}><Sparkles className="w-4 h-4" aria-hidden /></span>
          {t("render.nomi")}
          <span className="ml-auto rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-semibold leading-none">
            {t("render.bir_kredit")}
          </span>
        </button>
        <button type="button" onClick={() => onPick(null)} title={cameraLabel(c360)} aria-pressed={panorama} className={row}>
          <span className={badge}>{c360.badge}</span>
          {cameraTitle(c360)}
        </button>
        <div className="flex flex-wrap items-center gap-1.5 pl-2 pr-1">
          <span className="mr-auto max-[359px]:basis-full pr-2 text-[13px] font-bold text-brand">{t("studio.lib.camera.burchakdan")}</span>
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
                className="h-11 w-11 shrink-0 rounded-full text-[13px] font-semibold"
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
 * Under the header: what the chosen camera still needs ("My renders", the picture shape,
 * Render). The camera button and its list are in the header (PhoneTopTools); the list closes the
 * moment a camera is chosen, and the only thing left on screen after that is the one control that
 * camera still needs: render.
 *
 * The list drops over this row, so while it is open every item here is hidden IN PLACE
 * (`invisible`): the row keeps its shape, nothing moves under the thumb, a hidden item takes no
 * taps, and the list opens over clear space (QA 2026-11-06 1.2, #174). The row stops short of the
 * Flat toggle at the top right.
 */
export function CameraBar(p: CameraBarProps) {
  const { t } = useTranslation();
  const cornersShown = showsEditingCorners({ panorama: p.panorama, cameraStation: p.cameraStation });
  const inset = cornersShown && p.flatShown ? 'right-[9.5rem]' : 'right-3';
  // While the camera list is open (it drops from the header over this row) all of it steps aside.
  const hide = p.listOpen ? "invisible" : "";
  // Spec 2026-12-01: the camera, the AI designer and the lock stand in the header (PhoneTopTools),
  // and the rest of the row under it, away from the thumb — Render is never tapped by accident.
  // Leave the save badge and the retry action below the header unobstructed.
  const inHeader = p.panorama && !!p.cameraSlot;
  const place = `top-16 pt-6 left-3 ${inset} ${inHeader ? "max-[680px]:mt-14" : ""}`;
  const actions = (
    <>
        {(p.panorama || p.cameraStation != null) && (
          <button
            type="button"
            onClick={() => p.onPick(p.cameraStation)}
            className={`${hide} px-2 min-[420px]:px-4 h-11 rounded-full studio-surface-button studio-surface-icon text-[12px] min-[420px]:text-[13px] font-semibold flex items-center gap-2 whitespace-nowrap`}
          >
            <span className="hidden min-[420px]:inline" aria-hidden="true">←</span>
            {p.panorama ? t("render.kadr.exit_360") : t("render.kadr.exit_camera")}
          </button>
        )}

        {p.panorama && (
          <button
            onClick={p.onRender360}
            data-glass-selected="true"
            title={t("render.sarlavha")}
            aria-label={t("render.nomi_aria")}
            className={`${hide} pl-2 min-[420px]:pl-3.5 pr-2 h-11 rounded-full studio-surface-button studio-surface-icon text-[12px] min-[420px]:text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap`}
          >
            <Sparkles className="hidden min-[420px]:inline w-4 h-4" aria-hidden />
            {t("render.nomi")}
            {/* It costs a credit — said on the button, not only inside the sheet (tester item 7). */}
            <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold leading-none">
              {t("render.kredit_belgi")}
            </span>
          </button>
        )}
    </>
  );

  return (
    <div
      data-testid="camera-bar"
      // A surface's menu opens under what of this row reaches into its column (StudioSurfaceMenu).
      data-surface-menu-under=""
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
        className="relative flex w-full flex-wrap items-center gap-2 [&>*]:pointer-events-auto"
      >


        {inHeader && p.cameraSlot
          // The app draws its own round back button over the page's top left corner (44 px from left 4,
          // top 8), where a browser has ‹ beside this slot: the row starts 8 px after it.
          ? createPortal(<div className={`panorama-actions flex items-center gap-2 ${isEmbeddedApp() ? "ml-10" : ""}`}>{actions}</div>, p.cameraSlot)
          : actions}

        {/* The pictures already made for this room, from any camera: looking
            at one again must not cost another render. */}
        {/* Only with a camera chosen: in the free view it is a ⋮ row (owner's brief
            2026-12-02 «B3»: no second row of buttons over the 3D). */}
        {p.savedCount > 0 && (p.panorama || p.cameraStation != null) && (
          <button
            onClick={p.onOpenGallery}
            title={t("render.saqlangan")}
            className={`${hide} px-4 h-12 rounded-full studio-surface-button text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap`}
          >
            {t("render.renderlarim")}
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-brand text-white text-[11px] leading-5 text-center">
              {p.savedCount}
            </span>
          </button>
        )}

        {p.cameraStation != null && (
          <>
            {/* Portrait or landscape. Both framings of the same view — the
                horizontal angle is fixed, so switching turns the picture
                rather than cropping the room out of its sides. */}
            <div className={`${hide} flex items-center gap-1`}>
              {RENDER_ASPECTS.map((a) => (
                <button
                  key={a.label}
                  onClick={() => p.onAspect(a)}
                  aria-pressed={p.aspect.label === a.label}
                  className="studio-surface-button rounded-full px-2.5 h-12 text-[12px] font-semibold"
                >
                  {a.label}
                </button>
              ))}
            </div>
            <button
              onClick={p.onRenderStill}
              data-glass-selected="true"
              title={`${p.aspect.width} x ${p.aspect.height}`}
              className={`${hide} pl-3.5 pr-4 h-12 rounded-full studio-surface-button studio-surface-icon text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap`}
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
