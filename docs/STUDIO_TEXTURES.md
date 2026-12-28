# Studio wall textures and GLB decoding

The studio, shared-room and model-preview canvases register a shared Three.js KTX2 reader before loading their children. Vite publishes the Basis Universal JS and WASM files from the installed Three.js package with hashed filenames. The decoder starts one worker on demand. See `frontend/public/licenses/basis-universal.txt` for its licence.

Both wall maps use linear data. The OpenGL normal map controls relief. The red and green channels of ARM carry ambient occlusion and roughness. Keep the JPEG files as the source and fallback pair. On a device with a coarse primary pointer and ASTC or BPTC support, Studio requests UASTC maps with precomputed mipmaps. The two mobile maps occupy approximately 1.1 MiB of GPU texture storage at 8 bits per pixel, against 10.7 MiB for two 1K RGBA8 maps with mipmaps. The initial transfer costs more because the compressed textures and transcoder are larger than the JPEGs. Data Saver and reported slow-2G through 3G connections keep the JPEG pair.

## Regenerate the mobile pair

Use Basis Universal 1.16.3 from the repository root. Convert the original normal JPEG to lossless PNG first if your encoder cannot read it directly. On macOS, `sips` can perform the conversion. Keep the vertical flip to match Three.js JPEG sampling. Rebuild both variants whenever replacing the originals.

```sh
cd frontend/public/textures/wall
work=$(mktemp -d)
sips -s format png nor_gl.jpg --out "$work/nor_gl.png"
basisu -file "$work/nor_gl.png" -output_file nor_gl.ktx2 -resample 768 768 \
  -y_flip -normal_map -mipmap -ktx2 -uastc -uastc_level 2 \
  -uastc_rdo_l 0.5 -uastc_rdo_m -ktx2_zstandard_level 17
basisu -file arm.jpg -output_file arm.ktx2 -resample 512 512 \
  -y_flip -linear -mipmap -ktx2 -uastc -uastc_level 2 \
  -uastc_rdo_l 0.5 -uastc_rdo_m -ktx2_zstandard_level 17
```

## Check a build

Run `npx vitest run src/lib/__tests__/studioBasis.test.ts` in `frontend` to check texture metadata, loader setup and fallbacks. Open a painted room with a touch device or touch emulation enabled before navigation. Check that both `/textures/wall/*.ktx2` and the JS/WASM pair under `/assets/basis_transcoder-*` load from the same origin on supported devices. Block one map and reload. Both JPEGs should load, and painted walls should still render. A stalled decoder switches the wall to JPEG after eight seconds. Check a fresh desktop session with ordinary GLB models for JPEG-only wall loading.
