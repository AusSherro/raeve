<div align="center">

<img src="public/assets/raeve-icon.png" alt="" width="88" height="88" />

# Raeve

*Your wardrobe. Your data.*

A private digital wardrobe that runs on your own computer. Photograph your clothes, put outfits together, and plan what to wear.

<img src="docs/images/wardrobe.webp" alt="The Raeve wardrobe: cut-out clothes hanging on a rail for each category, with search and filters above" width="820" />

[What it does](#what-it-does) · [Quick start](#quick-start) · [User guide](docs/guide.md) · [Configuration](#configuration) · [Changelog](CHANGELOG.md)

</div>

## What it does

### Photograph it once

Take a photo on the floor, on a hanger, or being worn. Raeve cuts the garment out, straightens it, eases the creases and suggests a name, category and colour, all on your own computer. Add a whole pile at once with **Add many**, or paste a shop link.

<div align="center">
<img src="docs/images/photo-clean-up.webp" alt="Before and after: a denim shirt photographed on a wooden floor, and the same shirt cut out" width="720" />
</div>

### Know what you own

Every garment has its own page with photos, price, wear count and cost per wear. Search by colour, size, brand or tag. Insights show what you wear most, and what you never touch.

<div align="center">
<img src="docs/images/garment.webp" alt="A garment page: a red roll neck on a hanger beside a tag with its wear count, cost per wear and details" width="820" />
</div>

### Put outfits together

Build looks yourself, or press **Surprise me** for one that matches in colour, suits today's weather and uses clothes you haven't worn lately. Give it a thumbs up or down and it learns your taste.

<div align="center">
<img src="docs/images/outfits.webp" alt="Saved outfits, each laid out as it would be worn" width="820" />
</div>

### Plan the week

**Plan my week** suggests an outfit for each of the next seven days from the forecast. Swap what you don't like, then save it to the calendar. Packing lists pull in the outfits planned for a trip.

<div align="center">
<img src="docs/images/plan-my-week.webp" alt="Seven days of suggested outfits, each with its forecast and a button to swap it" width="820" />
</div>

### Share a look

Turn an outfit into a picture in one of six styles, or a collection into a look book saved as a PDF.

<div align="center">
<img src="docs/images/look-book-styles.webp" alt="One outfit in the six look book styles: sunlight, magazine cover, scrapbook, studio, close-ups and pop" width="820" />
</div>

### Keep it at home

Everything stays on your computer, with daily backups. People you live with can each have a profile and share garments. Raeve works on phones and computers, in English, German, Spanish, French, Italian and Russian.

<div align="center">
<img src="docs/images/phone.webp" alt="Raeve on a phone: wardrobe, garment, outfits and calendar" width="820" />
</div>

The [user guide](docs/guide.md) covers all of this in more detail.

## Quick start

Requires Node.js 22.

```bash
npm install
cp .env.example .env.local   # Windows: Copy-Item .env.example .env.local
npm run build
npm run start:prod
```

Open <http://localhost:3000>. For live reload, use `npm run start:dev`.

The first photos need an internet connection: Raeve downloads an image model (352 MB) to suggest details, and a clothes model (176 MB) the first time someone is wearing the garment. Each is downloaded once, to `DATA_PATH/models`.

### With Docker

No Node.js needed:

```bash
docker compose up -d --build
```

Open <http://localhost:3000>. Run the same command after an update. Settings
come from `.env.local` if you have one, and are never stored in the image. If
port 3000 is taken, set `RAEVE_PORT`.

The database and photos live in a Docker volume called `raeve-data`.
`docker compose down` keeps it; `docker compose down -v` deletes it.

To bring in a wardrobe you already have in `data/`, stop Raeve, then copy it
before the first start:

```bash
docker compose create --build
docker compose cp data/. raeve:/app/data
docker compose up -d
```

To copy it back out, run `docker compose stop`, then
`docker compose cp raeve:/app/data/. backup`.

## Configuration

Raeve runs without any configuration, using SQLite and local storage. To change
anything, copy `.env.example` to `.env.local` and set only what you need:

| Setting | Purpose | If not set |
| --- | --- | --- |
| `APP_NAME` | Name shown in the interface | `Raeve` |
| `PORT` | Port Raeve listens on | `3000` |
| `DATA_PATH` | Folder for the database, photos, models and backups | `./data` |
| `BACKUP_PATH` | Folder for the daily copies, ideally on another drive | `DATA_PATH/backups` |
| `DAILY_BACKUP_ENABLED` | Copy the SQLite database and photos every day | `true` |
| `AUTH_ENABLED` | Require user accounts. Household profiles only work while this is off | `false` |
| `ACCESS_TOKEN_SECRET` | Secret that signs logins. Set your own if accounts are on | An insecure placeholder |
| `PWA_ENABLED` | Installing, saved pages and notifications | `false` (on in `.env.example`) |
| `SITE_URL` | The address people open, used in notifications | |
| `SERVER_BG_REMOVAL_ENABLED` | Cut photos out on this computer. `false` makes phones and browsers do it, which is slower for them | `true` |
| `SERVER_BG_REMOVAL_MODEL` | `small` finds the garment less reliably and is no faster on most computers. `best` gives the cleanest cut-outs, but is several times slower, downloads 973 MB once and needs about 9 GB of free memory | `medium` |
| `MODEL_GPU` | Run the photo models on the graphics chip (Windows only). Mostly helps the `best` model, which was three times as fast on an Intel Arc laptop chip but then takes up to 29 GB of memory. The very first photo can take over a minute. Falls back to the processor if it fails | `false` |
| `MODEL_KEEP_MINUTES` | How long photo models stay in memory after the last photo. Longer means the next photo starts sooner | `1` |
| `PHOTO_SUGGESTIONS_ENABLED` | Suggest a name, category and colour from each photo | `true` |
| `DATABASE_TYPE` | `sqlite` or `postgres` | `sqlite` |
| `FILE_STORAGE_TYPE` | `local` or `object` (S3-compatible) | `local` |

[`.env.example`](.env.example) also lists the settings for Postgres, object storage, email and your own notification keys.

### On your phone

With `PWA_ENABLED=true`, Raeve can be installed on a phone or tablet from **Settings → Phone and tablet**.
The installed app opens full screen, takes photos shared from your gallery, can
send the day's planned outfit each morning (set it up on the calendar page), and
shows saved copies of pages you have opened when the computer Raeve runs on is
asleep.

Browsers only allow this on secure (`https`) addresses and on `localhost`. At a
plain address such as `http://192.168.1.20:3000` you can still add a shortcut to
the home screen; on an iPhone or iPad, tap Share in Safari, then **Add to Home
Screen**. Raeve needs iOS or iPadOS 16.4 or later. If Raeve has no login, never make it reachable from the
internet to get https: use something private, such as
[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) (not
Funnel, which is public).

The keys for notifications are made on first start and kept in
`DATA_PATH/push-keys.json`. If they are lost, turn the reminder on again on each
device.

## Backups

With SQLite, Raeve copies the database and photos every day and keeps seven days. You can also download everything as one file from **Export / Import**. [Backups in the user guide](docs/guide.md#backups) explains how to restore, and what each kind leaves out.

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

## License

AGPL-3.0, see [`LICENSE`](LICENSE). Design notes and the code's layout are in [`docs/DESIGN.md`](docs/DESIGN.md).

The clothes in the screenshots are public domain (CC0) photos from the [clothing dataset](https://github.com/alexeygrigorev/clothing-dataset-small).
