<div align="center">

<img src="public/assets/raeve-icon.png" alt="" width="88" height="88" />

# Raeve

**Your whole wardrobe on a rail, on your own computer.**

Photograph your clothes, find out what goes together, and stop standing in front of the wardrobe wondering what to wear.

<img src="docs/images/wardrobe.webp" alt="The Raeve wardrobe: cut-out clothes hanging on a rail for each category, with search and filters above" width="820" />

[Tour](#tour) · [Quick start](#quick-start) · [User guide](docs/guide.md) · [Settings](docs/setup.md) · [Changelog](CHANGELOG.md)

</div>

## Tour

### Throw it on the floor and take a photo

Raeve cuts the garment out, straightens it, eases the creases and suggests a name, category and colour. It works on clothes someone is wearing too: one photo can give you the top, the jeans, the shoes, the bag and the hat.

<div align="center">
<img src="docs/images/photo-clean-up.webp" alt="Before and after: a denim shirt photographed on a wooden floor, and the same shirt cut out" width="720" />
</div>

Got a lot to add? Upload a pile of photos at once. Bought it online? Paste the shop link and Raeve fills in what the page says.

### Get your money's worth

Each garment has a tag with its wear count on a tape measure and what it has cost you per wear. Insights show your favourites, a year of outfits as a patchwork quilt, and the things still waiting for an outing.

<div align="center">
<img src="docs/images/garment.webp" alt="A garment page: a red roll neck on a hanger beside a tag with its wear count on a tape measure and its cost per wear" width="820" />
</div>

### Ask what to wear

**Surprise me** picks an outfit that works in colour, suits today's weather and gives neglected clothes a turn. Keep the pieces you like and shuffle the rest. Thumbs up and down teach it your taste. If you'd rather do it yourself, the builder dresses the look as you tap.

<div align="center">
<img src="docs/images/suggestion.webp" alt="Today's suggestion: a yellow tee, mustard pleated skirt, biker jacket, lace-ups and beanie, with the reason for the choice" width="820" />
</div>

### Sort out the whole week

**Plan my week** does the same for the next seven days, following the forecast and giving clothes a rest between wears. Going away? A packing list collects the outfits planned for the trip and fills a suitcase as you tick them off. Wedding coming up? Save a few outfits for it, compare them side by side, and check you're not repeating the last one.

<div align="center">
<img src="docs/images/plan-my-week.webp" alt="Seven days of suggested outfits, each with its forecast and a button to swap it" width="820" />
</div>

### Think before you buy

Paste a shop link into **Should I buy it?** and Raeve tells you whether you already own something like it, how much of your wardrobe it goes with, and which outfits it would make. Not sure yet? Put it on the wishlist.

### Copy a look you saw

Add a photo or screenshot of an outfit to **Recreate a look**. Raeve puts together the closest thing from your own clothes and says what is missing.

### Show off a look

Turn an outfit into a picture in one of six styles, or a collection into a look book as a PDF. The pictures carry no logo or watermark.

<div align="center">
<img src="docs/images/look-book-styles.webp" alt="One outfit in the six look book styles: sunlight, magazine cover, scrapbook, studio, close-ups and pop" width="820" />
</div>

### Share the house, not the wardrobe

Everyone at home gets their own profile, with their own clothes, outfits, calendar and taste, and can share single garments with the rest. Raeve fits phones, tablets and computers, and speaks English, German, Spanish, French, Italian and Russian.

<div align="center">
<img src="docs/images/phone.webp" alt="Raeve on a phone: wardrobe, garment, outfits and calendar" width="820" />
</div>

## Your clothes stay your business

There is no cloud account and no subscription. Your photos and wardrobe live in a folder on your computer, copied every day, and photos are cut out and read there too.

Raeve goes online for only a few things: downloading its photo models once, the forecast if you add your town (sent rounded to about 10 km), shop pages you paste, and morning notifications if you turn them on. AI services such as Claude, ChatGPT, Gemini or your own Ollama are optional and off until you switch one on.

## Quick start

With [Docker](https://docs.docker.com/get-docker/):

```bash
git clone https://github.com/AusSherro/raeve.git
cd raeve
docker compose up -d --build
```

Or with Node.js 22, from the same folder:

```bash
npm install
cp .env.example .env.local   # Windows: Copy-Item .env.example .env.local
npm run build
npm run start:prod
```

Then open <http://localhost:3000>, write your name on the tag and hang up your first garment. No configuration needed.

The first photo takes longer, because Raeve downloads a model to read it (352 MB). The first photo of someone wearing the clothes fetches another (176 MB).

## Going further

- **[User guide](docs/guide.md):** how everything works, and tips for good photos.
- **[Setup and settings](docs/setup.md):** every setting, moving data in and out of Docker, better cut-outs on a powerful computer, accounts, and Postgres or S3.
- **[On your phone](docs/setup.md#phones-and-tablets):** install Raeve like an app, get the day's outfit each morning, and see your wardrobe while the computer sleeps. This needs a secure address.
- **[Backups](docs/guide.md#backups):** what is copied, and how to go back.
- **[Design notes](docs/DESIGN.md)** and **[development](docs/setup.md#development):** for changing the code.

If you run Raeve without logins, keep it on your home network and never open it to the internet.

## Under the hood

NestJS 11 · TypeScript · Handlebars + htmx · Tailwind CSS + daisyUI · MikroORM (SQLite/PostgreSQL) · ONNX Runtime · sharp · Workbox

## License

AGPL-3.0, see [`LICENSE`](LICENSE).

The clothes in the pictures are public domain (CC0) photos from the [clothing dataset](https://github.com/alexeygrigorev/clothing-dataset-small).
