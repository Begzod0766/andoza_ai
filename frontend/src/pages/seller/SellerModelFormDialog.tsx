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
import { calibratedSize, describeSize, sizeFields, turnedMeasuredSize, type MeasuredSize } from "@/lib/modelSize";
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
  const [width, setWidth] = useState("");
  function setFile(next: File | null) {
    changeFile(next);
    setMeasured(null);
    setWidth("");
  }
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [error, setError] = useState<FormError>(null);
  // The real size of the chosen model, measured from the file, stored with it.
  const [measured, setMeasured] = useState<MeasuredSize | null>(null);
  // Which way the model faces: found from its shape, then the seller's to change.
  const [yaw, setYaw] = useState<ModelYaw>(0);
  const [foundYaw, setFoundYaw] = useState<ModelYaw | null>(null);
  const actual = calibratedSize(turnedMeasuredSize(measured, yaw), width);
  const onMeasured = useCallback((size: MeasuredSize | null, front: YawGuess) => {
    setMeasured(size);
    setYaw(front.yaw);
    setFoundYaw(front.detected ? front.yaw : null);
  }, []);
  // True while a model is being built from a photo (a minute or two).
  const [building, setBuilding] = useState(false);

  function reset() {
    setNameUz(""); setCategory("divan"); setPickedPlacement(null); setStyles([]);
    setPriceUzs(""); setFile(null); setThumbnail(null); setError(null);
    setYaw(0); setFoundYaw(null);
  }

  function pickModel(f: File | null) {
    setError(null);
    if (f && !f.name.toLowerCase().endsWith(".glb")) {
      setError(localError("dokon.model.glb_wrong"));
      return;
    }
    if (f && f.size > MAX_GLB_MB * 1024 * 1024) {
      setError(localError("dokon.model.glb_big", { mb: MAX_GLB_MB }));
      return;
    }
    setFile(f);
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
        ...sizeFields(actual),
      });
    },
    onSuccess: () => {
      reset();
      onOpenChange(false);
      queryClient.invalidateQueries({ queryKey: ["seller", "models"] });
    },
    onError: (err) => setError(requestError(err, "dokon.model.upload_failed")),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
      title={t("dokon.model.new_title")}
      description={t("dokon.model.seller_desc")}
      themed
    >
      {onAddWallpaper && (
        <p className="mb-3 rounded-xl bg-card-soft px-3 py-2 text-xs text-ink-muted">
          {t("seller.wallpapers.model_hint")}{" "}
          <button
            type="button"
            className="font-bold text-accent underline"
            onClick={() => { reset(); onOpenChange(false); onAddWallpaper(); }}
          >
            {t("seller.wallpapers.model_add")}
          </button>
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (nameUz.trim() && file) upload.mutate();
        }}
        className="space-y-4"
      >
        <Input themed label={t("dokon.admin.nomi")} value={nameUz} onChange={(e) => setNameUz(e.target.value)} placeholder={t("dokon.model.name_ph")} autoFocus />

        <div className="grid grid-cols-2 gap-3">
          <Select themed label={t("dokon.admin.turi")} value={category} onChange={(e) => setCategory(e.target.value as AdminFurnitureCategory)}>
            <option value="eshik">{t(CATEGORY_KEYS.eshik)}</option>
            {FURNITURE_TYPES.map((c) => <option key={c} value={c}>{t(CATEGORY_KEYS[c])}</option>)}
          </Select>
        </div>

        {category === "eshik" && <p className="text-sm text-ink">{t("studio.opening.model_hint")}</p>}
        <StyleChips value={styles} onChange={setStyles} />

        <div className="grid grid-cols-2 gap-3">
          <Select themed label={t("dokon.admin.placement")} value={placement} disabled={category === "eshik"} onChange={(e) => setPickedPlacement(e.target.value as AdminPlacement)}>
            {ADMIN_PLACEMENTS.map((p) => <option key={p} value={p}>{t(PLACEMENT_KEYS[p])}</option>)}
          </Select>
          <PriceInput themed label={t("dokon.admin.narxi_som")} value={priceUzs} onValueChange={setPriceUzs} placeholder="4500000" />
        </div>

        {/* Most sellers have photos, not a 3D file: the photo is the main way in
            and the server builds the model (Tripo). */}
        <PhotoToModelField
          themed
          title={t("dokon.model.photo_title")}
          onBusyChange={setBuilding}
          onError={setError}
          onBuilt={({ file: built, thumbnail: pic, baseName }) => {
            setFile(built);
            if (pic) setThumbnail(pic);
            if (!nameUz.trim()) setNameUz(baseName);
          }}
        />

        {file && <p className="text-xs text-ink-muted truncate">{t("dokon.model.ready")} <span>{file.name}</span></p>}

        <details open={category === "eshik" || undefined} className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer text-sm font-medium text-ink">{t("dokon.model.have_glb")}</summary>
          <div className="mt-2">
            <input type="file" accept=".glb" onChange={(e) => pickModel(e.target.files?.[0] ?? null)} disabled={building} className="text-xs w-full" />
          </div>
        </details>

        <div>
          <label className="block text-sm font-medium text-ink mb-1.5">{t("dokon.model.thumb_catalog")}</label>
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setThumbnail(e.target.files?.[0] ?? null)} className="text-xs w-full" />
        </div>

        <ModelPreview3D file={file} role={inferRole(category, nameUz)} onMeasured={onMeasured} themed />
        {file && measured && <label className="block text-sm">
          {t("studio.furn.real_width")}
          <input className="block w-full rounded-lg border border-line bg-card p-2" type="text" inputMode="decimal"
            placeholder={String(turnedMeasuredSize(measured, yaw)?.width_cm)} value={width}
            aria-invalid={!actual} onChange={e => setWidth(e.target.value)} />
          <span className={actual ? "text-ink-muted" : "text-red-600"}>{actual ? describeSize(actual) : t("studio.furn.bad_size")}</span>
        </label>}
        {file && <ModelFrontField value={yaw} found={foundYaw} onChange={setYaw} />}

        {error && <p role="alert" className="text-sm text-red-500">{formErrorText(t, error)}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="soft" onClick={() => onOpenChange(false)}>{t("common.bekor")}</Button>
          <Button type="submit" disabled={!nameUz.trim() || !file || !actual || building} loading={upload.isPending}>{t("dokon.model.upload")}</Button>
        </div>
      </form>
    </Dialog>
  );
}
