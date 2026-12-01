# #417 — iPhone'da `?tapdebug=1` jurnali bilan QA (2026-12-01)

Avvalgi QA: [2026-11-29-414-telefon.md](2026-11-29-414-telefon.md) (PR #416). U yerda 3a-band topilgan edi: quvur kartasi ✕ bilan yopilishi bilan darhol (~0.15 s) boshqa quvur bosilsa, karta ochilmaydi (0/10). #417 (merge `f4df28c7`) himoyalar va yashirin tap jurnalini qo'shdi. Bu QA jurnal bilan tap'ni kim yutishini aniqlaydi.

## Xulosa

**Tez tap'ni iOS (WebView qatlami) yutadi. U sahifaga umuman yetib kelmaydi.** 10 ta ochilmagan urinishning hech birida ikkinchi tap'ning qatorlari yo'q: `pointerdown canvas`, `touchstart`, `pipe-hit`, `pipe-tap` yoki `pipe-tap-drop` ham chiqmadi. `pointerId` ham o'tkazib yuborilmaydi: ✕ `#…425`, keyingi yetib kelgan tap «Nusxa» `#…426`. Demak WebKit bu tap uchun pointer yaratmagan. ✕ ning `click` qatori kechikmaydi: `pointerup` dan 4–10 ms keyin keladi. Karta qayta yopilmaydi: har safar bitta `card-x-click closes the card` → `card closed`, undan keyin hech narsa yo'q.

Bu ✕ yoki kartaga bog'liq emas. **Kartasiz ham** quvurdan quvurga yoki «Tozala» tugmasidan quvurga ~0.15–0.27 s ichida berilgan ikkinchi tap sahifaga yetmaydi. Oraliq ~0.37 s va undan ko'p bo'lsa tap yetib keladi va karta har safar ochiladi. **Nativ Flutter ekranida** («Do'kon» → darhol «Ustalar») shu tezlikdagi ikkinchi tap yetib keldi. Ya'ni simulyator vositasi tap'ni yo'qotmaydi. Tap WebView qatlamida (WKWebView yoki Flutter platform view) yo'qoladi va JS'gacha yetmaydi. Shuning uchun web kodidagi himoyalar bu holatni tuzata olmaydi.

## Muhit

| | |
|---|---|
| Qurilma | iOS simulyatori «iPhone 17 Pro (Andoza)», iOS 26.0, 402×874 pt |
| Prod bundle | **`index-CDf46lUR.js`** (test boshida ham, oxirida ham shu nom) |
| Yo'l | **Andoza ilovasi (WebView).** `andoza_ai_mobile` main `49bcd72c` asosida lokal debug build qilindi, prod `--dart-define` bilan. `studioRoomPath` ga `tapdebug=1` qo'shildi, keyin `0`. O'zgarish commit qilinmadi. Oxirida toza build qayta o'rnatildi, unda panel yo'q. Safari ishlatilmadi |
| Akkaunt | Egasining akkaunti, «Mening uyim» → «Hammom» (5.0 m²). «Quvurlar» bosqichi, «Quvur yo'llarini ko'rsatish» yoqildi (saqlanmaydi) |
| Quvurlar | Issiq suv stoyagi (`branch-…:hot`, ekranda 263,352) va sovuq suv stoyagi (`branch-…:cold`, 241,345). Har urinishda navbat bilan almashtirildi |
| Vosita | Taplar simulyator vositasi bilan berildi (haqiqiy barmoq emas). Jurnal «Nusxa» bilan olindi va `simctl pbpaste` bilan o'qildi, keyin «Tozala». Vaqtlar jurnaldagi ms |

Ekran va sahifa koordinatasi: sahifadagi `y` = ekrandagi `y` − 62 (WebView status bar ostidan boshlanadi).

## Natijalar

| # | Band | Natija | Nima ko'rildi |
|---|---|---|---|
| 3a | Karta ochiq → ✕ → darhol (~0.15 s) boshqa quvur | ❌ **0/10** | Har urinishda ✕ ishladi: `card-x-press`, `click`, `card-x-click closes the card`, `card closed`. Ikkinchi tap'dan **hech qanday qator yo'q** (rasm 01) |
| 2a | Ikkinchi tap'ning `pointerdown canvas` qatori bormi? | **Yo'q (10/10)** | `touchstart` va `pointerup` ham yo'q, `pointerId` ham sakramaydi. **Tap'ni iOS yutgan** |
| 2b | `pipe-hit` bormi? | Yo'q (10/10) | Sahifaga tap kelmagani uchun raycast ham bo'lmagan |
| 2c | `pipe-tap` yoki `pipe-tap-drop <sabab>` bormi? | Yo'q (10/10) | Drop sababi yo'q: tap web kodigacha yetmagan |
| 2d | `card open` dan keyin `card closed` keldimi? | Yo'q | Ikkinchi `card open` bo'lmagan. Yagona `card closed` ✕ niki, oldidagi qator `card-x-click closes the card`. `r3f-missed` bitta ham yo'q |
| 2e | ✕ ning `click` qatori qachon keldi? | O'z vaqtida | `pointerup` → `click` 4–10 ms (pastdagi jadval). Karta `click` bilan bir ms ichida yopiladi |
| 3b | ✕ dan darhol ≤12 px siljigan tap | ❌ **0/5** | `touch_path` 10 pt, 80 ms, stoyak bo'ylab. 5 marta ham sahifaga hech narsa kelmadi. Solishtirish uchun ✕ dan ~0.42 s keyin xuddi shunday siljigan tap **2/2 ochdi**: `pointerup @262,293`, `pipe-tap 77 ms`, `card open hot` (rasm 02) |
| 4 | `?tapdebug=0` rejimida panel yo'q | ✅ | Sariq «tapdebug» paneli va tugmalar chiqmadi (rasm 03). Parametrsiz toza build'da ham panel yo'q |

### 3a urinishlari

| Urinish | Karta → ikkinchi quvur | ✕ `pointerup` → `click` (ms) | Ikkinchi tap qatorlari | Natija |
|---|---|---|---|---|
| 1 | issiq → sovuq | 5941 → 5950 (9) | yo'q | ❌ |
| 2 | sovuq → issiq | 8872 → 8877 (5) | yo'q | ❌ |
| 3 | issiq → sovuq | 1357 → 1363 (6) | yo'q | ❌ |
| 4 | sovuq → issiq | 1360 → 1369 (9) | yo'q | ❌ |
| 5 | issiq → sovuq | 1348 → 1358 (10) | yo'q | ❌ |
| 6 | sovuq → issiq | 1375 → 1380 (5) | yo'q | ❌ |
| 7 | issiq → sovuq | 1358 → 1363 (5) | yo'q | ❌ |
| 8 | sovuq → issiq | 1356 → 1360 (4) | yo'q | ❌ |
| 9 | issiq → sovuq | 1338 → 1342 (4) | yo'q | ❌ |
| 10 | sovuq → issiq | 1391 → 1396 (5) | yo'q | ❌ |

Yana bitta urinish hisobga olinmadi: tap ✕ ga emas, karta ichiga (`div @pipe-card`) tushdi, karta yopilmadi. Sovuq suv kartasida «+9 ming» qatori bor, shuning uchun ✕ yuqoriroqda (y≈556, issiq kartada 577). Undan keyingi quvur tap'i ham sahifaga yetmadi.

### Nazorat: oraliq va kartasiz taplar

| Tajriba | Oraliq (birinchi `pointerup` → ikkinchi `pointerdown`) | Ikkinchi tap sahifaga yetdimi | Natija |
|---|---|---|---|
| ✕ → quvur, oraliqsiz | ~0.1–0.2 s (taxmin) | yo'q | ❌ 10/10 |
| ✕ → `sleep 0.1` → quvur | ~0.17 s (taxmin) | yo'q | ❌ |
| ✕ → `sleep 0.2` → quvur | ~0.27 s (taxmin) | yo'q | ❌ |
| ✕ → `sleep 0.3` → quvur | **371 ms** (jurnal) | ha | ✅ `pipe-hit … cold`, `pipe-tap 95 ms`, `card open cold` |
| ✕ → `sleep 0.35` → siljigan tap | **422 / 422 ms** (jurnal) | ha | ✅ 2/2 |
| Karta yopiq: issiq quvur → darhol sovuq quvur | — | yo'q | birinchisi `card open hot`, ikkinchisidan qator yo'q |
| «Tozala» tugmasi → darhol quvur | — | yo'q | quvur tap'idan qator yo'q |
| Nativ Flutter: «Do'kon» → darhol «Ustalar» | — | **ha** | «Ustalar» ekrani ochildi |

Yetib kelmagan taplarda oraliqni jurnaldan o'lchab bo'lmaydi. Ular `sleep 0.3` dagi o'lchovdan hisoblangan: vosita chaqiruvi taxminan 70 ms qo'shadi. Chegara taxminan **0.27–0.37 s** orasida.

## Jurnal parchalari

3a, 1-urinish (issiq karta ochiq → ✕ → darhol sovuq stoyak). Keyingi qator 14 s keyin bosilgan «Nusxa» tugmasi:

```
  5840 pointerdown button "Yopish" @pipe-card #45898413/touch @363,515
  5842 card-x-press branch-uZrH9DNovSI62REFbSSuz:hot
  5843 touchstart button "Yopish" @pipe-card @363,515
  5941 pointerup button "Yopish" @pipe-card #45898413/touch @363,515
  5942 touchend button "Yopish" @pipe-card @363,515
  5950 click button "Yopish" @pipe-card #45898413/mouse @363,515
  5951 card-x-click closes the card
  5951 card closed
 19609 pointerdown button "Bekor qilish" #45898414/touch @212,16
```

3a, 3-urinish: `pointerId` ✕ da `…425`, «Nusxa» da `…426`, ya'ni oradagi quvur tap'i pointer olmagan:

```
  1260 pointerdown button "Yopish" @pipe-card #45898425/touch @363,515
  1261 card-x-press branch-uZrH9DNovSI62REFbSSuz:hot
  1357 pointerup button "Yopish" @pipe-card #45898425/touch @363,515
  1363 click button "Yopish" @pipe-card #45898425/mouse @363,515
  1363 card-x-click closes the card
  1363 card closed
  3629 pointerdown button "Bekor qilish" #45898426/touch @212,16
```

Nazorat, ✕ → `sleep 0.3` → sovuq stoyak (yetib keldi, karta ochildi):

```
  1365 pointerup button "Yopish" @pipe-card #45898457/touch @363,515
  1374 click button "Yopish" @pipe-card #45898457/mouse @363,515
  1375 card-x-click closes the card
  1375 card closed
  1736 pointerdown canvas #45898458/touch @241,283
  1737 pipe-hit branch-uZrH9DNovSI62REFbSSuz:cold at 3.78 m, 7 hits
  1830 pointerup canvas #45898458/touch @241,283
  1832 pipe-tap 95 ms
  1832 card open cold branch-uZrH9DNovSI62REFbSSuz:cold
```

3b solishtirish, ✕ → `sleep 0.35` → 10 pt siljigan tap (yetib keldi, karta ochildi):

```
  1364 pointerup button "Yopish" @pipe-card #45898491/touch @363,494
  1373 card closed
  1786 pointerdown canvas #45898492/touch @264,283
  1788 pipe-hit branch-uZrH9DNovSI62REFbSSuz:hot at 3.58 m, 7 hits
  1865 pointerup canvas #45898492/touch @262,293
  1865 pipe-tap 77 ms
  1865 card open hot branch-uZrH9DNovSI62REFbSSuz:hot
```

Kartasiz nazorat (issiq → darhol sovuq). Faqat birinchi tap bor:

```
  1264 pointerdown canvas #45898468/touch @263,290
  1266 pipe-hit branch-uZrH9DNovSI62REFbSSuz:hot at 3.62 m, 7 hits
  1360 pointerup canvas #45898468/touch @263,290
  1362 pipe-tap 96 ms
  1362 card open hot branch-uZrH9DNovSI62REFbSSuz:hot
  3514 pointerdown button "Bekor qilish" #45898469/touch @212,16
```

## Boshqa kuzatuvlar

1. Panel tugmalari («Tozala», «Nusxa») Studio'ning «Bekor qilish» (undo) tugmasi ustida turadi. `pointerdown` jurnalda `button "Bekor qilish"` deb yoziladi, `click` esa `button @tapdebug` ga keladi. Undo tugmasi o'sha paytda faol emas edi (kulrang), tarix o'zgarmadi. Lekin jurnalni o'qishda chalg'itadi.
2. «Tozala» bosilganda log o'sha `click` ichida tozalanadi. Shuning uchun «Tozala» tap'ining o'z qatorlari jurnalda qolmaydi.
3. Avvalgi kuzatuvlar o'z kuchida: «Quvur yo'llarini ko'rsatish» saqlanmaydi, Studio «Tayyor xona» bosqichida ochiladi. «Quvurlar» bosqichida jihozlar bo'lsa ham «Bu bosqichda santexnika jihozlari, chiroqlar, mebel hali yo'q» banneri chiqadi.

## Keyingi qadam (taklif)

- Yutish WebKit'ning o'zidami yoki Flutter platform view qatlamidami, aniqlash uchun xuddi shu testni **Safari'da** (`?tapdebug=1`) qilish kerak. Andoza simulyatorida Safari ishlatish egasining ruxsatini talab qiladi, shuning uchun bu QA'da qilinmadi. Safari'da ham yutilsa, sabab WebKit (iOS ikki-tap aniqlashi). Faqat ilovada yutilsa, `andoza_ai_mobile` dagi `EagerWebView` yoki Flutter `UiKitView` gesture qatlamini tekshirish kerak.
- Haqiqiy iPhone'da barmoq bilan ham tekshirish foydali. #414 da odamga yaqin (~0.4 s) oraliqda 6/11 ochilgan edi, bu chegaraga yaqin.

## Prod'da o'zgartirilgan narsalar

- «Mening uyim» → «Hammom»: faqat kartalar ochildi va yopildi. Balandlik, yo'l, ulash tanlovlari o'zgartirilmadi. Undo bosilmadi.
- «Quvur yo'llarini ko'rsatish» yoqildi (saqlanmaydi). Kamera yaqinlashtirildi (saqlanmaydi).
- Pullik AI va render tugmalari bosilmadi. Parol kiritilmadi, akkaunt yaratilmadi, hech narsa o'chirilmadi. Til o'zgartirilmadi (uz).
- Lokal debug build o'zgarishi qaytarildi. Simulyatorga toza debug build (prod `--dart-define`) qayta o'rnatildi. Simulyator test oxirida o'chirildi.

## Rasmlar

- 01: ![01](img/2026-12-01-417-tapdebug-telefon-01-tez-tap-jurnal.jpg) ✕ → darhol issiq stoyak: jurnalning eng yangi qatori `card closed`, ikkinchi tap'dan qator yo'q, karta ochilmadi
- 02: ![02](img/2026-12-01-417-tapdebug-telefon-02-042s-ochiladi.jpg) ✕ → ~0.42 s → 10 pt siljigan tap: sovuq suv kartasi ochildi
- 03: ![03](img/2026-12-01-417-tapdebug-telefon-03-tapdebug0-panel-yoq.jpg) `?tapdebug=0`: sariq panel yo'q
