# CC BY modellar: Sketchfab (2026-12-06)

Studio katalogiga qo'shilgan Sketchfab 3D modellari. Seed: `backend/app/seed_cc_by_models.py`,
fayllar: `backend/app/seed_data/cc_by_models/`. CC0 (Poly Haven) modellar alohida:
[2026-12-06-cc0-poly-haven-modellar.md](2026-12-06-cc0-poly-haven-modellar.md).

## Litsenziya va mualliflar

Hammasi **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/): tijoriy foydalanish mumkin,
lekin ishlatilgan har bir modelning muallifi ko'rsatilishi **shart**. Shuning uchun:

- Har bir qatorda `furniture.attribution` (JSONB, migratsiya `1786000058`) bor: `title`, `author`,
  `source_url`, `license`, `license_url`. Seed uni `catalog.json` dan to'ldiradi.
- `GET /api/v1/model-credits` faol (`is_active`, ochiq do'kon yoki do'konsiz) va `attribution` bor
  qatorlarni beradi. Admin modelni o'chirsa, u ro'yxatdan ham tushadi.
- Ommaviy sahifa **`/mualliflar`** («3D modellar mualliflari», uz/ru/en): har model uchun katalog
  nomi, Sketchfab'dagi nomi (havola bilan), muallif va litsenziya (havola bilan). Landing footer'dan
  havola bor, `sitemap.xml` da ham.
- Litsenziya o'zgartirishni ko'rsatishni so'raydi: sahifa modellar masshtabi, burilishi, markazi va
  teksturalari o'zgartirilganini aytadi.

Yangi CC BY model qo'shilsa: `catalog.json` ga `title`, `author`, `source_url` bilan va `"since": 2`
(versiyani ham 2 qilish) yetadi, sahifa o'zi ko'rsatadi.

## Qo'shilgan modellar (9 ta)

| Katalogdagi nom | Xona | Kategoriya, joy | Eni × chuqurligi × balandligi, sm | Sketchfab, muallif |
|---|---|---|---|---|
| Bolalar karavoti, ko'k yulduzli | yotoqxona | karavot, pol | 109 × 209 × 92 | [Kids Bed](https://sketchfab.com/3d-models/b9ac989e61024b2a8959959ac51d149d), DKDTheGreat1 |
| Rakovina, oq oyoqli taglik bilan | hammom | boshqa (santexnika), pol | 65 × 42 × 101 | [Legion Single Sink Bathroom Vanity & Sink](https://sketchfab.com/3d-models/750dfa5fab444c28baf30e063d2b56d3), allenbranch |
| Rakovina-kosa, yog'och taglik va devor paneli bilan | hammom | boshqa (santexnika), pol | 109 × 73 × 123 | [Designer vessel on wooden vanity unit](https://sketchfab.com/3d-models/b0b478131827419c8965132a19eb8993), attilakozma |
| Oshxona osma shkafi, yog'och | oshxona | shkaf, devor | 80 × 32 × 63 | [Wooden Wall Cabinet - PBR & Game-Ready](https://sketchfab.com/3d-models/1271e258afde413e82734019eb3a0e1c), skw1r |
| Oshxona vityajkasi, po'lat | oshxona | boshqa, devor | 76 × 51 × 76 | [Range Hood (Kitchen Hood)](https://sketchfab.com/3d-models/e846cb48e88446808af55976ff76b1da), govindu94 |
| Oyoq kiyim javoni, yog'och | har xona (javon) | shkaf, pol | 60 × 28 × 104 | [Wooden shoe rack](https://sketchfab.com/3d-models/6f13df8908214ad69675300e83289ebf), paolodl |
| Dahliz shkafi, oynali va ilgichli | har xona (shkaf → yotoqxona) | shkaf, pol | 118 × 45 × 202 | [Шкаф с зеркалом и вешалкой КЛ-014](https://sketchfab.com/3d-models/db269f87897a4d60a2345fb48bd249a8), Interline_furniture |
| Trelyaj, viktoriancha naqshli | yotoqxona | boshqa, pol | 124 × 81 × 160 | [Victorian Dressing Table](https://sketchfab.com/3d-models/b11f7fc61a3b48e784aed7c8afa8115c), jamiemcfarlane |
| TV tumba, archa naqshli yog'och | mehmonxona | shkaf, pol | 153 × 53 × 78 | [Reclaimed TV Stand / Furniture](https://sketchfab.com/3d-models/1fd5aaf7ede3441986d193403aa36893), maxsbond.work |

Dahliz (koridor) xona turi yo'q, shuning uchun oyoq kiyim javoni va dahliz shkafi `room_type` siz:
rolga qarab chiqadi (javon har xonada, shkaf yotoqxonada). Ikki rakovina nomi «sink» rolini oladi:
Studio ularni Jihozlar/Santexnikada beradi, smeta o'rnatishini hisoblaydi.

## Qo'shilmagan (8 ta)

- **radiator** (Old Radiator, thethieme): katalog mebeli emas. Studio radiatorining ko'rinishi bo'ldi,
  pastdagi «Radiator va orol vityajkasi (v2)» bo'limiga qarang.
- **bolalar-xonasi-toplam** (Stylized Low Poly Kid's Room): devorlari bilan butun xona sahnasi
  (5 × 5 × 5 m), alohida mebel emas.
- **oshxona-toplam-lowpoly** (Low Poly Kitchen): butun oshxona sahnasi.
- **oshxona-toplam-mivebe** (Kitchen): L shaklli oshxona to'plami. Studio oshxona to'plamini bitta
  devor bo'ylab to'g'ri chiziqda o'lchab chizadi.
- **induksion-plita** (Bosch induction hob): ichiga o'rnatiladigan panel (80 × 4.5 × 50 sm), stol
  ustiga qo'yiladi; Studio'da ish stoli ustiga qo'yish yo'q.
- **kir-mashina** (Washing Machine, sixpence): kirxona (tanga bilan ishlaydigan) mashinasi, masshtabi
  noma'lum; Studio'da kir mashinasi Jihozlarda bor va santexnikaga bog'langan.
- **konditsioner-ichki** (Air conditioner pack): bitta mesh ichida faqat **tashqi** bloklar va
  derazalar, ichki blok yo'q. Tashqi blokka Studio'da joy yo'q (CC0'dagi exterior_aircon_unit kabi).
- **vityajka-2** (GE island hood): v2 da qo'shildi, pastga qarang.

## Qanday tayyorlandi

1. `@gltf-transform`: masshtab metrga (mm/sm modellar: shkaf ×0.001, osma shkaf ×0.147, javon
   ×0.284, trelyaj ×0.8), old tomoni +Z ga buriltirib GLB'ga yozildi (shuning uchun hammasida
   `model_yaw = 0`), `center` (polga, markazga), `dedup`, `prune`, `weld`, teksturalar WebP,
   ko'pi bilan 1024 px. Jami 2.7 MB, eng kattasi 0.73 MB.
2. Dahliz shkafi eshiklari skinned mesh edi: Studio uni yuklaganda ilgichli panel shkafdan ajralib,
   xona o'rtasida turib qoldi. Skin dam olish holatida geometriyaga «pishirildi», animatsiyalar
   (shkaf, oyoq kiyim javoni) olib tashlandi; test buni tekshiradi.
3. Old tomon modelni to'rt tomondan render qilib, ko'z bilan aniqlandi.
4. Thumbnail admin formasining `convertFilesToGlb` (`renderThumbnail`) bilan, 256 px JPEG.
   Vityajka silliq metall: muhit yoritilishisiz qora chiqardi, uning thumbnail'i metallik
   kamaytirilgan nusxadan olindi (GLB o'zi o'zgarmadi; Studio'da po'latdek ko'rinadi).
5. Lokal tekshiruv mobil ko'rinishda (375 px, pol va devor halqalari): osma shkaf va vityajka
   devor halqasining «Mebel»idan devorga osiladi, qolganlari polda haqiqiy o'lchamda turadi.
   Rasmlar: `docs/qa/img-2026-12-06-sketchfab-modellar/`.

## Radiator va orol vityajkasi (v2, 2026-12-06)

**Orol vityajkasi** (katalog v2, `"since": 2`): [GE Stainless Steel Chimney Style Range
Hood](https://sketchfab.com/3d-models/e7408d63175b4d76b8e7b2ca7435fc10), allenbranch, CC BY 4.0.
«Orol vityajkasi, shiftga osiladigan, po'lat», oshxona, `placement = shift`, 91 × 61 × 69 sm (eni ×
chuqurligi × balandligi; mo'risi shisha soyabonning o'rtasida, shuning uchun orol vityajkasi).
Masshtab ×0.00823 (dyuym → m, 36" eni), old tomoni (tugmalar) +Z ga. Shisha soyabon asli deyarli
shaffof edi (alpha 0.1): Studio'da ko'rinishi uchun 0.35 qilindi, po'lat qismlarga metallik berildi.
Studio uni shift halqasining «Mebel»idan beradi (Boshqalar ichida; faqat oshxonada yoki xona turi
noma'lum bo'lsa), #500 qoidasi bilan osadi: tepasi shiftga tegadi. Prod'da v1 bor, deploy faqat
shuni qo'shadi.

**Radiator**: [Old Radiator](https://sketchfab.com/3d-models/8a1a2e0263aa401591c1e87d824a79ef),
thethieme, CC BY 4.0. #498 radiatori seksiyalar soniga qarab eni o'zgaradi (seksiya 80 mm), smeta
ham shu sonni hisoblaydi. Butun radiator modeli (12 seksiyali) buni qila olmaydi: cho'zilsa 3
seksiyali radiatorda 12 ta qovurg'a siqilib qoladi. Shuning uchun modeldan **bitta seksiya kesib
olindi** (o'rtasidan, qadami 70 mm avtokorrelyatsiya bilan topildi, kesish ikki seksiya orasidagi
eng siyrak joydan) va Studio uni `sections` marta yonma-yon qo'yadi, 80 × 570 mm ga moslab. Eni,
smeta qatorlari (seksiya, komplekt, o'rnatish) va 1.8 m²/seksiya o'zgarmadi. Model yuklanguncha
yoki yuklanmasa, #498 ning oddiy oq seksiyalari chiziladi (kod zaxirasi).

Fayl: `frontend/public/models/cc-by/radiator-section.glb` (95 KB, bitta mesh, tekstura WebP 512 px),
LFS'dan tashqarida (`.gitattributes`). Mebel qatori yo'q, shuning uchun muallifi
`catalog.json` → `studio_assets` da, `GET /model-credits` uni qatorlar bilan birga beradi
(`app/services/model_credits.py`); /mualliflar sahifasida «Isitish radiatori (Studio)».

Rasmlar: `docs/qa/img-2026-12-06-radiator-orol-vityajka/` (375 × 812, lokal).
