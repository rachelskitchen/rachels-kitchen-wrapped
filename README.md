# Rachel's Wrapped

A personal "year in review" page for Rachel's Kitchen members — like Spotify
Wrapped, but for everything they've ordered. Each member gets a unique link
(e.g. `https://.../member-offer?member=<their Como Member ID>`) that looks
up their purchase history and shows total spent, visit count, favorite order,
and home location.

## Running it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. Needs a `DATABASE_URL` (and `DATABASE_URL_UNPOOLED`)
pointing at the Neon Postgres database — see `.env` (gitignored; pull the
values from the Neon dashboard or `neon deploy`).

## Admin page

`/admin` shows how many Wrapped links have been opened, broken down by
outcome (regular, sunset-only, win-back, not found), plus a log of recent
opens. It's gated by a single shared password — set `ADMIN_PASSWORD` in
`.env` locally and as a Vercel environment variable for the live site.
Logging in sets a 30-day cookie; "Log out" clears it.

## The data

Purchase history has come from two different exports so far — only load the
one that matches your current data, not both:

- `prisma/import-csv.ts` — the Como "Item Sales" CSV report (has item-level
  price/discount, but only includes purchases with a member attached — no
  location info for guest sales).
- `prisma/import-xlsx.ts` — the "data_explorer purchase" spreadsheet export
  (every row has a member, but no item price/discount, and location has to be
  resolved from a Location ID — see the mapping table in that file).

Both wipe the existing purchase data and replace it, so a database only ever
holds one export's worth of history.

Links are keyed on Como Member ID, not email, so every import also needs a
"Member IDs" export (email + Como Member ID) to match against — pass its path
as a second argument:

```bash
npx prisma db push                                                      # sync the database to the schema
npx tsx prisma/import-xlsx.ts "<path to purchase file>" "<path to Member IDs file>"
```

If a purchase import was run without the Member IDs file (or before this was
added), backfill it separately:

```bash
npx tsx prisma/backfill-como-member-id.ts "<path to Member IDs file>"
```

## Email campaign images

Como email campaigns can show a different image per recipient via a "Dynamic
Url" field, which Como fetches at send time. Two endpoints serve that:

- `/api/favorite-item-photo?member=<Como Member ID>` — redirects to a static
  photo of the member's single favorite item.
- `/api/go-to-order-collage?member=<Como Member ID>` — renders a one-off
  banner image (600×350) per member: a cloud of their own order photos sized
  by how often they ordered each one, captioned with their favorite item so
  the wording always matches whichever photo is biggest. Built with
  `next/og`'s `ImageResponse`; photos and fonts are read straight off disk
  and inlined, since `ImageResponse` can't fetch image URLs back from its own
  host (Next's SSRF guard blocks that). This same image is also embedded
  directly on the member-offer page itself (as "Your top items"), so add
  `&holiday=1` to get the seasonal backdrop version (a gloved hand holding
  the card against a curtain) — leave it off for the page's own embed, or
  it'll show there too.

Both fall back to the logo when the member isn't found.

## Known data quirks

- Online orders are logged in ALL CAPS, in-store orders in Title Case — the
  stats code normalizes these so they count as the same item.
- Build-your-own items (like salads) log every ingredient as its own line
  item. When item prices are available, "favorite item" uses the highest-
  priced line per visit to find the actual dish ordered; without prices
  (the xlsx export), it falls back to counting every line, so an ingredient
  can occasionally outrank the dish itself.
- The xlsx export tags some locations `[NOT TO BE BILLED]` — that's just an
  internal note about avoiding double-billing between online ordering and the
  physical location, not test data, so those purchases are counted normally.
- A handful of xlsx rows (location ID `123`, a handful of rows) couldn't be
  matched to a known location and are labeled "Other".
