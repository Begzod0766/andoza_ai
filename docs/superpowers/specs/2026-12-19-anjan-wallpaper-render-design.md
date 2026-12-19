# Wallpaper in the render and in the Studio («Anjan») — design

Date: 2026-12-19. Example: shop wallpaper «Anjan» (`7af055fc…`, flattened, ai_colors `#d1ccc1`) on all
walls of the room «Living room» (`9dd04153…`, mehmonxona), its panorama render `3d7c4e89…`.

## What is wrong, measured

| | mean RGB | pattern std | where |
|---|---|---|---|
| shop photo (stored, flattened) | 210,204,194 | 12.5 (p5–p95 180–222) | `wallpapers/cfe11265….jpg` |
| same photo box-shrunk 4.4× (the Studio's on-screen scale) | 210,205,194 | ~9.3 | the fair target on screen |
| Studio, 375×812, read from the canvas | 225 / 235 (two walls) | 5.6 / 3.7 | local copy of the prod room |
| render | 169,154,136 | — | yellow, 3× saturated, another pattern |

The render prompt said only «all walls with beige wallpaper», and «only one bathroom ceiling light» for a
**wall** light (type `bath`) in a living room — the render then drew a ceiling lamp that is not there.
The room card was taken at 14:57:25 (file time on prod); the floor and the paper changed afterwards
(saved 14:59:46), and nothing captured the card again.

## 1. The render and the paper

**What the provider accepts (MyArchitectAI OpenAPI, read 2026-12-19).** `/render/interior` takes only
`image`, `outputFormat`, `prompt` — no reference image, no IP-adapter, no negative prompt. Two other
endpoints take a reference: `/change-textures` (mask + `referenceImage`) and `/edit-by-prompt`
(`referenceImage`). Both were tried on the real render (3 paid calls, $0.03 each, request ids
243210/243212/243213): with a wall mask and the Anjan photo, and with «cover all the walls with the
attached wallpaper…». **Neither changed the wall visibly** (mean and std of the wall within 2 %, same
drawn pattern). A second paid step per render that does nothing is not worth shipping.

So the render can only learn the paper from (a) the panorama it is drawn from and (b) the prompt.
- (a) is part 2 below: the panorama is the Studio's own picture, so a sharper pattern there is a sharper
  pattern for the service.
- (b) the prompt describes the paper from its own photo, the same image the Studio draws (no new API):
  ground colour, the colours of the drawing on it, and how strong the drawing is. «Anjan» becomes
  «walls with warm light grey wallpaper with a subtle taupe and light grey pattern, matte paper».
  `ai_pattern` and the shop description are empty for this paper (vision describing is off in prod),
  so the photo is the only source; the words are computed in `lib/textureColour` (`textureProfile`).
- A pale, low-chroma warm colour is «warm light grey», not «beige»: «beige» pushed the service to a
  yellow wall (render 53 % saturation against the paper's 19 %).

## 4. Lights by room and mount

The light words come from the light catalogue's own `mount`, not from a hand list: `bra`, `bath` and the
floor lamp are not ceiling fixtures. A `bath` fixture is a wall light bar; it is called a
«bathroom vanity light» only in a bathroom (`hammom`), elsewhere «wall-mounted linear light». A wall
light never goes into «ceiling with only …».

## 2. The pattern in the Studio

Measured on the canvas itself (screenshots are JPEG and halve the std), Anjan room, same view:

| change | wall A std | wall B std |
|---|---|---|
| today (isotropic trilinear) | 5.6 | 3.7 |
| anisotropic filtering 16× | 6.2 | 4.6 |
| + mip LOD bias −0.5 | **6.8** | **5.0** |
| + mip LOD bias −1.0 | 7.4 | 5.5 |
| stucco normal/roughness/AO maps removed | no change | no change |

The pattern is lost to texture filtering: the paper is seen small and at an angle, and isotropic
trilinear mip sampling blurs both directions by the steeper one. Tone mapping is not the cause on the
reference wall: under the calibrated rig the Neutral curve's slope over Anjan's range (180–222) is
≈1.0 (`renderedSurfaceSrgb`). The brighter wall loses more because it sits ~+11 % over its albedo
(the wall-shape fill, known from #586) and so in Neutral's shoulder — left as it is, colour accuracy is
#586's design.

Change: photo wallpaper textures get the renderer's maximum anisotropy (capped at 16) and sample their
mips with a −0.5 LOD bias. Mean colour does not move (mips average to the same colour; measured ±1),
so the colour calibration of 2026-12-18 holds. −1.0 was sharper still but starts to shimmer on fine
patterns while turning; −0.5 is the usual compromise. The panorama sent to the render uses the same
materials, so it carries the sharper pattern too.

## 3. The room card

Today the card is captured only when the 3D view unmounts, or when the mobile app calls
`window.__captureRoomThumbnail` before closing the WebView. After a change made and saved while the
user stays in 3D and then the app is closed or killed, the card keeps the old room.

Change: every successful save of a room asks for a fresh card from the live canvas — throttled to one
upload per 45 s per room, with a trailing capture so the last saved design is the one on the card.
Same capture function and rules as today (finished stage only, JPEG 0.8). Leaving 3D still captures.

## Not in scope

- Light bands in shop photos and wallpaper brightness (another session).
- The shared room page has no `LampGainContext`, so its lamps run at full strength and walls come out
  overlit (seen while measuring); follow-up.
- The +11 % on the A/C walls (#586's wall-shape fill).

## Verification (local Studio, prod room copy, 375×812, read from the canvas)

Same overview frame, the shipped code against the same page with the stock sampling put back:

| paper | wall A std before → after | wall B std before → after | mean colour |
|---|---|---|---|
| Anjan | 4.3 → 5.4 | 2.6 → 3.6 | unchanged (±1) |
| Buxoro | 3.8 → 5.4 | 2.2 → 3.4 | unchanged (±1) |
| Begi | 5.9 → 8.7 | 5.7 → 8.6 | unchanged |

Prompt from the live store with the browser-read profile of Anjan (std 10.3 in the browser's own
downscale): «all walls with warm light grey wallpaper with a subtle taupe and off-white pattern …
warm white plain flat ceiling with no light fixtures, two wall sconces and one wall-mounted linear light».
No paid render was run on the changed prompt.
