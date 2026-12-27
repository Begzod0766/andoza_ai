# 3D Studio rendering checks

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
