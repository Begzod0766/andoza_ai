import { useCallback, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PriceInput } from "@/components/ui/PriceInput";
import { Select } from "@/components/ui/Select";
import {
  ADMIN_PLACEMENTS,
  uploadMyModel,
  type AdminFurnitureCategory,
  type AdminPlacement,
} from "@/lib/api";
import { CATEGORY_KEYS, PLACEMENT_KEYS } from "@/pages/dokon/admin/labels";
import { FURNITURE_TYPES, placementFor, roomTypeFor } from "@/lib/furnitureTypes";
import { ModelPreview3D } from "@/pages/dokon/admin/ModelPreview3D";
import { ModelFrontField } from "@/pages/dokon/admin/ModelFrontField";
import type { MeasuredSize } from "@/lib/modelSize";
import { FileBox, X } from "lucide-react";
import { ModelDimensions, modelDimensions, parseDimensions, turnedDimensions, type Dimensions } from "./ModelDimensions";
import type { ModelYaw, YawGuess } from "@/lib/modelYaw";
import { inferRole } from "@/lib/furnitureRole";
import { StyleChips } from "@/components/dokon/StyleChips";
import type { FurnitureStyle } from "@/lib/furnitureStyles";
import { PhotoToModelField } from "@/components/studio/PhotoToModelField";
import { type FormError, formErrorText, localError, requestError } from "@/lib/formError";

const MAX_GLB_MB = 50;

/** Upload a 3D model (.glb) into the seller's own shop. The server checks the
 *  file for real; this only catches the obvious mistakes before a slow upload. */
export function SellerModelFormDialog({
  open,
  onOpenChange,
  onAddWallpaper,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called (after the dialog closes) when the seller says they meant to add a wallpaper. */
  onAddWallpaper?: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [nameUz, setNameUz] = useState("");
  const [category, setCategory] = useState<AdminFurnitureCategory>("divan");
  // Where it goes in the studio: worked out from the type and name (placementFor) until the
  // seller picks one; then theirs.
  const [pickedPlacement, setPickedPlacement] = useState<AdminPlacement | null>(null);
  const placement: AdminPlacement = category === "eshik" ? "devor" : pickedPlacement ?? placementFor(category, nameUz);
  const [styles, setStyles] = useState<FurnitureStyle[]>([]);
  const [priceUzs, setPriceUzs] = useState("");
  const [file, changeFile] = useState<File | null>(null);
  const [dimensions, setDimensions] = useState<Dimensions | null>(null);
  const [badThumbnail, setBadThumbnail] = useState(false);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [error, setError] = useState<FormError>(null);
  const [measured, setMeasured] = useState<MeasuredSize | null>(null);
  const [pickedYaw, setPickedYaw] = useState<ModelYaw | null>(null);
  const [foundYaw, setFoundYaw] = useState<ModelYaw | null>(null);
  const [building, setBuilding] = useState(false);
  const yaw = pickedYaw ?? foundYaw ?? 0;
  const initial = measured && turnedDimensions(modelDimensions({
    footprint_w: measured.width_cm, footprint_d: measured.depth_cm, height_cm: measured.height_cm,
  }), yaw);
  const current = dimensions && turnedDimensions(dimensions, yaw);
  const actual = initial && parseDimensions(current ?? initial);
  const canUpload = Boolean(nameUz.trim() && file && actual && !badThumbnail && !building);
  const onMeasured = useCallback((size: MeasuredSize | null, front: YawGuess) => {
    setMeasured(size);
    setFoundYaw(front.detected ? front.yaw : null);
  }, []);

  function pickModel(f: File | null, pic: File | null = null) {
    changeFile(null);
    setMeasured(null);
    setDimensions(null);
    setPickedYaw(null);
    setFoundYaw(null);
    setThumbnail(null);
    setBadThumbnail(false);
    setError(null);
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".glb")) {
      setError(localError("dokon.model.glb_wrong"));
    } else if (!f.size) {
      setError(localError("dokon.model.glb_empty"));
    } else if (f.size > MAX_GLB_MB * 1024 * 1024) {
      setError(localError("dokon.model.glb_big", { mb: MAX_GLB_MB }));
    } else {
      changeFile(f);
      setThumbnail(pic);
    }
  }

  const upload = useMutation({
    mutationFn: () => {
      if (!file || !actual) throw new Error(t("dokon.model.no_glb"));
      return uploadMyModel({
        file,
        thumbnail,
        name_uz: nameUz.trim(),
        category,
        // The form asks no room any more (2026-12-12): it follows from the type.
        room_type: category === "eshik" ? null : roomTypeFor(category),
        placement,
        styles,
        price_uzs: priceUzs ? Number(priceUzs) : null,
        model_yaw: yaw,
        // Stored as the model stands once turned to face the room.
        ...actual,
      });
    },
    onSuccess: () => {
      onOpenChange(false);
      queryClient.invalidateQueries({ queryKey: ["seller", "models"] });
    },
    onError: (err) => setError(requestError(err, "dokon.model.upload_failed")),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!upload.isPending) onOpenChange(next);
      }}
      title={t("dokon.model.new_title")}
      description={t("dokon.model.seller_desc")}
      themed
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canUpload && !upload.isPending) {
            setError(null);
            upload.mutate();
          }
        }}
        className="space-y-4"
      >
        <fieldset className="space-y-4 min-w-0" disabled={upload.isPending}>
          <Input themed label={t("dokon.admin.nomi")} value={nameUz} maxLength={200} onChange={(e) => setNameUz(e.target.value)} placeholder={t("dokon.model.name_ph")} autoFocus />
          <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-3">
            <Select themed label={t("dokon.admin.turi")} value={category} onChange={(e) => {
              setCategory(e.target.value as AdminFurnitureCategory);
              setPickedPlacement(null);
            }}>
              <option value="eshik">{t(CATEGORY_KEYS.eshik)}</option>
              {FURNITURE_TYPES.map((c) => <option key={c} value={c}>{t(CATEGORY_KEYS[c])}</option>)}
            </Select>
            <Select themed label={t("dokon.admin.placement")} value={placement} disabled={category === "eshik"} onChange={(e) => setPickedPlacement(e.target.value as AdminPlacement)}>
              {ADMIN_PLACEMENTS.map((p) => <option key={p} value={p}>{t(PLACEMENT_KEYS[p])}</option>)}
            </Select>
          </div>
          {category === "eshik" && <p className="text-sm text-ink">{t("studio.opening.model_hint")}</p>}
          <label className="flex items-center gap-3 rounded-2xl border border-dashed border-accent bg-card-soft p-4 cursor-pointer focus-within:ring-2 focus-within:ring-accent">
            <FileBox className="shrink-0 text-accent" size={24} aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-accent">{t("dokon.model.glb_title")}</span>
              <span className="block text-xs text-ink-muted">{t("dokon.model.glb_hint", { mb: MAX_GLB_MB })}</span>
            </span>
            <input type="file" accept=".glb" className="sr-only" disabled={building}
              aria-label={t("dokon.model.glb_title")} onChange={(e) => {
                const next = e.target.files?.[0];
                e.target.value = "";
                if (next) pickModel(next);
              }} />
          </label>
          {error && !file && <p role="alert" className="text-sm text-red-500">{formErrorText(t, error)}</p>}
          {!file && <PhotoToModelField themed title={t("dokon.model.photo_title")}
            onBusyChange={setBuilding} onError={setError}
            onBuilt={({ file: built, thumbnail: pic, baseName }) => {
              pickModel(built, pic);
              if (!nameUz.trim()) setNameUz(baseName);
            }} />}
          {file && <>
            <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="truncate" title={file.name}>{file.name}</span>
              <button type="button" className="shrink-0 p-2" aria-label={t("common.ochirish")} onClick={() => pickModel(null)}><X size={16} /></button>
            </div>
            <ModelPreview3D file={file} role={inferRole(category, nameUz)} yaw={yaw} onMeasured={onMeasured} themed hideSize />
            {initial && <>
              <ModelFrontField value={yaw} found={foundYaw} onChange={setPickedYaw} />
              <ModelDimensions required initial={initial} value={current}
                onChange={v => setDimensions(v && turnedDimensions(v, yaw))} />
            </>}
            <div className="space-y-1">
              <label className="block cursor-pointer text-sm text-ink font-medium rounded-xl border border-line p-3 focus-within:ring-2 focus-within:ring-accent">
                {t("dokon.model.thumb_catalog")}
                <span className="block text-xs text-ink-muted">{t("dokon.model.thumb_hint")}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
                  onChange={e => {
                    const pic = e.target.files?.[0];
                    e.target.value = "";
                    if (!pic) return;
                    setThumbnail(pic);
                    setBadThumbnail(!["image/jpeg", "image/png", "image/webp"].includes(pic.type) || !pic.size || pic.size > 5 * 1024 * 1024);
                  }} />
              </label>
              {thumbnail && <div className="flex items-center gap-2 text-xs text-ink-muted">
                <span className="truncate">{thumbnail.name}</span>
                <button type="button" className="p-2 text-accent" onClick={() => { setThumbnail(null); setBadThumbnail(false); }}>
                  {t("dokon.model.clear")}
                </button>
              </div>}
              {badThumbnail && <p role="alert" className="text-xs text-red-500">{t("dokon.model.thumb_invalid")}</p>}
            </div>
          </>}
          <PriceInput themed label={t("dokon.admin.narxi_som")} value={priceUzs} onValueChange={setPriceUzs} placeholder="4500000" />
          <StyleChips value={styles} onChange={setStyles} />
        </fieldset>

        {file && error && <p role="alert" className="text-sm text-red-500">{formErrorText(t, error)}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="soft" disabled={upload.isPending} onClick={() => onOpenChange(false)}>{t("common.bekor")}</Button>
          <Button type="submit" disabled={!canUpload} loading={upload.isPending}>{t("dokon.model.upload")}</Button>
        </div>
      </form>
      {!file && !building && onAddWallpaper && (
        <p className="mt-3 rounded-xl bg-card-soft px-3 py-2 text-xs text-ink-muted">
          {t("seller.wallpapers.model_hint")}{" "}
          <button
            type="button"
            className="font-bold text-accent underline"
            onClick={() => { onOpenChange(false); onAddWallpaper(); }}
          >
            {t("seller.wallpapers.model_add")}
          </button>
        </p>
      )}
    </Dialog>
  );
}
