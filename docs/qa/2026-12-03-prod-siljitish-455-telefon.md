# Prod: #455 qisqa tekshiruvi — iPhone QA (2026-12-03)

Siljitish tekshiruvi bilan bitta yurishda, bitta sinov loyihasida o'tdi. Asosiy hisobot, muhit va sinov loyihasi: [2026-12-02-prod-siljitish-telefon.md](2026-12-02-prod-siljitish-telefon.md).
Bundle **`index-CmBtTX9E.js`** (#455, deploy `d7a8c3b0d`). Bu bo'limning hamma skrinshotlari 03:59–04:03 UTC da, keyingi deploy'dan (04:05 UTC) oldin olindi.

## Xulosa

| # | Tekshiruv | Natija |
|---|---|---|
| 1 | Hammom poli → «Santexnika»: unitaz bor va qo'yiladi | ✅ Halqani 3–4 qadam aylantirgach «Unitaz» chiqadi ([455-1a](img-2026-12-03-siljitish/455-1-unitaz-halqada.jpg)). Qo'yildi, ustida «Unitaz 0.56 × 0.71 m · 2 500 000 so'm» yorlig'i ([455-1b](img-2026-12-03-siljitish/455-1-unitaz-qoyildi.jpg)). #451 QA'dagi ❌ yopildi |
| 2 | «Butun kvartira»: oshxona «Xona» emas, o'z nomi bilan | ✅ Sahnada «Oshxona» va «Hammom» ([455-2](img-2026-12-03-siljitish/455-2-kvartira-nomlar.jpg)) |
| 3 | Tanlangan buyum yorlig'i chip va ⋮ menyusi ustida qolmaydi | ✅ Xona chipi menyusi unitaz yorlig'ini yopadi ([455-3a](img-2026-12-03-siljitish/455-3-yorliq-chip-ostida.jpg)). ⋮ menyusi ham yorliqdan ustun ([455-3b](img-2026-12-03-siljitish/455-3-yorliq-menyu-ostida.jpg)) |
| 4 | Chap devor halqasi ekran ichida, «Boshqalar» kesilmaydi | ✅ Chap devorda halqa to'liq: Kafel, Rang, Santexnika, Elektr, «Boshqalar» chap chetda, kesilmagan ([455-4](img-2026-12-03-siljitish/455-4-chap-devor-halqa.jpg)) |
| 5 | Oshxona rakovinalari o'lcham yozuvi bilan farqlanadi | ✅ Halqada 90×64, 71×79, 64×50, 82×52 ([455-5](img-2026-12-03-siljitish/455-5-rakovina-olchamlar.jpg)). 90×64 qo'yildi, yorlig'i «Oshxona rakovinasi 0.90 × 0.64 m» ([03](img-2026-12-03-siljitish/03-oshxona-rakovina.jpg)). ⚠️ Rakovinalarning rasmi hali yo'q, faqat nom va o'lcham |

5/5 ✅, bitta kichik ⚠️ (rakovina rasmlari).

## Yo'l-yo'lakay

| Kuzatuv | Holat |
|---|---|
| Devor orqali yangi xona qo'shilgach, turi tanlanmaguncha chip menyusining «XONALAR» ro'yxatida birinchi xona chiqmadi | ⚠️ Turi tanlangach ikkala xona ko'rindi |
| Xona fokusda bo'lsa chip menyusida «Butun kvartira» o'chiq turadi | ℹ️ Kutilgan bo'lishi mumkin |
| Devor orqali xona qo'shilgach bosqich hisobi 1/9 → 7/7 → 9/9 bo'lib sakradi | ⚠️ Turi tanlanishi bilan bog'liq ko'rinadi (#451 QA'da ham 7/7 → 9/9 bor edi) |
