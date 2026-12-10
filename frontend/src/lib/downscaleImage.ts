/**
 * A phone photo (4000 px, several MB) as a JPEG whose long side is at most `maxPx`, for an upload the
 * server caps at 3 MB per image (spec 2026-12-10, finish photos). A smaller image keeps its size.
 * `createImageBitmap` applies the EXIF orientation, so a portrait shot stays upright.
 */
export async function downscaleToJpeg(file: File, maxPx = 1280, quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D canvas");
    ctx.drawImage(bitmap, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode JPEG"))), "image/jpeg", quality);
    });
  } finally {
    bitmap.close();
  }
}
