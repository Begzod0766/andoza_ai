# Oboy yorqinligi — sotuvchi slayderi (2026-12-19)

## Muammo
Prod: «Almaty» (`bdc336d6…`) Studio'da kulrang. Sotuvchining fotosi o'rtacha RGB(147,149,146),
p95≈190 — kamera oq oboyni kulrang olgan. Tekislash (`wallpaper_cleanup`) umumiy yorqinlikni
saqlaydi, Studio map'ni `color #ffffff` bilan chizadi. Avtomatik oqartirish to'q oboylarni buzadi,
shuning uchun qarorni sotuvchi slayder bilan qiladi.

## Shartnoma (API)
- `POST /api/v1/seller/wallpapers` va `PATCH /api/v1/seller/wallpapers/{id}` (multipart form) —
  ixtiyoriy `brightness: float`, oraliq **0.6–1.8** (tashqarisi 422). POST'da yo'q = 1.0.
  PATCH'da yo'q = o'zgarmaydi (yangi foto bilan yo'q bo'lsa 1.0 ga qaytadi, `flattened` kabi).
- `WallpaperOut.brightness: float` (1.0 = asl) va `WallpaperOut.brightness_base_url: str | null` —
  yorqinlik qo'llanmagan rasm (jonli ko'rinish shu rasm ustida formulani qo'llaydi); `brightness`
  1.0 bo'lsa null (`url` ning o'zi baza).
- Tasdiqlangan (va do'kon yashirgan) oboyda faqat `brightness` (va nom/narx kabi maydonlar)
  bilan PATCH ruxsat; rasm almashtirish avvalgidek 409. **Moderatsiyaga qayta tushmaydi**: rasmning
  o'zi emas, faqat tonusi o'zgaradi (sha256 ham o'zgarmaydi). Rad etilgan oboyni har qanday tahrir
  (yorqinlik ham) avvalgidek qayta tekshiruvga yuboradi.

## Formula (deterministik, 8-bit sRGB, har kanalga bir xil 256 LUT)
`x = v/255`, `t = x·b`.
- `b ≤ 1`: `y = t` (qorong'ilashtirish, kesish yo'q).
- `b > 1`: `t ≤ k` bo'lsa `y = t`; aks holda `y = k + (1−k)·(1 − e^{−(t−k)/(1−k)})`, `k = 0.8`.
  Yuqori yorug'lik yumshoq siqiladi: 1 ga hech qachon yetmaydi (oq kesilmaydi, naqsh tafsiloti
  qoladi), tizza nuqtasida egri silliq (hosila 1).
- `out = round(255·y)`. «Almaty»: 147 → b=1.6 da ≈227, p95 190 → ≈248.
- Kod: `app/services/wallpaper_tone.py` (`tone_lut`, `apply_brightness`), frontend
  `frontend/src/lib/wallpaperTone.ts` — bir xil formula; ko'rinish SVG `feComponentTransfer`
  `type="table"` (33 nuqta, chiziqli interpolyatsiya) — piksel o'qimaydi, CORS muammosi yo'q.

## Saqlash (yig'ilmaydi)
Rasm joyida qayta yoziladi (xonalar URL'ni saqlaydi), `image_rev`+1 (`?v=`).
- Quvur: yuklangan → (tekislash?) → (yorqinlik?) → `storage_key`.
- `wallpapers/pre-tone/<nom>` — yorqinliksiz baza (yuklangan yoki tekislangan), faqat
  `brightness ≠ 1` bo'lganda mavjud va dolzarb. Har o'zgarish shu bazadan qayta hisoblanadi.
- `wallpapers/pre-flatten/<nom>` — avvalgidek, har doim yuklangan rasm (yorqinliksiz).
- `set_flattened` / avto-tekislash vazifasi rasmni `storage_key` dan emas, **bazadan** oladi va
  natijani bazaga yozib, kerak bo'lsa yorqinlikni ustidan qo'llaydi. Shuning uchun tekislash va
  yorqinlik istalgan tartibda ishlaydi, bir-biriga yig'ilmaydi.
- sha256 dedup yuklangan baytlar bo'yicha qoladi (tekislash kabi yorqinlik ham uni o'zgartirmaydi).
- `ai_colors`: tasdiqlangan oboyda yorqinlik o'zgarsa describe qayta navbatga qo'yiladi
  (`enqueue_describe_after_commit`) — ranglar yangi rasmdan. Kutilayotgan oboy tasdiqlanganda
  baribir tasvirlanadi.

## Migratsiya
`1786000077`: `wallpapers.brightness FLOAT NOT NULL DEFAULT 1.0` — faqat qo'shimcha ustun.

## Sayt
Sotuvchi oboy formasi: «Yorqinlik» slayderi (0.6–1.8, qadam 0.05, «Asl» tugmasi), rasm
ko'rinishi SVG filtr bilan jonli. Yangi oboyda mahalliy fayl ustida, tahrirda
`brightness_base_url ?? url` ustida. Matnlar uz/ru/en. Mobil ilova shu shartnoma bo'yicha
alohida qilinadi.
