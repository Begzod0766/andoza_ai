# ThreeDPage screen parts (PR 3 of 7) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring `ThreeDPage.tsx` from 1307 lines to about 900 by moving its screen parts and three remaining logic blocks into their own files, with no change in behaviour.

**Architecture:** Same method as PR 2: code and comments move verbatim into files in `frontend/src/pages/studio/three-d/`, and the page calls them where the code stood. New components take props and hold no state of their own.

**Tech Stack:** React 18, TypeScript, zustand, react-query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-code-size-and-studio-split-design.md`, part 3. Find code by name: `ThreeDPage.tsx` at master `7fb450bc7`.

## Global Constraints

- Move code, do not rewrite it. Comments move with it. Bugs found on the way are reported, not fixed here.
- Effects run in the same order; same dependency lists. No new store, subscription, `memo`, `useMemo` or `useCallback`.
- What is mounted, and when, does not change: a part that was hidden with a condition is unmounted by the same condition, and the 3D box stays mounted (`hidden` class) in 2D mode.
- `data-tour`, `data-testid`, `data-tour-hand-*`, class names, DOM order and nesting stay exactly as they are: the guide, the e2e tests and the stacking over the canvas depend on them.
- Existing tests pass unedited, except a path in a test that reads a source file as text. New files are at most 800 lines.
- Never write to prod. Do not merge.

## Review Focus

1. Tap on a neighbouring room: it opens without the view moving, and the tap is replayed on it.
2. Deleting the open room opens another one and does not save the deleted room.
3. In Montaj a wall tap opens the electrical ring; in the guide's furniture step the ring has only «Mebel».
4. A phone with no header slot: the camera, AI and lock buttons stand at the top right of the view.
5. A `?phase=` link and a reload keep the panel's stage, and the 3D opens on the finished room.

For each: name the existing test that covers it, or add one that passes on the old code first.

---

### Task 1: Ring items

**Files:** Create `three-d/ringItems.ts`, `three-d/useRingShopLists.ts`. Modify `ThreeDPage.tsx`.

- `useRingShopLists()` returns `{ wallpapers, shopFloorTiles, shopWallTiles }`: the three queries, called where they stood.
- `ringItems(r, ctx)` returns `RadialItem[]`: the whole `radialItems` callback with `tourRingItems`. `ctx` is one typed object with the values the callback closes over. The page passes `radialItems={(r) => ringItems(r, {...})}`.
- [ ] Cover Review Focus 3, move, run `npx tsc --noEmit` and `npx vitest run src/pages/studio src/features/studio src/components/studio`, commit.

### Task 2: Rooms of the flat

**Files:** Create `three-d/useFlatRoomActions.ts`. Modify `ThreeDPage.tsx`.

- Moves `openRoom`, `handleDeleteSibling`, `handleDeleteActiveRoom` and the inline `onSwitchRoom` body, returned as `switchRoom` with the same parameters. No effects.
- [ ] Cover Review Focus 1 and 2, move, same checks, commit.

### Task 3: Stage of the panel and the 3D

**Files:** Create `three-d/useStudioStage.ts`. Modify `ThreeDPage.tsx`.

- Moves the `?phase=` reading, `activePhase`, the effects that drop the parameter, remember and forget the stage and reset the 3D, `arrivalLink`, `linkPhase`, `useResumedStage`, `pickStage` and `openPhasePanel`. Returns `activePhase`, `setActivePhase`, `viewStage`, `setViewStage`, `pickStage`, `openPhasePanel`.
- [ ] Cover Review Focus 5, move, same checks, commit.

### Task 4: Screen parts

**Files:** Create in `three-d/`: `SceneTopTools.tsx` (the `PhoneTopTools` portal and `CameraBar`, whose shared props are passed once), `PhoneBottomBar.tsx`, `PlanViews.tsx` (the 2D/3D switch and both plan editors), `MebelQuickActions.tsx`, `ExploreBar.tsx` (with `exploreButton`). Create `studioContext.ts` for the `StudioContext` interface. Modify `ThreeDPage.tsx`, which keeps exporting `StudioContext`.

- The page keeps the outer `div`s, the canvas box, `ThreeDCanvasScene` and the sheets.
- [ ] Cover Review Focus 4, move one part at a time, same checks after each, commit each.

### Task 5: Prove nothing changed

- [ ] `python3 scripts/check_file_size.py --update`. Expected: about 900. If it stays above, do not split whole logic to reach the number; say why in the PR. Commit the baseline.
- [ ] `npx tsc --noEmit`, `npm run build`, `npx vitest run`, Playwright e2e. Restore tracked build files if they changed.
- [ ] Compare master and branch at 375 px with the script kept from PR 2, plus: the furniture tab in 2D and 3D, the lights tab in 2D, two rooms with a tap on the neighbour, top and walk view from the render sheet. Compare the saved data and the console too.
- [ ] Push, open the PR, wait for green backend, frontend and e2e.
