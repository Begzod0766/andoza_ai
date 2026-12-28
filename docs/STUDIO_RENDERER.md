# 3D Studio rendering checks

## Studio quality and local PNG export

Open Cameras → 3D quality and free render. Auto uses the existing device preference. Mobile limits the pixel ratio and omits extra material detail. Standard restores validated glTF channels and adds procedural relief on identified surfaces without normal maps. Ultra also enables transmission, up to two window lights and a filtered room reflection on glossy materials. The reflection uses a single box-projected probe for the active room, 64 pixels per face on touch screens and 128 elsewhere. Irregular rooms can show approximate reflections. Check that switching out of Ultra removes the probe, including after a lighting edit. In plan, panorama and apartment overview the probe is disabled.

The quality preference stays in device storage. Sustained GPU pressure can reduce it for the current session. Check the couch and dining set at all four settings, including a custom colour, dimensions, a hidden part and a reload. The versioned Draco directory contains a matched glTF decoder from Three r165. The visitor downloads the decoder only for Draco models. For mobile wall texture checks see [Studio textures](STUDIO_TEXTURES.md).

After models finish loading, export a quick PNG, cancel a higher quality job and export again. Local rendering runs on a temporary WebGL2 context with floating point targets. Check the PNG against the framing and visible objects, especially walls with vertex colours, a door opening and a glass surface. The 4, 16 and 48 sample modes trade speed for detail. The longest edge is capped at 1024 pixels on touch screens and 1536 elsewhere. The preview may be noisy. Custom raster effects, transparency and indirect light can differ from the editor. Over-budget scenes and unsupported GPUs offer a message and the regular screenshot remains available. No model, image, server request for generation or AI credit is needed beyond the scene assets and lazy JavaScript module.

On upgrades, check the internal sampler and cleanup adapter in `localStill.ts` against the pinned path tracer. Cancel during shader compilation and check the browser console for late errors. The WebGL2 editor must still respond and the camera, wallpaper scale and tint should remain unchanged.

## Renderer comparison

Run the isolated fixture from `frontend` with the project dependencies and a Playwright browser installed.

```sh
node scripts/probe-webgpu.mjs /tmp/andoza-chromium
PROBE_BROWSER=chrome node scripts/probe-webgpu.mjs /tmp/andoza-chrome
```

The script builds a small scene in memory, serves the bundled scripts and `couch_84.glb` through intercepted requests, and renders the same camera and lights in two new pages. It records the renderer, draw count, validation error if present, and a basic brightness range. Omit the directory to skip writing screenshots.

Read the logged renderer for each run. The second image is named `webgpu.png` even when the probe falls back to WebGL2. Inspect both images for the floor, walls, sofa, and correct colours. A nonblank image alone cannot establish rendering parity or performance.

The live Studio continues to use WebGL2. A renderer migration still needs equivalent wallpaper shader sampling, contact shadows, postprocessing, image export and panorama capture. Check those on mobile WebViews and real devices before switching the default.

## Mobile checks

On a high-density touch display with adaptive quality enabled, drag the camera and then stop. The drawing buffer should shrink during the gesture and recover after 280 ms of inactivity. Its CSS dimensions should stay fixed. Tapping a wall should keep the original resolution. Check that opening a 2D plan pauses 3D drawing and returning to 3D resumes it.

In a room with a recessed corner, rotate a sofa next to each inside wall. On the lightweight shadow path, its shadow should follow the model and stay within the floor outline. Check the same setup over patterned boards and tiles. Check plain and wallpapered walls at door and window cuts for continuous shading.
