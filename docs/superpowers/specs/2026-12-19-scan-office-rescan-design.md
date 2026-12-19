# Office rescan fixes (room daa356c3, 2026-12-19 14:25 UTC)

The office 24fffda9 scanned again after #601. What #601 fixed held: the TV is not a window and is drawn
once, the radiator sits on wall 1, chairs only, walls 0/2/4 decorative plaster and 5 panel, size, door,
laminate, the 3.01 × 1.35 m table and 13 chairs. Four things did not.
Fixture: `backend/tests/fixtures/room_scan_daa356c3.json` (prod, read-only SELECT; paths and times removed).
Prod log of the finish (`finish_*` events): wall calls `wall_spots [0, 0, 0, 0, 0]`; one ceiling frame
`spots 4, tiered true`; wall 0 gave a monitor and a PC "on a desk".

| # | Seen | Cause | Fix |
|---|---|---|---|
| 1 | A 3.35 × 1.72 m window on wall 1 (sill 1.10, top 2.82 under a 2.85 ceiling, 92 % of the 3.6 m wall), `checks = []` | RoomPlan took the curtain for the window. `window_floor_to_ceiling` only looked at windows from the floor | `opening_checks`: a window off the floor at least 80 % as wide as its wall, or at least 2 m wide with its top within 0.1 m of the ceiling, is kept `unconfirmed` (same code, `hint: "curtain"`, `values.reasons`, `values.window_guess`: ≤ 1.4 m wide, at most half the wall, sill 0.8, top 0.3 under the ceiling). A narrow window up to the ceiling stays (24fffda9: 1.14 m, 0.07 m under it). After the finish, a radiator on that wall sets the guessed sill just above its top (never below 0.8) (`refine_window_guess`); a window whose sill is > 0.35 m above the radiator under it, and that no check names yet, gets its own check (`window_sill_checks`, stage finish). Studio: the card says «deraza 3.4×1.7 m — parda bo'lishi mumkin»; «Parda» keeps the guessed window behind the curtain, centred where it was (a floor-to-ceiling curtain is still taken away) |
| 2 | `ceiling.tiered = true` (a flat stretch ceiling with a thin dark cornice) | The surfaces prompt described a tier as "a lowered box … with a cornice (moulding) at its edges", so a cornice alone read as one | Prompt: a tier has its own vertical face (≥ ~10 cm); a flat ceiling with a thin cornice or moulding is one level. New required `ceiling.step_cm`; a «tiered» answer with a step under 5 cm is one level. Not kept: `step_cm` |
| 3 | `lights.spots = 4` (9+ there) | Only one ceiling frame; the wall frames show no ceiling (all 0) | The ceiling call also says whether the spots form a grid over the whole ceiling (`spot_grid`) and their spacing (`spot_spacing_m`). From ≥ 3 seen in a grid, the room has `floor area / spacing²`, the spacing kept to 1.3–2.5 m (gpt-4o-mini gave 1.0 and 1.5 m for this office), never fewer than seen. This office: 24.7 m²: 1.5 m → 11, 1.0 m (kept to 1.3) → 15 |
| 4 | Two plain desks along wall 0 with a monitor and a PC | They were placed 0.4 m off wall 0; the conference table's edge is 1.06 m further, past `NEAR_ROW_M` (0.8) | Desk items with no row that near go onto the nearest **meeting table** (≥ 1.0 m deep) within 2.0 m, counted as seen (not filled a monitor a chair). A classroom's 0.7 m desk rows are as near (1.08 m) to the wall desks RoomPlan missed, so they keep the drawn desk |

Vision check (gpt-4o-mini, as prod; 7 paid calls): the old surfaces prompt on crops of the owner's photos
said `tiered false` twice (prod's own up-frame is not kept, so the regression did not reproduce); the new
one `tiered false, step_cm 0`, `spot_grid true`, spacing 1.5 and 1.0 m. Wall calls on single-wall crops
(3): no ceiling step, spots along the wall 0 on all — the per-wall counting idea was dropped.

Not done / not verified: the spot estimate depends on the model's spacing guess; more ceiling frames from
the phone (native) would count them directly. The stored room daa356c3 is not recomputed: the fixes apply
to the next scan.
