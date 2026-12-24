import { ROOM_TYPES, isRoomType, type RoomType } from "@/lib/roomType";
import { Select } from "@/components/ui/Select";
import { useDismissSwipe } from "@/components/studio/StudioDismiss"
import { useEffect, useMemo, useRef, useState } from "react";
import { formatDecimal } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import {
  isometricRoom, isometricPair, clampRoomDimension,
  NEW_ROOM_DEFAULT_MM, NEW_ROOM_LIMITS_MM,
  type RoomSide, type RoomDimensionKey,
} from "@/lib/newRoomFromWall";

/**
 * The little window that opens when you ask for a room through a wall.
 *
 * It shows the room before it exists. The dimensions are three numbers, and
 * three numbers are not a shape — so the drawing is the point of this sheet,
 * not decoration beside it: it is in proportion and redraws as you type, which
 * is the difference between "3.5 by 6" and seeing that you have just asked for
 * a corridor. `lib/newRoomFromWall.ts` does the projection.
 *
 * Deliberately small. Everything else about a room — its name, its finishes,
 * its doors — is better decided once it exists and you can see it, and the
 * wizard is still there for anyone who wants to go the long way round.
 */

/** Millimetres as metres for the drawing: «3.5 m», «3.55 m» — no trailing zeros. */
const metres = (mm: number) => `${formatDecimal(Number((mm / 1000).toFixed(2)), 2).replace(/([.,]\d*?)0+$/, '$1').replace(/[.,]$/, '')} m`;

/** Which wall the room is going through, as a key of the locale files. */
const SIDE_LABEL = {
  north: 'studio.new_room.north', south: 'studio.new_room.south', east: 'studio.new_room.east', west: 'studio.new_room.west',
} as const satisfies Record<RoomSide, string>;

const FIELDS = [
  { key: 'width', labelKey: 'studio.new_room.width' },
  { key: 'depth', labelKey: 'studio.new_room.depth' },
  { key: 'height', labelKey: 'studio.new_room.height' },
  // Last, and set apart below: the first three describe the room, this one
  // describes the wall between it and the room it is being added to.
  { key: 'wallThickness', labelKey: 'studio.new_room.wall_thickness' },
] as const satisfies readonly { key: RoomDimensionKey; labelKey: string }[];

/** Keeps Tab cycling inside the sheet instead of leaking to the page behind
 *  it. Duplicated locally, the same convention NewWindowSheet and
 *  RoomSettingsSheet follow. */
function trapTabKey(e: KeyboardEvent, container: HTMLElement) {
  if (e.key !== 'Tab') return;
  const focusables = container.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
  );
  if (focusables.length === 0) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

export interface NewRoomValues {
  room_type?: RoomType;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  /** The shared wall between this room and the one it is added to — which is
   *  also exactly how far apart the two are placed. */
  wallThicknessMm: number;
}

export function NewRoomSheet({ isOpen, side, defaultHeightMm, busy, onClose, onConfirm, title, current }: {
  isOpen: boolean;
  /** The name the room will get («Yangi xona 3»); without one, the plain title. */
  title?: string;
  /** The room the new one is added to, millimetres: drawn beside it, to the same scale. */
  current?: { widthMm: number; depthMm: number; heightMm: number };
  /** The side the tapped wall faces — null while the sheet is closed. */
  side: RoomSide | null;
  /** This room's ceiling height, so the new room starts level with it rather
   *  than at a catalogue default the rest of the flat does not share. */
  defaultHeightMm?: number;
  busy?: boolean;
  onClose: () => void;
  /** The dimensions, and the name as it stands in the field (the title, unless it was changed). */
  onConfirm: (values: NewRoomValues, name?: string) => void;
}) {
  const { t } = useTranslation();
  const [dims, setDims] = useState<NewRoomValues>({
    widthMm: NEW_ROOM_DEFAULT_MM.width,
    depthMm: NEW_ROOM_DEFAULT_MM.depth,
    heightMm: defaultHeightMm ?? NEW_ROOM_DEFAULT_MM.height,
    wallThicknessMm: NEW_ROOM_DEFAULT_MM.wallThickness,
  });
  // What is in a field while it is being typed in. Clamping every keystroke
  // made a number untypable — "4000" went 4 → 1200 before the second digit,
  // and an emptied field jumped straight back (QA J5). So the field shows what
  // was typed, `dims` keeps the clamped value that would be used, and leaving
  // the field drops the draft so it shows that value.
  const [drafts, setDrafts] = useState<Partial<Record<RoomDimensionKey, string>>>({});
  const panelRef = useRef<HTMLDivElement>(null);
  // The name the room is created with: «Yangi xona N», which the person can change here.
  const [kind, setKind] = useState<RoomType>();
  useEffect(() => { if (isOpen) setKind(undefined); }, [isOpen]);
  const [name, setName] = useState(title ?? '');
  const autoName = kind ? t(`rooms.type.${kind}`) : title;
  const displayName = name === title && autoName ? autoName : name;
  useEffect(() => { if (isOpen) setName(title ?? ''); }, [isOpen, title]);

  // Fresh defaults each time it opens: the sheet is a one-shot decision, and
  // last time's numbers are not a better starting point than the flat's own.
  const changed = !!kind || name !== (title ?? '') || Object.keys(drafts).length > 0 ||
    dims.widthMm !== NEW_ROOM_DEFAULT_MM.width || dims.depthMm !== NEW_ROOM_DEFAULT_MM.depth ||
    dims.heightMm !== clampRoomDimension(defaultHeightMm ?? NEW_ROOM_DEFAULT_MM.height, 'height') ||
    dims.wallThicknessMm !== NEW_ROOM_DEFAULT_MM.wallThickness
  const dismiss = () => { if (!busy && (!changed || window.confirm(t("renderExperience.discardDraft")))) onClose() }
  const swipe = useDismissSwipe(dismiss)
  const dismissRef = useRef(dismiss)
  dismissRef.current = dismiss
  useEffect(() => {
    if (!isOpen) return;
    setDims({
      widthMm: NEW_ROOM_DEFAULT_MM.width,
      depthMm: NEW_ROOM_DEFAULT_MM.depth,
      heightMm: clampRoomDimension(defaultHeightMm ?? NEW_ROOM_DEFAULT_MM.height, 'height'),
      wallThicknessMm: NEW_ROOM_DEFAULT_MM.wallThickness,
    });
    setDrafts({});
  }, [isOpen, defaultHeightMm]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { dismissRef.current(); return; }
      if (panelRef.current) trapTabKey(e, panelRef.current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const FIELD_OF: Record<RoomDimensionKey, Exclude<keyof NewRoomValues, "room_type">> = {
    width: 'widthMm', depth: 'depthMm', height: 'heightMm', wallThickness: 'wallThicknessMm',
  };
  const value = (key: RoomDimensionKey) => dims[FIELD_OF[key]];
  const setValue = (key: RoomDimensionKey, mm: number) =>
    setDims((d) => ({ ...d, [FIELD_OF[key]]: clampRoomDimension(mm, key) }));
  const dropDraft = (key: RoomDimensionKey) =>
    setDrafts(({ [key]: _gone, ...rest }) => rest);
  const step = (key: RoomDimensionKey, by: number) => {
    dropDraft(key);
    setValue(key, value(key) + by);
  };
  const typed = (key: RoomDimensionKey, raw: string) => {
    setDrafts((d) => ({ ...d, [key]: raw }));
    const mm = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(mm)) setValue(key, mm);
  };

  const iso = useMemo(
    () => isometricRoom(dims.widthMm, dims.depthMm, dims.heightMm),
    [dims.widthMm, dims.depthMm, dims.heightMm],
  );
  // The new room where it will stand: beside this one, one wall away, both to one scale.
  const pair = useMemo(
    () => current && side
      ? isometricPair(current, { widthMm: dims.widthMm, depthMm: dims.depthMm, heightMm: dims.heightMm }, side, dims.wallThicknessMm)
      : null,
    [current, side, dims.widthMm, dims.depthMm, dims.heightMm, dims.wallThicknessMm],
  );

  if (!isOpen || !side) return null;

  const areaM2 = (dims.widthMm / 1000) * (dims.depthMm / 1000);

  return (
    <div
      className="fixed inset-0 z-[340] flex items-center justify-center bg-black/40 px-4"
      onClick={(e) => { if (e.target === e.currentTarget) dismiss(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? t('studio.new_room.title')}
        className="studio-panel w-full max-w-[340px] rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 max-h-[94dvh] overflow-y-auto overscroll-contain"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div {...swipe} className="relative touch-none pl-4 pr-14 pt-4 pb-2">
          <button type="button" disabled={busy} aria-label={t("common.yopish")} className="absolute right-1 top-1 size-11" onClick={dismiss}>✕</button>
          {title !== undefined ? (
            <input
              value={displayName}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              aria-label={t('studio.new_room.name')}
              className="-mx-1 w-full rounded-md px-1 text-[15px] font-bold text-gray-900 bg-transparent hover:bg-[#F6F7F9] focus:bg-[#F6F7F9] focus:outline-none focus:ring-2 focus:ring-brand"
            />
          ) : (
            <p className="text-[15px] font-bold text-gray-900">{t('studio.new_room.title')}</p>
          )}
          <p className="text-[11px] text-muted">
            {t('studio.new_room.behind', { side: t(SIDE_LABEL[side]) })}
          </p>
        </div>

        <div className="px-4 pb-2">
          <Select label={t('rooms.type_label')} value={kind ?? ''} disabled={busy}
            onChange={e => setKind(isRoomType(e.target.value) ? e.target.value : undefined)}>
            <option value="">{t('rooms.type_none')}</option>
            {ROOM_TYPES.map(id => <option key={id} value={id}>{t(`rooms.type.${id}`)}</option>)}
          </Select>
        </div>
        {/* The room, in proportion. Redraws on every keystroke — that is what
            makes the numbers mean something before the room exists. */}
        <div className="px-4">
          <div className="rounded-xl bg-[#F6F7F9] py-2">
            {pair ? (
              <svg viewBox={pair.viewBox} className="w-full h-[150px]" aria-hidden="true" data-testid="new-room-pair">
                {/* Painted far to near, so the nearer box's faces sit over the other's. */}
                {(pair.addedInFront ? (['current', 'added'] as const) : (['added', 'current'] as const)).map((which) => {
                  const box = pair[which];
                  const isNew = which === 'added';
                  const stroke = isNew ? '#16A34A' : '#64748B';
                  return (
                    <g key={which} data-room={which}>
                      <g fill={isNew ? '#22C55E' : '#94A3B8'} fillOpacity={isNew ? 0.28 : 0.18}>
                        <polygon points={box.left} />
                        <polygon points={box.right} />
                        <polygon points={box.top} fillOpacity={isNew ? 0.18 : 0.1} />
                      </g>
                      <path d={box.hiddenEdges} fill="none" stroke={stroke} strokeWidth="1" strokeDasharray="3 3" strokeOpacity="0.7" />
                      <path d={box.edges} fill="none" stroke={stroke} strokeWidth="1.4" strokeLinejoin="round" />
                    </g>
                  );
                })}
                {/* The new room's numbers, on it: they change as they are typed. */}
                <g data-testid="new-room-dims" fontSize="10" fontWeight="700" fill="#15803D" textAnchor="middle"
                  dominantBaseline="middle" stroke="#F6F7F9" strokeWidth="3" paintOrder="stroke">
                  <text x={pair.added.labels.width[0]} y={pair.added.labels.width[1]}>{metres(dims.widthMm)}</text>
                  <text x={pair.added.labels.depth[0]} y={pair.added.labels.depth[1]}>{metres(dims.depthMm)}</text>
                  <text x={pair.added.labels.height[0]} y={pair.added.labels.height[1]}>{metres(dims.heightMm)}</text>
                </g>
              </svg>
            ) : (
              <svg viewBox={iso.viewBox} className="w-full h-[150px]" aria-hidden="true">
                <polygon points={iso.left} fill="#C9D2E3" />
                <polygon points={iso.right} fill="#AEB9CE" />
                <polygon points={iso.top} fill="#E7ECF4" />
                <g fill="none" stroke="#1E40AF" strokeWidth="1.25" strokeLinejoin="round">
                  <polygon points={iso.top} />
                  <polygon points={iso.left} />
                  <polygon points={iso.right} />
                </g>
              </svg>
            )}
            <p className="text-center text-[11px] font-semibold text-gray-500">
              {formatDecimal(areaM2, 1)} m²
            </p>
          </div>
        </div>

        <div className="px-4 pb-1">
          {FIELDS.map(({ key, labelKey }) => {
            const label = t(labelKey);
            const { min, max } = NEW_ROOM_LIMITS_MM[key];
            // A wall moves in centimetres; a room in tenths of a metre.
            const stepMm = key === 'wallThickness' ? 10 : 100;
            return (
              <div key={key} className="flex items-center justify-between py-2.5 border-b border-[#EDEEF1] last:border-0">
                <p className="text-[14px] font-semibold text-gray-800">{label}<span className="block text-xs font-normal text-gray-500">{t('studio.dp.unit_mm')} · {metres(value(key))}</span></p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => step(key, -stepMm)}
                    aria-label={t('studio.shared.decrease', { label })}
                    disabled={value(key) <= min}
                    className="w-9 h-9 rounded-full bg-[#EDEEF1] text-gray-700 text-lg font-bold flex items-center justify-center disabled:opacity-40"
                  >
                    −
                  </button>
                  {/* Typable as well as steppable: stepping from 3.5 to 8 m is
                      45 taps, and this is the one screen where the exact
                      number is the whole decision. */}
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label={t('studio.shared.mm_aria', { label })}
                    value={drafts[key] ?? value(key)}
                    min={min}
                    max={max}
                    step={stepMm}
                    onChange={(e) => typed(key, e.target.value)}
                    onBlur={() => dropDraft(key)}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    className="w-[72px] h-9 rounded-lg bg-[#F6F7F9] text-center text-[14px] font-bold text-gray-900 ring-1 ring-black/5"
                  />
                  <button
                    onClick={() => step(key, stepMm)}
                    aria-label={t('studio.shared.increase', { label })}
                    disabled={value(key) >= max}
                    className="w-9 h-9 rounded-full bg-[#EDEEF1] text-gray-700 text-lg font-bold flex items-center justify-center disabled:opacity-40"
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex gap-2 p-4 pt-3">
          <button
            onClick={dismiss}
            className="flex-1 h-11 rounded-xl bg-[#EDEEF1] text-[14px] font-bold text-gray-700"
          >
            {t('common.bekor')}
          </button>
          <button
            onClick={() => {
              const values = kind ? { ...dims, room_type: kind } : dims;
              const chosenName = displayName.trim() || autoName;
              if (chosenName !== undefined) onConfirm(values, chosenName);
              else onConfirm(values);
            }}
            disabled={busy}
            className="flex-1 h-11 rounded-xl bg-brand text-[14px] font-bold text-white disabled:opacity-60"
          >
            {busy ? t('studio.new_room.creating') : t('studio.new_room.create')}
          </button>
        </div>
      </div>
    </div>
  );
}
