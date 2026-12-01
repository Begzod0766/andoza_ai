# #417 — Safari'da nazorat testi (2026-12-01)

Avvalgi qism: [2026-12-01-417-tapdebug-telefon.md](2026-12-01-417-tapdebug-telefon.md) (PR #419). U yerda Andoza ilovasida (WebView) ✕ dan keyingi tez tap sahifaga umuman yetmagan edi (3a 0/10, 3b 0/5). Sabab WebKit'dami yoki ilova qatlamidami, aniqlash uchun xuddi shu test simulyatordagi Safari'da qilindi. Egasi ruxsat bergan va Safari'da akkauntiga o'zi kirgan.

## Xulosa

**Safari'da tez tap yo'qolmaydi: 3a 10/10, 3b 5/5. Kartasiz ikki tez tap 0.15, 0.27 va 0.37 s oraliqda ham yetib keladi.** Ikkinchi tap ✕ ning `pointerup` idan 18–36 ms keyin ham sahifaga kelib, kartani ochdi. Demak WebKit (iOS Safari) tap'ni yutmaydi. **Sabab Andoza ilovasining WebView qatlamida.** Ya'ni Flutter'ning `UiKitView` / platform view gesture qatlami (`EagerWebView`) yoki ilova ichidagi WKWebView sozlamasi tap'ni yo'qotadi. Ilovada ~0.27 s gacha bo'lgan ikkinchi tap yo'qolgan, ~0.37 s dagisi yetib kelgan edi.

Web kodida tuzatadigan narsa yo'q. Tuzatish `andoza_ai_mobile` da qilinishi kerak. Bu QA'da mobil kod o'zgartirilmadi.

## Muhit

| | |
|---|---|
| Qurilma | iOS simulyatori «iPhone 17 Pro (Andoza)», iOS 26.0, Safari |
| Prod bundle | **`index-CDf46lUR.js`** (test boshida tekshirildi) |
| Akkaunt | Egasining akkaunti. Safari'da kirishni egasi o'zi qildi, parol kiritilmadi. Test oxirida akkauntdan chiqilmadi |
| Xona | «Mening uyim» → «Hammom», manzil `…/studio/8f0f98e3…/ichkarida?tapdebug=1`. «Quvurlar» bosqichi, «Quvur yo'llarini ko'rsatish» yoqildi (saqlanmaydi) |
| Vosita | Ilovadagi test bilan bir xil: simulyator vositasining taplari, «Nusxa» → `simctl pbpaste`, keyin «Tozala». Vaqtlar jurnaldagi ms |

## Safari va ilova (WebView) yonma-yon

| Test | Andoza ilovasi (WebView) | Safari |
|---|---|---|
| 3a: ✕ → darhol boshqa quvur | ❌ **0/10**, ikkinchi tap'ning qatorlari yo'q | ✅ **10/10** |
| a) ikkinchi `pointerdown canvas` | yo'q (10/10) | bor (10/10), ✕ `pointerup` dan **18–36 ms** keyin |
| b) `pipe-hit` | yo'q | bor (10/10) |
| c) `pipe-tap` / `pipe-tap-drop` | yo'q | `pipe-tap 93–98 ms` (10/10), `pipe-tap-drop` yo'q |
| d) `card open` → `card closed` | ikkinchi `card open` yo'q | `card open` keladi, undan keyin `card closed` yo'q |
| e) ✕ `click` kechikishi | `pointerup` dan 4–10 ms keyin | `pointerup` dan 3–12 ms keyin |
| Kartasiz ikki tez tap, ~0.15 s | ❌ yetmadi (~0.17 s) | ✅ yetdi (154 ms) |
| Kartasiz ikki tez tap, ~0.27 s | ❌ yetmadi (~0.27 s) | ✅ yetdi (273 ms) |
| Kartasiz ikki tez tap, ~0.37 s | ✅ yetdi (371 ms) | ✅ yetdi (389 ms) |
| 3b: darhol, ≤12 px siljigan tap | ❌ **0/5** | ✅ **5/5** |

Ilovada «kartasiz» ustunining 0.15 va 0.27 s qatorlari ✕ → quvur bilan o'lchangan. Qolgan nazoratlarda (quvur → quvur, «Tozala» → quvur) ham ikkinchi tap yetmagan edi. Ilovada oraliqsiz tap juftligining vaqtini jurnaldan o'lchab bo'lmagan. Safari jurnaliga ko'ra vosita ikki tapni **18–36 ms** oraliqda beradi. Ilova hisobotidagi «~0.15 s» taxmini oshirib aytilgan.

### Safari 3a urinishlari

| Urinish | Karta → ikkinchi quvur | ✕ `pointerup` | ✕ `click` | 2-tap `pointerdown` | Oraliq | Natija |
|---|---|---|---|---|---|---|
| 1 | issiq → sovuq | 1348 | 1355 | 1383 | 35 ms | ✅ `card open cold` |
| 2 | sovuq → issiq | 1358 | 1365 | 1394 | 36 ms | ✅ `card open hot` |
| 3 | issiq → sovuq | 1346 | 1352 | 1365 | 19 ms | ✅ |
| 4 | sovuq → issiq | 1345 | 1348 | 1368 | 23 ms | ✅ |
| 5 | issiq → sovuq | 1362 | 1369 | 1381 | 19 ms | ✅ |
| 6 | sovuq → issiq | 1361 | 1368 | 1395 | 34 ms | ✅ |
| 7 | issiq → sovuq | 1359 | 1366 | 1395 | 36 ms | ✅ |
| 8 | sovuq → issiq | 1361 | 1373 | 1379 | 18 ms | ✅ |
| 9 | issiq → sovuq | 1344 | 1350 | 1379 | 35 ms | ✅ |
| 10 | sovuq → issiq | 1363 | 1369 | 1382 | 19 ms | ✅ |

Ikkinchi tap ✕ ning `click` idan **oldin** ham kelishi mumkin (8-urinish: `click` 1373, `pointerdown` 1379, ya'ni deyarli bir vaqtda). Shunda ham karta to'g'ri ochildi.

### Safari 3b urinishlari (10 pt, 80 ms, stoyak bo'ylab)

| Urinish | Oraliq | Siljish | Natija |
|---|---|---|---|
| 1 | 35 ms | `@238,296` → `@237,306` | ✅ `pipe-tap 97 ms`, `card open hot` |
| 2 | 35 ms | `@221,286` → `@221,296` | ✅ `card open cold` |
| 3 | 34 ms | `@238,296` → `@237,306` | ✅ `card open hot` |
| 4 | 35 ms | `@228,196` → `@228,206` | ✅ `card open drain` (kamera siljigan, kanalizatsiya quvuriga tegdi) |
| 5 | 19 ms | `@244,183` → `@243,193` | ✅ `card open hot` |

Ikki urinish hisobga olinmadi. Biri: kamera siljigan, natijada «Nusxa» tap'i halqa ustiga tushdi va jurnal olinmadi. Ikkinchisi: karta oldindan yopiq edi, ✕ tap'i canvas'ga tushdi, siljigan tap pol halqasini ochdi. Halqa bo'sh joyga bosib yopildi, hech narsa tanlanmadi. Undo kulrang qoldi.

## Jurnal parchalari (Safari)

3a, 1-urinish: ikkinchi tap ✕ dan 35 ms keyin keldi va karta ochildi:

```
  1348 pointerup button "Yopish" @pipe-card #484069120/touch @363,451
  1355 click button "Yopish" @pipe-card #484069120/mouse @363,451
  1355 card-x-click closes the card
  1355 card closed
  1383 pointerdown canvas #484069121/touch @239,258
  1384 pipe-hit branch-uZrH9DNovSI62REFbSSuz:cold at 3.77 m, 7 hits
  1480 pointerup canvas #484069121/touch @239,258
  1481 pipe-tap 98 ms
  1482 card open cold branch-uZrH9DNovSI62REFbSSuz:cold
```

Kartasiz, 154 ms:

```
  1375 pointerup canvas #484069161/touch @258,268
  1377 card open hot branch-uZrH9DNovSI62REFbSSuz:hot
  1529 pointerdown canvas #484069162/touch @239,258
  1530 pipe-hit branch-uZrH9DNovSI62REFbSSuz:cold at 3.77 m, 7 hits
  1631 card open cold branch-uZrH9DNovSI62REFbSSuz:cold
```

Kartasiz, 273 ms:

```
  1363 pointerup canvas #484069177/touch @238,303
  1364 card open hot branch-uZrH9DNovSI62REFbSSuz:hot
  1636 pointerdown canvas #484069178/touch @221,293
  1637 pipe-hit branch-uZrH9DNovSI62REFbSSuz:cold at 3.90 m, 3 hits
  1731 card open cold branch-uZrH9DNovSI62REFbSSuz:cold
```

## Boshqa kuzatuvlar

1. **Safari'da kamera bir necha marta o'zi siljidi.** Tez tap juftliklaridan keyin quvurlar ekranda boshqa joyga o'tdi. Masalan, kartasiz 0.15 s testidan keyin keyingi tap quvurga emas, devorga tegib `ring-open wall C` ochildi. Ilovada bunday bo'lmagan, chunki u yerda ikkinchi tap umuman kelmagan. Ehtimol tez ikki `click` kamera fokusini yoki ikki marta bosish harakatini ishga tushiradi. Alohida tekshirish kerak.
2. Halqa ochiq paytda keyingi tap uchun `click-swallowed the click trailing a ring dismiss` yoziladi, bu kutilgan himoya.
3. `?tapdebug=0` ochilgach sariq panel yo'qoldi. Studio akkaunt bilan ochiq qoldi.

## Keyingi qadam (taklif)

- `andoza_ai_mobile` da Studio WebView qatlamini tekshirish. Mobile #75 dagi `EagerWebView` (`EagerGestureRecognizer`) va Flutter iOS platform view'ning `FlutterTouchInterceptingView` / delaying gesture recognizer'ini ~0.3 s ichidagi ikkinchi tap bilan sinash kerak. Masalan, WebView'ni gesture recognizer'siz qo'yib, ikki tez tap'ni solishtirish mumkin.
- Haqiqiy iPhone'da ilova bilan bir marta barmoqda tekshirish foydali.

## Prod'da o'zgartirilgan narsalar

- «Hammom»: faqat kartalar ochilib-yopildi. Ikki marta devor/pol halqasi ochildi va bo'sh joyga bosib yopildi, hech narsa tanlanmadi. Undo kulrang qoldi. «Quvur yo'llarini ko'rsatish» yoqildi (saqlanmaydi).
- Pullik AI va render tugmalari bosilmadi. Parol kiritilmadi, akkaunt yaratilmadi, hech narsa o'chirilmadi.
- Safari'da `?tapdebug=0` ochildi, jurnal o'chdi. Akkauntdan chiqilmadi. Simulyator test oxirida o'chirildi.

## Rasmlar

- 01: ![01](img/2026-12-01-417-safari-telefon-01-jurnal.jpg) Safari, 3b-5: ✕ dan 19 ms keyin siljigan tap, `pipe-hit … hot`, `card open hot`; issiq suv kartasi ochiq
