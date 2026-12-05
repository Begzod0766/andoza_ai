# So'rovlar jurnali (request log) — dizayn

Sana: 2026-12-05. Maqsad: admin panelda har bir `/api/` so'rovining route'i, statusi va
davomiyligini ko'rish, keyin chiqadigan buglarni topish. Sentry faqat 5xx exception'larni,
PostHog/Metrika faqat sahifa voqealarini ko'rsatadi; bu jurnal ular orasidagi bo'shliqni yopadi.

## Nima yoziladi

Jadval `request_logs` (bitta qator = bitta so'rov):

| ustun | tur | izoh |
|---|---|---|
| id | bigint identity | PK |
| created_at | timestamptz | so'rov boshlangan vaqt |
| method | varchar(8) | |
| route | varchar(200) | **shablon**: `/api/v1/rooms/{room_id}`; mos route bo'lmasa `<unmatched>` (xom path emas — kardinallik va maxfiylik) |
| status | smallint | exception bo'lsa 500 |
| duration_ms | integer | |
| user_id | uuid null | `get_current_user` tasdiqlagan foydalanuvchi; FK yo'q (hisob o'chsa ham jurnal 14 kunda o'zi ketadi) |
| request_id | varchar(32) | `X-Request-ID` (toza bo'lsa) yoki yangi uuid4 hex; javobga ham qaytariladi, Sentry'ga `request_id` tag |
| response_bytes | integer null | |
| platform | varchar(10) | `web` / `mobile` / `bot` / `other` |
| client | varchar(40) | qisqa: `Chrome·Android`, `Safari·iOS`, `Dart 3.5` |
| app_version | varchar(20) null | `X-App-Version` header (mobil hozircha yubormaydi — keyingi ish) |
| ip_hash | char(16) null | HMAC-SHA256(SECRET_KEY, sana + IP) ning 16 hex'i — kunlik tuz, IP'ni tiklab bo'lmaydi |
| error_type | varchar(80) null | exception klassi |
| error_message | varchar(300) null | qisqa, email/telefon/JWT/uzun raqamlar `***` bilan almashtirilgan |

**Yozilmaydi:** body, query qiymatlari, xom path, header'lar, cookie, token, parol, telefon, email.
Mobil ilova `X-Client-Type: mobile` va `Dart/x.y (dart:io)` UA yuboradi — platforma shundan.

## Tezlikka ta'sir qilmaslik

- Toza ASGI middleware (BaseHTTPMiddleware emas: streaming va fon vazifalarini buzmaydi).
- Yozuv xotiradagi chegaralangan navbatga (`deque(maxlen=10000)`) tushadi — so'rov yo'lida
  tarmoq ham, DB ham yo'q. Har bir uvicorn ishchisida fon vazifasi har 2 s yoki 500 qatorda
  bitta `INSERT … VALUES (…), (…)` qiladi. Navbat to'lsa eng eskisi tashlanadi; DB xatosi
  log qilinadi va partiya tashlanadi (jurnal hech qachon API'ni yiqitmaydi).
- Redis/Celery'ga har so'rovda push qilish o'rniga shu tanlandi: qo'shimcha round-trip yo'q,
  yo'qotish riski — ishchi qulasa ≤2 s yozuv. Bug ovlash uchun bu yetarli.
- O'tkazib yuboriladi: `/api/` bilan boshlanmaganlar (`/health`, `/media/…`, `/docs`),
  `OPTIONS` preflight, va jurnalning o'z admin endpoint'lari (avto-yangilash shovqin qilmasin).
- `REQUEST_LOG_ENABLED` (default true) bilan o'chirish mumkin.

## Indekslar va hajm

Indekslar: `(created_at)`, `(status, created_at)`, `(route, created_at)`,
`(user_id, created_at) WHERE user_id IS NOT NULL`.

Qator ≈ 140 B + 4 indeks ≈ 150 B → ~300 B/so'rov. 50 000 so'rov/kun → ~15 MB/kun →
14 kunda ~210 MB; 200 000/kun bo'lsa ~850 MB. Saqlash muddati **14 kun**
(`REQUEST_LOG_RETENTION_DAYS`). Celery beat har kuni 04:30 da eski qatorlarni 10 000 talik
partiyalarda o'chiradi (uzun lock yo'q).

## Admin API (faqat `is_admin`, boshqalarga 403)

- `GET /api/v1/admin/request-logs` — filtrlar: `since`, `until`, `status`, `status_class`
  (`2xx|3xx|4xx|5xx`), `route` (aniq shablon), `method`, `user_id`, `errors_only` (status ≥ 400),
  `min_ms`; `page`, `per_page` (≤200). Yangi → eski. `COUNT(*)` o'rniga `limit+1` →
  `has_more` (katta jadvalda count sekin).
- `GET /api/v1/admin/request-logs/summary?hours=24` — jami so'rov, 4xx/5xx soni, p50/p95,
  va route+method bo'yicha agregat (soni, 5xx soni, xato foizi, p50, p95; `percentile_cont`),
  ko'pi bilan 200 route. Frontend shundan «eng ko'p xato» va «eng sekin» ro'yxatlarini oladi.
- 5xx qatorlarida `sentry_url`: `SENTRY_ISSUES_URL` sozlangan bo'lsa
  `{SENTRY_ISSUES_URL}?query=request_id:{id}` (middleware Sentry scope'ga tag qo'yadi).

## Frontend

Do'kon → admin panelida yangi «So'rovlar» tab (`?tab=requests`):
- Yuqorida xulosa (24 soat): jami, 5xx, 4xx, p95; eng ko'p xato beradigan va eng sekin 5 route
  (bosilsa route filtri qo'yiladi).
- Filtrlar: davr (1 soat / 24 soat / 7 kun), status guruhi, method, route, user_id, faqat xatolar,
  sekin (> N ms). Avto-yangilash checkbox (15 s, default o'chiq).
- Jadval: vaqt, method, route, rangli status belgisi, ms, foydalanuvchi, platforma. Qatorni bosish
  tafsilotni ochadi: request_id (nusxalash), xato turi/xabari, client, versiya, hajm, ip_hash,
  «shu foydalanuvchining so'rovlari» (user filtri — admin'da alohida foydalanuvchi sahifasi yo'q)
  va Sentry havolasi.
- Matnlar uz/ru/en.

## Testlar

Middleware qator yozadi (route shabloni, status, ms, user_id, platforma); maxfiy narsalar
(query, body, token, cookie, telefon, email) qatorda yo'q; exception → 500 + tur; health/OPTIONS
yozilmaydi; admin bo'lmaganga 403; filtrlar SQL'ga tushadi; cleanup eski qatorlarni o'chiradi.
