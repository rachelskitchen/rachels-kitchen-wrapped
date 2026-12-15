// Precomputes a "Popular with other X fans" lookup, run once (re-run
// whenever Purchase data changes materially) rather than live per page view
// — it has to scan the whole Purchase table to build it.
//
// Deliberately modest in what it claims: cross-member "shared favorite"
// co-occurrence turned out to be dominated by whatever's broadly popular
// (confirmed by hand against the real data), so this only ever says
// "popular with fans of X," never "customers like you" - and only when
// there's a real "other fan" to back that claim (see MIN_FANS below), never
// a generic "popular with everyone" fallback for a favorite too rare to
// have one.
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
import {
  buildTickets,
  compareByCountThenName,
  countItems,
  isExcludedFromPurchases,
  isExcludedFromTopItems,
  normalizeItemKey,
} from "../src/lib/stats";
import { findMenuEntry, isCateringMenuEntry } from "../src/lib/menu-images";

const prisma = new PrismaClient();

// Below this there's no "other" fan to speak of - the one-member case
// would mean "popular with other X fans" is really just "this one
// person's own order history," which isn't a real claim. 2 is the floor
// that keeps the claim true, not a sample-size bar; a rare dish still
// deserves its own genuine recommendation over no recommendation at all.
const MIN_FANS = 2;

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

// Same idea as isDrink, for the catering tray/platter entries in
// menu-images.ts (findMenuEntry's matched name, never a raw ticket name -
// see that file) - a real favorite and Top Item photo for whoever orders
// catering, but "popular with other X fans: Pasta [tray]" reads like a
// personal suggestion for a dish, not an office order.
const isCatering = isCateringMenuEntry;

async function main() {
  console.log("Loading purchases...");
  const rows = (await prisma.purchase.findMany({ orderBy: { ticketDate: "asc" } })).filter(
    (p) => !isExcludedFromPurchases(p.itemName)
  );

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
  // The matched photo file, straight from countItems' own resolution - not
  // re-derived later by calling findMenuEntry again on the already-resolved
  // display name. That re-lookup isn't guaranteed to find the same entry: a
  // display override like "Pasta Serves" -> "Pasta" (see menu-images.ts)
  // only matches by way of "Serves," a word the display itself no longer
  // carries, so a second lookup on "Pasta" alone would come up empty.
  const canonicalImage = new Map<string, string | null>();
  for (const [email, purchases] of byEmail) {
    const itemCounts = [...countItems(buildTickets(purchases)).entries()].filter(
      ([key]) => !isExcludedFromTopItems(key)
    );
    if (itemCounts.length === 0) continue;
    for (const [key, v] of itemCounts) {
      canonicalDisplay.set(key, v.display);
      canonicalImage.set(key, v.image);
    }
    const ranked = itemCounts.sort((a, b) => compareByCountThenName(a[1], b[1]));
    favoriteOf.set(email, ranked[0][0]);
    dishesOf.set(email, new Map(ranked.map(([key, v]) => [key, v.count])));
  }

  // Two raw favorites can be the exact same dish under different ticket
  // text - "Pasta Serves 12-15" vs "Catering Half Pan Pasta," or "Cobb
  // Salad" vs "Half Cobb Salad" - and counting fans per raw spelling (as
  // this used to) could leave a dish's fans split across several
  // under-MIN_FANS groups, even one a member short of the floor despite
  // having plenty of real fans overall. Grouping by the same photo
  // findMenuEntry already uses fixes that: every raw spelling of one dish
  // is counted, and recommended from, together. Grouping on the matched
  // photo file, not the display name - the four pasta entries ("Pasta,"
  // "Pan Pasta," "Pasta Package," "Dinner Pasta") are four different
  // display names for one photo, and by name they'd still end up as
  // separate groups. A raw key with no menu match (an off-menu or seasonal
  // item) falls back to grouping by itself, same as before.
  function groupKeyOf(rawKey: string): string {
    return canonicalImage.get(rawKey) ?? rawKey;
  }

  const groupMembers = new Map<string, string[]>(); // groupKey -> emails
  const rawKeysOfGroup = new Map<string, Set<string>>(); // groupKey -> raw favorite keys
  for (const [email, favorite] of favoriteOf) {
    const groupKey = groupKeyOf(favorite);
    (groupMembers.get(groupKey) ?? groupMembers.set(groupKey, []).get(groupKey)!).push(email);
    (rawKeysOfGroup.get(groupKey) ?? rawKeysOfGroup.set(groupKey, new Set()).get(groupKey)!).add(favorite);
  }

  console.log(`Found ${new Set(favoriteOf.values()).size} distinct favorites (${groupMembers.size} dishes), computing co-occurrence...`);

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
      if (!entry || isDrink(entry.name) || isCatering(entry.name)) continue;
      byMenuName.set(entry.name, (byMenuName.get(entry.name) ?? 0) + n);
    }
    return [...byMenuName.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name)
      .slice(0, max);
  }

  const result: Record<string, string[]> = {};
  for (const [groupKey, members] of groupMembers) {
    if (members.length < MIN_FANS) continue;

    const coCounts = new Map<string, number>();
    for (const email of members) {
      const dishes = dishesOf.get(email)!;
      for (const [item, n] of dishes) {
        if (groupKeyOf(item) === groupKey) continue;
        coCounts.set(item, (coCounts.get(item) ?? 0) + n);
      }
    }
    // Keeps up to 6, not just the 2 actually shown: the live page filters
    // out whichever of these a given member already has in their own Top
    // Items (no point suggesting what they already order), so there need
    // to be backups left for a member who already has one or two of the
    // top global picks.
    const top = rankByMenuName(coCounts, 6);
    if (top.length === 0) continue;
    // Every raw spelling in this dish's group gets the same list - the
    // live lookup is keyed by each member's own raw favorite text (see
    // recommendationsFor in stats.ts), not by this group's clean name.
    for (const rawKey of rawKeysOfGroup.get(groupKey)!) result[rawKey] = top;
  }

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
