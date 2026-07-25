<p align="center">
  <img src="public/assets/raeve-icon.png" alt="Raeve" width="92" height="92" />
</p>

<h1 align="center">Raeve</h1>

<p align="center"><em>Your wardrobe. Your data.</em></p>

<p align="center">
  A private, offline-ready digital wardrobe for cataloging clothes,<br />
  composing outfits, and planning what to wear.
</p>

<p align="center">
  <img alt="Node 22" src="https://img.shields.io/badge/Node-22-3c873a" />
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS-11-e0234e" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178c6" />
  <img alt="PWA" src="https://img.shields.io/badge/PWA-offline--ready-5a0fc8" />
  <img alt="License AGPL-3.0" src="https://img.shields.io/badge/License-AGPL--3.0-2b2320" />
</p>

<p align="center">
  <img src="public/assets/home-wardrobe-desktop-1280.webp" alt="The Raeve wardrobe grid" width="880" />
</p>

---

Raeve is a calm, image-led home for everything you own to wear. Photograph a
garment, let the background drop away, and watch your closet become a clean,
searchable grid. Build outfits from real pieces, plan your week, and keep track
of what actually earns its place — all in a fast, installable app that works
offline and keeps your data on infrastructure you control.

It's a personal project, self-hosted by design. There's no hosted demo and no
account to sign up for elsewhere: you run your own instance, and your wardrobe
stays yours.

## Highlights

**Catalog**

- A photo-first grid with categories, colors, sizes, brands, prices, notes, and custom tags
- One-tap background removal in the browser, with a server-side fallback
- Full-text search and filtering across your whole closet

**Compose**

- A visual outfit builder that snaps together pieces you actually own
- Collections to group outfits by season, trip, capsule, or mood

**Plan**

- A weekly outfit calendar for deciding ahead of time
- Wear tracking and cost-per-wear, so you can see what's worth it

**Share**

- Per-garment and per-outfit links, plus generated poster images made for the
  share sheet — not just a bare URL

**Yours to run**

- Installable, offline-ready PWA with a mobile-first design
- Optional accounts, or a single-user setup with no login at all
- SQLite or PostgreSQL, local filesystem or S3-compatible storage
- English, Italian, French, Russian, German, and Spanish

## Quick Start

Requirements:

- Node.js 22
- A writable data directory
- Docker only when testing PostgreSQL, object storage, or the production image

```bash
npm install
cp .env.example .env.local        # Windows PowerShell: Copy-Item .env.example .env.local
npm run build
npm run start:prod
```

Then open <http://localhost:3000>.

Prefer a live-reloading dev server?

```bash
npm run start:dev
```

Private values belong in `.env.local`, which Git ignores. The tracked
`.env.example` contains placeholders only.

## Configuration

Sensible defaults are baked into the code, so Raeve runs with zero configuration.
Copy `.env.example` to `.env.local` and override only what you need.

| Variable | Purpose | Default |
| --- | --- | --- |
| `APP_NAME` | Name shown in the interface | `Raeve` |
| `PORT` | HTTP port | `3000` |
| `DATA_PATH` | SQLite database, uploads, and logs | `./data` |
| `AUTH_ENABLED` | Enable user accounts | `false` |
| `PWA_ENABLED` | Enable installation and offline support | `false` |
| `ACCESS_TOKEN_SECRET` | JWT signing secret | `ChangeMe!` |
| `ACCESS_TOKEN_TTL` | Authenticated session lifetime | `7d` |
| `ACCESS_TOKEN_COOKIE_SECURE` | Require HTTPS when sending the auth cookie | `false` |
| `DATABASE_TYPE` | `sqlite` or `postgres` | `sqlite` |
| `DATABASE_HOST` | PostgreSQL host | - |
| `DATABASE_PORT` | PostgreSQL port | `5432` |
| `DATABASE_USER` | PostgreSQL user | - |
| `DATABASE_PASS` | PostgreSQL password | - |
| `DATABASE_SCHEMA` | SQLite filename or PostgreSQL database/schema | derived |
| `DATABASE_SSL` | Enable PostgreSQL TLS | `false` |
| `FILE_STORAGE_TYPE` | `local` or `object` | `local` |
| `OBJECT_STORAGE_ACCESS_KEY_ID` | Object storage access key | - |
| `OBJECT_STORAGE_SECRET_ACCESS_KEY` | Object storage secret | - |
| `OBJECT_STORAGE_ENDPOINT` | S3-compatible endpoint | - |
| `OBJECT_STORAGE_REGION` | Object storage region | `us-east-1` |
| `OBJECT_STORAGE_BUCKET_NAME` | Object storage bucket | - |
| `EMAIL_FROM_ADDRESS` | Password-reset sender | - |
| `EMAIL_TRANSPORT` | `gmail` or `mailgun` | `gmail` |
| `EMAIL_API_KEY` | Mailgun API key | - |
| `PUBLIC_VAPID_KEY` | Web-push public key | built-in development value |
| `PRIVATE_VAPID_KEY` | Web-push private key | built-in development value |
| `SERVER_BG_REMOVAL_ENABLED` | Enable server-side image fallback | `true` |
| `SERVER_BG_REMOVAL_CONCURRENCY` | Maximum concurrent fallback jobs | `1` |
| `SERVER_BG_REMOVAL_MODEL` | `small`, `medium`, or `large` | `small` |

Generate private secrets before enabling authentication or push notifications:

```bash
openssl rand -base64 60
npx web-push generate-vapid-keys
```

## Tech Stack

- **Backend** — NestJS 11 on Node.js 22, TypeScript
- **Views** — Handlebars, htmx, and Tailwind CSS with daisyUI
- **Data** — MikroORM with SQLite or PostgreSQL
- **Images** — sharp for processing, in-browser background removal with a server fallback
- **App shell** — Workbox-powered service worker for an installable, offline PWA

## Development

Run the same checks CI does:

```bash
npm run format:check
npx eslint "{src,apps,libs,test}/**/*.ts" --quiet
npx tsc --noEmit -p tsconfig.build.json
npm test -- --runInBand
npm run build
npm run test:e2e
npm run lighthouse
npm audit --omit=dev
```

Browser tests create records, so point `DATA_PATH` at a disposable directory
when running them by hand.

### Database migrations

All official MikroORM packages must stay pinned to the same exact version.

```bash
npm run build
npx mikro-orm migration:create --config mikro-orm.sqlite.cli-config.ts
npx mikro-orm migration:create --config mikro-orm.postgres.cli-config.ts
```

### Docker

Build the production image locally — no external registry required.

```bash
docker build --no-cache -f docker/Dockerfile . -t raeve:latest
```

Example Compose service:

```yaml
services:
  wardrobe:
    build:
      context: .
      dockerfile: docker/Dockerfile
    ports:
      - "3000:3000"
    volumes:
      - wardrobe_data:/app/data
    environment:
      AUTH_ENABLED: "false"
      PWA_ENABLED: "true"
      DATA_PATH: /app/data
    restart: unless-stopped

volumes:
  wardrobe_data:
```

## Notes

- Product and architecture decisions live in [`docs/`](docs/).
- Design context lives in `.impeccable.md`.
- Raeve is released under AGPL-3.0; see [`LICENSE`](LICENSE).
