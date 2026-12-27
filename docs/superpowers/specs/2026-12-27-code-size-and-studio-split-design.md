# Kod hajmi chegarasi va Studio fayllarini bo'lish

Sana: 2026-12-27. Holat: egasi 2026-12-27 da tasdiqladi. O'lchovlar master `2dc1d4a2c` bo'yicha.

## Nima va nega

Egasi kod hajmi va tuzilishi to'g'ri ketyaptimi, deb so'radi, keyin «Chegara va Studio» variantini tanladi: katta fayllar o'smaydigan qoida, keraksiz fayllarni o'chirish va Studio'ning katta fayllarini bo'lish.

Sabab (bizning taxminimiz, egasi hali tasdiqlamagan): loyiha o'sganda bir joyni tuzatish boshqa joyni buzmasin.

- Jonli kod (`frontend/src` + `backend/app`, testlar va tarjimalarsiz) 1-noyabrda 100 022 qator, hozir 162 956. 1000 qatordan katta fayllar 10 tadan 16 taga ko'paygan.
- `ThreeDPage.tsx` 1757 qator: bitta funksiya 1567 qator, 38 ta `useState`, 21 ta `useEffect`. Dekabrda 66 ta commit unga tekkan.

## Maqsad

1. Yangi katta fayl paydo bo'lmaydi, eskilari o'smaydi. Buni CI tekshiradi.
2. Studio'ning 6 ta katta fayli mavzu bo'yicha kichik fayllarga bo'linadi.
3. Ishlatilmaydigan fayllar o'chiriladi.

## Nima qilinmaydi

- Studio ko'rinishi, ishlashi, matnlari va saqlanadigan ma'lumot o'zgarmaydi. Yo'lda topilgan xato shu PR'da tuzatilmaydi, alohida yoziladi.
- Server kodi bo'linmaydi (`auth.py`, `admin_catalog.py`, `room_finish.py`), faqat chegaraga kiradi.
- Landing, wizard, `DoorLeaves`, `MebelPlanView`, `AiBuilderSheet` bo'linmaydi, ular ham faqat chegaraga kiradi.
- Yangi kutubxona, ma'lumot bazasi o'zgarishi, pullik AI chaqiruvi yo'q.

**Muvaffaqiyatsizlik belgisi:** fayllar kichraydi, lekin Studio'da biror narsa boshqacha ishlaydi yoki sekinlashadi.

## Ko'rib chiqilgan yo'llar

| Yo'l | Yaxshi tomoni | Yomon tomoni |
|---|---|---|
| **A. Kodni bo'lak-bo'lak ko'chirish (tanlandi)** | Har PR kichik, testlar o'zgarmasdan o'tishi kerak, xato chiqsa bitta PR qaytariladi | PR ko'p, Studio bir necha marta tekshiriladi |
| B. Studio holatini yangidan qurish | Natija eng toza bo'ladi | Xavfi katta, Studio'dagi boshqa ish uzoq to'xtaydi |
| C. Faqat fayl nomlarini bo'lib, funksiyani o'zicha qoldirish | Eng tez | `ThreeDPage` funksiyasi baribir 1500 qator qoladi |

Egasi qamrovni tanladi. A yo'lni orkestrator tanladi, egasi dizaynni tasdiqlaganda buni ham tasdiqlaydi.

## 1-qism. Chegara

- Bitta skript: `scripts/check_file_size.py` (faqat standart Python). `backend/app/**/*.py`, `frontend/src/**/*.ts` va `*.tsx` ni tekshiradi. Testlar, `i18n/locales`, `.d.ts` va migratsiyalar kirmaydi.
- **Yangi fayl:** ko'pi bilan 800 qator.
- **Hozir 800 dan katta fayl:** `scripts/file_size_baseline.json` da yozilgan qatoridan oshmaydi.
- Fayl kichrayganda PR ro'yxatdagi sonni ham tushiradi. Ro'yxatdagi son haqiqiy hajmdan 100 qatordan ko'proq katta qolsa, tekshiruv yiqiladi va yangi sonni aytadi; farq kichik bo'lsa o'tadi, mayda tozalash PR'larni to'xtatmasin. 800 dan kichraygan fayl ro'yxatdan chiqadi.
- **Oqibati:** ro'yxatdagi faylga qator qo'shadigan har PR (Codex'niki ham) o'sha qadar kodni boshqa faylga chiqarishi kerak, aks holda CI qizil bo'ladi. Bu ataylab shunday.
- Shoshilinch holatda sonni PR ichida qo'lda oshirish mumkin. Bu diff'da ko'rinadi, PR matnida sababi yoziladi.
- Xato matni nima qilishni aytadi: qaysi fayl, necha qator, chegara qancha.
- `ci.yml` dagi `frontend` ishiga alohida qadam bo'ladi: u merge uchun majburiy. Skriptning o'z testi bo'ladi: yangi katta fayl, o'sgan fayl, kichraygan fayl, toza holat.
- 800 soni orkestrator tanlovi: hozir jonli kodda 21 ta fayl undan katta, ularning hammasi ro'yxatga tushadi.

- Skript repo ildizidagi yangi `scripts/` papkasida turadi, chunki server va saytni birga tekshiradi.

## 2-qism. Ishlatilmaydigan fayllar

Nomzodlar (`frontend/src` ichida, hech qayerdan import topilmadi): `pages/auth/LoginBackground.tsx`, `components/ui/Chip.tsx`, `components/ui/Skeleton.tsx`, `components/ui/TopDrawer.tsx`, `components/ui/IconButton.tsx`, `components/layout/PageHeader.tsx`, `components/branding/Logo.tsx`, `features/studio/ToolCluster.tsx`, `pages/studio/three-d/ServiceFeatureBoxes.tsx`, `lib/tapThrough.ts` (faqat o'z testi ishlatadi).

O'chirishdan oldin har biri uchun: import va dinamik import qayta qidiriladi, `git log` ko'riladi. 9 tasi 2026-10-24 dan beri o'zgarmagan, `tapThrough` 2026-12-02 da o'zgargan. Hali ulanmagan ish uchun saqlangan bo'lsa, o'chirilmaydi va PR matnida aytiladi. O'chirilgandan keyin `tsc` va build o'tishi shart.

## 3-qism. Studio

| Fayl | Hozir | Nima ajraladi | Maqsad |
|---|---|---|---|
| `pages/studio/ThreeDPage.tsx` | 1757 | Bosqich va panel holati; kamera, panorama va render holati; AI/skan/eshik oynalari; do'kon katalogi so'rovlari; pastki va yuqori tugmalar | ≤ 900 |
| `pages/studio/three-d/ThreeDCanvasScene.tsx` | 1501 | Xonani surish va o'lchamini o'zgartirish (~420–800-qatorlar) alohida hook'ga; shu rejim kamerasi | ≤ 900 |
| `pages/studio/StudioPage.tsx` | 1170 | Saqlash, qoralama va to'qnashuv; ulashish; tur (o'rgatuvchi) | ≤ 800 |
| `pages/studio/three-d/WallComponents.tsx` | 1577 | Devor; eshik-oyna romlari; karniz va plintus | har biri ≤ 800 |
| `features/studio/StudioFurniture.tsx` | 1446 | Modelni tayyorlash; bitta mebel; surish va tanlash | har biri ≤ 800 |
| `pages/studio/three-d/RoomShell.tsx` | 1145 | Xona almashtirish tugmalari; ko'p burchakli xona | ≤ 800 |

Qoidalar:

- Kod ko'chiriladi, qayta yozilmaydi. Izohlar kod bilan birga ko'chadi: ular eski xatolar sababini saqlaydi.
- `useEffect` lar tartibi saqlanadi. React ularni yozilgan tartibda ishga tushiradi, shuning uchun hook'ga ajratish tartibni o'zgartirmasligi kerak. Tartib muhim bo'lgan effektlar bitta hook'da qoladi.
- Hook'lar holatni yangi store'ga ko'chirmaydi. Prop va store obunalari o'sha holicha qoladi, qo'shimcha qayta chizish paydo bo'lmaydi.
- Eski fayl tashqariga bergan nomlarini berishda davom etadi (re-export), shunda boshqa fayllar va testlardagi importlar o'zgarmaydi.
- Fayl matnini o'qiydigan testlar bor (masalan `theme.test.ts` `RoomShell.tsx` ni, `cameraViewChrome.test.ts`). Ularda faqat fayl yo'li yangilanadi, tekshiruvning o'zi bo'shashtirilmaydi.
- Maqsad soniga yetish uchun mantiqan bir butun kod sun'iy bo'linmaydi. Yetmasa, sababi PR'da yoziladi.

## PR'lar tartibi

1. Chegara va keraksiz fayllar.
2. `ThreeDPage`: holat hook'lari.
3. `ThreeDPage`: ekran qismlari.
4. `ThreeDCanvasScene`.
5. `StudioPage`.
6. `WallComponents` va `RoomShell`.
7. `StudioFurniture`.

Bir vaqtda bitta PR. Keyingisi oldingisi merge bo'lib, prod tekshirilgandan keyin yangi master'dan boshlanadi. Har birini egasi «ha» degandan keyin merge qilamiz. Istalgan PR'dan keyin to'xtash mumkin: loyiha ishlaydigan holatda qoladi.

**Codex bilan to'qnashuv:** 22-dekabrdan beri Studio'ga ko'p o'zgarish Codex'dan keladi. 27-dekabrda ochiq PR yo'q. Bo'lish PR'i ochiq turganda Codex shu PR'dagi faylga tegmasligi kerak. Tegib qolsa, uning ishi birinchi merge bo'ladi, bizniki yangi master ustida qayta qilinadi.

## Har PR'da tekshiruv

- `tsc`, build, `vitest`, e2e: hammasi yashil. Mavjud testlar tekshiradigan narsa o'zgarmaydi.
- Studio telefon kengligida (375 px), oldin va keyin bir xil xonada: ochish, devor/pol/shift halqasi, oboy qo'yish, mebel qo'yish va surish, kamera va 360, saqlash va qayta ochish. 4-PR'da xonani surish va o'lchamini o'zgartirish ham. Skrinshotlar solishtiriladi.
- Konsolda yangi xato yo'q.
- Prod'ga yozadigan tekshiruv qilinmaydi: lokal yoki soxta API ishlatiladi.
- Deploy'dan keyin mobil sessiya ilovada qisqa tekshiradi.

## Quruvchiga qoldirilgan

Hook va fayllarning aniq nomlari, `ThreeDPage` ni 2- va 3-PR orasida bo'lish chegarasi, qaysi qism avval ko'chishi.

## Keyinga

Server fayllaridagi umumiy yordamchilarni (`_enforce_rate_limit`, `_get_client_ip`, `_invalidate_after_commit`, `_delete_files_after_commit`) `routers` dan umumiy joyga chiqarish. Bu dizaynga kirmaydi.
