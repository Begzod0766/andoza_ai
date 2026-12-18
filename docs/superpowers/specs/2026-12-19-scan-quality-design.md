# Skan sifati: tekshiruv belgilari, AI qoidalari, mebel o'lcham sinfi — dizayn

Sana: 2026-12-19. Manba: haqiqiy LiDAR skan, xona `f6bae692` (2026-12-18, mehmonxona,
4,85×3,35 m, shift 2,51 m) va egasi yuborgan 3 ta rasm. Faqat backend.

## Nima uchun

Skan natijasi Studio xonasini to'ldiradi va hozir hamma narsani jim qabul qiladi. Bu xonada:
parda deraza deb olindi (2,53×2,34 m, sill 0), marmar naqshli oboy bitta devorda kafel
(tile_height 2500) va ikkitasida «other» chiqdi, ikki pog'onali gipsokarton shift «plain»,
qandil, 8+ spot va radiator topilmadi, 1,57×1,18 m to'g'ri burchakli stol oval
«Jurnal stoli ERGO OVALE» (163×92 sm) bilan almashtirildi.

Stol tekshiruvi: Studio'dagi `ERGO OVALE` x=465, y=301 mm, ya'ni skandagi joyning o'zi
(skan markazi minus xona uchlari o'rtachasi). Foydalanuvchi surmagan; joy skan bo'yicha,
xato faqat mahsulot tanlovida: uzun tomon mos (−4 %), qisqa tomon 22 % kichik va shakli oval.

## Maqsadlar

1. **Tekshiruv belgilari** (`room_scan.checks`): shubhali natija «tasdiqlanmagan» bo'lib saqlanadi,
   keyingi bosqichdagi tekshiruv oynasi o'qiydi.
2. **AI qoidalari**: finish promptida oboy/kafel farqi, O'zbekistonda keng tarqalgan qoplamalar,
   ikki pog'onali shift, chiroqlar va radiator.
3. **Mebel o'lcham sinfi**: katalog mahsuloti skandagi obyektning o'lcham sinfida bo'lmasa,
   moslik berilmaydi; obyekt o'lchamli umumiy obyekt bo'lib qoladi.

Maqsad emas: Studio (frontend) o'zgarishlari, tekshiruv oynasi UI, prod ma'lumotini tuzatish.
Anti-maqsad: to'g'ri skanni buzish (oddiy deraza, hammomdagi kafel, o'lchami mos stol belgilanmasin).

## Yondashuvlar

- **A. Belgilar alohida ro'yxatda, natija o'zgarmaydi** (tanlangan). `room_scan.checks` — mashina
  o'qiydigan ro'yxat; geometriya o'zgarmaydi. Kafel holatida faqat devor ishonchi 0,45 ga
  tushiriladi (frontend 0,5 dan pastini oldindan belgilamaydi) va `unconfirmed: true` qo'yiladi.
  Afzalligi: oynasi bo'lmagan hozirgi Studio ham jim qabul qilmaydi, keyin tasdiqlash oson.
- B. Shubhali derazani geometriyadan olib tashlash yoki kichraytirish: haqiqiy panoramali deraza
  yoki balkon eshigini buzadi; tanlanmadi.
- C. Belgilarni faqat AI'ga topshirish: pullik, tekshirib bo'lmaydi; tanlanmadi.

## Dizayn

### 1. `app/services/room_scan_checks.py` (sof funksiyalar)

Har belgi:

```json
{"code": "window_floor_to_ceiling", "status": "unconfirmed", "stage": "geometry",
 "target": {"type": "opening", "wall_id": "1", "element_id": "…", "kind": "deraza"},
 "values": {"width_m": 2.53, "height_m": 2.34, "sill_m": 0.0, "ceiling_m": 2.51},
 "hint": "curtain_or_balcony_door",
 "message": "Parda yoki balkon eshigi bo'lishi mumkin — tekshiring"}
```

- `opening_checks(geometry, ceiling_h)`: deraza, sill ≤ 0,1 m va (balandlik > 2,2 m yoki
  shiftgacha ≤ 0,3 m) → `window_floor_to_ceiling`. Studio devor id va element id bilan.
- `finish_checks(finish, room_type)`: quruq xona (`mehmonxona, yotoqxona, bolalar, kabinet, ofis,
  sinf`) devorida `tile` → `tile_in_dry_room`, `stage: "finish"`. Hammom, oshxona, dahliz, balkon va
  noma'lum turda belgi yo'q. `guard_finish` o'sha devorni `unconfirmed: true`, ishonchni ≤ 0,45 qiladi.
- `merge_checks(old, new, stage)`: o'sha bosqichning eski belgilari almashtiriladi, boshqasi qoladi.
- Yuklashda (`upload_room_scan`) geometriya belgilari, finish tahlilida (`_run_finish`) finish
  belgilari yoziladi. `status` hozir faqat `unconfirmed`; tekshiruv oynasi keyin
  `confirmed` / `rejected` yozadi.

### 2. AI qoidalari (`room_finish.py`)

- Devor prompti: kafelda choklar va plitka chegaralari to'r bo'lib ko'rinadi; marmar naqshli oboy —
  chok va to'rsiz yaxlit sirt, tomirlar butun devor bo'ylab, ko'pincha yaltiroq. Choki ko'rinmasa
  kafel demang. O'zbekistonda mehmonxona va yotoqxonada keng tarqalgan: marmar naqshli oboy,
  dekorativ shtukaturka; kafel hammom va oshxonada.
- Devor chaqiruviga xona turi aytiladi (`room_type`, ixtiyoriy), quruq xonada kafel kam uchrashi bilan.
- Objects ro'yxatiga `radiator` turi (deraza ostida, devorda). `room_scan_extras` uni boshqa
  uskunalar kabi joylashtiradi; hozirgi frontend noma'lum turni chizmaydi (xavfsiz).
- Surfaces prompti va sxemasi: `ceiling.tiered` (ikki pog'onali gipsokarton: chetda tushirilgan
  quti/karniz, o'rtasi baland), `lights: {chandeliers, spots}` soni. Natija `finish_analysis`ga
  yoziladi (`ceiling.tiered`, `lights`). Studio'da qo'llash — frontend ishi.
- Testlar: faqat mock javoblar va prompt matnini tekshirish; pullik chaqiruv yo'q.

### 3. Mebel o'lcham sinfi (`room_scan_match.py`)

- `SIZE_CLASS_RATIO = 1.25`: katalog izining har ikki tomoni (uzun–uzun, qisqa–qisqa) skandagidan
  1,25 marta katta yoki kichik bo'lmasligi kerak. Mos kelmagani `match` bo'la olmaydi, faqat
  alternativ. O'z turidagi (rank) va shakli mos (subtype hit) nomzodlar ichidan o'lcham sinfidagisi
  tanlanadi.
- `TableShapeType.rectangular` skanida nomi «oval/dumaloq» bo'lgan stol eng oxiriga suriladi.
- Hech biri mos bo'lmasa: `match=None`, `default_checked=False`, `generic=True`, alternativalar
  qoladi; `size_m`, joy va burilish o'sha — obyekt o'lchamli umumiy obyekt sifatida qoladi.
  (Studio'da qutini chizish — frontend keyingi qadam.)
- Eski «o'lchami farq qiladi, lekin taklif qilinadi» xatti-harakati shu talab bilan almashtiriladi.

### Fixture

`backend/tests/fixtures/room_scan_f6bae692.json`: prod'dan faqat SELECT bilan olingan `raw`,
`objects`, `finish_analysis`, `geometry`, `room_type`, `ceiling_h`; foydalanuvchi id, fayl yo'llari,
`scan_group`, vaqt belgilari olib tashlangan.

## PR'lar

1. Tekshiruv belgilari + mebel o'lcham sinfi.
2. AI qoidalari (prompt, `tiered`, `lights`, `radiator`).

## Builder uchun qolgan

Aniq chegaralar (0,1 / 0,3 / 2,2 m, 0,45, 1,25) test bilan qayd etilgan; keyin haqiqiy skanlar
bo'yicha sozlanadi.
