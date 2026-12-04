# Dizayn: «Korobka smetasi» navbat sahifasi — `andozaai.uz/smeta`

Holat: **ishga tushirishga tayyor** (egasi «Ha, boshla» dedi, 2026-12-04). Sinov 2026-12-07 – 12-20.
Asos: founder tahlili (2026-12-04), `launch.md` §1, `offer.md`, `pricing.md` §5–6, `marketing.md` (repo'dan tashqarida).

## 1. Maqsad

Haqiqiy talabni o'lchash: 2 haftada **≥ 300 noyob tashrif** va **≥ 30 yozilish (10%)**, har variantda kamida 150 tashrif.
Pul olinmaydi (Click/Payme hali ulanmagan). Ikki narx sinovdan o'tadi: **39 000** va **59 000** so'm.

## 2. Sahifa (`/smeta`, ochiq, kirish shart emas)

- Tillar: uz, ru, en (landing'dagi til almashtirgich). Uslub landing bilan bir xil (`Nav`, `Footer`, oq-kulrang fon, ko'k aksent).
- Bo'limlar: sarlavha va narx kartasi → nima olasiz (miqdor narxdan alohida, narxni o'zi tahrirlash, PDF/Excel, ish haqi taxminiy) → bepul qism (bitta namuna xona) → kafolat va bonus → e'tirozlarga javoblar → forma.
- **Halollik:** «aniq smeta» va «100+ do'kon» yozilmaydi; narxlar **taxminiy** ekani alohida aytiladi. Soxta «eski narx», taymer va sharh yo'q. Bonus (birinchi 100 xaridor, 2027-01-31 gacha) haqiqiy cheklov — qo'lda bajariladi. Sahifa test bilan tekshiriladi: taqiqlangan iboralar uchta tilda ham yo'q.
- Tugma: «Navbatga yozilish — ishga tushganda to'laysiz». Pastida: «Hozir pul olinmaydi».
- `/smeta/:roomId` (mavjud xona smetasi) o'zgarmaydi: `/smeta` alohida, ochiq yo'l.

## 3. A/B narx

- Brauzer birinchi kirishda tasodifiy variant oladi (`a` = 39 000, `b` = 59 000) va anonim `visitor_id` (UUID) yaratadi; ikkalasi `localStorage`da saqlanadi (`andoza.smeta.visitor`), qayta kirganda o'zgarmaydi. `localStorage` ishlamasa (yashirin rejim) — sahifa ishlaydi, faqat variant shu sessiya uchun.
- Birinchi `utm_source` (yoki `src`) ham shu yozuvda saqlanadi, keyingi tashrifda havolada UTM bo'lmasa ham manba yo'qolmaydi.
- Server tashrifni bitta marta yozadi (birinchisi yutadi). Yozilishda variant **serverdagi tashrif yozuvidan** olinadi; tashrif yo'q bo'lsa — so'rovdagi variant.

## 4. Backend

### Jadvallar (migratsiya `1786000055`)

`waitlist_visits` — shaxsiy ma'lumotsiz:

| ustun | tur | izoh |
|---|---|---|
| visitor_id | String(36), PK | brauzer yaratgan anonim UUID |
| variant | String(1) | `a` / `b` (CHECK) |
| utm_source | String(40), null | `[a-z0-9_-]`, kichik harf |
| language | String(2) | uz / ru / en |
| created_at | timestamptz | |

`waitlist_signups`:

| ustun | tur | izoh |
|---|---|---|
| id | UUID, PK | |
| contact | String(40), **unique** | `+998XXXXXXXXX` yoki `@username` (normallashtirilgan) |
| contact_kind | String(10) | `phone` / `telegram` (CHECK) |
| variant | String(1) | `a` / `b` |
| price_uzs | Integer | 39000 / 59000 — o'sha paytdagi narx |
| language | String(2) | |
| utm_source | String(40), null | |
| apartment_state | String(10), null | `korobka` / `secondary` (ixtiyoriy) |
| from_abroad | Boolean, null | ixtiyoriy |
| visitor_id | String(36), null | |
| created_at, updated_at | timestamptz | |

IP manzil, ism, user-agent **saqlanmaydi**.

### Endpointlar

- `POST /api/v1/waitlist/visit` `{visitor_id, variant, utm_source?, language}` → `204`. `INSERT … ON CONFLICT DO NOTHING`.
- `POST /api/v1/waitlist/signup` `{contact_kind, contact, visitor_id?, variant, utm_source?, language, apartment_state?, from_abroad?, website}` → `201 {ok: true}`.
  - Takroriy kontakt: `ON CONFLICT (contact) DO UPDATE` — variant, narx, manba **birinchi yozuvdagicha qoladi**, faqat bo'sh ixtiyoriy maydonlar to'ldiriladi. Javob bir xil (kontakt bazada bor-yo'qligi oshkor qilinmaydi).
  - Noto'g'ri raqam/username → `422`.
- `GET /api/v1/admin/waitlist/stats` (faqat admin) → variant bo'yicha va manba×variant bo'yicha: tashrif, yozilish, %.
- `GET /api/v1/admin/waitlist/signups` (faqat admin) → kontaktlar ro'yxati, ishga tushganda xabar berish uchun.

### Spam va himoya

- IP bo'yicha Redis limit (mavjud `_enforce_rate_limit`): tashrif — soatiga 60, yozilish — soatiga 5. IP faqat Redis kalitida, 1 soatdan keyin o'chadi.
- Honeypot maydoni `website`: to'ldirilgan bo'lsa, `201` qaytadi, lekin hech narsa yozilmaydi.
- Kontakt **logga yozilmaydi**: logda faqat `variant`, `utm_source`, `new` (yangi/takroriy). Test bilan tekshiriladi.

## 5. Admin ko'rinishi

Do'kon sahifasidagi admin panelga «Navbat» yorlig'i: `/dokon?tab=navbat`. Ikki jadval: variant (narx, tashrif, yozilish, %) va manba bo'yicha. Kontaktlar UI'da ko'rsatilmaydi (faqat admin API).

## 6. Ochiq xavf: shaxsiy ma'lumotlarni lokalizatsiya qilish

O'zbekiston qonuni (ZRU-547, 27-modda₁) fuqarolarning shaxsiy ma'lumotlarini O'zbekistondagi serverda saqlashni talab qiladi; prod esa Hetzner'da (Germaniya). Telefon raqami shaxsiy ma'lumot hisoblanadi.
Shuning uchun:
- faqat kontakt va ixtiyoriy 2 ta belgi saqlanadi, ism/IP/qurilma yo'q;
- tashrif hisobi butunlay anonim;
- **tavsiya:** sinov tugagach va ishga tushirish xabari yuborilgach (taxminan 2027-02-28) kontaktlarni o'chirish yoki O'zbekistondagi xostingga ko'chirish; advokat bilan maslahat (`launch.md`dagi 12-18 vazifasi) shu jadvalni ham qamrasin.
- Kontaktni Telegram username bilan qoldirish imkoni bor — telefon raqamidan kamroq ma'lumot.

## 7. Testlar

- Backend: kontakt normallash (unit), router (validatsiya, honeypot, rate-limit, admin 403, logda kontakt yo'qligi), real Postgres'da takroriy yozilish va statistika (`WAITLIST_PG_TEST_URL`/CI `DATABASE_URL` bo'lmasa skip).
- Frontend: variant barqarorligi va ikkala variant chiqishi, UTM o'qish, sahifa matni (narx, taqiqlangan iboralar yo'q), forma yuborilishi va xato holati, admin yorlig'i.
