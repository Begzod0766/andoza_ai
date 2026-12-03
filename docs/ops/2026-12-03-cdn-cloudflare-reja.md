# andozaai.uz tezligi, 2-bosqich: Cloudflare CDN — reja

Sana: 2026-12-03. Holat: **faqat reja**. Cloudflare'da proxy yoqilmagan, serverga tegilmagan.
Egasining so'zi (orkestrator orqali): «ha, reja tayyorlat».

Oldingi bosqich (bajarilgan): nginx gzip, `/media` immutable kesh, `/media/scans/` no-cache, to'g'ri
MIME (#467). Hozir: `andozaai.uz` A → `88.198.10.236` (Hetzner, Germaniya), `www` CNAME →
`andozaai.uz`, ikkalasi **DNS only**. Eski 525 tarixi: `docs/ops/2026-10-25-cloudflare-525-hosting.md`.

## 0. Avval o'lchov — CDN qancha yutuq beradi (2026-12-03, egasining Mac'i, O'zbekiston)

| O'lchov | Natija |
|---|---|
| Mac → Cloudflare, `cdn-cgi/trace` | **`colo=ARN` (Stokgolm)**, `loc=UZ` |
| ping Mac → Cloudflare (1.1.1.1) | **~94 ms** |
| ping Mac → Hetzner (88.198.10.236) | **~112 ms** |
| `https://andozaai.uz/` hozir (origin) | connect 0.12 s, TLS 0.24 s, TTFB ~0.47 s |
| `https://www.cloudflare.com/cdn-cgi/trace` (edge) | connect 0.10 s, TLS 0.21 s, TTFB ~0.30 s |
| Hetzner → Cloudflare | `colo=FRA`, 0.03 s, ulanish muammosiz |

Xulosa:
- Cloudflare'ning Toshkentda POP'i bor, lekin bu provayder (egasining uy interneti) trafigini
  **Stokgolmga** yuboradi. Free plan'da qaysi POP ishlatilishini Cloudflare emas, provayderning
  peering'i hal qiladi. Edge'gacha RTT origin'gacha bo'lganidan atigi ~18 ms kam.
- **Keshlangan fayllar** (JS, CSS, GLB, rasm): har so'rovda ~20 ms, TLS ulanishida ~40–80 ms tejaladi.
  1-bosqichdan keyin bu fayllar brauzerda bir yil turadi, ya'ni yutuq faqat **birinchi** ochilishda.
- **Keshlanmaydigan so'rovlar** (API, HTML) yo'li uzayadi: mijoz → ARN → FRA → Hetzner. TTFB
  ~10–30 ms **oshishi** mumkin.
- Demak, bu provayder uchun CDN'dan tezlik yutug'i kam. Qaror qilishdan oldin asosiy foydalanuvchilar
  tarmog'ida o'lchash kerak: Uzmobile, Beeline, Ucell, Mobiuz, UzOnline, TPS. Har birida telefondan
  ochiladi: `https://www.cloudflare.com/cdn-cgi/trace` → `colo=` qiymati (TAS = Toshkent,
  ARN/FRA/WAW/IST = uzoq). Agar asosiy mobil operatorlar `TAS` ga tushsa, yutuq katta bo'ladi:
  keshlangan fayllar uchun RTT ~10–20 ms bo'ladi, hozir 112 ms.
- CDN'ning tezlikdan boshqa foydalari: DDoS himoyasi, origin IP'si yashirinadi, Brotli siqish, HTTP/3.

**Tavsiya:** avval §0 o'lchovini kamida 3 ta mobil operatorda qilish. Agar `TAS` chiqmasa, CDN'ni
tezlik uchun yoqmaslik. Faqat himoya kerak bo'lsa yoqiladi.

## 1. Proxy va SSL

- **SSL/TLS rejimi: Full (strict).** Origin'dagi Let's Encrypt sertifikati (`andozaai.uz`, SAN:
  andozaai.uz, www.andozaai.uz, 2027-03-03 gacha) ommaviy ishonchli, shuning uchun strict tekshiruvdan o'tadi.
- **Cloudflare Origin CA kerak emas va tavsiya etilmaydi:** u brauzerlar uchun ishonchli emas.
  Bulut kulrangga qaytarilsa (orqaga qaytish rejasi), sayt darhol sertifikat xatosi beradi. LE bilan
  esa qaytish 1 daqiqada, xavfsiz ishlaydi.
- **LE yangilanishi (HTTP-01) proxy orqali.** Full rejimda Cloudflare origin'ga mijoz kelgan sxema bilan
  ulanadi: http so'rovi → origin :80. certbot nginx plugin'i challenge'ni :80 blokiga qo'yadi, demak
  ishlaydi. Shart: **Cloudflare'dagi «Always Use HTTPS» o'chiq qolsin.** Origin nginx o'zi 80 → 443 ga
  yo'naltiradi. Yoqilsa, edge challenge'ni https'ga burib yuboradi va yangilanish yiqiladi. Proxy
  yoqilgandan keyin darhol `sudo certbot renew --dry-run --cert-name andozaai.uz`.
- **Edge sertifikati:** Cloudflare Universal SSL (bepul, avtomatik). U andozaai.uz va `*.andozaai.uz`
  ni qoplaydi. Proxy yoqishdan oldin SSL/TLS → Edge Certificates'da holati «Active» bo'lishi kerak.
- **525/526 xavfi.** 2026-10 dagi 525 sababi eski VPS provayderi tarmog'i edi: Cloudflare
  diapazonlariga javoblar yetib bormagan (SYN-RECV). Hetzner'dan Cloudflare'ga ulanish tekshirildi
  (yuqorida, FRA, 0.03 s). Shunda ham kirish yo'nalishi (Cloudflare → origin :443) faqat proxy
  yoqilgandagina ko'rinadi. Shuning uchun §6 da avval **faqat `www`** yoqiladi.
  - 525 = TLS handshake yiqildi (tarmoq/MTU yoki SNI). 526 = sertifikat noto'g'ri. LE bilan 526
    bo'lmasligi kerak.
  - Tekshiruv: `curl -sI https://www.andozaai.uz/` → `server: cloudflare`, `cf-ray`, 200.
- **Minimum TLS:** 1.2. **HTTP/3:** yoqish mumkin. **0-RTT:** o'chiq (POST takrorlanishi xavfi).

## 2. Haqiqiy mijoz IP'si (per-IP limitlar uchun shart)

Proxy yoqilganda nginx barcha so'rovni Cloudflare IP'laridan oladi. Hech narsa qilinmasa, mehmon va
OTP per-IP limitlari (`GUEST_IP_RATE_LIMIT`, `otp_ip_rate:*`) bir nechta Cloudflare IP'iga yig'iladi:
bir foydalanuvchi hammani bloklab qo'yadi. Shuning uchun quyidagi blok proxy yoqilishidan **OLDIN**
qo'yiladi. U DNS-only rejimida ham zararsiz:

`/etc/nginx/sites-available/andozaai.uz`, `server { … }` ichida (faqat shu sayt):

```nginx
    # Cloudflare -> real client IP. Trusted ONLY from Cloudflare's ranges
    # (https://www.cloudflare.com/ips-v4 , /ips-v6 — re-check before applying).
    set_real_ip_from 173.245.48.0/20;
    set_real_ip_from 103.21.244.0/22;
    set_real_ip_from 103.22.200.0/22;
    set_real_ip_from 103.31.4.0/22;
    set_real_ip_from 141.101.64.0/18;
    set_real_ip_from 108.162.192.0/18;
    set_real_ip_from 190.93.240.0/20;
    set_real_ip_from 188.114.96.0/20;
    set_real_ip_from 197.234.240.0/22;
    set_real_ip_from 198.41.128.0/17;
    set_real_ip_from 162.158.0.0/15;
    set_real_ip_from 104.16.0.0/13;
    set_real_ip_from 104.24.0.0/14;
    set_real_ip_from 172.64.0.0/13;
    set_real_ip_from 131.0.72.0/22;
    set_real_ip_from 2400:cb00::/32;
    set_real_ip_from 2606:4700::/32;
    set_real_ip_from 2803:f800::/32;
    set_real_ip_from 2405:b500::/32;
    set_real_ip_from 2405:8100::/32;
    set_real_ip_from 2a06:98c0::/29;
    set_real_ip_from 2c0f:f248::/32;
    real_ip_header CF-Connecting-IP;
```

va `/api/` hamda `/` location'larida:
`proxy_set_header X-Forwarded-For $remote_addr;` (`$proxy_add_x_forwarded_for` o'rniga).
Shunda backend'ga mijoz yuborgan soxta `X-Forwarded-For` zanjiri yetib bormaydi, faqat bitta haqiqiy
IP boradi.

- `CF-Connecting-IP` faqat Cloudflare diapazonidan kelgan so'rovda hisobga olinadi. Kim to'g'ridan-to'g'ri
  origin'ga kelib bu sarlavhani yuborsa, nginx uni e'tiborsiz qoldiradi.
- uvicorn tomonida o'zgarish yo'q: `FORWARDED_ALLOW_IPS=172.16.0.0/12,192.168.0.0/16` (Docker
  gateway) qoladi, `TRUST_PROXY_HEADERS=false` qoladi.
- Tekshiruv: proxy yoqilgach `docker logs andoza_ai-api-1` da Cloudflare IP'lari (104.x, 172.64.x)
  emas, mijoz IP'lari ko'rinishi kerak. Mehmon login bir necha qurilmadan ishlashi kerak.

**Origin'ni faqat Cloudflare'ga ochish.** Server umumiy, shuning uchun `ufw` da 443 ni cheklab
bo'lmaydi: boshqa saytlar ham yopilib qoladi. Hetzner firewall ham butun serverga ta'sir qiladi.
Faqat shu sayt uchun nginx'da qilish mumkin:
`geo $realip_remote_addr $andoza_from_cf { default 0; <yuqoridagi diapazonlar> 1; }` va server
blokida `if ($andoza_from_cf = 0) { return 444; }`. Lekin u kulrang bulutga qaytishni buzadi:
qaytishda bu blokni ham olib tashlash kerak bo'ladi. **Tavsiya:** birinchi 2 hafta qo'ymaslik,
barqarorlik ko'rilgach alohida qaror qilish. Qo'yilsa ham, qaytish tartibiga «avval shu blokni
o'chir» qadami yoziladi.

## 3. Kesh qoidalari (Cache Rules, Free plan'da 10 tagacha)

Cloudflare standart holatda kengaytma bo'yicha keshlaydi: js, css, jpg, png, webp, svg va h.k.
**.glb ro'yxatda yo'q.** HTML va JSON keshlanmaydi. Origin'ning `Cache-Control` sarlavhalari
(1-bosqich) to'g'ri, shuning uchun qoidalar «origin'ga ishon» tamoyilida:

| # | Qoida (URI path) | Amal |
|---|---|---|
| 1 | starts with `/api/` | **Bypass cache** |
| 2 | starts with `/media/scans/` | **Bypass cache** (qayta yoziladi, origin `no-cache`) |
| 3 | starts with `/media/` | Eligible for cache; Edge TTL: **use origin Cache-Control** (1 yil, immutable); Browser TTL: respect origin |
| 4 | starts with `/assets/` | Eligible for cache; Edge TTL: use origin (immutable) |
| — | HTML (`/`, `/studio/...`) | qoida yo'q: standart bo'yicha keshlanmaydi, origin `no-cache` |

- **Tiered Cache** (bepul, Smart Tiered Caching): yoqish. Edge keshda bo'lmasa, avval yaqin yuqori
  bo'g'inga, keyin FRA orqali origin'ga boradi.
- **CORS va kesh.** `/media` javoblarida `Vary: Origin` bor (Starlette CORS). Cloudflare `Vary: Origin`
  bo'yicha alohida nusxa saqlamaydi: birinchi so'rovchining `Access-Control-Allow-Origin` sarlavhasi
  keyingilarga ham ketadi. Hozir GLB'ni Studio o'z domenidan (same-origin) yuklaydi, Flutter ilova
  esa CORS ishlatmaydi. Shuning uchun amalda muammo yo'q. Proxy yoqilgach tekshiriladi: GLB'ni
  `Origin: https://andozaai.uz` bilan va Origin'siz so'rash, ikkalasida ham 200. Kelajakda boshqa
  domendan (masalan, hamkor sayti) media yuklansa, `/media` uchun CORS'ni `*` qilish yoki qoida 3 ga
  «Cache key: include Origin» qo'shish kerak bo'ladi.
- **Studio WebView / mobil ilova:** HTML keshlanmagani uchun yangi deploy darhol ko'rinadi. Assets
  nomlari hash'li, shuning uchun eski nusxa xavfi yo'q. API keshlanmaydi: login, cookie va
  `/auth/refresh` o'zgarmaydi. Cookie'lar `andozaai.uz` da qoladi, Cloudflare ularni o'zgartirmaydi.
- **Purge:** deploy'dan keyin purge shart emas (assets hash'li, media uuid). Faqat qo'lda almashtirilgan
  fayl bo'lsa, Cloudflare → Caching → Purge by URL.
- **Auto Minify / Rocket Loader:** O'CHIQ (JS bundle'ni buzishi mumkin). **Brotli:** yoqiq (standart).

## 4. Cheklovlar va xavflar

| Cheklov (Free plan) | Bizdagi holat | Xulosa |
|---|---|---|
| So'rov tanasi ≤ **100 MB** | nginx `client_max_body_size 60M`, API: USDZ/GLB 50 MB, `user_models` 100 MB (lekin nginx baribir 60 MB'da kesadi) | Hozir ta'sir yo'q. `user_models` 100 MB va nginx 60 MB o'rtasidagi nomuvofiqlik alohida ish |
| Origin javob kutish **100 s** (keyin 524) | `POST /rooms/{id}/ai-design`, `/ai-design/image`, `/ai-design/pin`, `/smeta/ask` so'rov ichida LLM chaqiradi (OpenAI klient timeout **120 s**, ai_designer 60 s) | **Xavf:** 100 s dan uzun AI dizayn 524 beradi. Choralar: (a) bu endpoint'lar loglarida haqiqiy davomiylikni o'lchash; (b) uzunlarini Celery + polling'ga o'tkazish (render va model-from-photo shunday ishlaydi); (c) yoki `/api/v1/rooms/*/ai-design*` uchun proxy'ni chetlab o'tish imkoni yo'q (bitta domen), shuning uchun (b) |
| SSE (`text/event-stream`) | `POST /rooms/{id}/ai-build` stream, `X-Accel-Buffering: no` | Cloudflare SSE'ni o'tkazadi; 100 s cheklovi birinchi baytgacha. Stream LLM javobini kutishdan oldin biror bayt yubormasa, xavf bor. Proxy yoqilgach ai-build sinab ko'riladi |
| WebSocket | backend'da yo'q | ta'sir yo'q (Free plan WebSocket'ni qo'llaydi) |
| Bot himoyasi | Flutter ilova (Dio) va WebView API'ni chaqiradi | **Bot Fight Mode O'CHIQ**, Security Level «Medium» yoki past, «I'm Under Attack» yo'q, Browser Integrity Check API'ga ta'sir qilsa o'chiriladi. Aks holda mobil ilova JS challenge'ni o'tolmaydi va hammasi 403 bo'ladi |
| Rate limiting / WAF | Free managed rules minimal | standart qoladi |
| Server-Timing / IP | origin IP yashirinadi, lekin eski DNS tarixida bor | himoya faqat qisman |

## 5. O'lchash (yoqishdan oldin va keyin)

Har operatorda (Wi-Fi o'chirilgan telefon, yoki o'sha tarmoqdagi kompyuter):
1. `https://www.cloudflare.com/cdn-cgi/trace` → `colo=`.
2. Proxy yoqilgach `https://andozaai.uz/cdn-cgi/trace` → `colo=`, `curl -sI` da `cf-cache-status`.
3. `curl -s -o /dev/null -w "%{time_connect} %{time_appconnect} %{time_starttransfer} %{time_total}\n"`
   bilan: `/` (HTML), `/api/v1/furniture`, bitta `.opt.glb` (ikkinchi so'rov `cf-cache-status: HIT`
   bo'lishi kerak), `/assets/index-*.js`. Har biri 5 marta, mediana olinadi.
4. Brauzerda DevTools → Network, kesh o'chirilgan holda: Studio'ni birinchi ochish (to'liq yuklanish vaqti).
Natijalar shu hujjatga jadval qilib qo'shiladi. Yutuq ko'rinmasa, §6 dagi qaytish qilinadi.

## 6. Bosqichma-bosqich yoqish va orqaga qaytish

| Qadam | Kim | Nima | Tekshiruv |
|---|---|---|---|
| 0 | E+C | §0 o'lchovi 3+ operatorda; yoqish yoki yoqmaslik qarori | `colo=` jadvali |
| 1 | C (fayl), E (sudo) | §2 real_ip bloki va `X-Forwarded-For $remote_addr` → `nginx -t` → reload | logda IP'lar o'zgarmagan (hali DNS only) |
| 2 | E | Cloudflare: SSL **Full (strict)**, Always Use HTTPS **o'chiq**, Bot Fight Mode **o'chiq**, Auto Minify/Rocket Loader **o'chiq**, Tiered Cache yoqiq, Cache Rules §3 (1–4). Edge Certificate «Active» | dashboard |
| 3 | E | **Faqat `www`** bulutini to'q sariq qilish | `curl -sI https://www.andozaai.uz/` → `server: cloudflare`, 301/200; 525/526 yo'q; 10 daqiqa kuzatish |
| 4 | E | `andozaai.uz` (apex) bulutini to'q sariq qilish | §5 dagi o'lchovlar; `cf-cache-status` HIT (glb, js), BYPASS/DYNAMIC (api) |
| 5 | C | api logida mijoz IP'lari; mehmon login 2 qurilmadan; telefonda Android + iOS ilova: login (SMS OTP), katalog, Studio, GLB, AI dizayn, ai-build stream; 5xx/524 yo'q | log, telefon |
| 6 | E | `sudo certbot renew --dry-run --cert-name andozaai.uz` | «succeeded» |
| 7 | C | 24 soat: Cloudflare Analytics (524/525 soni), api logi | — |

**Orqaga qaytish (1 daqiqa):** Cloudflare → DNS → `andozaai.uz` va `www` bulutini **kulrang**
(DNS only) qilish. TTL Auto (proxy'da 300 s), lekin proxy IP'laridan origin IP'ga o'tish odatda
1–5 daqiqa. Origin'da hech narsa o'zgartirish shart emas: real_ip bloki DNS-only rejimida zararsiz,
LE sertifikati brauzer uchun ishonchli. Agar §2 dagi origin lockdown (`geo … return 444`)
qo'yilgan bo'lsa, **avval uni olib tashlash** kerak, keyin bulutni kulrang qilish.

## 7. Kim nima qiladi

| Egasi (E) | Claude (C) |
|---|---|
| Cloudflare dashboard: SSL rejimi, bulutlar, Cache Rules, Bot Fight Mode va boshqa sozlamalar (yoki brauzerni orkestratorga ochib beradi) | real_ip bloki bilan yangi nginx faylini `/tmp` ga tayyorlash, egasiga bitta `ssh -t` buyrug'i (`nginx -t`, yiqilsa qaytarish) |
| `ssh -t` bilan sudo buyruqlari (nginx reload, certbot dry-run) | §5 o'lchovlari (Mac'dan), loglar, `cf-cache-status` tekshiruvi, natijalar jadvali |
| Telefonda turli operatorlarda `cdn-cgi/trace` va ilova sinovi | AI endpoint'lar davomiyligini logdan o'lchash, 100 s dan uzunlari uchun Celery'ga o'tkazish PR'i (kerak bo'lsa) |
| Yoqish yoki yoqmaslik va orqaga qaytish qarori | `docs/WEB_PROD_DEPLOY.md` §4 ni yakuniy holatga keltirish (alohida PR) |

## 8. Egasiga savollar

1. Foydalanuvchilarning asosiy tarmog'i qaysi (mobil operatorlar, Wi-Fi)? §0 o'lchovini kim va
   qaysi telefonlarda qiladi?
2. Agar asosiy operatorlar Toshkent POP'iga (TAS) tushmasa, CDN'ni faqat himoya uchun yoqamizmi
   yoki umuman yoqmaymizmi?
3. AI dizayn so'rovlari 100 s dan oshadimi, bilasizmi? Oshsa, ularni avval fon vazifasiga (Celery)
   o'tkazamizmi?
4. Origin'ni faqat Cloudflare'ga ochish (§2, oxiri) keyinroq kerakmi?
