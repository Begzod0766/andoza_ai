# ThreeDCanvasScene: moving and resizing rooms (PR 4 of 7) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring `ThreeDCanvasScene.tsx` from 1501 lines to about 900 by moving the "move rooms" mode (sliding, resizing, its camera and its 3D controls) into its own files, with no change in behaviour.

**Architecture:** Same method as PRs 2 and 3: code and comments move verbatim into files in `frontend/src/pages/studio/three-d/`, and the scene calls them where the code stood. Two hooks hold the mode's state and saving, one hook its camera, one component draws its controls inside the Canvas.

**Tech Stack:** React 18, TypeScript, react-three-fiber, zustand, react-query, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-code-size-and-studio-split-design.md`, part 3. Find code by name: line numbers below are from the merge of PR #675.

## Global Constraints

- Move code, do not rewrite it. Comments move with it. Bugs found on the way are reported, not fixed here.
- Effects run in the same order, with the same dependency lists and the same eslint comments. No new store, subscription, `memo`, `useMemo` or `useCallback`.
- Values that are read through a ref today (`slideLiveRef`, `resizeLiveRef`, `dragStartRef`, `flatBoxesRef`, `cameraRef`, `beforeMoveRef`) stay refs: a finger can lift before the next render.
- Nothing that calls `useThree` or `useFrame` runs outside the Canvas. The new hooks are called by the scene, outside it; the new component is mounted inside it, in the same place in the `Suspense`.
- What is mounted, when, and in which order does not change.
- `ThreeDCanvasScene`'s props and exports do not change.
- Existing tests pass unedited, except a path in a test that reads a source file as text. New files are at most 800 lines.
- Never write to prod. Do not merge.

## Review Focus

1. A fast drag whose finger lifts before the next render still saves the last position.
2. Moving the open room saves it through the store and shifts camera and target with it; moving a neighbour calls `updateRoom` with `expected_updated_at`, and a refusal refetches the list.
3. Growing a room into a neighbour asks first. «No» saves nothing. If a neighbour's save is refused, the room itself is not resized and the error toast shows.
4. The lock turns the mode off; another room or leaving the mode clears the selection and a half-done resize.
5. The mode opens top-down on the whole flat; «Tayyor» brings the focus and the camera back, unless a newer framing request came in between.

No component test covers the mode today, only its maths in `lib/__tests__`. Write these five against `ThreeDCanvasScene` itself (a pass-through `Canvas`, and `RoomSlide`'s parts mocked so their props can be called), and see them pass on the old code before moving anything.

---

### Task 1: Tests on the old code

**Files:** Create `three-d/__tests__/moveRooms.test.tsx`.

- Cover Review Focus 1 to 5: a flat of two rectangles side by side, and once an L-shaped room resized by a wall (`e0`-style handle keys).
- Assert on the saved data: the body given to `updateRoom`, the store's `layoutPos` and geometry, and how many times `onSaveRoom` ran.
- [ ] Write, run `npx vitest run src/pages/studio/three-d/__tests__/moveRooms.test.tsx`, expect PASS on the old code, commit.

### Task 2: Sliding

**Files:** Create `three-d/useMoveRooms.ts`. Modify `ThreeDCanvasScene.tsx`.

- Moves, from «Moving rooms» to «Resizing the selected room»: `DOOR_TRIM_M`, `moveMode`, `resizeTool`, `slidingId`, `slideLive` with its refs, `locked`, the three effects, `selBox`, `liveBox`, `moveSlide`, `chipShift`, `moveDoors`, `wallThicknessM`, `persistMove`, `commitTo`, and `placeAt`.
- Takes `{ room, geometry, aptRooms, siblingsPlaced, flatBoxes, activeLayoutPos, W, D, cameraRef, controlsRef, onSaveRoom }`. Returns what the scene, Task 3 and Task 4 read. Exports `CutExtras`.
- Stays in the scene: `glFailedAt`, `cameraRef`, `pinchingRef`, `activeShadowOffset` and `shadowNeighbours`.
- [ ] Move, run `npx tsc --noEmit` and `npx vitest run src/pages/studio src/features/studio`, commit.

### Task 3: Resizing

**Files:** Create `three-d/useResizeRoom.ts`. Modify `ThreeDCanvasScene.tsx`.

- Called right after `useMoveRooms`, so its one effect still runs fourth. Moves everything from «Resizing the selected room» to `wallHandles`, with `BLOCKED_SAYS`, `blockedSays`, `RoomCut` and `ResizeLive` (exported).
- Takes the same room data, `H`, and from Task 2 `selBox`, `liveBox`, `slidingId`, `moveMode`, `persistMove`.
- [ ] Move, same checks, commit.

### Task 4: The mode's controls in the 3D

**Files:** Create `three-d/MoveRoomsLayer.tsx`. Modify `ThreeDCanvasScene.tsx`.

- The three blocks after `CameraRefBridge`: `RoomMoveInput` with its handlers, the resize ghosts and handles, the arrows with the door dimensions and the gap field. Same conditions, same order, in a fragment.
- Props are the two hooks' results, `flatBoxes` and `H`. No state, no hooks.
- [ ] Move, same checks, commit.

### Task 5: The mode's camera, and the Canvas helpers

**Files:** Create `three-d/useMoveModeCamera.ts`, `three-d/canvasProbes.tsx`. Modify `ThreeDCanvasScene.tsx`, `three-d/constants.ts`.

- `useMoveModeCamera` is called right after `useCameraGoal` and moves `Pose`, `moveStart`, `returnCam`, `beforeMoveRef`, their effect, `boxCount`, `moveCam`, `returnLive` and `cameraGoal`. It returns `cameraGoal`.
- `canvasProbes.tsx` holds `OrbitZoomLimit`, `ViewAspect` and `FirstFrame`. `CAMERA_FOV` moves to `constants.ts` with its comment.
- [ ] Move, same checks, commit.

### Task 6: Prove nothing changed

- [ ] `python3 scripts/check_file_size.py --update`. Expected: about 900. If it stays above, do not split whole logic to reach the number; say why in the PR. Commit the baseline.
- [ ] `npx tsc --noEmit`, `npm run build`, `npx vitest run`, Playwright e2e. Restore tracked build files if they changed.
- [ ] Compare master and branch at 375 px with the script kept from PR 3 (`three-d-page-parts-shots/compare.spec.ts`): its scenes, plus the mode in a flat of two rooms and one with an L-shaped room. Slide a room by its arrow, type a gap, resize by a wall, resize into the neighbour with «Yes» and with «No», turn the lock on in the mode, «Tayyor». Compare the saved request bodies and the console, not only the pictures.
- [ ] A scene that differs is repeated five times on both builds before it is called a difference or noise.
- [ ] Push, open the PR, wait for green backend, frontend and e2e.
