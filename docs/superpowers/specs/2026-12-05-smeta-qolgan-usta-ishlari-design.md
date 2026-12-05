# Smeta: qolgan usta ishlari (elektr, galtel, mebel, eshik/deraza, demontaj, styajka, chiqindi)

Sana: 2026-12-05. PR #494 ning davomi (u devor, pol, plintus va gipsokarton shift uchun «Ish: ...» qatorlarini qo'shgan).

## Nima uchun

Smeta mijozga **ta'mir byudjetini** bilish uchun kerak. Hozir smeta studio miqdorini biladigan ishlarning bir qismida usta haqqini ko'rsatmaydi. Eski qoplamani sökish, styajka va chiqindi kabi «kalit topshirish» ishlari esa umuman yo'q. Natijada byudjet past chiqadi. Egasining qarori: ikkala guruh ham kiradi. Mijoz ishlarni studio'ning o'zida belgilaydi, xuddi Quvurlar bosqichida quvur chizgandek.

## Maqsadlar

- Studio miqdorini biladigan ishlar uchun avtomatik «Ish: ...» qatorlari:
  - kabel uchun shtroba va kabel yotqizish;
  - chiroq o'rnatish (turi bo'yicha);
  - LED lenta;
  - galtel;
  - mebel va oshxona garniturasini yig'ish;
  - eshik va deraza o'rnatish.
- Studio hozir bilmaydigan ishlar uchun studio'da yangi **«Demontaj»** bosqichi va Pol bosqichida styajka tanlovi:
  - devordan eski qoplamani olib tashlash;
  - poldan eski qoplamani olib tashlash;
  - styajka;
  - qurilish chiqindisini olib chiqish.

  Mijoz studio'da tanlaydi, miqdor xona o'lchamidan olinadi, tanlov `designState` da saqlanadi.
- Har narx norma faylida turadi va admin «Normalar» sahifasidan o'zgaradi. ru va en tarjimalari smeta tarjima tizimi orqali (`smeta_text.py`, `smetaLineText.ts`, locale fayllari, `smeta_locale.json`) qilinadi.

## Maqsad emas

- Eshik, deraza va mebelning **o'z narxi**. Faqat o'rnatish yoki yig'ish ishi qo'shiladi (mebel narxi allaqachon bor).
- Eski qoplamani 3D'da chizish (C faqat tanlov paneli).
- Kabel trassasini chizish: D bo'lagi, keyinroq.
- Usta takliflari va marketplace.

## Muvaffaqiyatsizlik deb hisoblanadi

- Bir ish ikki marta hisoblanishi. Masalan, devor plitkasini sökish va undan keyingi suvoq ishi bir xil narsa emas, lekin bir ishning o'zi ikki qatorda chiqmasligi kerak. Shiftni bo'yash va devorni bo'yash ham o'z qatorlarida qoladi.
- Demontaj yoki styajka tanlanmagan xonada ularning qatori chiqishi.

## Cheklovlar

- PR #494 dagi uslub: `_finish_work_line(label, qty, unit, norm_key, category)`, formula `"{qty} m² × {narx} so'm"`, `category` material qatorinikiga teng.
- Master'ga merge prod'ga deploy qiladi. Har bo'lak alohida PR bo'ladi, merge'ni faqat egasi qiladi.
- Bir vaqtda ko'pi bilan 2 sub-sessiya ishlaydi.
- Uchala bo'lak ham `smeta.py`, `norm_catalog.py`, locale fayllarini o'zgartiradi. Ziddiyatni kamaytirish uchun har bo'lakka o'z norma fayli va o'z joyi beriladi (pastda).

## Ko'rilgan yo'llar (studio bilmaydigan ishlar uchun)

1. **Smeta sahifasida katakchalar.** Avval tanlangan edi, keyin egasi studio'ni afzal ko'rdi: mijoz hammasini bitta joyda qilsin.
2. **Xona bosqichidan avtomatik («eski ta'mir» bosqichi).** UI deyarli o'zgarmaydi, lekin qaysi qoplama sökilishini bilmaydi va hamma narsani taxmin qiladi.
3. **Studio'da tanlov paneli (TANLANDI, C).** Yangi «Demontaj» bosqichi va Pol'da styajka, 3D modellashsiz. Kabel chizish alohida D bo'lagi.

## Bozor narxlari (o'rganildi, 2026-12-05)

Manbalar:
- ustabor.uz blogi, 2026-01;
- alfa-remont.uz prays-listi (yili yo'q, narxlar y.e. da; 1 y.e. ≈ 12 700 so'm deb olindi);
- uznews.uz, 2023-12 (eski).

Topilganlari:
- demontaj: plitka ~2 y.e/m², suvoq ~3 y.e/m², oboy ~1 y.e/m², laminat yoki linoleum ~2 y.e/m², plintus ~2 y.e/m;
- styajka: 5 y.e/m² (5 sm gacha) yoki 25–35 ming so'm/m²;
- chiroq o'rnatish: ~60 ming so'm/dona dan;
- eshik o'rnatish: 500 ming – 1,2 mln so'm/dona;
- shift galteli: ~2 y.e/m;
- gipsokarton shift: bir qavat ~5 y.e/m².

Topilmaganlari: shtroba, kabel metri, LED lenta, mebel yig'ish, chiqindi. Ular uchun taxminiy narx qo'yiladi va faylda shunday deb yoziladi.

Ustalar turlari (narx ro'yxatlaridan): elektrik, santexnik, plitkachi, gipsokartonchi, malyar, pol ustasi, eshik ustasi, demontaj va qora ishlar brigadasi.

## Boshlang'ich narxlar (taklif; bajaruvchi manba izohini faylga yozadi)

| Ish | Birlik | Narx (so'm) | Miqdor qayerdan |
|---|---|---|---|
| Ish: shtroba (elektr kabeli) | m | 15 000 | kabel metri (`_electrical_line` hisoblagan) |
| Ish: kabel yotqizish | m | 5 000 | kabel metri |
| Ish: qandil yoki osma chiroq o'rnatish | dona | 100 000 | `pendant`, `chandelier`, `track`, `led_track` |
| Ish: shift chirog'ini o'rnatish | dona | 60 000 | `ceiling`, `led_panel`, `led_linear`, `bra`, `bath` |
| Ish: spot chiroq o'rnatish | dona | 30 000 | `downlight`, `spotlight`, `ies` |
| Ish: LED lenta o'rnatish | m | 15 000 | LED lenta qatorining metri |
| Ish: galtel o'rnatish | m | 25 000 | galtel qatorining metri |
| Ish: eshik o'rnatish | dona | 500 000 | geometriyadagi `eshik` elementlari (bare emas) |
| Ish: deraza o'rnatish | m² | 150 000 (taxminiy) | geometriyadagi `deraza` elementlari maydoni |
| Ish: mebel yig'ish | dona | 150 000 (taxminiy) | korpus mebel (shkaf, komod, krovat va h.k.) |
| Ish: oshxona garniturasini yig'ish | pog. m | 250 000 (taxminiy) | garnitura uzunligi |
| Ish: devordan eski oboy yoki bo'yoqni olib tashlash | m² | 15 000 | devor sof maydoni |
| Ish: devordan eski plitkani sökish | m² | 30 000 | devor sof maydoni |
| Ish: poldan eski laminat yoki linoleumni olib tashlash | m² | 25 000 | pol maydoni |
| Ish: poldan eski plitkani sökish | m² | 30 000 | pol maydoni |
| Ish: styajka quyish | m² | 40 000 | pol maydoni (+ material qatori, pastda) |
| Qurilish chiqindisini olib chiqish | m² pol | 15 000 | pol maydoni |

PR #494 ga tuzatish: gipsokarton shift ishi 110 000 so'm emas, **80 000 so'm/m²** (bozor: bir qavat ~63 ming so'm, e'lonlar 80–140 ming).

## Bo'laklar (har biri alohida sub-sessiya va PR)

### A. Elektr

- **Norma joyi:** `bathroom_extras_norms.json` → `electrics` (u yerda `work_point_uzs` allaqachon bor). Katalog `ELEC` guruhida.
- **Qatorlar:**
  - shtroba va kabel: kabel qatori (`category="elektr"`) yonida, uning metri bilan;
  - chiroqlar: `_light_lines` dagi har chiroq turi uchun yuqoridagi uch guruhdan biri, soni bo'yicha; `floor_lamp` (torsher) o'rnatilmaydi;
  - LED lenta: `_ceiling_construction_lines` dagi lenta qatori yonida, `category="shift"`.
- **Ikki marta hisoblamaslik:** «Ish: elektr nuqtalarini o'rnatish» rozetka va vyklyuchatel uchun. Chiroq nuqtasi u yerda sanalsa, chiroq o'rnatish ishi chiroqni osishni anglatadi. Bajaruvchi `_electrical_device_lines` nimani sanashini tekshiradi va chiroq nuqtasi ikki marta haq olmasligini ta'minlaydi.

### B. Galtel, eshik, deraza, mebel

- **Norma joyi:** `finish_work_norms.json` (PR #494 fayli). Katalog `FINISH` guruhida.
- **Qatorlar:**
  - galtel: `_galtel_line` yonida, `category` o'sha qatorniki;
  - eshik va deraza: geometriyadan. `category`: eshik uchun yangi `eshik_deraza` guruhi emas, `boshqa` yoki `pardoz`. Bajaruvchi tanlaydi va asosini PR'ga yozadi;
  - mebel: `_furniture_lines` dagi joylashtirilgan buyumlar. Faqat yig'iladigan korpus mebel olinadi; texnika, santexnika, dekor, chiroq olinmaydi. Ro'yxat katalog furniture turidan, bajaruvchi tanlaydi.
  - oshxona garniturasi: `_kitchen_set_line` uzunligidan.

### C. Studio'da «Demontaj» bosqichi va Pol'da styajka (egasi qarori, 2026-12-05)

Egasi smeta sahifasidagi katakchalar o'rniga studio'ni tanladi: «santexnikada quvur chizgandek, mijoz qolgan ishlarni ham studio'da qilsin».

- **Yangi bosqich «Demontaj»**, `RENO_STAGES` (frontend/src/lib/phases.ts) boshida, Quvurlar va Suvoq'dan oldin.
  - Panel (`DemontajSection`, `SuvoqSection` kabi): har devor uchun (va «hammasi») eski qoplama — yo'q / oboy yoki bo'yoq / plitka; pol uchun — yo'q / laminat yoki linoleum / plitka.
  - 3D'da eski qoplamani chizish shart emas. Tanlangan devorni bosqichda belgilab ko'rsatish bajaruvchiga qoldiriladi.
  - Saqlanadi: `designState.demolition = {"walls": {"<wallId>|ALL": "paint_wallpaper|tile"}, "floor": "board|tile"}`; yo'q bo'lsa kalit yozilmaydi.
- **Pol bosqichida styajka:** «Styajka kerak» va qalinlik (sm, default 5). Saqlanadi: `designState.screed = {"thicknessMm": 50}`, yo'q bo'lsa `null` yoki kalit yo'q.
- **Chiqindi:** demontajdan biror narsa tanlansa, «Qurilish chiqindisini olib chiqish» avtomatik qo'shiladi (pol maydoni bo'yicha).
- **Backend:** `compute_estimate` `designState.demolition` va `designState.screed` ni o'qiydi.
  - Norma fayli yangi: `extra_works_norms.json`, `norm_overrides.FILES` ga qo'shiladi, katalogda yangi guruh «Demontaj, styajka va chiqindi».
  - Kategoriyalar: `demontaj` → `tayyorlash`, `styajka` → `pol`, `chiqindi` → `boshqa`. `smeta_groups.py` va `smetaGroups.ts` ikkalasiga qo'shiladi.
  - Devor demontaji miqdori o'sha devorlarning sof maydoni, pol demontaji va styajka pol maydoni.
- **Styajka materiali:** quruq aralashma qoplari. Shop'dagi `styajka` kalitli mahsulot, aks holda norma narxi, taxminiy. Bajaruvchi sarf normasini manba bilan yozadi.
- **Bosqich (delta):** demontaj va styajka mijoz tanlagan bo'lsa, `current_state` dan qat'i nazar chiqadi.
- **i18n:** bosqich nomi, panel matnlari va smeta qatorlari uz/ru/en. Mobil (WebView yoki native) bosqich ro'yxatini qanday olishini bajaruvchi tekshiradi va PR'da yozadi.

### D. Kabel yo'llarini chizish (keyinroq, alohida loyiha)

Montaj bosqichida kabel trassasini quvurlar kabi chizish. A, B, C dan keyin alohida brainstorming va dizayn bilan qilinadi. Ungacha kabel metri nuqtalardan taxmin qilinadi, A dagi shtroba va kabel ishlari ham shu metrdan hisoblanadi.

## Ketma-ketlik

1. A va B parallel boshlanadi (ikkalasi PR #494 tarmog'idan, PR bazasi `claude/smeta-labor-lines-27eb0a`).
2. Biri tugagach C boshlanadi.
3. Merge tartibi: #494 → A → B → C. Har merge'dan keyin keyingi PR master'ga retarget qilinadi, chunki stacked PR'da CI yo'q.
4. Ziddiyatni kamaytirish uchun locale kalitlari har bo'lakda alohida joyga qo'shiladi:
   - A: `work_el_panel` dan keyin;
   - B: `work_board_ceiling` dan keyin;
   - C: `work_parquet` dan keyin.

## Bajaruvchiga qoldirilganlar

- Mebel turlari ro'yxati, eshik va deraza kategoriyasi, styajka sarf normasi.
- Chiroq nuqtasini ikki marta hisoblamaslik tafsiloti.
- Har narx uchun manba izohi.
