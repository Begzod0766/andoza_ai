import samples from "./samplePhotos.json";

const previews: Record<string, string[]> = samples;

export function productImage(item: {
  id: string;
  name_uz: string;
  thumbnail_url?: string | null;
  image_url?: string | null;
  texture_url?: string | null;
}) {
  const original = item.thumbnail_url || item.image_url || item.texture_url;
  const preview = previews[item.id];
  if (original || !preview || preview[0] !== item.name_uz) {
    return { image: original || null, sample: false };
  }
  return { image: "/catalog-samples/" + preview[1], sample: true };
}
