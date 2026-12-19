import { loadImageAspect } from "@/lib/shopSurfaceTexture";

/** A new photo's width / height, read in the browser before it is sent. */
export function fileAspect(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : null);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => { resolve(null); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

/** A saved photo's width / height (through the texture loader's URL, as the Studio reads it). */
export function urlAspect(url: string): Promise<number | null> {
  return loadImageAspect(url);
}
