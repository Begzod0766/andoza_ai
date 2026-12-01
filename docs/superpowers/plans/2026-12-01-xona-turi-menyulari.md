# Xona turiga mos menyular: reja

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Devor, pol va shift halqalari va telefon burchak menyusi xona turiga qarab qisqarsin; mos kelmagan tugmalar «Boshqalar» ichida qolsin.

**Architecture:** Bitta jadval `frontend/src/lib/roomMenus.ts` (`ROOM_MENUS` + toza `splitForRoom`). `buildRadialItems` har sirt ro'yxatining oxirida shu jadvalni qo'llaydi va qolganlarini bitta `more` tugmasining `children` iga soladi. `useArcCategories` xona turi ma'lum bo'lsa `mebel`/`jihozlar` dan boshqa bo'limlarni tashlaydi.

**Tech Stack:** React, TypeScript, vitest, i18next.

**Spec:** `docs/superpowers/specs/2026-12-01-xona-turi-menyulari-design.md` (PR #426, branch `docs/room-type-menus`).

## Global Constraints

- Xona turi noma'lum (`isRoomType` false) bo'lsa: tartib o'zgarmaydi, «Boshqalar» yo'q, burchak 8 bo'lim.
- Hech bir tugma yo'qolmaydi: `front ∪ rest` = asl ro'yxat.
- `elektr` har xonada oldinda (`radialOpenOn="elektr"` shunga tayanadi).
- `santexnika` faqat hammom/oshxonada (`santexnika()` o'zgarmaydi).
- Yangi i18n kalit `studio.radial.boshqalar`: uz «Boshqalar», ru «Ещё», en «More».
- `StudioTour.test.tsx` o'zgarmaydi. #423 (santexnika Mebel'da yo'q) va #425 (bo'sh Mebel xonasi yashirin) testlari o'tib turadi.

## Review Focus

- `roomType` jadvalda yo'q satr (`'garaj'`) → noma'lum kabi, o'zgarishsiz. Test: Task 1.
- Jadvaldagi kalit ro'yxatda yo'q (`new-room` umumiy ko'rinishda, `santexnika` yotoqxonada) → jim o'tkaziladi. Test: Task 1.
- `rest` bo'sh (oshxona poli) → «Boshqalar» chiqmaydi. Test: Task 1/2.
- Montaj bosqichi + istalgan xona → `elektr` oldinda. Test: Task 2.
- Bolalar/kabinet ro'yxati yotoqxona/mehmonxona bilan bir xil. Test: Task 2 jadval testi.

---

### Task 1: `lib/roomMenus.ts`

**Files:** Create `frontend/src/lib/roomMenus.ts`, Test `frontend/src/lib/roomMenus.test.ts`

**Interfaces — Produces:**
- `type RoomMenu = 'wall' | 'floor' | 'ceiling'`
- `ROOM_MENUS: Record<RoomType, Record<RoomMenu, readonly string[]>>` (spec jadvali)
- `splitForRoom<T extends { key: string }>(items: T[], menu: RoomMenu, roomType: string | undefined): { front: T[]; rest: T[] }` — noma'lumda `{ front: items, rest: [] }`; `front` jadval tartibida, `rest` asl tartibda.

- [ ] Testlar: noma'lum/undefined → o'zgarishsiz; hammom devori `front` = `wall-kafel, paint, santexnika, elektr, window, door`, `rest` = `oboy, new-room`; yo'qolmaslik har xona × har menyu; elektr har xonada `front` da; oshxona poli `rest` bo'sh.
- [ ] Fail → implement → pass → commit.

### Task 2: halqalar (`radialMenuItems.tsx`)

**Files:** Modify `frontend/src/pages/studio/three-d/radialMenuItems.tsx`, i18n `uz/ru/en.json`; Test `radialMenuItems.test.ts`

**Interfaces — Consumes:** `splitForRoom`. **Produces:** `more` tugmasi (`key: 'more'`, `childLabel` = label, `MoreHorizontal` belgisi).

- Rang bolalari oxirida `paint:panel` (Bo'yoq paneli, `closesMenu`, `openPaintPanel`); Oboy oxirida doim `wp:panel` (Bo'yoq paneli).
- Elektr bolalari oxirida `el:panel` (`studio.radial.panel_montaj`, `closesMenu`, `setActivePhase('montaj')`, `setShowPanel(true)`).
- Pol: `parket, kafel, skirting, floor:panel`; `skirting` bolalari `skirting:none` + `trimProfilesOf('skirting')`.
- Oxirida wall/floor/ceiling uchun `withMore(items, menu)`.
- [ ] Testlar: noma'lum xona → mavjud tartib (+ `skirting`); har xona uchun aniq `front` va `more` bolalari; yo'qolmaslik (rekursiv barg kalitlari); bo'yoq paneli/montaj paneli/plintus harakatlari.
- [ ] Fail → implement → pass → commit.

### Task 3: burchak (`useArcCategories.tsx`)

**Files:** Modify `frontend/src/features/studio/useArcCategories.tsx`; Test `__tests__/useArcCategories.test.tsx`

- [ ] Test: hammom → `['mebel','jihozlar']`, mehmonxona → `['mebel']`, noma'lum (`name: 'Xona'`) → 8 bo'lim. Rang/Pol/Montaj testlari noma'lum xonaga o'tadi.
- [ ] Fail → implement (`effectiveRoomType` aniqlangan bo'lsa filter) → pass → commit.

### Task 4: tekshiruv va PR

- [ ] `npx vitest run`, `tsc -b` (artefaktlarni o'chirish), lint.
- [ ] Telefon o'lchamida (375×812) har xona turida devor/pol/shift/burchak.
- [ ] Master'dan PR, CI yashil, PR raqamini orkestratorga yuborish.
