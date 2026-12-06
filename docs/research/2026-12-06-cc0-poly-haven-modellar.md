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
| Qandil chiroq, klassik (v2) | — | lampa, shift | 68 × 62 × 85 | [Chandelier_02](https://polyhaven.com/a/Chandelier_02) |
| Osma chiroq, shar plafon (v2) | — | lampa, shift | 43 × 43 × 95 | [modern_ceiling_lamp_01](https://polyhaven.com/a/modern_ceiling_lamp_01) |
| Bra chiroq, loft (v2) | — | lampa, devor | 15 × 25 × 34 | [industrial_wall_sconce](https://polyhaven.com/a/industrial_wall_sconce) |

Narx yo'q (`price_uzs` null), do'kon yo'q: admin yuklagan umumiy modellar kabi. Status `approved`.

## Qo'shilmagan

- **exterior_aircon_unit** (konditsionerning tashqi bloki). Studio xona ichini chizadi: tashqi
  devor, fasad yoki balkon panjarasi yo'q, joylash (`placement`) ham faqat pol, devor yoki shift
  (xona ichida). Tashqi blok xona ichidagi devorga osilib qolardi.

## Chiroqlar (versiya 2)

Uchta chiroq `catalog.json` versiya 2 da (`"since": 2`) qo'shildi. Versiya 1 seed'i o'tgan
bazaga faqat shu uchtasi yoziladi. Studio endi katalog chirog'ini osadi:

- **Shift chirog'i** (`placement = shift`): `PlacedFurniture.onCeiling = true`, tepasi shift
  balandligida chiziladi. Halqadan qo'shilsa bosilgan joyga, paneldan qo'shilsa xona o'rtasiga
  qo'yiladi (boshqa shift chirog'i bilan ustma-ust tushmaydi, `ceilingSpotAtMm`). Sudralganda
  ham shiftda qoladi.
- **Bra** (`placement = devor`): boshqa devor mebeli kabi devorga osiladi (`wallId` +
  `elevationMm`).
- **Qayerdan qo'shiladi**: shift halqasidagi «Chiroq» (Studio'ning o'z chiroqlari yonida), devor
  halqasidagi «Mebel» (bra), burchak menyusidagi «Chiroq», Chiroq panelidagi «Do'kon chiroqlari»
  va «3D Modellar» panelidagi «Lampa» filtri.
- Katalog chirog'i «Chiroq» bosqichidan boshlab chiziladi (`furnitureStage`).
- **Smeta**: chiroq modeli faqat «Jihoz:» qatorida bir marta sotib olinadi (`_light_lines` faqat
  `state.lights` ni o'qiydi, ikki marta sanalmaydi). O'rnatish ishi `_light_work_lines` ga
  qo'shiladi: shift chirog'i «osma» guruhiga, bra «shiftga/devorga» guruhiga. Kabel nuqtalari
  (`_electrical_line`) katalog chirog'ini hali sanamaydi.
- AI dizayner chiroqlarni olmaydi (`_LIGHT_LIKE`), bu ataylab.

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
