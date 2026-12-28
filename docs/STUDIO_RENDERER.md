# 3D Studio rendering checks

## Live Studio quality

Studio opens directly into a single live 3D room. It validates glTF maps, restores authored material channels and adds relief on identified surfaces without a normal map. Single rooms use window lights and a filtered reflection of the room on glossy materials. The reflection uses a single box-projected probe with 64 pixels per face on touch screens and 128 elsewhere. Irregular rooms can show approximate reflections. The probe is disabled in plan, panorama and apartment overview.

The graphics budget adapts automatically to the device, scene size and sustained GPU pressure. Check contact shadows when moving furniture, and ensure the couch and dining set retain their dimensions, hidden parts and chosen colours after a reload. The versioned Draco directory contains a matched glTF decoder from Three r165. For mobile wall texture checks see [Studio textures](STUDIO_TEXTURES.md).

Compare the scene with the ordinary camera screenshot. The AI render should still show the credit label. Viewing or editing a room never submits a generation request.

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
