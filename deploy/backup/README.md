# Prod bazasi va media zaxira nusxasi

Reja: [`docs/ops/2026-12-02-kunlik-backup-reja.md`](../../docs/ops/2026-12-02-kunlik-backup-reja.md) (#444).

Master'ga merge bu skriptlarni serverga `git reset` orqali olib keladi, lekin **jadvalni
o'rnatmaydi**. Jadval (systemd taymerlari) va `/etc/andoza-backup.env` qo'lda, egasining
ruxsati bilan qo'yiladi. Prod'da 2026-12-02 dan beri o'rnatilgan.
Bitta istisno bor: `deploy/remote-deploy.sh` har deploy'da migratsiyadan oldin
`db-backup.sh --pre-deploy` ni chaqiradi (pastda).

| Fayl | Nima qiladi |
|---|---|
| `db-backup.sh` | `pg_dump -Fc` (postgres konteyneri ichida), `pg_restore --list` bilan tekshiradi, 14 kunlik + 8 haftalik (yakshanba) + 6 oylik (1-kun) rotatsiya, `last_ok`, ixtiyoriy S3 |
| `db-backup.sh --pre-deploy` | deploy oldidan dump, `pre-deploy/` papkada 7 kun turadi, `last_ok` ga tegmaydi, S3 yo'q |
| `media-backup.sh` | `andoza_ai_media_data` volume'ini `tar.zst` (zstd bo'lmasa `tar.gz`) qiladi, 4 nusxa, ixtiyoriy S3 |
| `restore-test.sh` | oxirgi dump'ni vaqtinchalik `postgres:16-alpine` konteyneriga (tarmoqsiz) tiklaydi, `rooms`/`users`/`furniture` sonini jonli baza bilan solishtiradi, konteynerni o'chiradi |
| `check-fresh.sh` | `last_ok` 26 soatdan eski yoki yo'q bo'lsa `exit 1` (S3 yoqilgan bo'lsa `last_s3_ok` ham) |
| `systemd/andoza-backup-*.service`, `*.timer` | **prod'da o'rnatilgan jadval** (serverda cron yo'q) |
| `notify-telegram.sh` | ogohlantirishni @andoza_backup_bot orqali Telegram'ga yuboradi (`--test` sinov xabari) |
| `telegram-send-backup.sh` | kunlik dump'ni parol bilan shifrlab (AES-256) botga fayl qilib yuboradi |
| `telegram-chat-id.sh` | botga yozgan chatlarning ID'sini ko'rsatadi (`TELEGRAM_CHAT_ID` uchun) |
| `andoza-backup.cron` | cron bor serverlar uchun muqobil namuna |
| `lib.sh` | umumiy funksiyalar (log, lock, S3) |

Hamma skript: `set -euo pipefail`, lock (`flock -n`; ikkinchi nusxa darhol `exit 75` bilan
chiqadi), log `$BACKUP_ROOT/logs/<skript>.log` ga va stderr'ga, fayllar `600`, papkalar `700`.

## Papkalar (serverda)

```
/var/backups/andoza/
  db/andoza_YYYY-MM-DD_HHMM.dump          kunlik dump'lar
  pre-deploy/andoza_predeploy_*.dump      deploy oldidan, 7 kun
  media/media_YYYY-MM-DD_HHMM.tar.zst     haftalik, 4 ta
  last_ok, last_s3_ok, last_media_ok      oxirgi muvaffaqiyat vaqti (mtime)
  restore-test.log                        tiklash sinovi natijalari (PASS/FAIL)
  logs/                                   har skriptning logi + taymer loglari (db.log, media.log, restoretest.log, fresh.log)
```

## Env o'zgaruvchilari

Hammasi ixtiyoriy, default qiymat prod'ga mos. Skriptlar `/etc/andoza-backup.env` ni
(yoki `BACKUP_ENV_FILE` ko'rsatgan faylni) o'qiydi; fayldagi qiymat env'dagidan ustun.

| O'zgaruvchi | Default | |
|---|---|---|
| `BACKUP_ROOT` | `/var/backups/andoza` | hamma narsa shu yerda |
| `DB_DIR` | `$BACKUP_ROOT/db` | |
| `PREDEPLOY_DIR` | `$BACKUP_ROOT/pre-deploy` | |
| `MEDIA_DIR` | `$BACKUP_ROOT/media` | |
| `LOG_DIR` | `$BACKUP_ROOT/logs` | |
| `PG_CONTAINER` | `andoza_ai-postgres-1` | |
| `POSTGRES_USER` / `POSTGRES_DB` | `uytamir` / `uytamir` | |
| `PG_IMAGE` | `postgres:16-alpine` | restore-test va media uchun vaqtinchalik konteyner |
| `KEEP_DAILY` / `KEEP_WEEKLY` / `KEEP_MONTHLY` | `14` / `8` / `6` | kunlar / yakshanbalar / oyning 1-kunlari |
| `PREDEPLOY_KEEP_DAYS` | `7` | |
| `MEDIA_VOLUME` / `MEDIA_KEEP` | `andoza_ai_media_data` / `4` | |
| `RESTORE_TABLES` | `rooms users furniture` | |
| `RESTORE_TOLERANCE_PCT` | `5` | dump'dan keyin qo'shilgan qatorlar uchun ruxsat |
| `MAX_AGE_HOURS` | `26` | `check-fresh.sh` |
| `BACKUP_ALERT_CMD` | bo'sh | ogohlantirish buyrug'i (bo'sh + Telegram sozlangan = `notify-telegram.sh`) |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | bo'sh | @andoza_backup_bot tokeni va chat ID (pastda) |
| `BACKUP_ENCRYPT_PASSPHRASE` | bo'sh | kunlik dump'ni Telegram'ga yuborish uchun shifrlash paroli; **bo'sh bo'lsa dump yuborilmaydi** |
| `TELEGRAM_SEND_BACKUP` | `1` | `0` = dump'ni Telegram'ga yubormaslik (ogohlantirishlar qoladi) |
| `BACKUP_S3_BUCKET` | bo'sh | **bo'sh bo'lsa S3 o'chiq** |
| `BACKUP_S3_PREFIX` | `backups` | kalitlar `backups/db/...`, `backups/media/...` |
| `BACKUP_AWS_ACCESS_KEY_ID` / `BACKUP_AWS_SECRET_ACCESS_KEY` | bo'sh | alohida, faqat yozish huquqli kalit (ilovaning kaliti emas) |
| `BACKUP_AWS_REGION` | `us-east-1` | |
| `S3_HELPER_CONTAINER` | `andoza_ai-api-1` | `aws` CLI yo'q bo'lsa yuklash shu konteynerdagi boto3 orqali |
| `PREDEPLOY_BACKUP` | `on` | faqat `remote-deploy.sh`: `warn` = dump yiqilsa ham davom, `off` = o'tkazib yuborish |

## S3 va `aws` CLI

S3 faqat `BACKUP_S3_BUCKET`, `BACKUP_AWS_ACCESS_KEY_ID` va `BACKUP_AWS_SECRET_ACCESS_KEY`
uchalasi berilganda yoqiladi. Hozir o'chiq: kalitni egasi keyin beradi.

Serverda `aws` CLI yo'q. **O'rnatish shart emas.** `aws` topilmasa, fayl `docker exec -i`
orqali stdin bilan `andoza_ai-api-1` konteyneriga uzatiladi va u yerdagi `boto3` (ilova S3
uchun ishlatadi, 1.34) uni `ServerSideEncryption=AES256` bilan yuklaydi. Kalit konteynerga
`-e NOM` ko'rinishida o'tadi, qiymati host'dagi `ps` da ko'rinmaydi. Ilovaning o'z AWS
sozlamalari ishlatilmaydi.

Cheklov: api konteyneri o'sha payt ishlab turishi kerak (03:30 da deploy bo'lmasa, ishlaydi;
deploy paytida yuklash yiqilsa skript `exit 2` bilan chiqadi, lokal nusxa joyida qoladi,
ertasi kungi `check-fresh` buni `last_s3_ok` orqali ko'radi). Konteynerga bog'liq bo'lmaslik
kerak bo'lsa, ikki yo'l bor, ikkalasida ham skript o'zgarmaydi:
- `apt install awscli` (Ubuntu): skript `aws s3 cp --sse AES256` ni o'zi tanlaydi;
- yoki rasmiy `amazon/aws-cli` image'ini `aws` nomli wrapper qilib qo'yish.

Kalit huquqlari (IAM): faqat `s3:PutObject` (shu prefiks) va `s3:ListBucket`, o'chirish yo'q.
Bucket'da versioning, SSE va 90 kunlik lifecycle. Bu sozlamalar egasining AWS hisobida qilinadi.

## Serverga o'rnatish (egasining ruxsati bilan)

Prod serverda `cron` paketi o'rnatilmagan. Shuning uchun jadval **systemd taymerlari**
bilan qilingan, yangi paket kerak emas. `Persistent=true`: server o'chiq bo'lib qolgan
paytdagi ish server yonganda bajariladi. 2026-12-02 da shu tartibda o'rnatildi:

```bash
# 1. Skriptlar master merge'dan keyin /opt/andoza_ai/deploy/backup/ da bo'ladi.
# 2. Birinchi dump'ni qo'lda olib tekshirish:
/opt/andoza_ai/deploy/backup/db-backup.sh
/opt/andoza_ai/deploy/backup/restore-test.sh
/opt/andoza_ai/deploy/backup/check-fresh.sh
# 3. Taymerlar:
install -m 644 /opt/andoza_ai/deploy/backup/systemd/andoza-backup-* /etc/systemd/system/
systemctl daemon-reload
for t in db media restoretest fresh; do systemctl enable --now andoza-backup-$t.timer; done
systemctl list-timers | grep andoza
# 4. S3 yoki ogohlantirish kerak bo'lganda sozlamalar fayli (egasi kalitni o'zi yozadi):
install -m 600 /dev/null /etc/andoza-backup.env
```

| Taymer | Vaqt (Asia/Tashkent) | Log |
|---|---|---|
| `andoza-backup-db` | har kuni 03:30 | `logs/db.log` |
| `andoza-backup-media` | yakshanba 04:00 | `logs/media.log` |
| `andoza-backup-restoretest` | har oyning 2-kuni 04:30 | `logs/restoretest.log` |
| `andoza-backup-fresh` | har kuni 09:00 | `logs/fresh.log` |

Qo'lda ishga tushirish: `systemctl start andoza-backup-db.service`. Holat:
`systemctl status andoza-backup-db.service`. Repo'dagi unit fayllar serverdagilar bilan bir
xil. Ularni o'zgartirsangiz, serverda yuqoridagi `install` va `daemon-reload` ni qayta
bajaring.

Cron bor boshqa serverda `andoza-backup.cron` namunasidan foydalanish mumkin:
`install -m 644 /opt/andoza_ai/deploy/backup/andoza-backup.cron /etc/cron.d/andoza-backup`.
Docker'da `prune` qilinmaydi.

Birinchi ishga tushirish (2026-12-02):
- dump 295 KB, 35 jadval;
- restore-test PASS: rooms 206/206, users 55/55, furniture 354/354;
- check-fresh OK.

## Ogohlantirish: Telegram (@andoza_backup_bot)

Ogohlantirish quyidagi holatlarda yuboriladi:
- nusxa 26 soatdan eskirgan (`check-fresh.sh`);
- tiklash testi FAIL (`restore-test.sh`);
- S3'ga yuklash xatosi;
- har qanday skript `die` bilan yiqilgan: kunlik dump, deploy oldidan dump, media.

Har bir ogohlantirish log'ga yoziladi. `BACKUP_ALERT_CMD` bor bo'lsa, u ham chaqiriladi.
`/etc/andoza-backup.env` da `TELEGRAM_BOT_TOKEN` va `TELEGRAM_CHAT_ID` bo'lsa va
`BACKUP_ALERT_CMD` bo'sh bo'lsa, xabar avtomatik `notify-telegram.sh` orqali Telegram'ga
ketadi.

Sozlash (egasi o'zi qiladi, tokenni hech kimga yubormaydi):

```bash
# 1. Bot @BotFather'da yaratilgan: @andoza_backup_bot. Unga /start yozing
#    (yoki botni guruhga qo'shib, guruhda biror narsa yozing).
# 2. Tokenni faylga yozish:
install -m 600 /dev/null /etc/andoza-backup.env      # fayl hali yo'q bo'lsa
nano /etc/andoza-backup.env                          # TELEGRAM_BOT_TOKEN=...
# 3. Chat ID'ni topish (token ekranga chiqmaydi):
/opt/andoza_ai/deploy/backup/telegram-chat-id.sh     # TELEGRAM_CHAT_ID=... qatorini faylga qo'shing
# 4. Sinov xabari:
/opt/andoza_ai/deploy/backup/notify-telegram.sh --test
```

Token buyruq qatoriga chiqmaydi: curl URL'ni stdin'dagi config'dan o'qiydi. Shuning uchun
token `ps` da ham, loglarda ham ko'rinmaydi. Telegram rad etgan javobda ham token `***` bilan
yashiriladi. Boshqa kanal kerak bo'lsa, `BACKUP_ALERT_CMD` ga xabarni bitta argument qilib
oladigan istalgan buyruqni yozish mumkin.

## Deploy oldidan dump

`deploy/remote-deploy.sh` `git reset` dan keyin, yangi konteynerlar ko'tarilishidan (api
boot'da `alembic upgrade head` qiladi) **oldin** `db-backup.sh --pre-deploy` ni chaqiradi.
- Dump yiqilsa **deploy to'xtaydi**, eski konteynerlar ishlashda davom etadi. Orqaga qaytarib
  bo'lmaydigan migratsiya kechikkan deploy'dan yomonroq.
- Favqulodda holatda: `PREDEPLOY_BACKUP=warn` (ogohlantirib davom etadi) yoki `=off`.
- Postgres konteyneri umuman ishlamayotgan bo'lsa (yangi server), saqlanadigan narsa yo'q, deploy davom etadi.
- O'z lock fayli bor, shuning uchun 03:30 dagi kunlik dump bilan to'qnashmaydi.

## Tiklash (`pg_restore`)

Dump'lar `-Fc` (custom format), `pg_restore` bilan tiklanadi. Avval **hozirgi holatdan ham
nusxa oling**, keyin tiklang.

```bash
cd /opt/andoza_ai
# 0. Hozirgi holatni saqlab qo'yish
deploy/backup/db-backup.sh --pre-deploy
# 1. Qaysi dump: ro'yxat va ichidagi jadvallar
ls -lh /var/backups/andoza/db/ /var/backups/andoza/pre-deploy/
DUMP=/var/backups/andoza/db/andoza_2026-12-02_0330.dump
docker exec -i andoza_ai-postgres-1 pg_restore --list < "$DUMP" | head
# 2. Bazaga yozadigan servislarni to'xtatish
docker compose -f docker-compose.prod.yml stop api worker styles-worker converter beat
# 3. Butun bazani dump holatiga qaytarish (--clean: mavjud obyektlarni o'chirib qayta yaratadi)
docker exec -i andoza_ai-postgres-1 pg_restore -U uytamir -d uytamir \
  --clean --if-exists --no-owner --exit-on-error < "$DUMP"
# 4. Qayta yoqish
docker compose -f docker-compose.prod.yml start api worker styles-worker converter beat
```

Faqat bitta jadval yoki bir nechta qatorni qaytarish kerak bo'lsa (masalan, shikastlangan
xonalar), butun bazani almashtirmang: dump'ni alohida bazaga tiklab, keraklisini ko'chiring.

```bash
docker exec andoza_ai-postgres-1 createdb -U uytamir restore_tmp
docker exec -i andoza_ai-postgres-1 pg_restore -U uytamir -d restore_tmp --no-owner < "$DUMP"
docker exec -it andoza_ai-postgres-1 psql -U uytamir -d restore_tmp -c "SELECT id, updated_at FROM rooms ORDER BY id"
# ... kerakli qatorlarni UPDATE/INSERT bilan uytamir ga ko'chirish ...
docker exec andoza_ai-postgres-1 dropdb -U uytamir restore_tmp
```

Media arxivini tiklash (volume'ga yozadi, avval api/worker'larni to'xtating):

```bash
ARCHIVE=/var/backups/andoza/media/media_2026-11-29_0400.tar.zst
zstd -dc "$ARCHIVE" | docker run --rm -i -v andoza_ai_media_data:/data postgres:16-alpine tar -C /data -xf -
# .tar.gz bo'lsa: gzip -dc "$ARCHIVE" | ...
```

## Lokal sinov

```bash
bash deploy/tests/test_backup_rotation.sh      # docker'siz, CI'da ham ishlaydi
export BACKUP_ENV_FILE=/dev/null BACKUP_ROOT=/tmp/andoza-bk
deploy/backup/db-backup.sh && deploy/backup/restore-test.sh && deploy/backup/check-fresh.sh
```

macOS'da `flock` yo'q: skript u yerda `mkdir` lock'iga o'tadi (faqat dev uchun; serverda `flock`).

## Kunlik dump Telegram'ga (shifrlangan)

Egasining server tashqarisidagi nusxasi: har kuni 03:30 dagi dump `telegram-send-backup.sh` orqali
**parol bilan shifrlanib** (openssl AES-256-CBC, PBKDF2 200 000 iteratsiya) @andoza_backup_bot'dan fayl
bo'lib keladi: `andoza_YYYY-MM-DD_HHMM.dump.enc`. Shifrlanmagan dump hech qachon serverdan chiqmaydi:
`BACKUP_ENCRYPT_PASSPHRASE` bo'sh bo'lsa yuborish o'chiq. Yuborish yiqilsa ogohlantirish keladi va
`check-fresh` `last_tg_ok` 26 soatdan eskirganini ham tekshiradi. Telegram bot 50 MB gacha fayl yuboradi
(dump hozir ~300 KB); media arxivi (~700 MB) yuborilmaydi, u serverda qoladi.

Parolni egasi o'zi qo'yadi (ekranda ko'rinmaydi) va **parol menejerida alohida saqlaydi** — parolsiz nusxa ochilmaydi:

```bash
ssh -t -i ~/.ssh/gennis_server root@189.74.96.11 'umask 077; read -rsp "Shifrlash paroli: " p; echo; read -rsp "Yana bir marta: " q; echo; [ "$p" = "$q" ] || { echo "mos emas"; exit 1; }; printf "BACKUP_ENCRYPT_PASSPHRASE=%q\n" "$p" >> /etc/andoza-backup.env; chmod 600 /etc/andoza-backup.env; echo saqlandi'
```

Tiklash (o'z kompyuteringizda, Telegram'dan yuklab olingan fayl bilan):

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in andoza_2026-12-03_0330.dump.enc -out andoza.dump
pg_restore --list andoza.dump | head        # ichini ko'rish; tiklash yuqoridagi «Tiklash» bo'limidagidek
```
