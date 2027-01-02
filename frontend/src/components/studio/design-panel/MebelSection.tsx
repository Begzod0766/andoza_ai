import { useDismissSwipe } from "@/components/studio/StudioDismiss"
import { useAuthStore } from "@/store/authStore";
import { isOfferedFurniture } from "@/lib/catalogOffer";
import * as React from "react";
import { formatDecimal } from "@/lib/utils";
import { placedSizeM, sizeLabelM } from "@/features/studio/placedSize";

/** A card's size to the centimetre, no trailing zeros: 0.36700000000000005 read as noise (kitchen QA 2026-11-18 K8). */
const cardSize = (m: number) => formatDecimal(m, 2).replace(/[.,]?0+$/, "");
import { useTranslation } from "react-i18next";
import { intlLocale } from "@/i18n";
import { nanoid } from "nanoid";
import { AlertTriangle, ImagePlus, Loader2, Palette, Store } from "lucide-react";
import { FurnitureSymbol } from "@/lib/catalogIcons";
import { useShownFurniture } from "@/hooks/useShownFurniture";
import { useRoomStore } from "@/store/roomStore";
import { FURNITURE_CATALOG, CATEGORY_LABELS, PLACEMENT_LABELS } from "@/lib/furnitureCatalog";
import type { FurnitureCatalogEntry, FurnitureCategory, FurniturePlacement } from "@/lib/furnitureCatalog";
import { useFileDrop, isImageFile } from "@/hooks/useFileDrop";
import { useToast } from "@/components/ui/Toast";
import { getModelFromDb, saveModelToDb, deleteModelFromDb, arrayBufferToBlobUrl } from "@/lib/modelDb";
import { useGLTF } from "@react-three/drei";
import { withOriginalFallback } from "@/lib/modelFallback";
import { applyMaterialToGlb, listGlbMaterials } from "@/lib/modelConverter";
import type { GlbMaterialInfo } from "@/lib/modelConverter";
import { nextFurnitureSpot } from "@/features/studio/nextFurnitureSpot";
import { addFromCorner, catalogPick, uploadPick, type MebelPick } from "@/features/studio/placeAt";
import { FurnitureFitWarnings } from "./FurnitureFitWarnings";
import { MadePieces } from "./MadePieces";
import { isMade } from "@/lib/userShelf";
import { deleteUserModel, getStores, updateUserModel } from "@/lib/api";
import { useQuery } from "@tanstack/react-query";
import { StoreContactLinks } from "@/components/studio/StoreContactLinks";
import { ShopInquiryDialog } from "@/components/studio/ShopInquiryDialog";
import { useGuestGate } from "@/lib/guestGate";
import { fitsCatalogRoom } from '@/lib/furnitureRoomFit';
import { catalogRoomType, effectiveRoomType } from '@/lib/roomType';
import { inferRole, ROLE_GROUP } from '@/lib/furnitureRole';
import { isHidden, ownedStatus } from '@/lib/ownedItems';

/**
 * One row of the material editor. Accepts image drops so a texture can be
 * dragged straight onto the part it belongs to; dropping several images at
 * once binds a full PBR set (diffuse + normal + roughness + AO).
 */
function PartRow({ mat, busy, onFiles, onPick }: {
  mat: GlbMaterialInfo;
  busy: boolean;
  onFiles(files: File[]): void;
  onPick(): void;
}) {
  const { t } = useTranslation();
  const { isOver, dropProps } = useFileDrop({
    onDrop: onFiles,
    accept: isImageFile,
    dragKind: 'image',
    disabled: busy,
  });

  return (
    <div
      {...dropProps}
      className={`flex items-center gap-2 border rounded-xl px-3 py-2 transition-colors ${
        isOver ? 'border-brand bg-brand/10 border-dashed' : 'border-line'
      }`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${
        mat.textured ? 'bg-green-500' : mat.hasMap ? 'bg-amber-400' : 'bg-ink/10'
      }`} />
      <span className="flex-1 text-[12px] font-medium text-ink truncate" title={mat.name}>
        {isOver ? t('studio.mebel.drop_here') : mat.name}
      </span>
      {!mat.hasUVs && (
        <span className="text-[9px] font-bold text-red-500 bg-red-500/10 px-1 rounded shrink-0" title={t('studio.mebel.no_uv_title')}>{t('studio.mebel.no_uv')}</span>
      )}
      <span
        className={`text-[10px] shrink-0 ${mat.hasMap && !mat.textured ? 'text-warn' : 'text-ink-muted'}`}
        title={mat.hasMap && !mat.textured ? t('studio.mebel.invisible_title') : undefined}
      >
        {mat.textured ? t('studio.mebel.textured') : mat.hasMap ? t('studio.mebel.invisible') : t('studio.mebel.none')}
      </span>
      <button
        onClick={onPick}
        disabled={busy}
        className="shrink-0 text-[11px] font-semibold text-accent border border-brand/30 rounded-lg px-2 py-1 hover:bg-brand/5 disabled:opacity-40"
      >
        {busy ? '⏳' : t('studio.mebel.image_btn')}
      </button>
    </div>
  );
}

interface ModelCardEntry {
  id: string;
  name: string;
  emoji: string;
  sizeM: { w: number; d: number };
  isUser: boolean;
  modelPath?: string;
  hasTextures?: boolean;
  category?: FurnitureCategory;
  placement?: FurniturePlacement;
  /** Estimated price, so'm — user models and shop models; feeds the hisoblagich line for this item. */
  estimated?: boolean;
  priceUzs?: number;
  /** Rendered preview of the model itself — user models only; falls back to emoji when absent. */
  thumbnailUrl?: string;
  /** True for a do'kon (shop) catalog model — editing happens in the admin
   *  panel, not here, so these cards get no recategorize/price affordances.
   *  Unlike a user upload, a shop model can also simply have no GLB yet
   *  (admin created the listing before uploading the file). */
  isShop?: boolean;
  /** Shop name badge — only set (and only meaningful) when isShop is true;
   *  null for a shop model an admin hasn't assigned to any store. */
  storeName?: string | null;
  /** The owning shop's id — shop models only; enables "Do'konga murojaat". */
  storeId?: string | null;
  /** How to reach that shop (phone / Telegram) — shop models only. */
  storeContact?: { phone: string | null; telegram: string | null } | null;
}

/**
 * Catalog / user-model tile. User models double as image drop targets: an
 * image dropped here skins every untextured part at once (the quick path),
 * while the 🖼 editor gives per-part control.
 */
function ModelCard({ entry, count, busy, onPlace, onOpenTexEditor, onRemove, onFiles, onRecategorize, onSetPlacement, onSetPrice }: {
  entry: ModelCardEntry;
  count: number;
  busy: boolean;
  onPlace(): void;
  onOpenTexEditor(): void;
  onRemove(): void;
  onFiles(files: File[]): void;
  onRecategorize?(category: FurnitureCategory): void;
  onSetPlacement?(placement: FurniturePlacement): void;
  onSetPrice?(priceUzs: number): void;
}) {
  const { t } = useTranslation();
  const ready = (!entry.isUser && !entry.isShop) || !!entry.modelPath;
  const roomId = useRoomStore((s) => s.roomId);
  const [inquiryOpen, setInquiryOpen] = React.useState(false);
  // Contacting a shop needs an account: a guest of the app signs up before typing a message.
  const { gate } = useGuestGate();
  const canTexture = entry.isUser && !!entry.modelPath;
  const { isOver, dropProps } = useFileDrop({
    onDrop: onFiles,
    accept: isImageFile,
    dragKind: 'image',
    disabled: !canTexture || busy,
  });

  return (
    <div
      {...(canTexture ? dropProps : {})}
      className={`relative flex flex-col rounded-xl border-2 overflow-hidden transition-all
        ${isOver ? 'border-brand border-dashed bg-brand/5'
                 : count > 0 ? 'border-brand shadow-sm' : 'border-line hover:border-brand/40'}`}
    >
      {/* Thumbnail — a real render of the model when available, else the symbol of its kind */}
      <div className="relative bg-gradient-to-br from-gray-50 to-gray-100 flex items-center justify-center h-20 text-4xl select-none overflow-hidden">
        {!isOver && entry.thumbnailUrl ? (
          <img src={entry.thumbnailUrl} alt={entry.name} className="w-full h-full object-contain" />
        ) : (
          isOver ? <ImagePlus size={34} strokeWidth={1.5} className="text-ink-muted" aria-hidden="true" /> : <FurnitureSymbol emoji={entry.emoji} size={36} strokeWidth={1.5} className="text-ink-muted" />
        )}
        {entry.isUser && !entry.modelPath && (
          <span className="absolute top-1 right-1 text-[9px] bg-warn/15 text-warn px-1 rounded">{t('studio.mebel.uploading')}</span>
        )}
        {entry.isShop && !entry.modelPath && (
          <span className="absolute top-1 right-1 text-[9px] bg-warn/15 text-warn px-1 rounded">{t('studio.mebel.no_model')}</span>
        )}
        {entry.isUser && !entry.hasTextures && entry.modelPath && (
          <span className="absolute top-1 right-1" title={t('studio.mebel.no_texture')}><AlertTriangle size={13} className="text-warn" aria-label={t('studio.mebel.no_texture')} /></span>
        )}
      </div>

      {/* Info */}
      <div className="px-2 py-1.5 flex-1">
        <p className="text-[11px] font-semibold text-ink leading-tight line-clamp-2">
          {isOver ? t('studio.mebel.apply_texture') : entry.name}
        </p>
        <p className="text-[10px] text-ink-muted mt-0.5">{entry.sizeM.w > 0 && entry.sizeM.d > 0 ? `${cardSize(entry.sizeM.w)}×${cardSize(entry.sizeM.d)} m` : "—"}</p>
        {entry.isShop && (
          <p className="text-[10px] text-ink-muted mt-0.5 truncate" title={entry.storeName ?? undefined}>
            <Store size={11} className="mr-1 inline -mt-0.5" aria-hidden="true" />{entry.storeName ?? t('studio.mebel.no_shop')}
            {entry.priceUzs != null && <span className="block font-medium text-ink">
              {entry.estimated && '≈ '}{t('studio.shared.price_som', { price: entry.priceUzs.toLocaleString(intlLocale()) })}
            </span>}
          </p>
        )}
        {entry.isShop && <StoreContactLinks store={entry.storeContact} />}
        {entry.isShop && entry.storeId && (
          <>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); if (!gate("contact")) setInquiryOpen(true); }}
              className="mt-1 w-full min-h-11 rounded-md border border-brand/30 px-1.5 py-1 text-center text-xs font-semibold text-accent hover:bg-brand/5"
            >
              {t('studio.inquiry.title')}
            </button>
            <ShopInquiryDialog
              open={inquiryOpen}
              onOpenChange={setInquiryOpen}
              storeId={entry.storeId}
              storeName={entry.storeName}
              furnitureId={entry.id}
              roomId={roomId}
            />
          </>
        )}
        {entry.isUser && onRecategorize && (
          <select
            value={entry.category ?? 'boshqa'}
            onChange={(e) => onRecategorize(e.target.value as FurnitureCategory)}
            className="mt-1 w-full text-[10px] text-ink-muted bg-card-soft border border-line rounded px-1 py-0.5 hover:border-brand/40 focus:border-brand focus:outline-none"
            title={t('studio.mebel.change_category')}
          >
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{t(v)}</option>
            ))}
          </select>
        )}
        {entry.isUser && onSetPlacement && (
          <select
            value={entry.placement ?? 'pol'}
            onChange={(e) => onSetPlacement(e.target.value as FurniturePlacement)}
            className="mt-1 w-full text-[10px] text-ink-muted bg-card-soft border border-line rounded px-1 py-0.5 hover:border-brand/40 focus:border-brand focus:outline-none"
            title={t('studio.mebel.placement')}
          >
            {Object.entries(PLACEMENT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{t(v)}</option>
            ))}
          </select>
        )}
        {entry.isUser && onSetPrice && (
          <label className="mt-1 flex items-center gap-1 text-[10px] text-ink-muted">
            <input
              type="number"
              min={0}
              step={1000}
              value={entry.priceUzs ?? 0}
              onChange={(e) => onSetPrice(Math.max(0, Number(e.target.value) || 0))}
              className="w-full text-[10px] text-ink-muted bg-card-soft border border-line rounded px-1 py-0.5 hover:border-brand/40 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
              title={t('studio.mebel.price_title')}
            />
            <span className="shrink-0">{t('studio.mebel.currency')}</span>
          </label>
        )}
      </div>

      {/* Count badge */}
      {count > 0 && (
        <span className="absolute top-1 left-1 bg-brand text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none">
          {count}×
        </span>
      )}

      {/* Actions row */}
      <div className="flex border-t border-line">
        <button
          onClick={() => ready && onPlace()}
          disabled={!ready}
          className="flex-1 min-h-11 py-1.5 text-accent text-sm font-bold hover:bg-brand/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          title={t('studio.add.add')}
        >
          {t('studio.add.add_plus')}
        </button>
        {canTexture && (
          <button
            onClick={onOpenTexEditor}
            disabled={busy}
            className="min-h-11 min-w-11 px-2 border-l border-line text-ink-muted hover:text-accent transition-colors text-xs"
            title={t('studio.mebel.tex_manage_title')}
           aria-label={t('studio.mebel.tex_manage')}>{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={14} aria-hidden="true" />}</button>
        )}
        {entry.isUser && (
          <button
            onClick={onRemove}
            className="min-h-11 min-w-11 px-2 border-l border-line text-red-600 dark:text-red-300 hover:text-red-700 transition-colors text-xs"
            title={t('studio.mebel.delete_model')}
            aria-label={t('studio.mebel.delete_model')}
          >✕</button>
        )}
      </div>
    </div>
  );
}

/**
 * Mebel phase — 3D model catalog: do'kon-managed models, the user's own
 * uploads, placement and per-part texturing.
 *
 * Fully self-contained: every field it needs comes straight off the shared
 * room store via narrow selectors, so it doesn't depend on any state owned by
 * DesignPanel's other sections.
 */
export function MebelSection() {
  const { t } = useTranslation();
  const furniture = useShownFurniture();
  const placeFurniture = useRoomStore((s) => s.placeFurniture);
  const removeFurniture = useRoomStore((s) => s.removeFurniture);
  const setOwnedFurnitureChoice = useRoomStore((s) => s.setOwnedFurnitureChoice);
  const setFurnitureColors = useRoomStore((s) => s.setFurnitureColors);
  const userFurniture = useRoomStore((s) => s.userFurniture);
  const removeUserFurniture = useRoomStore((s) => s.removeUserFurniture);
  const setUserFurniturePath = useRoomStore((s) => s.setUserFurniturePath);
  const setUserFurnitureCategory = useRoomStore((s) => s.setUserFurnitureCategory);
  const setUserFurniturePlacement = useRoomStore((s) => s.setUserFurniturePlacement);
  const setUserFurniturePrice = useRoomStore((s) => s.setUserFurniturePrice);
  const catalogFurniture = useRoomStore((s) => s.catalogFurniture);
  const isAdmin = useAuthStore(s => s.user?.is_admin === true);
  const [includeFixtures, setIncludeFixtures] = React.useState(false);
  // The room's kind, so a bathroom offers no office desks (spec 2026-11-08, as #207 did for the arc menu).
  const roomKind = catalogRoomType(effectiveRoomType(useRoomStore((s) => s.roomType), useRoomStore((s) => s.name)));
  // Public shop details, to put a call / Telegram shortcut on each shop's models.
  const { data: shops = [] } = useQuery({ queryKey: ['stores'], queryFn: getStores, staleTime: 5 * 60_000 });
  const shopById = new Map(shops.map((st) => [st.id, st]));

  const [colorEditorId, setColorEditorId] = React.useState<string | null>(null);
  const [furnitureCat, setFurnitureCat] = React.useState<FurnitureCategory | 'barchasi' | 'mening' | 'yasagan' | 'santexnika'>('barchasi');

  const [query, setQuery] = React.useState('');
  const [expanded, setExpanded] = React.useState(false);

  // ── Manual texturing of imported models (per material channel) ──────
  const texInputRef = React.useRef<HTMLInputElement>(null);
  const texTargetRef = React.useRef<{ entryId: string; index?: number } | null>(null);
  const [texBusy, setTexBusy] = React.useState<string | null>(null);
  const { toast } = useToast();
  const swipe = useDismissSwipe(() => setTexEditor(null))
  const [texEditor, setTexEditor] = React.useState<{ entryId: string; name: string; mats: GlbMaterialInfo[] } | null>(null);
  const texEditorTitleId = React.useId();
  // Whatever had focus (the card's 🖼 button) right before the dialog opened
  // — restored on close so keyboard focus doesn't get dropped back to <body>.
  const texEditorTriggerRef = React.useRef<HTMLElement | null>(null);
  const texEditorCloseRef = React.useRef<HTMLButtonElement>(null);

  // Dialog semantics: move focus in on open, Escape closes, focus returns to
  // the opening button on close.
  React.useEffect(() => {
    if (!texEditor) return;
    texEditorCloseRef.current?.focus();
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setTexEditor(null);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      texEditorTriggerRef.current?.focus();
    };
  }, [texEditor]);

  async function openTexEditor(entryId: string) {
    const entry = userFurniture.find((e) => e.id === entryId);
    if (!entry || isMade(entry)) return; // a made piece looks as its project says
    texEditorTriggerRef.current = document.activeElement as HTMLElement | null;
    setTexBusy(entryId);
    try {
      const buf = await getModelFromDb(entry.blobId);
      if (!buf) throw new Error(t('studio.mebel.file_missing'));
      const mats = await listGlbMaterials(buf);
      setTexEditor({ entryId, name: entry.name, mats });
    } catch (err) {
      toast({ variant: 'error', title: t('studio.mebel.read_failed'), description: err instanceof Error ? err.message : undefined });
    } finally {
      setTexBusy(null);
    }
  }

  /**
   * Bind one or more images to a model part. Several files at once = a full
   * PBR material (diffuse + normal + roughness + AO), each routed to its
   * channel by filename; a single file is just the diffuse case.
   */
  async function applyMaterialFiles(target: { entryId: string; index?: number }, files: File[]) {
    const entry = userFurniture.find((e) => e.id === target.entryId);
    if (!entry || isMade(entry) || files.length === 0) return;
    setTexBusy(target.entryId);
    try {
      const buf = await getModelFromDb(entry.blobId);
      if (!buf) throw new Error(t('studio.mebel.file_missing'));
      const newBuf = await applyMaterialToGlb(buf, files, target.index);
      await saveModelToDb(entry.blobId, newBuf);
      const newUrl = arrayBufferToBlobUrl(newBuf);
      useGLTF.preload(newUrl, '/draco/gltf165/', true, withOriginalFallback);
      setUserFurniturePath(target.entryId, newUrl);
      useRoomStore.setState((s) => ({
        userFurniture: s.userFurniture.map((e) => (e.id === target.entryId ? { ...e, hasTextures: true } : e)),
      }));
      // refresh the channel list so the ✓ badges update
      const mats = await listGlbMaterials(newBuf);
      setTexEditor((prev) => (prev && prev.entryId === target.entryId ? { ...prev, mats } : prev));
    } catch (err) {
      toast({ variant: 'error', title: t('studio.mebel.texture_failed'), description: err instanceof Error ? err.message : undefined });
    } finally {
      setTexBusy(null);
    }
  }

  // The picker only offers real inventory: do'kon (admin-added) models and
  // your own uploads. The old hardcoded demo catalog (FURNITURE_CATALOG) is
  // no longer offered here — it isn't real shop data — but stays resolvable
  // elsewhere in this file so a room that already placed one doesn't break.
  const made = userFurniture.filter(isMade);
  React.useEffect(() => {
    if (furnitureCat === 'yasagan' && !made.length) setFurnitureCat('barchasi');
  }, [furnitureCat, made.length]);
  const allCatalogEntries = [
    ...userFurniture.filter(e => !isMade(e)).map(e => ({ ...e, isUser: true as const, isShop: false as const })),
    // Do'kon-managed 3D models (admin catalog) — footprint-derived w×d, no
    // recategorize/price editing here (that lives in the admin panel).
    ...catalogFurniture.filter((f) => (isOfferedFurniture(f) || (isAdmin && includeFixtures && f.studio_fixture))
      && (!roomKind || fitsCatalogRoom(f, roomKind))).map(f => ({
      id: f.id,
      name: f.name_uz,
      emoji: '🏪',
      sizeM: { w: (f.footprint_w ?? 0) / 100, d: (f.footprint_d ?? 0) / 100 },
      isUser: false as const,
      isShop: true as const,
      modelPath: f.glb_url ?? undefined,
      thumbnailUrl: f.thumbnail_url ?? undefined,
      category: f.category as FurnitureCategory,
      estimated: f.price_estimated,
      priceUzs: f.price_uzs ?? undefined,
      storeName: f.price_estimated ? t('dokon.shop.sample') : f.store_name,
      storeId: f.price_estimated || f.studio_fixture ? null : f.store_id,
      storeContact: f.store_id && !f.price_estimated && !f.studio_fixture ? shopById.get(f.store_id) ?? null : null,
    })),
  ]

  const catChips: Array<{ key: typeof furnitureCat; label: string }> = [
    { key: 'barchasi', label: t('studio.mebel.all') },
    ...Object.entries(CATEGORY_LABELS).map(([k, v]) => ({ key: k as FurnitureCategory, label: t(v) })),
    { key: 'santexnika', label: t('studio.mebel.santexnika') },
    { key: 'mening', label: t('studio.mebel.mine') },
    { key: 'yasagan', label: t('studio.radial.made') },
  ]

  const normalize = (text: string) => text.toLowerCase().replace(/['‘’ʻʼ`]/g, '').trim()
  const search = normalize(query)
  const available = new Set<string>(made.length ? ['barchasi', 'yasagan'] : ['barchasi'])
  const madeShown = furnitureCat === 'barchasi' || furnitureCat === 'yasagan'
    ? made.filter((e) => !search || normalize(e.name).includes(search)) : []
  const filteredEntries = allCatalogEntries.filter((e) => {
    const category = e.category ?? 'boshqa'
    const plumbing = ROLE_GROUP[inferRole(category, e.name)] === 'plumbing'
    available.add(category)
    if (e.isUser) available.add('mening')
    if (plumbing) available.add('santexnika')
    const matches = furnitureCat === 'barchasi' || furnitureCat === category
      || (furnitureCat === 'mening' && e.isUser) || (furnitureCat === 'santexnika' && plumbing)
    return matches && (!search || normalize(e.name).includes(search))
  })
  // Keep the selected category visible when collapsing, including after its last model is deleted.
  const chips = catChips.filter(c => available.has(c.key) || c.key === furnitureCat)
  const selected = chips.find(c => c.key === furnitureCat)
  const compact = chips.slice(0, 3)
  if (selected && !compact.includes(selected)) compact[2] = selected

  return (
    <section className="relative rounded-xl">
      <h3 className="text-sm font-semibold text-ink mb-2">{t('studio.mebel.models')}</h3>
      <FurnitureFitWarnings />
      {isAdmin && catalogFurniture.some(f => f.studio_fixture) && (
        <label className="mb-2 flex min-h-11 items-center gap-2 text-sm text-ink-muted">
          <input type="checkbox" checked={includeFixtures} onChange={event => setIncludeFixtures(event.target.checked)} />
          {t('modelPicker.showFixtures')}
        </label>
      )}

      {allCatalogEntries.length + made.length > 0 && <>
        <input type="search" value={query} aria-label={t('modelPicker.search')}
          placeholder={t('modelPicker.search')} onChange={event => setQuery(event.target.value)}
          className="mb-2 w-full min-h-11 rounded-xl border border-line bg-card px-3 text-base text-ink focus:border-brand" />
        <div className="grid grid-cols-2 gap-1.5 mb-3 sm:grid-cols-4">
          {(expanded ? chips : compact).map(c => (
            <button type="button" key={c.key} aria-pressed={furnitureCat === c.key}
              onClick={() => { setFurnitureCat(c.key); setExpanded(false) }}
              className="min-h-11 rounded-xl text-[13px] font-medium border border-line text-ink px-2 py-1 aria-pressed:bg-brand aria-pressed:border-brand aria-pressed:text-white">
              {c.label}
            </button>
          ))}
          {chips.length > 3 && (
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}
              className="min-h-11 rounded-xl bg-card-soft px-2 text-[13px] font-semibold text-accent">
              {t(expanded ? 'modelPicker.less' : 'modelPicker.more')}
            </button>
          )}
        </div>
      </>}
      {filteredEntries.length + madeShown.length === 0 && (
        <div role="status" className="rounded-xl bg-card-soft px-3 py-3 text-center text-sm text-ink-muted">
          <p>{t(allCatalogEntries.length + made.length ? 'modelPicker.none' : 'modelPicker.empty')}</p>
          {(query || furnitureCat !== 'barchasi') && (
            <button type="button" className="min-h-11 px-3 font-semibold text-accent"
              onClick={() => { setQuery(''); setFurnitureCat('barchasi'); setExpanded(false) }}>
              {t('modelPicker.reset')}
            </button>
          )}
        </div>
      )}

      {/* Catalog grid */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        <MadePieces pieces={madeShown} />
        {filteredEntries.map((entry) => {
          const count = furniture.filter((f) => f.furniture_id === entry.id).length;
          return (
            <ModelCard
              key={entry.id}
              entry={{
                id: entry.id,
                name: entry.name,
                emoji: entry.emoji,
                sizeM: entry.sizeM,
                isUser: entry.isUser,
                isShop: entry.isShop,
                modelPath: 'modelPath' in entry ? entry.modelPath : undefined,
                hasTextures: 'hasTextures' in entry ? entry.hasTextures : undefined,
                category: 'category' in entry ? entry.category : undefined,
                estimated: 'estimated' in entry && entry.estimated,
                priceUzs: 'priceUzs' in entry ? entry.priceUzs : undefined,
                thumbnailUrl: 'thumbnailUrl' in entry ? entry.thumbnailUrl : undefined,
                storeName: 'storeName' in entry ? entry.storeName : undefined,
                storeId: 'storeId' in entry ? entry.storeId : undefined,
                storeContact: 'storeContact' in entry ? entry.storeContact : undefined,
              }}
              count={count}
              busy={texBusy === entry.id}
              onPlace={() => {
                // A wall piece (a bra) or a ceiling one (a chandelier) is hung as the rings hang it: on the
                // first wall with room, from the middle of the ceiling (placeAt addFromCorner). The floor
                // pieces as the panel always put them.
                const row = entry.isShop ? catalogFurniture.find((f) => f.id === entry.id) : undefined;
                const user = entry.isUser ? userFurniture.find((e) => e.id === entry.id) : undefined;
                const pick: MebelPick | null = row ? catalogPick(row) : user ? uploadPick(user) : null;
                if (pick && pick.placement !== 'pol') { addFromCorner(pick, null); return; }
                const spot = nextFurnitureSpot({ name: entry.name, category: 'category' in entry ? entry.category : undefined, sizeM: entry.sizeM });
                if (!spot) return;
                placeFurniture({
                  id: nanoid(), furniture_id: entry.id,
                  ...spot,
                });
              }}
              onOpenTexEditor={() => openTexEditor(entry.id)}
              onRemove={() => {
                // Drop the stored GLB too — otherwise deleted models keep
                // occupying IndexedDB with nothing referencing them. The
                // server copy goes with it: deleting from the shelf means
                // "I don't want this model", not "free my browser cache".
                if ('blobId' in entry) void deleteModelFromDb(entry.blobId)
                const serverId = 'serverId' in entry ? entry.serverId : undefined
                if (serverId) deleteUserModel(serverId).catch(() => {})
                removeUserFurniture(entry.id)
              }}
              onFiles={(files) => void applyMaterialFiles({ entryId: entry.id }, files)}
              onRecategorize={entry.isUser ? (category) => {
                setUserFurnitureCategory(entry.id, category)
                const sid = 'serverId' in entry ? entry.serverId : undefined
                if (sid) updateUserModel(sid, { category }).catch(() => {})
              } : undefined}
              onSetPlacement={entry.isUser ? (placement) => {
                setUserFurniturePlacement(entry.id, placement)
                const sid = 'serverId' in entry ? entry.serverId : undefined
                if (sid) updateUserModel(sid, { placement }).catch(() => {})
              } : undefined}
              onSetPrice={entry.isUser ? (priceUzs) => {
                setUserFurniturePrice(entry.id, priceUzs)
                const sid = 'serverId' in entry ? entry.serverId : undefined
                if (sid) updateUserModel(sid, { price_uzs: priceUzs }).catch(() => {})
              } : undefined}
            />
          );
        })}

        {/* Hidden image input for manual texturing */}
        <input
          ref={texInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const fs = Array.from(e.target.files ?? []);
            const target = texTargetRef.current;
            texTargetRef.current = null;
            if (fs.length && target) void applyMaterialFiles(target, fs);
            e.target.value = '';
          }}
        />
      </div>

      {/* Material channel editor — one image per channel */}
      {texEditor && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={() => setTexEditor(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={texEditorTitleId}
            className="w-full max-w-sm bg-card rounded-2xl shadow-2xl p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div {...swipe} className="flex touch-none items-center justify-between mb-1">
              <p id={texEditorTitleId} className="text-sm font-bold text-ink truncate">{texEditor.name}</p>
              <button
                ref={texEditorCloseRef}
                onClick={() => setTexEditor(null)}
                aria-label={t('common.yopish')}
                className="text-ink-muted hover:text-ink-muted font-bold px-1"
              >✕</button>
            </div>
            <p className="text-[11px] text-ink-muted mb-3">
              {t('studio.mebel.parts_count', { count: texEditor.mats.length })} {t('studio.mebel.parts_hint')}
            </p>
            <div className="max-h-72 overflow-y-auto space-y-1.5">
              {texEditor.mats.map((m) => (
                <PartRow
                  key={m.index}
                  mat={m}
                  busy={texBusy === texEditor.entryId}
                  onFiles={(files) => void applyMaterialFiles({ entryId: texEditor.entryId, index: m.index }, files)}
                  onPick={() => { texTargetRef.current = { entryId: texEditor.entryId, index: m.index }; texInputRef.current?.click(); }}
                />
              ))}
            </div>
            <button
              onClick={() => { texTargetRef.current = { entryId: texEditor.entryId }; texInputRef.current?.click(); }}
              disabled={texBusy === texEditor.entryId}
              className="mt-3 w-full text-[12px] font-semibold text-ink-muted border border-line rounded-xl py-2 hover:border-brand/40 hover:text-accent disabled:opacity-40"
            >
              {t('studio.mebel.one_image_all')}
            </button>
          </div>
        </div>
      )}
      <div className="hidden">
      </div>

      {furniture.length > 0 && (
        <div className="mt-3 space-y-1">
          <p className="text-xs text-ink-muted font-medium mb-1">{t('studio.mebel.placed')}</p>
          {furniture.map((f) => {
            const staticEntry = FURNITURE_CATALOG.find((c) => c.id === f.furniture_id) as FurnitureCatalogEntry | undefined;
            const userEntry = userFurniture.find((c) => c.id === f.furniture_id);
            const shopEntry = catalogFurniture.find((c) => c.id === f.furniture_id);
            const entry = staticEntry ?? userEntry;
            const slots = staticEntry?.materialSlots ?? null;
            const isEditing = colorEditorId === f.id;
            const hasOverrides = f.colorOverrides && Object.keys(f.colorOverrides).length > 0;
            const so = f.scaleOverride ?? 1;
            // A shop model's sizeM isn't known here (its real scale is only
            // detected once its GLB loads in the 3D view) — show its
            // admin-set footprint instead of a misleading 0×0.
            const shopSizeM = shopEntry
              ? { w: (shopEntry.footprint_w ?? 0) / 100, d: (shopEntry.footprint_d ?? 0) / 100 }
              : null;
            // A kitchen set cut to its wall shows the length it was cut to (2026-11-18).
            // A shop piece with no footprint at all reads the size its model measured in 3D, or «—».
            const sizeText = sizeLabelM(placedSizeM(
              f.id,
              f.lengthCm && f.lengthCm > 0 ? f.lengthCm / 100 : (entry?.sizeM.w ?? shopSizeM?.w ?? 0) * so,
              (entry?.sizeM.d ?? shopSizeM?.d ?? 0) * so,
            ));
            const label = entry?.name ?? f.name ?? shopEntry?.name_uz ?? t('studio.mebel.model');
            // An owned piece taken out or swapped is not in the room: a dimmed row with its status
            // and a way back to «Qoladi», never a ✕ (deleting it would drop its estimate work).
            const status = ownedStatus(f);
            if (status && isHidden(f)) {
              return (
                <div key={f.id} className="flex items-center gap-2 text-xs px-2 py-1.5 mb-1 border border-line rounded-lg opacity-60">
                  <span className="flex-1 text-ink truncate font-medium line-through">{label}</span>
                  <span className="text-[10px] text-ink-muted shrink-0">{t(`studio.scan_review.choice.${status}`)}</span>
                  <button type="button" onClick={() => setOwnedFurnitureChoice(f.id, 'stays')}
                    className="min-h-[44px] -my-1.5 px-2 text-[11px] font-semibold text-accent shrink-0">
                    {t('studio.scan_review.choice.stays')}
                  </button>
                </div>
              );
            }
            return (
              <div key={f.id} className="border border-line rounded-lg overflow-hidden mb-1">
                <div className="flex items-center gap-2 text-xs px-2 py-1.5 bg-card-soft">
                  <span className="text-ink-muted"><FurnitureSymbol emoji={entry?.emoji ?? (shopEntry ? '🏪' : '📦')} size={15} /></span>
                  <span className="flex-1 min-w-0">
                    <span className="block break-words text-ink font-medium">{label}</span>
                    <span className="text-[11px] text-ink-muted tabular-nums">{sizeText}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setColorEditorId(isEditing ? null : f.id)}
                    title={t('studio.mebel.change_color')}
                    aria-label={t('studio.mebel.change_color')}
                    aria-expanded={isEditing}
                    className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-line bg-card transition-colors ${isEditing ? 'text-accent' : hasOverrides ? 'text-warn' : 'text-ink-muted hover:text-accent'}`}
                  >
                    <Palette size={20} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFurniture(f.id)}
                    aria-label={t('common.ochirish')}
                    title={t('common.ochirish')}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-600 dark:text-red-300 hover:bg-red-500/20 text-base"
                  >✕</button>
                </div>

                {isEditing && (
                  <div className="px-2 py-1.5 space-y-1.5 bg-card-soft border-t border-line">
                    {slots ? slots.map((slot) => {
                      const current = f.colorOverrides?.[slot.name] ?? '#ffffff';
                      const slotInputId = `furniture-color-${f.id}-${slot.name}`;
                      return (
                        <div key={slot.name} className="flex items-center gap-2">
                          <label htmlFor={slotInputId} className="text-xs text-ink-muted w-16 shrink-0">{t(slot.labelKey)}</label>
                          <input
                            id={slotInputId}
                            type="color"
                            value={current}
                            onChange={(e) => setFurnitureColors(f.id, { ...(f.colorOverrides ?? {}), [slot.name]: e.target.value })}
                            className="h-11 w-11 rounded border border-line cursor-pointer"
                          />
                          {current !== '#ffffff' && (
                            <button
                              onClick={() => {
                                const rest = { ...(f.colorOverrides ?? {}) };
                                delete rest[slot.name];
                                setFurnitureColors(f.id, rest);
                              }}
                              className="size-11 rounded-lg text-lg text-ink-muted hover:text-red-400"
                              title={t('studio.mebel.reset_color')}
                            >↺</button>
                          )}
                        </div>
                      );
                    }) : (
                      <div className="flex items-center gap-2">
                        <label htmlFor={`furniture-color-${f.id}-single`} className="text-xs text-ink-muted w-16 shrink-0">{t('studio.mebel.color')}</label>
                        <input
                          id={`furniture-color-${f.id}-single`}
                          type="color"
                          value={f.colorOverrides?.['*'] ?? '#ffffff'}
                          onChange={(e) => setFurnitureColors(f.id, { '*': e.target.value })}
                          className="h-11 w-11 rounded border border-line cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
