# Dizayn: SMS orqali parolni tiklash (andoza_ai backend + mobil + veb)

Holat: **tasdiqlangan (2026-12-03)**, 1–4-savollarga egasi javob berdi (8-bo'lim). Backend kodi andoza_ai'da boshlandi.
Asos: andoza_ai `origin/master` f092fe74a (2026-12-03), faqat o'qib chiqilgan.

## 1. Hozirgi holat

| Narsa | Bugun |
|---|---|
| `users.phone` | `String(20)`, `unique`, `nullable`. Faqat SMS bilan kirganlarda to'ldiriladi |
| Login+parol bilan ro'yxatdan o'tish | `username`, `password`, `name`, `language` olinadi; telefon so'ralmaydi |
| SMS OTP | `POST /auth/otp/request` va `/auth/otp/verify` tayyor: 6 xonali kod, Redis'da 5 daqiqa, bir martalik. Limitlar: bitta raqamga 10 daqiqada 3 ta, bitta IP'ga soatiga 10 ta, kunlik global 2000 ta, tasdiqlashga 5 urinish. Provayder Eskiz (Playmobile ham bor) |
| `otp/verify` | Telefon bo'yicha foydalanuvchini topib, uning akkauntiga kiritadi; topilmasa yangi akkaunt ochadi |
| SMS bilan kirish | Mobilda `SMS_LOGIN_ENABLED=false`, ya'ni prod'da o'chiq |
| Refresh token | Stateless JWT (access 30 daqiqa, refresh 30 kun). **Bekor qilish mexanizmi yo'q**: parol o'zgarsa ham eski refresh 30 kun ishlayveradi |
| Parolni tiklash yoki o'zgartirish | Endpoint yo'q |

## 2. Maqsad
Login+parol bilan kirgan foydalanuvchi parolini unutsa, akkauntiga bog'langan telefonga SMS kod oladi va yangi parol qo'yadi. Shundan keyin boshqa qurilmalardagi eski sessiyalar yopiladi.

## 3. Oqim

### 3.1 Telefonni bog'lash (oldindan, profilda)
1. Profil → «Telefon raqami» → raqam kiritiladi.
2. `POST /auth/phone/link/request {phone}` (faqat kirgan foydalanuvchi uchun) → SMS kod.
3. `POST /auth/phone/link/confirm {phone, code}` → `users.phone` yoziladi.
   - Raqam boshqa akkauntda bo'lsa, `409`. Akkauntlar avtomatik birlashtirilmaydi.
   - Mehmonlarga yopiq: ular avval ro'yxatdan o'tadi.
4. Ro'yxatdan o'tish formasiga ixtiyoriy «Telefon (parolni tiklash uchun)» maydoni qo'shish mumkin. Bu ham kod bilan tasdiqlanadi; tasdiqlanmagan raqam saqlanmaydi.
5. Profilda «Raqamni almashtirish» ham shu oqim bilan ishlaydi.

### 3.2 Parolni tiklash
1. «Parolni unutdingizmi?» → raqam kiritiladi.
2. `POST /auth/password/reset/request {phone}`
   - Javob **har doim** `200 {"message": "..."}` bo'ladi, raqam topilsa ham, topilmasa ham. Shunday qilib bazada kimning raqami borligini bilib bo'lmaydi.
   - Kod faqat raqam bor akkauntga va `password_hash` bo'lsa yuboriladi. Faqat SMS bilan kirgan akkauntga «SMS bilan kiring» degan matn boradi yoki hech narsa yuborilmaydi; bu egasining qarori.
3. `POST /auth/password/reset/confirm {phone, code, new_password}`
   - `new_password` uchun ro'yxatdan o'tishdagi qoida: 6–128 belgi.
   - Kod to'g'ri bo'lsa: `password_hash` yangilanadi, `token_version` bir oshiriladi (4-bo'lim), shu qurilmaga yangi access+refresh beriladi (avtomatik kirish).
   - Kod noto'g'ri bo'lsa `400`, 5 urinishdan keyin `429`.
4. Mobil: 2 ta ekran (raqam → kod va yangi parol), mavjud OTP kataklari va 60 soniyalik qayta yuborish taymeri qayta ishlatiladi. Veb (`/login`) ham xuddi shunday.

### 3.3 Kodlar aralashmasligi
Hozir OTP kaliti `otp:{phone}`. Kirish kodi bilan tiklash kodi bir-birining o'rniga ishlamasligi uchun kalitlar maqsad bo'yicha ajratiladi: `otp:login:{phone}`, `otp:link:{phone}`, `otp:reset:{phone}`. Urinish hisoblagichi ham shunday ajratiladi. `store_otp` va `verify_otp` ga `purpose` parametri qo'shiladi.

### 3.4 Muhim kuzatuv
Telefon bog'langandan keyin `otp/verify` (SMS bilan kirish) ham shu akkauntga kiritadi. Demak `SMS_LOGIN_ENABLED` yoqilsa, bu o'zi kirishni tiklash yo'li bo'ladi. `reset/confirm` esa faqat yangi parol qo'yish va eski sessiyalarni yopish uchun kerak. Ikkalasi bir xil infratuzilmadan foydalanadi.

## 4. Eski refresh tokenlarni bekor qilish
- Migratsiya: `users.token_version INTEGER NOT NULL DEFAULT 0`.
- Access va refresh JWT'ga `tv` claim qo'shiladi.
- `/auth/refresh` va `get_current_user`: `claims.tv != user.token_version` bo'lsa, `401`.
  - `tv`'siz eski tokenlar 0 deb qabul qilinadi, shuning uchun reliz kuni hech kim chiqib ketmaydi.
  - Access tokenni ham tekshirish uchun har so'rovda user qatorini o'qish kerak bo'ladi; `get_current_user` buni allaqachon qiladimi, implementatsiyada tekshiriladi. Agar bu qimmat bo'lsa, faqat refresh tekshiriladi: access ko'pi bilan 30 daqiqa yashaydi.
- `token_version` qachon oshiriladi: parol tiklanganda, profilda parol o'zgartirilganda, telefon almashtirilganda. Kelajakda «Barcha qurilmalardan chiqish» tugmasi ham shundan foydalanadi.
- Mobil allaqachon `401` dan keyin chiqishni qiladi (refresh oqimi, `docs/API.md`), qo'shimcha ish kerak emas.

## 5. Telefoni yo'q eski akkauntlar

| Akkaunt turi | Nima bo'ladi |
|---|---|
| Login+parol, telefon yo'q | SMS bilan tiklab bo'lmaydi. Kirib turgan foydalanuvchiga ilovada bir martalik eslatma: «Parolni tiklash uchun telefon raqamingizni qo'shing» (profilga havola). Kira olmaganlar uchun hozirgi varaq qoladi: Google/Apple yoki «Yordamga yozish». Yordam xodimi shaxsni tekshirib, admin orqali vaqtinchalik parol beradi. Buning uchun admin endpoint'i va jarayon kerak, bu alohida qaror |
| Google / Apple | Parol yo'q, tiklash kerak emas. Varaq ularni o'sha tugmaga yo'naltiradi |
| Faqat SMS (`phone` bor, parol yo'q) | Tiklash shart emas, SMS bilan kiradi |
| Mehmon | Akkaunti yo'q, tiklash yo'q |

Qaror kerak: ro'yxatdan o'tishda telefon **majburiy** bo'lsinmi yoki ixtiyoriymi? Majburiy qilinsa, har bir yangi akkaunt uchun bitta SMS sarflanadi va ro'yxatdan o'tish qiyinlashadi. Taklif: ixtiyoriy, eslatma bilan.

## 6. SMS narxi va limitlar
- Har bir SMS pullik. Aniq narx va to'lov sharti Eskiz kabinetida yoki shartnomada; bu hujjatda taxmin qilinmadi. Egasi tekshiradi.
- Sarf formulasi: `oylik SMS ≈ yangi bog'lashlar + tiklashlar × (1 + qayta yuborishlar ulushi)`. Qayta yuborish 60 soniyalik taymer bilan cheklangan.
- Mavjud limitlar qoladi: raqamga 10 daqiqada 3 ta, IP'ga soatiga 10 ta, kuniga global 2000 ta. 2000 ta kunlik eng yomon holatdagi xarajatni egasi narx bilan ko'paytirib tekshirsin; kerak bo'lsa `OTP_GLOBAL_DAILY_LIMIT` pasaytiriladi.
- Qo'shimcha himoya:
  - `reset/request` uchun alohida limit: bitta raqamga kuniga 5 ta.
  - Faqat `+998` raqamlari qabul qilinadi (mavjud `_isValidPhone`), shunda xorijiy raqamlarga qimmat SMS ketmaydi.
  - Kunlik limitga yaqinlashganda log va ogohlantirish (hozir faqat `logger.error`).
- Ishga tushirishdan oldin Eskiz'da `AndozaAI` jo'natuvchi nomi va SMS shabloni tasdiqlangan bo'lishi kerak; O'zbekistonda shablon talab qilinadi. Bu egasi tomonida.

## 7. Ish hajmi va tartibi (taxminiy)
1. Backend: `purpose` bo'yicha OTP kalitlari, `token_version` migratsiyasi va tekshiruvi, `phone/link/*`, `password/reset/*`, testlar. Bitta PR.
2. Mobil: profilda telefonni bog'lash, «Parolni unutdingizmi?» varag'idan tiklash ekranlariga o'tish (varaq qoladi, tugma qo'shiladi), l10n, testlar.
3. Veb: `/login` va profilda xuddi shunday.
4. Prod: Eskiz kalitlarini tekshirish, shablon; mobilda `SMS_LOGIN_ENABLED` ni yoqish yoki yo'qligini alohida hal qilish.

## 8. Egasi hal qilishi kerak bo'lgan savollar
1. Ro'yxatdan o'tishda telefon majburiymi yoki ixtiyoriy?
2. SMS bilan kirishni (`SMS_LOGIN_ENABLED`) ham yoqamizmi yoki faqat tiklashni?
3. Telefoni yo'q va Google/Apple'siz akkauntlar uchun qo'lda tiklash (yordam xodimi + admin) kerakmi?
4. Kunlik SMS byudjeti (`OTP_GLOBAL_DAILY_LIMIT`)?
5. Rasmiy yordam kontakti (Telegram yoki email). Hozirgi varaqdagi «Yordamga yozish» tugmasi uchun ham kerak (`SUPPORT_URL`).

## 9. Egasining qarorlari (2026-12-03)

| # | Savol | Qaror |
|---|---|---|
| 1 | Ro'yxatdan o'tishda telefon | **Ixtiyoriy**, kirgan foydalanuvchiga eslatma bilan |
| 2 | SMS bilan kirish | **Yoqilmaydi** (`SMS_LOGIN_ENABLED=false` qoladi). SMS faqat telefonni bog'lash va parolni tiklash uchun |
| 3 | Qo'lda tiklash (yordam + admin) | **Hozircha kerak emas** |
| 4 | `OTP_GLOBAL_DAILY_LIMIT` | **2000** qoladi |
| 5 | Yordam kontakti (`SUPPORT_URL`) | Ochiq, egasidan so'ralmoqda |

Natija: 3.1 (bog'lash), 3.2 (tiklash), 3.3 (maqsadli OTP kalitlari), 4 (token_version) amalga oshiriladi. 5-bo'limdagi «qo'lda tiklash» qatori bajarilmaydi.
