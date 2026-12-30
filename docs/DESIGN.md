# Design notes

How Raeve is put together, for anyone changing the code. For using it, see the [user guide](guide.md). For how it should look and read, see [`.impeccable.md`](../.impeccable.md).

## Principles

- **It runs at home.** One process, with SQLite and a data folder by default. No outside service is needed for everyday use.
- **Photos stay on the computer.** Cut-outs and suggested details are worked out locally. A photo goes to an AI service only when someone has switched one on and pressed the button.
- **Originals are kept.** Cleaning up a photo always makes a new file.
- **Suggestions never overwrite.** What a person typed wins, then the shop link, then the photo.

## Layout

Raeve is a NestJS app that renders HTML with Handlebars. htmx swaps parts of pages, and small modules in `public/js` handle the rest. There is no separate front end.

| Folder | What is in it |
| --- | --- |
| `src/wardrobe` | Garments, outfits, calendar, collections, packing lists, insights, export and restore |
| `src/wardrobe/suggest` | Surprise me, Plan my week, weather, and reading photos with an AI service |
| `src/wardrobe/shop-link` | Reading a shop's product page |
| `src/wardrobe/shop-check` | "Should I buy it?": a shop find against the wardrobe |
| `src/wardrobe/recreate` | "Recreate a look": an outfit in a photo, matched with the wardrobe. Photos are only kept in memory |
| `src/file` | Storing photos on disk or S3 |
| `src/file/cleanup` | Cutting out, straightening and freshening photos |
| `src/file/reading` | Suggesting a name, category and colour from a photo |
| `src/look-book` | Drawing look book pages and PDFs |
| `src/profile` | Household profiles |
| `src/auth`, `src/email` | Accounts and password resets, used when `AUTH_ENABLED=true` |
| `src/notification` | Web push for the morning reminder |
| `src/backup` | Daily database copies, and one before each upgrade |
| `src/dal` | Entities, and migrations for SQLite and Postgres |
| `src/i18n` | The six languages |
| `views`, `views/assets` | Pages, partials and styles |
| `models` | Small bundled models, and notes on the downloaded ones |

## Data

| Entity | What it holds |
| --- | --- |
| `Garment` | Name, category, colour, brand, size, fabric, price, purchase date, notes, tags, status, wishlist and shared flags, and its photos |
| `File` | A stored photo. A garment has one cover and any number of others |
| `Outfit` | A named set of garments |
| `OutfitCalendar` | An outfit planned for a day, and whether it was worn |
| `WearLog` | A "Wore it today" press |
| `Collection` | A group of outfits. A look book is drawn from one and isn't stored |
| `PackingList`, `PackingItem` | A trip, and the garments or other things on its list |
| `GarmentLook` | What an AI service noted about a garment's cover photo |
| `OutfitRating` | A thumbs up or down for a suggested outfit, with the garments and their colours at the time |
| `SuggestionSettings` | Town and AI service, including its key |
| `WardrobeSettings` | Morning reminder |
| `TagConfig` | A person's own tags |
| `User`, `UserDevice` | An account or a profile, and the devices that get its notifications |

`owner` is empty while there are neither accounts nor profiles. The first profile takes over everything without an owner.

Wears come from both `OutfitCalendar` and `WearLog`. Always count them through `src/wardrobe/wears.ts`, which treats an outfit ticked and logged on the same day as one wear.

## Rules worth knowing

- **Fetching an address someone typed** must go through `fetchPublic` in `src/wardrobe/shop-link/public-fetch.ts`. It keeps Raeve from reaching devices on the home network.
- **Filling in the add form** goes through `suggestFields` in `public/js/suggest-fields.js`.
- **Taste** is worked out from a person's ratings each time, in `src/wardrobe/suggest/taste.ts`. Likes are kept much weaker than dislikes on purpose: stronger ones leave only a couple of outfits to suggest.
- **AI keys** must never end up in an export.
- **Text** lives in `src/i18n/<language>/lang.json`. A test fails if any language lacks a string.
- **Categories** that come with Raeve are stored in lower case. People can add their own.
- **New tables** need a migration for both databases, and a decision on whether exports include them.
- **Pages that shouldn't be kept on phones** go in `NEVER_SAVED` in `views/assets/src-sw.ts`.
- **Database copies** are made before migrations run. SQLite uses WAL, so Docker keeps the data in a volume rather than a shared folder.

## Screenshots

The pictures in `docs/images` and `public/assets/screenshots` show made-up wardrobes with public domain photos from the [clothing dataset](https://github.com/alexeygrigorev/clothing-dataset-small). Never use anyone's real wardrobe: this repository is public. The ones in `public/assets/screenshots` appear when Raeve is installed on a phone and must be 1080 × 2160 pixels.
