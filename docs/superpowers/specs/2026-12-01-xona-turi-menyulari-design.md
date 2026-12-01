# Xona turiga mos menyular («Boshqalar» bilan): dizayn

Sana: 2026-12-01. Egasi bilan muhokama: mobil asosiy sessiya.

## Maqsad va sabab

Studio'da bir xil narsa 2–3 joyda takrorlanadi. Menyular uzun, ayrimlari chalg'itadi. Masalan, burchakdagi
«Rang» ichida rang emas, gul qog'oz turadi.

Egasining g'oyasi: xona turi (mehmonxona, yotoqxona, bolalar, oshxona, kabinet, hammom, balkon)
allaqachon tanlanadi. Shuning uchun **har bir bosiladigan joyda o'sha xonaga mos narsalar chiqsin**.
Mos bo'lmaganlar yo'qolmaydi, oxirgi **«Boshqalar»** tugmasi ortiga o'tadi.

Muvaffaqiyat: hammomda devor bosilganda kafel birinchi chiqadi, gul qog'oz esa «Boshqalar»da turadi.
Yotoqxonada santexnika ko'rinmaydi. Burchak menyusi 8 bo'limdan 2 taga tushadi.

## Maqsadlar

1. Halqa menyular (devor, pol, shift) va burchak menyusi xona turiga qarab qisqaradi.
   Oyna, eshik, plintus va karniz halqalari tegilmaydi, ular faqat uslub va profillarni ko'rsatadi.
2. Mos bo'lmagan har bir tugma o'sha menyuning oxiridagi «Boshqalar» ichida qoladi.
   Bitta ham imkoniyat yo'qolmaydi.
3. Burchak menyusi (faqat telefonda) **faqat Mebel va Jihozlar**ga qisqaradi.
   Rang, Pol, Chiroq, Plintus va Karniz olib tashlanadi, ular sirt bosilganda chiqadi.
   Montaj paneliga yo'l devor halqasidagi Elektr ichiga ko'chadi.
4. Qoidalar **bitta jadvalda** turadi va hamma menyular undan o'qiydi (tanlangan 1-yo'l).

## Maqsad emas

- Admin paneldan sozlash (3-yo'l). Keyin kerak bo'lsa, jadval serverga ko'chiriladi.
- Katalog (do'kon) ma'lumotlarini o'zgartirish. Mebel xonaga bo'linishi hozirgidek `fitsCatalogRoom` bilan qoladi.
- Desktop'dagi dizayn paneli (DesignPanel) va bosqich ro'yxati. Ular o'zgarmaydi.
- Menyudagi narsalarning o'zi (ranglar, kafel o'lchamlari, uslublar). Faqat qaysi tugma qayerda turishi o'zgaradi.
  Ikkita istisno egasi tasdiqlagan qo'shimcha (pastda): «Bo'yoq paneli» va pol halqasidagi «Plintus».

## Bo'lmasligi kerak (anti-maqsad)

- Foydalanuvchi biror narsani **umuman topa olmay qolishi**. Masalan, hammomga gul qog'oz qo'ya olmasligi.
- Xona turi tanlanmagan yoki noma'lum xonada menyular qisqarishi. Unda hammasi hozirgidek turadi,
  «Boshqalar» chiqmaydi.
- Studio qo'llanmasining (tur) buzilishi. Turning «furniture» qadami burchakdagi Mebel (`tourKey: 'mebel'`) ga,
  «surface» qadami devor yoki pol bosishga tayanadi.

## Cheklovlar

- Kod: web repo `andoza_ai`, `frontend/src`. Mobil ilova Studio'ni WebView'da ochadi, mobil repoda o'zgarish yo'q.
- Halqa menyu: `frontend/src/pages/studio/three-d/radialMenuItems.tsx` (`buildRadialItems`).
- Burchak menyusi: `frontend/src/features/studio/useArcCategories.tsx`. U `ThreeDPage.tsx` da `lg:hidden`, ya'ni faqat telefonda.
- Xona turi: `frontend/src/lib/roomType.ts` (`effectiveRoomType`, `catalogRoomType`).
  Bolalar xonasi katalogda yotoqxona, kabinet esa mehmonxona hisoblanadi.
- Hozir xona turiga qarab o'zgaradigan narsalar saqlanadi:
  - Santexnika/Jihozlar faqat hammom va oshxonada (`visibleStages`, `PLUMBING_ROOMS`);
  - hammomda quritgich, oshxonada rakovina va idish yuvgich;
  - oshxona elektri (`electricalCatalogFor`);
  - Mebelda o'z xonasi birinchi turadi.
- Montaj bosqichida devor halqasi Elektr bo'limida ochiladi (`radialOpenOn`). Bu qoladi.
- Uch til: uz/ru/en. «Boshqalar» uchun yangi kalit uchala `i18n/locales/*.json` ga qo'shiladi.

## Yondashuvlar

| # | Yo'l | Tanlandimi |
|---|---|---|
| 1 | **Bitta umumiy jadval** (`lib/roomMenus.ts`): xona turi → har menyu uchun oldinda turadigan tugma kalitlari. Menyular jadvaldan o'qiydi, qolganlari o'z-o'zidan «Boshqalar»ga tushadi | ✅ egasi tanladi. Qoida bitta joyda, test oson, keyin serverga ko'chirish mumkin |
| 2 | Har menyuning ichida «agar hammom bo'lsa…» shartlari | ❌ shartlar 5–6 faylga tarqaladi |
| 3 | Serverda saqlanadigan, admin paneldan o'zgartiriladigan sozlama | ❌ 7 ta xona uchun ortiqcha ish (server, admin sahifa, migratsiya) |

## Egasi qaror qilganlari

- Mos bo'lmagan narsalar «Boshqalar» tugmasi ortida qoladi, butunlay yashirilmaydi.
- Qoidalar bitta jadvalda (1-yo'l).
- Burchak menyusi qisqaradi (A yo'li). Egasiga taklif sifatida aytildi va u e'tiroz bildirmadi;
  dizayn tasdiqlanganda bu ham tasdiqlangan bo'ladi.
- **«Bo'yoq paneli»** (egasi, 2026-12-01): devor halqasidagi Rang va Gul qog'oz halqalarining oxirida doim
  «Bo'yoq paneli» tugmasi turadi (`closesMenu`, `openPaintPanel`). Gul qog'oz yuklanmagan holatdagi `wp:panel` shu tugmaga
  aylanadi. Sabab: burchakdagi `rang:panel` (QA #350) telefonda do'kon bo'yoqlariga yagona yo'l edi. Ichma-ich halqada
  ota tugmaning `onSelect` i chaqirilmaydi (`SurfaceRadialMenu.tsx`), shuning uchun panelga yo'l faqat bola tugma orqali bo'ladi.
- **Pol halqasida «Plintus»** (egasi, 2026-12-01): pol halqasiga `skirting` tugmasi qo'shiladi. Uning bolalari plintus
  halqasidagidek: «Yo'q» va profillar (`trimProfilesOf('skirting')`, `setSkirting`). Sabab: plintus yo'q bo'lsa (Pol bosqichidan
  oldin yoki «Yo'q» tanlangandan keyin), uni bosib bo'lmaydi va boshqa yo'l qolmaydi.

## Har bir xona uchun jadval (taklif, egasi tasdiqlaydi)

Tugma kalitlari `buildRadialItems` dagi `key` lar bilan bir xil. Jadvalda yozilmagan tugma «Boshqalar»ga tushadi.
Tartib: jadvaldagi tartib bo'yicha, qolganlari esa «Boshqalar» ichida asl tartibda.

**Devor halqasi** (asl tartib: `paint`, `oboy`, `wall-kafel`, `window`, `door`, `new-room`, `elektr`, `santexnika`):

| Xona | Oldinda | «Boshqalar» ichida |
|---|---|---|
| hammom | wall-kafel, paint, santexnika, elektr, window, door | oboy, new-room |
| oshxona | paint, wall-kafel, santexnika, elektr, window, door, oboy | new-room |
| yotoqxona, bolalar | paint, oboy, elektr, window, door | wall-kafel, new-room |
| mehmonxona, kabinet | paint, oboy, elektr, window, door, new-room | wall-kafel |
| balkon | paint, wall-kafel, elektr, window, door | oboy, new-room |

`santexnika` hozir ham faqat hammom va oshxonada bor. Boshqa xonalarda u «Boshqalar»da ham chiqmaydi,
chunki u yerda Jihozlar bosqichi yo'q va jihozni qo'yib bo'lmaydi.

**Pol halqasi** (asl tartib: `parket`, `kafel`, `skirting`, `floor:panel`; `skirting` yangi):

| Xona | Oldinda | «Boshqalar» ichida |
|---|---|---|
| hammom, balkon | kafel, skirting, floor:panel | parket |
| oshxona | kafel, parket, skirting, floor:panel | — |
| yotoqxona, bolalar, mehmonxona, kabinet | parket, skirting, floor:panel | kafel |

**Shift halqasi** (asl tartib: `light`, `karniz`, `ceiling`):

| Xona | Oldinda | «Boshqalar» ichida |
|---|---|---|
| hammom, balkon | light, ceiling | karniz |
| qolganlari | light, ceiling, karniz | — |

**Burchak menyusi**: xona turi ma'lum bo'lsa, faqat `mebel` va `jihozlar` qoladi. Xona turi noma'lum bo'lsa,
burchak hozirgidek 8 bo'lim bilan qoladi (anti-maqsad bilan bir xil; *quruvchi qarori*). `jihozlar` hozirgidek faqat hammom va oshxonada chiqadi.
Burchakda «Boshqalar» yo'q. Olib tashlangan bo'limlar halqalarda bor:

| Olib tashlanadi | Endi qayerdan topiladi |
|---|---|
| rang (gul qog'ozlar va bo'yoq paneli) | Devor halqasi: Rang, Gul qog'oz; ikkalasining oxirida «Bo'yoq paneli» |
| pol | Pol halqasi |
| chiroq | Shift halqasi |
| plintus | Pol halqasidagi «Plintus» yoki plintusni bosish |
| karniz | Shift halqasi yoki karnizni bosish |
| montaj (panel) | Devor halqasining Elektr ichida, oxirgi tugma «Montaj paneli» |

## Qanday ishlaydi

- `lib/roomMenus.ts`: `ROOM_MENUS: Record<RoomType, { wall: string[]; floor: string[]; ceiling: string[] }>`
  va `splitForRoom(items, keys, roomType)`. Funksiya ikki ro'yxat qaytaradi:
  - oldinda turadiganlar (jadval tartibida);
  - qolganlari (asl tartibda).
  Qolganlar bo'sh bo'lmasa, oxiriga bitta «Boshqalar» tugmasi qo'shiladi. Uning `children` i qolganlar bo'ladi;
  bu hozirgi ichma-ich halqa (`children`/`childLabel`) mexanizmi.
- `roomType` `undefined` bo'lsa, ro'yxat o'zgarmaydi.
- `buildRadialItems` oxirida devor, pol va shift uchun `splitForRoom` chaqiriladi. `roomType` u yerga allaqachon uzatiladi.
- `useArcCategories`: xona turi ma'lum bo'lsa, faqat `mebel` va `jihozlar` ni qaytaradi; noma'lum bo'lsa, hammasini.
  Olib tashlangan bo'limlarning kodi shu sababli o'chirilmaydi.
- `radialOpenOn="elektr"` Elektr «Boshqalar»da bo'lsa ham ishlashi kerak. Elektr har bir xonada oldinda, shuning uchun
  bu holat bo'lmaydi; testda shu qoida mustahkamlanadi.

## Quruvchiga qoldirilganlar

- «Boshqalar» tugmasining belgisi (masalan, `MoreHorizontal`) va matni: uz «Boshqalar», ru «Ещё», en «More».
- Montaj paneli tugmasining Elektr ichidagi aniq joyi va matni (mavjud `studio.radial.panel_montaj` kaliti).
- Testlar qoidalar bo'yicha yoziladi (*quruvchi qarori*): «Elektr har doim oldinda», «hech bir tugma yo'qolmaydi»,
  «noma'lum xonada ro'yxat o'zgarmaydi». Har xona uchun aniq tartib bitta jadval testida tekshiriladi.
- Testlar:
  - `roomMenus` uchun unit test (har xona, `undefined`, «Boshqalar» faqat kerak bo'lganda);
  - `radialMenuItems.test.ts` va `useArcCategories.test.tsx` yangilanadi;
  - `StudioTour.test.tsx` tegilmasdan o'tishi kerak.
- Telefon QA (iPhone simulyatorida Andoza ilovasi): har xona turida devor, pol, shift va burchakni tekshirish;
  «Boshqalar» ichidagi tugmalar ishlashi.

## Ochiq savollar

- Balkon uchun katalogda mebel bormi? Yo'q bo'lsa, Mebel bo'limi bo'sh xonalarni yashirish qoidasi (#425) bilan o'zi qisqaradi.
