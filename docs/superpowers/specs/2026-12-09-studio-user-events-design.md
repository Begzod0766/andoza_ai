# Studio (web) foydalanuvchi hodisalari — dizayn

Maqsad: Studio ichida odamlar nima qilayotganini ko'rish (ochdi → xona saqladi → mebel qo'ydi → smeta → render), shaxsiy ma'lumotsiz. Hozir faqat `request_logs` (14 kun, route darajasi) bor.

## Oqim
Studio `track(name, props)` → xotira navbati → 5 s da yoki 20 ta bo'lsa `POST /api/v1/events` (batch, `fetch keepalive`; sahifa yopilganda ham ketadi) → backend tekshiradi → xotira navbati → har 2 s (yoki 500 qator) bitta ko'p-qatorli INSERT → `user_events`. `request_log` bilan bir xil: fail-open, tushgan batch qayta urinilmaydi.

## Jadval `user_events`
`id` (bigint identity), `created_at` (server vaqti), `user_id` (UUID, null = mehmon, FK yo'q), `session_id` (str ≤64), `name` (≤40), `platform` (`web`), `props` (JSONB). Indekslar: `created_at`, `(name, created_at)`, `(user_id, created_at)` qisman.

## API
- `POST /events` — auth ixtiyoriy: yaroqli `token` cookie / Bearer bo'lsa `user_id` (DB o'qimasdan, `request_log._user_id` kabi), aks holda mehmon. Tana: `{session_id, events:[{name, props?}]}`, 1–20 ta hodisa. Javob `202 {accepted}`. Noma'lum `name` jimgina tashlanadi (yangi klient eski serverni sindirmasin). `DNT: 1` / `Sec-GPC: 1` → hech narsa saqlanmaydi (`accepted: 0`). `USER_EVENTS_ENABLED=false` ham shunday.
- Rate limit: IP bo'yicha daqiqasiga 120 so'rov (Redis; Redis yiqilsa — o'tkazib yuboriladi).
- `GET /admin/user-events/summary?hours=24` (admin; 1–2160 soat) → `{since,total,users,sessions,events:[{name,count,users,sessions}]}`.

## Oq ro'yxatlar
- Nomlar: `studio_opened`, `room_edit_saved`, `item_placed`, `item_removed`, `estimate_opened`, `render_started`, `ai_build_started`.
- `props` kalitlari: `kind, source, room_type, mode, count, items, walls, openings`; ko'pi bilan 6 ta. Qiymat: bool, butun son 0..100 000 yoki qisqa slug (`^[a-z0-9_.-]{1,40}$`, `@` yo'q, 6+ ketma-ket raqam yo'q). Qolgan hamma narsa (matn, URL, ichki obyekt, float) tashlanadi. Bu tekshiruv klientda ham, serverda ham.

## Saqlanmaydi
Foydalanuvchi matni (nomlar, izohlar, AI so'rovi), telefon, email, URL/query, IP, User-Agent, qurilma id. `session_id` — har tab uchun tasodifiy, `sessionStorage`da, tab yopilsa yo'qoladi; cookie yo'q.

## Klient
`frontend/src/lib/track.ts`. Yuborilmaydi: DNT/GPC yoqilgan, yoki cookie bannerda «faqat zarur» tanlangan. `room_edit_saved` 60 s da bir marta (autosave tez-tez ishlaydi). Nuqtalar: `StudioPage` (ochilish, saqlash), `furnitureSlice` (qo'yish/olib tashlash — barcha yo'llar shu yerdan o'tadi), `SmetaPage`, `RenderSheet`, `AiBuilderSheet`.

## Saqlash muddati va o'chirish
90 kun (`USER_EVENTS_RETENTION_DAYS`), beat `cleanup-user-events` har kuni 04:45, 10 000 talik bo'laklar. Hisob o'chirilsa (`delete_account`) shu foydalanuvchining hodisalari ham o'chadi.
