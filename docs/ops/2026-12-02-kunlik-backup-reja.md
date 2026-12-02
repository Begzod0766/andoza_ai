# Prod bazasi va media: kunlik zaxira nusxa (reja)

Holat: 2026-12-02. Bu hujjat faqat reja. Prod serverida hali hech narsa o'zgartirilmagan.

## Nima uchun kerak

- 2026-12-02 kuni prod server bir necha soat o'chiq turdi.
- O'sha kuni X1 xatosi (`layoutPos` backfill, #433 da tuzatilgan) bo'yicha read-only tekshiruv o'tkazildi. 206 ta xonaning 33 tasida `state` faqat `{"layoutPos": …}` bo'lib qolgan. Ulardan 24 tasida rasm (thumbnail) bor, ya'ni ular tahrirlangan bo'lishi mumkin.
- Serverdagi oxirgi baza nusxasi `2026-09-24` ga tegishli (`/root/andoza_backup_2026-09-24_1310.sql.gz`), u qo'lda olingan. Muntazam backup yo'q: cron ham, backup servisi ham. Shuning uchun yo'qolgan tahrirlarni tiklab bo'lmadi.

## O'lchamlar (read-only o'lchandi)

| | |
|---|---|
| Postgres | 16.14, `uytamir` bazasi **12 MB** |
| Media (`andoza_ai_media_data`) | **693 MB**: GLB, thumbnail, oboi |
| Disk | 178 GB, 151 GB bo'sh |
| Vaqt zonasi | Asia/Tashkent |
| Obyekt saqlash | AWS S3 (`S3_ENDPOINT_URL` bo'sh, bucket sozlangan) |

## Reja

### 1. Kunlik baza nusxasi (asosiy)
- Har kuni **03:30 Toshkent** vaqtida `pg_dump -Fc` olinadi. Buyruq `docker exec andoza_ai-postgres-1` ichida ishlaydi, shuning uchun konteyner versiyasi bilan mos keladi.
- Fayl nomi `/var/backups/andoza/db/andoza_YYYY-MM-DD_HHMM.dump` bo'ladi. Fayl huquqi `600`.
- Saqlash muddati: **14 kunlik** + **8 haftalik** (yakshanba) + **6 oylik** (oyning 1-kuni). Baza kichik bo'lgani uchun bu bir necha yuz MB dan oshmaydi.
- Dump tugagach, `pg_restore --list` bilan fayl o'qilishi tekshiriladi. Fayl bo'sh yoki buzilgan bo'lsa, skript xato bilan tugaydi.

### 2. Serverdan tashqariga nusxa (offsite)
Server yoki disk yo'qolsa, faqat serverdagi nusxa yordam bermaydi. Shuning uchun:
- Har kungi dump S3'ga yuklanadi: **alohida bucket** yoki ilova bucket'idagi `backups/db/` prefiksi.
- **Alohida IAM kaliti** ochiladi, unga faqat `PutObject` va `ListBucket` ruxsati beriladi, o'chirish ruxsati yo'q. Ilovaning o'z kaliti ishlatilmaydi.
- Bucket'da versioning va 90 kunlik lifecycle yoqiladi.
- Bu bosqich egasining AWS hisobida kalit va bucket ochishini talab qiladi. Kalitni egasi o'zi yaratadi va serverga o'zi qo'yadi.

### 3. Media nusxasi (haftalik)
- `andoza_ai_media_data` (693 MB) haftasiga bir marta `tar.zst` qilib arxivlanadi. Kunlik arxivlash shart emas, chunki fayllar kam o'zgaradi.
- Arxiv o'sha S3 bucket'ning `backups/media/` prefiksiga yuklanadi. 4 haftalik nusxa saqlanadi.

### 4. Tiklashni sinash (oyiga bir marta)
- Oxirgi dump vaqtinchalik konteynerga (`postgres:16-alpine`, alohida tarmoq) tiklanadi.
- Keyin `rooms`, `users`, `furniture` jadvallaridagi qatorlar soni prod bilan solishtiriladi va konteyner o'chiriladi.
- Natija `/var/backups/andoza/restore-test.log` ga yoziladi.

### 5. Kuzatuv
- Skript muvaffaqiyatli tugaganda `/var/backups/andoza/last_ok` faylining vaqtini yangilaydi.
- Oxirgi muvaffaqiyatli nusxa 26 soatdan eski bo'lsa, ogohlantirish yuboriladi. Kanal (Telegram bot yoki email) egasi bilan kelishiladi.
- Deploy skripti (`deploy/remote-deploy.sh`) migratsiyadan **oldin** ham bitta dump oladi va 7 kun saqlaydi. Shunda yomon migratsiyadan keyin orqaga qaytish mumkin bo'ladi.

## Qanday quriladi

1. Repoga `deploy/backup/` qo'shiladi: `db-backup.sh`, `media-backup.sh`, `restore-test.sh`, `README.md` va cron yozuvi namunasi. Skriptlar `set -euo pipefail`, lock fayl va aniq log bilan yoziladi. Mahalliy docker'da test qilinadi. Bu oddiy PR, egasi merge qiladi.
2. `deploy/remote-deploy.sh` ga migratsiyadan oldingi dump qo'shiladi. Bu ham shu PR'da.
3. **Serverga o'rnatish egasining aniq ruxsati bilan bo'ladi:** skriptlar `/opt/andoza_ai/deploy/backup/` ga, cron esa `/etc/cron.d/andoza-backup` ga qo'yiladi. Birinchi dump qo'lda ishga tushirib tekshiriladi. Docker'da `prune` qilinmaydi.
4. Offsite bosqichi egasi S3 kalitini bergandan keyin yoqiladi.

## Egasidan kerak bo'lgan qarorlar

| Savol | Taklif |
|---|---|
| Offsite joy | Alohida AWS S3 bucket, faqat yozish huquqi bor alohida kalit bilan |
| Saqlash muddati | 14 kunlik + 8 haftalik + 6 oylik |
| Ogohlantirish kanali | Telegram bot yoki email |
| Media nusxasi | Haftalik, 4 nusxa |
| Serverga o'rnatish vaqti | Kam yuklangan payt, masalan kechqurun |

## Xavf va cheklovlar

- Dump olish bazani qulflamaydi (`pg_dump` izchil snapshot oladi) va 12 MB uchun bir necha soniyada tugaydi.
- Dump fayllarida foydalanuvchi ma'lumotlari bor. Shuning uchun fayl huquqi `600` bo'ladi, S3 bucket ochiq bo'lmaydi va server-side encryption (SSE) yoqiladi.
- Bu reja 2026-12-02 dan oldin yo'qolgan tahrirlarni qaytarmaydi.
