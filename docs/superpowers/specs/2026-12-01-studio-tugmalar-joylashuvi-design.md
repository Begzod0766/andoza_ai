# Studio tugmalari joylashuvi (telefon): dizayn

Sana: 2026-12-01. Egasi bilan muhokama: mobil asosiy sessiya.

## Maqsad va sabab

Egasining so'zi: foydalanuvchilar Studio'da **asosan sahnani bosib material tanlaydi**. Bu ishda
material tanlagandan keyin «yoqmadi → bekor qil» (Undo) va bosqich almashtirish tez-tez kerak bo'ladi.
Hozir ikkalasi ham ekran tepasida, bitta qo'l bilan ishlaganda bosh barmoq yetmaydigan joyda.
Kam ishlatiladigan tugmalar (kamera, qulf, AI) esa pastda, barmoq ostidagi eng qulay joyni egallab turibdi.

Qoida: **ko'p bosiladigan narsa pastda, barmoq ostida. Kam bosiladigan narsa tepada.**

Muvaffaqiyat: bitta qo'l bilan «sirtni bos → material tanla → Undo» va bosqich almashtirishni
qo'lni siljitmasdan bajarish mumkin bo'ladi. Pullik AI tugmasi tasodifan bosilmaydigan joyda turadi.

## Maqsadlar (faqat telefon, `lg:hidden` ko'rinish)

1. **Tepa qatorga:** ← orqaga, 📷 kamera, AI, 🔓 qulf, ? qo'llanma, ⋮ menyu. Hammasi belgi ko'rinishida bo'ladi.
2. **Pastki qatorga:**
   - chapda: bosqich tanlash;
   - o'rtada: ↶ Undo, ↷ Redo;
   - o'ngda: «+» (burchak menyusi).
3. **Bosqich tanlash:**
   - yopiq holatda joriy bosqichning **belgisi va tartib raqami**, masalan «🖌 4/9»;
   - ochilganda ro'yxat **yuqoriga** ochiladi va har bir qatorda **belgi va to'liq nom** turadi.
4. **Kamera ko'rinishi** (faqat telefondagi oddiy aylantiriladigan ko'rinish; qotirilgan kameralar va 360 o'zgarmaydi,
   shunda render va saqlangan rasmlar avvalgidek qoladi — *quruvchi qarori*): xona pastroq va kattaroq ko'rinadi, devor va pol ekranning o'rta-pastki qismiga
   (barmoq zonasiga) tushadi. Hozir xona ekranning yuqori yarmida, pastki ~35% bo'sh turadi.
5. **Halqa menyudagi rasmli tugmalar yozuvi** 8 px dan 11–12 px ga kattalashadi (`SurfaceRadialMenu.tsx`).

## Maqsad emas

- Desktop ko'rinishi (`lg:` va undan katta): o'zgarmaydi.
- Chap qo'l rejimi: hozircha qilinmaydi (egasining roziligi bilan). Keyin kerak bo'lsa, alohida ish bo'ladi.
- Halqa menyular va burchak menyusining **ichidagi** narsalar. Bu andoza_ai#426 («xona turiga mos menyular») ishi.
- Mobil Flutter ilova: o'zgarmaydi, Studio WebView ichida ochiladi.

## Bo'lmasligi kerak (anti-maqsad)

- Tugmalar bir-birini yoki 3D sahnani to'sib qo'yishi.
- Ochilgan ro'yxat (bosqichlar yoki kameralar) boshqa tugmalar ustiga tushib, noto'g'ri bosilishiga sabab bo'lishi.
  Bu oldin bo'lgan, qarang `CameraBar.tsx` izohi: QA 2026-11-05 R3, R5.
- Studio qo'llanmasining buzilishi. Qadamlar `data-tour` belgilariga tayanadi: `stage`, `stage-list`, `undo`,
  `menu`, `help`, `camera`, `lock`, `arc`. Tugma ko'chganda qo'llanma uni yangi joyda topishi kerak.
- Telefonda 44 pt dan kichik bosiladigan joy bo'lishi.

## Cheklovlar va hozirgi holat

- **Undo/Redo:** `pages/studio/StudioPage.tsx` sarlavhasida (`data-tour="undo"`, `UndoRedoButtons`).
  Sarlavha boshqa Studio ko'rinishlari bilan umumiy. Pastga faqat 3D ko'rinishda ko'chadi;
  boshqa ko'rinishlarda qanday turishi quruvchiga qoldiriladi (pastga qarang).
- **Bosqich tanlash:** `components/studio/MobileStagePicker.tsx`. Hozir 3D ustida tepada turadi va ro'yxati pastga ochiladi.
  Tarix: telefondagi bosqich ro'yxati ilgari ikki marta (2026-09-28, 2026-11-07) «xalaqit beradi» deb olib tashlangan
  va bitta tugmaga aylantirilgan. Yangi joylashuvda ham u **bitta kichik tugma** bo'lib qoladi.
- **Kamera, qulf, AI, xonalarni siljitish:** `pages/studio/three-d/CameraBar.tsx`, pastki chap qatorda.
  - Kamera tugmasi kameralar ro'yxatini ochadi: 360 va qotirilgan kameralar.
  - Kamera tanlangach, pastda **Render** (pullik) tugmasi, kadr shakli va galereya chiqadi.
  - Kamera rejimida tahrirlash tugmalari (burchak menyusi) yashiriladi (`showsEditingCorners`).
- **Kameraning o'zi pullik emas**, u faqat ko'rinish tanlaydi. Pullik narsa uning ortidan chiqadigan Render tugmasi.
  (Muhokamada «kamera = render, pullik» deyilgan edi; to'g'risi shu.)
- **Xonalarni siljitish** tugmasi (`MoveRoomsButton`) va **Kvartira** almashtirgichi faqat bir necha xonali kvartirada chiqadi.
- **Burchak menyusi** (`QuarterArcMenu`, `ThreeDPage.tsx`): #426 dan keyin Mebel va Jihozlarga qisqaradi, «+» bo'lib qoladi.
- Uch til: uz/ru/en. Bosqich belgilari matnsiz bo'lgani uchun har bir tugmada `aria-label` bo'lishi shart.

## Yondashuvlar

| # | Yo'l | Tanlandimi |
|---|---|---|
| 1 | Mavjud komponentlarni ko'chirish: `MobileStagePicker`, `UndoRedoButtons` va `CameraBar` ichidagi tugmalarning joyi va ochilish yo'nalishi o'zgaradi | ✅ yagona to'g'ri yo'l: hamma tugma allaqachon bor, faqat joyi o'zgaradi |
| 2 | Telefon uchun yangi umumiy pastki panel komponenti yozish | ❌ ko'proq ish va xavf. Hozirgi «qator qimirlamasin» qoidalari qaytadan yozilishi kerak bo'ladi |

**Tartib (quruvchi qarori):** bu ish #426 dan keyin, alohida PR'da qilinadi. Ikkalasi ham `ThreeDPage.tsx` va burchak menyusiga tegadi.

## Egasi qaror qilganlari

- Ko'p bosiladigan pastda, kam bosiladigan tepada.
- Qulf va AI tepaga chiqadi.
- Kamera tepaga, bosqich tanlash pastga (joylari almashadi).
- Bosqich tanlash: yopiq holatda belgi va raqam, ochilganda belgi va nom.
- «+» burchakda qoladi (Mebel va Jihozlar).
- Chap qo'l rejimi hozircha yo'q.
- **Bosqich eslatmasi** (`StageBanner`, hozir `ThreeDPage.tsx` da bosqich tugmasi tagida): bosqich tugmasi bilan birga pastga,
  pastki qatorning ustiga tushadi. U ixcham va bitta satr bo'ladi, faqat biror narsa yashirilganda chiqadi.
  «Tayyor xona»da ko'rinmaydi. «To'liq xonani ko'rsat» tugmasi saqlanadi.

## Joylashuv

```
┌──────────────────────────┐
│ ←      📷  AI  🔓   ?  ⋮ │
│                          │
│     ┌──────────────┐     │
│     │   3D xona    │     │
│     └──────────────┘     │
│                          │
│ (eslatma: … yashirilgan) │
│ [🖌 4/9 ▴]   ↶ ↷        ＋ │
└──────────────────────────┘
```

Bosqich belgilari (taklif; quruvchi lucide'dan aniq belgisini tanlaydi):

| Bosqich | Belgi |
|---|---|
| Quvurlar | quvur yoki kalit |
| Suvoq | g'isht yoki mala |
| Shpaklovka | shpatel |
| Bo'yoq / Gul qog'oz | mo'yqalam |
| Pol | to'r (kafel) |
| Montaj | rozetka |
| Jihozlar (faqat hammom/oshxona) | tomchi |
| Chiroq | lampochka |
| Mebel | divan |
| Tayyor xona | belgi ✓ |

Raqam xonadagi bosqichlar soniga qarab yoziladi (`visibleStages`): hammom va oshxonada 9 ta (Quvurlar va Jihozlar bilan),
boshqa xonalarda 7 ta. «Tayyor xona» alohida raqam olmaydi: u ✓ belgisi va «N/N» bilan ko'rsatiladi,
ya'ni «hamma bosqich tugagan» (*quruvchi qarori*). `aria-label` uchala tilda bosqich nomini to'liq aytadi.

## Quruvchiga qoldirilganlar

- Belgilarning aniq tanlovi va ochilgan ro'yxatning ko'rinishi.
- Kamera tepaga chiqqanda uning ro'yxati **pastga** ochilishi kerak. Kamera rejimidagi Render, kadr shakli va galereya
  qayerda turishi quruvchiga qoldiriladi. Shart: Render barmoq ostida tasodifan bosiladigan joyda bo'lmasin.
- Xonalarni siljitish va Kvartira tugmalari (faqat ko'p xonali kvartirada) qayerga tushishi: tepa qatorga sig'masa,
  ikkinchi qator yoki ⋮ menyu.
- Undo/Redo 3D'dan boshqa Studio ko'rinishlarida (2D, smeta va h.k.) sarlavhada qoladimi yoki yo'q.
- Kamera ko'rinishini pastga tushirishning aniq usuli (kamera nishoni yoki FOV) va qancha pastga.
- Testlar: `CameraBar`, `MobileStagePicker` va `StudioTour` testlari yangilanadi.
- Telefon QA (iPhone simulyatorida Andoza ilovasi):
  - bitta qo'l bilan «bos → tanla → Undo»;
  - bosqich almashtirish;
  - ro'yxatlar boshqa tugmalarni to'smasligi;
  - qo'llanma oxirigacha o'tishi;
  - uch tilda tekshirish.

## Eslatma: egasi 2026-12-02

Telefonda burchak menyusi butunlay olib tashlandi («Butunlay olib tashla»). Yuqoridagi «“+” burchakda qoladi (Mebel va
Jihozlar)» qarori bekor. Pastki qator: chap ustunda xona turi chipi ustida va bosqich ostida, ↶ ↷ qolgan joyda
markazda. Burchakdagi narsalar pol, devor va shift halqalariga o'tdi (2026-12-02 «mebel pol va devor halqasida»
spec'ining qo'shimchasi).
