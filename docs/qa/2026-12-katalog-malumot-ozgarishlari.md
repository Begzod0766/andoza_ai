# Telefon QA 2026-12: katalog ma'lumoti o'zgarishlari (B guruhi)

Sana: 2026-12-04. Manba: prod bazasi (faqat o'qildi). Bu ro'yxatdagi hech narsa prod'da **o'zgartirilmagan**.
O'zgartirish egasi tasdiqlagandan keyin skript bilan qilinadi:

```bash
docker compose -f docker-compose.prod.yml exec -T api python scripts/qa_2026_12_catalog_fix.py           # dry-run
docker compose -f docker-compose.prod.yml exec -T api python scripts/qa_2026_12_catalog_fix.py --apply   # yozadi
```

Skript (`backend/scripts/qa_2026_12_catalog_fix.py`, ro'yxat `qa_2026_12_catalog_fix.json`) har qatorni faqat bazadagi joriy nom ro'yxatdagi «from» bilan bir xil bo'lsa o'zgartiradi. Mebel nomi o'zgarganda roli (`infer_role`: karavot, divan, ish stoli...) o'zgarmasligini tekshiradi. Shuning uchun ofis do'konining «Стол X» nomi «Stol X» emas, «Ish stoli X» bo'ladi: «Stol» ovqatlanish stoli deb o'qilardi. 2026-12-04 da prod'da dry-run qilindi: **216 ta o'zgarish, 0 ta o'tkazib yuborildi**, ROLLBACK, hech narsa yozilmadi.

## 1. Mebel nomlari: ruscha → o'zbekcha (K1), 152 ta

### Halqada ko'rinadiganlari (tasdiqlangan, 3D modeli bor), 41 ta

| Hozir | Taklif |
|---|---|
| Диван одноместный ERGO LEAF Gray | Bir kishilik divan ERGO LEAF Gray |
| Журнальный стол ERGO Napoli | Jurnal stoli ERGO Napoli |
| Обеденный стул ERGO Roero | Ovqatlanish stuli ERGO Roero |
| Диван для звукоизоляционной кабины Musepod MP3 (Blue) | Ovoz o'tkazmaydigan kabina divani Musepod MP3 (Blue) |
| Диван одноместный DIOUS (DA6031-1) Grey | Bir kishilik divan DIOUS (DA6031-1) Grey |
| Обеденный стул ERGO Burnett Beige (968) | Ovqatlanish stuli ERGO Burnett Beige (968) |
| Диван трехместный ERGO IZZY | Uch kishilik divan ERGO IZZY |
| Кресло ERGO Veloce Lounge Black | Kreslo ERGO Veloce Lounge Black |
| Журнальный стол ERGO Lunar | Jurnal stoli ERGO Lunar |
| Журнальный стол ERGO OVALE | Jurnal stoli ERGO OVALE |
| Кофейный столик DIOUS Chicago (DG07-F0112) Brown | Kofe stolchasi DIOUS Chicago (DG07-F0112) Brown |
| Обеденный стул ERGO Jardin | Ovqatlanish stuli ERGO Jardin |
| Обеденный стул ERGO Nuovo Soft | Ovqatlanish stuli ERGO Nuovo Soft |
| Стул кухонный AURA | Oshxona stuli AURA |
| Шкаф для книг ERGO Middle-120 (SM) Белый/Ясень шимо | Kitob shkafi ERGO Middle-120 (SM) Oq / Shimo shumtol |
| Шкаф для книг ERGO Middle-80 (SM) Белый/Ясень шимо | Kitob shkafi ERGO Middle-80 (SM) Oq / Shimo shumtol |
| Шкаф книжный ERGO Bella | Kitob shkafi ERGO Bella |
| Диван одноместный DIOUS Monica (DG41-SF-161) Beige | Bir kishilik divan DIOUS Monica (DG41-SF-161) Beige |
| Обеденный стул ERGO Nuovo arm Soft | Ovqatlanish stuli ERGO Nuovo arm Soft |
| Диван одноместный ERGO VALET | Bir kishilik divan ERGO VALET |
| Кофейный столик DIOUS Monica (DG41-F0112) Brown Walnut | Kofe stolchasi DIOUS Monica (DG41-F0112) Brown Walnut |
| Диван одноместный ERGO DUCA Brown | Bir kishilik divan ERGO DUCA Brown |
| Стол Miami | Ish stoli Miami |
| Стол GOODZONE | Ish stoli GOODZONE |
| Шкаф Universal | Shkaf Universal |
| Стол Anjela | Ish stoli Anjela |
| Стеллаж BrickLine | Stellaj BrickLine |
| Стол STACK | Ish stoli STACK |
| Стол Double Tower | Ish stoli Double Tower |
| Стеллаж Aurora | Stellaj Aurora |
| Журнальный стол Pluton | Jurnal stoli Pluton |
| Журнальный стол Shift | Jurnal stoli Shift |
| Стеллаж Argo | Stellaj Argo |
| Журнальный стол JS-grid | Jurnal stoli JS-grid |
| Журнальный стол Space | Jurnal stoli Space |
| Стеллаж Chicago | Stellaj Chicago |
| Журнальный стол JS-moon | Jurnal stoli JS-moon |
| Стол Nord | Ish stoli Nord |
| Стол Loaf | Ish stoli Loaf |
| Стол RS-3 (Rombik) | Ish stoli RS-3 (Rombik) |
| Диван Лофт | Divan Loft |

### Qolganlari (3D modeli yo'q, faqat panel/do'konda), 111 ta

| Hozir | Taklif |
|---|---|
| Большой угловой диван | Katta burchak divan |
| Большой угловой диван с выдвижным механизмом дельфин и аллигатор | Katta burchak divan (yoyiladigan, «delfin» mexanizmi) |
| Вместительный модульный диван | Keng modulli divan |
| Двуспальная кровать Солнце | Ikki kishilik karavot «Quyosh» |
| Двухспальные кровати | Ikki kishilik karavot |
| Большой Распашной шкаф XXL | Katta ochiladigan shkaf XXL |
| Большой шкаф | Katta shkaf |
| Книжный шкаф | Kitob shkafi |
| Компактный шкаф | Ixcham shkaf |
| Лаконичный распашной шкаф | Ixcham ochiladigan shkaf |
| Журнальный столик | Jurnal stolchasi |
| Журнальный стол | Jurnal stoli |
| Кресло-качалка RELAX с пуфом | RELAX tebranma kreslo, pufi bilan |
| Премиальное раскладное кресло | Premium yoyiladigan kreslo |
| Шкаф ОРЛАНДО | Shkaf ORLANDO |
| Шкаф Casa | Shkaf Casa |
| Шкаф Casa, Коричневый | Shkaf Casa — jigarrang |
| Кровать | Karavot |
| Кровать, Серый | Karavot — kulrang |
| Кровать, Оранжевый | Karavot — to'q sariq |
| Кровать, Молочный | Karavot — sutrang |
| Кровать, Коричневый | Karavot — jigarrang |
| Кровать полторашка | Bir yarim kishilik karavot |
| Кровать, Хаки | Karavot — xaki |
| Стильный угловой диван | Zamonaviy burchak divan |
| PRESTIGE — модульный диван | PRESTIGE — modulli divan |
| Большой п образный диван | Katta P shaklidagi divan |
| Угловой диван Лофт | Burchak divan Loft |
| Стеллаж ST-5X | Stellaj ST-5X |
| Стол Practical | Ish stoli Practical |
| Стол Nora | Ish stoli Nora |
| Стол Rivet | Ish stoli Rivet |
| Стол Exposed | Ish stoli Exposed |
| Стеллаж LineBOX | Stellaj LineBOX |
| Стеллаж Pyramid | Stellaj Pyramid |
| Стеллаж ESKO | Stellaj ESKO |
| Стеллаж Voxel | Stellaj Voxel |
| Стеллаж ST-11E | Stellaj ST-11E |
| Стеллаж ST-8H | Stellaj ST-8H |
| Стеллаж Z-Z | Stellaj Z-Z |
| Стеллаж Dubai | Stellaj Dubai |
| Стеллаж Denver | Stellaj Denver |
| Стеллаж Crankle | Stellaj Crankle |
| Стол Compact | Ish stoli Compact |
| Стол Prison | Ish stoli Prison |
| Стол 1927 | Ish stoli 1927 |
| Стол Frame | Ish stoli Frame |
| Стол RS-4 | Ish stoli RS-4 |
| Стол Equivalent | Ish stoli Equivalent |
| Переговорный стол №1 | Muzokara stoli №1 |
| Стол Pablo Line edition | Ish stoli Pablo Line edition |
| Стол Triangle | Ish stoli Triangle |
| Стол Zenit | Ish stoli Zenit |
| Стол Single | Ish stoli Single |
| Стол Row | Ish stoli Row |
| Стол Harmony | Ish stoli Harmony |
| Стол Axis | Ish stoli Axis |
| Стол Deon Max | Ish stoli Deon Max |
| Стол Bennet | Ish stoli Bennet |
| Стол Easy | Ish stoli Easy |
| Стол Amrita | Ish stoli Amrita |
| Стол HARDER | Ish stoli HARDER |
| Стеллаж Zetta | Stellaj Zetta |
| Стойка / пантограф для микрофона | Mikrofon ustuni / pantografi |
| Стеллаж Linea | Stellaj Linea |
| Переговорный стол №2 | Muzokara stoli №2 |
| Стол Cluster 1 | Ish stoli Cluster 1 |
| Стол Cluster 2 | Ish stoli Cluster 2 |
| Стол Cluster 4 | Ish stoli Cluster 4 |
| Стол Connect | Ish stoli Connect |
| Стол MONARCH | Ish stoli MONARCH |
| Стол Minimal | Ish stoli Minimal |
| Стол Grid | Ish stoli Grid |
| Стол Horizon | Ish stoli Horizon |
| Стул | Stul |
| Диван Puffy 2 | Divan Puffy 2 |
| Дизайнерский пуф | Dizaynerlik puf |
| Кресло дизайнерское | Dizaynerlik kreslo |
| Кресло дизайнерское, HI-A80 | Dizaynerlik kreslo, HI-A80 |
| Кресло дизайнерское, HI-A71 | Dizaynerlik kreslo, HI-A71 |
| Кресло Vero | Kreslo Vero |
| Пуфик (пони) | Puf (poni) |
| Арт-Кресло | Art-kreslo |
| Пуф 101050 | Puf 101050 |
| Пуф HTYG8493 14 | Puf HTYG8493 14 |
| Обеденный стол | Ovqatlanish stoli |
| Обеденный стол, DTA-04 | Ovqatlanish stoli, DTA-04 |
| Раскладной обеденный стол | Yig'ma ovqatlanish stoli |
| Стол обеденный Maria | Ovqatlanish stoli Maria |
| Стол обеденный Braga | Ovqatlanish stoli Braga |
| Стол обеденный Mozart | Ovqatlanish stoli Mozart |
| Стул COMO | Stul COMO |
| Стул MADAME RED | Stul MADAME RED |
| Стул MADAME II BLUE | Stul MADAME II BLUE |
| Стул LINAR | Stul LINAR |
| Стул VELVET | Stul VELVET |
| Диван Frido | Divan Frido |
| Кровать María | Karavot María |
| Кровать Emoción | Karavot Emoción |
| Зеркало | Ko'zgu |
| Настенное зеркало Bubble | Devor ko'zgusi Bubble |
| Зеркало, 139917 | Ko'zgu, 139917 |
| Зеркало, 106812 | Ko'zgu, 106812 |
| Зеркало, 114999 | Ko'zgu, 114999 |
| Зеркало, 118742 | Ko'zgu, 118742 |
| Диван Capri | Divan Capri |
| Диван Valencia | Divan Valencia |
| Софа в стиле TERMINAL | Sofa, TERMINAL |
| Диван Roma | Divan Roma |
| Диван Saros | Divan Saros |
| Диван Bobby | Divan Bobby |

Chiroqlar nomlari (Люстра, Бра, Торшер, 80 ga yaqin) bu ro'yxatga kirmagan: ular mebel halqasida chiqmaydi. Kerak bo'lsa alohida ro'yxat qilinadi.

## 2. Boshqa mebel maydonlari

| Qator | Hozir | Taklif | Kim qiladi |
|---|---|---|---|
| duxovka (728fbbb1) | nomi «duxovka» | «Duxovka» | skript |
| duxovka (728fbbb1) | narx yo'q | do'kon narxi | egasi/do'kon (narxni o'ylab topmadim) |
| Muzlatgich Samsung (4bce90df) | status `pending` | moderatsiyadan o'tkazish | egasi (admin panel) |
| Mikroto'lqinli pech (4f63264a) | status `pending` | moderatsiyadan o'tkazish | egasi |
| Moyka (b13d4125) | status `pending` | moderatsiyadan o'tkazish | egasi |
| chair (d38a3818), table1 (39ee2ef7) | `pending`, nomlari test | rad etish yoki nom berish | egasi |
| 10824 (147573ea, stul) | nomi raqam | haqiqiy nomi | egasi/do'kon |
| Oshxona rakovinasi ×4 | bir xil nom | o'lcham bilan ajratilgan (#453), tegilmadi | — |

## 3. Oboy/pol/shpaklovka nomlari: fayl nomi → nom (K12), 63 ta

«_ (21).jpeg» kabilar uchun rasmni ko'rmasdan nom qo'yib bo'lmaydi: taklif «Oboy 21» (kod hozir ham shunday ko'rsatadi). Yaxshiroq nom berilsa JSON'da «to» ni almashtirish kifoya.

| Turi | Hozir | Taklif |
|---|---|---|
| oboy | 302163456270052180.jpeg | Oboy (nomsiz 1) |
| oboy | 4155-27339 Bryant Gold Crosshatch Wallpaper.jpeg | Bryant oltin to'r naqsh |
| oboy | B059A_BEIGE.jpeg | B059A bej |
| oboy | Boråstapeter Rosewood Night Wallpaper.jpeg | Rosewood Night |
| oboy | Buell _ Pearl _ TFC1937.jpeg | Buell marvarid TFC1937 |
| oboy | Delicacy - 106560020 - Caselio - Tapet - Gul.jpeg | Caselio Delicacy gulli |
| oboy | Download iOS 14 Wallpapers for FREE [100,000+ Mobile & Desktop] - WallpaperGod_com.jpeg | Oboy (nomsiz 2) |
| oboy | EasyDIY Vinyl Flooring _ Carpet Warehouse.jpeg | Vinil naqsh |
| oboy | Katyan-Art Shop _ Redbubble.jpeg | Oboy (nomsiz 3) |
| oboy | Laminates Design 85066 _ Petals _ Merino Laminates.jpeg | Gulbarglar 85066 |
| oboy | Modern Bedroom Wall Coverings.jpeg | Zamonaviy yotoqxona oboyi |
| oboy | Modern Designer Wallpapers and Custom Mural Wallpapers.jpeg | Zamonaviy dizayn oboyi |
| oboy | Neutral Beige Botanical Wall Art _ Minimal Leaf Line Art Print.jpeg | Bej barglar |
| oboy | Olive Leaf Wallpaper in Sand as seen in Rachel & Ryan ‘Holiday Home Makeover’.jpeg | Zaytun barglari, qum rang |
| oboy | Peel and Stick Kids Wallpaper - Stunning & High-Quality Wallpapers – Aesthetic Visuals That Stand Ou.jpeg | Bolalar oboyi |
| oboy | Seamless pattern with symmetric geometric lines_ _ Premium Vector.jpeg | Geometrik chiziqlar |
| oboy | Stylish Living Room Wallpapers.jpeg | Mehmonxona oboyi |
| oboy | TOWN & COUNTRY LUXE Maya Soft Arches Neutral Indoor Area Rug with High-Low Texture, Ivory_Greige, 9'2_x12'5_.jpeg | Yumshoq arkalar, fil suyagi rang |
| oboy | Volumique Multidimensional Slatted Tiles.jpeg | Hajmli reykalar |
| oboy | W30F52 Modern Holiday UF52701.jpeg | Modern Holiday UF52701 |
| oboy | Yellow Transparent Illusion Wallpaper R6722 - Base.jpeg | Sariq illyuziya R6722 |
| oboy | York Wallcoverings.jpeg | York oboyi |
| oboy | _ (1).jpeg | Oboy 1 |
| oboy | _ (18).jpeg | Oboy 18 |
| oboy | _ (19).jpeg | Oboy 19 |
| oboy | _ (2).jpeg | Oboy 2 |
| oboy | _ (20).jpeg | Oboy 20 |
| oboy | _ (21).jpeg | Oboy 21 |
| oboy | _ (22).jpeg | Oboy 22 |
| oboy | _ (23).jpeg | Oboy 23 |
| oboy | _ (25).jpeg | Oboy 25 |
| oboy | _ (26).jpeg | Oboy 26 |
| oboy | _ (27).jpeg | Oboy 27 |
| oboy | _ (28).jpeg | Oboy 28 |
| oboy | _ (29).jpeg | Oboy 29 |
| oboy | _ (3).jpeg | Oboy 3 |
| oboy | _ (30).jpeg | Oboy 30 |
| oboy | _ (32).jpeg | Oboy 32 |
| oboy | _ (33).jpeg | Oboy 33 |
| oboy | _ (34).jpeg | Oboy 34 |
| oboy | _ (35).jpeg | Oboy 35 |
| oboy | _ (36).jpeg | Oboy 36 |
| oboy | _ (37).jpeg | Oboy 37 |
| oboy | _ (38).jpeg | Oboy 38 |
| oboy | _ (39).jpeg | Oboy 39 |
| oboy | _ (5).jpeg | Oboy 5 |
| oboy | _ (6).jpeg | Oboy 6 |
| oboy | _ (7).jpeg | Oboy 7 |
| oboy | koroseal - Commercial Designer Wallcoverings _ Koroseal.jpeg | Koroseal oboyi |
| oboy | oboy.png | Oboy (nomsiz 4) |
| oboy | Римский камень.jpeg | Rim toshi |
| oboy | 地板.jpeg | Pol naqshi |
| pol | Belcrest 500, Stretcher, Seamless Texture.jpeg | Belcrest 500 |
| pol | EasyDIY Vinyl Flooring _ Carpet Warehouse.jpeg | Vinil naqsh |
| pol | _ (44).jpeg | Pol 44 |
| pol | _ (46).jpeg | Pol 46 |
| pol | wood09_1.jpg | Yog'och 09-1 |
| pol | wood09_8.jpg | Yog'och 09-8 |
| shpaklovka | Concrete effect tiles, white.jpeg | Oq beton effekti |
| shpaklovka | Seamless wall white paint stucco plaster texture.jpeg | Oq shtukatura |
| shpaklovka | _ (13).jpeg | Shpaklovka 13 |
| shpaklovka | _ (14).jpeg | Shpaklovka 14 |
| suvoq | Concrete Texture.jpeg | Suvoq (nomsiz 1) |

## 4. Yetishmayotgan modellar (pullik generatsiya qilinmadi)

| Xona | Nima yo'q | Izoh |
|---|---|---|
| Bolalar | bolalar karavoti (0.8–0.9 × 1.6–1.9 m) | eng kichik karavot hozir «Urban mini Dakota kreslo-krovat»; bolalar karavoti umuman yo'q |
| Bolalar | bolalar shkafi, yozuv stoli, o'yinchoq javoni | faqat «FITZ KIDS» stullari bor (2 ta) |
| Oshxona | oshxona shkaflari (yuqori, devorga osiladigan) | devor halqasida faqat «duxovka» bor; pastki shkaflar «Oshxona to'plami 1–3» ichida (pol) |
| Oshxona | muzlatgich | «Muzlatgich Samsung» bor, lekin `pending` — tasdiqlansa chiqadi |
| Oshxona | plita (gaz/elektr) | katalogda umuman yo'q |
| Oshxona | mikroto'lqinli pech | bor, `pending` |
