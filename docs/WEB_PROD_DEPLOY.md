# Web frontend → production (HTTPS)

How the React/Vite web app (the do'kon + 3D studio) is served in production, how
to deploy changes, and how to point it at a different API/domain. Mirrors the
mobile guide in `docs/mobile/IOS_BUILD.md`.

## TL;DR

- Prod is one HTTPS origin — **`https://andozaai.uz`** — fronted by the
  server's (Hetzner `88.198.10.236`) system **nginx**, which reverse-proxies to the Docker containers.
- Push to **`master`** → GitHub Actions **auto-deploys** (`.github/workflows/deploy.yml`)
  → SSH → `docker compose -f docker-compose.prod.yml up -d --build`.
- The frontend's API base is **baked at build time** via `VITE_API_URL`. It MUST be
  the public HTTPS URL so the served app calls the API **same-origin** (no
  mixed-content, no CORS).

---

## 1. Architecture

```
                          ┌──────────── Hetzner 88.198.10.236 (shared box) ────────────┐
Browser / mobile WebView  │  nginx (:443, Let's Encrypt, cert "andozaai.uz")            │
  https://andozaai.uz           ─────────────►  server_name andozaai.uz www.andozaai.uz│
                          │     location /        → 127.0.0.1:5173  (frontend, Docker) │
                          │     location /api/    → 127.0.0.1:8000  (backend,  Docker) │
                          │     location /media/  → 127.0.0.1:8000  (media)            │
                          └────────────────────────────────────────────────────────────┘
```

- **Server:** moved on 2026-12-03 from the old VPS `189.74.96.11` to the Hetzner box
  `88.198.10.236` (design: `docs/superpowers/specs/2026-12-03-server-kochirish-design.md`).
  The box is shared with other projects: touch only `/opt/andoza_ai`, the `andoza_ai_*`
  volumes and `/etc/nginx/sites-available/andozaai.uz`. Deploys run as user `andoza`.
- **DNS:** Cloudflare (`andozaai.uz` A → `88.198.10.236`, `www` CNAME → `andozaai.uz`),
  **DNS only**. The old name `andoza.jumaniyozov.uz` was removed the same day, so app
  builds 1.0.0+24 and older (which called it) no longer reach the backend.
- **Containers** (`docker-compose.prod.yml`): `frontend` publishes host `:5173`
  (nginx-in-container serving the built static app), `api` publishes `:8000`, both on
  `127.0.0.1` only (Docker-published ports bypass ufw).
- Because everything is under one origin, the studio's `credentials:'include'`
  cookie auth and its `/auth/refresh` flow work with no cross-site cookie issues.

---

## 2. The one build-time knob: `VITE_API_URL`

Vite inlines `import.meta.env.VITE_API_URL` **at build time** (see
`frontend/src/lib/api.ts` `BASE_URL`). It is passed as a Docker **build arg** in
`docker-compose.prod.yml`:

```yaml
  frontend:
    build:
      context: ./frontend
      args:
        VITE_API_URL: ${VITE_API_URL:-https://andozaai.uz/api/v1}
```

- It **must** be the HTTPS API base. If it's ever set to a plain-`http://` URL (or
  a raw IP:port) while the app is served over HTTPS, the browser blocks the API
  calls as **mixed content** and the studio silently fails to load data.
- Changing it requires a **rebuild** (it's baked in) — editing it at runtime does
  nothing.

To override for a one-off build without editing the file:
```bash
VITE_API_URL=https://andozaai.uz/api/v1 \
  docker compose -f docker-compose.prod.yml up -d --build frontend
```

### The other half: media URLs the API generates

The same mixed-content trap bites from the server side. nginx terminates TLS and
proxies plain HTTP to the container, so the API only learns the browser's real
scheme from `X-Forwarded-Proto`. uvicorn ignores that header unless it is started
with `--proxy-headers`, and it only trusts it from `--forwarded-allow-ips`:

```yaml
command: >
  sh -c "alembic upgrade head &&
  uvicorn app.main:app --host 0.0.0.0 --port 8000
  --proxy-headers --forwarded-allow-ips=${FORWARDED_ALLOW_IPS:-172.16.0.0/12}"
```

`172.16.0.0/12` is the private range Docker allocates bridge networks from — the
proxied request reaches the container from the bridge *gateway* (e.g.
`172.18.0.1`), never from `127.0.0.1`, so uvicorn's default would silently reject
nginx's headers. Set `FORWARDED_ALLOW_IPS` if this host's Docker pool differs.
Avoid `*`: if `:8000` were ever published on the public interface again, `*` would let
anyone spoof `X-Forwarded-*` (it is bound to `127.0.0.1` since the 2026-12 server move).

Without it every `glb_url`/`thumbnail_url` came back as `http://...` on the HTTPS
site and the browser blocked all of them — no 3-D furniture model would load.
`app/core/storage.py::request_base_url` now also upgrades the scheme from
`X-Forwarded-Proto` itself (one-way, never a downgrade) as a backstop, and honours
`PUBLIC_BASE_URL` when you want to pin the origin explicitly.

Check it after a deploy:

```bash
curl -s https://andozaai.uz/api/v1/furniture | grep -o 'http://[^"]*' | head
# must print nothing
```

---

## 3. Deploying a change

Normal path — just push to `master`:

```bash
git push origin master
```

GitHub Actions `deploy.yml` builds the two images on GitHub — `backend` (api,
worker, styles-worker, converter, beat) and `frontend` (with `VITE_API_URL`,
repo variable, default `/api/v1`) — and pushes them to
`ghcr.io/<repository owner>/andoza_ai-{backend,frontend}:<commit>`. It then SSHes into the
VPS, logs Docker into ghcr.io with the run's own token, and runs
`deploy/remote-deploy.sh` with `IMAGE_TAG=<commit>`: the checkout is reset to that
commit, `docker compose -f docker-compose.prod.yml -f docker-compose.images.yml
pull` brings only the changed layers, `up -d --no-build` restarts, then the seeds
run. Nothing is built on the VPS any more — apt-get and npm over its slow uplink
were what killed the deploys of 2026-11-02. A failed pull stops the deploy with
the old containers still serving. A non-x86_64 server, or the script run by hand
without `IMAGE_TAG`, builds locally as before.
Media survives via the named `media_data` volume.

**Container logs.** Every service in `docker-compose.prod.yml` has `logging:
json-file, max-size 10m, max-file 3` (shared `x-logging` anchor), so a container
keeps at most ~30 MB of logs. The setting is per service, not in the host's
`daemon.json`, because the server is shared with other projects. It applies only
to containers created after the change: the first deploy with it recreates all of
them, including postgres and redis (a few seconds of DB downtime). Check on the
server: `docker inspect andoza_ai-api-1 --format '{{json .HostConfig.LogConfig}}'`.

The deploy starts on the push itself, in parallel with master's own CI run: it does
not wait for the tests to run again (they already passed on the pull request, and
waiting cost 4-7 minutes per merge). A manual run (Actions → Deploy to server → Run
workflow) redeploys master's tip; started on any other branch it does nothing.

**Release («reliz») — full path.** Runs the whole CI (backend + frontend) on the
commit first and deploys only if it passes:

```bash
git checkout master && git pull
git tag release-2026-12-11 && git push origin release-2026-12-11   # tag must be master's tip
# or, without a tag:
gh workflow run deploy.yml --ref master -f full=true
```

> ⚠️ Any push to `master` deploys prod, before master's CI finishes. Merge only
> pull requests whose `backend` and `frontend` checks are green.

Manual redeploy on the VPS (if needed):
```bash
ssh andoza@88.198.10.236
cd /opt/andoza_ai
docker compose -f docker-compose.prod.yml up -d --build frontend
# or the CI images of a given commit (after `docker login ghcr.io`):
IMAGE_TAG=<commit> docker compose -f docker-compose.prod.yml -f docker-compose.images.yml pull frontend
IMAGE_TAG=<commit> docker compose -f docker-compose.prod.yml -f docker-compose.images.yml up -d --no-build frontend
```

---

## 4. nginx + HTTPS (one-time VPS setup)

The site is served at `andozaai.uz`. Its DNS is on Cloudflare with the records
set to **DNS only** (grey cloud): on the old VPS, proxied, Cloudflare's connections got
no replies (stuck in SYN-RECV, every request a 525). The records stayed DNS only after
the move, so browsers reach nginx directly and the Let's Encrypt certificate below is
the one they see. nginx and certbot (snap) are installed on the server.

The built site calls the API on a relative `/api/v1` (`VITE_API_URL` in
`docker-compose.prod.yml`), so it works on whichever name serves it. If the server's
`.env` sets `VITE_API_URL` to a full URL, remove that line.

On the server the file is `/etc/nginx/sites-available/andozaai.uz` (symlinked into
`sites-enabled/`). The other sites on the box have their own files; never edit those or
`default`, and reload only after `nginx -t` passes, or every site on the box goes down:

```nginx
# /media cache policy. Every upload gets a fresh uuid4 name (app/routers/*, app/tasks/media.py,
# app/seed_demo_stores.py), so a file at a given URL never changes: cache it for a year. The one
# exception is scans/<user>/<uuid>.glb, rebuilt in place from the stored capture when a scan is
# converted again (app/tasks/media.py::_store_glb): revalidate those (ETag) every time.
map $uri $andoza_media_cache {
    default            "public, max-age=31536000, immutable";
    ~^/media/scans/    "no-cache";
}

server {
    server_name andozaai.uz www.andozaai.uz;

    # USDZ/GLB/model uploads (API caps at 50 MB) — headroom over nginx default 1M.
    client_max_body_size 60M;

    # Compression for this site only (the global nginx.conf has `gzip on` with the default
    # text/html only, and other sites share it). gzip_proxied any: every response here is
    # proxied. JS 647 KB -> ~210 KB, models (.glb) ~57% smaller; jpg/webp/png are already
    # compressed and are left out.
    gzip on;
    gzip_proxied any;
    gzip_vary on;
    gzip_comp_level 5;
    gzip_min_length 1024;
    gzip_types text/plain text/css text/javascript application/javascript application/json
               image/svg+xml model/gltf-binary model/gltf+json;

    # While a deploy recreates the containers (1-3 min) the upstreams are down and nginx itself
    # answers 502/504: our page (uz/ru/en, retries by itself) instead of nginx's raw one. Read
    # straight from the checkout, which every deploy's `git reset` keeps current, so it is there
    # with every container down. Only nginx's own errors: a 503 the api answers passes through.
    error_page 502 503 504 /andoza-502.html;
    location = /andoza-502.html {
        root /opt/andoza_ai/deploy/errors;
        internal;
        add_header Cache-Control "no-store" always;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    location /media/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        # Only on 200/304 etc. (no `always`): a 404 must not be cached for a year.
        add_header Cache-Control $andoza_media_cache;
    }
    location / {
        proxy_pass http://127.0.0.1:5173;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }

    listen 443 ssl;
    listen [::]:443 ssl;
    ssl_certificate /etc/letsencrypt/live/andozaai.uz/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/andozaai.uz/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
}

server {
    listen 80;
    listen [::]:80;
    server_name andozaai.uz www.andozaai.uz;
    return 301 https://$host$request_uri;
}
```

`/media` is served by the api's `StaticFiles`, not by nginx, so its Content-Type comes from
Python's `mimetypes`: nginx `types {}` would not change it. `app/core/media_types.py` registers
`.glb`, `.webp`, `.usdz` (the slim image has no `/etc/mime.types`); without it models go out as
`application/octet-stream` and `gzip_types` skips them. Keep new upload paths on fresh uuid names,
or add them to the `no-cache` list in the `map` above.

Do not add `ipv6only=on` to the `[::]:443` listen: other sites on the box already listen
there, and nginx refuses a second set of options for the same socket.

The certificate (name `andozaai.uz`, HTTP-01, renewed by the snap's `certbot.renew`
timer) was issued with:

```bash
sudo certbot certonly --nginx --cert-name andozaai.uz -d andozaai.uz -d www.andozaai.uz
sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run --cert-name andozaai.uz
```

`FORWARDED_ALLOW_IPS`: this box gives Docker networks addresses from `192.168.0.0/16`, not
`172.16.0.0/12`, so `/opt/andoza_ai/.env` (gitignored, kept by `git reset`) sets
`FORWARDED_ALLOW_IPS=172.16.0.0/12,192.168.0.0/16` (§2).

---

## 5. Pointing prod at a different domain / API

1. **DNS:** add an `A` record for the new subdomain → the VPS IP.
2. **nginx:** copy the server block, change `server_name`, `ln -s`, `nginx -t &&
   systemctl reload nginx`, then `certbot --nginx -d <new-domain> --redirect`.
3. **Frontend:** set `VITE_API_URL` default in `docker-compose.prod.yml` to
   `https://<new-domain>/api/v1`, commit, push (rebuilds).
4. **Mobile:** update the prod URLs to match — Android `.github/workflows/release.yml`
   `--dart-define`s and the iOS GitHub secrets `API_URL_PROD` /
   `API_BASE_URL_PROD` / `STUDIO_BASE_URL_PROD` (see `docs/mobile/IOS_BUILD.md`).

---

## 6. Verify

```bash
# API over HTTPS (add --resolve if DNS hasn't propagated to your machine yet)
curl -s -o /dev/null -w "%{http_code}\n" https://andozaai.uz/api/v1/furniture   # 200
# HTTP redirects to HTTPS
curl -s -o /dev/null -w "%{redirect_url}\n" http://andozaai.uz/                  # https://…
# The built bundle points at the HTTPS API (not a raw http IP)
JS=$(curl -s https://andozaai.uz/ | grep -oE '/assets/index-[^"]+\.js' | head -1)
curl -s "https://andozaai.uz$JS" | grep -oE 'https://andozaai\.uz/api/v1'
```

---

## 7. Local dev (contrast)

Local uses `docker-compose.yml` (not `.prod.yml`): the Vite dev server on
`localhost:5173`, and `VITE_API_URL` pointed at the local API (`localhost:8000`).
The Android emulator reaches the host via `10.0.2.2` (see the mobile
`app_config.dart` defaults). None of the prod HTTPS wiring applies in dev.
