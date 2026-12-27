# ThreeDPage state hooks (PR 2 of 7) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move three self-contained parts of `ThreeDPage` into hooks, with no change in behaviour.

**Architecture:** Each hook lives in its own file beside the other hooks in `frontend/src/pages/studio/three-d/` and is called where its code stood. Code and comments move verbatim; `ThreeDPage` destructures the same names it had, so its JSX does not change.

**Tech Stack:** React 18, TypeScript, zustand, react-query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-code-size-and-studio-split-design.md`, part 3.

Line numbers are of `frontend/src/pages/studio/ThreeDPage.tsx` at master `113dd1be3` (1757 lines). If master moved, find the code by name.

## Global Constraints

- Move code, do not rewrite it. Comments move with it. Bugs found on the way are reported, not fixed here.
- `useEffect`/`useLayoutEffect` run in the same order as before. No new store, no new subscription, no new `useMemo`/`useCallback`, same dependency lists.
- Existing tests pass unedited. A new file is at most 800 lines.
- Look, texts and saved data do not change. JSX extraction is PR 3, not this one.
- Never write to prod. Do not merge.

## Review Focus

1. Picking a second window or door style on the same spot restyles that one, and does not add another (`lastStyledWindow`, `lastStyledDoor` survive renders).
2. The guide starts with the view locked: the lock is lifted, and is back on after the guide.
3. Leaving top/walk view gives the lock back only if exploring set it.
4. Switching rooms with the page mounted: placement goes to the new room, with its own height and stages.
5. A saved still's object URL is revoked on close.

For each: name the existing test that covers it, or add one next to the hook. A new test is written against the old code first and must pass there.

---

### Task 1: `useRingPlacement`

**Files:** Create `three-d/useRingPlacement.ts`. Modify `ThreeDPage.tsx`. Test `three-d/__tests__/useRingPlacement.test.tsx`.

**Moves (lines 750–854, 866–870, 920–1059):** `placeElectricalAt`, `placeFixtureAt`, `placedMebel`, `ringMebel`, `lastStyledWindow`, `lastStyledDoor`, `applyWallpaperTo`, `applyWallTileTo`, `applyShopWallTileTo`, `createWindowStyled`, `createDoorStyled`, `placeLightAt`. It holds no effects.

**Interfaces (produces):** `useRingPlacement(deps)` returns every moved function that `ThreeDPage` still uses, under its old name and signature. `deps` is one object with the values the functions close over: `geometry`, `W`, `D`, `H`, `stageRoomKind`, `wallGeom`, `computeOpeningRect`, `addElement`, `updateElement`, `setSelectedWall`, `setActivePhase`, `setViewStage`, `openPhasePanel`, `selectLight`, `selectFurniture`, `selectFixture`, `ringCatalogFurniture`, `ringUserFurniture`. Call it after the last of them is declared.

- [ ] Write the tests: a second style on one spot updates the opening (one element, new `styleId`); a style on another spot adds one; `placeLightAt` at a room corner stays inside the room; the same light at the same spot is selected, not added twice.
- [ ] Move the code, call the hook, run the new tests, `npx tsc --noEmit` and `npx vitest run src/pages/studio src/features/studio src/components/studio`.
- [ ] Commit.

### Task 2: `useStudioCamera` and `useRenderCapture`

**Files:** Create `three-d/useStudioCamera.ts`, `three-d/useRenderCapture.ts`. Modify `ThreeDPage.tsx`.

- `useStudioCamera` (lines 448–454, 456–498): `panorama`, `cameraStation`, `cameraAspect`, `cameraListOpen` and their setters, `enterCamera`, `pickedView`, `pickView`, `resetView`, `snapshotView`, and the effect that shows the finished room. Input: `setPresetVersion`, `setViewStage`. `presetVersion` stays in the page.
- `useRenderCapture` (lines 519–546, 872–918): `explore`, `still`, `walk`, `showRender`, `renderMode` and their setters, `renderFromList`, `savedRenders`, `savedCount`, `savePanorama`, `viewStill`, `saveView`, `closeViewStill`, and the explore lock effect. Input: `room`, `cameraStation`, `setPanorama`, `setCameraStation`, `setCameraListOpen`.
- Call each where its first line stood: the `ai_pin` effect (line 511) must stay between their effects.

- [ ] Move, run the same checks as Task 1, commit.

### Task 3: `useStudioPageTour`

**Files:** Create `three-d/useStudioPageTour.ts`. Modify `ThreeDPage.tsx`.

**Moves (lines 634–711):** the waits (`CATALOG_WAIT_MS`, `onSceneDrawn`), the lock kept for the tour, the `useStudioTourWiring` call, the ring-closing layout effect, the step effect, `usePendingPracticeCleanup`, `lockTourVariant`, `tourHidesFloating`, `tapHintShown`.

- Call it at line 634's place. `endTourCamera` is declared further down, so pass it as `() => endTourCamera()`; passing the value throws before initialisation.
- The layout effect stays a layout effect and both `eslint-disable` comments move with their effects.

- [ ] Move, run the same checks, and also `npx vitest run src/__tests__ src/lib`. Commit.

### Task 4: Prove nothing changed

- [ ] `python3 scripts/check_file_size.py --update`. Expected: `ThreeDPage.tsx` falls to about 1300. Commit the baseline.
- [ ] `npx tsc --noEmit`, `npm run build`, `npx vitest run`, and the Playwright e2e tests. Restore tracked build files if they changed.
- [ ] Studio at 375 px in a browser, on the mocked API (`frontend/e2e/mockApi.ts`) or a local backend, once on master and once on the branch: open a room; wall, floor and ceiling rings; put up a wallpaper; place a window and restyle it; place a light, a socket and a piece of furniture; camera list, 360, a camera station and back; lock and unlock; run the guide. Compare screenshots and the console.
- [ ] Push, open the PR, wait for green backend, frontend and e2e.
