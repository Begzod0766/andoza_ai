# Mebel pol va devor halqalarida: dizayn

Sana: 2026-12-02. Egasi bilan muhokama: mobil asosiy sessiya.

## Maqsad va sabab

Hozir mebel faqat burchak menyusidan (telefonda) qo'shiladi va avtomatik joyga tushadi. Foydalanuvchi keyin
uni kerakli joyga sudraydi. Lekin pol yoki devor bosilganda Studio **aniq qaysi nuqta bosilganini biladi**.

Egasining qarori:
- **polni bossangiz**, polda turadigan mebel o'sha nuqtaga qo'yiladi;
- **devorni bossangiz**, devorga osiladigan mebel o'sha nuqtaga osiladi.

Bu «sirtga bog'liq narsa o'sha sirt bosilganda chiqadi» qoidasini mebelga ham yoyadi. Qoida
andoza_ai#426 va #427 («xona turiga mos menyular») bilan kelishilgan.

Muvaffaqiyat:
- yotoqxonada pol bosiladi → Mebel → kravat, va kravat bosilgan joyga tushadi;
- hammomda devor bosiladi → Mebel → oyna, va oyna devorga bosilgan balandlikda osiladi.

## Maqsadlar

1. **Pol halqasiga «Mebel»** qo'shiladi.
   - Ichida xonaga mos, **polda turadigan** (`placement = 'pol'`) mebellar bo'ladi. Ular burchakdagi Mebel bilan bir xil manbadan olinadi.
   - Tanlangan mebel **bosilgan nuqtaga** qo'yiladi.
2. **Devor halqasiga «Mebel»** qo'shiladi.
   - Ichida xonaga mos, **devorga osiladigan** (`placement = 'devor'`) mebellar bo'ladi: oyna, devor javoni, osma shkaf va hokazo.
   - Tanlangan mebel bosilgan devorga, **bosilgan nuqtaga**, orqasi devorga tegib osiladi.
   - Osiladigan mebel bo'lmasa, devor halqasida «Mebel» tugmasi chiqmaydi (bo'sh tugma bo'lmaydi).
3. **Studio devorga osishni o'rganadi.** `placement = 'devor'` mebel poldan ko'tarilgan holda chiziladi va devorga yopishadi.
   - Burchak menyusidan qo'shilganda ham shunday bo'ladi.
   - Bugungi kunda bu belgi faqat AI dizaynda «baland narsa» deb hisoblash uchun ishlatiladi (`lib/aiDesign.ts` `tallOf`).
4. **Burchakdagi Mebel qoladi.** Yangi foydalanuvchi uchun doim ko'rinadigan kirish joyi. Qo'llanmaning mebel qadami ham unga tayanadi.

## Maqsad emas

- Chiroqlar: devor chirog'i (bra) Chiroq bo'limida qoladi. Mebel ro'yxatidan chiroqlar avvalgidek chiqariladi.
- Santexnika: osma unitaz va sochiq quritgich Jihozlar va Santexnikada qoladi.
- `placement = 'shift'` (shiftga osiladigan, chiroqdan boshqa) mebel: bu ishda yo'q.
- Katalogni to'ldirish (yangi osma mebel modellarini qo'shish), sotuvchi yoki admin paneli o'zgarishi. Belgi allaqachon bor.
- Oshxona konstruktorining osma shkaflari: ular alohida mexanizm, tegilmaydi.

## Bo'lmasligi kerak (anti-maqsad)

- Pol halqasi juda chuqurlashib, kafel yoki parketga yetish qiyinlashishi. «Mebel» xona turi jadvalidagi tartibga bo'ysunadi (pastga qarang).
- Devorga osiladigan mebelning polda turib qolishi yoki polda turadiganining devorga osilib qolishi.
- Mebel bosilgan joyga qo'yilib, devor, eshik yoki boshqa mebel ichiga kirib ketishi. Bunday holatda eng yaqin bo'sh joyga suriladi
  (mavjud `nextFurnitureSpot` va `freeFurnitureSpot` qoidalari).
- Studio qo'llanmasi yoki «xona turiga mos menyular» (#427) qoidalarining buzilishi.

## Cheklovlar va hozirgi holat

- Katalog maydoni: `backend/app/models/furniture.py` → `placement` (`pol` / `devor` / `shift`, standart `pol`). Frontend turi
  `lib/furnitureCatalog.ts` → `FurniturePlacement`.
- Halqalar: `pages/studio/three-d/radialMenuItems.tsx` (`buildRadialItems`). Bu yerda `r.point` (bosilgan nuqta) va `r.wallId` bor.
- Xona turi bo'yicha tartib: `lib/roomMenus.ts` (#427). Yangi `mebel` kaliti jadvalga qo'shiladi.
- Burchak menyusi mebeli: `features/studio/useArcCategories.tsx` (`modelsForRoom`, `nextFurnitureSpot`, `placeFurniture`).
  Chiroq va santexnika filtrlari saqlanadi (#423, #425).
- Mebel chizilishi: `features/studio/StudioFurniture.tsx`. Hozir hamma mebel polda turadi.
- Devorga biriktirish uchun tayyor yordamchi: `lib/wallMountFrame.ts` (rozetkalar bilan ishlatiladi).
- Ilgari pol halqasida «Narsa» (narsa qo'shish) bo'lgan va egasining so'rovi bilan olib tashlangan. Bu ish uni boshqa ko'rinishda,
  egasining 2026-12-02 dagi roziligi bilan qaytaradi: faqat mebel, va bosilgan nuqtaga.
- Prod'dagi haqiqiy katalogda `devor` belgili, 3D modeli bor mebel bor-yo'qligi tekshirilmagan: prod 2026-12-02 da o'chiq edi.
  Repodagi namuna ma'lumotlarida `devor` belgili 25 ta narsa bor (19 bra, 6 oyna va boshqa), lekin ularning 3D modeli yo'q.
  Shuning uchun devor halqasidagi «Mebel» hozircha bo'sh bo'lishi mumkin. Bu holat maqsadning 2-bandi bilan qamralgan.

## Yondashuvlar

| # | Yo'l | Tanlandimi |
|---|---|---|
| 1 | Pol va devor halqalariga «Mebel» qo'shiladi, `placement` bo'yicha ajratiladi, bosilgan nuqtaga qo'yiladi. Burchakdagi Mebel qoladi | ✅ egasi tanladi |
| 2 | Faqat pol halqasiga Mebel, osma mebel keyinroq | ❌ egasi ikkalasini bitta rejada xohladi |
| 3 | Burchakdagi Mebelni olib tashlab, mebelni faqat halqalardan qo'shish | ❌ yangi foydalanuvchi qayerni bosishni bilmaydi; qo'llanmaning mebel qadami buziladi |

## Egasi qaror qilganlari

- Pol halqasida «Mebel», mebel bosilgan nuqtaga qo'yiladi.
- Burchakdagi Mebel ham qoladi.
- Devorga osiladigan mebel devor halqasidan qo'shiladi, shu reja ichida.
- **Pol bosilganda joylashuv (A, aralash; egasi 2026-12-02):**
  - Devorga taqaladigan mebel (kravat, shkaf, TV tumbasi, oshxona garnituri va boshqa devorga bog'liq rollar) bosilgan nuqtaga
    **eng yaqin devorga** orqasi bilan taqaladi. Devor bo'ylab joyi bosilgan nuqtaga mos bo'ladi.
    Oshxona garnituri avvalgidek suv devori va uzunlik qoidasiga bo'ysunadi (`freeFurnitureSpotMm`).
  - Erkin turadigan mebel (stol, stul, kreslo, gilam, jurnal stoli, dekor) **aynan bosilgan nuqtaga** tushadi va xonaga qarab turadi.
  - Har ikki holatda ham to'qnashuv bo'lsa, eng yaqin bo'sh joyga suriladi.

## Xona turi jadvaliga qo'shimcha

**Pol halqasi** (#427 jadvali ustiga): `mebel` hamma xonada oldinda, `parket`/`kafel` dan keyin, `skirting` dan oldin turadi.
Hammomda ham oldinda, chunki hammom mebeli (tumba, shkaf) bor. Mebel bo'sh bo'lsa, tugma chiqmaydi.

**Devor halqasi:** `mebel` hamma xonada oldinda, `elektr` dan keyin turadi. Faqat osiladigan mebel bo'lsa chiqadi.

## Quruvchiga qoldirilganlar

- **Osish balandligi** (*quruvchi qarori*): bosilgan nuqtaning balandligi mebelning o'rtasi bo'ladi.
  - U shift va poldan chiqib ketsa, ichkariga suriladi.
  - Keyin foydalanuvchi uni devor bo'ylab va yuqori-pastga sudraydi, rozetkalar kabi.
- Mebel halqasining ichki tuzilishi: xonalar → modellar (burchakdagidek) yoki to'g'ridan-to'g'ri o'z xonasining modellari.
  Tavsiya: pol va devor halqalarida **to'g'ridan-to'g'ri o'z xonasining modellari** va oxirida «Boshqa xonalar».
  Halqa chuqurlashmaydi va #427 dagi «Boshqalar» g'oyasiga mos keladi.
- Osma mebel sudralganda devordan ajralmasligi. Boshqa devorga o'tish: rozetka xatti-harakatiga o'xshash.
- Testlar:
  - `radialMenuItems` (pol va devor `mebel`, bo'sh holat);
  - `roomMenus` jadvali;
  - `StudioFurniture` (`devor` mebel poldan ko'tarilgan va devorga tegib turadi);
  - burchak menyusi `devor` mebelni osadi;
  - `StudioTour` buzilmaydi.
- Telefon QA (iPhone, Andoza ilovasi):
  - pol → Mebel → bosilgan joyga;
  - devor → Mebel → osiladi (katalogda osma mebel bo'lsa);
  - bo'sh holatda tugma yo'q;
  - #427 va #429 qoidalari buzilmagan.
  Prod qaytgach, haqiqiy katalogda `devor` belgili mebellar soni hisobotga yoziladi.

## Quruvchi tekshiruvidan keyingi qarorlar (*mobil asosiy sessiya qarori*)

- **Saqlangan xonalar:** «osilgan» holat joylashtirilgan mebelning o'ziga yoziladi: `PlacedFurniture` ga ixtiyoriy
  `wallId` va `elevationMm` qo'shiladi. Mebel osiladimi yoki yo'qmi, shu maydonlar hal qiladi, katalogdagi `placement` emas.
  - Katalogdagi `placement` faqat **qo'shish paytida** o'qiladi.
  - Avval polga qo'yilgan `devor` mebellar joyida qoladi: sakramaydi, migratsiya yo'q.
  - Admin yoki sotuvchi belgini keyin o'zgartirsa ham, qo'yilgan mebel o'zgarmaydi.
- **Osma mebel to'qnashuvi:** faqat 3D da tekshiriladi, ya'ni balandliklar kesishsa. Mavjud `wallItemClash.ts` ishlatiladi.
  - Deraza, eshik, rozetka, sochiq quritgich va oshxona osma shkaflariga kirmasligi kerak.
  - Tagidagi polda turgan mebel (tumba ustidagi oyna) to'qnashuv hisoblanmaydi.
- **Burchakdan qo'shilgan osma mebel:** tanlangan devorga, tanlangan devor bo'lmasa birinchi bo'sh devorga osiladi.
  O'rtasi poldan 150 sm balandlikda bo'ladi; shift yoki poldan chiqsa, ichkariga suriladi.
- **Foydalanuvchi yuklagan modellar:** pol va devor halqalarida oxirgi «Yuklanganlar» guruhida, o'z `placement` i bo'yicha.
  Bitta `devor` yuklangan model ham devor halqasidagi «Mebel» tugmasini chiqaradi.
- **Turi noma'lum xona:** pol va devor halqasidagi «Mebel» burchakdagidek xonalar guruhini ko'rsatadi.

## Qo'shimcha: egasi 2026-12-02 — telefonda burchak menyusi butunlay olib tashlandi

- Egasining so'zi (mobil sessiya orqali): «Butunlay olib tashla». Telefonda (`useCompactStudio`) burchak menyusi
  (`QuarterArcMenu`) hech qanday xonada chiqmaydi: turi ma'lum, turi tanlanmagan, «Butun kvartira».
- Shu bilan yuqoridagi **4-qaror («Burchakdagi Mebel qoladi») bekor**. Mebel telefonda faqat pol va devor halqalaridan
  qo'shiladi.
- Burchakda bo'lib, halqalarda yo'q bo'lgan narsalar telefon halqalariga ko'chdi (desktop halqasi o'zgarmadi):
  - katalog santexnikasi (vanna, dush, unitaz, rakovina): pol halqasida yangi «Santexnika» (hammom, oshxona),
    devor halqasining «Santexnika» sida osma rakovina kabi `devor` jihozlar;
  - «Jihozlar paneli»: pol va devor «Santexnika» sida; «Quvurlar paneli»: devor «Santexnika» sida;
  - «Mebel paneli»: pol halqasidagi «Mebel» oxirida; qo'yadigan mebel bo'lmasa, yolg'iz shu tugma.
- Qo'llanmaning mebel qadami: «Polni bosing → Mebel → buyum». Teshigi 3D, qo'l polga ko'rsatadi; shu qadamda halqada
  faqat «Mebel» qoladi (paneli ham olinadi).
- Planshet kengligidagi brauzerda (640–1023 px) burchak menyusi avvalgidek turadi; desktop o'zgarmaydi.
