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

Egasining qarori (2026-12-02): telefon qo'llanmasi **7 qadam**, faqat asosiylari. AI, ⋮, «?» va «Boshqalar» uchun alohida qadam yo'q:
- «Boshqalar» xona chipi matnida tilga olinadi;
- ⋮ va AI desktop qo'llanmasida ko'rsatiladi.

Tartib: avval qo'l bilan bajariladigan qadamlar (pol, mebel), keyin pastki qator, keyin tepa qator.

| # | id | tur | Nima ko'rsatiladi | `data-tour` nishoni | uz | ru | en | Nishon yo'q bo'lsa |
|---|---|---|---|---|---|---|---|---|
| 1 | `surface` | do | Sahna, qo'l **polni** ko'rsatadi. Qadam faqat pol bosilganda tugaydi (devor bosilsa halqasi ochiladi, qadam kutaveradi). Pol halqasi keyingi qadamgacha **ochiq qoladi** | `scene` (`data-tour-hand-y` polga tushadigan qiymatga o'zgaradi, ~0.75) | «Polga bosing: halqa ochiladi» | «Нажмите на пол: откроется круговое меню» | «Tap the floor: a ring opens» | Sahna bo'lmasa qo'llanma umuman ochilmaydi (bugungidek) |
| 2 | `furniture` | do, lazy | Pol halqasida Mebel → buyum. Qo'l eng chuqur ochiq halqani ko'rsatadi. Qadam mebel qo'shilganda tugaydi | `ring-mebel` → `ring-mebel-sub` (ikkalasi yangi; `data-tour-hand-for` bilan) | «Mebel qo'shing: Mebel → buyum» | «Добавьте мебель: Мебель → предмет» | «Add furniture: Furniture → item» | Pol halqasida Mebel bo'lmasa (katalog bo'sh), halqa yopiladi va qadam tashlab ketiladi |
| 3 | `room` | show | Pastki qatordagi xona chipi | `room-chip` (yangi, RoomTypeChip tugmasida) | Turi bor: «Xona turi: halqalarda shu xonaga mos narsalar oldinda, qolganlari «Boshqalar»da»<br>Turi yo'q: «Xona turini tanlang: halqalar shunga moslashadi»<br>Kvartira: «Xona turi, «Butun kvartira» va boshqa xonalar shu yerda» | «Тип комнаты: в меню сначала подходящее, остальное — в «Другое»» / «Выберите тип комнаты: меню подстроятся под него» / «Тип комнаты, «Вся квартира» и другие комнаты — здесь» | «Room type: the rings show items for this room first, the rest under “Other”» / «Choose the room type: the rings adapt to it» / «Room type, “Whole flat” and the other rooms are here» | Chip xona do'konga yuklangandan keyin chiqadi. Chip yo'q bo'lsa qadam tashlab ketiladi |
| 4 | `stage` | do | Bosqich tugmasi (belgi + k/N). Ro'yxat yuqoriga ochiladi. Qadam bosqich almashganda tugaydi | `stage` → `stage-list` (bor) | «Bosqich: belgisi va tartibi. Bosing, boshqasini tanlang» | «Этап: значок и номер. Нажмите и выберите другой» | «Stage: icon and number. Tap and pick another» | Qadam tashlab ketiladi |
| 5 | `undo` | show | ↶ ↷ | `undo` (bor, pastki qatorda) | «Oxirgi amalni bekor qilish yoki qaytarish» | «Отменить или вернуть последнее действие» | «Undo or redo the last action» | Qadam tashlab ketiladi |
| 6 | `camera` | show | Kamera tugmasi | `camera` (bor, PhoneTopTools) | «Tayyor kameralar, 360 va render» | «Готовые ракурсы, 360 и рендер» | «Preset cameras, 360 and render» | Qadam tashlab ketiladi |
| 7 | `lock` | show | Qulf tugmasi. Oxirgi qadam, tugmasi «Tushunarli» | `lock` (bor) | Odatda: «Qulf: tahrir qotadi, xonani aylantirsa bo'ladi»<br>Qulf yoqiq bo'lgan bo'lsa: «…Qo'llanmadan keyin qulf yana yoqiladi» | «Замок: правки заблокированы, комнату можно вращать» / «…После руководства замок включится снова» | «Lock: editing is frozen, the room still turns» / «…It turns back on after the guide» | Qadam tashlab ketiladi |

Eslatmalar:
- `room` va `lock` matnlari variantli. Variant qadam ochilgan paytdagi holatga qarab tanlanadi (kalitlar: `body`, `body_untyped`, `body_flat`, `body_restored`).
- `surface` → `furniture` o'tishi. Bugun `surface` qadamidan chiqilganda halqa yopiladi (`ThreeDPage` 574–582).
  Yangi tartibda pol halqasi `furniture` qadami tugaguncha ochiq qoladi.
  `tourHidesFloating` endi `surface` va `furniture` qadamlarida rost bo'ladi.
- `surface` qadami faqat pol uchun tugaydi: `surface-picked` hodisasi sirt turini (`floor`/`wall`) olib keladi.
  Sabab: mebel pol halqasi orqali qo'shiladi (egasining so'zi), devor halqasida pol mebeli yo'q.
- `furniture` qadamining teshigi: ochiq halqa. Unda faqat Mebel bosiladi (`tourOnly`, bugungi burchak menyusidagi kabi).
- Qo'llanma uzunligi: eng ko'pi 7 qadam. Katalog bo'sh bo'lsa 6 qadam.
- `menu`, `help` va `ai` telefon qo'llanmasida qadam emas; ularning matnlari desktop qo'llanmasida ishlatiladi. «?» tugmasining o'zi telefonda qoladi.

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
- qo'llanma **faqat «?» bosilganda** ochiladi, birinchi kirishda o'zi boshlanmaydi (egasining qarori). Desktop uchun «bajarildi» kaliti yo'q.

| # | id | tur | Nima | Nishon | uz | ru | en | Nishon yo'q bo'lsa |
|---|---|---|---|---|---|---|---|---|
| 1 | `surface` | do | Sahna, devor yoki pol | `scene` | «Polga yoki devorga bosing: halqa ochiladi» | «Нажмите на пол или стену: откроется круговое меню» | «Click the floor or a wall: a ring opens» | Qo'llanma ochilmaydi |
| 2 | `furniture` | do, lazy | Halqada Mebel → buyum | `ring-mebel` → `ring-mebel-sub` | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi. Desktopda devor halqasidagi osma mebel ham hisoblanadi |
| 3 | `stage` | do | ≥1024 px: chap ro'yxat. Biror bosqich bosilsa qadam tugaydi<br>640–1023 px: `MobileStagePicker` | `stage` (yangi: PhaseStageNav ro'yxatida; `MobileStagePicker` `lg:hidden`, umumiy qoida 3 ishlaydi) | «Bosqichlar: bittasini bosing» | «Этапы: нажмите на любой» | «Stages: click one» | Ro'yxat yig'ilgan bo'lsa, qo'llanma uni ochadi. Bo'lmasa qadam tashlab ketiladi |
| 4 | `design` | show | Dizayn paneli yoki uni ochadigan tugma | `design` (yangi, `DesignPanelDock` panel/tugmasida) | «Tanlangan sirtning materiallari va sozlamalari» | «Материалы и настройки выбранной поверхности» | «Materials and settings of the picked surface» | Qadam tashlab ketiladi |
| 5 | `room` | show | Sarlavhadagi xona turi nishoni | `room-chip` (yangi, `RoomTypeBadge` da) | Telefondagi `room` matnlari (turi bor / turi yo'q) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi |
| 6 | `undo` | show | Sarlavhadagi ↶ ↷ | `undo` (bor) | «Oxirgi amalni bekor qilish yoki qaytarish (Ctrl+Z)» | «…(Ctrl+Z)» | «…(Ctrl+Z)» | Qadam tashlab ketiladi |
| 7 | `camera` | show | Pastki chapdagi kamera | `camera` (bor) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi |
| 8 | `lock` | show | Qulf | `lock` (bor) | (telefondagi bilan bir xil, variantlari ham) | (telefondagi bilan bir xil) | (telefondagi bilan bir xil) | Qadam tashlab ketiladi |
| 9 | `ai` | show | AI tugmasi (faqat ko'rsatiladi) | `ai` (yangi, `AiDesignerButton` ga `tourId`; soyada qoladi, bosilmaydi, pullik so'rov ketmaydi) | «AI dizayner: xonani o'zi jihozlaydi» | «AI-дизайнер: сам обставит комнату» | «AI designer: furnishes the room for you» | Qadam tashlab ketiladi |
| 10 | `menu` | show | ⋮ | `menu` (bor) | Bitta xona: «Smeta, PDF, o'lchamlar va renderlar shu yerda»<br>Kvartira: «…va «Xonalarni siljitish». Tugatish uchun «Xonalarni siljitishni tugatish»» | «Смета, PDF, размеры и рендеры — здесь» / «…и «Передвинуть комнаты»» | «Estimate, PDF, sizes and renders are here» / «…and “Move rooms”» | Qadam tashlab ketiladi |
| 11 | `help` | show | «?» | `help` | (o'zgarmaydi) | (o'zgarmaydi) | (o'zgarmaydi) | Qadam tashlab ketiladi |

Desktopda qadamlar ro'yxati alohida: `STUDIO_TOUR_STEPS_DESKTOP`. `StudioPage` uni `compact` ga qarab tanlaydi.

## Qamrov chegaralari

Bu ishga kirmaydi:
- burchak menyusini olib tashlashning o'zi (alohida PR);
- halqalar tarkibi (#427/#436 da qanday bo'lsa, shunday qoladi);
- qo'llanma oynasining ko'rinishi: kartochka, qo'l, ✓ va soya o'zgarmaydi;
- mobil Flutter ilova. `AndozaStudioTour` kanali va `TOUR_SKIP_EVENT` o'zgarmaydi.

Telefondagi `studio.tour.v2.done` **v3** ga ko'tariladi (`studio.tour.v3.done`): yangilangan qo'llanma hamma foydalanuvchiga bir marta qayta ko'rsatiladi (egasining qarori).

## Testlar (TDD, kod bosqichida)

1. **Nishonlar haqiqatan bor.**
   - Telefon va desktop daraxtlari render qilinadi: `ThreeDPage` va `StudioPage` mock'lari bilan, `compact` true va false holatida.
   - `STUDIO_TOUR_STEPS` va `STUDIO_TOUR_STEPS_DESKTOP` dagi har bir lazy bo'lmagan qadamning birinchi nishoni DOM'da topilishi kerak.
   - Lazy qadamlar halqa ochiq holatda tekshiriladi.
   - Hech bir qadam `arc-*` ga tayanmasligi kerak (telefonda).
2. **Qo'llanma oxirigacha o'tadi**, to'rt holatda:
   - turi bor xona: telefonda 7 qadam («1/7» … «7/7»), oxiri «Tushunarli»;
   - turi yo'q xona: `room` qadami `body_untyped` matnini ko'rsatadi; desktopda «?» bilan ochilib 11 qadam o'tadi;
   - kvartira: `room` qadami `body_flat` matnini ko'rsatadi (desktopda `menu` ham);
   - qulf yoqiq: qo'llanma vaqtida qulf ochiq, oxirida yana yoqiq; `lock` qadami `body_restored` matnini ko'rsatadi.
3. Telefonda devor bosilsa `surface` qadami tugamaydi, pol bosilsa tugaydi. v2 bajarilgan foydalanuvchiga qo'llanma bir marta qayta ochiladi, v3 dan keyin ochilmaydi. Desktopda qo'llanma o'zi ochilmaydi, faqat «?» bilan.
4. Lazy qadamning nishoni 1,5 soniya ichida chiqmasa, qadam tashlab ketiladi va qo'llanma osilmaydi.
5. Bugungi `StudioTour.test.tsx`, `studioTour.test.ts`, `studioTourWiring.test.tsx` yashil bo'lishi kerak. Burchak menyusiga tayangan testlar yangi nishonlarga ko'chiriladi.
6. Ko'z bilan tekshiruv: 375×812 va 1440×900 o'lchamlarda, lokal stack'da, har bir qadam skrinshoti PR'ga qo'shiladi.

## Egasining qarorlari (2026-12-02, web orkestrator orqali)

1. Telefonda yangilangan qo'llanma hamma foydalanuvchiga bir marta qayta ko'rsatiladi (v2 → v3).
2. Desktop qo'llanmasi faqat «?» bosilganda ochiladi.
3. Telefon qo'llanmasi 7 qadam: pol (halqa), mebel (pol halqasi orqali), xona chipi, bosqich, undo, kamera, qulf.

Specning qolgan qismi hali egasining tasdig'ini kutmoqda.

## Amalga oshirishda aniqlangan farqlar (kod PR'i, 2026-12-02)

1. **Mebel qadami #451 mexanizmida qoldi.** #451 burchak menyusini olib tashlaganda qadamni allaqachon shunday qurgan:
   - 1-qadam: istalgan devor yoki pol bosiladi;
   - 2-qadam: «Polni bosing → Mebel → buyum». Teshik butun 3D; nishon `floor-mebel`; halqada faqat Mebel bor.

   Bu mexanizm prod'da sinalgan. Shuning uchun:
   - «faqat pol» sharti qo'shilmadi;
   - `lazy` qadamlar va `ring-mebel*` nishonlari kerak bo'lmadi.

   Natija egasi tasdiqlagan bilan bir xil: mebel pol halqasi orqali qo'shiladi.

   Matnlar:
   - 1-qadam: «Devor yoki polga bosing»;
   - 2-qadam: «Polni bosing → Mebel → buyum».
2. **Desktop ⋮ matni.** Desktopda smeta, «Xonalarni siljitish» va renderlar ⋮ ichida emas: siljitish pastki qatordagi tugma, smeta esa tab.
   Desktop ⋮ ichida: o'lchamlar va eshik-derazalar, ulashish, kvartira xonalari, qibla, quyosh vaqti. Matn shunga moslandi:
   - oddiy: «O'lchamlar, eshik-derazalar, ulashish, qibla va quyosh vaqti shu yerda»;
   - kvartira (`body_flat`): «…va kvartiraning boshqa xonalari».
3. Ruscha qulf matnida «редактирование» so'zi bor (terminologiya testi shuni talab qiladi).

## Qo'shimcha: qo'llanma va kamera (egasining so'zi, 2026-12-02)

Egasining so'zi (mobil sessiya orqali): «qollanma ? joyi bosilganda qara kamera fokusini ham ozgartir etmoqchi boganim user xonani pastdan tepaga yoki boshqa yonalishladan qarab turgan bolishi mumkin shuning uchun shuni ham tekshir».

Muammo. Foydalanuvchi xonani istalgan burchakdan ko'rib turgan bo'lishi mumkin: pastdan tepaga, juda yaqindan, devor ortidan yoki xonaning bir chetidan. Shunda «Devor yoki polga bosing» va «Polni bosing → Mebel» qadamlari ko'rsatadigan sirt ekranda bo'lmasligi mumkin. Qo'lning nishoni ham bunga tayanadi: `floor-mebel` qo'li sahna balandligining 0,78 qismiga, ya'ni oddiy ko'rinishda polga tushadi.

Hozirgi holat (#452). Qo'llanma kameraga umuman tegmaydi. Faqat bosqich va panel qaytariladi (`restoreView`).

Kodda tayyor turgan vositalar:
- `presetVersion` ni oshirish → `CameraAnimator` kamerani xonaning oddiy ko'rinishiga **silliq** olib boradi. Bu «bo'sh joyni ikki marta bosish» qiladigan ish bilan bir xil. Telefonda #429 ning `PhoneFraming` ko'rinishi: xona pastroq va kattaroq, pol va devorlar barmoq zonasida.
- `useWallFocusStore.requestTurn(wallId)` → kamera bitta devorga buriladi. `reset()` esa butun xonaga qaytaradi.

### K1. Qo'llanma ochilganda kamera oddiy ko'rinishga qaytadi

**«?» bosilganda ham, qo'llanma o'zi ochilganda ham** quyidagilar bo'ladi (`useStudioTourWiring` ning `onStart` qismida):
- `useWallFocusStore.reset()` chaqiriladi va `presetVersion` oshiriladi. Kamera xonaning oddiy ko'rinishiga silliq qaytadi; tizim «kam harakat» so'rasa, sakrab qaytadi.
- Kvartirada qo'llanma **joriy xonaga** fokuslanadi (`focusedRoomId = room.id`). Sabab: butun kvartira ko'rinishida sirtlar kichkina bo'lib qoladi va barmoq bilan bosish qiyin.
- Tekislik rejimi ham yopiladi: telefonda xona tepadan ko'rinadigan rejim (`topView`), agar u yoqiq bo'lsa.

### K2. Har qadamdan oldin «toza ko'rinish» tekshiriladi (egasining qarori)

Egasining so'zi: «kamera shu ? qollanma 100% toza ishlidigan joyga qaysin».

Talab: qo'llanma davomida kamera qo'llanma 100% toza ishlaydigan ko'rinishda turadi. Har qadamning nishoni ekranda to'liq ko'rinadi. Hech narsa tugma, sarlavha yoki ekran cheti tagida qolmaydi.

**Toza ko'rinish** — K1 dagi oddiy ko'rinish: xonaning `framedCam` qiymati, telefonda `PhoneFraming` bilan birga.

Tekshiruv **har qadam boshlanishidan oldin** bajariladi:
1. Kameraning joyi va qarash nuqtasi toza ko'rinishdan qanchalik uzoqligi o'lchanadi. Masofa xona o'lchamiga nisbatan olinadi: xona diagonalining 5% dan ko'p farq «buzilgan» hisoblanadi.
2. Kamera buzilgan bo'lsa, u toza ko'rinishga silliq qaytadi (`presetVersion` oshiriladi). Qadam kartochkasi va qo'l kamera yetib kelgandan keyin chiqadi. Kutish ko'pi bilan animatsiya vaqti, keyin qadam baribir boshlanadi.
3. Foydalanuvchi qadam davomida xonani bursa yoki yaqinlashtirsa, shu qadamga xalaqit berilmaydi. Masalan, `surface` qadamida u xonani burib, keyin devorni bosishi mumkin. Kamera **keyingi qadamdan oldin** qaytadi.
4. Kamera kerak bo'lmagan qadamlarda ham tekshiruv bir xil ishlaydi. Bular tugma qadamlari: xona chipi, bosqich, ↶↷, kamera tugmasi, qulf, AI, ⋮, ?. Sahna barcha qadamlarda fon bo'lib turadi, shuning uchun bir xil qoida soddaroq va oldindan bilib bo'ladigan bo'ladi.

Nishon ekranda to'liq ko'rinishi uchun qo'llanma dvigateli bugun ham ba'zi narsalarni tekshiradi:
- ekrandan tashqaridagi nishon yo'q hisoblanadi;
- sarlavha tagidagi qism kesib olinadi (`uncovered`).

Bunga bitta qoida qo'shiladi: nishon qutisi ekranga **to'liq** sig'ishi kerak, chetga 8 px ichkarida. To'liq sig'masa, avval kamera tiklanadi (sahna nishonlari uchun), keyin qayta o'lchanadi.

### K3. Qotirilgan kamera yoki 360 rejimida «?» bosilsa — quruvchi qarori, egasi o'zgartirishi mumkin

Hozir «?» shunchaki kutib turadi (`tourReplayPending`): foydalanuvchi o'zi oddiy 3D'ga qaytgandan keyingina qo'llanma ochiladi. Odam esa «?» ishlamadi deb o'ylaydi.

**Qaror (quruvchi):**
- Qotirilgan kamera yoki 360 rejimida «?» bosilsa, Studio oddiy 3D ko'rinishga o'tadi (kamera ro'yxatidagi «3D ga qaytish» bilan bir xil), keyin qo'llanma ochiladi.
- Bu o'tishda render ham, pullik so'rov ham bo'lmaydi: faqat ko'rinish almashadi, saqlangan kadrlar o'zgarmaydi.
- Qo'llanma tugagach Studio oddiy 3D'da qoladi, kamera rejimiga qaytmaydi.
- 2D reja ko'rinishida (Mebel/Chiroq 2D) xatti-harakat bugungidek qoladi: qo'llanma 3D'ga qaytilganda ochiladi. Bu ish uni o'zgartirmaydi.
- Qo'llanma o'zi ochilishi bugungidek: faqat jonli 3D ko'rinishda (birinchi kirishda foydalanuvchi baribir 3D'da bo'ladi).

### K4. Qo'llanma tugaganda kamera qayerda qoladi — quruvchi qarori, egasi o'zgartirishi mumkin

**Qaror (quruvchi): foydalanuvchining oldingi ko'rinishiga silliq qaytadi.** Egasi bu savolga aniq javob bermadi.
- Qo'llanma ochilganda kameraning joyi va qarash nuqtasi (`controls.object.position`, `controls.target`) eslab qolinadi.
- Qo'llanma oxirida (Tushunarli, O'tkazib yuborish yoki ilovaning «Orqaga» tugmasi) kamera o'sha joyga `CameraAnimator` orqali qaytadi, bosqich va panel qaytgani kabi (`restoreView`).
- Sabab: odam ma'lum bir burchakda ishlayotgan edi. Qo'llanma uni o'sha ishdan uzib qo'ymasligi kerak.
- Istisnolar:
  - qo'llanma K3 bo'yicha kamera yoki 360 rejimidan ochilgan bo'lsa, oddiy 3D'da qoladi;
  - kvartira fokusi (K1) ham oldingi holatiga qaytadi.

**Muqobil (egasi xohlasa almashtiriladi):** kamera oddiy ko'rinishda qoladi. Bu soddaroq va «xonani yaxshi ko'rib olish» uchun qulay. Lekin foydalanuvchi o'z burchagini qaytadan topishi kerak bo'ladi.

### K5. Qulf yoqiq bo'lsa ham ishlaydi

Bunda alohida ish kerak emas:
- qulf faqat tahrirni qotiradi, kamera baribir aylanadi (egasining qarori);
- qo'llanma qulfni vaqtincha ochadi (#443);
- `CameraAnimator` qulfga qaramaydi.

Testda shu holat alohida tekshiriladi.

### Testlar (kod bosqichida)

1. Qo'llanma ochilganda `presetVersion` oshadi, `wallFocus` tozalanadi, kvartirada `focusedRoomId` joriy xonaga o'tadi. Bu «?» bilan ochilganda ham, o'zi ochilganda ham, qulf yoqiq bo'lganda ham tekshiriladi.
2. Qo'llanma tugagach kamera eslab qolingan joy va nishonga qaytadi: `CameraAnimator` ga shu qiymatlar beriladi. Kvartira fokusi ham qaytadi.
3. Qotirilgan kamera yoki 360 rejimida «?» bosilsa, Studio oddiy 3D'ga o'tadi va qo'llanma darhol ochiladi; tugagach 3D'da qoladi.
4. **Har qadamdan oldin toza ko'rinish (K2).**
   - Sof funksiya `cameraOffClean(pose, framed, roomSize)` alohida test qilinadi: 5% chegara, bir xil joy, burilgan, yaqinlashtirilgan, pastdan qaralgan holatlar.
   - Qo'llanma testida kamera ikki qadam orasida buriladi. Keyingi qadam boshlanishidan oldin `presetVersion` oshishi va qadam kamera yetib kelgandan keyin chiqishi tekshiriladi.
   - Kamera burilmagan bo'lsa, `presetVersion` oshmaydi: ortiqcha sakrash yo'q.
   - Qadam davomidagi burish o'sha qadamni buzmaydi.
5. **Qadamlar soni bo'yicha toza ko'rinish matritsasi.**
   - O'lchamlar: telefon 375×812 va 402×874, desktop 1440×900.
   - Xonalar: bitta xona va kvartira.
   - Boshlang'ich burchaklar: oddiy, pastdan tepaga, juda yaqindan, xona chetidan, devor ortidan.
   - Har bir holatda qo'llanma boshidan oxirigacha o'tadi. Har qadamda nishon qutisi ekranga to'liq sig'adi, chetdan 8 px ichkarida, va sarlavha tagida qolmaydi.
   - Avtomatik qismi jsdom'da: kamera qiymatlari va nishon qutilari soxta qilinadi. Haqiqiy 3D bilan esa lokal stack'da Playwright yoki ko'z bilan tekshiriladi; skrinshotlar PR'ga qo'shiladi.
6. Ko'z bilan tekshiruv, 375×812, 402×874 va desktopda. Kamera g'alati holatga qo'yiladi: pastdan tepaga, juda yaqindan, xona chetidan, devor ortidan. Keyin «?» bosiladi. Har bir qadamning nishoni ekranda ko'rinishi kerak, oxirida kamera o'sha g'alati joyga qaytishi kerak (K4 tanlansa).

### Egasining javoblari (kamera, 2026-12-02)

- «kamera shu ? qollanma 100% toza ishlidigan joyga qaysin» → K1 va K2: har qadamdan oldin toza ko'rinish.
- K3 va K4 ga aniq javob bo'lmadi. Ular quruvchi qarori sifatida yozildi, egasi xohlasa o'zgartiradi:
  - K3: kamera yoki 360 rejimidan «?» bosilsa, 3D'ga o'tib darhol ochiladi;
  - K4: qo'llanma tugagach kamera oldingi burchakka qaytadi.

## Qo'shimcha: telefonning pastki qatori ⋮ ga ko'chdi (egasining qarori, 2026-12-02, «ha, topshir»)

Bu bo'lim telefon bo'limidagi joylashuv va qadamlar jadvalini almashtiradi. Desktop o'zgarmaydi.

Joylashuv:
- **Pastki qator: faqat ↶ ↷**, ekran markazida, 44 pt. Bosqich banneri (bosqichda yo'q narsalar) uning ustida qoladi.
- **Bosqich** ⋮ menyusining birinchi qatori: «Bosqich: 4/9 ›» (belgi, joy, o'ngda bosqich nomi). Bosilsa, bosqichlar va «Tayyor xona» shu yerning o'zida ochiladi. Tanlansa, menyu yopiladi. Hammom va oshxona uchun imkoniyat saqlanadi.
- **Xona turi** ikkinchi qator: «Xona turi: Hammom ›». Bosilsa, turlar shu yerda ochiladi. Taxmin qilingan tur «(taxmin)» deb belgilanadi.
  - Tur noma'lum bo'lsa (tanlanmagan va nomidan taxmin qilinmaydi), qator ajratib ko'rsatiladi: «Xona turini tanlang». ⋮ tugmasi ustida kichik nuqta chiqadi; ekran o'quvchi uchun nomi «Ko'proq — Xona turi tanlanmagan».
  - Tur tanlangach, nuqta yo'qoladi.
  - Nuqta ham, qator ham faqat xona do'konga yuklangandan keyin chiqadi, chunki tanlov o'sha xonaga PATCH qilinadi.
- **Kvartira** (bir nechta xona): «Butun kvartira» kaliti ⋮ da. Boshqa xonalar ⋮ ning «Xonalar» bo'limida (u avvaldan bor edi).
- `RoomTypeChip` va pastki qatordagi bosqich tugmasi olib tashlandi. Yangi komponent: `PhoneMenuRows`.

Telefon qo'llanmasi: **6 qadam.** «Xona chipi» va «bosqich» qadamlari bitta ⋮ qadamiga birlashtirildi (egasi ruxsat bergan variant).

| # | id | tur | Nishon | uz (variantlar ⋮ dagi `data-tour-variant` bo'yicha) |
|---|---|---|---|---|
| 1 | `surface` | do | `scene` | «Devor yoki polga bosing» |
| 2 | `furniture` | do | `floor-mebel` | «Polni bosing → Mebel → buyum» |
| 3 | `menu` | show | `menu` (⋮) | `phone`: «⋮ ichida: bosqich, xona turi, o'lchamlar, ulashish va boshqalar»<br>`phone_untyped`: «⋮ dagi nuqta — xona turini tanlang, halqalar shunga moslashadi. Bosqich ham shu yerda»<br>`phone_flat`: «⋮ ichida: bosqich, xona turi, «Butun kvartira» va boshqa xonalar» |
| 4 | `undo` | show | `undo` | o'zgarmagan |
| 5 | `camera` | show | `camera` | o'zgarmagan |
| 6 | `lock` | show | `lock` | o'zgarmagan (`body_restored` ham) |

Rus va ingliz matnlari i18n fayllarida (`studio.tour.menu.body_phone*`). Desktop ⋮ qadami avvalgidek `body` yoki `body_flat` ni ishlatadi.

Testlar:
- har bir telefon qadamining nishoni sahifada bitta; `stage` va `room-chip` telefonda yo'q;
- qo'llanma oxirigacha o'tadi: turi bor xona (3/6 da `phone`), turi yo'q xona (`phone_untyped`, nuqta bor), kvartira (`phone_flat`), qulf yoqilgan;
- ⋮ qatorlari: bosqich ro'yxati, tur tanlash, ajratilgan qator, «Butun kvartira»;
- pastki qatorda faqat ↶ ↷;
- nuqta tur tanlangach yo'qoladi; desktopda nuqta yo'q.
