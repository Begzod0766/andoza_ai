# Telefon 3D: xona turi chipi — reja

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [x]`) syntax.

**Goal:** Telefondagi 3D Studio pastki qatorida, bosqich tugmasi yonida xona turi chipi («🛁 Hammom ▾ · 4/9»). Tanlov menyularni darhol o'zgartiradi va serverga saqlanadi.

**Architecture:** `RoomTypePicker`ning saqlash mantiqi (store → PATCH → xato bo'lsa qaytarish) `useRoomTypeChange` hook'iga chiqariladi; picker ham, yangi `RoomTypeChip` ham shuni ishlatadi. Chip `RoomTypeBadge` bilan bir xil ko'rinish mantiqiga ega (o'z turi / «(taxmin)» / aksent «Xona turini tanlang») va ro'yxatini `MobileStagePicker` kabi yuqoriga ochadi. Halqa menyusi hozir API nusxasidagi `room.room_type`ni o'qiydi — PATCH qaytguncha eski menyu qoladi; uni store'dagi turga o'tkazamiz.

**Tech Stack:** React, zustand (`useRoomStore`), react-i18next, Tailwind, lucide-react, vitest + RTL.

**Spec:** egasining 2026-12-02 «A» qarori (vazifa matni), `docs/superpowers/specs/2026-12-01-studio-tugmalar-joylashuvi-design.md`, `2026-12-01-xona-turi-menyulari-design.md`.

## Global Constraints

- Chip faqat telefon joylashuvida (`useCompactStudio`). Desktop o'zgarmaydi (sarlavhadagi `RoomTypeBadge` qoladi).
- 375 px: matn kesilmaydi, undo/redo va «+» bilan to'qnashmaydi. **Ijroda aniqlandi:** yopiq «+» yoyi pastki qatorga x = 256 gacha kiradi, qatorda 240 px qoladi, bosqich tugmasi + undo/redo 190 px oladi — matnli chip u qatorga sig'maydi (faqat belgi sig'ardi). Shuning uchun chip bosqich tugmasining bevosita ustida turadi: u yerda to'liq nom, «(taxmin)» va ▾ sig'adi (eng uzuni ru «Гостиная (предположение)»: 375 px'da yoydan 24 px, 360 px'da 9 px narida).
- Chip faqat store shu xonani ushlab turganda (`storeRoomId === room.id`) ko'rinadi — `StudioPage`dagi `typeNotKnownYet` qoidasi.
- Studio turi `data-tour` (stage, stage-list, undo, camera, lock, arc) o'zgarmaydi.
- #423/#425: Mebel'da santexnika yo'q, bo'sh Mebel xonasi yashirin — tegilmaydi.

## Review Focus

- Saqlangan xonada PATCH xatosi → tur qaytadi, toast (hook testida).
- Qoralama xona (`roomId` null/`local`) → faqat store, PATCH yo'q.
- Ro'yxat ochiq turganda tashqariga bosish / Escape → yopiladi.
- Ikkala ro'yxat (bosqich va tur) bir vaqtda ochiq qolmasin: bittasi ochilsa ikkinchisi yopiladi (pastki qator z-[90]).
- uz/ru/en uzun nomlar 375 px'da sig'adi (ko'z bilan + `scrollWidth` tekshiruvi).

---

### Task 1: `useRoomTypeChange` hook

**Files:** Create `frontend/src/components/studio/useRoomTypeChange.ts`; Modify `RoomTypePicker.tsx` (o'z `change`i o'rniga hook).

**Produces:** `useRoomTypeChange(roomId?: string | null, onPicked?: () => void): { change(next: RoomType | null): Promise<void>; otherRoom: boolean }`.

- [x] `RoomTypePicker.test.tsx` va `RoomTypeBadge.test.tsx` o'zgarishsiz o'tadi (refaktor himoyasi).

### Task 2: `RoomTypeChip`

**Files:** Create `frontend/src/components/studio/RoomTypeChip.tsx`, `RoomTypeChip.test.tsx` (mavjud `rooms.*` tarjimalari ishlatiladi, yangi kalit yo'q).

**Interfaces:** `RoomTypeChip({ roomId, onOpenChange }: { roomId?: string | null; onOpenChange?: (open: boolean) => void })`.

- [x] Failing testlar: noma'lum tur → `aria-label` «Xona turini tanlang», `text-accent`; nomdan taxmin → «(taxmin)» belgisi; bosish → `role="listbox"`dek ro'yxat, «Hammom» tanlash → store `hammom`, `updateRoom('room-9', {room_type:'hammom'})`, `splitForRoom(items,'wall', effectiveRoomType(store))`ning `front`i `wall-kafel`dan boshlanadi (avval hammasi front edi); qoralama → PATCH yo'q; Escape yopadi.
- [x] Implement, testlar o'tadi.

### Task 3: 3D sahifaga ulash

**Files:** Modify `frontend/src/pages/studio/ThreeDPage.tsx`; Test `frontend/src/lib/roomMenus.test.ts` yoki yangi helper testi.

- [x] `menuRoomType(storeRoomId, storeType, room)` helper (`lib/roomType.ts`): store shu xonani ushlasa store turi, aks holda `room.room_type`; `effectiveRoomType` bilan. Failing test → implement.
- [x] `buildRadialItems` va AI `roomType` prop'i shu helper'dan oladi.
- [x] Telefon pastki guruhida `<RoomTypeChip>` bosqich tugmasining ustida (StageBanner va qator orasida); ro'yxat ochiqligi `z-[90]` ga qo'shiladi; `MobileStagePicker`ga `closed` prop — tur ro'yxati ochilsa bosqich ro'yxati yopiladi.
- [x] `StudioTour.test.tsx`, butun vitest, `tsc`, eslint.

### Task 4: Ko'z bilan tekshirish va PR

- [x] 375×812 da (lokal, mehmon rejimi) uz/ru/en, noma'lum/taxmin/tanlangan, ro'yxat ochiq — skrinshotlar.
- [x] Bitta PR master'ga, CI yashil; PR raqami orkestratorga.
