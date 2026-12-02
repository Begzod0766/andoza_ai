# Studio qo'llanmasini yangilash («?»): dizayn

Sana: 2026-12-02. Buyurtma: egasi, mobil sessiya orqali. Egasining so'zi:
«? belgisi bosilganda 3d studioni qanday ishlatish orgatilar edi endi shuni ham yangila chunki ancha joylarda ozgarishlar qildik».

Holat: **faqat spec.** Kod ikki shartdan keyin yoziladi:
- egasi shu specni tasdiqlaydi;
- «Telefonda burchak menyusini butunlay olib tashlash» PR'i master'ga merge qilinadi.

U PR hozircha ochilmagan. Uning yakuniy ko'rinishi quyidagi taxmindan farq qilsa, spec shu PR'ga moslab tuzatiladi.

## Hozirgi holat (master f85c023)

- Qadamlar: `lib/studioTour.ts` `STUDIO_TOUR_STEPS`. Hammasi 8 ta: surface, furniture, stage, menu, undo, lock, camera, help.
- Qo'llanma oynasi: `components/studio/StudioTour.tsx`. 3D sahna tomondagi bog'lanish: `three-d/useStudioTourWiring.ts`.
- `furniture` qadami burchak menyusiga tayanadi: `arc-mebel`, `arc-mebel-ring-0/1`. Burchak menyusi olib tashlangach, telefonda bu nishonlar yo'qoladi.
- Yangi qismlarda nishon yo'q: xona chipi (#432/#437), AI tugmasi, halqadagi Mebel (#436), «Boshqalar» (#427/#432), ⋮ ichidagi «Xonalarni siljitish».
- Qo'llanma bugun **faqat telefonda** ishlaydi:
  - `studioTourReady` faqat `compact` bo'lsa rost bo'ladi;
  - «?» tugmasi faqat `compact` bo'lsa chiqadi.

  Desktopda qo'llanma umuman yo'q. Demak desktop qo'llanmasi yangi ish.
- Matnlar uz/ru/en tillarida `studio.tour.<id>.body` kalitlarida turadi. Bajarilgan holat `studio.tour.v2.done` kalitida saqlanadi.

## Umumiy qoidalar (telefon va desktop)

1. **Har bir qadamning nishoni ekranda haqiqatan bor bo'lishi kerak.** Nishon yo'q bo'lsa, qadam tashlab ketiladi va hisoblagich kamayadi (masalan «2/9» o'rniga «2/8»). Bu bugungi `gone` mexanizmi.
2. **Kechikib paydo bo'ladigan qadamlar (`lazy`).** Halqa ichidagi nishonlar faqat sirt bosilgandan keyin paydo bo'ladi. Bunday qadamlar qo'llanma ochilganda emas, navbati kelganda tekshiriladi:
   - nishon 1,5 soniya ichida chiqmasa, qadam tashlab ketiladi;
   - hisoblagich kamayadi;
   - qo'llanma osilib qolmaydi.

   Buning uchun `StudioTourStep` ga yangi maydon qo'shiladi: `lazy?: true`.
3. **Bir nishon, ikki joy.** Ba'zi nishon telefon va desktopda ikki xil elementda turadi (masalan bosqich). Bunday holatda:
   - `boxOf` endi `querySelectorAll` bilan qidiradi va **o'lchami bor birinchi** elementni oladi;
   - `display:none` bo'lgan nusxa hisobga olinmaydi.
4. **Qulf (#443).** Qo'llanma vaqtida qulf ochiq turadi, qo'llanma tugagach yana yoqiladi. Bu xatti-harakat saqlanadi.
   Qulf haqidagi qadamning matni egasining qaroriga mos: qulf **faqat tahrirni** qotiradi, kamera aylanaveradi.
5. **Siljitish rejimi.** Qo'llanma ochilganda «Xonalarni siljitish» rejimi yoqiq bo'lsa, `onStart` uni o'chiradi.
   Sabab: tepadagi `MoveModeBar` qadamlar ustiga tushadi. Rejim ma'lumot o'zgartirmaydi, shuning uchun o'chirish xavfsiz.
6. **Mashq mebeli.** «Mashqda qo'shilgan mebel qoldirilsinmi?» savoli o'zgarmaydi.
7. Qo'llanma faqat **jonli tahrir ko'rinishida** ishlaydi. Qotirilgan kamera, 360 va 2D reja ko'rinishida ishlamaydi. Bugungi `showsEditingCorners` va `!planShown` shartlari qoladi.

## Telefon (`compact`: ≤639 px yoki ilova)

Joylashuv:
- tepa qator: ← · kamera · AI · qulf · ? · ⋮;
- pastki qator: xona chipi, uning ostida [bosqich k/N] [↶ ↷];
- burchak menyusi yo'q.

Tartib: avval qo'l bilan bajariladigan qadamlar (sirt, mebel, bosqich), keyin pastki qator, keyin chapdan o'ngga tepa qator.

| # | id | tur | Nima ko'rsatiladi | `data-tour` nishoni | uz | ru | en | Nishon yo'q bo'lsa |
|---|---|---|---|---|---|---|---|---|
| 1 | `surface` | do | Sahna. Qo'l devor yoki polni ko'rsatadi. Bosilganda halqa ochiladi va keyingi qadamgacha **ochiq qoladi** | `scene` | «Polga yoki devorga bosing: halqa ochiladi» | «Нажмите на пол или стену: откроется круговое меню» | «Tap the floor or a wall: a ring opens» | Sahna bor bo'lmasa qo'llanma umuman ochilmaydi (bugungidek) |
| 2 | `other` | show, lazy | Ochiq halqadagi «Boshqalar» tugmasi | `ring-other` (yangi, SurfaceRadialMenu «Boshqalar» tugmasida) | «Bu xonaga mos narsalar oldinda, qolganlari «Boshqalar»da» | «Подходящее для этой комнаты — впереди, остальное — в «Другое»» | «Items for this room come first; the rest are under “Other”» | Turi yo'q xonada «Boshqalar» chiqmaydi, shuning uchun qadam tashlab ketiladi |
| 3 | `furniture` | do, lazy | Halqadagi Mebel → buyum. Qo'l eng chuqur ochiq halqani ko'rsatadi. Qadam mebel qo'shilganda tugaydi | `ring-mebel` → `ring-mebel-sub` (ikkalasi yangi; `data-tour-hand-for` bilan) | «Mebel qo'shing: Mebel → buyum» | «Добавьте мебель: Мебель → предмет» | «Add furniture: Furniture → item» | Bosilgan sirtda Mebel bo'lmasa (masalan devorga osiladigan buyum yo'q), halqa yopiladi va qadam tashlab ketiladi |
| 4 | `room` | show | Pastki qatordagi xona chipi | `room-chip` (yangi, RoomTypeChip tugmasida) | Xona turi bor: «Xona turi. Halqalar shunga moslashadi»<br>Turi yo'q: «Xona turini tanlang: halqalar shunga moslashadi»<br>Kvartira: «Xona turi, «Butun kvartira» va boshqa xonalar shu yerda» | «Тип комнаты. Меню подстраиваются под него» / «Выберите тип комнаты: меню подстроятся под него» / «Тип комнаты, «Вся квартира» и другие комнаты — здесь» | «Room type. The rings adapt to it» / «Choose the room type: the rings adapt to it» / «Room type, “Whole flat” and the other rooms are here» | Chip xona do'konga yuklangandan keyin chiqadi. Chip yo'q bo'lsa qadam tashlab ketiladi |
| 5 | `stage` | do | Bosqich tugmasi (belgi + k/N). Ro'yxat yuqoriga ochiladi. Qadam bosqich almashganda tugaydi | `stage` → `stage-list` (bor) | «Bosqich: belgisi va tartibi. Bosing, boshqasini tanlang» | «Этап: значок и номер. Нажмите и выберите другой» | «Stage: icon and number. Tap and pick another» | Qadam tashlab ketiladi |
| 6 | `undo` | show | ↶ ↷ | `undo` (bor, pastki qatorda) | «Oxirgi amalni bekor qilish yoki qaytarish» | «Отменить или вернуть последнее действие» | «Undo or redo the last action» | Qadam tashlab ketiladi |
| 7 | `camera` | show | Kamera tugmasi | `camera` (bor, PhoneTopTools) | «Tayyor kameralar, 360 va render» | «Готовые ракурсы, 360 и рендер» | «Preset cameras, 360 and render» | Qadam tashlab ketiladi |
| 8 | `ai` | show | AI dizayner tugmasi. **Faqat ko'rsatiladi, bosilmaydi**: tugma soyada qoladi, pullik so'rov ketmaydi | `ai` (yangi, `AiDesignerButton` ga `tourId`) | «AI dizayner: xonani o'zi jihozlaydi» | «AI-дизайнер: сам обставит комнату» | «AI designer: furnishes the room for you» | Qadam tashlab ketiladi |
| 9 | `lock` | show | Qulf tugmasi | `lock` (bor) | Odatda: «Qulf: tahrir qotadi, xonani aylantirsa bo'ladi»<br>Qulf yoqiq bo'lgan bo'lsa: «…Qo'llanmadan keyin qulf yana yoqiladi» | «Замок: правки заблокированы, комнату можно вращать» / «…После руководства замок включится снова» | «Lock: editing is frozen, the room still turns» / «…It turns back on after the guide» | Qadam tashlab ketiladi |
| 10 | `menu` | show | ⋮ tugmasi | `menu` (bor) | Bitta xona: «Smeta, PDF, o'lchamlar va renderlar shu yerda»<br>Kvartira: «…va «Xonalarni siljitish». Tugatish uchun tepada «Tayyor»» | «Смета, PDF, размеры и рендеры — здесь» / «…и «Передвинуть комнаты». Для выхода — «Готово» сверху» | «Estimate, PDF, sizes and renders are here» / «…and “Move rooms”. Tap “Done” at the top to finish» | Qadam tashlab ketiladi |
| 11 | `help` | show | «?» | `help` (bor) | «Qo'llanmani istalgan payt qayta ko'ring» (o'zgarmaydi) | (o'zgarmaydi) | (o'zgarmaydi) | Qadam tashlab ketiladi |

Eslatmalar:
- `room` va `menu` matnlari variantli. Variant qadam ochilgan paytdagi holatga qarab tanlanadi (kalitlar: `body`, `body_untyped`, `body_flat`, `body_restored`).
- `surface` → `furniture` o'tishi. Bugun `surface` qadamidan chiqilganda halqa yopiladi (`ThreeDPage` 574–582).
  Yangi tartibda halqa `other` va `furniture` qadamlari tugaguncha ochiq qoladi.
  `tourHidesFloating` endi `surface`, `other` va `furniture` qadamlarida rost bo'ladi.
- `furniture` qadamining teshigi: ochiq halqa. Unda faqat Mebel bosiladi (`tourOnly`, bugungi burchak menyusidagi kabi).
  Mebel bo'lmagan halqada tugmalar bosilmaydi.
- Qo'llanma uzunligi: eng ko'pi 11 qadam, turi yo'q xonada 10 ta.

## Desktop (`compact` emas)

Hozirgi desktop UI:
- tepa sarlavha: undo/redo, saqlash holati, ⋮ (ToolsDrawerPanel: smeta, «Xonalarni siljitish», renderlar, xonalar);
- sarlavhada xona turi nishoni (`RoomTypeBadge`);
- chapda bosqichlar ro'yxati (`PhaseStageNav`, `lg`). 640–1023 px da uning o'rnida `MobileStagePicker` tepada turadi;
- o'ngda dizayn paneli (`DesignPanelDock`);
- pastki chap burchakda: kamera · qulf · (siljitish) · AI (`CameraBar`);
- sirt bosilsa halqa ochiladi (desktopda ham);
- kvartirada sahnada Flat tugmasi (`FlatToggle`).

Yangiliklar:
- desktopda ham **«?»** chiqadi. Joyi: sarlavhada, ⋮ dan oldin;
- `studioTourReady` dagi `compact` sharti olib tashlanadi;
- birinchi ochilishda qo'llanma o'zi boshlanadi. Uning holati telefondan alohida kalitda saqlanadi: `studio.tour.desktop.v1.done`.
  Sabab: telefonda qo'llanmani ko'rgan odam desktop UI'ni boshqacha ko'radi.

| # | id | tur | Nima | Nishon | uz | ru | en | Nishon yo'q bo'lsa |
|---|---|---|---|---|---|---|---|---|
| 1 | `surface` | do | Sahna, devor yoki pol | `scene` | «Polga yoki devorga bosing: halqa ochiladi» | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qo'llanma ochilmaydi |
| 2 | `other` | show, lazy | «Boshqalar» | `ring-other` | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Turi yo'q xonada qadam tashlab ketiladi |
| 3 | `furniture` | do, lazy | Halqada Mebel → buyum | `ring-mebel` → `ring-mebel-sub` | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi |
| 4 | `stage` | do | ≥1024 px: chap ro'yxat. Biror bosqich bosilsa qadam tugaydi<br>640–1023 px: `MobileStagePicker` | `stage` (yangi: PhaseStageNav ro'yxatida; `MobileStagePicker` `lg:hidden`, umumiy qoida 3 ishlaydi) | «Bosqichlar: bittasini bosing» | «Этапы: нажмите на любой» | «Stages: click one» | Ro'yxat yig'ilgan bo'lsa, qo'llanma uni ochadi. Bo'lmasa qadam tashlab ketiladi |
| 5 | `design` | show | Dizayn paneli yoki uni ochadigan tugma | `design` (yangi, `DesignPanelDock` panel/tugmasida) | «Tanlangan sirtning materiallari va sozlamalari» | «Материалы и настройки выбранной поверхности» | «Materials and settings of the picked surface» | Qadam tashlab ketiladi |
| 6 | `room` | show | Sarlavhadagi xona turi nishoni | `room-chip` (yangi, `RoomTypeBadge` da) | «Xona turi. Halqalar shunga moslashadi» (turi yo'q bo'lsa: `body_untyped`) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi |
| 7 | `undo` | show | Sarlavhadagi ↶ ↷ | `undo` (bor) | «Oxirgi amalni bekor qilish yoki qaytarish (Ctrl+Z)» | «…(Ctrl+Z)» | «…(Ctrl+Z)» | Qadam tashlab ketiladi |
| 8 | `camera` | show | Pastki chapdagi kamera | `camera` (bor) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi |
| 9 | `lock` | show | Qulf | `lock` (bor) | (telefondagi bilan bir xil, variantlari ham) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi |
| 10 | `ai` | show | AI tugmasi (faqat ko'rsatiladi) | `ai` | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi |
| 11 | `menu` | show | ⋮ | `menu` (bor) | (telefondagi bilan bir xil, kvartira varianti ham) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi |
| 12 | `help` | show | «?» | `help` | (o'zgarmaydi) | (o'zgarmaydi) | (o'zgarmaydi) | Qadam tashlab ketiladi |

Desktopda qadamlar ro'yxati alohida: `STUDIO_TOUR_STEPS_DESKTOP`. `StudioPage` uni `compact` ga qarab tanlaydi.

## Qamrov chegaralari

Bu ishga kirmaydi:
- burchak menyusini olib tashlashning o'zi (alohida PR);
- halqalar tarkibi (#427/#436 da qanday bo'lsa, shunday qoladi);
- qo'llanma oynasining ko'rinishi: kartochka, qo'l, ✓ va soya o'zgarmaydi;
- mobil Flutter ilova. `AndozaStudioTour` kanali va `TOUR_SKIP_EVENT` o'zgarmaydi.

Telefondagi `studio.tour.v2.done` **v3** ga ko'tariladi. Sabab: qadamlar ko'p o'zgardi, eski foydalanuvchilar yangi qo'llanmani bir marta ko'rishi kerak.
Bu egasining qarori bilan bo'ladi, quyidagi 1-savolga qarang.

## Testlar (TDD, kod bosqichida)

1. **Nishonlar haqiqatan bor.**
   - Telefon va desktop daraxtlari render qilinadi: `ThreeDPage` va `StudioPage` mock'lari bilan, `compact` true va false holatida.
   - `STUDIO_TOUR_STEPS` va `STUDIO_TOUR_STEPS_DESKTOP` dagi har bir lazy bo'lmagan qadamning birinchi nishoni DOM'da topilishi kerak.
   - Lazy qadamlar halqa ochiq holatda tekshiriladi.
   - Hech bir qadam `arc-*` ga tayanmasligi kerak (telefonda).
2. **Qo'llanma oxirigacha o'tadi**, to'rt holatda:
   - turi bor xona: 11 qadam, oxiri «Tushunarli»;
   - turi yo'q xona: `other` tashlab ketiladi, hisoblagich «/10»;
   - kvartira: `room` va `menu` qadamlari `body_flat` matnini ko'rsatadi;
   - qulf yoqiq: qo'llanma vaqtida qulf ochiq, oxirida yana yoqiq; `lock` qadami `body_restored` matnini ko'rsatadi.
3. Lazy qadamning nishoni 1,5 soniya ichida chiqmasa, qadam tashlab ketiladi va qo'llanma osilmaydi.
4. Bugungi `StudioTour.test.tsx`, `studioTour.test.ts`, `studioTourWiring.test.tsx` yashil bo'lishi kerak. Burchak menyusiga tayangan testlar yangi nishonlarga ko'chiriladi.
5. Ko'z bilan tekshiruv: 375×812 va 1440×900 o'lchamlarda, lokal stack'da, har bir qadam skrinshoti PR'ga qo'shiladi.

## Egasiga savollar

1. Telefonda qo'llanma yangilangach, hamma uni **bir marta qayta ko'rsinmi** (v2 → v3)? Yoki faqat «?» bosganda ochilsinmi? Taklif: qayta ko'rsin.
2. Desktopda qo'llanma birinchi ochilishda **o'zi boshlansinmi**? Yoki faqat «?» bilan ochilsinmi? Taklif: o'zi boshlansin, bir marta.
3. Telefonda 11 qadam ko'pmi? Qisqartirish kerak bo'lsa, taklif: `ai` va `help` qadamlarini olib tashlash (9 qadam qoladi).
