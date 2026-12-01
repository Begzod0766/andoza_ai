# #427 «Xona turiga mos menyular» — telefon QA (2026-12-02)

Dizayn: [2026-12-01-xona-turi-menyulari-design.md](../superpowers/specs/2026-12-01-xona-turi-menyulari-design.md). PR #427, merge `b43f05fd9`.

## Xulosa

**#427 telefonda dizayndagidek ishlaydi.** Beshta xona turida devor, pol, shift va burchak menyularini tekshirdim.

- Hamma joyda tugmalar jadval tartibida turadi.
- Mos kelmaganlar oxirgi «Boshqalar» ichida, hech biri yo'qolmagan.
- Turi tanlanmagan xonada hech narsa o'zgarmagan.
- «Bo'yoq paneli», pol halqasidagi «Plintus», Montaj → Elektr va qo'llanma ishladi.
- Uch tilda yozuv to'g'ri: «Boshqalar», «Ещё», «More».

❌ yo'q. Uchta ⚠️ bor: ikkitasi #427 ga tegishli emas, bittasi egasining qarori uchun.

## Muhit

| | |
|---|---|
| Qurilma | iOS simulyatori «iPhone 17 Pro (Andoza)», iOS 26.0 |
| Ilova | Andoza AI mobil ilovasi (`uz.andozaai.app` 1.0.3, debug build, prod manzillar), Studio WebView ichida |
| Akkaunt | Egasining ilovadagi kirishi. Parol kiritilmadi |
| Prod bundle | **`index-CqESODsz.js`**: test boshida ham, oxirida ham shu |
| Sinov loyihasi | «New project → 3D Wizard → Bathroom» bilan yangi loyiha ochildi. Qolgan to'rt xona Studio'dagi «Boshqalar → Yangi xona» bilan qo'shildi. Turi «O'lcham, eshik va oynalar» varag'idagi «Xona turi» ro'yxatidan tanlandi: Kitchen, Bedroom, Living room, Balcony. Bolalar va kabinet xonalari tekshirilmadi (ixtiyoriy edi) |
| Til | Test inglizcha UI'da o'tdi (ilova shu tilda edi). Oxirida ru va uz tekshirildi, til **uz** da qoldi |
| Pullik tugmalar | AI va render tugmalari bosilmadi |

Halqa menyu telefonda aylanadigan yoy: bir vaqtda 5 ta tugma ko'rinadi, chetdagi ikkitasi xira. Tartib yoyni aylantirib o'qildi.
Ro'yxat aylana, shuning uchun oxirgi tugma birinchisining chap tomonida turadi.

## Natijalar

### Har xona turi

| Xona | Devor: oldinda | Devor: «Boshqalar» | Pol | Shift | Burchak | Natija |
|---|---|---|---|---|---|---|
| Hammom | Kafel, Rang, Santexnika, Elektr, Oyna, Eshik (01) | Gul qog'oz, Yangi xona (02) | Kafel, Plintus, Pol paneli, «Boshqalar» → Parket (06) | Chiroq, Shift turi, «Boshqalar» → Karniz (08) | Mebel, Jihozlar | ✅ |
| Oshxona | Rang, Kafel, Santexnika, Elektr, Oyna, Eshik, Gul qog'oz (11) | Yangi xona | Kafel, Parket, Plintus, Pol paneli, «Boshqalar» yo'q (12) | Chiroq, Shift turi, Karniz, «Boshqalar» yo'q | Mebel, Jihozlar | ✅ |
| Yotoqxona | Rang, Gul qog'oz, Elektr, Oyna, Eshik | Kafel, Yangi xona (13) | Parket, Plintus, Pol paneli, «Boshqalar» → Kafel (14) | Chiroq, Shift turi, Karniz, «Boshqalar» yo'q | Faqat Mebel | ✅ |
| Mehmonxona | Rang, Gul qog'oz, Elektr, Oyna, Eshik, Yangi xona (15) | Kafel | Parket, Plintus, Pol paneli, «Boshqalar» | ochilmadi, jadvalda yotoqxona bilan bir xil | Faqat Mebel | ✅ |
| Balkon | Rang, Kafel, Elektr, Oyna, Eshik | Gul qog'oz, Yangi xona (16) | Kafel, Plintus, Pol paneli, «Boshqalar» | Chiroq, Shift turi, «Boshqalar» → Karniz (17) | Faqat Mebel | ✅ |
| Turi tanlanmagan | Asl tartib, «Boshqalar» yo'q. Ekranda ketma-ket Eshik, Yangi xona, Elektr, Rang, Gul qog'oz ko'rindi (18) | — | — | — | To'liq: Mebel, Rang, Chiroq, Pol… | ✅ |

Santexnika faqat hammom va oshxonada chiqdi. Boshqa xonalarda u «Boshqalar»da ham yo'q, dizayndagidek.
Xona turi tanlangan zahoti burchak menyusi darhol qisqardi, sahifani yangilash kerak bo'lmadi.

### Topshiriqdagi bandlar

| # | Tekshiruv | Natija | Nima ko'rildi |
|---|---|---|---|
| 1 | Devor halqasi: tartib, «Boshqalar», «Bo'yoq paneli» | ✅ | Tartib jadval bo'yicha (yuqoridagi jadval). Gul qog'oz halqasining oxirida «Bo'yoq paneli» turadi, birinchi gul qog'oz «Falaj» dan oldin (04). Rang halqasining oxirida ham bor, «Olive green» dan oldin. Bosilganda «Devor / pol» bo'yoq paneli ochildi (05) |
| 2 | Pol halqasi: tartib, «Boshqalar», «Plintus» | ✅ | Hammomda Bo'yoq bosqichida, plintus hali ko'rinmaganda, «Plintus» halqasi ochildi: «Yo'q», «Oddiy» va profillar (07). «Oddiy» tanlandi, «Saqlandi» chiqdi. «Tayyor xona» bosqichida plintus pol chetida ko'rindi |
| 3 | Shift: hammom va balkonda karniz «Boshqalar»da | ✅ | Hammom (08) va balkon (17): «Boshqalar» → Karniz. Oshxona va yotoqxonada karniz oldinda, «Boshqalar» yo'q |
| 4 | Burchak: faqat Mebel, hammom/oshxonada Jihozlar | ✅ | Hammom va oshxona: Mebel + Jihozlar. Yotoqxona, mehmonxona, balkon: faqat Mebel. Turi tanlanmagan xonada to'liq burchak (18) |
| 5 | «Boshqalar» ichidan qo'llash: hammomga gul qog'oz | ✅ | Hammom devori → «Boshqalar» → Gul qog'oz → «Falaj». «Saqlandi» chiqdi. Bo'yoq bosqichida devor haqiqatan gul qog'ozda (03). Keyin ilovadan chiqib qayta kirilganda ham gul qog'oz turibdi (20, 21) |
| 6 | Montaj bosqichida devor halqasi Elektrda ochiladimi | ✅ | «Montaj» bosqichida devor bosilganda yoy Elektrni markazga qo'yib ochildi (09). Elektr ichidagi oxirgi tugma «Montaj paneli» elektr nuqtalari panelini ochdi (10) |
| 7 | Studio qo'llanmasi (?) oxirigacha | ✅ | Oshxonada 8 qadamning hammasi o'tdi. 1: devorga tap. 2: Mebel → Oshxona → buyum, burchakdagi Mebel orqali. 3: bosqich. 4–8: «Keyingi» va «Tushunarli». Oxirida «O'chirish» tanlandi: mashq mebeli o'chdi, Undo o'chiq (19) |
| 8 | Uch til | ✅ | en «More» (02), ru «Ещё» (20), uz «Boshqalar» (21). Til uz'ga qaytarildi |

### ⚠️ Kuzatuvlar

| # | Nima | Kimga tegishli | Izoh |
|---|---|---|---|
| A | Halqa har doim birinchi tugmadan ochilmaydi. U oxirgi tanlovni eslab, o'shani markazga qo'yadi (`ringOpeningOffset`, eslab qolish funksiyasi). Masalan, hammomda devor birinchi marta bosilganda markazda Oyna turdi, Kafel esa ekrandan tashqarida edi. Keyingi safar markazda «Boshqalar» turdi | #427 dizayni, egasi qaror qiladi | Tartib to'g'ri: Kafel ro'yxatda birinchi. Lekin dizayndagi «hammomda kafel birinchi chiqadi» foydalanuvchiga har doim ham ko'rinmaydi. Yangi turdagi xonada (eslab qolingan tanlov yo'q) halqani birinchi tugmadan ochish mumkin. Bu egasining qarori |
| B | Ruscha burchakda «Сантехприборы» yozuvi tugmaga sig'maydi: «техприбо» ko'rinadi (20, pastki o'ng) | Studio tarjimasi yoki tugma o'lchami, #427 dan oldin ham bor bo'lsa kerak | Kichik |
| C | Wizard'dan ochilgan yangi loyiha ham «Mening uyim» deb nomlandi, egasining mavjud loyihasi bilan bir xil. Studio'dan qaytgandan keyin bosh sahifa kartasi «1 xona» ko'rsatdi, holbuki loyihada 5 xona bor edi. Ilova qayta ishga tushgach, karta to'g'ri «5 xona» ko'rsatdi. Demak Studio'dan qaytganda ro'yxat yangilanmaydi. «Yangi xona» bilan qo'shilgan xona tur tanlangandan keyin ham «Room N» deb qoladi | Mobil ilova yoki backend, #427 ga tegishli emas | Egasining asl «Mening uyim» kartasi (2 xona, 12.0 m², 22.8M) o'zgarmadi |

Bitta kichik eslatma: xira chetdagi tugma bosilganda yoy aylanmaydi, tugma darhol tanlanadi. Rang, Bo'yoq paneli va Eshikda shunday bo'ldi. Bu #427 dan oldingi xatti-harakat bo'lishi mumkin.

## Holat

- Sinov loyihasi («Mening uyim», 5.0 m², Bathroom va Room 1–4) egasining ruxsati bilan («Ha, o'chir») ilovadan o'chirildi. «Loyihani o'chirish» bosildi, tasdiq oynasida «5 ta xona» yozilgan edi. Endi bosh sahifada birinchi bo'lib egasining asl loyihasi turibdi.
- Egasining asl «Mening uyim» loyihasi o'zgarmadi.
- Ilova tili uz. Simulyator o'chirildi. Ilova o'chirilmadi, qayta o'rnatilmadi.

## Rasmlar

| | |
|---|---|
| 01 Hammom devori: Eshik, Boshqalar, Kafel, Rang | ![01](img/2026-12-02-427-xona-menyulari-telefon-01-hammom-devor.jpg) |
| 02 Hammom «More»: Gul qog'oz, Yangi xona | ![02](img/2026-12-02-427-xona-menyulari-telefon-02-hammom-boshqalar.jpg) |
| 03 Hammomga gul qog'oz qo'llandi | ![03](img/2026-12-02-427-xona-menyulari-telefon-03-hammom-gul-qogoz-qollandi.jpg) |
| 04 Gul qog'oz halqasi oxirida «Bo'yoq paneli» | ![04](img/2026-12-02-427-xona-menyulari-telefon-04-gul-qogoz-boyoq-paneli.jpg) |
| 05 «Bo'yoq paneli» ochildi | ![05](img/2026-12-02-427-xona-menyulari-telefon-05-boyoq-paneli-ochildi.jpg) |
| 06 Hammom poli | ![06](img/2026-12-02-427-xona-menyulari-telefon-06-hammom-pol.jpg) |
| 07 Pol → Plintus halqasi | ![07](img/2026-12-02-427-xona-menyulari-telefon-07-plintus-halqasi.jpg) |
| 08 Hammom shifti → Boshqalar → Karniz | ![08](img/2026-12-02-427-xona-menyulari-telefon-08-hammom-shift-karniz.jpg) |
| 09 Montaj bosqichi: halqa Elektrda ochildi | ![09](img/2026-12-02-427-xona-menyulari-telefon-09-montaj-elektr.jpg) |
| 10 Elektr → Montaj paneli | ![10](img/2026-12-02-427-xona-menyulari-telefon-10-montaj-paneli.jpg) |
| 11 Oshxona devori | ![11](img/2026-12-02-427-xona-menyulari-telefon-11-oshxona-devor.jpg) |
| 12 Oshxona poli: «Boshqalar» yo'q | ![12](img/2026-12-02-427-xona-menyulari-telefon-12-oshxona-pol.jpg) |
| 13 Yotoqxona devori «More»: Kafel, Yangi xona | ![13](img/2026-12-02-427-xona-menyulari-telefon-13-yotoqxona-boshqalar.jpg) |
| 14 Yotoqxona poli «More»: Kafel | ![14](img/2026-12-02-427-xona-menyulari-telefon-14-yotoqxona-pol-boshqalar.jpg) |
| 15 Mehmonxona devori: Yangi xona oldinda | ![15](img/2026-12-02-427-xona-menyulari-telefon-15-mehmonxona-devor.jpg) |
| 16 Balkon devori «More»: Gul qog'oz, Yangi xona | ![16](img/2026-12-02-427-xona-menyulari-telefon-16-balkon-boshqalar.jpg) |
| 17 Balkon shifti: «More» (karniz) | ![17](img/2026-12-02-427-xona-menyulari-telefon-17-balkon-shift.jpg) |
| 18 Turi tanlanmagan xona: asl tartib, to'liq burchak | ![18](img/2026-12-02-427-xona-menyulari-telefon-18-nomalum-xona.jpg) |
| 19 Qo'llanma oxiri: mashq mebelini o'chirish | ![19](img/2026-12-02-427-xona-menyulari-telefon-19-qollanma-oxiri.jpg) |
| 20 ru: «Ещё» | ![20](img/2026-12-02-427-xona-menyulari-telefon-20-ru-boshqalar.jpg) |
| 21 uz: «Boshqalar» → Oboy, Yangi xona | ![21](img/2026-12-02-427-xona-menyulari-telefon-21-uz-boshqalar.jpg) |
