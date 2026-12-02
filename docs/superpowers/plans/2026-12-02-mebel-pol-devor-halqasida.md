# Mebel pol va devor halqalarida — reja

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native, bitta sessiya). Qadamlar `- [ ]`.

**Goal:** Pol halqasida «Mebel» (`pol` mebel bosilgan nuqtaga yoki eng yaqin devorga), devor halqasida «Mebel» (`devor` mebel bosilgan nuqtaga osiladi), burchakdagi Mebeldan `devor` mebel tanlangan devorga 150 sm da osiladi.

**Architecture:** Toza geometriya `lib/furnitureMount.ts` da (devor ramkasi `wallWalk`, osish balandligi, osma solid, bo'sh joy qidirish, polga nuqtadan joylash). Store'ni o'qiydigan qism `features/studio/placeAt.ts` (`floorSpotAt`, `hangSpot`). Halqa tugmalari `pages/studio/three-d/mebelRing.tsx` da quriladi, `buildRadialItems` ularni `deps.mebel` orqali oladi. Osilgan holat `PlacedFurniture.wallId` + `elevationMm` (mebel **pastki chetining** poldan balandligi, mm).

**Tech Stack:** React, R3F, zustand, vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-mebel-pol-devor-halqasida-design.md` (PR #434), «Quruvchi tekshiruvidan keyingi qarorlar» bilan.

## Global Constraints

- Osilganmi — faqat `item.wallId` va `item.elevationMm` hal qiladi; katalog `placement` faqat qo'shish paytida o'qiladi. Eski xonalar migratsiyasiz, joyida qoladi.
- Burchakdan osma: tanlangan devor, bo'lmasa birinchi bo'sh devor; o'rtasi 1500 mm; shift/poldan chiqsa ichkariga.
- Devor halqasidan osma: bosilgan nuqta balandligi = mebel o'rtasi; shift/poldan chiqsa ichkariga.
- Osma to'qnashuv 3D: `lib/wallItemClash.ts` `clashingPieces`. To'siqlar: deraza, eshik, rozetka/elektr, sochiq quritgich, oshxona garnituri (`kitchen_set`), boshqa osma mebel. Polda turgan boshqa mebel to'siq emas.
- Pol halqasi: `mebel` `parket`/`kafel` dan keyin, `skirting` dan oldin. Devor halqasi: `mebel` `elektr` dan keyin. Bo'sh bo'lsa tugma yo'q.
- Halqa ichi: o'z xonasining modellari → «Boshqa xonalar» → «Yuklanganlar». Turi noma'lum xona: xonalar guruhi (burchakdagidek) + «Yuklanganlar».
- Chiroq (`lampa`) va santexnika rollari Mebeldan chiqariladi (#423, #425). `shift` mebel halqalarda yo'q.
- Pol bosilganda: `WALL_ROLES` (sofa, bed, wardrobe, shelf, tv_unit, desk, nightstand) eng yaqin devorga orqasi bilan, devor bo'ylab bosilgan joyda; `kitchen_set` — `freeFurnitureSpotMm` o'zgarishsiz; qolganlari aynan nuqtada, eng yaqin devorga to'g'ri burilgan. To'qnashuvda eng yaqin bo'sh joy, topilmasa `freeFurnitureSpotMm`.

## Review Focus

1. Osma mebel sudralganda devordan ajralmasligi — drag devor tekisligida (along + balandlik), test: `hungDragPose`.
2. Polda turgan mebel sudralganda osma mebel to'siq bo'lmasligi (tumba oyna ostiga) — `obstaclesFor` osmani tashlaydi; `freeFurnitureSpotMm` ham.
3. Xona shifti mebeldan past — `hangElevationMm` 0 ga tushadi, manfiy emas.
4. Devor mebeldan qisqa — markazga qo'yiladi, `null` emas.
5. Eski saqlangan `devor` mebel (wallId yo'q) — polda chiziladi, `isHung` false.

---

### Task 1: `lib/furnitureMount.ts` — osish geometriyasi
**Files:** Create `frontend/src/lib/furnitureMount.ts`, test `frontend/src/lib/furnitureMount.test.ts`.
**Produces:**
- `HANG_CENTRE_MM = 1500`
- `isHung(f: Pick<PlacedFurniture,'wallId'|'elevationMm'>): boolean`
- `hangElevationMm(centreMm, heightMm, ceilingMm): number` — pastki chet, `[0, ceiling-h]` ga qisiladi.
- `hungPose(geometry, wallId, alongMm, size:{w,d}): {x,y,rotation,alongMm}|null` — store mm, orqasi devorda, along `[w/2, L-w/2]` ga qisiladi (devor qisqa bo'lsa L/2).
- `nearestWallAlong(geometry, p:{x,z}): {wallId, alongMm, distM}|null` (metr world).
- `hungSolid(pose, size:{w,d,h}, elevationMm): Solid`
- `freeHangAlongMm(geometry, wallId, alongMm, size, elevationMm, obstacles: Solid[]): number|null` — 0, ±50, ±100… mm qadam, `clashingPieces` bilan.
- `wallObstacleSolids(geometry, wallId, {electrical, rails, others: Solid[]}): Solid[]` — deraza/eshik (element `position`/`width`/`sill`/`height`), elektr, rails (`railSolid`).
- `hungDragPose(geometry, wallId, hit:{x,y,z}, size, ceilingMm)` → `{x,y,rotation,elevationMm}`.
Tests: balandlik qisilishi (1500 markaz, 600 h → 1200; past shift → 0; tepaga chiqsa → ceiling-h); poza orqasi devorga tegadi (A devor: z = -D/2 + d/2, rotation 0); qisqa devor; nearest wall; to'qnashuvda surish (rozetka ustiga → yon tomonga), polda turgan to'siq hisobga olinmaydi (y oralig'i kesishmaydi).

### Task 2: `floorSpotAtMm` — pol nuqtasiga joylash
**Files:** `lib/furnitureMount.ts` (+test).
**Produces:** `floorSpotAtMm(geometry, placed: PlacedBox[], size:{w,d}, role, pointM:{x,z}, keepClear?: Rect[]): {x,y,rotation}|null` — `kitchen_set` uchun `null` (chaqiruvchi `freeFurnitureSpotMm` ga o'tadi); wall role → eng yaqin devor, along = proyeksiya; erkin → nuqtada, rotation = eng yaqin devor normali. Band/xonadan tashqari bo'lsa: devor bo'ylab ±0.1 m qadam (wall role) yoki nuqta atrofida halqa qidiruv (erkin); topilmasa `null`.
Tests: kravat devordan 0.4 m bosilganda orqasi o'sha devorga; stul nuqtada; band joyda siljiydi; osma (`hung`) PlacedBox to'siq emas.

### Task 3: Store, `placedFurnitureBoxes`, clash solids
**Files:** `store/types.ts` (`wallId?`, `elevationMm?` + doc), `lib/placement.ts` (`PlacedBox.y0?`, `hung?`; `freeFurnitureSpotMm` `taken` osmani tashlaydi), `features/studio/nextFurnitureSpot.ts` (`hung`, `y0`), `features/studio/wallItemClashes.ts` (`y0`, `y1 = y0+h`). `moveFurniture` osma uchun `wallId/elevationMm` saqlash: store'da `hangFurniture(id, pose)` qo'shiladi.
Tests: `wallItemClashes` — osma oyna ustida rail → y oralig'i bo'yicha; `freeFurnitureSpotMm` osmani band hisoblamaydi.

### Task 4: `features/studio/placeAt.ts` — store bilan qo'shish
**Produces:** `placeOnFloor(pick: MebelPick, pointM)`, `hangOnWall(pick, wallId|null, point|null): boolean`, `addFromCorner(pick)` (devor → `hangOnWall(pick, selectedWall, null)`, aks holda eski `nextFurnitureSpot`). `MebelPick = {furnitureId, name, category?, sizeM:{w,d}, heightM?, placement, user?: UserFurnitureEntry}` (user uchun `name`, `unitPriceUzs` snapshot avvalgidek).
Tests (`placeAt.test.ts`): devor halqa nuqtasi 1.7 m, h 0.6 → elevation 1400, wallId; burchakdan tanlangan devor yo'q → birinchi bo'sh devor, elevation 1500-h/2; pol → wall role devorga.

### Task 5: Halqalar — `mebelRing.tsx`, `roomMenus`, `buildRadialItems`, burchak
**Files:** create `pages/studio/three-d/mebelRing.tsx`; modify `lib/roomMenus.ts`, `radialMenuItems.tsx` (`deps.mebel?: {floor: RadialItem[]; wall: RadialItem[]}`; bo'sh → tugma yo'q; floor ring izohini yangilash), `useArcCategories.tsx` (`furnitureForRoom` umumiy filtr, `devor` → `addFromCorner`), `ThreeDPage.tsx` (deps uzatish).
`mebelRingItems(placement:'pol'|'devor', ctx:{catalog, uploads, roomType, onPick(pick)}): RadialItem[]` — bolalar ro'yxati.
Tests: roomMenus jadvali (mebel joyi); radialMenuItems: pol `mebel` kafel/parketdan keyin, devor `elektr` dan keyin, bo'sh → yo'q, bitta `devor` yuklangan model → devor tugmasi bor; mebelRing tuzilishi (o'z xonasi, Boshqa xonalar, Yuklanganlar, santexnika/lampa yo'q); burchakdan `devor` mebel osiladi.

### Task 6: Chizish va sudrash
**Files:** `features/studio/StudioFurniture.tsx` — `FurnitureItem`, `DraggableFurnitureItem` y = `elevationMm/1000`; drag: osma bo'lsa ray ↔ devor tekisligi, `hungDragPose`; `obstaclesFor` osma/pol ajratish; commit `hangFurniture`.
Test: `hungDragPose` (Task 1). Ko'z bilan 375×812.

### Task 7: Tekshiruv va PR
`npx vitest run` (StudioTour.test.tsx ham), `tsc -b` (artefaktlarni o'chirish), lint; mock katalog bilan 375×812 skrinshotlar; PR, CI yashil; orkestratorga PR raqami.
