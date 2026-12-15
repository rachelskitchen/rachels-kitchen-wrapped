import { PrismaClient } from "@prisma/client";
import { findMenuEntry, isCateringMenuEntry } from "./menu-images";
import itemRecommendations from "./item-recommendations.json";

const prisma = new PrismaClient();

// The purchase export logs the same physical restaurant under different
// names depending on whether the order was placed in-store or online.
// This maps every variant down to one display name.
const LOCATION_DISPLAY_NAMES: Record<string, string> = {
  "The Star": "The Star",
  "Rachel's Kitchen at the Star (Online)": "The Star",
  "The District": "The District",
  "Rachel's Kitchen at The District (Online)": "The District",
  "The Trails": "The Trails",
  "Rachel's Kitchen at the Trails (Online)": "The Trails",
  "Hualapai": "Hualapai",
  "Rachel's Kitchen on Hualapai (Online)": "Hualapai",
  "Centennial Hills": "Centennial Hills",
  "Rachel's Kitchen at the Centennial Hills (Online)": "Centennial Hills",
  "Town Square": "Town Square",
  "Rachel's Kitchen at Town Square (Online)": "Town Square",
  "Rachel's Kitchen Express on Sunset": "Sunset",
  "Rachel's Kitchen Express on Sunset (Online)": "Sunset",
  "McCarran International Airport Terminal 1 - D Gates": "Harry Reid International Airport",
  // McCarran was renamed Harry Reid International in 2021. Purchases
  // imported before this rename stored "The Airport" directly as the
  // location (see prisma/import-xlsx.ts) - normalized here too so those
  // older rows don't need a database backfill to show the current name.
  "The Airport": "Harry Reid International Airport",
};

function displayLocation(raw: string): string {
  return LOCATION_DISPLAY_NAMES[raw] ?? raw.replace(/\s*\(Online\)\s*$/i, "");
}

// Without a price per line, there's no way to rank a ticket's items by
// value, so for build-your-own orders (salads, bowls) we look for a line
// that names an actual dish (it's almost always listed alongside its
// ingredients) rather than treating every ingredient as equally likely to
// be "the order."
const DISH_KEYWORDS = [
  "salad", "wrap", "sandwich", "bowl", "burrito", "smoothie", "burger",
  "scramble", "pasta", "panini", "quesadilla", "platter", "melt", "club",
  "omelet", "latte", "parfait", "oatmeal", "pancake", "waffle", "toast",
  "tea", "lemonade", "coffee", "fountain drink", "juice", "soda", "cookie",
  "brownie", "fettuccine", "alfredo",
];

// A size label like "Medium (16 oz)" is a modifier on whatever drink it rode
// in with, never an order on its own — it should never win "favorite item",
// even when nothing else on that ticket matches a dish keyword.
const SIZE_LABEL_PATTERN = /^(mini|small|medium|regular|large|x-?large)\s*\(/i;

// A bare "Medium Platter (serves up to 15)" or "Large Platter (serves up to
// 30)" names only a catering tray size, no specific dish - unlike "Cookie
// Platter," "Dessert Bar Platter," or the breakfast/sandwich-and-wrap
// platters (e.g. "8-10 Breakfast Burr/Wrap Platter"), which all lead with an
// actual food name and stay countable. "Lunch/Dinner Platter" is the same
// problem in a different shape: a meal-time slot, not a dish. Confirmed
// against every "platter" line in the real data - these are the only ones
// naming no food at all.
const GENERIC_PLATTER_PATTERN = /^(mini|small|medium|regular|large|x-?large)\s*platter\b|^lunch\s*\/?\s*dinner\s*platter$/i;

function looksLikeDish(name: string): boolean {
  const lower = name.toLowerCase();
  return DISH_KEYWORDS.some((kw) => lower.includes(kw));
}

function isSizeLabel(name: string): boolean {
  return SIZE_LABEL_PATTERN.test(name.trim());
}

// A catering line sometimes carries its own "Catering" word ("Catering
// Salad," "Medium Salad Catering"), a batch size ("(Serves Up To 20)," a
// bare trailing "45-50"), or a per-container unit ("(Per Traveler),"
// "(Per Gallon)") - a real signal that this is a catering order, but not
// part of the dish's own name, and without stripping it the same tray
// ordered in two different batch sizes across visits would count as two
// different "dishes" instead of one. Run on the RAW name, before
// findMenuEntry, so a tray whose cleaned name happens to match an ordinary
// menu item (e.g. "Catering Fruit Salad 17-20" -> "Fruit Salad") still
// carries its catering signal forward instead of losing it the moment it
// resolves to a shared name.
const CATERING_BATCH_PATTERN = /\s*\((?:serves up to \d+|per (?:traveler|gallon))\)/gi;
const CATERING_WORD_PATTERN = /\bcatering\b/i;
const TRAILING_SERVING_RANGE_PATTERN = /\s+\d{1,3}-\d{1,3}$/;

function stripCateringNoise(name: string): { clean: string; isCatering: boolean } {
  let clean = name.replace(CATERING_BATCH_PATTERN, "");
  let isCatering = clean !== name;
  if (CATERING_WORD_PATTERN.test(clean)) {
    clean = clean.replace(CATERING_WORD_PATTERN, "");
    isCatering = true;
  }
  if (TRAILING_SERVING_RANGE_PATTERN.test(clean)) {
    clean = clean.replace(TRAILING_SERVING_RANGE_PATTERN, "");
    isCatering = true;
  }
  clean = clean
    .replace(/(\S)\(/g, "$1 (")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { clean, isCatering };
}

// A fountain drink refill, a side item (every raw POS name for one starts
// with "SIDE ", e.g. "SIDE Toast", "SIDE Fries"), or "Chop My Salad" (a
// modifier line - asking to have an already-ordered salad chopped, not a
// dish of its own) is too incidental to spotlight as someone's "favorite"
// or list as a Top Item - distinctItemsCount excludes them too, so "Dishes
// tried" never outnumbers what Top Items could actually show a photo of.
//
// Curry Chicken Salad/Wrap (any portion - "Half Curry Chicken Salad" too)
// is excluded for a different reason: asked to keep it out of the wrapped
// experience entirely, not just out of recommendations. It was never
// registered with a menu photo, so it already couldn't be suggested as a
// recommendation (see rankByMenuName in
// prisma/generate-item-recommendations.ts, which only ever suggests a
// registered menu item) - but a curry fan still got their own favorite/Top
// Item placeholder and still had their curry purchases drive real
// recommendations for *other* dishes. This cuts curry out everywhere that
// filter reaches: it can no longer be anyone's displayed favorite or Top
// Item, no longer counts toward "Dishes tried," and - since both this
// live page and the recommendation generator build their favorite/Top
// Item lists through this same filter - a curry order can no longer be
// the favorite a recommendation list gets generated for, either.
export function isExcludedFromTopItems(normalizedKey: string): boolean {
  return (
    normalizedKey.includes("fountain drink") ||
    normalizedKey.startsWith("side ") ||
    normalizedKey === "chop my salad" ||
    normalizedKey.includes("curry") ||
    // A "Gluten Free Pasta" (or "Gluten-Free Pasta") line is an extra,
    // smaller tray added alongside an already-ordered Pan Pasta tray, for
    // guests who need it - confirmed against every occurrence in the real
    // data, it never appears without a Half/Full Pan Pasta line on the same
    // ticket. Counting it as its own separate "favorite dish" would double
    // count the same pasta order as two different items.
    /^gluten[- ]free pasta$/.test(normalizedKey) ||
    GENERIC_PLATTER_PATTERN.test(normalizedKey) ||
    // "Yes, I need disposables," "Catering Disposables," "No Disposables" -
    // a catering order form's own plates/napkins question, never a dish,
    // confirmed against every "disposable" line in the real data.
    normalizedKey.includes("disposable") ||
    // A bare "COOKIES" line rides alongside an already-counted "Assorted
    // Cookies (serves up to N)" line on every one of its 6 occurrences in
    // the real data - a redundant category header, not a second dish.
    normalizedKey === "cookies"
  );
}

// A gift card purchase ("Gift Card", "Holiday Promo Gift Card") isn't a
// meal, and beer/wine (sold by brand or varietal, never literally "Beer" or
// "Wine" - confirmed against the real item names: Lager, Stout, Pale Ale,
// Pinot Grigio/Noir, Cabernet Sauvignon, Chardonnay, Sauvignon Blanc,
// Champagne, Mimosa) isn't food - neither belongs as anyone's "favorite," a
// Top Item, or a recommendation candidate, or (when it's the only line on a
// ticket) counting as a visit at all. Filtered out of a member's purchases
// up front, before tickets are even built, so it disappears from every
// count and list that follows rather than needing its own exclusion at
// each one.
//
// Matches "pale ale" as a phrase, not a bare "ale" - every real ale item is
// "Pale Ale" or "Sierra Nevada Pale Ale," and a bare \bale\b would also
// catch an unrelated, non-alcoholic drink whose name happens to end in the
// word "ale," such as a future "Ginger Ale."
const ALCOHOL_PATTERN = /\b(lager|pale ale|stout|pinot|cabernet|sauvignon|chardonnay|champagne|mimosa)\b/i;
// "Join Rewards Program" and "ComoJoinItem" are Como's own log entries for
// the moment someone enrolls in the loyalty program in-store - not a
// purchase at all, let alone a dish. Same treatment as a gift card: a
// member whose only "purchase" is one of these has made zero real visits,
// not one visit whose favorite item is their own signup.
export function isExcludedFromPurchases(itemName: string): boolean {
  return (
    /gift card/i.test(itemName) ||
    ALCOHOL_PATTERN.test(itemName) ||
    /^join rewards program$/i.test(itemName) ||
    /^comojoinitem$/i.test(itemName)
  );
}

// Online orders are logged in ALL CAPS while in-store orders use Title
// Case, and the same drink or sandwich shows up with and without its
// accents depending on the till ("Acai Berry Smoothie" vs "Açaí Berry
// Smoothie" vs "AÇAÍ BERRY SMOOTHIE", "Jalapeno" vs "Jalapeño") - confirmed
// against the real data that every such pair is the same item, never two
// different ones that happen to share a name. Folding accents to their
// base letter after lowercasing means all of a dish's spellings land on
// one key instead of splitting its count across several, one of which
// could otherwise wrongly look like a second, separate Top Item.
export function normalizeItemKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    // A possessive dish name ("Rachel's", "Protein Lover's") shows up with
    // a curly apostrophe in some exports (Excel/Word auto-correct) and a
    // straight one in others - left unnormalized, the two spellings land
    // on different keys, which silently broke the recommendations lookup
    // for every dish whose stored key happened to use the curly form.
    .replace(/[‘’]/g, "'");
}

// item-recommendations.json is generated once, globally, as "people whose
// favorite is X also order Y and Z" - it knows nothing about any one
// member's own history, so without this a member can get told to try a
// dish they already order regularly (e.g. it's sitting right in their own
// Top Items). Filtering the stored candidates (several are kept per
// favorite for exactly this) against what this member has actually
// ordered keeps the suggestion genuinely new to them.
//
// No generic fallback here on purpose: every entry in the file already
// came from real other fans of that exact favorite (see MIN_FANS in
// prisma/generate-item-recommendations.ts), so a favorite rare enough to
// have no entry, or whose fan-backed picks turn out to already be this
// member's own, simply gets no recommendation shown rather than a
// mislabeled "popular with everyone" claim.
function recommendationsFor(
  favoriteName: string,
  realDishes: [string, { display: string; count: number }][]
): string[] | null {
  const candidates = (itemRecommendations as Record<string, string[]>)[normalizeItemKey(favoriteName)];
  if (!candidates) return null;
  // A raw ticket key like "half cobb salad" never equals the clean "Cobb
  // Salad" a candidate is named after, so matching only on the raw key let
  // a member already eating the half portion get told to try the dish
  // they already have (sometimes their own favorite, restated) - also
  // resolving each of their own real dishes to its own clean menu name
  // (the same resolution a candidate's name already went through when the
  // list was generated) closes that gap.
  const alreadyOrdered = new Set(
    realDishes.flatMap(([key, v]) => [key, normalizeItemKey(findMenuEntry(v.display)?.name ?? v.display)])
  );
  const fresh = candidates.filter((name) => !alreadyOrdered.has(normalizeItemKey(name))).slice(0, 2);
  return fresh.length > 0 ? fresh : null;
}

function toTitleCase(name: string): string {
  // \b\w only sees ASCII letters as "word" characters, so an accented name
  // like "açaí" reads as three separate words to it (ç and í count as
  // breaks), capitalizing the a after ç too - "AçAí" instead of "Açaí".
  // \p{L} covers every Unicode letter, so this capitalizes a letter only
  // when nothing letter-like (or an apostrophe, so "Rachel's" stays put)
  // comes right before it.
  return name
    .toLowerCase()
    .replace(/(?<![\p{L}'’])\p{L}/gu, (c) => c.toUpperCase());
}

export type MemberWrapped = {
  firstName: string;
  email: string;
  visitCount: number;
  distinctItemsCount: number;
  favoriteItem: string;
  favoriteItemImage: string | null;
  // isCatering marks a catering tray/platter (e.g. "Pan Pasta," "Sandwiches &
  // Wraps") so the page can label it "Catering: X" instead of presenting a
  // bulk office order as someone's personal favorite dish.
  topItems: { name: string; count: number; isCatering: boolean }[];
  favoriteLocation: string;
  locationsVisited: number;
  locationStyle: string;
  // Precomputed (see prisma/generate-item-recommendations.ts), not live —
  // deliberately phrased as "popular with fans of X," not "customers like
  // you," since a real personalized signal isn't there in this data. Only
  // ever null, never a generic substitute, when the favorite has no real
  // fan-backed suggestion of its own.
  popularWithFans: string[] | null;
  lastVisit: Date;
};

export type Purchase = Awaited<ReturnType<typeof prisma.purchase.findMany>>[number];
export type Ticket = { location: string; total: number; items: Purchase[] };

export function buildTickets(purchases: Purchase[]): Map<string, Ticket> {
  // Each ticket (one visit) repeats its total across every line item it
  // contains, so group by date + location + total to approximate a visit.
  const tickets = new Map<string, Ticket>();
  for (const p of purchases) {
    const key = `${p.ticketDate.toISOString().slice(0, 10)}|${p.location}|${p.ticketSales}`;
    const ticket = tickets.get(key);
    if (ticket) {
      ticket.items.push(p);
    } else {
      tickets.set(key, { location: p.location, total: p.ticketSales, items: [p] });
    }
  }
  return tickets;
}

// Build-your-own items (salads, bowls) log every ingredient as its own
// line, which would drown out the actual dish - so each ticket is scanned
// for which lines are real, standalone items versus which are just
// modifiers/ingredients riding along with one, and only the real ones are
// counted. A ticket can easily hold more than one real item (a table
// ordering two different salads, a family splitting a sandwich and a
// wrap), so every real item found is counted - never just the single
// "best" one. Where we have a price per line, a priced (or, for a free
// reward redemption, discounted) line is a real item on its own; an
// ingredient/modifier line normally carries no price of its own. Some
// exports don't include item-level pricing at all; there, a dish-keyword
// match (see DISH_KEYWORDS) stands in for "has its own price" instead, and
// a ticket with no priced lines and no dish-keyword match either just
// counts every line, aside from bare size labels ("Medium (16 oz)"),
// which are never a real item on their own.
export function countItems(
  tickets: Map<string, Ticket>
): Map<string, { display: string; count: number; isCatering: boolean; image: string | null }> {
  const itemCounts = new Map<string, { display: string; count: number; isCatering: boolean; image: string | null }>();
  const countItem = (name: string) => {
    // The same dish can be logged under slightly different raw names
    // across tickets (seen in practice: "Smoked Turkey & Avocado" on one
    // visit, "Smoked Turkey & Avocado Sandwich" on another, for what's
    // really one order of the same sandwich) - keying on the raw name
    // alone counted those as two different items. Resolving through the
    // same fuzzy menu match countItem's own callers already use folds any
    // such variant back to the one canonical menu name before it's
    // counted, so this member's "Top Items" shows it once, not twice.
    //
    // The matched entry (name, file) is captured right here, from this one
    // match against the cleaned raw name - a second, later findMenuEntry
    // call on the already-resolved display name isn't guaranteed to
    // rediscover the same entry (a display override like "Pasta Serves" ->
    // "Pasta" only matches by way of "Serves," a word the display itself no
    // longer carries).
    const { clean, isCatering: noiseCatering } = stripCateringNoise(name);
    const entry = findMenuEntry(clean);
    const resolved = entry?.name ?? clean;
    const key = normalizeItemKey(resolved);
    const isCatering = noiseCatering || isCateringMenuEntry(resolved);
    const image = entry ? `/menu-images/${entry.file}` : null;
    const existing = itemCounts.get(key);
    if (existing) {
      existing.count += 1;
      // The same dish can show up both as an individual order and, on
      // another visit, inside a catering tray (e.g. a plain "Fruit Salad"
      // and a "Catering Fruit Salad 17-20" both resolve here) - once either
      // occurrence is catering, the merged entry is too, rather than losing
      // that signal to whichever occurrence happened to be counted first.
      existing.isCatering = existing.isCatering || isCatering;
    } else {
      itemCounts.set(key, { display: toTitleCase(resolved), count: 1, isCatering, image });
    }
  };
  for (const ticket of tickets.values()) {
    const pricedLines = ticket.items.filter((p) => (p.itemPrice ?? 0) > 0 || (p.itemDiscount ?? 0) > 0);
    if (pricedLines.length > 0) {
      for (const p of pricedLines) countItem(p.itemName);
    } else {
      const dishCandidates = ticket.items.filter((p) => looksLikeDish(p.itemName));
      if (dishCandidates.length > 0) {
        for (const p of dishCandidates) countItem(p.itemName);
      } else {
        for (const p of ticket.items) {
          if (!isSizeLabel(p.itemName)) countItem(p.itemName);
        }
      }
    }
  }
  return itemCounts;
}

// A genuine tie for #1 - not close, the exact same count - is common (a
// 1-2-visit member who ordered two different dishes once each) and which
// one a DB query happens to list first isn't a meaningful answer, just
// row order. That matters beyond display: this page and the offline
// recommendation generator (prisma/generate-item-recommendations.ts) run
// their own separate queries, and if each broke a tie by row order alone
// they could each pick a *different* side of the same tie - leaving a
// tied member's own favorite without the matching precomputed
// recommendation the other side got. Breaking the tie alphabetically by
// display name instead is arbitrary, but it's the same arbitrary answer
// every time, from both places - exported so the generator can sort its
// own favorites the same way.
export function compareByCountThenName(
  a: { count: number; display: string },
  b: { count: number; display: string }
): number {
  if (b.count !== a.count) return b.count - a.count;
  return a.display.localeCompare(b.display);
}

// Como sends different ones of a member's several IDs depending on which
// part of its system builds the link (a Dynamic Url image field has sent
// Como Member ID; a Web Views-style link has sent Membership Key instead) —
// so callers pass through whatever identifier they were given, and this
// matches it against either column rather than assuming which kind it is.
export async function getMemberWrapped(memberIdentifier: string): Promise<MemberWrapped | null> {
  const id = memberIdentifier.trim();
  const purchases = (
    await prisma.purchase.findMany({
      where: { OR: [{ comoMemberId: id }, { membershipKey: id }] },
      orderBy: { ticketDate: "asc" },
    })
  ).filter((p) => !isExcludedFromPurchases(p.itemName));

  if (purchases.length === 0) return null;

  const tickets = buildTickets(purchases);
  const visitCount = tickets.size;

  const itemCounts = countItems(tickets);
  const realDishes = [...itemCounts.entries()].filter(([key]) => !isExcludedFromTopItems(key));
  // Counting every raw line (sides and fountain-drink refills included)
  // let "Dishes tried" land higher than the number of dishes Top Items
  // could ever show - confusing on a small sample, where it's visibly
  // "3 dishes tried" next to only 2 pictured. Matching Top Items' own
  // filter keeps the stat and the photos always consistent.
  const distinctItemsCount = realDishes.length;
  const rankedDishes = realDishes.map(([, v]) => v).sort(compareByCountThenName);
  const topItems = rankedDishes
    .slice(0, 5)
    .map((i) => ({ name: i.display, count: i.count, isCatering: i.isCatering }));

  const locationVisits = new Map<string, number>();
  for (const ticket of tickets.values()) {
    const display = displayLocation(ticket.location);
    locationVisits.set(display, (locationVisits.get(display) ?? 0) + 1);
  }
  // "Other" is a catch-all for unresolved location IDs, not a real location —
  // never show it as the favorite when there's a real one to pick instead.
  const rankedLocations = [...locationVisits.entries()].sort((a, b) => b[1] - a[1]);
  const [favoriteLocation] =
    rankedLocations.find(([name]) => name !== "Other") ?? rankedLocations[0];

  return {
    firstName: toTitleCase(purchases[purchases.length - 1].firstName || purchases[0].firstName),
    email: purchases[0].email,
    visitCount,
    distinctItemsCount,
    favoriteItem: topItems[0]?.name ?? "No favorite yet",
    favoriteItemImage: rankedDishes[0]?.image ?? null,
    topItems,
    favoriteLocation,
    locationsVisited: locationVisits.size,
    // Sticking to one spot vs. hitting several is its own kind of fan —
    // a single real location (ignoring the "Other" catch-all) means they've
    // never branched out, anything more makes them an Explorer.
    locationStyle: locationVisits.size <= 1 ? "One-Location Loyalist" : "Explorer",
    popularWithFans: topItems[0] ? recommendationsFor(topItems[0].name, realDishes) : null,
    lastVisit: purchases[purchases.length - 1].ticketDate,
  };
}

// Sunday-first, matching the Intl.DateTimeFormat weekday names this file
// already produces - used to list tied days in calendar order rather than
// whatever order they happened to be inserted into a Map (first-occurrence
// order in the visits array, which has nothing to do with the week).
const WEEKDAY_ORDER = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Which part of the day a given hour falls in, by local business hours.
const HOUR_BUCKET_LABELS = [
  "Night Owl", "Night Owl", "Night Owl", "Night Owl", "Night Owl", // 0-4
  "Early Bird", "Early Bird", "Early Bird", "Early Bird", "Early Bird", "Early Bird", // 5-10
  "Lunch Regular", "Lunch Regular", "Lunch Regular", // 11-13
  "Afternoon Regular", "Afternoon Regular", "Afternoon Regular", // 14-16
  "Dinner Regular", "Dinner Regular", "Dinner Regular", "Dinner Regular", // 17-20
  "Night Owl", "Night Owl", "Night Owl", // 21-23
];

// The timing export's timestamps come out of Como in UTC, not local time —
// confirmed by the raw distribution piling up visits overnight and almost
// none in the morning, which only makes sense read as UTC for a
// breakfast/lunch-leaning kitchen. Every location is Pacific except The
// Star, whose tickets are timestamped in Central time instead — so which
// timezone to convert through depends on the visit's own location (the
// timing export doesn't carry location itself; it's backfilled after
// import by matching back to Purchase on email + calendar day). Converting
// through the real IANA zone, rather than a fixed hour offset, also keeps
// daylight saving correct year-round.
const PACIFIC_TZ = "America/Los_Angeles";
const CENTRAL_TZ = "America/Chicago";

function zoneFor(location: string | null): string {
  return location === "The Star" ? CENTRAL_TZ : PACIFIC_TZ;
}

function localHourAndDay(date: Date, location: string | null): { hour: number; day: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zoneFor(location),
    hour: "numeric",
    hourCycle: "h23",
    weekday: "long",
  }).formatToParts(date);
  return {
    hour: Number(parts.find((p) => p.type === "hour")!.value),
    day: parts.find((p) => p.type === "weekday")!.value,
  };
}

export type MemberVisitPattern = {
  visitorType: string;
  favoriteDayOfWeek: string;
  // Every day tied for the top visit count - just [favoriteDayOfWeek] when
  // there's a real favorite, but with two visits on two different days
  // (the common case for low-sampleSize members) this has both, so the
  // page can say "Saturday and Wednesday" instead of silently dropping
  // whichever day favoriteDayOfWeek's tie-break didn't pick.
  topDaysOfWeek: string[];
  // False when the top day is tied with another (e.g. one visit each on
  // three different days) - favoriteDayOfWeek still names a day (picking
  // one arbitrarily, the same way topBy's sort tie-break would), but
  // nothing actually favors it, so the page needs this to know not to
  // call it their "usual" day.
  hasDominantDay: boolean;
  // How many timing visits this is based on — over half of members in the
  // timing export have just 1 or 2, where calling anything "usual" or
  // "regular" overclaims, so the page needs this to phrase accordingly.
  sampleSize: number;
};

// A fun fact to pair with the purchase data: when a member tends to come
// in, drawn from a separate per-ticket timing export rather than the main
// purchase history (which only has a date, not a clock time). Returns null
// when a member has no timing data at all — not every member necessarily
// appears in that export.
export async function getMemberVisitPattern(memberIdentifier: string): Promise<MemberVisitPattern | null> {
  const id = memberIdentifier.trim();
  const visits = await prisma.visitTiming.findMany({
    where: { OR: [{ comoMemberId: id }, { membershipKey: id }] },
    select: { visitTime: true, location: true },
  });
  if (visits.length === 0) return null;

  const hourCounts = new Map<string, number>();
  const dayCounts = new Map<string, number>();
  for (const { visitTime, location } of visits) {
    const { hour, day } = localHourAndDay(visitTime, location);
    const bucket = HOUR_BUCKET_LABELS[hour];
    hourCounts.set(bucket, (hourCounts.get(bucket) ?? 0) + 1);
    dayCounts.set(day, (dayCounts.get(day) ?? 0) + 1);
  }

  const topBy = (counts: Map<string, number>) =>
    [...counts.entries()].sort((a, b) => b[1] - a[1])[0];

  const [topHourBucket, topHourCount] = topBy(hourCounts);
  const tiedForTopHour = [...hourCounts.values()].filter((c) => c === topHourCount).length;
  // A dominant bucket under ~40% of visits isn't really a "type" — it means
  // this member comes in at all kinds of times, which is its own fun fact.
  // A tie (e.g. one dinner visit and one lunch visit, 1-1) isn't dominant
  // either, even though it clears 40% - sort()'s tie-break would otherwise
  // pick one of the tied buckets arbitrarily and state it as if it were the
  // member's type.
  const visitorType =
    tiedForTopHour === 1 && topHourCount / visits.length >= 0.4 ? topHourBucket : "Any Time of Day";

  const [favoriteDayOfWeek, topDayCount] = topBy(dayCounts);
  const topDaysOfWeek = [...dayCounts.entries()]
    .filter(([, c]) => c === topDayCount)
    .map(([day]) => day)
    .sort((a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b));

  return {
    visitorType,
    favoriteDayOfWeek,
    topDaysOfWeek,
    hasDominantDay: topDaysOfWeek.length === 1,
    sampleSize: visits.length,
  };
}

// isCatering marks a catering tray/platter (e.g. "Pan Pasta," "Sandwiches &
// Wraps") so the collage image can label it "Catering: X" instead of
// presenting a bulk office order as someone's personal favorite dish.
export type CollageItem = { name: string; count: number; image: string | null; isCatering: boolean };

export type MemberCollageData = {
  firstName: string;
  favoriteItem: string;
  items: CollageItem[];
  // Sunset is closed - every item photo in `items` came from orders placed
  // there, which is no truer a picture of "what you can get" than text would
  // be, so this mirrors member-offer/page.tsx's own isSunsetHomeBase case:
  // true whenever Sunset is the member's favorite (most-visited) location,
  // the same condition that page uses to show plain item names there too,
  // whether or not they've also visited elsewhere.
  isSunsetHomeBase: boolean;
};

// Everything the go-to-order-collage route needs, from one purchase fetch.
// It used to call getMemberWrapped (for firstName/favoriteItem) and a
// separate getMemberCollageItems (for the photo tiles) — each ran its own
// identical findMany for the same member, doubling DB load on a route that
// Como hits once per recipient per campaign send. The rendered image shows
// each item's own name right beside its own bubble (or a blank one, for the
// rare item with no menu photo), so there's no separate caption that can
// end up naming a different dish than the one actually pictured.
export async function getMemberCollageData(
  memberIdentifier: string,
  limit = 5
): Promise<MemberCollageData | null> {
  const id = memberIdentifier.trim();
  const purchases = (
    await prisma.purchase.findMany({
      where: { OR: [{ comoMemberId: id }, { membershipKey: id }] },
      orderBy: { ticketDate: "asc" },
    })
  ).filter((p) => !isExcludedFromPurchases(p.itemName));
  if (purchases.length === 0) return null;

  const tickets = buildTickets(purchases);
  const itemCounts = countItems(tickets);
  const ranked = [...itemCounts.entries()]
    .filter(([key]) => !isExcludedFromTopItems(key))
    .map(([, v]) => v)
    .sort(compareByCountThenName);

  const items: CollageItem[] = ranked
    .slice(0, limit)
    .map(({ display, count, isCatering, image }) => ({ name: display, count, image, isCatering }));

  const locationVisits = new Map<string, number>();
  for (const ticket of tickets.values()) {
    const display = displayLocation(ticket.location);
    locationVisits.set(display, (locationVisits.get(display) ?? 0) + 1);
  }
  const rankedLocations = [...locationVisits.entries()].sort((a, b) => b[1] - a[1]);
  const [favoriteLocation] = rankedLocations.find(([name]) => name !== "Other") ?? rankedLocations[0];

  return {
    firstName: toTitleCase(purchases[purchases.length - 1].firstName || purchases[0].firstName),
    favoriteItem: ranked[0]?.display ?? "No favorite yet",
    items,
    isSunsetHomeBase: favoriteLocation === "Sunset",
  };
}

export type LapsedMember = { firstName: string | null };

// Purchase has nothing for this id when a member simply hasn't ordered in
// 2026 - this is what tells that apart from a bad/unknown link, by checking
// the full Como roster instead.
export async function findLapsedMember(memberIdentifier: string): Promise<LapsedMember | null> {
  const id = memberIdentifier.trim();
  const member = await prisma.member.findFirst({
    where: { OR: [{ comoMemberId: id }, { membershipKey: id }] },
  });
  if (!member) return null;
  return { firstName: member.firstName ? toTitleCase(member.firstName) : null };
}

export type PageViewOutcome = "wrapped" | "sunset_only" | "lapsed" | "not_found" | "no_items";
export type PageViewSource = "member_offer" | "collage_image";

// Fire-and-forget: a logging failure (e.g. a blip talking to the database)
// should never be the reason a member's own page, or their collage image,
// fails to load.
export function recordPageView(
  identifier: string,
  paramName: string,
  outcome: PageViewOutcome,
  source: PageViewSource = "member_offer",
  detail?: string
): void {
  prisma.pageView
    .create({ data: { identifier, paramName, outcome, source, detail } })
    .catch((err) => console.error("[recordPageView] failed to log page view", err));
}

type SourceBreakdown = {
  totalOpens: number;
  distinctMembers: number;
  counts: Record<PageViewOutcome, number>;
  openTypeCounts: Record<PageViewOpenType, number>;
};

// "member" is the Como Member ID, which Como's email Dynamic Url/merge tags
// use - "memberkey" is the Membership Key, which its Web Views (the app)
// use - so the param name alone says which channel a given open came from.
export type PageViewOpenType = "Email link" | "App link" | "Unknown";

function openTypeFor(paramName: string): PageViewOpenType {
  if (paramName === "member") return "Email link";
  if (paramName === "memberkey") return "App link";
  return "Unknown";
}

export type PageViewReport = {
  bySource: Record<PageViewSource, SourceBreakdown>;
  recent: {
    openType: PageViewOpenType;
    guestName: string;
    email: string;
    source: string;
    outcome: string;
    viewedAt: Date;
  }[];
};

function emptyBreakdown(): SourceBreakdown {
  return {
    totalOpens: 0,
    distinctMembers: 0,
    counts: { wrapped: 0, sunset_only: 0, lapsed: 0, not_found: 0, no_items: 0 },
    openTypeCounts: { "Email link": 0, "App link": 0, Unknown: 0 },
  };
}

export async function getPageViewReport(recentLimit = 200): Promise<PageViewReport> {
  const [grouped, groupedByParamName, distinctBySource, recentRows] = await Promise.all([
    prisma.pageView.groupBy({ by: ["source", "outcome"], _count: { _all: true } }),
    prisma.pageView.groupBy({ by: ["source", "paramName"], _count: { _all: true } }),
    prisma.pageView.findMany({ distinct: ["source", "identifier"], select: { source: true, identifier: true } }),
    prisma.pageView.findMany({
      orderBy: { viewedAt: "desc" },
      take: recentLimit,
      select: { identifier: true, paramName: true, source: true, outcome: true, viewedAt: true },
    }),
  ]);

  const bySource: Record<PageViewSource, SourceBreakdown> = {
    member_offer: emptyBreakdown(),
    collage_image: emptyBreakdown(),
  };

  for (const g of grouped) {
    const source = g.source as PageViewSource;
    if (!bySource[source]) continue;
    bySource[source].counts[g.outcome as PageViewOutcome] = g._count._all;
    bySource[source].totalOpens += g._count._all;
  }
  for (const g of groupedByParamName) {
    const source = g.source as PageViewSource;
    if (!bySource[source]) continue;
    bySource[source].openTypeCounts[openTypeFor(g.paramName)] += g._count._all;
  }
  for (const d of distinctBySource) {
    const source = d.source as PageViewSource;
    if (bySource[source]) bySource[source].distinctMembers += 1;
  }

  const identifiers = [...new Set(recentRows.map((r) => r.identifier))];
  const members = identifiers.length
    ? await prisma.member.findMany({
        where: { OR: [{ comoMemberId: { in: identifiers } }, { membershipKey: { in: identifiers } }] },
        select: { comoMemberId: true, membershipKey: true, firstName: true, lastName: true, email: true },
      })
    : [];
  const memberByIdentifier = new Map<string, (typeof members)[number]>();
  for (const m of members) {
    if (m.comoMemberId) memberByIdentifier.set(m.comoMemberId, m);
    if (m.membershipKey) memberByIdentifier.set(m.membershipKey, m);
  }

  const recent = recentRows.map((row) => {
    const member = memberByIdentifier.get(row.identifier);
    const name = [member?.firstName, member?.lastName].filter(Boolean).join(" ");
    return {
      openType: openTypeFor(row.paramName),
      guestName: name ? toTitleCase(name) : "Unknown guest",
      email: member?.email ?? "No email on file",
      source: row.source,
      outcome: row.outcome,
      viewedAt: row.viewedAt,
    };
  });

  return { bySource, recent };
}

export type PageViewRow = PageViewReport["recent"][number];

// Every logged open, not just the most recent - for the CSV export, which
// should cover the full history rather than the admin page's own display cap.
export async function getAllPageViewRows(): Promise<PageViewRow[]> {
  const rows = await prisma.pageView.findMany({
    orderBy: { viewedAt: "desc" },
    select: { identifier: true, paramName: true, source: true, outcome: true, viewedAt: true },
  });

  const identifiers = [...new Set(rows.map((r) => r.identifier))];
  const members = identifiers.length
    ? await prisma.member.findMany({
        where: { OR: [{ comoMemberId: { in: identifiers } }, { membershipKey: { in: identifiers } }] },
        select: { comoMemberId: true, membershipKey: true, firstName: true, lastName: true, email: true },
      })
    : [];
  const memberByIdentifier = new Map<string, (typeof members)[number]>();
  for (const m of members) {
    if (m.comoMemberId) memberByIdentifier.set(m.comoMemberId, m);
    if (m.membershipKey) memberByIdentifier.set(m.membershipKey, m);
  }

  return rows.map((row) => {
    const member = memberByIdentifier.get(row.identifier);
    const name = [member?.firstName, member?.lastName].filter(Boolean).join(" ");
    return {
      openType: openTypeFor(row.paramName),
      guestName: name ? toTitleCase(name) : "Unknown guest",
      email: member?.email ?? "No email on file",
      source: row.source,
      outcome: row.outcome,
      viewedAt: row.viewedAt,
    };
  });
}

// There's one shared /admin password, not per-user accounts, so a failed
// login is rate-limited per IP instead of per account. A sliding window: 5
// failures within 15 minutes locks that IP out for the next 15 minutes: a
// typo-prone legitimate user is only slowed down briefly, while a scripted
// guesser never gets more than 5 tries per window.
const LOGIN_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_MAX_ATTEMPTS = 5;

// Returns when the lockout ends, or null if this IP isn't currently locked.
export async function loginLockedUntil(ip: string): Promise<Date | null> {
  const attempt = await prisma.loginAttempt.findUnique({ where: { ip } });
  if (attempt?.lockedUntil && attempt.lockedUntil > new Date()) return attempt.lockedUntil;
  return null;
}

export async function recordFailedLogin(ip: string): Promise<void> {
  const now = new Date();
  const existing = await prisma.loginAttempt.findUnique({ where: { ip } });
  const withinWindow = !!existing && now.getTime() - existing.windowStart.getTime() < LOGIN_LOCKOUT_WINDOW_MS;
  const failedCount = (withinWindow ? existing!.failedCount : 0) + 1;
  const windowStart = withinWindow ? existing!.windowStart : now;
  const lockedUntil = failedCount >= LOGIN_LOCKOUT_MAX_ATTEMPTS ? new Date(now.getTime() + LOGIN_LOCKOUT_WINDOW_MS) : null;
  await prisma.loginAttempt.upsert({
    where: { ip },
    create: { ip, failedCount, windowStart, lockedUntil },
    update: { failedCount, windowStart, lockedUntil },
  });
}

export async function clearLoginAttempts(ip: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { ip } });
}
