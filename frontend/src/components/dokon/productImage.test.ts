import { describe, expect, it } from "vitest";
import { productImage } from "./productImage";
import samples from "./samplePhotos.json";

describe("catalog previews", () => {
  it("only fills a missing image for its original listing", () => {
    for (const [id, [name_uz, file]] of Object.entries(samples)) {
      const item = { id, name_uz };
      expect(productImage(item)).toEqual({ image: "/catalog-samples/" + file, sample: true });
      expect(productImage({ ...item, name_uz: "Replacement" }).sample).toBe(false);
      for (const key of ["thumbnail_url", "image_url", "texture_url"]) {
        expect(productImage({ ...item, [key]: "/seller.jpg" })).toEqual({ image: "/seller.jpg", sample: false });
      }
    }
  });
  it("never assigns an example based only on a title", () => {
    expect(productImage({ id: "other", name_uz: "Qandil" })).toEqual({ image: null, sample: false });
  });
});
