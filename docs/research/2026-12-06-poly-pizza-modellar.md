# Yetishmagan modellar: poly.pizza (2026-12-06)

Egasi so'ragan ro'yxat («Ha, qidirt»): kir mashinasi, split konditsioner (ichki blok), bolalar shkafi,
o'yinchoq javoni, rakovina tumbasi va oynali shkafcha, gaz plita; qo'shimcha: osma shkafning ikkinchi
uslubi, ikkinchi bolalar karavoti, shkaf-kupe. Shart: CC0, keyin CC BY (muallif `furniture.attribution`
da), "faqat shaxsiy" yoki tahririy litsenziya yo'q, GLB ≤ 10 MB, ≤ 100k uchburchak, haqiqiy o'lcham,
login yoki akkaunt yo'q, pullik AI yoki render yo'q.

## Qayerdan qidirildi

- **Poly Haven** (CC0, API): 522 model, ro'yxatdagilarning birortasi yo'q (`electric_stove` eski uslubda va
  katalogda bor; `exterior_aircon_unit` faqat tashqi blok).
- **poly.pizza** (CC0 va CC BY 3.0, «No login required», GLB to'g'ridan `static.poly.pizza` dan): hamma
  topilganlar shu yerdan. Kenney, Quaternius, MilkAndBanana: CC0; Google Poly arxivi va boshqa
  mualliflar: CC BY 3.0. Hammasi low-poly, teksturasiz rangli materiallar: Poly Haven/Sketchfab PBR
  modellaridan soddaroq ko'rinadi, lekin toza va zamonaviy shaklda.
- **Sketchfab, CGTrader, TurboSquid, Free3D**: yuklab olish uchun login kerak, shuning uchun ko'rilmadi
  (egasi o'zi yuklab bersa, Sketchfab'ning CC BY modellari #501 yo'li bilan qo'shiladi).

## Qo'shilganlar (9 ta)

| Katalogdagi nom | Seed, versiya | Xona, joy | Eni × chuq. × bal., sm | Manba, muallif, litsenziya |
|---|---|---|---|---|
| Kir yuvish mashinasi, old tomondan yuklanadigan | CC0 v3 | hammom, pol | 60 × 60 × 85 | [Washing Machine](https://poly.pizza/m/UFxsKNSl8W), Quaternius, CC0 |
| Konditsioner, ichki blok (split) | CC BY v3 | har xona, devor | 90 × 20 × 28 | [Air conditioner](https://poly.pizza/m/5KohLH0xc8d), Poly by Google, CC BY 3.0 |
| Bolalar shkafi, pushti, tortmali | CC BY v3 | yotoqxona (bolalar), pol | 90 × 50 × 180 | [Closet](https://poly.pizza/m/0Cuf7Rv4SfV), Poly by Google, CC BY 3.0 |
| Bolalar o'yinchoq javoni, zinapoya shaklli | CC BY v3 | yotoqxona (bolalar), pol | 105 × 32 × 103 | [Step Cubby Storage](https://poly.pizza/m/3hulDcWUFsx), Jarlan Perez, CC BY 3.0 |
| Rakovina, ikki tortmali taglik bilan | CC0 v3 | hammom, pol (santexnika) | 70 × 46 × 85 | [Bathroom Cabinet Drawer](https://poly.pizza/m/gfhQaeSMWf), Kenney, CC0 |
| Oynali shkafcha, hammom uchun | CC0 v3 | hammom, devor | 45 × 15 × 70 | [Bathroom Cabinet](https://poly.pizza/m/nIpCxu6kvc), Kenney, CC0 |
| Gaz plita, duxovkali, po'lat | CC0 v3 | oshxona, pol | 60 × 60 × 85 | [Stove Oven](https://poly.pizza/m/uBzXbRF6LQ), MilkAndBanana, CC0 |
| Oshxona osma shkafi, och yog'och | CC0 v3 | oshxona, devor | 60 × 32 × 60 | [Kitchen Cabinet Upper](https://poly.pizza/m/mM40AmuWwT), Kenney, CC0 |
| Ikki qavatli bolalar karavoti | CC0 v3 | yotoqxona (bolalar), pol | 98 × 195 × 150 | [Bed Bunk](https://poly.pizza/m/Aq2K75S8pk), Kenney, CC0 |

Uchburchaklar 64 dan 2462 gacha, fayllar 4–121 KB. CC0 modellar ham manbasi bilan yozildi
(`source`, `author`), lekin /mualliflar faqat CC BY talab qilganlarni ko'rsatadi. CC BY 3.0 modellarda
litsenziya qatorning o'zida (`license`, `license_url`), seed uni `attribution` ga yozadi; sahifa
manba saytini havoladan oladi («Sketchfab» yoki «Poly Pizza»).

## Topilmadi

- **Shkaf-kupe (sirg'aluvchi eshikli shkaf)**: poly.pizza'da "sliding wardrobe", "wardrobe", "closet"
  qidiruvlarida sirg'aluvchi eshikli model yo'q (hammasi oddiy eshikli); Poly Haven'da ham yo'q.

## Qanday tayyorlandi

#499/#501 yo'li bilan: har model to'rt burchakka burib render qilindi va old tomoni ko'z bilan
tanlandi, keyin `@gltf-transform` bilan +Z ga burildi, haqiqiy o'lchamga (o'q bo'yicha) keltirildi,
polga markazlandi, `dedup`/`prune`/`weld`, teksturalar WebP. Thumbnail admin formasining
`convertFilesToGlb` bilan. Mos o'lchamga keltirishda nisbat biroz o'zgardi (konditsioner balandligi
×1.25, kir mashinasi chuqurligi ×0.8); o'yinchoq javoni kvadrat shaklli, shuning uchun eni so'ralgan
0.8 m emas, 1.05 m.

## Studio'da

- Konditsioner Studio'ning o'z «Elektr → konditsioner» elementi bilan ustma-ust tushadi (u smetaga
  bog'langan elektr nuqta); katalogdagisi faqat ko'rinish uchun mebel.
- Kir mashinasi va rakovina: Studio'ning Jihozlar/Santexnika'si ularni o'z fikstura qoidalari bilan
  beradi; katalog rakovinasi «sink» roli bilan Jihozlarda chiqadi, kir mashinasi Mebel'da.
- Seed tartibi: CC BY katalogi v3 (v2 = PR #507 dagi orol vityajkasi). #507 avval merge bo'lishi kerak;
  aks holda vityajka (`since: 2`) v3 marker bilan o'tkazib yuboriladi.

Rasmlar: `docs/qa/img-2026-12-06-poly-pizza-modellar/` (375 × 812, lokal).
