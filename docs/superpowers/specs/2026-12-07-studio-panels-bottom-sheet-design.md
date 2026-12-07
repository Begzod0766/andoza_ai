# Studio: every design panel opens from the bottom (2026-12-07)

## Intent

On the phone, the Studio's design panels open as a right-half slide-in. That is about 187 px on a 375 px screen. The sections added in the last few days look cramped and ugly there: radiator, stretch ceiling, Demontaj, screed and Shpaklovka. The owner's screenshot of the radiator panel shows:

- a large empty space at the top;
- an empty «Elektr nuqtalari yo'q» block above the radiator;
- the OS's oversized native select;
- labels broken over 3–4 lines;
- a blank lower half.

The plumbing stages already open as a full-width sheet from the bottom, and that works well on the phone. The owner chose: **every panel opens from the bottom.**

## Goals

- `DesignPanelDock` opens every stage's panel as one bottom sheet, the way Quvurlar and Jihozlar do today:
  - full width;
  - rounded top;
  - at most about 60vh high, sized to its content;
  - its own header with a close button;
  - only the body scrolls;
  - bottom safe-area padding.

  The 3D stays visible above it.
- The recent sections read well at full width on a 375×812 screen: radiator, stretch ceiling, Demontaj, Pol's screed, Shpaklovka, Suvoq.
- «Isitish» shows the radiator first. The empty electrical block must not come first or take up space; for example, hide or collapse it when the panel is opened for the radiator.
- No native `<select>` inside the sheet. Use the app's own chips or segmented control (e.g. the radiator's wall picker).
- No large empty band at the top of the sheet.

## Non-goals

- Changing what the panels do, their estimate maths or the rings.
- Redesigning the plumbing sheet, which is already right.

## Anti-goals

- The sheet hides the wall or floor being finished so that the user can no longer see a paint or tile apply. If 60vh hides too much for the material pickers, lower their height rather than bring back the side panel.
- The 3D taps behind the sheet break. The plumbing sheet deliberately has no blocking backdrop so pipes can be dragged.

## Approaches

- **A — bottom sheet for everything (chosen by the owner).** One pattern across the whole Studio and full width for forms. The 3D shows above.
- **B — right panel at ~85% width.** Rejected: it covers almost all of the 3D.
- **C — keep the half panel and only polish the contents.** Rejected: 187 px is the root problem.

## Calls left to the builder (stated as proposals)

1. **3D behind the sheet.** No blocking backdrop for any stage, the same as plumbing today. The sheet closes with ✕ or a swipe down. A tap on a wall above it still selects that wall.
2. **Sheet height.** Sized to its content, capped at about 60vh. Pickers may use a lower cap, about 45–50vh, so the wall stays visible.
3. **Camera.** If the selected wall ends up hidden behind the sheet, nudging the camera framing is welcome. It is optional; say if it is skipped.
4. **Tests.** Replace the tests that assert the right-half classes (`w-1/2`, `translate-x`) with bottom-sheet ones.

## Done means

- One PR against master, not merged.
- Before and after screenshots at 375×812 for each of the six sections, in `docs/qa/img-2026-12-07-pastki-panel/`.
- The full frontend suite passes and `tsc` is clean.
