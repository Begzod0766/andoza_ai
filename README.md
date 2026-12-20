# andoza.ai

AI-powered home renovation and room design platform for Uzbekistan
(production: https://andozaai.uz).

## Stack

| Part | What | Where |
|---|---|---|
| Backend | FastAPI, SQLAlchemy (async), Alembic, PostgreSQL, Redis, Celery workers and beat | `backend/` |
| Web / Studio | React 18, TypeScript, Vite (PWA), Three.js via React Three Fiber, Zustand, TanStack Query | `frontend/` |
| Mobile app | Flutter app that shows the web Studio in a WebView, plus native features such as room scanning | separate repository, `andoza_ai_mobile` |

The phone app is the main way people use the Studio, so check Studio changes in a phone-sized
view (375×812) first.

## Run locally

Needs Docker (Docker Desktop or Docker Engine with Compose).

```bash
# 1. Copy the env files (the defaults work with docker compose as they are)
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

# 2. Start postgres, redis, api, the Celery workers and the Vite dev server
#    (the api container runs the migrations itself)
docker compose up -d

# 3. Seed the catalog and norms
docker compose exec api python app/seeds.py

# 4. Open the app
open http://localhost:5173
```

- API: http://localhost:8000, docs at http://localhost:8000/docs (off when `API_DOCS_ENABLED=false`).
- AI features (design, render, photo-to-model, the estimate Q&A) need their provider keys in
  `backend/.env`; without them the rest of the app still runs. The variables are listed in
  [docs/CONFIGURATION.md](docs/CONFIGURATION.md). Never commit real keys.
- To run the frontend outside Docker: `cd frontend && npm ci --legacy-peer-deps && npm run dev`.

## Tests

```bash
# Backend (uses the database from backend/.env; CI runs it against PostgreSQL)
cd backend && pytest

# Frontend: type check, unit tests, production build
cd frontend && npx tsc --noEmit && npx vitest run && npm run build
```

`frontend/tsconfig.tsbuildinfo`, `tsconfig.node.tsbuildinfo` and `vite.config.js/.d.ts` are
tracked on purpose: `tsc -b` rewrites them, so restore them with `git checkout` after a type
check instead of committing or deleting them.

## Deploy

Merging to `master` deploys to production, migrations included
([.github/workflows/deploy.yml](.github/workflows/deploy.yml)):

- Pull requests run the `backend` and `frontend` checks ([ci.yml](.github/workflows/ci.yml)).
  Branch protection requires both and an up-to-date branch.
- Every push to `master` builds the images, pushes them to ghcr.io and rolls them out on the
  server.
- A release (`release-*` tag on master's tip, or a manual run with `full: true`) runs the full
  CI first and deploys only if it passes.

Details: [docs/WEB_PROD_DEPLOY.md](docs/WEB_PROD_DEPLOY.md).

## What is in the product

Live for users:

- Room input: measurement wizard, plan drawing, LiDAR and 360° scans (the scans come from the
  mobile app).
- 3D Studio (`/studio/:roomId`): finishes for walls, floor and ceiling (paint, oboy, tiles,
  panels), furniture, lighting, electrical points, doors and windows, neighbouring rooms.
- AI designer: room designs and renders from a style, and 3D models made from photos.
- Smeta: a deterministic cost estimate per room, market prices, USD/UZS conversion, PDF
  export, and an AI Q&A over the estimate.
- Do'kon: catalog of shops, materials and 3D furniture; cart and orders. Payment is agreed
  with the shop (cash or card on delivery); there is no online payment yet.
- Ustalar directory with lead requests, seller and admin panels, phone OTP and password sign-in,
  guest mode inside the mobile app.

Not available:

- First-person walk-through: removed (it had no entry point in the Studio and no touch
  controls).
- Online payment.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, folders, deploy
- [docs/DATA_MODEL.md](docs/DATA_MODEL.md) — database tables and relations
- [docs/CONFIGURATION.md](docs/CONFIGURATION.md) — environment variables
- [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) — external services, Uzum Market and payments
- [docs/WEB_PROD_DEPLOY.md](docs/WEB_PROD_DEPLOY.md) — production web deploy
- Old docs of the 2026-07 React Native app: `docs/archive/mobile-app-2026-07/`

## Project layout

```
backend/   FastAPI app: routers, services, schemas, models in backend/app/; Alembic migrations
frontend/  React app grouped by feature in src/{pages,components,features,lib,store}
deploy/    server scripts: remote deploy, backups
docs/      architecture, data model, configuration, integrations, deploy
```
