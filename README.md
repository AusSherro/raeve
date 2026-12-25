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
- **Share** — look book pages of your outfits in four styles, whole collections as a PDF, and a poster for any garment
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

### On your phone

With `PWA_ENABLED=true`, Raeve can be installed from **Settings → On your phone**.
The installed app opens full screen, takes photos shared from your gallery, can
send the day's planned outfit each morning (set it up on the calendar page), and
shows saved copies of pages you have opened when the computer Raeve runs on is
asleep.

Browsers only allow this on secure (`https`) addresses and on `localhost`. At a
plain address such as `http://192.168.1.20:3000` you can still add a shortcut to
the home screen. If Raeve has no login, never make it reachable from the
internet to get https: use something private, such as
[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) (not
Funnel, which is public).

The keys for notifications are made on first start and kept in
`DATA_PATH/push-keys.json`. If they are lost, turn the reminder on again on each
device.

## Garment photos

Take a photo or pick one, and save. Raeve shows it straight away, then cleans it up in the background on the computer it runs on: the background goes, a crooked garment is straightened, soft creases, shadows and uneven light are eased out, and greyish whites are brightened. This takes several seconds and about 1 GB of memory per photo (up to 3 GB with a person in it), one photo at a time, and nothing is sent anywhere.

Someone can be wearing the clothes. Raeve then keeps only the clothes, without skin, face or hair. If the photo shows several pieces, such as a shirt and jeans, it picks the one that matches the garment's category. On the garment's page you can choose another piece, or add the others as garments of their own. The first photo like this makes Raeve download a clothes model (176 MB, once) from GitHub to `DATA_PATH/models`. Without it, clothes are still found, but less precisely, and shoes, bags and hats are never picked out by themselves.

If a cut-out isn't right, **Fix the cut-out by hand** lets you paint away what should go or bring back what is missing. If Raeve got it wrong whether someone is wearing the garment, the page has a button to say so.

Raeve also suggests a category, a colour and a name such as "Blue striped shirt" from each new photo, both on the add form and in **Add many**. It never replaces something you typed. This happens on the computer Raeve runs on, without sending the photo anywhere, and takes about a second. The first time, Raeve downloads an image model (352 MB, once) to `DATA_PATH/models`. Set `PHOTO_SUGGESTIONS_ENABLED=false` to turn it off.

Each garment's page lets you switch between the freshened photo, the plain cut-out and the original, which is always kept. For photos added before this existed, or cleaned up by an older version, use **Settings → Photos**.

With ChatGPT or Gemini switched on in **Settings**, a garment's page also offers **Make a flat photo with AI**, which irons the garment properly and shows it as if laid flat, even if it was worn in the photo. It sends only the cut-out garment to the service each time you press it, and the result may differ from the garment in small details. If there is no clean cut-out, Raeve warns you first that anyone in the photo may be sent too.

For the best cut-out, lay the garment flat on a plain surface in a contrasting colour, with all of it in the picture. When someone is wearing it, have them face the camera with their arms away from their body and their hair behind their shoulders.

| Setting | Meaning |
| --- | --- |
| `SERVER_BG_REMOVAL_MODEL` | `medium` by default. `small` finds the garment less reliably and is no faster on most computers |
| `SERVER_BG_REMOVAL_ENABLED` | `false` makes phones and browsers cut photos out themselves, which is slower for them |
| `PHOTO_SUGGESTIONS_ENABLED` | `false` stops Raeve suggesting details from photos, and downloading the model for it |

## Outfit suggestions

**Surprise me** builds a complete outfit from the clothes you have available. It matches colours, keeps the pieces about equally dressy, prefers clothes you haven't worn lately, and dresses for today's weather once you add your town in **Settings**. Tick **Keep this piece** to build around something.

**Plan my week**, on the calendar page, does the same for the next seven days. It follows each day's forecast, gives clothes a rest between wears, skips days you have already planned, and never picks a shared garment somebody else is wearing that day. Swap or untick any day, then save.

By default Raeve reads colours from your photos itself and sends them nowhere. In **Settings** you can also switch on an AI service that notes each garment's pattern, style, warmth and dressiness:

| Service | Where photos go | Needs |
| --- | --- | --- |
| Claude, ChatGPT or Gemini | To that company, billed to your account | An API key |
| Ollama | Nowhere outside your network | [Ollama](https://ollama.com) and a model that can read images |

Photos are only sent when you press **Read photos**, and each one is read once. API keys are stored unencrypted in the database, so keep your data folder private. If Raeve runs in Docker, use `http://host.docker.internal:11434/v1` to reach Ollama on the same machine.

Ollama doesn't have to run on the same computer as Raeve, and an older laptop will struggle with image models. To use a faster computer at home, set `OLLAMA_HOST=0.0.0.0` there so it accepts connections from your network, then enter `http://<its address>:11434/v1` in Settings.

Forecasts come from [Open-Meteo](https://open-meteo.com), which receives your town's position rounded to about 10 km.

## Backups

**Export / Import** (`/wardrobe/data`) downloads one `.zip` with everything in your wardrobe, photos included, along with what an AI service noted about each photo. Outfit suggestion settings are left out, so an AI key never ends up in that file; enter it again after moving to a new computer. Restoring only adds what is missing: garments and outfits you still have are left as they are. Older `.json` exports can still be imported.

With SQLite, Raeve also keeps its own copies in `DATA_PATH/backups`: one a day for the last seven days, and one before any upgrade that changes the database. These sit on the same drive as the originals, so set `BACKUP_PATH` to another drive to survive a disk failure. `DAILY_BACKUP_ENABLED=false` turns the daily copies off. Postgres needs its own backups, such as `pg_dump`.

The copies are complete databases, saved AI keys included, so treat the folder as privately as `DATA_PATH` itself.

To go back to one of those copies:

1. Stop Raeve, and keep a copy of your current data folder.
2. Delete `sqlite3.db`, `sqlite3.db-wal` and `sqlite3.db-shm` from `DATA_PATH`.
3. Copy `sqlite3.db` from the dated folder, and everything in `backups/photos`, into `DATA_PATH`.
4. Start Raeve.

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

AGPL-3.0 — see [`LICENSE`](LICENSE). Product and design notes live in [`docs/`](docs/).
