# Raeve

A private digital wardrobe for Rachel. Raeve catalogs garments with photos, builds outfits, organizes collections, and plans what to wear in an offline-ready PWA.

This repository is private. It has no public demo, package registry, container registry, release feed, contribution process, or community support channel.

## Features

- Garment catalog with photos, categories, colors, sizes, notes, prices, and tags
- Client-side background removal with a server-side fallback
- Visual outfit builder and outfit collections
- Weekly outfit calendar and wear tracking
- Wardrobe statistics, import, and export
- Offline-ready PWA
- Optional authentication
- SQLite or PostgreSQL
- Local filesystem or S3-compatible object storage
- English, Italian, French, Russian, German, and Spanish interfaces

## Local Setup

Requirements:

- Node.js 22
- A writable data directory
- Docker only when testing PostgreSQL, object storage, or the production image

```bash
npm install
Copy-Item .env.example .env.local
npm run build
npm run start:prod
```

Open `http://localhost:3000`.

For development:

```bash
npm run start:dev
```

Private configuration belongs in `.env.local`, which is ignored by Git. The
tracked `.env.example` contains placeholders only.

## Configuration

Application defaults are defined in code. Copy `.env.example` to `.env.local`
and replace its placeholders for private deployment values.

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

## Validation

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

Browser tests create records. Set `DATA_PATH` to a disposable directory when running them manually.

## Database Migrations

All official MikroORM packages must remain on the exact same version.

```bash
npm run build
npx mikro-orm migration:create --config mikro-orm.sqlite.cli-config.ts
npx mikro-orm migration:create --config mikro-orm.postgres.cli-config.ts
```

## Private Docker Build

Build the image locally; no external registry is configured.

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

## Project Notes

- Product and architecture decisions are recorded in `docs/`.
- Design context is recorded in `.impeccable.md`.
- The legal provenance retained in `LICENSE` is separate from this repository's private status.
