# Telefon QA: #404 (quvur stoyakdan o'sadi, quvur UX 3-PR) — iOS, 2026-11-28/29

**Nima tekshirildi:** web PR #404: santexnika bosqichida yangi nuqtaning quvuri stoyakdan nuqtagacha «o'sadi» (0.7 s), butun sxema sessiyada bir marta o'sadi (1.2 s), undo/redo va sudrashda qayta o'smaydi. #402 (quvur yo'lini saqlash) va #403 (quvur narxlari) ham prod'da. iOS ilovadagi Studio WebView'da, prod'da (andozaai.uz).

## Muhit

| | |
|---|---|
| Qurilma | iOS simulyatori **«iPhone 17 Pro (Andoza)»** (iOS 26.0, 402×874 pt), **egasining akkaunti, yangi loyiha**. Android ishlatilmadi. |
| Ilova | `andoza_ai_mobile` `main` **49bcd72c** dan debug build, prod sozlamalari (`API_URL=https://andozaai.uz/api/v1`, `API_BASE_URL`/`STUDIO_BASE_URL=https://andozaai.uz`). `simctl install` bilan yangilandi (ilova o'chirilmadi, akkaunt saqlandi). Til o'zbekcha. Build ichida JS ko'prigi yo'q (toza build). |
| Bundle | Topshiriqda **`index-Dj1lSU92.js`** (28-noyabr kechqurun `curl` bilan tasdiqlangan). **Test paytida prod qayta joylandi:** #406 va #407 deploy'lari 29-noyabr 08:36:52 va 08:40:33 (UZT) da tugadi, hozir prod **`index-C5VE_COl.js`**. Birinchi Studio sessiyasi 08:33 da ochildi va qayta yuklanmadi; 3–6-bandlar 08:40 dan keyin bo'ldi, sahifa jimgina qayta yuklangan-yuklanmaganini aniqlay olmadim. Shuning uchun asosiy topilma (1-band) **08:56 da Studio'ni qaytadan ochib, aniq `C5VE_COl` da takrorlandi** (rasm 13). Ikkala bundle'da #404 bor, #406/#407 quvurga tegmaydi. |
| Xona | Yangi loyiha «Mening uyim», 1 xona «Hammom» 2.5 × 2.0 m (5.0 m²), 3D Master'da yaratildi. Nuqtalar devor halqasi (Devor → Santexnika) orqali qo'shildi: sovuq (B devor, 162 sm), kanalizatsiya (D devor, 215 sm), issiq (B devor, 211 sm). Stoyak avtomatik A devor burchagida edi, sinov paytida A devor bo'ylab 119 sm ga surildi. Egasining boshqa loyihalari ochilmadi. |
| Teginish | Hamma imo-ishoralar **haqiqiy simulyator teginishi** (`tap`, `swipe`, `touch_path`). JS ishlatilmadi. |
| Yozib olish | `xcrun simctl io … recordVideo` (h264), kadrlar 20 fps da ajratildi (AVAssetImageGenerator). Diqqat: simulyator videosi o'zgaruvchan kadr tezligida yoziladi, ekran qimirlamaganda vaqt cho'ziladi. Animatsiya paytidagi vaqtlar (0.7 s o'sish) to'g'ri chiqdi. |

## Natijalar

| # | Band | Natija | Nima ko'rildi |
|---|---|---|---|
| 1 | Yangi nuqtaning quvuri stoyakdan nuqtagacha «o'sadi»; ranglar | ❌ o'sish / ✅ ranglar | **Quvur chizig'ining o'zi o'sish paytida chizilmaydi.** Faqat yorqin «bosh» (kichik shar) stoyakdan yo'l bo'ylab nuqtagacha ~0.7 s da to'g'ri yuradi, uning ortida chiziq yo'q. Bosh nuqtaga yetgach (0.7 s), **butun quvur bir kadrda birdan paydo bo'ladi** (rasm 05, 06, video 12). Kanalizatsiya, issiq va butun sxemaning bir martalik o'sishida (rasm 13, yangi bundle) bir xil. Ranglar to'g'ri: **sovuq ko'k, issiq qizil, kanalizatsiya to'q kulrang (slate)** (rasm 02, 03, 04). Bosh ham shu rangda. |
| 2 | Burchak ortidagi nuqta: quvur har bir bo'lak bo'ylab oxirigacha o'sadi | ⚠️ | Issiq nuqta (B devor) uchun bosh orqa devor bo'ylab → burchakdan o'tib → B devor bo'ylab → yuqoriga nuqtagacha **to'liq, oxirigacha** yurdi (rasm 06). Yo'l (`pathToPoint`) to'g'ri. Lekin 1-banddagi kabi chiziq bo'laklar bo'ylab o'smaydi, oxirida birdan chiqadi. |
| 3 | Undo/redo, stoyak yoki nuqtani sudrash: quvurlar darhol yangilanadi, qayta o'smaydi | ✅ (nuqtani sudrash tekshirilmadi) | **Undo**: issiq quvur bir kadrda yo'qoldi. **Redo**: issiq quvur bir kadrda, boshsiz va o'sishsiz qaytdi (rasm 07). **Stoyakni sudrash** (A devor bo'ylab ~1.2 m): quvurlar barmoq bilan birga har kadrda qisqardi, bosh ham, qayta o'sish ham yo'q (rasm 08). Nuqtaning o'zini 3D'da sudrashni sinamadim (nuqta juda kichik nishon). |
| 4 | AI dizayn qo'llanganda quvurlar o'sadi | ⚠️ o'tkazib yuborildi | **Bepul yo'l** — «Tayyor uslub» («AI'siz, darhol», so'rov yubormaydi): «Zamonaviy» qo'llandi va saqlandi, lekin **hammom uchun preset faqat hammom shkafini qo'yadi** (`BATHROOM_SET = ['hammom_shkafi']`), santexnika jihozi yo'q → yangi nuqta yo'q → o'sadigan narsa yo'q (rasm 09). Dizayn «Qaytarish» bilan bekor qilindi. **«O'z so'zim bilan» / «Rasmdan»** yo'llari `/rooms/{id}/ai-design` orqali pullik LLM API'ni chaqiradi: kredit/pul sarflamaslik qoidasi bo'yicha bosilmadi. |
| 5 | Animatsiya silliq, oxirida magistral «sakramaydi» | ⚠️ / ❌ | Boshning harakati silliq: 50 ms li kadrlarda bir tekis, oxiriga sekinlashib (ease-out) yuradi, uzilishsiz. Mavjud quvurlar (masalan, issiq qo'shilganda sovuq magistral) joyidan qimirlamadi. **Lekin 1-band sababli o'sish oxirida butun yangi quvur (magistral bo'lagi ham, tarmoq ham) bir kadrda paydo bo'ladi.** Foydalanuvchi buni «sakrash» deb ko'radi. |
| 6 | Ingichka Ø50 quvur yo'g'on Ø110 magistral bo'ylab qanday ko'rinadi | ⚠️ tekshirib bo'lmadi | Ø110 faqat **unitaz** nuqtasidan chiqadi (`PLUMBING_NEEDS.toilet = drain(200, 110)`). Do'kon katalogida unitaz yo'q: Jihozlar halqasida Rakovina, Dush, Vanna, Bide, Sochiq quritgich, Kir yuvish mashinasi, Boyler bor (bide Ø50). Devor halqasidagi «Kanalizatsiya» doim Ø50. Shuning uchun bu muhitda Ø110 magistralni hosil qilib bo'lmadi. Ø50 kanalizatsiya 2 px chiziq bo'lib ko'rinadi (rasm 03). |
| 7 | Smeta o'zgarmaydi: yangi kalitsiz eski xonaning jami o'sha-o'sha | ✅ (ko'z bilan) | **Egasining eski xonasi «Mening xonam»** (11.7 m²): uy sahifasidagi kartada test boshida (08:30) ham, oxirida (08:55) ham **21.2 mln** (rasm 11). Xona ochilmadi. **Yangi xonam:** nuqtalarsiz 18.0 mln, uch nuqta va stoyak surilgandan keyin ham kartada **18.0 mln** (rasm 10). Aniq so'm qiymatini «Smeta» sahifasida solishtirmadim (faqat karta, 0.1 mln aniqlikda). |

## Asosiy topilma: o'sayotgan chiziq iOS'da chizilmaydi

- Ko'rinish: `GrowLine` ning `Line2` chizig'i o'sish davomida ko'rinmaydi. Faqat bosh (`<mesh>` shar) ko'rinadi va to'g'ri joyda, to'g'ri tezlikda harakatlanadi. Ya'ni `writeCut` va `growing` xaritasi ishlayapti, muammo chiziqni chizishda.
- Bosh nuqtaga yetishi bilan `active=false` bo'ladi, `staticPipes` to'liq sxemaga qaytadi va oddiy (statik) `Line` chiziladi. Shuning uchun quvur birdan chiqadi.
- Statik `Line` (drei) iOS'da yaxshi chiziladi. Farq faqat o'sayotgan chiziqda: u `visible={false}` bilan yaratiladi, keyin har kadrda `instanceStart` buferi joyida qayta yoziladi (`needsUpdate`) va `geometry.instanceCount` qo'yiladi.
- Taxmin (tekshirilmagan): WebKit/WKWebView'da (ehtimol simulyatorning Metal ustidagi WebGL'ida) shu yo'l chizmaydi. Masalan, birinchi chizish ko'rinmas paytda bo'lmagani uchun instanced atributlar to'g'ri bog'lanmaydi yoki `instanceCount` e'tiborga olinmaydi. **Tavsiya:** desktop Chrome/Safari'da va haqiqiy iPhone'da tekshirish. Agar faqat iOS'da bo'lsa, chiziqni yaratishda `visible={true}` bilan `instanceCount=0` qilish yoki har kadrda `setPositions` ishlatish sinab ko'rilsin.

## Boshqa kuzatuvlar

1. **«Quvur yo'llarini ko'rsatish» standart holda o'chiq va saqlanmaydi.** Yangi xonada ham, Studio qayta ochilganda ham belgi o'chiq turadi va «Quvurlar» bosqichida faqat nuqtalar ko'rinadi, quvur ham, stoyak ham yo'q. Foydalanuvchi o'sishni umuman ko'rmasligi mumkin. Belgi faqat Jihozlar halqasi oxiridagi «Nuqta qo'shish» → Quvurlar paneli ichida.
2. Devor halqasidan nuqta qo'shilganda ko'rinish «Tayyor xona»da qoldi (`stageAfterPlacing` faqat oldinga o'tkazadi). Tayyor xonada quvurlar ko'rinmaydi, shuning uchun nuqta qo'shilgani ham, o'sish ham ko'rinmadi.
3. «Jihozlar» bosqichida panel yopilganda quvurlar va stoyak yashirindi. Ular faqat «Quvurlar» bosqichida yoki panel ochiq turganda ko'rinadi.
4. Preset qo'llangandan keyin «Quvurlar» bosqichida «**Bu bosqichda chiroqlar hali yo'q** · Tayyor xonani ko'rish» banneri chiqdi. Quvurlar bosqichida chiroq haqidagi matn chalg'itadi.
5. Halqadan nuqta qo'shilganda balandlik barmoq tekkan joydan olinadi: kanalizatsiya 215 sm da qoldi (odatda pastda bo'ladi).
6. Jihozlar halqasi aylanma (18 element). Tez surishda kamera aylanib ketadi, chunki halqa hali ochilmagan bo'ladi. Halqa ochilgandan keyin birinchi surish ba'zan e'tiborsiz qoladi.
7. Ilova bir marta tashqaridan yopildi, simulyator o'chdi, qayta yoqilgach xona va nuqtalar joyida edi (saqlangan).

## Prod'da o'zgartirilgan narsalar

- Egasining akkauntida yangi loyiha «Mening uyim» (1 xona «Hammom», 5.0 m²) ochildi, sinovlar shu xonada bo'ldi: 3 nuqta, stoyak A devorda 119 sm, «Zamonaviy» uslub qo'llanib, keyin qaytarildi. **Test oxirida egasining shu sessiyadagi tasdig'i bilan ilovadagi «Loyihani o'chirish» orqali o'chirildi** (dialog: «Mening uyim» va undagi 1 ta xona).
- Egasining boshqa loyihalari («Mening xonam» va boshqalar) ochilmadi, o'zgarmadi. Akkauntdan chiqilmadi.
- Render, pullik va AI so'rov tugmalari bosilmadi, kredit sarflanmadi.
- Simulyator: ilova toza debug build (49bcd72c), akkaunt joyida, simulyator o'chirilgan.

## Rasmlar

- 01: ![01-stoyak-sovuq-burchakdan-otdi](img/2026-11-28-404-01-stoyak-sovuq-burchakdan-otdi.jpg)
- 02: ![02-sovuq-quvur-yon-korinish](img/2026-11-28-404-02-sovuq-quvur-yon-korinish.jpg)
- 03: ![03-kanalizatsiya-kulrang](img/2026-11-28-404-03-kanalizatsiya-kulrang.jpg)
- 04: ![04-issiq-qizil-burchak-ortida](img/2026-11-28-404-04-issiq-qizil-burchak-ortida.jpg)
- 05: ![05-kanal-osish-faqat-bosh](img/2026-11-28-404-05-kanal-osish-faqat-bosh.jpg) (1.80–2.30 s: faqat bosh yuradi; 2.40 s: chiziq birdan chiqdi)
- 06: ![06-issiq-osish-faqat-bosh](img/2026-11-28-404-06-issiq-osish-faqat-bosh.jpg) (1.65–2.32 s: qizil bosh orqa devor → burchak → B devor → yuqoriga; 2.38 s: butun quvur birdan)
- 07: ![07-redo-darhol-osishsiz](img/2026-11-28-404-07-redo-darhol-osishsiz.jpg) (8.50 → 8.55 s: issiq quvur bir kadrda, boshsiz)
- 08: ![08-stoyak-sudrash-darhol](img/2026-11-28-404-08-stoyak-sudrash-darhol.jpg) (2.0–2.4 s: quvurlar stoyak bilan birga qisqaradi)
- 09: ![09-tayyor-uslub-jihozsiz](img/2026-11-28-404-09-tayyor-uslub-jihozsiz.jpg)
- 10: ![10-yangi-xona-smeta-18mln](img/2026-11-28-404-10-yangi-xona-smeta-18mln.jpg)
- 11: ![11-egasi-xonasi-smeta-21mln](img/2026-11-28-404-11-egasi-xonasi-smeta-21mln.jpg)
- 12: [video: issiq quvurning o'sishi (2 s, 200 KB)](img/2026-11-28-404-12-issiq-osish.mp4)
- 13: ![13-yangi-bundle-butun-sxema-faqat-bosh](img/2026-11-28-404-13-yangi-bundle-butun-sxema-faqat-bosh.jpg) (`C5VE_COl`, Studio qayta ochilgandan keyin: 2.1–2.7 s boshlar, 2.8 s chiziqlar birdan)
