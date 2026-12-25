<div align="center">

<img src="public/assets/raeve-icon.png" alt="Raeve" width="88" height="88" />

# Raeve

*Your wardrobe. Your data.*

A private, offline-ready digital wardrobe for cataloging clothes, composing outfits, and planning what to wear.

<img src="public/assets/home-wardrobe-desktop-1280.webp" alt="The Raeve wardrobe grid" width="820" />

</div>

## What it does

- **Catalog** — a photo-first grid with categories, colors, sizes, brands, prices, and tags. Keep several photos per garment, remove backgrounds in one tap, edit in bulk, and catch duplicates as you add them
- **Compose** — a visual outfit builder and collections to group looks by season, trip, or mood
- **Plan** — a weekly calendar with wear tracking and cost-per-wear
- **Share** — per-item links and generated poster images made for the share sheet
- **Yours to run** — installable offline PWA, optional accounts, SQLite or PostgreSQL, local or S3 storage, six languages

<div align="center">

<img src="public/assets/garment-gallery-desktop-1280.webp" alt="A garment detail view with a multi-photo gallery, wear tracking, and one-tap sharing" width="820" />

<sub>Every angle in one place — pick a cover, track wear, and share a poster.</sub>

</div>

## Quick start

Requires Node.js 22.

```bash
npm install
cp .env.example .env.local   # Windows: Copy-Item .env.example .env.local
npm run build
npm run start:prod
```

Open <http://localhost:3000>. For live reload, use `npm run start:dev`.

## Configuration

Raeve runs with zero configuration on SQLite and local storage. To change
anything, copy `.env.example` to `.env.local` and set only what you need:

| Variable | Purpose | Default |
| --- | --- | --- |
| `APP_NAME` | Name shown in the interface | `Raeve` |
| `AUTH_ENABLED` | Require user accounts | `false` |
| `PWA_ENABLED` | Installable + offline support | `false` |
| `DATABASE_TYPE` | `sqlite` or `postgres` | `sqlite` |
| `FILE_STORAGE_TYPE` | `local` or `object` (S3-compatible) | `local` |

The [`.env.example`](.env.example) file lists everything else — Postgres, object storage, email, and web-push settings.

## Outfit suggestions

**Surprise me** builds a complete outfit from the clothes you have available. It matches colours, keeps the pieces about equally dressy, prefers clothes you haven't worn lately, and dresses for today's weather once you add your town in **Settings**. Tick **Keep this piece** to build around something.

By default Raeve reads colours from your photos itself and sends them nowhere. In **Settings** you can also switch on an AI service that notes each garment's pattern, style, warmth and dressiness:

| Service | Where photos go | Needs |
| --- | --- | --- |
| Claude, ChatGPT or Gemini | To that company, billed to your account | An API key |
| Ollama | Nowhere outside your network | [Ollama](https://ollama.com) and a model that can read images |

Photos are only sent when you press **Read photos**, and each one is read once. API keys are stored unencrypted in the database, so keep your data folder private. If Raeve runs in Docker, use `http://host.docker.internal:11434/v1` to reach Ollama on the same machine.

Forecasts come from [Open-Meteo](https://open-meteo.com), which receives your town's position rounded to about 10 km.

## Tech stack

NestJS 11 · TypeScript · Handlebars + htmx · Tailwind CSS + daisyUI · MikroORM (SQLite/PostgreSQL) · sharp · Workbox PWA

## Development

```bash
npm run format:check
npx eslint "{src,apps,libs,test}/**/*.ts" --quiet
npx tsc --noEmit -p tsconfig.build.json
npm test -- --runInBand
npm run build
npm run test:e2e
```

Browser tests write records — point `DATA_PATH` at a disposable directory when running them by hand.

Create migrations (keep all MikroORM packages on the same exact version):

```bash
npm run build
npx mikro-orm migration:create --config mikro-orm.sqlite.cli-config.ts
npx mikro-orm migration:create --config mikro-orm.postgres.cli-config.ts
```

Build the Docker image:

```bash
docker build --no-cache -f docker/Dockerfile . -t raeve:latest
```

## License

AGPL-3.0 — see [`LICENSE`](LICENSE). Product and design notes live in [`docs/`](docs/).
