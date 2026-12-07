# Studio panels as a bottom sheet — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Studio design panel opens as one full-width bottom sheet (the Quvurlar/Jihozlar pattern), and the six recent sections read well at full width on a 375×812 phone.

**Architecture:** `DesignPanelDock` drops the right-half branch and its tap-to-close backdrop; one sheet for every stage, with a fixed header (grab handle + ✕, swipe down closes) and a body that alone scrolls. The cap is 60vh, 50vh for the stages that apply a visible finish. Section polish is local to each section file; Montaj puts the radiator first when there are no electrical points.

**Tech Stack:** React 18 + TS, Tailwind, Zustand (`useRoomStore`), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-07-studio-panels-bottom-sheet-design.md`

## Global Constraints

- Full width, rounded top, ≤ about 60vh, sized to content, own header with close, only the body scrolls, bottom safe-area padding.
- No blocking backdrop on any stage: a tap on the 3D above the sheet still reaches the 3D.
- No native `<select>` inside the sheet.
- No large empty band at the top of the sheet.
- Do not change what panels do, the estimate maths or the rings; do not redesign the plumbing sheet.
- Node at `~/.local/node/bin`; after `tsc -b` delete `frontend/vite.config.js`, `frontend/vite.config.d.ts` and tsbuildinfo files.

## Review Focus

1. Closed sheet must not catch taps while it slides away (QA #380) → `pointer-events-none` when closed, every stage.
2. A swipe that starts in the scrolling body must not close the sheet (it would fight list scrolling) → the swipe listens on the header only.
3. «Isitish» with electrical points present still scrolls the radiator into view → `scrollIntoView` inside the sheet body; existing RadiatorSection focus tests stay green.
4. Montaj with no electrical points and no windows: the radiator block still shows its «add on a wall» button first, the empty note follows in one line.
5. A room with many walls (hand-drawn polygon, W1…W8): radiator wall chips wrap, not overflow.

---

### Task 1: One bottom sheet for every stage

**Files:**
- Modify: `frontend/src/pages/studio/three-d/DesignPanelDock.tsx`
- Test: `frontend/src/pages/studio/three-d/__tests__/designPanelDockSantexnika.test.tsx` → renamed `designPanelDockSheet.test.tsx`

**Interfaces:** Produces `data-testid="design-panel-mobile"` (sheet), `design-panel-scroll` (body), `design-panel-handle` (header, swipe target). Export `sheetCap(phase: PhaseKey): string` returning `'max-h-[50vh]'` for `boyoq | pol | suvoq | shpaklovka`, else `'max-h-[60vh]'`.

- [ ] Tests (it.each over `boyoq, pol, demontaj, montaj, suvoq, shpaklovka, quvurlar, jihozlar, mebel, chiroq`): className contains `w-full`, `bottom-0`, `rounded-t-3xl`, `overflow-hidden`; not `w-1/2`, `translate-x`, `lg:`, `border-l`; no `.fixed.inset-0` element; body has `overflow-y-auto min-h-0 pb-[env(safe-area-inset-bottom)]`; header not inside body. `sheetCap('boyoq') === 'max-h-[50vh]'`, `sheetCap('montaj') === 'max-h-[60vh]'`. Closed → `translate-y-full pointer-events-none`. Swipe: touchStart y=100, touchEnd y=180 on handle → `setShowPanel(false)`; y=100→120 → not called; same 80 px swipe on the body → not called.
- [ ] Run: `npx vitest run src/pages/studio/three-d/__tests__/designPanelDockSheet.test.tsx` → FAIL.
- [ ] Implement: single sheet markup; header row `shrink-0 relative h-11` with a centred 40×4 grab bar and the ✕ right; swipe close at ≥ 60 px downward.
- [ ] Run tests → PASS. Run `phoneBottomBar`, `cameraListRender`, `studioTourWiring` tests → PASS.
- [ ] Commit.

### Task 2: Radiator first, wall chips

**Files:**
- Modify: `frontend/src/components/studio/design-panel/RadiatorSection.tsx`, `MontajSection.tsx`, `frontend/src/components/studio/DesignPanel.tsx`
- Test: `RadiatorSection.test.tsx`, `MontajSection.test.tsx`

**Interfaces:** `RadiatorSection({ first?: boolean })` — `first` drops the top rule/margin. `MontajSection({ compact?: boolean })` — with no points and `compact`, a one-line note (`text-[11px]`, no `py-6`). DesignPanel's montaj: no electricals → `<RadiatorSection first /><MontajSection compact />`; else as today.

- [ ] Tests: wall picker is a `radiogroup` named «Devor» with one `radio` per wall («Devor A»…); clicking «Devor B» moves the radiator (`wallId: "B", positionMm: 1500`); no `combobox` in the section. Montaj compact empty: no `py-6`, text `el_none` present. DesignPanel montaj with no electricals: `radiator-section` precedes the empty note in DOM order.
- [ ] Run → FAIL; implement; run → PASS; commit.

### Task 3: Full-width polish of the other sections

**Files:** `CeilingTargetPanel.tsx` (cornice grid 3→4), `FloorSection.tsx` (floor types as a 2-column grid), `FloorControls.tsx` (pattern/skirting grids 3→4), `SuvoqSection.tsx` (concrete textures 2→4), `DemontajSection.tsx` (wall label and chips on one row when they fit).

- [ ] Existing section tests stay green; tsc clean.
- [ ] Commit.

### Task 4: Screens and PR

- [ ] After shots at 375×812 through the local harness (no API), into `docs/qa/img-2026-12-07-pastki-panel/` (`N-<section>-keyin.jpg`).
- [ ] Full `npx vitest run`; `npx tsc -b` clean (then delete emitted files).
- [ ] PR against master, not merged.

## Builder's calls

1. No backdrop for any stage; ✕ or swipe down on the header closes; taps above reach the 3D.
2. Content-sized, 60vh cap; 50vh for Bo'yoq, Pol, Suvoq, Shpaklovka.
3. Camera nudge: skipped (optional; the 50vh cap keeps the wall's top half in view).
4. Right-half tests replaced by sheet tests.
