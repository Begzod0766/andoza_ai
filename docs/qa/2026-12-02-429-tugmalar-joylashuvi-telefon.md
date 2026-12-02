# #429 «Telefondagi Studio tugmalari joylashuvi» — telefon QA (2026-12-02)

Dizayn: [2026-12-01-studio-tugmalar-joylashuvi-design.md](../superpowers/specs/2026-12-01-studio-tugmalar-joylashuvi-design.md). PR #429, merge `a4e4b7b89`.

> **Prod emas, lokal stack.** Test boshlanganda prod (`andozaai.uz`) javob bermay qoldi.
> Shuning uchun hammasi egasi ishga tushirgan lokal stack'da o'tdi: vite dev, andoza_ai `HEAD 1494c71a3`.
> Bu HEAD bilan #429 merge'i `a4e4b7b89` orasida frontend kodi bir xil, farq faqat `docs/qa`.
> Shuning uchun ko'rinish natijalari prod'dagidek bo'lishi kerak.

## Xulosa

**#429 telefonda asosan dizayndagidek ishlaydi.**

- Tepa qator: ← · kamera · AI · qulf · ? · ⋮. Hammasi sig'adi, bir-birini to'smaydi.
- Pastki qator: bosqich tugmasi («🔧 1/9», «✓ 9/9», «✓ 7/7»), Undo/Redo va burchak (Mebel/Jihozlar) joyida.
- Bosqich ro'yxati yuqoriga ochiladi. Kamera ro'yxati pastga ochiladi.
- Render tepada turadi, barmoq zonasidan uzoq.
- Qo'llanma 7/7 gacha o'tadi.

Lekin bir qo'l bilan ishlashni qiyinlashtiradigan bir nechta ⚠️ bor:

- ochiq halqa pastki qatordagi birinchi bosishni «yutadi»;
- burchak halqasi Redo ustiga tushadi;
- bosqich eslatmasining matni deyarli to'liq kesiladi, ayniqsa ruschada;
- ←, ? va ⋮ tugmalari 40 pt.

Bitta ❌ ham bor. U #429 ga tegishli emas: hammom xonasi qayta ochilganda uning tahrirlari bazadan o'chib ketdi (X1). Uni alohida tekshirish kerak.

## Muhit

| | |
|---|---|
| Qurilma | iOS simulyatori «iPhone 17 Pro (Andoza)», iOS 26.0, 402×874 pt |
| Prod bundle | Uzilishdan oldin **`index-DLQsC2m6.js`** edi (09:4x). 09:58 dan beri `andozaai.uz` 443/80 portda ulanishni rad etyapti (tashqi tekshiruvda ham ECONNREFUSED) |
| Studio | Lokal vite dev (`http://localhost:5173`, faqat `::1`), andoza_ai `1494c71a3` |
| Backend | Lokal docker `andoza_ai-api-1` (`http://localhost:8000`, environment=development) |
| Ilova | Mobil `main` `3495e56` (1.0.4+37, #76 «iOS tez ikkinchi tap» ichida), debug build, lokal `--dart-define` bilan |
| Ilova nusxasi | Alohida bundle id **`uz.andozaai.app.qa429`** («Andoza QA»). Sababi: egasining ilovasiga o'rnatilsa, uning prod tokeni lokal backend'dan 401 olib, `checkAuth → clearSession` bilan o'chib ketardi. Egasining `uz.andozaai.app` ilovasi va kirishi tegilmadi |
| Akkaunt | Lokal mehmon rejimi o'chiq (`POST /auth/guest` → 503). Egasining roziligi bilan **lokal bazada test akkaunti** ochildi (test login/parol, haqiqiy ma'lumot yo'q) |
| Sinov loyihalari | Lokal bazada: «Hammom» 5.0 m² (9 bosqich) va «Yotoqxona» 14.0 m² (7 bosqich), ikkalasi wizard'dan |
| Til | uz → ru → en → **uz** (oxirida uz'ga qaytarildi) |
| Pullik tugmalar | AI va Render bosilmadi |

### Lokal muhit cheklovlari

- 3D katalog bo'sh: mebel va vanna/dush yo'q. Kir yuvish mashinasi oddiy quti bo'lib chizildi.
- Katalog bo'sh bo'lgani uchun qo'llanmada Mebel qadami yo'q: **7 qadam**, prod'da 8 ta edi.
- AI, S3 va SMS kalitlari bo'sh. AI va render tekshirilmadi, rasm yuklash ishlamasligi mumkin.
- Lokal stack'ni bir vaqtda boshqa sessiya ham ishlatdi: backend loglarida boshqa test foydalanuvchisi va tez-tez `room_type` PATCH'lari bor.

## Natijalar

| # | Tekshiruv | Natija | Nima ko'rildi |
|---|---|---|---|
| 1 | Tepa qator sig'adimi, to'smaydimi | ✅ | ← (4–44), kamera (138–182), AI (190–234), qulf (242–286), ? (298–338), ⋮ (346–386), hammasi y 70–114. Oralig'i 6–12 pt, bir-birini to'smaydi (01) |
| 1 | Bosiladigan joy ≥ 44 pt | ⚠️ | Kamera, AI, qulf `h-11 w-11` = 44 pt ✅. **? va ⋮ `w-10 h-10` = 40 pt** (`StudioPage.tsx:742`, menyu). Ilovadagi ← ham 40 pt |
| 1 | Kamera ro'yxati pastga ochiladi, tugmalarni to'smaydi | ✅ | 360 va 1–4-kamera x 138–260, y 122–346. Tepa qator ochiq qoladi. Ro'yxat ochilganda Render qatori yashiriladi (12) |
| 2 | Bosqich tugmasi: belgi va k/N | ✅ | Hammom: «🔧 1/9», «🧱 2/9», «🖌 4/9», «💧 7/9». Yotoqxona: «🧱 1/7» (Suvoq'dan boshlanadi). «Tayyor xona»: «✓ 9/9» (11) va «✓ 7/7» (04). Tugma 88×44 pt |
| 2 | Ro'yxat yuqoriga ochiladi, belgi va nom | ✅ | Hammom: 9 bosqich va Tayyor xona, x 12–220, y 400–777 (02). Yotoqxona: 7 va Tayyor xona (03). Har qatorda belgi va to'liq nom bor. Ro'yxat Undo/Redo'ni to'smaydi. ⚠️ qator balandligi ~37 pt |
| 2 | Undo/Redo va «+» joyida | ✅ / ⚠️ | Undo (107–152) va Redo (155–200), 44 pt, y 783–828. Burchak: hammomda Mebel va Jihozlar, yotoqxonada faqat Mebel. Yopiq doiralar **~34 pt**. Ochilgan burchak halqasi Redo ustiga tushadi (W2) |
| 3 | Bir qo'l: devor → material → Undo | ⚠️ | Ishladi: devor → Rang → Krem, «Saqlandi» (07), Undo bilan qaytdi (08). Lekin: (a) halqa bosilgan joydan ~65 pt **yuqorida** ochiladi, material «qiyin» zonaga tushadi (pastdagi jadval); (b) halqa ochiq turganda Undo'ni **ikki marta** bosish kerak, birinchisi faqat halqani yopadi (W1) |
| 3 | Bosqich almashtirish | ⚠️ | Bosqich tugmasi «cho'zilib» zonada (pastki chap). Ro'yxatning yuqori qatorlari (Quvurlar, Suvoq) «qiyin» zonada. Halqa ochiq bo'lsa, birinchi bosish bu yerda ham yo'qoladi |
| 4 | Eslatma pastki qator ustida bir qatorda, faqat biror narsa yashirilganda | ✅ | Bo'yoq yashirilganda chiqmadi (dizayn bo'yicha faqat elektr, jihoz, chiroq va mebel hisoblanadi). Kir yuvish mashinasi qo'yilgach Suvoq bosqichida chiqdi: x 12–330, y 742–776, bitta satr (10) |
| 4 | Eslatma matni | ⚠️ | uz: «Bu bosqichda santexnika jih…» (10). ru: «На этом этапе ещё …»: nima yashirilgani umuman ko'rinmaydi (19). Uzun tugma matni («Tayyor xonani ko'rish», «Показать готовую комнату») asosiy matnga joy qoldirmayapti (W3) |
| 4 | «Tayyor xona»da yo'q | ✅ | ✓ 9/9 da eslatma yo'q (11) |
| 4 | «To'liq / Tayyor xonani ko'rsat» ishlaydi | ✅ | Bosilganda «Tayyor xona» ochildi, kir mashinasi va plintus ko'rindi (11) |
| 5 | Oddiy 3D: xona pastroq va kattaroq | ✅ | Hammom (5 m²) y 242–705, poli y 455–705. Yotoqxona (14 m²) y 293–738. Devor va pol ekranning o'rta-pastki qismida. Kodda `PHONE_ZOOM 1.08`, `PHONE_SHIFT 0.08`. Eski build bilan yonma-yon solishtirilmadi |
| 5 | Qotirilgan kameralar va 360 o'zgarmagan | ✅ | `PhoneFraming` faqat telefondagi oddiy ko'rinishda yoqiladi (kod). 1-kamera (13) va 360 (14) odatdagidek, chiqqanda xona avvalgi joyida |
| 5 | Render qayerda, tasodifan bosilmaydimi | ✅ | 1-kamera: «9:16 / 16:9» yonida, x 110–187, y 162–208 (13). 360: tepa chap, x 12–89, y 128–173 (14). Ikkalasi ham «qiyin» zonada, pastki qatordan uzoq. **Render bosilmadi** |
| 6 | Halqa yozuvlari 11 px va o'qiladi | ✅ / ⚠️ | Qisqa yozuvlar aniq o'qiladi: Rang, Krem, Kafel, Boyler, Plintus (06). Uzunlari kesiladi: «Santex…», «Boshq…», «Kir yu…», «Sovuq …», «Iliq bej»ning «j» si, «Sarg'ish» ikki chetdan (06, 26). ru: «Санте…», «Элект…» (18). en: «Plumbi…», «Electri…» |
| 6 | Uch tilda | ✅ / ⚠️ | ru bosqich ro'yxati to'liq sig'adi. ru burchakda «Сантехприборы» sig'maydi: «…техприбо…» (20, #427 QA'dagi B ham shu). en burchak «Fixtures», «Furniture» sig'adi (21). Til uz'ga qaytarildi |
| 7 | Qo'llanma: stage, stage-list, undo, camera, lock, arc | ✅ | Yangi akkauntda o'zi boshlandi. 1 devorga tap → 2 bosqich (pastdagi tugmani ko'rsatdi) → ro'yxat (yuqoriga) → 3 ⋮ → 4 undo/redo (pastda, 16) → 5 qulf → 6 kamera → 7 ? → «Tushunarli» (17). Hamma qadam tugmani yangi joyida topdi. «arc» (Mebel qadami) katalog bo'sh bo'lgani uchun chiqmadi (15) |

### Bir qo'l: bosh barmoq zonalari

Model: o'ng bosh barmoq asosi taxminan (380, 860) pt nuqtada. Masofa ≤ 300 pt bo'lsa **oson**, 300–450 bo'lsa **cho'zilib**, > 450 bo'lsa **qiyin**.
Bu taxminiy model, haqiqiy qo'l va telefon ushlashga qarab o'zgaradi.

| Narsa (markazi, pt) | Masofa | Zona |
|---|---|---|
| ←, kamera, AI, qulf, ?, ⋮ (y 92) | 768–848 | qiyin (dizayn bo'yicha shunday bo'lishi kerak) |
| Bosqich tugmasi (56, 805) | 329 | cho'zilib |
| Undo (130, 805) | 256 | oson |
| Redo (177, 805) | 210 | oson |
| Mebel burchak (300, 816) / Jihozlar (377, 738) | 91 / 122 | oson |
| Eslatma tugmasi (256, 758) | 161 | oson |
| Hammom: devorning tepasi (300, 300) | 566 | qiyin |
| Hammom: devorning o'rtasi (320, 470) | 395 | cho'zilib |
| Hammom: chap devor (100, 420) | 522 | qiyin |
| Hammom: pol markazi (200, 580) / old cheti (220, 680) | 333 / 241 | cho'zilib / oson |
| Yotoqxona: pol markazi (200, 620) / devor (310, 420) | 300 / 446 | oson / cho'zilib |
| Devor halqasi: Rang (239, 406), Krem (291, 385) | 475–483 | **qiyin** |
| Bosqich ro'yxati: Quvurlar (80, 422) / Tayyor xona (90, 755) | 531 / 308 | qiyin / cho'zilib |
| Render, kamera rejimida (148, 185) | 714 | qiyin (tasodifan bosilmaydi) |

**Xulosa:** Undo, Redo, burchak va eslatma qo'lni siljitmasdan bosiladi.

Qo'lni siljitish kerak bo'ladigan joylar:
- devorning yuqori yarmi va chap devor;
- devor halqasidan material tanlash, chunki halqa bosilgan joydan yuqorida ochiladi;
- bosqich ro'yxatining yuqori qismi.

Pol va devorning pastki qismi «oson» yoki «cho'zilib» zonada.

### Qo'shimcha: #427 xona turi menyulari (qisqa)

| Xona | Devor | Pol | Burchak | Natija |
|---|---|---|---|---|
| Hammom | Kafel, Rang, Santexnika, chetda «Boshqalar» va Elektr (05). Rang esda qolgani uchun markazda | — | Mebel va Jihozlar | ✅ |
| Yotoqxona | Rang, Oboy, Elektr, Eshik, «Boshqalar» (22). «Boshqalar» ichida Kafel va Yangi xona (23) | Parket, Plintus, Pol paneli, «Boshqalar» (24) | Faqat Mebel | ✅ |
| Shift | Bu kamera burchagidan ko'rinmadi, tekshirilmadi | | | — |
| ru «Сантехприборы» | Burchakda sig'maydi (20) | | | ⚠️ |

### Qo'shimcha: quvur o'sishi va quvur kartasi

| Tekshiruv | Natija | Nima ko'rildi |
|---|---|---|
| Kir mashinasi qo'yilganda quvur o'sadimi | ⚠️ qisman | Santexnika halqasidan (26) «Kir yuvish mashinasi» o'ng devorga qo'yildi. Quvurlar bosqichida uning ikki suv nuqtasi chiqdi (25). Quvur yo'li chizilmadi: buning uchun Santexnika panelidagi «Quvur yo'llarini ko'rsatish» kerak. Telefonda Quvurlar bosqichining panelini ochish yo'lini topa olmadim: burchakdagi «Jihozlar paneli» bosqichni 7/9 ga o'tkazadi, devor halqasida va ⋮ menyuda panel yo'q |
| Gorizontal magistral bosilsa karta ochiladimi | — | Quvur chizilmagani uchun tekshirib bo'lmadi |
| ✕ dan keyin darhol boshqa quvur (#76) | — | Tekshirib bo'lmadi. Lokal build #76 ni o'z ichiga oladi (mobil `main` `3495e56`) |
| Tez taplardan keyin kamera siljimaydimi | — | Quvursiz tekshirilmadi. Bitta yon kuzatuv: halqani yopgan bosishdan keyin tez bosilgan ikkinchi tap bir marta yetib bormadi (bosqich tugmasi) |

## ⚠️ va ❌ kuzatuvlar

| # | Nima | Kimga tegishli | Izoh |
|---|---|---|---|
| **X1 ❌** | **Hammom xonasining tahrirlari bazadan o'chdi.** Rang, ikki kir mashinasi va boshqalar 05:24–05:31 da saqlangan edi. Xona ruscha qayta ochilganda (05:40:23) `PATCH /rooms/{id}` `state`ni butunlay `{"layoutPos": {"x": 0, "z": 0}}` bilan almashtirdi. Keyingi ochilishda (en) xona bo'sh edi: bo'yoq ham, mashinalar ham yo'q | Web Studio, #429 ga tegishli emas | Dalil: SQL log `UPDATE rooms SET state=… '{"layoutPos": …}'` va bazada `surfaces={}`, `state` faqat `layoutPos`. Kod: `ThreeDPage.tsx:921–943` dagi «backfill» `layoutPos` yo'q xonaga `{...room.state, layoutPos}` yozadi, API esa `state`ni to'liq almashtiradi. Bu safar `room.state` bo'sh yoki eskirgan bo'lgan. 05:31 dagi oxirgi avtosaqlashda `layoutPos: null` edi. `layoutPos` saqlangandan keyin qayta ochish ma'lumotni o'chirmadi (tekshirildi). Faqat lokalda ko'rildi; prod'da ham bo'lishi mumkin, chunki kod bir xil. Alohida tekshirish kerak |
| W1 | Halqa ochiq bo'lsa, pastki qatordagi birinchi bosish (Undo, bosqich) faqat halqani yopadi. Amal ikkinchi bosishda bajariladi | #429 / halqa menyu | Bir qo'l ssenariysida har safar bitta ortiqcha bosish. Foydalanuvchi «Undo ishlamadi» deb o'ylashi mumkin |
| W2 | Burchakdagi Jihozlar halqasi ochilganda «Sochiq quritgich» (x 163–213, y 791–840) Redo (155–200) ustiga tushadi. Pastki doiralar WebView chetida (y≈840) kesiladi. Ochiq burchak eslatma tugmasini ham to'sadi (09) | Burchak menyusi (#426/#429) | Dizayndagi anti-maqsad: «ochilgan ro'yxat boshqa tugmalar ustiga tushmasin». Ochiq paytda bosqich va undo xiralashadi |
| W3 | Bosqich eslatmasining matni kesiladi: uz «…santexnika jih…», ru «На этом этапе ещё …» | `StageBanner compact` | Telefonda nima yashirilgani bilinmaydi. Tugma matnini qisqartirish yoki ikki satrga ruxsat berish kerak bo'lishi mumkin |
| W4 | Halqadagi uzun yozuvlar kesiladi (Santex…, Boshq…, Kir yu…, Sovuq …, Санте…, Plumbi…) | `SurfaceRadialMenu` | 11 px o'qiladi, lekin so'zning yarmi ko'rinmaydi. Belgi yordam beradi. Haqiqiy telefonda ham xuddi shunday bo'ladi (pt bir xil) |
| W5 | Kichik bosiladigan joylar: ? va ⋮ 40 pt, burchak doiralari ~34 pt, bosqich ro'yxati qatori ~37 pt | #429 / Studio | Dizayndagi «< 44 pt bo'lmasin» sharti |
| W6 | Undo xona birinchi ochilganda (yangi yotoqxona, qo'llanmadan keyin hammom) hech qanday tahrirsiz yoniq. Bosilsa hech narsa o'zgarmaydi | Studio tarixi | #424 dagi «bo'sh undo qadami»ga o'xshaydi, lekin qo'llanmaga bog'liq emas |
| W7 | ru «Сантехприборы» burchakda sig'maydi | #427 QA'dagi B | Hali ham bor |

## Holat

- Lokal bazada test akkaunti va ikki sinov loyihasi (Hammom, Yotoqxona) qoldi. Prod'ga tegilmadi.
- Prod'dagi hammom sinov loyihasi (oldingi urinishda egasining akkauntida ochilgan) o'chirilmadi. Server qaytgach, egasidan so'raladi.
- Simulyatorda «Andoza QA» (`uz.andozaai.app.qa429`) ilovasi qoldi. Olib tashlash uchun egasining roziligi kutilyapti. Egasining ilovasi o'zgarmadi.
- Lokal docker stack o'zgartirilmadi.
- Simulyator o'chirildi.

## Rasmlar

| | |
|---|---|
| 01 Asosiy ko'rinish: tepa va pastki qator (hammom 1/9) | ![01](img/2026-12-02-429-tugmalar-joylashuvi-telefon-01-asosiy-korinish.jpg) |
| 02 Bosqich ro'yxati yuqoriga ochildi (hammom, 9) | ![02](img/2026-12-02-429-tugmalar-joylashuvi-telefon-02-bosqich-royxati-yuqoriga.jpg) |
| 03 Yotoqxona: 7 bosqich | ![03](img/2026-12-02-429-tugmalar-joylashuvi-telefon-03-yotoqxona-7-bosqich.jpg) |
| 04 Yotoqxona: «✓ 7/7» | ![04](img/2026-12-02-429-tugmalar-joylashuvi-telefon-04-yotoqxona-tayyor-7-7.jpg) |
| 05 Hammom devor halqasi | ![05](img/2026-12-02-429-tugmalar-joylashuvi-telefon-05-devor-halqasi.jpg) |
| 06 Rang halqasi, 11 px yozuvlar | ![06](img/2026-12-02-429-tugmalar-joylashuvi-telefon-06-rang-halqasi-yozuvlar.jpg) |
| 07 Krem qo'llandi, «Saqlandi» | ![07](img/2026-12-02-429-tugmalar-joylashuvi-telefon-07-krem-qollandi.jpg) |
| 08 Undo'dan keyin | ![08](img/2026-12-02-429-tugmalar-joylashuvi-telefon-08-undo-keyin.jpg) |
| 09 Burchak halqasi Redo ustida | ![09](img/2026-12-02-429-tugmalar-joylashuvi-telefon-09-burchak-halqasi-redo-ustida.jpg) |
| 10 Eslatma (uz) | ![10](img/2026-12-02-429-tugmalar-joylashuvi-telefon-10-eslatma-uz.jpg) |
| 11 Tayyor xona «✓ 9/9» | ![11](img/2026-12-02-429-tugmalar-joylashuvi-telefon-11-tayyor-xona-9-9.jpg) |
| 12 Kamera ro'yxati pastga | ![12](img/2026-12-02-429-tugmalar-joylashuvi-telefon-12-kamera-royxati.jpg) |
| 13 1-kamera va Render | ![13](img/2026-12-02-429-tugmalar-joylashuvi-telefon-13-1-kamera-render.jpg) |
| 14 360 va Render | ![14](img/2026-12-02-429-tugmalar-joylashuvi-telefon-14-360-render.jpg) |
| 15 Qo'llanma 2/7: bosqich | ![15](img/2026-12-02-429-tugmalar-joylashuvi-telefon-15-qollanma-2-7-bosqich.jpg) |
| 16 Qo'llanma 4/7: undo | ![16](img/2026-12-02-429-tugmalar-joylashuvi-telefon-16-qollanma-4-7-undo.jpg) |
| 17 Qo'llanma 7/7 | ![17](img/2026-12-02-429-tugmalar-joylashuvi-telefon-17-qollanma-7-7.jpg) |
| 18 ru devor halqasi | ![18](img/2026-12-02-429-tugmalar-joylashuvi-telefon-18-ru-devor-halqasi.jpg) |
| 19 ru eslatma | ![19](img/2026-12-02-429-tugmalar-joylashuvi-telefon-19-ru-eslatma.jpg) |
| 20 ru burchak «Сантехприборы» | ![20](img/2026-12-02-429-tugmalar-joylashuvi-telefon-20-ru-burchak-santexpribory.jpg) |
| 21 en burchak | ![21](img/2026-12-02-429-tugmalar-joylashuvi-telefon-21-en-burchak.jpg) |
| 22 Yotoqxona devor halqasi | ![22](img/2026-12-02-429-tugmalar-joylashuvi-telefon-22-yotoqxona-devor.jpg) |
| 23 Yotoqxona «Boshqalar» | ![23](img/2026-12-02-429-tugmalar-joylashuvi-telefon-23-yotoqxona-boshqalar.jpg) |
| 24 Yotoqxona pol halqasi | ![24](img/2026-12-02-429-tugmalar-joylashuvi-telefon-24-yotoqxona-pol.jpg) |
| 25 Quvurlar: mashinaning suv nuqtalari | ![25](img/2026-12-02-429-tugmalar-joylashuvi-telefon-25-quvurlar-nuqtalar.jpg) |
| 26 Santexnika halqasi | ![26](img/2026-12-02-429-tugmalar-joylashuvi-telefon-26-santexnika-halqasi.jpg) |
