# andozaai.uz'ni yangi Hetzner serverga ko'chirish — dizayn

Sana: 2026-12-03. Holat: **BAJARILDI 2026-12-03** — pastdagi §9 ga qarang. §1–§8 ko'chirishdan oldin
yozilgan dizayn (o'qib tekshirish natijasi va reja).

Egasining so'zi: «andozaai.uz shu serverga kochiramiz eski serverdan».

## 1. Hozirgi holat (o'qib aniqlangan)

### Eski server — `189.74.96.11`

| Nima | Qiymat | Manba |
|---|---|---|
| DNS | `andozaai.uz`, `www` → `189.74.96.11`; NS Cloudflare (`maeve`, `dilbert`), **DNS only** (kulrang bulut) | `dig`, `docs/ops/2026-10-25-cloudflare-525-hosting.md` |
| Eski domen | `andoza.jumaniyozov.uz` — **Vercel DNS** da, shu IP'ga. Ilova ≤ 1.0.0+24 hali shu hostga murojaat qiladi | `docs/WEB_PROD_DEPLOY.md` §1, §4 |
| Proxy | tizim nginx + certbot (Let's Encrypt), bitta sertifikat `andoza.jumaniyozov.uz` nomi bilan, 3 ta nomni qoplaydi | `docs/WEB_PROD_DEPLOY.md` §4 |
| nginx fayli | `/etc/nginx/sites-available/andoza.jumaniyozov.uz` (`/api/`,`/media/` → `:8000`, `/` → `:5173`, 502 sahifasi, WebView `map`lari) | o'sha |
| Ilova | `/opt/andoza_ai`, `docker-compose.prod.yml` + `docker-compose.images.yml`, image'lar ghcr'dan | `deploy/remote-deploy.sh` |
| Deploy | GitHub Actions `deploy.yml`, secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PATH`, `DEPLOY_SSH_KEY`; repo var `VITE_API_URL` | `.github/workflows/deploy.yml` |
| Postgres | 16 (`postgres:16-alpine`), baza `uytamir`, **~12 MB** (2026-12-02) | `docs/ops/2026-12-02-kunlik-backup-reja.md` |
| Media | volume `andoza_ai_media_data`, **~693 MB** (GLB, thumbnail, oboi) | o'sha |
| Zaxira | systemd taymerlar `andoza-backup-{db,media,restoretest,fresh}`, `/etc/andoza-backup.env`, `/var/backups/andoza` | `deploy/backup/README.md` |
| SSH | Mac'da `~/.ssh/config` da yozuv **yo'q**; `known_hosts` da host bor, hujjatda `ssh root@189.74.96.11`. Ulanishni sinab ko'rishga ruxsat berilmadi — **kirish tasdiqlanmagan** | — |

### Ko'chiriladigan narsalar

| Narsa | Ko'chiriladimi | Qanday |
|---|---|---|
| Postgres `uytamir` | **ha** | `pg_dump -Fc` → `pg_restore` (12 MB, soniyalar). Migratsiyalar: yangi serverda bir xil image (bir xil commit) → `alembic upgrade head` hech narsa qilmaydi |
| Media volume | **ha** | oldindan `rsync`, freeze paytida yakuniy delta `rsync` (yoki `tar.zst`, 693 MB) |
| Redis | **yo'q** | faqat kesh (`materials:*`, 10 daq) + Celery broker. Freeze oldidan navbat bo'shatiladi (worker'lar ishini tugatadi), keyin bo'sh Redis bilan boshlanadi |
| `backend/.env` | **ha** (fayl butunligicha, qiymatlari o'qilmaydi) | `scp` eski → yangi, `chmod 600` |
| `.env` (compose yonida, bo'lsa) | ha | `GUEST_MODE_ENABLED`, `DEMO_STORES`, `POSTGRES_*` va h.k. |
| `secrets/firebase.json` | **ha** | push uchun; yo'q bo'lsa push o'chadi, xato bermaydi |
| `/etc/andoza-backup.env` | ha | Telegram bot tokeni, shifrlash paroli |
| systemd backup taymerlari | ha | `deploy/backup/README.md` dagi buyruqlar bilan qayta o'rnatiladi |
| nginx server bloki | ha | `docs/WEB_PROD_DEPLOY.md` §4 dagi blok, yangi serverda alohida fayl |
| TLS sertifikat | ha (yoki qayta olinadi) | §4 da ikki variant |
| cron | — | serverda cron yo'q; Celery `beat` bitta vazifa (04:00 `cleanup_stale_guests`) — konteyner bilan keladi |
| Webhook'lar | **yo'q** | backend'da Telegram/Eskiz webhook yo'q: Eskiz/Playmobile — chiquvchi so'rov, backup bot — faqat `sendMessage` |
| Mobil `API_URL` | **o'zgarmaydi** | `https://andozaai.uz/api/v1` (`release.yml`), domen orqali |

`backend/.env` dagi kalitlar nomlari (`.env.example` va `app/config.py` dan; qiymatlar o'qilmagan):
`DATABASE_URL`, `REDIS_URL`, `SECRET_KEY`, `GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS`,
`FIREBASE_CREDENTIALS_FILE`, `SMS_PROVIDER`, `SMS_SENDER_ID`, `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`,
`PLAYMOBILE_URL`, `PLAYMOBILE_LOGIN`, `PLAYMOBILE_PASSWORD`, `S3_BUCKET`, `S3_REGION`,
`S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_ENDPOINT_URL`, `PUBLIC_BASE_URL`, `SENTRY_DSN`,
`OPENAI_API_KEY`, `OPENAI_BASE_URL`, `GEMINI_API_KEY`, `TRIPO_API_KEY`, `MYARCHITECT_API_KEY`,
`CORS_ORIGINS_STR`, `GUEST_*`, `*_DAILY_LIMIT`, `ENVIRONMENT`, `API_DOCS_ENABLED`.
`DATABASE_URL` va `REDIS_URL` compose ichki nomlariga (`postgres`, `redis`) qaraydi — o'zgartirish shart emas.

### Yangi server — `88.198.10.236` (Hetzner, umumiy)

| Nima | Topilgan |
|---|---|
| OS / resurs | Ubuntu 24.04, i5-13500 (20 thread), 125 GB RAM (73 GB bo'sh), RAID1 NVMe |
| Disk | `/` 464 GB, **111 GB bo'sh (75%)**; `/var/lib/docker` shu diskda |
| 80/443 | **tizim nginx** (`systemctl is-active nginx` = active), certbot snap (`snap.certbot.renew.timer`), ~20 sayt `sites-enabled/` da, har biri o'z fayli + `managed by Certbot` — eski serverdagi bilan **bir xil sxema**. Caddy jarayoni (`abdulhaq`, `:80`) bor, lekin systemd `caddy` inactive — u konteyner/incus ichida ko'rinadi, host 80/443 ni nginx tutadi |
| Port to'qnashuvi | compose `8000` va `5173` ni ochadi — ikkalasi **bo'sh**. Postgres/Redis compose'da tashqariga ochilmaydi, host'dagi 5432–5438, 6379–6382 bilan to'qnashmaydi |
| Docker | 29.1.3, faol. `docker` guruhida faqat `deploy`. `andoza` **guruhda emas** (`docker.sock` ruxsat yo'q) |
| sudo | `andoza` sudo guruhida, lekin parol so'raydi — kiritilmadi |
| Firewall | `ufw` faol (qoidalarni sudo'siz ko'rib bo'lmadi). Diqqat: Docker'ning ochiq portlari ufw'ni chetlab o'tadi |
| Tarmoq | ghcr.io'ga 0.1 s; yangi serverdan eski serverning `:22` porti ochiq (to'g'ridan-to'g'ri `rsync` mumkin) |
| CPU | haqiqiy CPU (SSE4.2 bor) — eski VPS'dagi QEMU cheklovi bu yerda yo'q |

## 2. Yangi serverdagi joylashuv

- Yo'l: `/opt/andoza_ai` (eski bilan bir xil). Compose loyiha nomi papka nomidan olinadi →
  volume `andoza_ai_media_data`, konteyner `andoza_ai-postgres-1` — backup skriptlari default'lari
  o'zgarmaydi.
- Portlar faqat `127.0.0.1` ga: umumiy serverda `8000` ochiq bo'lsa, ufw'ni chetlab internetga
  chiqadi. Repo'ga kichik o'zgarish (alohida PR, egasi tasdiqlasa): `docker-compose.prod.yml` da
  `"127.0.0.1:8000:8000"` va `"127.0.0.1:5173:80"`. nginx `127.0.0.1` ga proxy qiladi, so'rov
  konteynerga Docker gateway'dan keladi — `FORWARDED_ALLOW_IPS=172.16.0.0/12` ishlayveradi
  (Docker pool'i boshqacha bo'lsa — `docker network inspect` bilan tekshiriladi, tekshirish uchun
  docker kirish kerak).
  **Tekshirildi (2026-12-03):** yangi serverda compose tarmog'i `192.168.48.0/20` — `172.16.0.0/12`
  ga kirmaydi, uvicorn nginx sarlavhalarini rad etib, hamma mijozni `192.168.48.1` deb ko'rardi
  (per-IP limitlar hammaga birga tushardi). Yechim: `/opt/andoza_ai/.env` (gitignored,
  `git reset` tegmaydi) ichida `FORWARDED_ALLOW_IPS=172.16.0.0/12,192.168.0.0/16`.
  Portlar loopback'da bo'lgani uchun soxta sarlavha xavfi yo'q.
- nginx: yangi fayl `/etc/nginx/sites-available/andozaai.uz` (§4 dagi blok, `root
  /opt/andoza_ai/deploy/errors` bilan), `sites-enabled/` ga symlink. Boshqa saytlarning fayllariga
  va `default` ga tegilmaydi. `nginx -t` o'tmasa reload qilinmaydi — boshqa saytlar to'xtamaydi.
- Deploy foydalanuvchisi: ikki variant (savol §8):
  - **A (tavsiya):** `andoza` ni `docker` guruhiga qo'shish (`sudo usermod -aG docker andoza`) va
    alohida deploy kaliti. Diqqat: `docker` guruhi amalda root huquqi — server egasi (umumiy
    server) rozi bo'lishi kerak.
  - B: mavjud `deploy` foydalanuvchisi — boshqa loyihalar bilan aralashadi, tavsiya etilmaydi.
- Disk: image'lar (backend 1–2 GB × 4 tag + frontend) + media ~1 GB + backup'lar → **~15 GB**.
  111 GB bo'sh — yetadi, lekin disk umumiy va 75% band; `KEEP_IMAGES=4` qoladi.

## 3. Qadamma-qadam reja

Belgilar: **[E]** — egasi o'zi bajaradi (sudo parol, DNS, GitHub secrets), **[C]** — Claude
sessiya egasining ruxsati bilan, **[E+C]** — birga.

### 0-bosqich. Tayyorlash (sayt ishlab turadi, ~1 soat, downtime yo'q)

1. **[E]** Eski serverga kirishni berish: Mac'dagi kalit bilan `root@189.74.96.11` (yoki kim
   bo'lsa) — `~/.ssh/config` ga `Host andoza-old` yozuvi.
2. **[E]** Yangi serverda sudo bilan:
   `sudo usermod -aG docker andoza`, `sudo install -d -o andoza -g andoza /opt/andoza_ai`,
   `sudo install -d -m 700 -o andoza /var/backups/andoza`.
3. **[E]** Cloudflare'da `andozaai.uz` va `www` yozuvlarining TTL'ini **60 s** ga tushirish;
   Vercel'da `andoza.jumaniyozov.uz` TTL'ini ham (kamida 1 kun oldin — eski TTL tugashi uchun).
4. **[C]** `/opt/andoza_ai` ga repo'ni `git clone`, `master` ning joriy commit'iga.
5. **[C]** Eski serverdan fayllarni ko'chirish (qiymatlar ko'rilmaydi, faqat `scp`/`rsync`):
   `backend/.env`, compose yonidagi `.env` (bo'lsa), `secrets/firebase.json`,
   `/etc/andoza-backup.env` (bu sudo bilan — **[E]**).
6. **[C]** ghcr'ga kirish (bir martalik, egasi `read:packages` token beradi yoki GitHub
   workflow'ni qo'lda ishga tushiradi) va image'larni oldindan `pull` qilish.
7. **[C]** Media'ning birinchi nusxasi: eski volume'dan yangi serverdagi `andoza_ai_media_data`
   ga `rsync` (693 MB).
8. **[C]** Sinov: yangi serverda stack'ni ko'tarish, eski bazaning **sinov dump'i** bilan.
   Tekshirish `curl --resolve andozaai.uz:443:88.198.10.236` orqali (sertifikat bo'lsa) yoki
   `http://127.0.0.1:8000/api/v1/furniture`. Sinovdan keyin `worker`, `styles-worker`,
   `converter`, `beat` **to'xtatiladi** — ikki server bir vaqtda pullik AI/push vazifalarini
   bajarmasligi va eski server o'rniga SMS/push yubormasligi uchun.
9. **[E+C]** TLS: variant tanlanadi (§4).
10. **[E+C]** nginx blokini qo'yish, `nginx -t`, `systemctl reload nginx`.

### 1-bosqich. Write freeze va yakuniy sinxron (~10–15 daq)

1. **[C]** Navbatni bo'shatish: eski serverda `worker`/`styles-worker`/`converter` loglarida
   ish tugaganini kutish (`stop_grace_period` 300 s), `beat` ni to'xtatish.
2. **[C]** Eski serverda yozuvni to'xtatish: `api`, `worker`lar, `frontend` to'xtatiladi; eski
   nginx `andoza-502.html` sahifasini ko'rsatadi (u o'zi qayta urinadi). Postgres ishlab turadi.
3. **[C]** Yakuniy `pg_dump -Fc` (eski) → `pg_restore --clean` (yangi), `pg_restore --list` va
   `rooms`/`users`/`furniture` sonlarini solishtirish (`restore-test.sh` mantiqi).
4. **[C]** Yakuniy media `rsync --delete` (faqat o'zgargan fayllar, soniyalar).
5. **[C]** Yangi serverda butun stack `up -d --no-build`, seed'lar (`remote-deploy.sh`
   bilan bir xil).
6. **[C]** Eski nginx'ni yangi serverga yo'naltirish: eski blokdagi `proxy_pass` lar
   `https://88.198.10.236` ga (`proxy_set_header Host $host`, `proxy_ssl_server_name on`).
   Shunda DNS'i hali eskiga qarayotgan mijozlar ham **yangi** bazaga yozadi — ikki baza
   ajralib ketmaydi.

### 2-bosqich. DNS almashtirish (~5 daq + tarqalish)

1. **[E]** Cloudflare: `andozaai.uz` va `www` A yozuvi → `88.198.10.236`, **DNS only**
   (kulrang) qoladi.
2. **[E]** Vercel: `andoza.jumaniyozov.uz` A → `88.198.10.236` (ilova ≤ 1.0.0+24 uchun).
3. TTL 60 s bo'lgani uchun ko'pchilik 1–5 daqiqada yangi serverga o'tadi; qolganlar 6-qadam
   tufayli baribir yangi serverga yetadi.

### 3-bosqich. Tekshirish (~15 daq)

- `docs/WEB_PROD_DEPLOY.md` §6 dagi `curl`lar (200, http→https, eski domen 301, WebView 200,
  bundle'da `http://` yo'q).
- `curl -s https://andozaai.uz/api/v1/furniture | grep -o 'http://[^"]*'` — bo'sh.
- Login: SMS OTP (Eskiz/Playmobile), Google, Apple; mehmon rejimi (`POST /auth/guest`).
- Studio WebView: telefonda (Android + iOS) xona ochish, mebel GLB yuklanishi.
- Push: Firebase sinov xabari.
- Celery: bitta pullik bo'lmagan vazifa (masalan thumbnail) o'tishi; `beat` ishlayapti.
- Backup: `db-backup.sh`, `restore-test.sh`, `check-fresh.sh` qo'lda, keyin taymerlar
  (`deploy/backup/README.md`), Telegram bot xabari keldi.
- Sentry'da yangi xato yo'q.

### 4-bosqich. Deploy'ni yangi serverga o'tkazish

1. **[E]** GitHub secrets: `DEPLOY_HOST=88.198.10.236`, `DEPLOY_USER=andoza`,
   `DEPLOY_PATH=/opt/andoza_ai`, `DEPLOY_SSH_KEY` — yangi kalit (uning public qismi yangi
   serverdagi `andoza` `authorized_keys` ida).
2. **[C]** `workflow_dispatch` bilan bir deploy, natijasini tekshirish.
3. **Shu paytgacha master'ga merge to'xtatiladi** (deploy eski serverga ketmasligi uchun).

### 5-bosqich. Eski serverni o'chirish (kamida 7 kun keyin)

- 7 kun eski server **faqat proxy** rejimida (1-bosqich 6-qadam) va o'chiq konteynerlar bilan
  turadi; oxirgi dump va media arxivi saqlanadi.
- Keyin egasi o'chiradi. Undan oldin eski serverdagi oxirgi `/var/backups/andoza` yangi
  serverga yoki Mac'ga nusxalanadi.

## 4. TLS variantlari

| Variant | Qanday | + | − |
|---|---|---|---|
| **A (tavsiya): eski sertifikatni ko'chirish** | eski `/etc/letsencrypt/{live,archive,renewal}/andoza.jumaniyozov.uz` → yangi serverga (sudo, **[E]**), nginx bloki shu yo'llarga | DNS almashguncha HTTPS tayyor, `--resolve` bilan to'liq sinov | `renewal/*.conf` dagi authenticator yangi serverga mos bo'lishi kerak; DNS o'tgach `certbot renew --dry-run` |
| B: DNS'dan keyin `certbot --nginx` | DNS almashgach HTTP-01 bilan yangi sertifikat | oddiy | DNS'dan keyin 1–2 daqiqa HTTPS yo'q; Let's Encrypt xatosi bo'lsa sayt ishlamaydi |
| C: DNS-01 (Cloudflare API token) | oldindan sertifikat | toza | Cloudflare token kerak; `andoza.jumaniyozov.uz` Vercel'da — u uchun ishlamaydi |

## 5. Kutilgan to'xtash vaqti

| Bosqich | Davomiyligi | Foydalanuvchi nimani ko'radi |
|---|---|---|
| Tayyorlash | ~1 soat | hech narsa |
| Write freeze → yangi stack | **10–15 daq** | 502 sahifasi (o'zi qayta urinadi); ilova xato ko'rsatadi |
| DNS tarqalishi | 1–5 daq | hech narsa (eski server proxy qiladi) |
| **Jami** | **~15 daqiqa** | kechasi (masalan 02:00–03:00 Toshkent, 03:30 dagi backup'dan oldin) |

Ma'lumot kichik (12 MB baza, 693 MB media) — vaqtning asosiy qismi navbatni kutish va tekshirish.

## 6. Orqaga qaytish rejasi

- **DNS'dan oldin** biror narsa buzilsa: eski serverda `docker compose up -d` — 1 daqiqada
  qaytadi (baza o'zgarmagan, faqat to'xtatilgan edi).
- **DNS'dan keyin, 1 soat ichida**: Cloudflare/Vercel A yozuvini `189.74.96.11` ga qaytarish
  (TTL 60 s), eski nginx'dagi proxy'ni olib tashlash. Yangi serverga yozilgan ma'lumot
  (yangi foydalanuvchi, xona) bo'lsa — yangi serverdan `pg_dump` → eski serverga `pg_restore`
  va media `rsync` teskari yo'nalishda, keyin eski stack'ni yoqish.
- Eski server 7 kun o'chirilmaydi — shu muddat ichida orqaga qaytish mumkin.
- GitHub secrets eski qiymatlari egasida saqlanadi (yoki yozib qo'yiladi).

## 7. Xavflar

| Xavf | Ehtimol | Choralar |
|---|---|---|
| Umumiy server: boshqa saytning nginx'ini buzish | o'rta | alohida fayl, `nginx -t` dan keyingina reload, boshqa fayllarga tegmaslik |
| `docker` guruhi = root huquqi umumiy serverda | — | server egasi rozi bo'lishi kerak; yo'q bo'lsa rootless Docker yoki alohida VM/incus konteyner |
| Docker ochiq portlari ufw'ni chetlab o'tadi | yuqori (hozirgi compose bilan) | portlarni `127.0.0.1` ga bog'lash (alohida PR) |
| Ikki server bir vaqtda worker ishlatishi (ikki marta push/SMS/pullik AI) | o'rta | sinovdan keyin yangi serverda worker/beat to'xtatiladi, freeze'da eskisida to'xtatiladi |
| `andoza.jumaniyozov.uz` unutilishi (Vercel DNS) | o'rta | 2-bosqich 2-qadam; ilova ≤ 1.0.0+24 Studio'si shunga bog'liq |
| SMS provayderda IP whitelist (Playmobile odatda IP bo'yicha ruxsat beradi) | noma'lum | qaysi `SMS_PROVIDER` faolligini egasi aytadi; Playmobile bo'lsa yangi IP'ni oldindan whitelist'ga qo'shtirish |
| Boshqa tashqi xizmatlarda IP cheklovi (MyArchitect, S3, Firebase) | past | egasi biladimi — savol |
| Disk 75% band, boshqa foydalanuvchilar to'ldirishi | o'rta | `KEEP_IMAGES=4`, `check-fresh` taymeri, disk ogohlantirishi qo'shish (keyingi ish) |
| Postgres versiyasi | past | ikkala tomonda `postgres:16-alpine` |
| Celery `beat` ikki marta ishlashi | past | eski `beat` freeze boshida to'xtatiladi |
| Sertifikat ko'chishida renewal buzilishi | past | DNS'dan keyin `certbot renew --dry-run` |
| `S3_*` sozlangan bo'lsa media S3'da | past | media 693 MB volume'da — lokal saqlash ko'rinadi; egasi tasdiqlaydi |

## 8. Egasiga savollar

1. Qancha to'xtash vaqti qabul qilinadi? (Reja: ~15 daqiqa, kechasi.) Qaysi kun/soat?
2. Cloudflare (`andozaai.uz`) va Vercel (`jumaniyozov.uz`) hisoblariga siz kirasizmi? DNS'ni
   o'zingiz o'zgartirasizmi?
3. Eski serverga (`189.74.96.11`) qaysi foydalanuvchi va kalit bilan kiriladi? Sessiyaga kirishni
   berasizmi?
4. Yangi server umumiy: `andoza` ni `docker` guruhiga qo'shishga server egasi (`abdulhaq`?)
   rozimi? Yo'q bo'lsa, rootless Docker yoki alohida incus konteyner ma'qulmi?
5. TLS: eski sertifikatni ko'chiramizmi (A) yoki DNS'dan keyin yangisini olamizmi (B)?
6. Qaysi SMS provayder faol — Eskiz yoki Playmobile? Playmobile bo'lsa, IP whitelist bormi?
7. Boshqa xizmatlarda server IP'si ro'yxatga olinganmi (to'lov, MyArchitect, S3 bucket policy)?
8. Eski server qachon o'chiriladi? (Taklif: ko'chishdan kamida 7 kun keyin.) Uning to'lov
   muddati qachon tugaydi?
9. Ko'chish kunigacha master'ga merge to'xtatilishi mumkinmi (deploy eski serverga ketmasligi
   uchun)?
10. Portlarni `127.0.0.1` ga bog'lash uchun `docker-compose.prod.yml` ga alohida PR ochaylikmi?

## 9. Bajarildi (2026-12-03)

Egasi 0- va 1-bosqichni shu kuni tasdiqladi («hozir, kunduzi»). Kunduzi bajarildi.

| Vaqt (Toshkent) | Nima |
|---|---|
| ~12:10 | 0-bosqich: `/opt/andoza_ai` clone, `backend/.env` va `/etc/andoza-backup.env` serverdan serverga (sha256 mos, qiymatlar o'qilmagan), image pull (12 s), media 1388 fayl / ~737 MB (128 s), sinov dump bilan stack |
| ~12:25 | E2 (egasi): eski sertifikat va nginx fayli yangi serverga; `--resolve` bilan HTTPS to'liq sinovdan o'tdi |
| 12:41:43 | 1-bosqich: eski serverda worker/beat, keyin api/frontend to'xtatildi (navbat bo'sh edi) |
| ~12:42 | yakuniy `pg_dump` → `pg_restore`: 35 jadvalning hammasida son'lar bir xil; media delta 0 fayl, fayl ro'yxatlari md5 mos |
| ~12:43 | yangi stack to'liq, 5 seed rc=0; eski nginx `proxy_pass https://88.198.10.236` (asl fayl: `/root/andoza.jumaniyozov.uz.nginx.bak-20261203`) |
| 12:43:40 | sayt yana ishladi — **downtime ~2 daqiqa** |
| ~12:55 | DNS (orkestrator, egasining brauzeri): Cloudflare `andozaai.uz` A → 88.198.10.236 (DNS only), Vercel `andoza.jumaniyozov.uz` → yangi IP; E3 (egasi): backup taymerlari, eski serverdagi taymerlar o'chirildi |
| ~13:11 | egasining qarori: eski `andoza.jumaniyozov.uz` olib tashlandi — yangi sertifikat `andozaai.uz` (SAN andozaai.uz, www; 2027-03-03 gacha), nginx fayli `/etc/nginx/sites-available/andozaai.uz`, eski sertifikat `certbot delete`, `renew --dry-run` o'tdi; Vercel yozuvi o'chirildi. Ilova ≤ 1.0.0+24 endi ishlamaydi |
| 13:24 | E4 (egasi): yangi deploy kaliti, `DEPLOY_HOST=88.198.10.236`, `DEPLOY_USER=andoza`, `DEPLOY_PATH=/opt/andoza_ai`; `workflow_dispatch` 47065980365 ✅ (pre-deploy dump, pull, 5 seed OK) |

Rejadan farqlar va topilmalar:
- **Docker pool 192.168.0.0/16.** Yangi serverda compose tarmog'i `192.168.48.0/20`; `FORWARDED_ALLOW_IPS`
  default'i (`172.16.0.0/12`) bilan hamma mijoz bitta IP bo'lib ko'rinardi. `/opt/andoza_ai/.env`:
  `FORWARDED_ALLOW_IPS=172.16.0.0/12,192.168.0.0/16`.
- **Portlar loopback'da** — #465 (merge qilingan). Birinchi sinov ishga tushirishida (checkout #465 dan
  oldingi commit'da edi) 8000/5173 ~1 daqiqa `0.0.0.0` da ochiq turdi, darhol yopildi.
- **`ipv6only=on`** eski nginx faylidan olib tashlandi: umumiy serverda `[::]:443` boshqa saytlarda ham bor.
- Eski serverda compose `.env` yo'q, `secrets/` bo'sh edi (push o'shanda ham o'chiq) — ko'chiriladigani yo'q.
- `backend/.env` da S3 kaliti bor: media'ning bir qismi S3'da bo'lishi mumkin (server'dan mustaqil).
- Vaqtinchalik fayllar (`/tmp/andoza-mig`: dump'lar, sertifikat arxivi) yangi serverdan o'chirildi.

Yakuniy tekshiruv (13:30): 8 konteyner running (6d4ca18e), worker/styles-worker/converter «ready»,
beat ishlayapti, api logida 30 daqiqada 5xx/traceback 0, `https://andozaai.uz` 200 (88.198.10.236),
backup taymerlari 4 ta, disk 117 GB bo'sh.

Qolgan ishlar:
- Eski server `189.74.96.11` (yoshlar va vimeworld ham shu yerda — o'chirish emas, faqat Andoza):
  7 kundan keyin (2026-12-10 dan) Andoza'ning postgres/redis konteynerlari, nginx fayli va
  volume'larini egasining ruxsati bilan olib tashlash; undan oldin oxirgi `/var/backups/andoza` nusxasi.
- `docs/WEB_PROD_DEPLOY.md` va boshqa hujjatlar — #466 (merge E4'dan keyin mumkin).
- `docker-compose.prod.yml` dagi `converter` izohi eski VPS'ning QEMU CPU'si haqida — endi eskirgan.
