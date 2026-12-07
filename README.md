# Rachel's Kitchen Wrapped

A personal "year in review" page for Rachel's Kitchen members — like Spotify
Wrapped, but for everything they've ordered. Each member gets a unique link
(e.g. `https://.../member-offer?member=their.email%40example.com`) that looks
up their purchase history and shows total spent, visit count, favorite order,
and home location.

## Running it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## The data

Purchase history comes from a one-time CSV export (Como loyalty platform —
"Item Sales" report), loaded into a local SQLite database. To reload it with
a fresh export:

```bash
npx prisma db push          # (re)create the database from the schema
npx tsx prisma/import-csv.ts "<path to the CSV file>"
```

Rows with no member email attached (guest/cash sales) are skipped, since
there's no one to attribute them to.

## Known data quirks

- Online orders are logged in ALL CAPS, in-store orders in Title Case — the
  stats code normalizes these so they count as the same item.
- Build-your-own items (like salads) log every ingredient as its own line
  item, so "favorite item" can sometimes surface an ingredient (e.g.
  "Avocado") rather than the dish itself.
