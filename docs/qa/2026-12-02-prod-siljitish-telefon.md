# Prod: «Xonalarni siljitish» (⋮ menyusida, #439) — iPhone QA (2026-12-03)

#439 xonalarni siljitishni ⋮ menyusiga ko'chirdi. Tekshiruv prod `https://andozaai.uz`da, egasining «Andoza AI» ilovasida, 2 xonali sinov loyihasida o'tdi.
#455 ning qisqa tekshiruvi shu yurishda, shu loyihada: [2026-12-03-prod-siljitish-455-telefon.md](2026-12-03-prod-siljitish-455-telefon.md).

## Xulosa

| # | Tekshiruv | Natija |
|---|---|---|
| 1a | ⋮ → «Xonalarni siljitish» → yuqorida «Siljitish rejimi · Tayyor» paneli | ✅ Panel chiqadi, xona chiplari va pastki xona chipi yashirinadi ([10](img-2026-12-03-siljitish/10-siljitish-rejimi-yoqildi.jpg)) |
| 1b | Hamma xonalar ko'rinadi (fokus olinadi) | ✅ Kamera uzoqda bo'lsa ikkala xona darhol ko'rinadi ([10](img-2026-12-03-siljitish/10-siljitish-rejimi-yoqildi.jpg), [24](img-2026-12-03-siljitish/24-eshik-qoshildi-siljitish.jpg)). ⚠️ Kamera xona ichiga yaqinlashtirilgan bo'lsa fokus olinadi, lekin kamera joyidan qo'zg'almaydi: ekranda faqat Oshxona devorlari va rakovina, qo'shni xona ko'rinmaydi. Ikki barmoq bilan uzoqlashtirish kerak bo'ldi ([11](img-2026-12-03-siljitish/11-siljitish-yaqin-kamera.jpg)) |
| 2 | Kamerani tepadan ko'rinishga burish | ✅ Qo'lda: bitta barmoq bilan pastga tortish, yaqin bo'lsa avval chimchilab uzoqlashtirish ([12](img-2026-12-03-siljitish/12-tepadan-korinish.jpg)). O'zi tepaga o'tmaydi, bu xato emas. Qulaylik bahosi pastda |
| 3a | Xonani bosib tanlash | ✅ Hammom tanlandi: polda umumiy devor bo'ylab qizil ikki boshli strelka, 4 ta ko'k devor tutqichi, «Oraliq 200 mm» maydoni ([13](img-2026-12-03-siljitish/13-hammom-tanlandi.jpg)) |
| 3b | Strelkani barmoq bilan tortib qo'shni devor bo'ylab surish | ✅ Xona devor bo'ylab barmoq ortidan siljiydi, kamera aylanmaydi ([14](img-2026-12-03-siljitish/14-hammom-surildi-pastga.jpg)). Sakrash yoki titrash ko'rinmadi. Simulyator skrinshotlari kadr tezligini o'lchay olmaydi, silliqlikni haqiqiy telefonda ham ko'rish kerak |
| 3c | Qo'shni xonaga kirmaydi | ✅ Surishda xona faqat devor bo'ylab yuradi, oraliq 200 mm (devor qalinligi) qoladi. «Oraliq»ga −300 yozildi: qabul qilinmadi, 200 qoldi, Hammom Oshxonaga kirmadi ([16](img-2026-12-03-siljitish/16-oraliq-manfiy-rad-etildi.jpg)) |
| 3d | Devor uchidan o'tib ketish | ⚠️ Eshik bo'lmasa xona qo'shnining uchidan o'tib, faqat burchaklari tegib turguncha siljiydi ([15](img-2026-12-03-siljitish/15-hammom-burchakdan-otib-ketdi.jpg)). Kodga mos (`MAX_DETACH_M = 0.5`), lekin umumiy devor qolmaydi. Shu kerakmi, egasi hal qiladi |
| 3e | Eshik naličnigida to'xtashi | ✅ Umumiy devorga (Hammom, Devor B) 0.90×2.10 m eshik qo'shildi. Siljitishda eshikning ikki yonida «1.11 m» o'lchami chiqadi ([25](img-2026-12-03-siljitish/25-eshik-bilan-surish-1.jpg)). Pastga surish rad etildi, xona joyida qoldi ([27](img-2026-12-03-siljitish/27-eshik-bilan-surish-pastga.jpg)). Tepaga bir oz siljib to'xtadi, yana tortilganda qimirlamadi ([28](img-2026-12-03-siljitish/28-eshik-bilan-surish-tepaga.jpg), [29](img-2026-12-03-siljitish/29-eshik-bilan-yana-tepaga.jpg)). To'xtash nuqtasidan naličnikgacha masofa telefonda o'lchanmadi |
| 3f | «Strelka» va «barmoq» | ℹ️ Alohida strelka tugmalari yo'q (`RoomSlide.tsx`): polda yotgan qizil strelka barmoq bilan tortiladi, aniq masofa «Oraliq» maydoniga yoziladi. Strelkadan boshqa joydan boshlangan tortish kamerani aylantiradi |
| 4 | «Tayyor» → xonani qayta ochish: yangi joy, rang va mebel (#433) | ✅ Hammom devorning bir chetiga surildi ([20](img-2026-12-03-siljitish/20-hammom-chetga-surildi.jpg)), «Tayyor», Studio'dan chiqildi, loyiha qayta ochildi: Hammom yangi joyida ([21](img-2026-12-03-siljitish/21-qayta-ochilgach-yangi-joyda.jpg)). Hammomda «Oltin» devor va unitaz (siljitishdan oldin: [02](img-2026-12-03-siljitish/02-hammom-oltin-unitaz.jpg)), Oshxonada 90×64 rakovina saqlangan ([18](img-2026-12-03-siljitish/18-qayta-ochildi-hammom-saqlangan.jpg), [19](img-2026-12-03-siljitish/19-butun-kvartira-qayta-ochilgach.jpg)) |
| 5a | Qulf yoqilsa siljitish ⋮ dan yo'qoladi va o'zi o'chadi | ✅ Siljitish rejimida qulf bosildi: panel yo'qoldi, rejim o'chdi ([22](img-2026-12-03-siljitish/22-qulf-siljitish-ochdi.jpg)). Qulfli holatda ⋮ da «Xonalarni siljitish» qatori yo'q ([23](img-2026-12-03-siljitish/23-qulf-menyuda-siljitish-yoq.jpg)) |
| 5b | Bir xonali loyihada ⋮ da bu qator yo'q | ✅ ([01](img-2026-12-03-siljitish/01-bir-xona-menyu.jpg)). 2 xonali loyihada bor ([05](img-2026-12-03-siljitish/05-ikki-xona-menyu.jpg)) |
| 6 | Tepadan ko'rinish qulaymi | ⚠️ Ishlaydi, lekin noqulay joylari bor, quyida taklif |
| — | **Xonaning o'lchami bilmasdan o'zgardi** | ❌ Strelkani surish paytida Hammomning chuqurligi **2.0 m dan 3.1 m ga** o'zgardi ([12](img-2026-12-03-siljitish/12-tepadan-korinish.jpg) da tor, [16](img-2026-12-03-siljitish/16-oraliq-manfiy-rad-etildi.jpg) da chuqur; «Xona sozlamalari»: 2.5 × 3.1 m, 7.8 m²). O'lcham o'zgargani haqida xabar chiqmadi. Ehtimoliy sabab: tortish ko'k devor tutqichidan 0.35 m (`GRAB_M`) ichida boshlangan. Bir marta bo'ldi, qaytadan takrorlanmadi |

❌ bitta: o'lcham sezdirmasdan o'zgardi. Siljitishning o'zi (surish, kirmaslik, eshikda to'xtash, saqlanish, qulf) ishlaydi.

## Tepadan ko'rinish: baho va taklif

Siljitish faqat tepadan qulay: qiya kamerada strelka va devor bo'ylab yo'nalish qisqarib ko'rinadi. Telefonda kuzatilgani:

- Kamera o'zi tepaga o'tmaydi, xona ichida bo'lsa uzoqlashmaydi ham. 1–2 qo'shimcha imo-ishora kerak.
- Strelka kalta: 2.5 m devorda taxminan 0.7 m (`arrowReach`: yarmi 0.5 m, chiziq `2·0.5 − 0.3`). Uning o'rtasini xona chipi («Hammom») yopib turadi ([13](img-2026-12-03-siljitish/13-hammom-tanlandi.jpg), [14](img-2026-12-03-siljitish/14-hammom-surildi-pastga.jpg)), ushlash uchun faqat uchlari qoladi.
- «Oraliq» maydoni umumiy devor ustida turadi va ba'zan Hammom chipini yopadi ([29](img-2026-12-03-siljitish/29-eshik-bilan-yana-tepaga.jpg)).
- Strelkadan sal chetga tushgan barmoq kamerani aylantiradi. Ko'k tutqichga yaqin tushgani devorni suradi (yuqoridagi ❌).
- Ikki barmoqli chimchilash yoki surish ba'zan kamerani biroz aylantirdi. Tepadan qaragan joy o'zgarib qoladi.

**Taklif** (egasi hal qiladi):

1. Siljitish yoqilganda kamera barcha xonalarni sig'diradigan tepadan ko'rinishga silliq o'tsin. «Tayyor» bosilganda oldingi ko'rinishga qaytsin.
2. Siljitish rejimida xona chiplari tanlangan xonaning strelkasini yopmasin: yashirilsin yoki yon tomonga surilsin. «Oraliq» maydoni umumiy devordan nariroqda tursin.
3. Siljitish rejimida devor tutqichlari ko'rinmasin (yoki alohida «O'lcham» holatida chiqsin). Hech bo'lmasa ularni ushlash radiusi strelka uchidan uzoqroq bo'lsin. O'lcham o'zgarganda qisqa xabar chiqsin («Kenglik 3.1 m — bekor qilish»).

## Boshqa kuzatuvlar

| Kuzatuv | Holat |
|---|---|
| «Oraliq»ga yozib Return bosilgach tanlov qo'shni xonaga (Oshxona) o'tib qoldi ([16](img-2026-12-03-siljitish/16-oraliq-manfiy-rad-etildi.jpg)) | ⚠️ Sababi aniq emas. Ehtimol maydonni bosish chog'ida klaviatura qatlami ochilib, bosish kanvasga tushgan |
| «Tayyor» va «Orqaga» ikki marta birinchi bosishda ishlamadi, ikkinchisida ishladi | ⚠️ #443 dagi tez bosish himoyasiga o'xshaydi: oldingi harakatdan keyin 0.4 s ichida bosilgan |
| Uy sahifasidagi karta: «Mening uyim · 2 xona · 10.5 m²» ([04](img-2026-12-03-siljitish/04-sinov-loyiha-kartasi.jpg)) | ⚠️ Ikki xona bor (Oshxona 10.5 + Hammom), maydon faqat Oshxonanikiga teng. #451 QA'da ham shunday edi. Mobil kartada yoki backend'da, alohida qarash kerak |
| Studio qayta ochilganda «Devor yoki polga bosing 1/6» maslahati yana chiqdi | ℹ️ Simulyator qayta yuklangandan keyin |

## Muhit

| | |
|---|---|
| Qurilma | iOS simulyatori «iPhone 17 Pro (Andoza)», iOS 26.0, 402×874 pt. Simulyatorning tap/swipe'i. Yarim yo'lda simulyator o'chib qoldi (boshqa sessiya ishlatmayotgan edi), qayta yoqildi, ilova qayta ochildi. Simulyator vositasining skrinshotlari bir muddat eski kadrni qaytardi, keyin `xcrun simctl io … screenshot` bilan tekshirildi |
| Ilova | Egasining «Andoza AI» (`uz.andozaai.app`), 1.0.3 (36), prod define'lar bilan. 2026-12-03 ertalab ilova kirish ekranida edi, egasi o'zi kirdi. Parol kiritilmadi |
| Studio | 10-skrinshot va #455 bo'limi: `index-CmBtTX9E.js` (#455, deploy `d7a8c3b0d`). 04-skrinshotdan boshlab (simulyator qayta yoqilgandan keyin, 04:06 UTC dan keyin): 04:05 UTC da deploy bo'lgan `index-BGtUt88o.js` (master `f092fe74a`, #452 qo'llanma). `git diff d7a8c3b0d f092fe74a` da `moveRoom.ts`, `RoomSlide.tsx`, `MoveModeBar.tsx` o'zgarmagan. #452 dan keyin pastki xona chipi va bosqich ⋮ ga ko'chgani ko'rinadi |
| Til | uz |
| Pullik | AI va Render bosilmadi |

## Sinov loyihasi

Prod hisobda **«Mening uyim»** (Uy sahifasida birinchi karta, «2 xona · 10.5 m²»). 2026-12-03 da 3D Master orqali yaratildi. Egasining boshqa loyihalari ochilmadi, ularning xonalari surilmadi.

| Xona | O'lcham | Ichida |
|---|---|---|
| Hammom | 2.5 × 3.1 m, shift 2.8 m (yaratilganda 2.5 × 2.0 m; chuqurligi yuqoridagi ❌ da o'zgardi) | Bitta devor «Oltin», unitaz, Devor B da 0.90×2.10 m eshik |
| Oshxona | 3.5 × 3.0 m (10.5 m²), shift 2.8 m, devor 200 mm. Hammom devoridan «Shu devor orqasida (sharq tomon)» bilan qo'shildi | 90×64 «Oshxona rakovinasi» |

Loyiha o'chirilmadi. Egasining o'zi «ha» desagina o'chiriladi.
