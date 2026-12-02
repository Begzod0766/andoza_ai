# Studio telefon tugmalarini qayta tartiblash: reja

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Telefondagi Studio 3D'da pastki qatorni tartibga keltirish, ko'p xonali kvartiradagi tepadagi ikkinchi qatorni yo'q qilish va #431 QA kamchiliklarini (W1, W3–W6) tuzatish.

**Architecture:** Mavjud komponentlar joyida qoladi, faqat ixtiyoriy proplar qo'shiladi (#434 sessiyasi `ThreeDPage`/`QuarterArcMenu`/`SurfaceRadialMenu` ga keyin tegadi, shuning uchun nomlar o'zgarmaydi). Burchak menyusiga `row` rejimi qo'shiladi: yopiq holatda kategoriyalar pastki qatorda 44 px doiralar, ochilganda halqa qatordan yuqoriga ko'tarilgan markazdan ochiladi. Xona chipi ko'p xonali loyihada kvartira menyusiga aylanadi; «Xonalarni siljitish» ⋮ menyuga ko'chadi.

**Tech Stack:** React 18, TypeScript, Tailwind 3.4, zustand + zundo, vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-01-studio-tugmalar-joylashuvi-design.md` (#428) va egasining 2026-12-02 topshirig'i (A, B, C bandlari). QA: `docs/qa/2026-12-02-429-tugmalar-joylashuvi-telefon.md`, `docs/qa/2026-12-02-432-433-telefon.md`.

## Global Constraints

- Faqat telefon (`useCompactStudio()` true). Desktop (`lg:` va katta) ko'rinishi o'zgarmaydi.
- Telefonda har bir bosiladigan joy ≥ 44 pt (`h-11`/`w-11`/`min-h-11`).
- `data-tour` qadamlari ishlashi shart: `stage`, `stage-list`, `undo`, `camera`, `lock`, `arc`, `menu`, `help`.
- Uch til: uz/ru/en; yangi kalitlar uchala `src/i18n/locales/*.json` da.
- #433 (`useLayoutPosBackfill`, `mergeRoomState`) xatti-harakati buzilmaydi: backfill hali ham bir marta saqlaydi.
- `ThreeDPage`, `QuarterArcMenu`, `SurfaceRadialMenu` da mavjud nomlarni qayta nomlamaslik; faqat qo'shish.
- `docs/partners/*` ga tegilmaydi; pullik AI so'rovi yo'q.

## Review Focus

1. Burchak menyusi ochiq turganda pastki qatordagi tugma bosilishi: halqa yopiladi **va** tugma ishlaydi (W1 burchak uchun ham) — Task 2 testi.
2. Ikki kategoriyali burchak (hammom: Mebel + Jihozlar) va bitta kategoriyali (yotoqxona) — ikkalasida ham qator o'ng chetda, halqa qatorga tushmaydi — Task 1 testi ikkala soni bilan.
3. Ko'p xonali loyihada kamera rejimi (360 / qotirilgan): chip menyusi va siljitish yozuvi kamera rejimida ko'rinmaydi, Render tepada qoladi — Task 5 testi.
4. Siljitish rejimi yoqilgan holda qulf bosilsa: rejim o'chadi (hozirgidek `showMoveRooms=!viewLocked`), «Tayyor» yozuvi yo'qoladi — Task 5 testi.
5. Bir xonali loyihada chip menyusida faqat xona turlari, «Butun kvartira» va xonalar ro'yxati yo'q — Task 4 testi.

---

### Task 1: Burchak menyusining qator rejimi (geometriya)

**Files:**
- Modify: `frontend/src/lib/arcMenu.ts`
- Test: `frontend/src/lib/__tests__/arcMenuRow.test.ts`

**Interfaces:**
- Produces: `ARC_ROW_ITEM = 44`, `ARC_ROW_GAP = 8`, `ARC_ROW_LIFT: number`, `arcRowOffsets(n: number): ArcPoint[]` (anchor markaziga nisbatan; oxirgisi `{dx:0, dy:0}`, qolganlari chapga `-(ARC_ROW_ITEM+ARC_ROW_GAP)` qadam), `arcRowWidth(n: number): number`.

- [ ] **Step 1:** Test: `arcRowOffsets(2)` → `[{dx:-52,dy:0},{dx:0,dy:0}]`; `arcRowWidth(2) === 96`, `arcRowWidth(1) === 44`. Halqa qatorga tushmasligi: `n` = 1..4 uchun `arcOffsets(n, ARC_RADIUS)` va `arcOffsets(k, ARC_RADIUS_OUTER)` (k=1..8) va `arcSlots(20, arcCapacity(...), 0, R)` dagi har bir nuqta uchun `dy - ARC_ROW_LIFT + size/2 <= -(ARC_ROW_ITEM/2 + ARC_ROW_GAP + 44)` (qator + chip qatori ustida). O'ng chet (qatorning 12 px chetidan 4 px ichkarida): `dx + size/2 <= ARC_ROW_ITEM/2 + 8`.
- [ ] **Step 2:** `npx vitest run src/lib/__tests__/arcMenuRow.test.ts` → FAIL (export yo'q).
- [ ] **Step 3:** Konstantalar va funksiyalarni yozish; `ARC_ROW_LIFT = 108`.
- [ ] **Step 4:** Test PASS.

### Task 2: `QuarterArcMenu` `row` propi + W1 (scrim bosishni o'tkazadi)

**Files:**
- Modify: `frontend/src/components/studio/QuarterArcMenu.tsx`
- Create: `frontend/src/lib/tapThrough.ts` (`tapThrough(x: number, y: number, skip: Element): void` — `document.elementsFromPoint` dan `skip` ichida bo'lmagan birinchi elementning `closest('button,a,[role=button]')` ini `click()` qiladi; canvas'ga hech narsa yubormaydi)
- Test: `frontend/src/components/studio/QuarterArcMenu.row.test.tsx`, `frontend/src/lib/__tests__/tapThrough.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `QuarterArcMenu` yangi ixtiyoriy prop `row?: boolean`. `row` da: yopiq kategoriyalar `arcRowOffsets` bo'yicha, o'lchami `ARC_ROW_ITEM`, faqat belgi (yozuv `sr-only`, `aria-label`/`title` = kategoriya nomi); ochiq halqa markazi `dy - ARC_ROW_LIFT`; `centre()` drag uchun ham shu siljish; `data-tour={tourId}` izi qatorni qoplaydi (`width=arcRowWidth(n)`, `height=44`).

- [ ] **Step 1:** Testlar: (a) `row` bilan yopiq Mebel tugmasi `width === 44`; (b) ochilganda har bir kategoriya `top` (px) ≤ `ANCHOR/2 - ARC_ROW_LIFT + 27`; (c) `data-tour="arc"` izi eni `arcRowWidth(n)`; (d) halqa ochiq, scrim ustida `pointerDown/pointerUp` (siljishsiz) → menyu yopiladi va scrim ostidagi tugmaning `onClick` chaqiriladi (`document.elementsFromPoint` mock). Eski `QuarterArcMenu.*.test.tsx` o'zgarishsiz o'tadi.
- [ ] **Step 2:** FAIL ni ko'rish.
- [ ] **Step 3:** Amalga oshirish. Scrim `onPointerUp`: `if (!onDragEnd()) { closeAll(); tapThrough(e.clientX, e.clientY, scrimEl) }`.
- [ ] **Step 4:** PASS. Commit.

### Task 3: W1 sirt halqasi + W4 halqa yozuvlari

**Files:**
- Modify: `frontend/src/components/studio/SurfaceRadialMenu.tsx` (backdrop `onPointerUp` → `dismiss()` keyin `tapThrough`), yozuv `span`lari
- Modify: `frontend/src/components/studio/QuarterArcMenu.tsx` (ochiq kategoriya va tashqi halqa yozuvlari)
- Create: `frontend/src/components/studio/arcLabel.ts`: `ARC_LABEL = "line-clamp-2 break-words [overflow-wrap:anywhere] hyphens-auto text-center leading-[1.1]"`, `arcLabelPx(label: string, base: number): number` (eng uzun so'z > 8 belgi → `base - 1.5`, aks holda `base`).
- Test: `frontend/src/components/studio/arcLabel.test.ts`, `SurfaceRadialMenu` uchun tap-through testi (`frontend/src/components/studio/SurfaceRadialMenu.tapThrough.test.tsx`).

- [ ] **Step 1:** Testlar: `arcLabelPx('Rang', 11) === 11`, `arcLabelPx('Сантехприборы', 11) === 9.5`, `arcLabelPx('Kir yuvish mashinasi', 11) === 11`; sirt halqasi yozuvi `truncate` klassisiz va `line-clamp-2` bilan; backdrop bosilganda `onDismiss` chaqiriladi va ostidagi tugma `click` oladi.
- [ ] **Step 2:** FAIL. **Step 3:** Amalga oshirish. **Step 4:** PASS. Commit.

### Task 4: Xona chipi menyusi (B2)

**Files:**
- Modify: `frontend/src/components/studio/RoomTypeChip.tsx`
- Modify: `frontend/src/i18n/locales/{uz,ru,en}.json`: `studio.three_d.butun_kvartira` = «Butun kvartira» / «Вся квартира» / «Whole flat»
- Test: `frontend/src/components/studio/RoomTypeChip.flat.test.tsx`

**Interfaces:**
- Produces: `RoomTypeChip` yangi ixtiyoriy proplar: `flat?: { on: boolean; toggle(): void; rooms: readonly { id: string; label: string }[]; onOpenRoom(id: string): void }`. Berilmasa — hozirgi (faqat tur) menyu. Berilsa menyu: tur ro'yxati (`role="listbox"`), `aria-pressed` «Butun kvartira» qatori, «Xonalar» sarlavhasi va boshqa xonalar (joriysi yo'q). Hamma qator `min-h-11`; menyu `max-h-[60vh] overflow-y-auto`. Qator bosilganda menyu yopiladi.

- [ ] **Step 1:** Testlar: bir xonali — `getAllByRole('option')` 7 ta, «Butun kvartira» yo'q; ko'p xonali — 7 option + `button` «Butun kvartira» (`aria-pressed` = `on`), bosilsa `toggle` chaqiriladi va menyu yopiladi; xona qatori bosilsa `onOpenRoom('r2')`; har bir qator klassida `min-h-11`. Mavjud `RoomTypeChip.test.tsx` o'tadi.
- [ ] **Step 2:** FAIL. **Step 3:** Amalga oshirish. **Step 4:** PASS. Commit.

### Task 5: ThreeDPage telefon joylashuvi (A, B1, B3, B4)

**Files:**
- Modify: `frontend/src/pages/studio/ThreeDPage.tsx`
- Modify: `frontend/src/pages/studio/three-d/ThreeDCanvasScene.tsx` (`useRoomFocus` ThreeDPage'ga ko'tariladi; yangi proplar `focusedRoomId: string | null`, `setFocusedRoomId: Dispatch<SetStateAction<string | null>>`; `FlatToggle` faqat `!compact` da)
- Modify: `frontend/src/pages/studio/three-d/CameraBar.tsx` (compact: «Renderlarim» faqat kamera rejimida)
- Modify: `frontend/src/pages/studio/three-d/ToolsDrawerPanel.tsx` (ixtiyoriy `moveRooms?: { on: boolean; toggle(): void }` va `gallery?: { count: number; open(): void }` ⋮ qatorlari)
- Create: `frontend/src/pages/studio/three-d/MoveModeBar.tsx` (`MoveModeBar({ onDone }: { onDone(): void })`: «✥ Siljitish rejimi · [Tayyor]», `Tayyor` 44 px)
- Modify: i18n: `studio.three_d.siljitish_rejimi` = «Siljitish rejimi» / «Режим перемещения» / «Moving rooms»; `studio.three_d.tayyor` = «Tayyor» / «Готово» / «Done»
- Test: `frontend/src/pages/studio/__tests__/phoneBottomBar.test.tsx` (yoki mavjud `studioTourWiring.test.tsx` mock'idan foydalanib)

**Joylashuv (telefon):**
```
phone-bottom-bar: absolute bottom-3 left-3 right-3, flex-col gap-2
  StageBanner compact   (burchak halqasi ochiq bo'lsa yashirin)
  RoomTypeChip          (chap)
  qator: [MobileStagePicker] [flex-1 justify-center: UndoRedo] [spacer w=arcRowWidth(n)]
QuarterArcMenu row, className "bottom-[14px] right-[14px]" (anchor markazi = qatorning o'ng doirasi markazi)
```

- [ ] **Step 1:** Testlar (`compact` mock = true): `phone-bottom-bar` ichida tartib chip → stage → undo; bar `right-3`; undo konteyneri `justify-center`; spacer eni `arcRowWidth(arcCategories.length)`; ko'p xonali: `FlatToggle` va `camera-bar` ichida ✥ yo'q, ⋮ slotida «Xonalarni siljitish» qatori bor; uni bosish → `MoveModeBar` ko'rinadi, «Tayyor» → yo'qoladi; kamera rejimida chip/siljitish yo'q.
- [ ] **Step 2:** FAIL. **Step 3:** Amalga oshirish. **Step 4:** PASS + `StudioTour.test.tsx`, `studioTourWiring.test.tsx`, `cameraViewChrome.test.ts`, `focusMarks.test.tsx` o'tadi (kerak bo'lsa regex yangilanadi). Commit.

### Task 6: W3 banner, W5 o'lchamlar

**Files:**
- Modify: `frontend/src/components/studio/StageBanner.tsx` (compact: matn `line-clamp-2`, `rounded-2xl`, tugma yozuvi `studio.stage_view.full` + `aria-label` = `show_full`, tugma `min-h-11`)
- Modify: `frontend/src/components/studio/StudioMenu.tsx`, `frontend/src/pages/studio/StudioPage.tsx` (⋮, ?, ← → `w-11 h-11 lg:w-10 lg:h-10`)
- Modify: `frontend/src/components/studio/MobileStagePicker.tsx`, `RoomTypeChip.tsx` (qatorlar `min-h-11`)
- Test: `StageBanner.test.tsx`, `MobileStagePicker` testi, `StudioMenu` testi

- [ ] **Step 1:** Testlar: compact banner matni `truncate` emas, `line-clamp-2`; tugma nomi `show_full`; stage ro'yxati qatorlari `min-h-11`; ⋮ va ? tugmasi `w-11 h-11`.
- [ ] **Step 2:** FAIL. **Step 3:** Amalga oshirish. **Step 4:** PASS. Commit.

### Task 7: W6 — yangi xonada bo'sh Undo

**Sabab (gipoteza, testda tasdiqlanadi):** `loadRoom` tarixni tozalaydi, keyin `useLayoutPosBackfill` `setLayoutPos` qiladi; `layoutPos` `partializeTemporal` da, shuning uchun tarixga bitta qadam yoziladi. Qayta ochishda `layoutPos` bor, backfill ishlamaydi — Undo o'chiq (QA bilan mos).

**Files:**
- Modify: `frontend/src/pages/studio/three-d/useLayoutPosBackfill.ts` (`setLayoutPos` atrofida `temporal.pause()/resume()`)
- Test: `frontend/src/pages/studio/three-d/__tests__/layoutPosBackfillHistory.test.tsx`

- [ ] **Step 1:** Test: store `loadRoom` bilan to'ldirilgan (tarix bo'sh), `layoutPos` null; hook `aptRooms` (2 xona), `roomReady` bilan render → `useRoomStore.temporal.getState().pastStates.length === 0`, `layoutPos` o'rnatilgan, `onSave` bir marta chaqirilgan.
- [ ] **Step 2:** FAIL (`pastStates.length === 1`). **Step 3:** Tuzatish. **Step 4:** PASS + mavjud backfill testlari. Commit.

### Task 8: Tekshirish va PR

- [ ] `npx vitest run`, `npx tsc -b` (keyin `vite.config.js/.d.ts` va `tsbuildinfo` artefaktlarini o'chirish), `npm run lint`.
- [ ] Lokal stack (vite proxy, :5173), 375×812 va 402×874, uz/ru/en, bir xonali va ko'p xonali loyiha: pastki qator, burchak halqasi ochiq, chip menyusi, siljitish rejimi, banner, qo'llanma. Skrinshotlar `docs/qa/img/` ga, PR tavsifiga.
- [ ] Master'dan bitta PR, CI yashil. PR raqami orkestrator sessiyasiga.
