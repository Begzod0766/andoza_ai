# CC0 modellar: Poly Haven (2026-12-06)

Studio katalogiga qo'shilgan bepul 3D modellar manbasi. Seed: `backend/app/seed_cc0_models.py`,
fayllar: `backend/app/seed_data/cc0_models/`.

## Litsenziya

Hammasi [Poly Haven](https://polyhaven.com) dan, **CC0** (public domain): tijoriy foydalanish
mumkin, muallifni ko'rsatish shart emas. Bu yozuv faqat manbani eslab qolish uchun.
Litsenziya matni: https://polyhaven.com/license.

## Modellar

| Katalogdagi nom | Xona | Kategoriya, joy | Eni × chuqurligi × balandligi, sm | Poly Haven |
|---|---|---|---|---|
| Tumbochka klassik, to'q yog'och | yotoqxona | shkaf, pol | 57 × 42 × 70 | [ClassicNightstand_01](https://polyhaven.com/a/ClassicNightstand_01) |
| Tumbochka, bo'yalgan yog'och | yotoqxona | shkaf, pol | 50 × 51 × 62 | [painted_wooden_nightstand](https://polyhaven.com/a/painted_wooden_nightstand) |
| Komod-javon, metall ramali | yotoqxona | shkaf, pol | 114 × 49 × 188 | [drawer_cabinet](https://polyhaven.com/a/drawer_cabinet) |
| Katta komod, vintaj yog'och | yotoqxona | shkaf, pol | 172 × 101 × 109 | [vintage_wooden_drawer_01](https://polyhaven.com/a/vintage_wooden_drawer_01) |
| Bolalar yozuv stoli (parta) | yotoqxona | stol, pol | 71 × 55 × 88 | [SchoolDesk_01](https://polyhaven.com/a/SchoolDesk_01) |
| Jurnal stoli, to'rtburchak | mehmonxona | stol, pol | 120 × 60 × 39 | [modern_coffee_table_01](https://polyhaven.com/a/modern_coffee_table_01) |
| Jurnal stoli, dumaloq | mehmonxona | stol, pol | 130 × 130 × 49 | [coffee_table_round_01](https://polyhaven.com/a/coffee_table_round_01) |
| TV tumba, zamonaviy yog'och | mehmonxona | shkaf, pol | 244 × 52 × 68 | [modern_wooden_cabinet](https://polyhaven.com/a/modern_wooden_cabinet) |
| Kitob javoni, eski yog'och | mehmonxona | shkaf, pol | 137 × 58 × 206 | [wooden_bookshelf_worn](https://polyhaven.com/a/wooden_bookshelf_worn) |
| Ko'rgazma javoni, katakli | mehmonxona | shkaf, pol | 108 × 37 × 156 | [wooden_display_shelves_01](https://polyhaven.com/a/wooden_display_shelves_01) |
| Elektr plita, duxovkali | oshxona | boshqa, pol | 50 × 65 × 86 | [electric_stove](https://polyhaven.com/a/electric_stove) |
| Oshxona bufeti, oq bo'yalgan | oshxona | shkaf, pol | 120 × 62 × 118 | [painted_wooden_cabinet](https://polyhaven.com/a/painted_wooden_cabinet) |
| Ko'zgu, naqshinkor ramka | hammom | boshqa, devor | 49 × 3 × 74 | [ornate_mirror_01](https://polyhaven.com/a/ornate_mirror_01) |

Narx yo'q (`price_uzs` null), do'kon yo'q: admin yuklagan umumiy modellar kabi. Status `approved`.

## Qo'shilmagan

- **exterior_aircon_unit** (konditsionerning tashqi bloki). Studio xona ichini chizadi: tashqi
  devor, fasad yoki balkon panjarasi yo'q, joylash (`placement`) ham faqat pol, devor yoki shift
  (xona ichida). Tashqi blok xona ichidagi devorga osilib qolardi.
- **Chandelier_02** (qandil), **modern_ceiling_lamp_01** (osma chiroq), **industrial_wall_sconce**
  (bra). Studio'da katalog chirog'i uchun joy yo'q, sababi pastda.

## Chiroqlar haqida

Studio chiroqlari alohida tizim: «Chiroq» halqasidagi turlar (`LIGHT_TYPES`) xonaning
`state.lights` ga yoziladi, smeta ularni `_light_lines` va `_light_work_lines` bilan hisoblaydi.
Katalogdagi `lampa` kategoriyali mebel bu tizimga kirmaydi:

- Mebel halqasi (pol va devor) `lampa`ni ko'rsatmaydi (`mebelForRoom`), AI dizayner ham olmaydi
  (`_LIGHT_LIKE`).
- «3D Modellar» panelida «Lampa» filtri bor, lekin panel har modelni polga qo'yadi
  (`nextFurnitureSpot`). `placement = shift` hech qayerda o'qilmaydi. Lokal sinovda qandil xona
  o'rtasida polda turib qoldi.

Shuning uchun uchta chiroq qo'shilmadi. Ularni qo'shish uchun avval Studio katalog chirog'ini
shiftga yoki devorga osishi kerak (alohida ish). GLB'lari tayyor, xuddi shu yo'l bilan
(`catalog.json` da `"since": 2`) qo'shiladi.

## Qanday tayyorlandi

1. Poly Haven glTF 1k → GLB, `@gltf-transform` (npx) bilan: `center` (polga, markazga),
   `dedup`, `prune`, `weld`, teksturalar WebP, ko'pi bilan 1024 px. Jami 6.6 MB, bittasi ko'pi
   bilan 1.4 MB. Masshtab o'zgartirilmadi: Poly Haven modellari metrda, haqiqiy o'lchamda.
2. Old tomon (`model_yaw`) modelni to'rt tomondan render qilib, ko'z bilan aniqlandi
   (`model_yaw_detect.mjs` faqat yordamchi). Parta talaba o'tiradigan tomoni -Z da, shuning uchun
   180. Uzun jurnal stoli va ko'rgazma javoni X o'qi bo'ylab buriladi, ya'ni 90.
3. Thumbnail admin yuklash formasining o'z funksiyasi `convertFilesToGlb` (`renderThumbnail`)
   bilan, lokal brauzerda, 256 px JPEG.
4. Server modelning siqilgan nusxasini (`glb_opt_key`, meshopt) seed'dan keyin o'zi yasaydi.
