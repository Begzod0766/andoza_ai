# #436 «Mebel pol va devor halqalarida» — telefon QA (2026-12-02)

PR: andoza_ai#436 (draft, merge qilinmagan), branch `feat/studio-furniture-in-rings`, HEAD **`0d01cf80c`**.
Spec: [2026-12-02-mebel-pol-devor-halqasida-design.md](../superpowers/specs/2026-12-02-mebel-pol-devor-halqasida-design.md).

## Xulosa

**Ma'lumot darajasida #436 telefonda spec'dagidek ishlaydi.**
- Pol bosilganda devorga bog'liq mebel eng yaqin devorga taqaladi.
- Devor bosilganda osma mebel bosilgan balandlikka osiladi va derazaga tushmaydi.
- Burchakdan qo'shilgan osma mebel 150 sm ga osiladi.
- Osma mebel bo'lmasa, devor halqasida «Mebel» chiqmaydi.
- Qayta ochishda hammasi joyida qoladi.
- #427, #429 va #432 qoidalari buzilmagan, qo'llanma 8/8 o'tadi.

**Muhim: halqalardagi «Mebel» PR HEAD'ida hali ulanmagan.**
- Draft tavsifida shunday yozilgan va telefonda ham tasdiqlandi: HEAD'da devor halqasida osma model bo'lsa ham «Mebel» yo'q (09).
- 1–3 bandlar `0d01cf80c` commit'ini vaqtincha bekor qilib (`git revert --no-commit`, commit qilinmadi) tekshirildi. PR muallifi skrinshotlarni xuddi shu ulanish bilan olgan.

❌ yo'q. ⚠️ bor: erkin mebelni «aynan nuqtaga» qo'yish va osma mebelni sudrash test modellari bilan to'liq tasdiqlanmadi (pastda).

## Muhit

| | |
|---|---|
| Qurilma | iOS simulyatori «iPhone 17 Pro (Andoza)», 402×874 pt |
| Ilova | «Andoza QA» (`uz.andozaai.app.qa429`), mobil `main` `3495e56`. `STUDIO_BASE_URL` alohida vite portiga qaratib qayta build qilindi. Egasining ilovasi tegilmadi |
| Studio | #436 worktree'idan (`~/Projects/andoza_ai-qa436`) alohida vite dev server. Egasining 5173 dagi `local-run` serveri va docker stack'i tegilmadi |
| API | Egasining docker'i `:8000`, o'zgartirilmadi |
| Akkaunt | Lokal test akkaunti (oldingi QA'dan) |
| Til | uz |
| Pullik | AI va Render bosilmadi |

### Sharoit bo'yicha muhim eslatmalar

1. **CORS.** Lokal API faqat `localhost:5173` ga ruxsat beradi, 5174 ni rad etadi (preflight 400).
   - Shuning uchun vite `VITE_API_URL=/api/v1` va kuzatilmaydigan `vite.qa.config.ts` bilan ishga tushirildi: `/api` va `/media` proxy, `changeOrigin: false`.
   - Shunda so'rovlar va media URL'lari vite porti orqali, bir xil origin'dan keladi.
   - Bu sozlamadan oldin birinchi ochilishda Studio xonani yuklay olmadi: chip yo'q, burchak to'liq menyu edi. Bu PR'ning emas, sharoitning muammosi.
2. **WebView keshi.** Studio yuklangan modellarning nusxasini WebView IndexedDB'sida saqlaydi.
   - Birinchi urinishda CORS bilan bloklangan URL'lar keshda qolib, modellar chizilmadi.
   - Kesh o'chirilmadi, uning o'rniga yangi origin ishlatildi: vite 5174 → 5175 → 5176, har biriga ilova qayta build qilindi.
   - Server'dan o'chirilgan model bir xil origin'da keshdan ko'rinishda davom etadi. Shuning uchun 3-band toza (yangi) origin'da tekshirildi.
3. **Simulyator boshqa sessiya bilan bo'lingan.** PR #437 sessiyasi bir vaqtning o'zida shu simulyatorda Safari'da ishladi.
   - Bir marta ekran Safari'ga o'tib ketdi va bitta begona tap tushdi.
   - Bu QA natijalariga ta'sir qilmadi. Ilova ham, Studio ham o'z holatida qoldi.

### Katalog qanday to'ldirildi

- Lokal bazada 3D katalog bo'sh. Admin yoki sotuvchi yo'li test akkauntga yopiq. Bazaga to'g'ridan-to'g'ri SQL yozilmadi.
- Uning o'rniga **foydalanuvchining oddiy «Yuklanganlar» yo'li** ishlatildi: test akkaunt nomidan `POST /api/v1/user-models` bilan repodagi namuna GLB'lar yuklandi.

| Nomi | GLB | `category` | `placement` | Kutilgan roli |
|---|---|---|---|---|
| QA kravat | `frontend/public/models/couch_84.glb` | karavot | pol | devorga taqaladi (bed) |
| QA jurnal stoli | `frontend/public/models/table_boconcept_hauge.glb` | stol | pol | erkin (coffee_table) |
| QA devor javoni | `backend/media/models/…/79f5feaf….glb` | javon | devor | osiladi (shelf) |

- Halqalarda ular «Yuklanganlar» guruhida chiqdi: o'z xonasi va «Boshqa xonalar» guruhlari katalog bo'shligi uchun yo'q.
- Oxirida uchala model API orqali o'chirildi (`DELETE /user-models/{id}` → 204).
- Sinov xonasidagi joylashtirilgan nusxalar o'sha lokal test xonasida qoldi.

**Test modellarining kamchiligi:** stol GLB'si millimetrda, javon GLB'si aslida 2.4×2.7 m shkaf. Yuklash metama'lumoti (`size_*`, `scale`) bilan WebView'dagi chizilish birinchi origin'larda mos kelmadi: kesh eski metama'lumotni ushlab turdi. Shuning uchun ba'zi rasmlarda mebel ulkan ko'rinadi (14, 15). Toza origin'da (5176) `scale` qo'llandi va javon to'g'ri, 0.79×0.21 m chizildi (07).

## Natijalar

Xona: «Yotoqxona» 4.0×3.5 m, wizard'dan ochilgan (`d3219e0e…`). Koordinatalar xona markazidan, mm.

| # | Tekshiruv | Natija | Nima ko'rildi |
|---|---|---|---|
| 1a | Pol → Mebel: halqadagi o'rni | ✅ | Parket → **Mebel** → Plintus → Pol paneli → Boshqalar (01). Ichida faqat `pol` modellar bor: QA jurnal stoli, QA kravat. Devor javoni yo'q (02) |
| 1b | Devorga bog'liq mebel eng yaqin devorga | ✅ | O'ng devor yonida pol bosildi → kravat C devorga orqasi bilan taqaldi: `x=640, y=710`, burilish π, orqa cheti devorgacha ~40 mm (03). Birinchi urinishda boshqa nuqtadan bosilganda A devorga taqaldi (`y=-710`, burilish 0) |
| 1c | Erkin mebel aynan nuqtaga | ⚠️ tasdiqlanmadi | Stol bosilgan joyga emas, chap tomonga tushdi (`x=-1608, y=804`, burilish π/2). Sabab test modelida: kesh uni 6.25×6.20 m deb hisobladi, 14 m² xonada bunday narsaga bo'sh joy yo'q, shuning uchun eski `nextFurnitureSpot` qoidasiga qaytdi (spec bo'yicha to'g'ri xatti-harakat). To'g'ri o'lchamli erkin model bilan qayta tekshirish kerak |
| 2a | Devor → Mebel: halqadagi o'rni | ✅ | Rang, Oboy, Elektr → **Mebel** → Oyna, Eshik (04). Ichida faqat osma model (05) |
| 2b | Bosilgan balandlikka osiladi | ✅ | A devorning yuqori qismi bosildi → `wallId: A`, `elevationMm: 1433`, metama'lumotda balandlik 0.9 m bo'lgani uchun o'rtasi ≈1.88 m (06) |
| 2c | Deraza ustiga tushmaydi | ✅ | C devorga deraza qo'shildi (tokchasi 1.46 m, balandligi 1.2 m, kengligi 0.9 m). Javon deraza yonidagi nuqtada osildi: `x=375`, 1486–2386 mm. Uning chap cheti derazaning chetidan 5 mm narida, ya'ni surib qo'yilgan. Ekranda deraza yonida, ustiga chiqmagan (07). Rozetka bilan tekshirilmadi |
| 2d | Sudralganda devordan ajralmaydi | ⚠️ qisman | Birinchi sudrash: javon A devorda qoldi (`wallId: A`), devor bo'ylab `x=0 → -797` surildi, lekin balandligi 1300 → 100 mm ga tushdi. Men asosan yonga sudragan edim, va o'sha paytdagi model 2.7 m bo'lib, ko'p joyni egallagan (14). Ikkinchi urinishda (to'g'ri o'lchamli javon) ishora kamerani aylantirdi, javon joyidan siljimadi. Kichik model bilan aniq sudrash keyin qayta tekshirilishi kerak |
| 3 | Osma mebel bo'lmasa, devor halqasida «Mebel» yo'q | ✅ | Toza origin'da faqat `pol` modellar bilan: Rang, Oboy, Elektr, Oyna, Eshik, «Mebel» yo'q (08) |
| 4 | Burchakdagi Mebel → `devor` 150 sm | ✅ | Burchak → Yuklangan (10) → QA devor javoni → `wallId: A`, `x=0`, `y=-1600` (devorga taqalgan), `elevationMm: 1300`. Balandligi 0.4 m bo'lgani uchun o'rtasi **1500 mm** |
| 5 | Yopib qayta ochish | ✅ | Kravat va ikkala osma javonning `x`, `y`, `wallId`, `elevationMm` qiymatlari qayta ochishdan keyin ham bir xil. Javonlar balandlikda chizildi (13). #433 dagi `state` saqlanishi bilan birga ishlaydi |
| 6a | #432 chip, #427 burchak | ✅ | «🛏 Yotoqxona» chipi, «✓ 7/7», burchakda faqat Mebel (15) |
| 6b | #429 joylashuvi | ✅ | Tepa va pastki qator o'zgarmagan |
| 6c | Qo'llanma | ✅ | 8/8: 2-qadam burchakdagi Mebel orqali (11), oxirida «Mashqda qo'shilgan mebel qoldirilsinmi?» → «Olib tashlash», mashq mebeli o'chdi, Undo o'chiq (12). Katalog bo'sh bo'lsa qadam 7 ta (Mebel qadamisiz) |
| 6d | HEAD'da (ulanishsiz) | ✅ | Devor halqasida «Mebel» yo'q (09). Burchakdan osish va osma mebelni chizish ishlaydi |

### ⚠️ kuzatuvlar

| # | Nima | Izoh |
|---|---|---|
| K1 | Halqa ulanishi PR'da yo'q | Draft tavsifida shunday. Pastki qator PR'idan keyin rebase va ulanish kerak, so'ng 1–3 ni haqiqiy HEAD'da qayta ko'rish kerak |
| K2 | Erkin mebel va sudrash to'liq tasdiqlanmadi | Test modellarining o'lchami tufayli (1c, 2d). Haqiqiy katalog yoki to'g'ri o'lchamli GLB bilan qayta tekshirish kerak |
| K3 | Modeli o'chirilgan yoki topilmagan osma mebel umuman chizilmadi, quti ham chiqmadi | Spec'da «model yuklanguncha quti» deyilgan. O'chirilgan model bu holatga kirmasligi mumkin, lekin foydalanuvchi mebelini ko'rmaydi va uni o'chira olmaydi |
| K4 | Server'dan o'chirilgan yuklangan model WebView keshida qoladi | Halqada va 3D'da ko'rinishda davom etadi. #436 ga emas, «Yuklanganlar» keshiga tegishli |

## Holat

- #436 worktree'i (`~/Projects/andoza_ai-qa436`) HEAD `0d01cf80c` da toza. Vaqtinchalik revert va `vite.qa.config.ts` olib tashlandi.
- Vite serverlari (5174, 5175, 5176) to'xtatildi.
- Yuklangan uchta test modeli o'chirildi.
- Lokal bazada «Yotoqxona» sinov xonasi va undagi mebel nusxalari qoldi.
- «Andoza QA» ilovasi oxirgi build'da (`STUDIO_BASE_URL=localhost:5176`, endi ishlamaydigan port) qoldi. Asosiy sessiya master holatiga qaytarish shart emas dedi.
- Simulyatorni PR #437 sessiyasi ishlatayotgani uchun o'chirmadim, unga bo'shaganini xabar qildim.

## Rasmlar

| | |
|---|---|
| 01 Pol halqasi: Parket → Mebel → Plintus | ![01](img/2026-12-02-436-mebel-halqada-telefon-01-pol-halqasi-mebel.jpg) |
| 02 Pol Mebel → Yuklanganlar: faqat pol modellar | ![02](img/2026-12-02-436-mebel-halqada-telefon-02-pol-mebel-yuklanganlar.jpg) |
| 03 Kravat o'ng devorga taqaldi | ![03](img/2026-12-02-436-mebel-halqada-telefon-03-kravat-ong-devorga.jpg) |
| 04 Devor halqasi: Elektr → Mebel | ![04](img/2026-12-02-436-mebel-halqada-telefon-04-devor-halqasi-mebel.jpg) |
| 05 Devor Mebel: faqat osma | ![05](img/2026-12-02-436-mebel-halqada-telefon-05-devor-mebel-faqat-osma.jpg) |
| 06 Bosilgan balandlikka osildi (model ulkan, test modeli) | ![06](img/2026-12-02-436-mebel-halqada-telefon-06-devorga-osildi.jpg) |
| 07 Deraza yonida, ustiga tushmay osildi (to'g'ri o'lcham) | ![07](img/2026-12-02-436-mebel-halqada-telefon-07-deraza-yonida-osildi.jpg) |
| 08 Osma model yo'q → devor halqasida Mebel yo'q | ![08](img/2026-12-02-436-mebel-halqada-telefon-08-osma-yoq-mebel-yoq.jpg) |
| 09 HEAD (ulanishsiz): devor halqasida Mebel yo'q | ![09](img/2026-12-02-436-mebel-halqada-telefon-09-head-ulanishsiz.jpg) |
| 10 Burchak → Yuklangan | ![10](img/2026-12-02-436-mebel-halqada-telefon-10-burchak-yuklanganlar.jpg) |
| 11 Qo'llanma 2/8: Mebel | ![11](img/2026-12-02-436-mebel-halqada-telefon-11-qollanma-2-8-mebel.jpg) |
| 12 Qo'llanma oxiri: mashq mebeli | ![12](img/2026-12-02-436-mebel-halqada-telefon-12-qollanma-oxiri.jpg) |
| 13 Qayta ochishda osma javonlar joyida | ![13](img/2026-12-02-436-mebel-halqada-telefon-13-qayta-ochish.jpg) |
| 14 Sudralgan javon (2.7 m test modeli) | ![14](img/2026-12-02-436-mebel-halqada-telefon-14-sudralgan-javon.jpg) |
| 15 Chip va burchak; test modeli asl o'lchamida | ![15](img/2026-12-02-436-mebel-halqada-telefon-15-yangi-yotoqxona-chip.jpg) |
