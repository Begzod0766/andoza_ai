# ─── Build stage ────────────────────────────────────────────────────────────
FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm install --legacy-peer-deps

COPY . .

# Baked in at build time (Vite inlines VITE_* env vars). The analytics and search-console values
# are optional: left empty, nothing is loaded and no <meta> is written (src/lib/analytics.ts,
# seoMeta.ts). They are public by nature (they ship in the page), not secrets.
ARG VITE_API_URL=http://localhost:8000/api/v1
ARG VITE_POSTHOG_KEY=
ARG VITE_POSTHOG_HOST=
ARG VITE_YM_ID=
ARG VITE_GOOGLE_SITE_VERIFICATION=
ARG VITE_YANDEX_VERIFICATION=
RUN { \
      printf 'VITE_API_URL=%s\n' "$VITE_API_URL"; \
      printf 'VITE_POSTHOG_KEY=%s\n' "$VITE_POSTHOG_KEY"; \
      printf 'VITE_POSTHOG_HOST=%s\n' "$VITE_POSTHOG_HOST"; \
      printf 'VITE_YM_ID=%s\n' "$VITE_YM_ID"; \
      printf 'VITE_GOOGLE_SITE_VERIFICATION=%s\n' "$VITE_GOOGLE_SITE_VERIFICATION"; \
      printf 'VITE_YANDEX_VERIFICATION=%s\n' "$VITE_YANDEX_VERIFICATION"; \
    } > .env.production \
    && npx vite build

# ─── Serve stage ────────────────────────────────────────────────────────────
FROM nginx:alpine

COPY --from=build /app/dist /usr/share/nginx/html

# The sky maps (.hdr/.exr, 1-1.3 MB each) go out gzipped: nginx serves these .gz copies via gzip_static
# (nginx.conf), at -9 once here instead of a quicker, weaker gzip on every request.
RUN find /usr/share/nginx/html -type f \( -name '*.hdr' -o -name '*.exr' \) -exec gzip -9 -k {} +

# SPA fallback (client-side routes resolve to index.html) and cache headers: see nginx.conf.
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
