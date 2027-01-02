import { useAppThemeAttribute } from "@/hooks/useAppThemeAttribute";
import { defaultRoomName } from "@/lib/defaultNames";
import { StudioBasisSupport } from "@/components/studio/StudioBasisSupport";
import { Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { MultiTouchPan } from "@/pages/studio/three-d/MultiTouchPan";
import * as THREE from "three";
import { STUDIO_TONE_MAPPING, STUDIO_TONE_MAPPING_EXPOSURE } from "@/lib/studioToneMapping";
import { useQuery } from "@tanstack/react-query";
import { getPublicRoom, listAllCatalogFurniture } from "@/lib/api";
import { roomExtents } from "@/lib/roomDims";
import { roomFogRange } from "@/lib/orbitZoom";
import { overviewFraming } from "@/pages/studio/three-d/overviewFraming";
import { enterSharedRoom, needsSharedCatalog, sharedModels } from "./sharedRoomSession";
import type { Room, PublicRoom } from "@/lib/api";
import { useRoomStore } from "@/store/roomStore";
// Reused verbatim from the studio's 3D view — added there specifically to be
// reusable outside the editor. Do not reimplement any of this here.
import { MoonriseSky } from "@/pages/studio/three-d/SceneEnvironment";
import { STUDIO_DAYLIGHT_GAIN } from "@/lib/roomLightRig";
import { StudioBackdrop, studioFog } from "@/pages/studio/three-d/StudioBackdrop";
import { useThemeStore } from "@/store/themeStore";
import { RoomScene, SceneLighting, PlacedLights } from "@/pages/studio/ThreeDPage";
import { Washers3D } from "@/pages/studio/three-d/Washers3D";
import { TowelRails3D } from "@/pages/studio/three-d/TowelRails3D";
import { Radiators3D } from "@/pages/studio/three-d/Radiators3D";
import { Backsplashes3D } from "@/pages/studio/three-d/Backsplashes3D";
import { VentFan3D } from "@/pages/studio/three-d/VentFan3D";
import { BathroomBoxes3D } from "@/pages/studio/three-d/BathroomBoxes3D";
import { ShowerScreens3D } from "@/pages/studio/three-d/ShowerScreens3D";
import { FloorDrains3D } from "@/pages/studio/three-d/FloorDrains3D";
import { OpeningLeaves } from "@/components/studio/DoorLeaves";
import { DraggableElectricalModels } from "@/pages/studio/three-d/ElectricalComponents";
import { useWallsBehindCamera } from "@/pages/studio/three-d/useWallsBehindCamera";
import { FurnitureItem } from "@/features/studio/StudioFurniture";
import { ModelErrorBoundary } from "@/features/studio/ModelErrorBoundary";
import { dayOfYear } from "@/lib/sunPosition";
import { sharedRoomSun } from "./sharedRoomSun";
import { Link2Off, Loader2 } from "lucide-react";
import { effectiveRoomType } from "@/lib/roomType";
import { RoomTypeBadge } from "@/components/studio/RoomTypeBadge";
import { IconBubble, Panel } from "@/components/ui/Panel";

// Frame the whole design on portrait screens as well as on desktop.
function SharedCamera({ W, D, H }: { W: number; D: number; H: number }) {
  const camera = useThree(s => s.camera);
  const aspect = useThree(s => s.size.width / Math.max(1, s.size.height));
  const height = useThree(s => s.size.height);
  const { position, target } = useMemo(
    () => overviewFraming(W, D, H, aspect, height, "shared"),
    [W, D, H, aspect, height],
  );
  const [near, far] = roomFogRange({ W, D, H }, 45, aspect, false);
  useLayoutEffect(() => {
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.far = Math.max(60, far * 2);
    camera.updateProjectionMatrix();
  }, [camera, position, target, far]);
  const theme = useThemeStore(s => s.theme);
  return (
    <>
      <fog attach="fog" args={[studioFog(theme), near, far]} />
      <OrbitControls
        makeDefault
        target={target}
        enableDamping
        dampingFactor={0.08}
        enablePan
        screenSpacePanning
        zoomToCursor
        minDistance={0.5}
        maxDistance={Math.max(W, D, H) * 8 + 6}
        maxPolarAngle={Math.PI * 0.49}
        // Same touch gestures the studio uses: one finger turns, two
        // pinch-zoom and drag, three drag.
        touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
      />
    </>
  );
}

// Use the same cutaway as the studio. Doors and wall-mounted fixtures
// disappear with the wall facing away from the camera. No selection or drag.
function SharedShell({ room, highQuality }: { room: Room; highQuality: boolean }) {
  const geometry = useRoomStore(s => s.geometry);
  const designState = useRoomStore(s => s.designState);
  const { length: W, width: D } = room;
  const hidden = useWallsBehindCamera(geometry, W, D);
  const controlsRef = useRef(null);
  const opening = { geometry, wallWidth: W, wallDepth: D, hiddenWalls: hidden, interactive: false };
  return (
    <>
      <RoomScene room={room} geometry={geometry} topView={false} designState={designState}
        showContactShadows composerActive={false} highQuality={highQuality} lightsOn
        cutaway="off" hiddenAttachments={hidden} />
      <OpeningLeaves kind="door" {...opening} />
      <OpeningLeaves kind="window" {...opening} />
      <DraggableElectricalModels readOnly W={W} D={D} controlsRef={controlsRef} hiddenWalls={hidden} />
      <Washers3D controlsRef={controlsRef} />
      <TowelRails3D controlsRef={controlsRef} hiddenWalls={hidden} />
      <Radiators3D hiddenWalls={hidden} />
      <Backsplashes3D hiddenWalls={hidden} />
      <VentFan3D hiddenWalls={hidden} />
      <BathroomBoxes3D hiddenWalls={hidden} />
      <ShowerScreens3D />
      <FloorDrains3D />
    </>
  );
}

function CenteredMessage({ title, subtitle, loading = false }: { title: string; subtitle?: string; loading?: boolean }) {
  return (
    <div className="min-h-[100dvh] bg-paper flex items-center justify-center p-5">
      <Panel className="flex w-full max-w-sm flex-col items-center gap-3 p-8 text-center">
        <IconBubble tone={loading ? "blue" : "orange"} className="h-14 w-14">
          {loading ? <Loader2 size={24} className="animate-spin" aria-hidden="true" /> : <Link2Off size={24} aria-hidden="true" />}
        </IconBubble>
        <h1 className="text-lg font-extrabold text-ink">{title}</h1>
        {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
      </Panel>
    </div>
  );
}

export default function SharedRoomPage() {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();
  const [hydrated, setHydrated] = useState<PublicRoom>();
  const [failedModel, setFailedModel] = useState(false);

  // This page is outside AppShell, which is what normally applies the theme.
  useAppThemeAttribute();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["public-room", token],
    queryFn: () => getPublicRoom(token!),
    enabled: !!token,
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });

  const needsCatalog = !!data && !isError && needsSharedCatalog(data);
  const catalog = useQuery({
    queryKey: ["catalog-furniture", "all"],
    queryFn: () => listAllCatalogFurniture({ has_model: true }),
    enabled: needsCatalog,
    staleTime: 60_000,
    retry: 1,
  });
  const waitingForCatalog = needsCatalog && catalog.isPending && !catalog.isPaused;
  const rows = catalog.data;
  const models = useMemo(() => data ? sharedModels(data, rows ?? []) : [], [data, rows]);
  useLayoutEffect(() => {
    if (!data || isError || waitingForCatalog) return;
    const restore = enterSharedRoom(data, rows ?? []);
    setHydrated(data);
    setFailedModel(false);
    return restore;
  }, [data, isError, rows, waitingForCatalog]);

  const geometry = useRoomStore((s) => s.geometry);
  const designState = useRoomStore((s) => s.designState);
  const highQuality3d = useRoomStore((s) => s.highQuality3d);
  const roomName = useRoomStore((s) => s.name);
  const ceilingHeight = useRoomStore((s) => s.ceilingHeight);

  // Fixed midday sun at the Studio's strength — there is no time-of-day slider on a read-only page,
  // and the Studio saves no time or lamp state with a room (see sharedRoomSun).
  const today = useMemo(() => dayOfYear(new Date()), []);
  const sun = useMemo(
    () => sharedRoomSun(designState, today),
    [today, designState],
  );

  // Synthetic Room for RoomScene — mirrors StudioPage's localRoom memo (only
  // .length/.width/.ceiling_height are actually read by RoomScene).
  const room = useMemo<Room>(() => {
    const { W, D } = roomExtents(geometry);
    return {
      id: "shared",
      apartment_id: "shared",
      name: roomName || defaultRoomName(),
      room_type: effectiveRoomType(data?.room_type ?? null, roomName) ?? null,
      area: 0,
      ceiling_height: ceilingHeight / 1000,
      width: D,
      length: W,
      num_doors: 0,
      num_windows: 0,
      has_balcony: false,
      renovation_level: "orta",
      design_state: {},
      created_at: new Date().toISOString(),
    };
  }, [geometry, roomName, ceilingHeight, data?.room_type]);

  if (!token || isError) {
    return (
      <CenteredMessage
        title={t("share.notFoundTitle")}
        subtitle={t("share.notFoundSubtitle")}
      />
    );
  }

  if (isLoading || !data || hydrated !== data || waitingForCatalog) {
    return <CenteredMessage title={t("share.loading")} loading />;
  }

  const W = room.length;
  const D = room.width;
  const H = room.ceiling_height;

  return (
    <div className="flex flex-col h-[100dvh] overflow-hidden bg-paper">
      <main className="flex-1 relative overflow-hidden">
        {/* The scene runs edge to edge; the title and credit float over it. */}
        <Panel className="absolute left-3 right-3 top-3 z-10 flex items-center justify-between gap-3 rounded-full px-5 py-2.5 backdrop-blur-xl sm:left-4 sm:right-4 sm:top-4">
          <div className="flex min-w-0 flex-1 items-baseline gap-2">
            <h1 title={room.name} className="min-w-0 truncate text-[16px] font-extrabold text-ink">{room.name}</h1>
            {/* The type, as text only: a visitor cannot change it. */}
            <RoomTypeBadge readOnly className="hidden max-w-[45%] shrink-0 text-[11px] font-semibold text-ink-muted sm:flex" />
          </div>
          <span className="flex shrink-0 items-center gap-2 text-[11px] font-bold text-ink-muted">
            <img src="/icon.svg" alt="" className="h-5 w-5 rounded-md" aria-hidden="true" />
            andoza.ai
          </span>
        </Panel>

        <Canvas
          shadows="soft"
          camera={{ position: [W * 0.9, H * 1.1, D * 1.3], fov: 45, near: 0.1, far: 60 }}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
          gl={{
            antialias: true,
            // The Studio's own pair (lib/studioToneMapping), so a shared room shows the same colours.
            toneMapping: STUDIO_TONE_MAPPING,
            toneMappingExposure: STUDIO_TONE_MAPPING_EXPOSURE,
            outputColorSpace: THREE.SRGBColorSpace,
          }}
          dpr={[1, 2]}
        >
          <StudioBasisSupport />
          <StudioBackdrop />
          <SharedCamera W={W} D={D} H={H} />
          <Suspense fallback={null}>
            <SceneLighting gain={STUDIO_DAYLIGHT_GAIN} width={W} depth={D} height={H} geometry={geometry} highQuality={highQuality3d} sun={sun} />
            <MoonriseSky />
            <SharedShell room={room} highQuality={highQuality3d} />
            {models.map(({ item, url }) => url && (
              <ModelErrorBoundary key={item.id} resetKey={url} fallback={null} onError={() => setFailedModel(true)}>
                <Suspense fallback={null}>
                  <FurnitureItem item={item} />
                </Suspense>
              </ModelErrorBoundary>
            ))}
            <PlacedLights roomW={W} roomD={D} roomH={H} lightsOn highQuality={highQuality3d} />
            <MultiTouchPan />
          </Suspense>
        </Canvas>

        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-3 sm:bottom-4">
          <span className="rounded-full border border-line bg-card/90 px-4 py-1.5 text-[11px] font-semibold text-ink-muted shadow-panel backdrop-blur-xl">
            {data?.hidden_furniture || failedModel || models.some(model => !model.url) ? t("share.partialModels") : t("share.credit")}
          </span>
        </div>
      </main>
    </div>
  );
}
