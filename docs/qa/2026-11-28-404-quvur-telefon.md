# Telefon QA: #404 (quvur o'sishi) + #406, #407, #408, #410 — iOS, 2026-11-28/29

> **Qo'shimcha (29-noyabr, 2-qism):** asosiy sessiya so'rovi bilan #406 (SW'siz yangilanish banneri), #407 (iOS callout, ushlash nuqtasi), #408 (quvur kartasi) va #410 (o'sayotgan quvur tuzatildi) ham shu qurilmada tekshirildi — bandlar 8–21 va 1b/2b/5b, pastdagi «2-qism» bo'limida.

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


---

# 2-qism: #406, #407, #408 va #410 (2026-11-29, 09:00–10:05)

## Muhit (2-qism)

| | |
|---|---|
| Qurilma | O'sha «iPhone 17 Pro (Andoza)», egasining akkaunti. **Egasining shu sessiyadagi ruxsati bilan yana bitta yangi sinov loyihasi** ochildi (birinchisi o'chirilgan edi): «Mening uyim», 1 xona «Hammom» 2.5 × 2.0 m. Unga devor halqasidan kir yuvish mashinasi (chap devor) va sochiq quritgich (o'ng devor) qo'yildi. |
| Bundle | Bu qism davomida prod uch marta almashdi: `C5VE_COl` (#406, #407) → `BUMSMvH0` (#408) → **`CqSoFksQ`** (#410, 09:35 da `curl` bilan tasdiqlandi). 8–10, 14–21 va 1b/2b/5b bandlari Studio 09:36 da qaytadan ochilgandan keyin, aniq **`CqSoFksQ`** da bo'ldi. 11–13 bandlari 09:21–09:29 da, `BUMSMvH0`/`C5VE_COl` da (ikkalasida #407 bor). |
| Ilova | `main` 49bcd72c dan debug build. **#406 ni taqlid qilish uchun faqat lokal, commit qilinmagan o'zgarish:** Studio sahifasi yuklangach WebView'ga kichik JS qo'yildi — u shu tabdagi **birinchi `fetch('/')` javobidagi entry nomini** `index-QAFAKE00.js` ga almashtiradi (deploydan keyingi holat kabi), keyingilarga tegmaydi (`sessionStorage`). Prod'ga hech narsa yozilmadi, tarmoqqa ortiqcha so'rov ketmadi. Test oxirida o'zgarish qaytarildi va toza build qayta o'rnatildi. |
| Uzilishlar | 09:13–09:18 da boshqa sessiya («pipe-ux-spec») shu simulyatorda `simctl openurl` bilan Safari'da localhost sahifasini ochdi (jurnal: CoreSimulatorBridge «Opening URL»). Men to'xtadim, u boshqa simulyatorga o'tdi. 09:30–09:32 da simulyator o'zi o'chib qoldi (hech bir sessiya o'chirmagan), qayta yoqildi. Bu oraliqlardagi kuzatuvlar natijaga kiritilmadi. |

## Natijalar (2-qism)

| # | Band | Natija | Nima ko'rildi |
|---|---|---|---|
| 8 | #406: SW'siz, deploydan keyin «Yangi versiya tayyor» banneri chiqadi | ✅ (taqlid) | Studio 09:36 da ochildi, **09:41 da (5 daqiqalik `BUILD_CHECK_MS` bo'yicha) banner chiqdi**: «Yangi versiya tayyor. · Saqlab yangilash» (rasm 17). ⚠️ **Ilovani fondan qaytarganda tekshiruv ishlamadi:** ilova ikki marta fonga ketib qaytdi (Safari ustiga chiqqan), lekin banner chiqmadi — WKWebView `visibilitychange` ni yubormagan yoki fondagi taymer to'xtagan bo'lishi mumkin. Ya'ni iOS'da banner faqat sahifa oldinda 5 daqiqa turgandan keyin chiqadi. |
| 9 | Banner «Rang» tugmasini yopmaydi | ✅ | Banner `y 622–662`, «Rang» tugmasi `y ≈ 730–760` — orasida ~70 px (rasm 17). |
| 10 | «Saqlab yangilash» dan keyin undo va bosqich saqlanadi | ✅ | Bosqich «Quvurlar», undo faol (yangi issiq nuqta) holida bosildi. Sahifa qayta yuklandi: **bosqich «Quvurlar», undo faol, banner yo'q, nuqta saqlangan** (rasm 18). Undo bosilganda nuqta yo'qoldi, redo qaytardi. ⚠️ «Quvur yo'llarini ko'rsatish» belgisi qayta yuklanganda o'chib qoladi (1-qism, 1-kuzatuv). |
| 11 | #407: Studio'da uzoq bosishda iOS matn tanlash / Copy-Look Up chiqmaydi | ⚠️ | Oddiy uzoq bosish: devorda (halqa chiqdi) va fonda (2 joy) — **menyu chiqmadi** (0/3). Lekin **fonda bir marta bosib, darhol bosib ushlash** (iOS «double-tap-hold») — **«?» tugmasining matni tanlandi va «Copy / Look Up / Translate» chiqdi (2/2)** (rasm 19). `studio-no-select` yuqori tugmalarga (undo/redo/?/⋮) yetib bormaganga o'xshaydi. |
| 12 | Quritgich yoki mashinani uzoq bosganda siljimaydi | ✅ | Mashina (markazidan chetroq joyidan) va quritgich 1.4 s bosib turildi: «O'chirish» chiqdi, oldin/keyin skrinshotlari piksel bo'yicha solishtirildi — **siljish 0 px** (ikkalasida, rasm 20, 21). |
| 13 | Surish va «O'chirish» ishlaydi | ✅ | «Jihozlar» bosqichida mashina chetidan ushlab devor bo'ylab surildi: baraban markazi jami ≈34 px, barmoq ≈35 px — **ushlangan nuqta saqlandi, markaz barmoqqa sakramadi**. «Tayyor xona» bosqichida surish kamerani aylantiradi (jihoz surilmaydi) — bu dizayn bo'yicha deb hisobladim. «O'chirish» menyusi ikkalasida chiqdi (bosilmadi). |
| 14 | #408: quvurga tegish (6 px / 500 ms), nuqta/stoyak/mebel ustun, pinch/burish kartani ochmaydi | ❌ / ✅ | **Tik tarmoqlar** (nuqtaga ko'tarilgan qism) aniq bosilganda karta ochildi (4/4). **Gorizontal magistrallarni** (polda 20 sm da ham, 1 m da ham) aniq piksel ustidan bosganda **har safar devor halqasi ochildi, karta emas (4/4)** (rasm 26). Ya'ni devor bo'ylab yotgan quvurni tanlab bo'lmaydi. Halqa ochiq turganda quvurni bosish: avval halqa yopildi, ikkinchi bosish kartani ochdi ✅. Tarmoqdan boshlangan bir barmoqli surish va quvur ustidan boshlangan pinch — kamera harakatlandi, karta ham halqa ham ochilmadi ✅. Quvurni bosib turish va nuqta/stoyak ustunligi alohida sinalmadi. |
| 15 | Tanlangan quvur yorug'lik bilan ajralib turadi | ⚠️ tekshirib bo'lmadi | 402 pt kenglikdagi ekranda karta tanlangan quvurni va uning atrofini to'liq yopadi. Kamera aylantirilganda karta quvurga bog'langan holda u bilan birga suriladi (ro'yxatda «karta o'z joyida qoladi» deyilgan — ⚠️). Yorug'likni aniq ko'ra olmadim. |
| 16 | Yo'l / Balandlik / Ulash, ±m va ±so'm farqi; narx bo'lmasa faqat metr | ✅ / ⚠️ | Karta: «Issiq suv quvuri · 15.3 m», **Yo'l** «Boshqa tomondan aylanib o'tsin» (+0.8 m, +32 000 so'm), **Balandlik** Polda (+0.9 m, −291 000) / 20 sm / 1 m (−3.4 m, −136 000), **Ulash** Troynik / Kollektor (+6.0 m, +1 080 000) (rasm 22). Farqlar tanlovdan keyin qayta hisoblanadi va bir-biriga mos (Polda: −291 000 − (−136 000) = −155 000, rasm 23). Tejaydigan variant yashil. «Narx yo'q» (oflayn) holati tekshirilmadi (simulyatorda samolyot rejimi yo'q). ⚠️ «Polda»: quvur **ko'payadi** (+0.9 m), narx esa **kamayadi** (−291 000) — to'g'riligini spec bo'yicha tekshirish kerak. ⚠️ Joylashuv notekis: «Polda» va «20 sm» orasida katta bo'shliq, «1 m» alohida qatorda, «Kollektor» o'rtada (rasm 22). |
| 17 | Tanlovdan keyin smeta va quvur yangilanadi, undo qaytaradi | ✅ (⚠️ 50 so'm) | «1 m»: quvur 15.3 → 11.9 m, 3D'da yuqoriga ko'tarildi, toast farqni takrorladi. **Smeta:** 1 m da jami **5 609 962** so'm, undo'dan keyin (20 sm) **5 746 012** so'm — farq **136 050** so'm, kartada **136 000** so'm (rasm 24, 25). Undo tanlovni va smetani qaytardi. ⚠️ Smeta sahifasidan 3D'ga qaytganda bosqich «Tayyor xona»ga tushdi va karta yopildi. |
| 18 | Kollektor qutisi magistral balandligiga ergashadi | ✅ | «Kollektor» tanlandi (toast «+6.0 m quvur, +1 080 000 so'm», rasm 27), stoyak tagida kulrang quti paydo bo'ldi. «20 sm» → «1 m»: **quti magistral bilan birga yuqoriga ko'chdi** (rasm 28). |
| 19 | Quvur qatlami o'chirilganda karta yopiladi | ✅ | Karta ochiq holda «Tayyor xonani ko'rish» bosildi (qatlam o'chdi) — karta yopildi. ⚠️ Karta ochiq turganda **bosqich ro'yxati kartaning ostida qoladi** (faqat «Quvurlar», «Suvoq» ko'rinadi), ro'yxatdan bosqich tanlab bo'lmaydi (rasm 29). |
| 20 | Quvurni bosish eshik/deraza muharririni ochmaydi | ⚠️ qisman | Orqa devorga «Panorama» deraza qo'yildi, 1 m magistral uning tagidan o'tadi (kesishmaydi). Deraza tagidagi magistral bosildi: **deraza muharriri ochilmadi**, lekin devor halqasi ochildi (14-band xatosi). Quvur deraza bilan aniq kesishgan holat sinalmadi. |
| 21 | Matnlar uz / ru / en | ✅ | Egasining ruxsati bilan ilova tili vaqtincha ru → en qilindi, oxirida **o'zbekchaga qaytarildi**. ru: «Труба горячей воды · 17,9 m», «Трасса / Высота / Подключение», «+2,4 м трубы, +98 000 сум»; en: «Hot water pipe · 17.9 m», «Route / Height / Connection», «+2.4 m of pipe, +98,000 UZS». Hammasi sig'adi (rasm 22, 30, 31). ⚠️ ru sarlavhada «m» lotincha (boshqa joyda «м»). ⚠️ ru'da jihozlar tugmasi yorlig'i «…нтехприбор…» va «Светильник» kesilib qoladi. |
| 1b | #410: quvur stoyakdan nuqtagacha bo'lakma-bo'lak o'sadi | ✅ | `CqSoFksQ` da yangi issiq nuqta: **chiziqning o'zi** stoyakdan o'ng devor bo'ylab burchakkacha (≈0.1 s), burilib, keyin tarmoq yuqoriga nuqtagacha o'sdi (rasm 14, video 16). Qizil piksellar soni silliq ortdi: 402 → 466 → 587 → 673 → 734 → 793 → 852 → 889 → 919 → 944 → 955 → 968 (50 ms li kadrlarda, ease-out). |
| 2b | Burchak ortidagi nuqtagacha oxirigacha o'sadi | ✅ | O'sish magistral bo'ylab burchakdan o'tib, ikkinchi devorda tarmoqqa burildi va nuqtagacha yetdi (rasm 14). |
| 5b | Oxirida sakrash yoki birdan paydo bo'lish yo'q | ✅ (⚠️ qalinlik) | Quvur birdan paydo bo'lmaydi, joy bo'yicha sakrash yo'q. Faqat o'sish tugagach o'sayotgan chiziq (3 px) statik chiziqqa (2 px) almashadi — **yangi quvur va u o'tgan umumiy magistral bir kadrda ~1 px ingichkalashadi** (rasm 15). Kodda shunday belgilangan (`growWidth = lineWidth + 1`), lekin ko'zga tashlanadi. |

## Boshqa kuzatuvlar (2-qism)

1. **Gorizontal quvurni tanlab bo'lmaydi** (14): devor bo'ylab yotgan quvurni bosish devor halqasini ochadi. Ehtimol devor (yoki uning hit-plane'i) quvurning 5 sm li tegish trubkasidan oldin turadi va `stopPropagation` qiladi; yoki quvur trubkasi devor ichiga kirib ketgan (quvur devordan 4 sm uzoqda, trubka radiusi 5 sm).
2. **Karta ochilganda kamera o'zgaradi:** kartani ochganda 3D ko'rinish boshqa burchakka sakraydi (rasm 22 vs 26).
3. **Smeta ↔ 3D** almashganda bosqich «Tayyor xona»ga qaytadi, karta yopiladi, kamera boshlang'ich holatga keladi.
4. Uy sahifasidagi smeta kartasi (18.0 → 17.7 mln) Studio'dagi «Jami xarajat» (5.6–5.7 mln) dan juda farq qiladi — boshqa narsani ko'rsatsa kerak, lekin foydalanuvchi uchun chalg'ituvchi.
5. «Quvurlar» bosqichida «Bu bosqichda santexnika jihozlari hali yo'q» banneri mashina va quritgich bo'lsa ham chiqadi (oldingi QA'dagi kuzatuv takrorlandi).

## Prod'da o'zgartirilgan narsalar (2-qism)

- Egasining ruxsati bilan ikkinchi sinov loyihasi «Mening uyim» ochildi: mashina, quritgich, issiq nuqta, kollektor + 1 m, «Panorama» deraza. **Test oxirida egasining shu sessiyadagi tasdig'i bilan «Loyihani o'chirish» orqali o'chirildi.** «Mening xonam» va boshqa loyihalar joyida (21.2 mln).
- Ilova tili ru → en → **uz qilib qaytarildi** (egasining ruxsati bilan).
- Ilovaga toza debug build (49bcd72c, QA kodisiz) qayta o'rnatildi, akkaunt joyida, simulyator o'chirildi.
- Render, pullik va AI tugmalari bosilmadi. Kollektor/1 m tanlovlari faqat sinov xonasining smetasini o'zgartiradi, pul olinmaydi.

## Rasmlar (2-qism)

- 14: ![14-410-issiq-bolakma-bolak-osadi](img/2026-11-28-404-14-410-issiq-bolakma-bolak-osadi.jpg)
- 15: ![15-410-oxirida-ingichkalashadi](img/2026-11-28-404-15-410-oxirida-ingichkalashadi.jpg) (2.30 / 2.35 s o'sayotgan, 2.40 s statik)
- 16: [video: #410 dan keyin issiq quvurning o'sishi (1.5 s, 160 KB)](img/2026-11-28-404-16-410-issiq-osish.mp4)
- 17: ![17-406-banner-rang-ustida](img/2026-11-28-404-17-406-banner-rang-ustida.jpg)
- 18: ![18-406-saqlab-yangilash-bosqich-undo](img/2026-11-28-404-18-406-saqlab-yangilash-bosqich-undo.jpg)
- 19: ![19-407-ikki-bosish-callout](img/2026-11-28-404-19-407-ikki-bosish-callout.jpg)
- 20: ![20-407-mashina-ochirish-siljimadi](img/2026-11-28-404-20-407-mashina-ochirish-siljimadi.jpg)
- 21: ![21-407-quritgich-ochirish-siljimadi](img/2026-11-28-404-21-407-quritgich-ochirish-siljimadi.jpg)
- 22: ![22-408-quvur-kartasi-uz](img/2026-11-28-404-22-408-quvur-kartasi-uz.jpg)
- 23: ![23-408-1m-tanlandi](img/2026-11-28-404-23-408-1m-tanlandi.jpg)
- 24: ![24-408-smeta-1m](img/2026-11-28-404-24-408-smeta-1m.jpg)
- 25: ![25-408-smeta-20sm-undo](img/2026-11-28-404-25-408-smeta-20sm-undo.jpg)
- 26: ![26-408-magistral-bosilganda-devor-halqasi](img/2026-11-28-404-26-408-magistral-bosilganda-devor-halqasi.jpg)
- 27: ![27-408-kollektor-toast](img/2026-11-28-404-27-408-kollektor-toast.jpg)
- 28: ![28-408-kollektor-qutisi-20sm-1m](img/2026-11-28-404-28-408-kollektor-qutisi-20sm-1m.jpg) (chapda 20 sm, o'ngda 1 m)
- 29: ![29-408-karta-bosqich-royxatini-yopadi](img/2026-11-28-404-29-408-karta-bosqich-royxatini-yopadi.jpg)
- 30: ![30-408-karta-ru](img/2026-11-28-404-30-408-karta-ru.jpg)
- 31: ![31-408-karta-en](img/2026-11-28-404-31-408-karta-en.jpg)
