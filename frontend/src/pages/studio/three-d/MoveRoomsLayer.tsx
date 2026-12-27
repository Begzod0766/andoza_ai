import i18n from "@/i18n";
import { outlineOf } from "@/lib/clipRoom";
import { gapFieldAcross, moveModeHandles } from "@/lib/moveModeLayout";
import { outwardNormal } from "@/lib/resizePolygon";
import type { Side } from "@/lib/resizeRoom";
import { slideTo, type RoomBox } from "@/lib/slideRoom";
import { formatDecimal } from "@/lib/utils";
import { CutOutline, DoorDimensions, GapField, PolygonGhost, ResizeGhost, ResizeHandles, RoomMoveArrows, RoomMoveInput } from "./RoomSlide";
import { DOOR_TRIM_M, type useMoveRooms } from "./useMoveRooms";
import type { ResizeLive, useResizeRoom } from "./useResizeRoom";

/**
 * The «move rooms» mode inside the Canvas: its drags, the outlines and dots of a resize, and the
 * arrow with its door sizes and gap. Everything it shows and saves is useMoveRooms' and
 * useResizeRoom's. Split out of ThreeDCanvasScene.tsx.
 */
export function MoveRoomsLayer({ moveRooms, resizeRoom, flatBoxes, H }: {
  moveRooms: ReturnType<typeof useMoveRooms>;
  resizeRoom: ReturnType<typeof useResizeRoom>;
  flatBoxes: RoomBox[];
  H: number;
}) {
  const {
    moveMode, resizeTool, setSlidingId, setSlideLive, slideLiveRef, dragStartRef,
    selBox, liveBox, moveSlide, moveDoors, commitTo, placeAt,
  } = moveRooms;
  const {
    selGeometry, selOrigin, selHeight, resizable, polyResizable, polyWorld, wallHandles,
    resizeLive, setResizeLive, resizeLiveRef, edgeOf, resizeWithCuts, polyMove, commitResize, commitPolyResize,
  } = resizeRoom;
  return (
    <>
      {moveMode && (
        <RoomMoveInput
          rooms={flatBoxes.map((b) => (liveBox && b.id === liveBox.id ? liveBox : b))}
          selected={liveBox}
          // One thing to grab at a time (prod QA 2026-12-03: a press meant for the arrow resized
          // the room): «Siljitish» has the arrow only, «O'lcham» the wall dots only.
          axis={resizeTool ? null : moveSlide?.axis ?? null}
          handles={resizeTool ? wallHandles : moveModeHandles(true, wallHandles)}
          phone
          onResize={(key, delta) => {
            if (!selBox || !selGeometry) return;
            let live: ResizeLive | null;
            if (key.startsWith('e')) {
              // Along the wall's own outward normal.
              const edge = Number(key.slice(1));
              const n = outwardNormal(selGeometry, edge);
              live = polyMove(edge, delta * (n.x !== 0 ? n.x : n.z));
            } else {
              const side = key as Side;
              live = resizeWithCuts(side, edgeOf(selBox, side) + delta);
            }
            if (live) { resizeLiveRef.current = live; setResizeLive(live); }
          }}
          onResizeEnd={() => {
            const live = resizeLiveRef.current;
            resizeLiveRef.current = null;
            if (!live) return;
            if (live.poly) void commitPolyResize(live);
            else void commitResize(live.side, live.box, live.cuts);
          }}
          onSelect={(id) => setSlidingId(id)}
          onDrag={(delta) => {
            if (!selBox || !liveBox || !moveSlide) return;
            const start = dragStartRef.current ?? { cx: liveBox.cx, cz: liveBox.cz };
            dragStartRef.current = start;
            const next = slideTo({ ...selBox, ...start }, moveSlide, (moveSlide.axis === 'x' ? start.cx : start.cz) + delta, flatBoxes, {
              keep: moveDoors ? { fixed: moveDoors.theirs, own: moveDoors.ownRel, trimM: DOOR_TRIM_M } : undefined,
            });
            if (next) { slideLiveRef.current = next; setSlideLive(next); }
          }}
          onDragEnd={() => {
            dragStartRef.current = null;
            const to = slideLiveRef.current;
            slideLiveRef.current = null;
            commitTo(to);
          }}
        />
      )}
      {resizeTool && liveBox && (resizable || polyResizable) && (
        resizeLive?.poly && selGeometry
          ? (() => {
            const { edge, move } = resizeLive.poly;
            const pts = polyWorld(move.geometry, { x: selOrigin.x + move.shiftM.dx, z: selOrigin.z + move.shiftM.dz });
            const n = pts.length;
            const labels = [(edge - 1 + n) % n, (edge + 1) % n].map((k) => {
              const [x1, z1] = pts[k], [x2, z2] = pts[(k + 1) % n];
              return { x: (x1 + x2) / 2, z: (z1 + z2) / 2, text: `${formatDecimal(move.geometry.walls[k].length / 1000, 2)} ${i18n.t('common.m')}` };
            });
            return (
              <>
                <PolygonGhost outline={pts} labels={labels} note={resizeLive.blocked} />
                {resizeLive.cuts.map((c) => <CutOutline key={c.id} outline={outlineOf(c.content)} />)}
              </>
            );
          })()
          : resizeLive
          ? (
            <>
              <ResizeGhost box={resizeLive.box} side={resizeLive.side} height={selHeight} note={resizeLive.blocked} />
              {resizeLive.cuts.map((c) => <CutOutline key={c.id} outline={outlineOf(c.content)} />)}
            </>
          )
          : <ResizeHandles points={wallHandles} />
      )}
      {moveMode && !resizeTool && liveBox && moveSlide && !resizeLive && (() => {
        const axis = moveSlide.axis;
        const across = axis === 'x' ? 'z' : 'x';
        const n = moveSlide.neighbour;
        const c = axis === 'x' ? liveBox.cx : liveBox.cz;
        const len = axis === 'x' ? liveBox.w : liveBox.d;
        const mineA = across === 'x' ? liveBox.cx : liveBox.cz;
        const theirsA = across === 'x' ? n.cx : n.cz;
        const myHalf = (across === 'x' ? liveBox.w : liveBox.d) / 2;
        const theirHalf = (across === 'x' ? n.w : n.d) / 2;
        const myEdge = theirsA > mineA ? mineA + myHalf : mineA - myHalf;
        const theirEdge = theirsA > mineA ? theirsA - theirHalf : theirsA + theirHalf;
        const lineAcross = (myEdge + theirEdge) / 2;
        const gapMm = Math.round(Math.abs(theirEdge - myEdge) * 1000);
        const doors = [
          ...(moveDoors?.theirs ?? []),
          ...(moveDoors?.ownRel ?? []).map(([a, b]) => [a + c, b + c] as [number, number]),
        ];
        const mid = (Math.max(c - len / 2, axis === 'x' ? n.cx - n.w / 2 : n.cz - n.d / 2) + Math.min(c + len / 2, axis === 'x' ? n.cx + n.w / 2 : n.cz + n.d / 2)) / 2;
        // Off the shared wall, into the neighbour: clear of the arrow and the room's chip.
        const fieldAcross = gapFieldAcross(lineAcross, theirsA > mineA ? 1 : -1, theirHalf);
        const fieldAt: [number, number, number] = axis === 'x' ? [mid, H + 0.25, fieldAcross] : [fieldAcross, H + 0.25, mid];
        return (
          <>
            <RoomMoveArrows target={liveBox} axis={axis} phone />
            <DoorDimensions axis={axis} lineAcross={lineAcross} room={[c - len / 2, c + len / 2]} doors={doors} />
            <GapField
              position={fieldAt}
              gapMm={gapMm}
              onCommit={(mm) => {
                const lenA = across === 'x' ? liveBox.w : liveBox.d;
                const [n0, n1] = across === 'x' ? [n.cx - n.w / 2, n.cx + n.w / 2] : [n.cz - n.d / 2, n.cz + n.d / 2];
                placeAt(across, theirsA > mineA ? n0 - mm / 1000 - lenA / 2 : n1 + mm / 1000 + lenA / 2);
              }}
            />
          </>
        );
      })()}
    </>
  );
}
