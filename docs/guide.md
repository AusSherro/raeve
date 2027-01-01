# User guide

How to use Raeve day to day. To install it, see the [README](../README.md#quick-start), and [Setup and settings](setup.md) for everything you can configure.

- [Adding clothes](#adding-clothes)
- [Garment photos](#garment-photos)
- [Finding and wearing clothes](#finding-and-wearing-clothes)
- [Selling and donating](#selling-and-donating)
- [Outfits](#outfits)
- [Planning the week](#planning-the-week)
- [Reading photos with AI](#reading-photos-with-ai)
- [Collections and look books](#collections-and-look-books)
- [Packing lists](#packing-lists)
- [Profiles](#profiles)
- [Backups](#backups)

## Adding clothes

Press **New garment** (on a phone, the plus beside the menu at the bottom) and choose a photo. Raeve suggests a name, category and colour from it, marked "From the photo". It never replaces something you typed. Only the category is required.

<img src="images/new-garment.webp" alt="The add form with a photo of a green dress on a hanger, and its name, category and colour filled in from the photo" width="820" />

- **Shop link:** paste the address of a product page and press **Fill in** to get the shop's name, brand, price, colour, fabric and washing instructions (in Notes), as far as the page states them. The shop's photos appear below it: tap the ones you want. Raeve only opens public websites, never devices on your network. Some shops block it or only show their products inside a web browser. For those, set up **Send to Raeve** (in **Settings**): a bookmark that sends Raeve the product page you have open. Amazon pages work too, but Amazon's conditions of use rule out tools that read its pages, so using them is your call.
- **Add many**, in the wardrobe's **⋯** menu: pick all your photos at once. Each one becomes a garment, and you check the suggested details afterwards.
- **Wishlist:** open it beside the wardrobe's title. Anything you add from there goes on it, and **Move to wishlist** on a garment's page puts it there afterwards. When you buy it, press **Bought it** on its page.
- **Should I buy it?** (the bag button on the wishlist, and in the wardrobe's **More** menu): paste a product page to see whether you already own something like it, how much of your wardrobe it goes with, and up to four outfits it would make. Nothing is saved unless you press **Add to wishlist**. If a shop blocks Raeve, describe the garment yourself. Something already on your wishlist has the same button on its page.

If a new garment looks like one you already have, Raeve asks before saving it.

## Garment photos

<img src="images/photo-clean-up.webp" alt="Before and after: a denim shirt photographed on a wooden floor, and the same shirt cut out" width="720" />

Take a photo or pick one, and save. Raeve shows it straight away, then cleans it up in the background on the computer it runs on: the background goes, a crooked garment is straightened, soft creases, shadows and uneven light are eased out, and greyish whites are brightened. This takes several seconds and about 1 GB of memory per photo (up to 3 GB with a person in it), one photo at a time, and nothing is sent anywhere.

Someone can be wearing the clothes. Raeve then keeps only what they wear, without skin, face or hair. If the photo shows several pieces, such as a shirt, jeans, shoes, a bag or a hat, it picks the one that matches the garment's category. On the garment's page you can choose another piece, or add the others as garments of their own, so a single photo can fill an outfit and its look book. The first photo like this makes Raeve download a clothes model (176 MB, once) from GitHub to `DATA_PATH/models`. Without it, clothes are still found, but less precisely. Shoes, bags and hats need no download. Small or half-hidden ones can be missed, skin shows between the straps of sandals, and something carried, such as a violin, is sometimes taken for a bag.

If a cut-out isn't right, **Fix the cut-out by hand** lets you paint away what should go or bring back what is missing. If Raeve got it wrong whether someone is wearing the garment, the page has a button to say so.

Raeve also suggests a category, a colour and a name such as "Blue striped shirt" from each new photo, both on the add form and in **Add many**. It never replaces something you typed. This happens on the computer Raeve runs on, without sending the photo anywhere, and takes about a second. The first time, Raeve downloads an image model (352 MB, once) to `DATA_PATH/models`.

Press **Edit photos** on a garment's page to switch between the freshened photo, the plain cut-out and the original, which is always kept. For photos added before this existed, or cleaned up by an older version, use **Settings → Photos**. That also finds shoes, bags and hats in older photos of people, without changing what those photos show, unless the garment is itself footwear, a bag or an accessory.

With ChatGPT or Gemini switched on in **Settings**, **Edit photos** also offers **Make a flat photo with AI**, which irons the garment properly and shows it as if laid flat, even if it was worn in the photo. It sends only the cut-out garment to the service each time you press it, and the result may differ from the garment in small details. If there is no clean cut-out, Raeve warns you first that anyone in the photo may be sent too.

For the best cut-out, lay the garment flat on a plain surface in a contrasting colour, with all of it in the picture. When someone is wearing it, have them face the camera with their arms away from their body and their hair behind their shoulders.

The settings for all of this are in [Setup and settings](setup.md#settings).

## Finding and wearing clothes

<img src="images/garment.webp" alt="A garment page with its photo on a hanger, wear count, cost per wear and details" width="820" />

Search matches every word against names, notes, brands, colours, categories, sizes, fabrics and tags, so "white cotton" works. Filters narrow the wardrobe by colour, size, tag or status. A garment can be available, in the wash, packed or lent out, and only available ones are suggested in outfits.

**Round rail**, beside the sort order, hangs the clothes you are looking at on a ring, like the racks in a shop. Drag it, use the arrows, or press **Spin it** and see what stops at the front. Tap the garment at the front to open it, or **Style it** to build an outfit around it.

Write down a garment's **fabric**, such as "linen" or "80% wool, 20% nylon", and its page shows a few words on washing, drying and ironing. A blend is treated like its most delicate fibre. They are a guide, so the label sewn inside wins, and washing instructions saved in the notes replace them.

Press **Wore it today** on a garment or an outfit to count a wear. **Undo** takes it back. Outfits ticked as worn in the calendar count too, and the same outfit counts once a day. A garment's page also shows the outfits it is in, and **Style it** builds a new one around it.

To change several garments at once, choose **Select** in the **⋯** menu.

**Insights**, in the same menu, measures how often you wear your clothes:

- **Most worn** hangs each garment beside a tape measure with a mark for every wear. With five garments or fewer it shows all of them, and you can tap **Wore it today** right there.
- **Past 12 months** is a quilt with a patch for each day, in the colours you wore. Point at or tap a patch to see that day's clothes.
- **Everything on one rail** sorts your whole wardrobe by category, by colour or by when you last wore it.
- **Waiting for an outing** lists what you have never worn, or not for a year, and can build an outfit around each piece.
- **Best cost per wear** shows how far the price per wear has come down, and what the next wear brings it to.

<img src="images/insights.webp" alt="Wardrobe insights: the most worn garments on a rail, each beside a tape measure marked with its wears" width="820" />

## Selling and donating

Open **Sell or donate** in the wardrobe's **⋯** menu. To set something aside, choose **Sell** or **Donate** in the **⋯** menu on its page, or press **Choose clothes** to pick several at once. It stays in your wardrobe with a badge, but Raeve stops suggesting outfits with it.

Clothes to sell get a listing: a title, a description and hashtags written from the garment's details, and a square photo of the cut-out on a plain background. Pick the condition, set a price and change the wording as you like. It saves by itself, and **Write it again** goes back to Raeve's version. Then copy the text, save the photos and paste them into Marketplace, Depop or anywhere else. Raeve doesn't post anything, needs no AI for this, and never puts your notes in a listing. **Photo as taken** offers the original photo, for showing wear that the clean-up may have smoothed out.

Press **Sold it** or **Donated it** once it has gone. It leaves your wardrobe and insights, but stays in the outfits it was part of, and **Back to wardrobe** undoes it.

Raeve also asks **Still want these?** about clothes that have gone unworn for six months, or a year for coats and anything tagged with a season. It counts from the day a garment was added to Raeve and only speaks up if you have been recording wears on at least 20 days since then. **Keep** stops it asking about that garment for as long again.

## Outfits

**Build outfit** dresses a look in front of you: tap a piece to put it on, tap it again to take it off, or use the arrows to try the next one. A second top takes the first one's place unless you tick **Wear more than one of these**, and **Finish it for me** fills in the rest. With two tops on, a tee goes under a shirt and a shirt under a jumper, going by their names. Saved outfits are laid out as they would be worn, on a card that picks up a colour from the clothes.

**Surprise me** builds a complete outfit from the clothes you have available. It matches colours, keeps the pieces about equally dressy, prefers clothes you haven't worn lately, and dresses for today's weather once you add your town in **Settings**. Fabrics count too: linen for hot days, wool for cold ones, and no suede or silk in the rain. Tap a piece to keep it when you shuffle again, or choose **Change it myself** to carry on in the builder.

Give a suggestion a thumbs up or down, here or in **Plan my week**, and Raeve learns which clothes and colours you like together. An outfit you turn down rarely comes back, and one you like comes up a little more often. Press the same thumb again to take it back. Everyone's taste is their own, it works without AI, and **Settings** has a button to start over.

<img src="images/suggestion.webp" alt="Today's suggestion: a yellow tee, mustard pleated skirt, biker jacket, lace-ups and beanie, with the reason for the choice" width="820" />

### Recreate a look

Seen an outfit you like? Press **Recreate a look** on the Outfits page (on a phone, under the plus) and add a photo or a screenshot. Raeve finds what is worn in it, picks the closest thing you own for each piece, and says what is missing. Tap another garment to swap it in, leave a piece out, or put a missing one on the wishlist. **Save as outfit** keeps the result.

This happens on the computer Raeve runs on, and the photo is forgotten within 12 hours. It works best with one person, head to toe, or clothes laid out apart from each other. A T-shirt under a jacket is usually missed, and several people in one photo get mixed up. With an AI service switched on in Settings, **Look closer** finds layers and small things too. Only that button sends the photo to the service, whole, including anyone in it.

## Planning the week

The calendar shows the outfits planned for each day. Press the plus on a day to pick a saved outfit for it, and **Worn?** once you have worn one. To move an outfit, drag it by its dots to another day, or tap the dots and choose the day. The month below shows what you wore and planned.

<img src="images/calendar.webp" alt="The outfit calendar with a planned outfit under each day" width="820" />

**Plan my week**, on the calendar page, does the same for the next seven days. It follows each day's forecast, gives clothes a rest between wears, skips days you have already planned, and never picks a shared garment somebody else is wearing that day. Swap any day, drag two days' dots to trade them, or tap an outfit to leave that day empty, then save.

<img src="images/plan-my-week.webp" alt="Seven days of suggested outfits, each with its forecast and a button to swap it" width="820" />

### Big events

For a wedding, a party or a dinner, press **Add an event** on the calendar page, in the plus menu, or after pressing the plus on a day. Give it a name, a kind and a day, then add a few outfits: saved ones, one you build, or one Raeve suggests for it.

They line up side by side, each with the date it was last worn. Raeve points out clothes you already wore to the last event of that kind, anything in the wash or lent out, and pieces still on your wishlist. **Wear this one** puts the outfit in the calendar on the day, and choosing another swaps it.

**What you wore last time** shows your outfits from earlier events of the same kind. You can add events that are over too, and press **I wore this**. When a day in **Plan my week** has an event, its suggestion starts unticked.

### Morning reminder

**Morning reminder**, at the bottom of the calendar, sends the day's outfit as a notification. It needs a secure address, as explained in [Phones and tablets](setup.md#phones-and-tablets).

## Reading photos with AI

This is optional and off until you switch it on. By default Raeve reads colours from your photos itself and sends them nowhere. In **Settings** you can also switch on an AI service that notes each garment's pattern, style, warmth and dressiness:

| Service                   | Where photos go                         | Needs                                                         |
| ------------------------- | --------------------------------------- | ------------------------------------------------------------- |
| Claude, ChatGPT or Gemini | To that company, billed to your account | An API key                                                    |
| Ollama                    | Nowhere outside your network            | [Ollama](https://ollama.com) and a model that can read images |

Photos are only sent when you press **Read photos**, and each one is read once. API keys are stored unencrypted in the database, so keep your data folder private. If Raeve runs in Docker, use `http://host.docker.internal:11434/v1` to reach Ollama on the same machine.

Ollama doesn't have to run on the same computer as Raeve, and an older laptop will struggle with image models. To use a faster computer at home, set `OLLAMA_HOST=0.0.0.0` there so it accepts connections from your network, then enter `http://<its address>:11434/v1` in Settings.

Forecasts come from [Open-Meteo](https://open-meteo.com), which receives your town's position rounded to about 10 km.

## Collections and look books

A collection groups outfits by season, trip or mood.

<img src="images/collections.webp" alt="Collections, each with its outfits laid out side by side" width="820" />

**Share** on an outfit, or **Look book** on a collection, makes pages to save or send. Choose sunlight, magazine cover, scrapbook, studio, close-ups or pop, change the title of an outfit's page, and decide whether to name the pieces. A collection gets a cover and one page per outfit, and can be saved as one PDF. Colours and layout change from page to page. The pictures don't mention Raeve anywhere.

Photos that couldn't be cut out are shown large, side by side, so an outfit of plain photos still makes a tidy page.

<img src="images/look-book.webp" alt="A look book page in the magazine cover style, with the other styles to choose from" width="820" />

Pages are drawn on the computer Raeve runs on and shared as pictures, never as links, because friends can't open an address in your home. The **Share** button on that page only appears on secure (`https`) addresses. Elsewhere, use **Save picture**, or press and hold the picture on a phone.

## Packing lists

<img src="images/packing.webp" alt="A packing list on a phone: an open suitcase with six of eleven things packed" width="300" />

Open **Packing lists** from the Collections page, or from the menu on a phone. Give the trip its dates and Raeve offers the outfits planned for those days. You can also add garments, outfits, whole collections, and other things such as a phone charger.

Tapping a garment packs it: it drops into the suitcase at the top. Back home, **Unpack** unticks the list and makes the clothes available again.

## Profiles

<img src="images/profiles.webp" alt="Who's dressing? Two name tags on a rail, Alex and Sam, and a blank one for adding a person" width="820" />

Profiles give each person in the household their own wardrobe, outfits, calendar and insights. Open `/profiles`, or **Profiles** in the menu on a phone, and write a name on the blank tag. Everything already in Raeve moves to the first profile you add.

- Tick **Share with everyone in the household** on a garment to let everyone see it and use it in outfits.
- Profiles have no passwords, so anyone using Raeve can open any of them. For separate logins, set `AUTH_ENABLED=true` instead. The two can't be used together.
- When you delete a profile, you choose whether to move its things to someone else or delete them.

## Backups

**Export / Import** (`/wardrobe/data`) downloads one `.zip` with everything in your wardrobe, photos included, along with what an AI service noted about each photo and your thumbs up and down. Outfit suggestion settings are left out, so an AI key never ends up in that file; enter it again after moving to a new computer. Restoring only adds what is missing: garments and outfits you still have are left as they are. Older `.json` exports can still be imported.

With SQLite, Raeve also keeps its own copies in `DATA_PATH/backups`: one a day for the last seven days, and one before any upgrade that changes the database. These sit on the same drive as the originals, so set `BACKUP_PATH` to another drive to survive a disk failure. `DAILY_BACKUP_ENABLED=false` turns the daily copies off. Postgres needs its own backups, such as `pg_dump`.

The copies are complete databases, saved AI keys included, so treat the folder as privately as `DATA_PATH` itself.

To go back to one of those copies:

1. Stop Raeve, and keep a copy of your current data folder.
2. Delete `sqlite3.db`, `sqlite3.db-wal` and `sqlite3.db-shm` from `DATA_PATH`.
3. Copy `sqlite3.db` from the dated folder, and everything in `backups/photos`, into `DATA_PATH`.
4. Start Raeve.
