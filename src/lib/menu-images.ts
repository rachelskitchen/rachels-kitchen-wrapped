// Real photos for menu items, pulled from rachelskitchen.com/menu/ and saved
// locally in public/menu-images (many menu items share a generic placeholder
// photo on the site instead of their own — those are left out here, since a
// wrong or generic photo is worse than no photo).
// `display`, when set, overrides `name` only in what findMenuEntry/isCatering
// show or compare - never in the tokens an item name is matched against
// (those always come from `name`, so a second catering-specific word stays
// required for a match, exactly as the comment above the pasta entries
// explains). Used for "Pasta Serves" below, where that second word is only
// there to earn the match, never meant to be read as part of the dish name.
const MENU_IMAGES: { name: string; file: string; display?: string }[] = [
  { name: "Breakfast Burritos", file: "breakfast-burritos.jpg" },
  { name: "Breakfast Wrap", file: "breakfast-wrap.jpg" },
  { name: "The Favorite", file: "the-favorite.jpg" },
  { name: "Protein Lover's Scramble", file: "protein-lover-s-scramble.jpg" },
  { name: "Two Eggs With Bacon", file: "two-eggs-with-bacon.jpg" },
  { name: "Create your Own Omelet", file: "create-your-own-omelet.jpg" },
  { name: "Avocado Toast", file: "avocado-toast.jpg" },
  { name: "Buttermilk Pancakes", file: "buttermilk-pancakes.jpg" },
  { name: "French Toast", file: "french-toast.jpg" },
  { name: "Old-Fashioned Oatmeal", file: "old-fashioned-oatmeal.jpg" },
  { name: "Steel-Cut Oatmeal", file: "steel-cut-oatmeal.jpg" },
  { name: "Chopped Salad", file: "chopped-salad.jpg" },
  { name: "Cobb Salad", file: "cobb-salad.jpg" },
  { name: "Grilled Vegetable & Chicken Salad", file: "grilled-vegetable-chicken-salad.jpg" },
  { name: "Caesar Salad", file: "caesar-salad.jpg" },
  { name: "Chinese Chicken Salad", file: "chinese-chicken-salad.jpg" },
  { name: "Albacore Tuna Salad", file: "albacore-tuna-salad.jpg" },
  { name: "Spinach Salad", file: "spinach-salad.jpg" },
  { name: "Arugula Pear Salad", file: "arugula-pear-salad.jpg" },
  { name: "Smoked Turkey & Avocado Sandwich", file: "smoked-turkey-avocado-sandwich.jpg" },
  { name: "Rachel's Chicken Salad Sandwich", file: "rachel-s-chicken-salad-sandwich.jpg" },
  { name: "Turkey Club", file: "turkey-club.jpg" },
  { name: "Vegetarian Sandwich", file: "vegetarian-sandwich.jpg" },
  { name: "440 Sandwich", file: "440-sandwich.jpg" },
  { name: "Ultimate Grilled Cheese", file: "ultimate-grilled-cheese.jpg" },
  { name: "Albacore Tuna Salad Sandwich", file: "albacore-tuna-salad-sandwich.jpg" },
  { name: "Chicken Caesar Wrap", file: "chicken-caesar-wrap.jpg" },
  { name: "Albacore Tuna Wrap", file: "albacore-tuna-wrap.jpg" },
  { name: "Chicken Tender Wrap", file: "chicken-tender-wrap.jpg" },
  { name: "BBQ Chicken Wrap", file: "bbq-chicken-wrap.jpg" },
  { name: "Traditional Tomato Basil", file: "traditional-tomato-basil.jpg" },
  { name: "Signature Pasta", file: "signature-pasta.jpg" },
  { name: "Ryan's Pesto Pasta", file: "ryan-s-pesto-pasta.jpg" },
  { name: "Fettuccine Alfredo", file: "fettuccine-alfredo.jpg" },
  { name: "Rachel's Mac & Cheese", file: "rachel-s-mac-cheese.jpg" },
  { name: "Fruit Salad", file: "fruit-salad.png" },
  { name: "Signature Salad", file: "signature-salad.jpg" },
  { name: "Summer Peach Salad", file: "summer-peach-salad.jpg" },
  { name: "Fresh Berry Salad", file: "fresh-berry-salad.jpg" },
  { name: "Spinach, Feta & Egg White Wrap", file: "spinach-feta-egg-white-wrap.jpg" },
  { name: "Peach & Prosciutto Sandwich", file: "peach-prosciutto-sandwich.jpg" },
  { name: "Huevos Rancheros", file: "huevos-rancheros.jpg" },
  { name: "Sweet Citrus Salmon Grain Bowl", file: "sweet-citrus-salmon-grain-bowl.jpg" },
  { name: "Cauliflower Chipotle Grain Bowl", file: "cauliflower-chipotle-grain-bowl.jpg" },
  { name: "Asian Grain Bowl", file: "asian-grain-bowl.jpg" },
  { name: "Mediterranean Grain Bowl", file: "mediterranean-grain-bowl.jpg" },
  { name: "Rachel's Grain Bowl", file: "rachel-s-grain-bowl.png" },
  { name: "Southwest Grain Bowl", file: "southwest-grain-bowl.jpg" },
  { name: "Energizer Juice", file: "energizer-juice.jpg" },
  { name: "Popeye's Secret Juice", file: "popeye-s-secret-juice.jpg" },
  { name: "Sweet Greens Juice", file: "sweet-greens-juice.jpg" },
  { name: "Immune Booster Juice", file: "immune-booster-juice.jpg" },
  { name: "Carrot Juice", file: "carrot-juice.jpg" },
  { name: "Watermelon Juice", file: "watermelon-juice.jpg" },
  { name: "Turmeric Glow Juice", file: "turmeric-glow-juice.jpg" },
  { name: "Hawaiian Bliss Smoothie", file: "hawaiian-bliss-smoothie.jpg" },
  { name: "Sunrise Smoothie", file: "sunrise-smoothie.jpg" },
  { name: "Açaí Berry Smoothie", file: "a-a-berry-smoothie.jpg" },
  { name: "The Green Smoothie", file: "the-green-smoothie.jpg" },
  { name: "Peanut Butter Blast", file: "peanut-butter-blast.jpg" },
  { name: "The Wilshire Smoothie", file: "the-wilshire-smoothie.jpg" },
  { name: "Peachberry Smoothie", file: "peachberry-smoothie.jpg" },
  { name: "Berry Mania Smoothie", file: "berry-mania-smoothie.jpg" },
  { name: "Incredible Hulk Smoothie", file: "incredible-hulk-smoothie.jpg" },
  { name: "Orange Juice", file: "orange-juice.jpg" },
  // Pulled from cater.rachelskitchen.com, not rachelskitchen.com/menu/ - the
  // catering site's own tray/platter photos, one per category (the a-la-carte
  // side of that menu - fruit, muffins, cookies, dessert bars, a hummus tray,
  // pan pasta, a plain salad - has no photos of its own there either, so
  // those stay unmatched rather than get a misleading one). Kept out of
  // recommendation candidates (see isCatering in
  // prisma/generate-item-recommendations.ts) - suggesting a catering tray to
  // try next year makes no sense - but still a real favorite/Top Item photo
  // for whoever actually orders one.
  { name: "Breakfast Burritos & Wraps", file: "breakfast-burritos-wraps-catering.jpg" },
  { name: "Breakfast Wrap Platter", file: "breakfast-burritos-wraps-catering.jpg" },
  { name: "Traditional Breakfast", file: "traditional-breakfast-catering.jpg" },
  { name: "Sandwiches & Wraps", file: "sandwiches-wraps-catering.jpg" },
  // The same tray under its other real name: "Lunch & Dinner X-Y SW/Wrap
  // Platter & Salad" - "SW" there is short for "Sandwich," not a word the
  // "Sandwiches & Wraps" entry's own tokens can match. "Wrap Platter &
  // Salad" instead, which is in every one of those raw names and (checked
  // against the real data) nothing else that has a platter.
  { name: "Wrap Platter & Salad", file: "sandwiches-wraps-catering.jpg" },
  // A single bare "Pasta" entry would fuzzy-match ANY unrelated pasta dish
  // not already registered on its own (e.g. "Kids Penne Pasta" - confirmed
  // against the real data) and hand it this tray photo too. Four entries
  // instead, each requiring a second, catering-specific word that's
  // actually in the real item names (serves, pan, package, or lunch/dinner
  // together with pasta) - broad enough to catch "Pan Pasta," "Pasta
  // Serves X," and both catering-package namings, narrow enough that a
  // plain pasta dish's name never has that second word.
  { name: "Pasta Serves", display: "Pasta", file: "pasta-catering.jpg" },
  { name: "Pan Pasta", file: "pasta-catering.jpg" },
  { name: "Pasta Package", file: "pasta-catering.jpg" },
  { name: "Dinner Pasta", file: "pasta-catering.jpg" },
];

const STOPWORDS = new Set(["the", "a", "of", "with", "and", "your", "own", "create"]);

function tokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !STOPWORDS.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
}

const MENU_IMAGE_TOKENS = MENU_IMAGES.map((entry) => ({
  ...entry,
  tokens: tokens(entry.name),
}));

// Purchase item names rarely match a menu item's name exactly (extra
// descriptive words, different word order, a "Half " portion prefix), so
// this scores each known menu photo by what fraction of ITS words show up
// in the purchase item's name, and only accepts a match once most of those
// words are present.
export function findMenuEntry(itemName: string): { name: string; file: string } | null {
  const itemTokens = new Set(tokens(itemName));
  if (itemTokens.size === 0) return null;

  // Two candidates can both score a perfect 1.0 (e.g. "Berry Mania Smoothie"
  // fully contains "Berry Smoothie", but so does "Açaí Berry Smoothie" once
  // "Açaí" is stripped to nothing) — when that happens, prefer whichever
  // candidate name is more specific (more of its own words), rather than
  // just whichever happened to come first in the list.
  let best: { name: string; file: string; score: number; tokenCount: number } | null = null;
  for (const entry of MENU_IMAGE_TOKENS) {
    if (entry.tokens.length === 0) continue;
    const overlap = entry.tokens.filter((t) => itemTokens.has(t)).length;
    const score = overlap / entry.tokens.length;
    if (score < 0.75) continue;
    if (!best || score > best.score || (score === best.score && entry.tokens.length > best.tokenCount)) {
      best = { name: entry.display ?? entry.name, file: entry.file, score, tokenCount: entry.tokens.length };
    }
  }
  return best ? { name: best.name, file: best.file } : null;
}

export function findMenuImage(itemName: string): string | null {
  const entry = findMenuEntry(itemName);
  return entry ? `/menu-images/${entry.file}` : null;
}

// The catering-site entries above (cater.rachelskitchen.com), named exactly,
// not pattern-matched, since nothing else registered happens to share these
// names. Used to label a Top Item as a catering tray rather than a personal
// dish choice, and (see prisma/generate-item-recommendations.ts) to keep a
// catering tray out of "popular with fans of X" - suggesting one to try next
// year makes no sense for a personal recommendation.
const CATERING_ENTRY_NAMES = new Set([
  "Breakfast Burritos & Wraps",
  "Breakfast Wrap Platter",
  "Traditional Breakfast",
  "Sandwiches & Wraps",
  "Wrap Platter & Salad",
  "Pasta",
  "Pan Pasta",
  "Pasta Package",
  "Dinner Pasta",
]);

export function isCateringMenuEntry(entryName: string): boolean {
  return CATERING_ENTRY_NAMES.has(entryName);
}
