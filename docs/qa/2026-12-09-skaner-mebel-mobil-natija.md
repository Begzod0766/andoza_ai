# Skanerdagi mebel «Sizniki» — mobil QA (375×812), 2026-12-10

**Muhit:** hammasi lokal edi:
- backend: uvicorn, lokal Postgres va Redis (docker);
- frontend: Vite dev server;
- katalog: lokal seed (CC0 va CC BY modellar, 35 ta GLB).

Prod bazasi va S3'ga tegilmadi.

**Test xonasi:** yotoqxona, 4.2×3.6 m. `room_scan` qo'lda yozilgan, 8 ta obyekt:
- karavot, tumbochka, shkaf, divan, stol;
- televizor va uning ostidagi tumba;
- past ishonchli «other».

Skrinshotlar Playwright orqali haqiqiy Chrome oynasida olindi (viewport 375×812, DPR 2). Headless rejimda WebGL ishlamadi.

| Fayl | Nima ko'rinadi |
|---|---|
| `01-skanerda-topildi.png` | Xona birinchi ochilganda ko'rib chiqish varag'i o'zi ochiladi: belgilangan qatorlar, «Boshqa model», «O'chirish». Tugmalar 44px. |
| `01b-skanerda-topildi-pasti.png` | Varaqning pastki qismi: divan va televizor uchun «Katalogda mos model yo'q» (belgilanmagan), «Boshqa — tanilmadi». |
| `02-xonada-sizniki.png` | «Xonaga qo'shish (5)» bosilgandan keyin 5 ta narsa xonada. Hammasi tik turibdi, xona ichiga qaragan, devorga taqalgan. |
| `03-karta-sizniki-qoladi.png` | Karavot tanlangan. Kartada «Sizniki» belgisi, «Sizniki — xarid yo'q» yozuvi va uchta tanlov: **Qoladi** / Almashtiriladi / Olib tashlanadi. |
| `04-almashtiriladi-katalog.png` | «Almashtiriladi» bosilganda katalog tanlagichi o'sha toifada (Mebel) ochiladi. |
| `05-olib-tashlanadi-xonada.png` | «Olib tashlanadi» bosilgach karavot xonadan yashirindi va tanlov olib tashlandi. |
| `06-menyu.png` | ⋮ menyusi, ichida «Skanerdagi narsalar» qatori. |
| `07-skanerdagi-narsalar-holati.png` | ⋮ → «Skanerdagi narsalar». «Sizniki» bo'limida har bir narsaning holati ko'rinadi (karavot: Olib tashlanadi, tumbochka: Qoladi). |
| `08-almashtirildi-xonada.png` | Komod-javon ⋮ varag'idan «Katta komod, vintaj yog'och» bilan almashtirildi. Yangi buyum joyiga qo'yildi va tanlangan holda turibdi. |
| `09-smeta-yuqori.png` | Smeta sahifasining yuqori qismi. |
| `10-smeta-sizniki-qatorlar.png` | «Ish: olib chiqib tashlash — Bolalar karavoti…» va «— Komod-javon…», har biri 1 dona × 100 000 so'm. |
| `11-smeta-chiqarish-qaytarish.png` | «Ish: mebelni chiqarish va qaytarish»: 3 dona × 50 000 so'm (qoladigan 3 ta narsa). Bu qator faqat pardozlash aniq tanlangan bo'lsa chiqadi. |

**Eslatmalar:**
- 11-skrinshot uchun pol tanlovi (`designState.floorConfigured = true`) lokal bazada qo'lda yoqildi. Shuning uchun 09-skrinshotda «pol mahsuloti do'konda yo'q» ogohlantirishi ko'rinadi. Bu test muhitiga xos, xato emas.
- Almashtirilgan komod smetada yangi buyum sifatida narxlandi («Jihoz: Katta komod…»). Eski komod esa «olib chiqib tashlash» qatoriga tushdi.
- Ru va en matnlar testlar bilan tekshirildi. Hisob tili serverda saqlangani uchun ru skrinshoti olinmadi.
