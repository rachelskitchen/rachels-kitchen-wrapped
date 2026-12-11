// Precomputes a "Popular with other X fans" lookup, run once (re-run
// whenever Purchase data changes materially) rather than live per page view
// — it has to scan the whole Purchase table to build it.
//
// Deliberately modest in what it claims: cross-member "shared favorite"
// co-occurrence turned out to be dominated by whatever's broadly popular
// (confirmed by hand against the real data), so this only ever says
// "popular with fans of X," never "customers like you," and only for
// favorites with enough members behind them to mean something.
//
// Reuses buildTickets/countItems from stats.ts — the same per-ticket
// "which line is the real dish" logic the live favoriteItem is computed
// with — rather than raw line-item frequency, which let build-your-own
// ingredient lines (a condiment, a cheese, a protein choice) through as if
// they were dishes in their own right.
//
// Usage: npx tsx prisma/generate-item-recommendations.ts
import { PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";
import { buildTickets, countItems, isExcludedFromTopItems, normalizeItemKey } from "../src/lib/stats";
import { findMenuEntry } from "../src/lib/menu-images";

const prisma = new PrismaClient();

// A favorite shared by only a handful of members isn't a real enough
// sample to make a claim from.
const MIN_FANS = 20;

// A smoothie or juice is a perfectly real favorite - the live page's own
// "Your #1 this year" allows one, and this lookup is keyed off exactly that
// value, so filtering drinks out of who counts as a "favorite" here (as an
// earlier version of this script did) left every smoothie/juice fan with
// no recommendation at all, silently. What's NOT worth recommending is
// another drink - "people who order a smoothie also get a smoothie" is
// uninteresting - so that exclusion is applied below, only to the
// suggested items, not to who's eligible to be a favorite.
const DRINK_PATTERN = /smoothie|fountain drink|\blatte\b|\btea\b|coffee|\bsoda\b|juice|lemonade/i;
function isDrink(name: string): boolean {
  return DRINK_PATTERN.test(name);
}

async function main() {
  console.log("Loading purchases...");
  const rows = await prisma.purchase.findMany({ orderBy: { ticketDate: "asc" } });

  // "Rachel's Kitchen Express on Sunset" (location "Sunset") closed - its
  // own "Express"-prefixed item names (and a few Sunset-only items with no
  // such prefix, like the Cheesy Chicken Breakfast Burrito) still show up
  // as someone's real favorite, which is fine, but suggesting one to try
  // in 2027 makes no sense once nowhere sells it. An item earns a spot here
  // only if it was also ever rung up somewhere still open.
  const availableAtOpenLocation = new Set<string>();
  for (const row of rows) {
    if (row.location !== "Sunset" && row.location !== "Other") {
      availableAtOpenLocation.add(normalizeItemKey(row.itemName));
    }
  }

  console.log("Grouping by member...");
  const byEmail = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byEmail.get(row.email);
    if (list) list.push(row);
    else byEmail.set(row.email, [row]);
  }

  // Each member's real dish counts (not raw line items, not drinks), keyed
  // by normalized name, with the display map built from countItems' own
  // title-cased form so results are never left in the ALL CAPS some online
  // orders are logged in.
  const favoriteOf = new Map<string, string>();
  const dishesOf = new Map<string, Map<string, number>>();
  const canonicalDisplay = new Map<string, string>();
  for (const [email, purchases] of byEmail) {
    const itemCounts = [...countItems(buildTickets(purchases)).entries()].filter(
      ([key]) => !isExcludedFromTopItems(key)
    );
    if (itemCounts.length === 0) continue;
    for (const [key, v] of itemCounts) canonicalDisplay.set(key, v.display);
    const ranked = itemCounts.sort((a, b) => b[1].count - a[1].count);
    favoriteOf.set(email, ranked[0][0]);
    dishesOf.set(email, new Map(ranked.map(([key, v]) => [key, v.count])));
  }

  const favoriteCounts = new Map<string, number>();
  for (const fav of favoriteOf.values()) favoriteCounts.set(fav, (favoriteCounts.get(fav) ?? 0) + 1);

  console.log(`Found ${favoriteCounts.size} distinct favorites, computing co-occurrence...`);

  // A limited-time or discontinued item isn't worth suggesting for next
  // year, and findMenuEntry's fuzzy match against the real current menu
  // (src/lib/menu-images.ts) is already how the rest of the app tells a
  // real menu item from a seasonal one-off — reused here as that check.
  // It also gives back the menu's own clean name, which matters because
  // a raw ticket's "Half Cobb Salad" or "EXPRESS CHINESE CHICKEN SALAD"
  // still fuzzy-matches the real "Cobb Salad" / "Chinese Chicken Salad"
  // photo - recommending it under its own odd raw name read like a
  // different, oddly-named dish rather than the familiar one. Grouping
  // by that clean name also merges raw variants of the same dish (a half
  // portion and a full one) instead of suggesting both.
  function rankByMenuName(counts: Map<string, number>, max: number): string[] {
    const byMenuName = new Map<string, number>();
    for (const [item, n] of counts) {
      if (!availableAtOpenLocation.has(item)) continue;
      const display = canonicalDisplay.get(item) ?? item;
      const entry = findMenuEntry(display);
      if (!entry || isDrink(entry.name)) continue;
      byMenuName.set(entry.name, (byMenuName.get(entry.name) ?? 0) + n);
    }
    return [...byMenuName.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name)
      .slice(0, max);
  }

  const result: Record<string, string[]> = {};
  for (const [favorite, memberCount] of favoriteCounts) {
    if (memberCount < MIN_FANS) continue;

    const coCounts = new Map<string, number>();
    for (const [email, favoriteKey] of favoriteOf) {
      if (favoriteKey !== favorite) continue;
      const dishes = dishesOf.get(email)!;
      for (const [item, n] of dishes) {
        if (item === favorite) continue;
        coCounts.set(item, (coCounts.get(item) ?? 0) + n);
      }
    }
    // Keeps up to 6, not just the 2 actually shown: the live page filters
    // out whichever of these a given member already has in their own Top
    // Items (no point suggesting what they already order), so there need
    // to be backups left for a member who already has one or two of the
    // top global picks.
    const top = rankByMenuName(coCounts, 6);
    if (top.length > 0) result[favorite] = top;
  }

  // A favorite with too few fans behind it never gets an entry above, which
  // used to mean no recommendation at all for anyone whose favorite is that
  // rare (or whose fan-backed picks turn out to already be their own) -
  // stored under this reserved key (never a real dish's normalized name) as
  // a fallback: whatever's broadly popular across every member, regardless
  // of favorite, so there's always something to fall back to. Keeps more
  // candidates (10) than any per-favorite list since it's the last resort
  // for potentially many different members' already-ordered dishes.
  const globalCounts = new Map<string, number>();
  for (const dishes of dishesOf.values()) {
    for (const [item, n] of dishes) {
      globalCounts.set(item, (globalCounts.get(item) ?? 0) + n);
    }
  }
  result["__fallback__"] = rankByMenuName(globalCounts, 10);

  const outPath = path.join(__dirname, "../src/lib/item-recommendations.json");
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2) + "\n");
  console.log(`Wrote ${Object.keys(result).length} item recommendation(s) to ${outPath}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
