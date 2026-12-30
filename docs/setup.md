# Setup and settings

To install Raeve, start with the [README](../README.md#quick-start). This page covers the rest.

- [Settings](#settings)
- [Docker](#docker)
- [Phones and tablets](#phones-and-tablets)
- [Development](#development)

## Settings

Raeve runs without any configuration, using SQLite and local storage. To change
anything, copy `.env.example` to `.env.local`, set only what you need, and restart Raeve.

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

[`.env.example`](../.env.example) also lists the settings for Postgres, object storage, email and your own notification keys.

For daily copies and how to restore one, see [Backups](guide.md#backups) in the user guide.

## Docker

Run `docker compose up -d --build` to start Raeve, and again after an update.
Settings come from `.env.local` if you have one, and are never stored in the
image. If port 3000 is taken, set `RAEVE_PORT`.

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

## Phones and tablets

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

## Development

```bash
npm run format:check
npx eslint "{src,apps,libs,test}/**/*.ts" --quiet
npx tsc --noEmit -p tsconfig.build.json
npm test -- --runInBand
npm run build
npm run test:e2e
```

Browser tests write records, so point `DATA_PATH` at a disposable folder when running them by hand.

Create migrations (keep all MikroORM packages on the same exact version):

```bash
npm run build
npx mikro-orm migration:create --config mikro-orm.sqlite.cli-config.ts
npx mikro-orm migration:create --config mikro-orm.postgres.cli-config.ts
```
