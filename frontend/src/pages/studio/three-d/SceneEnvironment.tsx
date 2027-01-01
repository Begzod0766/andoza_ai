import { useLayoutEffect, useMemo, useRef } from "react";
import { useStore } from "@react-three/fiber";
import { separateComposerDepth } from "@/lib/composerDepth";
import { ToneMappingMode, type EffectComposer as Composer } from "postprocessing";
import { EffectComposer, SMAA, ToneMapping } from "@react-three/postprocessing";
import type { RoomGeometry } from "@/store/roomStore";
import type { SunState } from "@/lib/sunPosition";
import { skyIntensity } from "@/lib/skyEnvironment";
import { fitShadowFrustum, type ShadowRoomBounds } from "@/lib/shadowFrustum";
import { windowFills } from "@/lib/windowFill";
import {
  AMBIENT_FILL_COLOR,
  AMBIENT_FILL_INTENSITY,
  SKY_FILL_COLOR,
  SKY_FILL_GROUND_COLOR,
  SKY_FILL_INTENSITY,
  ROOM_LIGHT_GAIN,
  WALL_SHAPE_FILL_INTENSITY,
  skyFillDaylight,
} from "@/lib/roomLightRig";
import { SafeEnvironment } from "@/components/studio/SafeEnvironment";
import { MOONRISE_HDRI } from "@/lib/hdri";
import { MOONRISE_ENVIRONMENT_INTENSITY } from "@/lib/moonriseSky";

/** User-supplied HDRI (8K EXR downsized to 2048x1024 .hdr) used as the
 *  studio's sky + image-based lighting. Regenerate from a new source with
 *  Blender (load EXR, image.scale(2048,1024), save as .hdr) into public/hdri/. */
const STUDIO_HDRI = "/hdri/urban_street_04_2k.hdr";

/**
 * Scene-wide environment: postprocessing, reflections and the sun/ambient light
 * rig. Split out of ThreeDPage.tsx — see that file's header comment for the
 * full picture.
 */

// Keep the view independent of screen-space occlusion. At grazing angles
// that pass can project long dark bands across a flat ceiling while orbiting.
// The sun and the floor contact pass still provide geometry-based shadows.
export function RealismEffects({ enabled }: { enabled: boolean }) {
  const composer = useRef<Composer>(null);
  const store = useStore();
  // EffectComposer watches CSS size only. Follow drawing-buffer changes
  // without re-creating its passes each time a touch gesture starts or stops.
  useLayoutEffect(() => store.subscribe(({ viewport, size }, prev) => {
    if (viewport.dpr !== prev.viewport.dpr) composer.current?.setSize(size.width, size.height);
  }), [store]);
  // The child reinstalls its passes on updates, which can recreate the depth targets.
  useLayoutEffect(() => separateComposerDepth(composer.current));
  if (!enabled) return null;
  return (
    <EffectComposer ref={composer} multisampling={0}>
      <SMAA />
      {/* EffectComposer disables the renderer's tone mapping. Match the direct canvas pass. */}
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
    </EffectComposer>
  );
}


/**
 * Installs the chosen HDRI as both the view out of the window (background) and
 * the room's image-based lighting, via the crash-safe SafeEnvironment wrapper
 * (error boundary + Suspense + drei <Environment>).
 *
 * The environment intensity still tracks the sun's daylight curve, so
 * reflections dim at night alongside the analytic light rig below.
 */
export function BrandedSky({ sun }: { sun: SunState }) {
  return <SafeEnvironment files={STUDIO_HDRI} background intensity={skyIntensity(sun)} />
}


// Keep the calibrated moonrise HDR and its sun alignment for lighting and
// reflections only. The matte backdrop is independent of the HDR load.
export const MOON_TURN_Y = Math.PI

export function MoonriseSky() {
  return <SafeEnvironment
    files={MOONRISE_HDRI}
    background={false}
    intensity={MOONRISE_ENVIRONMENT_INTENSITY}
    environmentRotation={[0, MOON_TURN_Y, 0]}
  />
}


// ─── Lighting ─────────────────────────────────────────────────────────────────

/**
 * The sun, as the user specified it: intensity 1.0, size 15.
 *
 * Settled at 1.0 on 2026-10-07, between the 0.5 first asked for and the 1.5
 * that followed it. The swing was about how much daylight the room has left:
 * the white backdrop that used to fill it with light is now a night sky
 * contributing almost none by design (see lib/moonriseSky.ts), so this is very
 * nearly the only daylight there is, and it is also no longer the whole story
 * — the sun is pinned to the sky's own light source at 13.8 degrees (see
 * lib/skyPinnedSun.ts), which is a low, raking beam the air takes a large bite
 * out of before it ever reaches the floor.
 *
 * The intensity is a PEAK — the beam thins as it crosses more air through the
 * day and goes out at night, so this is the strength at its highest, not a
 * number the sun is pinned to.
 *
 * The size is the sun's apparent width in the sky, which is the whole reason a
 * shadow's edge is soft rather than a cut line: a bigger disc spreads the
 * penumbra. three's directional light has no disc, so size lands on the shadow
 * blur, which is the same picture from the other end.
 */
export const SUN_INTENSITY = 1.0
export const SUN_SIZE = 15


export function SceneLighting({
  width, depth, height, geometry, highQuality, sun, gain = ROOM_LIGHT_GAIN, shadowNeighbours, shadowOffset,
}: {
  width: number; depth: number; height: number; highQuality: boolean
  geometry: RoomGeometry
  /**
   * Where the sun actually stands, from `sunPosition`. Omit it and the light
   * falls back to the fixed studio key — which is what the elektr preview and
   * the walkthrough still want, since neither offers a clock to set.
   */
  sun?: SunState
  shadowNeighbours?: readonly ShadowRoomBounds[]
  shadowOffset?: Readonly<{ x: number; z: number }>
  gain?: number
}) {
  // No layer juggling here on purpose. Enabling a layer on `shadow.camera`
  // looks like it should let the shadow map see objects the view camera hides,
  // and does nothing at all: three culls shadow casters against the *view*
  // camera's layers (WebGLShadowMap's renderObject tests
  // `object.layers.test(camera.layers)` with the camera it was handed, which is
  // the one you are looking through). Hiding a caster is done at the material
  // instead — see the ceiling in RoomScene.

  const mapSize = highQuality ? 2048 : 1024

  // Far enough out that a low sun still clears the room instead of standing
  // inside its own shadow frustum.
  const dist = Math.max(width, depth, height) * 1.6 + 4
  const position: [number, number, number] = sun
    ? [sun.direction[0] * dist, sun.direction[1] * dist, sun.direction[2] * dist]
    : [width * 0.3, height * 1.8, depth * 0.3]

  // Fit the shadow frustum to the room as the sun actually sees it.
  //
  // These bounds are in the LIGHT's view space, not the world's, so a fixed box
  // around the plan is only ever right for a sun straight overhead. As the sun
  // drops, the room's silhouette from up there grows tall and slides sideways,
  // and whatever falls outside the frustum samples as having no occluder at
  // all — which is how a closed ceiling ended up with a hard-edged wedge of
  // sunlight lying across the walls beneath it.
  //
  const shadowBox = fitShadowFrustum(position, width, height, depth, geometry, shadowNeighbours, shadowOffset)

  // Sky bounce follows the sun down. Without this the room keeps a full midday
  // fill under an orange dusk key, which reads as a colour bug rather than as
  // evening. The floor keeps a night/late-hour room legible while editing —
  // raised from 0.18 after users reported walls reading as unreadably dark
  // at hours like 23:20 while actively painting in Bo'yoq/Oboi.
  // The numbers live in lib/roomLightRig, and so does the one gain all three lights here wear
  // (ROOM_LIGHT_GAIN): it puts a diffuse surface on screen at its own colour, and being the same
  // for the sun and both fills it leaves every ratio between them — the room's shading — as it was.
  const daylight = sun ? skyFillDaylight(sun.altitude) : 1
  // A shared scene has only one light rig: never steer an entire flat
  // towards a window in whichever room happens to be selected.
  const dayRoom = shadowNeighbours?.length || sun?.isUp === false ? null : geometry
  const fills = useMemo(() => windowFills(dayRoom, width * depth), [dayRoom, width, depth])

  return (
    <>
      {/* Warm low-angle directional "sun" for form-shading and realistic shadows */}
      <directionalLight
        color={sun ? sun.color : "#FFF3DE"}
        intensity={(sun ? sun.intensity : SUN_INTENSITY) * gain}
        position={shadowBox.lightPosition}
        // A set sun contributes nothing, so its shadow map is pure cost.
        castShadow={sun ? sun.isUp : true}
        shadow-mapSize={[mapSize, mapSize]}
        shadow-camera-left={-shadowBox.hw}
        shadow-camera-right={shadowBox.hw}
        shadow-camera-top={shadowBox.hh}
        shadow-camera-bottom={-shadowBox.hh}
        shadow-camera-near={shadowBox.near}
        shadow-camera-far={shadowBox.far}
        onUpdate={(light) => light.shadow.camera.updateProjectionMatrix()}
        // Small on purpose. The 2 cm normalBias these used to be was sized to
        // hide acne on zero-thickness walls, and pushed samples clean through
        // them at corners — the leak itself. The ShadowShell is 12 cm thick,
        // so a 1 cm offset lands well inside it and there is nothing to hide.
        shadow-bias={-0.0002}
        shadow-normalBias={0.01}
        // The sun's size, as a penumbra — see SUN_SIZE.
        shadow-radius={SUN_SIZE}
      />
      {/* Cool sky-bounce fill light — scaled by daylight for time-of-day mood,
          on top of the flat floor below (so evening still looks like evening,
          it just never goes unreadable) */}
      <hemisphereLight color={SKY_FILL_COLOR} groundColor={SKY_FILL_GROUND_COLOR} intensity={SKY_FILL_INTENSITY * daylight * gain} />
      {/* Flat visibility floor, deliberately NOT scaled by daylight/sun angle:
          a wall facing away from the single directional "sun" used to fall
          back on 0.18*daylight alone and could read as near-black, which
          looked like a broken material rather than "just unlit". Selection
          is communicated by the emissive highlight on the wall itself (see
          isSelected below), not by dimming everything that isn't selected —
          so this can stay generous without fighting that signal.
          ACES tone mapping compresses shadows/midtones hard enough that
          0.42, then 0.62, both measured (via canvas.getImageData, not just
          eyeballing a screenshot) as barely different — RGB ~54/255 on the
          unlit plaster wall at 23:xx, well below "clearly legible". 1.0 is
          the value that actually moved that reading into a readable range.
          (History: that was under ACES. Since 2026-12-18 the screen is Neutral
          and the whole rig wears ROOM_LIGHT_GAIN — see lib/roomLightRig.) */}
      <ambientLight color={AMBIENT_FILL_COLOR} intensity={AMBIENT_FILL_INTENSITY * gain} />
      {fills.map(({ position, strength }, index) => (
        <directionalLight key={index} color="#FFFFFF" position={position} intensity={strength * WALL_SHAPE_FILL_INTENSITY * gain} />
      ))}
    </>
  );
}
