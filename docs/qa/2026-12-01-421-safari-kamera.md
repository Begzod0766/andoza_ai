# #421 — Safari'da kamera siljishi QA (2026-12-01)

Avvalgi qism: [2026-12-01-417-safari-telefon.md](2026-12-01-417-safari-telefon.md) (PR #420). U yerda Safari'da tez tap juftliklaridan keyin kamera o'zi siljigan edi. #421 (merge `b406e302`) buni tuzatadi. Quvur kabi elementga tegilgan tap endi ikki marta bosishning yarmi hisoblanmaydi. Ikki marta bosish faqat xonaning o'ziga (devor, pol, bo'sh joy) ishlaydi. Jurnal `camera-focus` va `camera-recentre` qatorlarini yozadi.

## Xulosa

**Tuzatish ishlaydi.**
- Ikki quvurga tez tap'da kamera bir piksel ham siljimadi: 20 urinishning hammasida, kartasiz ham, ✕ dan keyin ham. `camera-focus` bir marta ham chiqmadi.
- Har safar ikkinchi quvurning kartasi ochildi.
- Devor yoki polga ikki marta bosish avvalgidek ishlaydi: 3/3 urinishda `camera-focus` chiqdi va kamera o'sha nuqtaga surildi.

## Muhit

| | |
|---|---|
| Qurilma | iOS simulyatori «iPhone 17 Pro (Andoza)», iOS 26.0, Safari |
| Prod bundle | **`index-wNR9T-iY.js`** (test boshida tekshirildi) |
| Akkaunt | Egasining Safari'dagi saqlangan kirishi. Parol kiritilmadi, akkauntdan chiqilmadi |
| Xona | «Mening uyim» → «Hammom», `…/studio/8f0f98e3…/ichkarida?tapdebug=1`. «Quvurlar» bosqichi, «Quvur yo'llarini ko'rsatish» yoqildi (saqlanmaydi). Kamera stoyaklarga yaqinlashtirildi |
| Quvurlar | Issiq suv stoyagi (ekranda 258,330) va sovuq suv stoyagi (239,320). Oraliq ~21 px, ya'ni ikki marta bosish chegarasidan (30 px) kichik |
| Kamera o'lchovi | Har urinishdan 1.5 s keyin skrinshot olindi. 3D maydon (y 220–470 pt) bitta referens kadr bilan pikselma-piksel solishtirildi. Kamera siljisa farq 20–40% bo'ladi (3-test). Siljimasa farq ochiq karta turiga qarab aynan 0.08% yoki 0.81% bo'ladi: karta yuqori cheti va tanlangan quvur yorug'ligi |
| Vosita | Simulyator vositasining taplari; oraliq `sleep` bilan berildi. Jurnal «Nusxa» → `simctl pbpaste`, keyin «Tozala». Vaqtlar jurnaldagi ms |

## Natijalar

| # | Test | Natija | Nima ko'rildi |
|---|---|---|---|
| 1 | Kartasiz, ikki quvurga tez tap (~20 px), 0.15 va 0.27 s | ✅ **10/10** | Kamera joyida: 10 kadrning hammasi referensdan aynan 0.81% farq qildi, bu sovuq karta ochiq holati. `camera-focus` yo'q. Har safar `card open hot`, keyin `card open cold` |
| 2 | Karta ochiq → ✕ → darhol boshqa quvur | ✅ **10/10** | Kamera joyida: 0.08% yoki 0.81%, ochilgan karta turiga qarab. `camera-focus` yo'q. Ikkinchi tap ✕ `pointerup` dan 19–36 ms keyin keldi, karta har safar ochildi |
| 3 | Nazorat: devor yoki polga ikki marta bosish | ✅ **3/3** | Har safar `camera-focus double tap: the pivot moves to what was tapped`, kamera surildi: farq 21.8%, 40.7%, 29.6% (rasm 01) |

### 1-test urinishlari (kartasiz)

| Urinish | Mo'ljal | 1-tap `pointerup` → 2-tap `pointerdown` | `camera-focus` | Kartalar | Kamera farqi |
|---|---|---|---|---|---|
| 1 | 0.15 s | 1341 → 1477 (136 ms) | yo'q | hot → cold | 0.81% |
| 2 | 0.15 s | 1359 → 1497 (138 ms) | yo'q | hot → cold | 0.81% |
| 3 | 0.15 s | 1370 → 1508 (138 ms) | yo'q | hot → cold | 0.81% |
| 4 | 0.15 s | 1357 → 1494 (137 ms) | yo'q | hot → cold | 0.81% |
| 5 | 0.15 s | 1359 → 1479 (120 ms) | yo'q | hot → cold | 0.81% |
| 6 | 0.27 s | 1357 → 1612 (255 ms) | yo'q | hot → cold | 0.81% |
| 7 | 0.27 s | 1376 → 1648 (272 ms) | yo'q | hot → cold | 0.81% |
| 8 | 0.27 s | 1376 → 1662 (286 ms) | yo'q | hot → cold | 0.81% |
| 9 | 0.27 s | 1376 → 1666 (290 ms) | yo'q | hot → cold | 0.81% |
| 10 | 0.27 s | 1359 → 1632 (273 ms) | yo'q | hot → cold | 0.81% |

### 2-test urinishlari (✕ dan keyin)

| Urinish | Karta → ikkinchi quvur | ✕ `pointerup` → 2-tap `pointerdown` | `camera-focus` | Natija | Kamera farqi |
|---|---|---|---|---|---|
| 1 | sovuq → issiq | 1398 → 1417 (19 ms) | yo'q | `card open hot` | 0.08% |
| 2 | issiq → sovuq | 1360 → 1379 (19 ms) | yo'q | `card open cold` | 0.81% |
| 3 | sovuq → issiq | 1361 → 1380 (19 ms) | yo'q | `card open hot` | 0.08% |
| 4 | issiq → sovuq | 1358 → 1394 (36 ms) | yo'q | `card open cold` | 0.81% |
| 5 | sovuq → issiq | 1346 → 1365 (19 ms) | yo'q | `card open hot` | 0.08% |
| 6 | issiq → sovuq | 1342 → 1362 (20 ms) | yo'q | `card open cold` | 0.81% |
| 7 | sovuq → issiq | 1341 → 1361 (20 ms) | yo'q | `card open hot` | 0.08% |
| 8 | issiq → sovuq | 1363 → 1399 (36 ms) | yo'q | `card open cold` | 0.81% |
| 9 | sovuq → issiq | 1353 → 1372 (19 ms) | yo'q | `card open hot` | 0.08% |
| 10 | issiq → sovuq | 1329 → 1351 (22 ms) | yo'q | `card open cold` | 0.81% |

### 3-test urinishlari (nazorat)

| Urinish | Joy | Taplar orasi | Jurnal | Kamera farqi |
|---|---|---|---|---|
| 1 | pol (150,560) | 1926 → 1947 (21 ms) | `camera-focus`, keyin `ring-open floor` | 21.8% |
| 2 | devor (100,280) | 1979 → 2001 (22 ms) | `camera-focus`, keyin `ring-open wall B` | 40.7% |
| 3 | devor (200,300) | 1906 → 1928 (22 ms) | `camera-focus`, keyin `ring-open wall B` | 29.6% |

## Jurnal parchalari

1-test, 3-urinish (kartasiz, 138 ms): ikki quvur, `camera-focus` yo'q:

```
  1277 pointerdown canvas #1163162074/touch @258,268
  1279 pipe-hit branch-uZrH9DNovSI62REFbSSuz:hot at 3.63 m, 7 hits
  1370 pointerup canvas #1163162074/touch @258,268
  1372 pipe-tap 93 ms
  1372 card open hot branch-uZrH9DNovSI62REFbSSuz:hot
  1508 pointerdown canvas #1163162075/touch @239,258
  1508 pipe-hit branch-uZrH9DNovSI62REFbSSuz:cold at 3.77 m, 7 hits
  1605 pointerup canvas #1163162075/touch @239,258
  1606 pipe-tap 97 ms
  1606 card open cold branch-uZrH9DNovSI62REFbSSuz:cold
```

2-test, 1-urinish (✕ → 19 ms → issiq stoyak):

```
  1398 pointerup button "Yopish" @pipe-card #1163162113/touch @363,430
  1405 click button "Yopish" @pipe-card #1163162113/mouse @363,430
  1405 card-x-click closes the card
  1405 card closed
  1417 pointerdown canvas #1163162114/touch @258,268
  1418 pipe-hit branch-uZrH9DNovSI62REFbSSuz:hot at 3.63 m, 7 hits
  1515 pointerup canvas #1163162114/touch @258,268
  1517 pipe-tap 99 ms
  1517 card open hot branch-uZrH9DNovSI62REFbSSuz:hot
```

3-test, 3-urinish (devorga ikki marta):

```
  1813 pointerdown canvas #1163162164/touch @200,238
  1906 pointerup canvas #1163162164/touch @200,238
  1928 pointerdown canvas #1163162165/touch @200,238
  2023 pointerup canvas #1163162165/touch @200,238
  2025 camera-focus double tap: the pivot moves to what was tapped
  2063 click canvas #1163162165/mouse @200,238
  2063 ring-open wall B
```

## Boshqa kuzatuvlar

1. **Devor yoki polga ikki marta bosilganda kamera surilishi bilan birga devor/pol halqasi ham ochiladi** (3/3). Ikkinchi tap'ning `click` i `ring-open` beradi. Foydalanuvchi faqat kamerani yaqinlashtirmoqchi bo'lsa, halqa ortiqcha. Buni web sessiya ko'rib chiqishi mumkin. Halqa keyingi tap bilan yopiladi (`click-swallowed the click trailing a ring dismiss`). Halqada hech narsa tanlanmadi.
2. Ochiq halqa paytida «Nusxa» tugmasi birinchi bosishda faqat halqani yopadi, jurnalni ikkinchi bosish ko'chiradi.

## Prod'da o'zgartirilgan narsalar

- «Hammom»: faqat kartalar ochilib-yopildi. Devor/pol halqalari 3 marta ochildi va tanlovsiz yopildi. Undo kulrang qoldi. «Quvur yo'llarini ko'rsatish» yoqildi (saqlanmaydi). Kamera surildi (saqlanmaydi).
- Pullik AI va render tugmalari bosilmadi. Parol kiritilmadi, akkaunt yaratilmadi, hech narsa o'chirilmadi.
- Safari'da `?tapdebug=0` ochildi, panel yo'qoldi. Akkauntdan chiqilmadi. Ilova o'chirilmadi. Simulyator test oxirida o'chirildi.

## Rasmlar

- 01: ![01](img/2026-12-01-421-safari-kamera-01-devor-fokus.jpg) 3-test, 3-urinish: devorga ikki marta bosilgach kamera surildi va «devor B» halqasi ochildi
