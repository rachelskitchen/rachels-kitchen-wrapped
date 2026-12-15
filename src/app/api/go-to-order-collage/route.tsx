import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import sharp from "sharp";
import { getMemberCollageData, findLapsedMember, recordPageView } from "@/lib/stats";

// Used as a Dynamic Url image source in Como email campaigns. Como fetches
// this per recipient at send time and expects a real image back, so instead
// of redirecting to one static photo (see /api/favorite-item-photo), this
// renders a one-off PNG per member: their #1 item as a hero photo at the
// same size it's shown at on order.rachelskitchen.com (205x137), with up
// to 4 runner-ups as smaller photo cards below - each photo shown in full
// (object-fit: contain), never cropped to a shape.
const WIDTH = 600;
const HEIGHT = 350;
// A "Hey {firstName}," line sits above the photo/tile area on the success
// card - but only for a real email open; the member-offer page's own embed
// of this same card (?embed=1) sits right under the page's own "Hey {name}!"
// heading, so it skips this and renders at the plain HEIGHT instead. Added
// as its own strip on top of the existing HEIGHT rather than shrunk into it,
// so no photo or tile anywhere below gets smaller to make room for it.
const GREETING_HEIGHT = 40;
const SUCCESS_HEIGHT = HEIGHT + GREETING_HEIGHT;
// The holiday send wraps the same member card in a seasonal backdrop photo
// (a gloved hand presenting it against a curtain, with the campaign's own
// headline already baked into the photo) instead of shipping it bare. Size
// matches the backdrop photo itself - a tall poster, not the small strip
// the plain card renders at - so this is composited as a second pass over
// the already-rendered card rather than a layout this file's own JSX draws
// from scratch.
const HOLIDAY_WIDTH = 1175;
const HOLIDAY_HEIGHT = 1338;
// Where the card sits on that backdrop - found by eye against the actual
// photo (prisma/_blank-grid.png, generated once while sizing this): the
// open palm's flat resting area starts around y=950, and "YEAR IN FOOD"
// (already part of the photo) ends around y=605, leaving this as the
// available window. Width/height keep the card's own 600xSUCCESS_HEIGHT
// ratio exactly (so it drops in with no stretching) - re-tuned when the
// greeting line made the card taller than the 600x350 it was sized for.
const HOLIDAY_CARD = { left: 404, top: 614, width: 636, height: 413 };
// Satori has no CSS text-overflow support, so long names are truncated by
// hand instead of relying on the browser to clip them.
function truncateName(name: string, maxLength: number): string {
  return name.length > maxLength ? `${name.slice(0, maxLength - 1).trimEnd()}…` : name;
}
// A catering tray/platter ("Pan Pasta," "Sandwiches & Wraps") gets this
// prefix wherever its name is shown as a Top Item, so it reads as the office
// order it was rather than a personal favorite dish.
function labelFor(item: { name: string; isCatering: boolean }): string {
  return item.isCatering ? `Catering: ${item.name}` : item.name;
}
// The real "12 Days of Rachel's" campaign palette — this image now sits in
// a plain white card on the member-offer page, so it carries its own full
// Red canvas rather than blending into a translucent card background.
const BG = "#be4227";
const CREAM = "#f2e4d8";

let fontsPromise: Promise<
  { name: string; data: Buffer; weight: 800 | 900; style: "italic" }[]
> | null = null;

function loadFonts() {
  if (!fontsPromise) {
    const dir = path.join(process.cwd(), "public", "fonts");
    fontsPromise = Promise.all([
      readFile(path.join(dir, "Grandstander-ExtraBoldItalic.woff")),
      readFile(path.join(dir, "Grandstander-BlackItalic.woff")),
      readFile(path.join(dir, "Nunito-BlackItalic.woff")),
    ]).then(([grandstanderExtraBold, grandstanderBlack, nunitoBlack]) => [
      { name: "Grandstander", data: grandstanderExtraBold, weight: 800 as const, style: "italic" as const },
      { name: "Grandstander", data: grandstanderBlack, weight: 900 as const, style: "italic" as const },
      { name: "Nunito", data: nunitoBlack, weight: 900 as const, style: "italic" as const },
    ]);
  }
  return fontsPromise;
}

// ImageResponse fetches <img src> URLs itself, and Next.js's SSRF guard
// blocks it from fetching back from its own host (localhost in dev, and the
// deployed domain in prod) — so photos are read straight off disk and
// inlined as data URIs instead of being requested over HTTP.
const imageDataUriCache = new Map<string, string>();
async function loadImageDataUri(publicRelativePath: string, mime: string): Promise<string> {
  const cached = imageDataUriCache.get(publicRelativePath);
  if (cached) return cached;
  const buf = await readFile(path.join(process.cwd(), "public", publicRelativePath));
  const uri = `data:${mime};base64,${buf.toString("base64")}`;
  imageDataUriCache.set(publicRelativePath, uri);
  return uri;
}

// For the holiday backdrop: the member's own card is rendered exactly as
// it always is, as its own ImageResponse, then re-embedded as a plain
// <img> in a second Satori pass over the backdrop photo. Needs a data URI
// (same reason as loadImageDataUri above - Satori can't fetch its own
// host's URLs), not the finished JPEG bytes a browser would be sent.
async function imageResponseToPngDataUri(imageResponse: ImageResponse): Promise<string> {
  const pngBuffer = Buffer.from(await imageResponse.arrayBuffer());
  return `data:image/png;base64,${pngBuffer.toString("base64")}`;
}

// ImageResponse only ever outputs PNG, which is a poor fit for a canvas
// that's mostly photographic tiles — re-encoding as JPEG cuts file size by
// roughly 5-10x with no visible quality loss here (the canvas is fully
// opaque, so there's no transparency to lose). The Cache-Control header
// lets Vercel's edge serve the same member's image from cache instead of
// re-rendering (DB query + font load + Satori + encode) on every single
// email open — without it, every open was a full cold regeneration, which
// is almost certainly why slower clients (and Outlook's own image fetch,
// which appears to give up sooner than mobile mail apps) were struggling.
async function toCachedJpegResponse(imageResponse: ImageResponse) {
  const pngBuffer = Buffer.from(await imageResponse.arrayBuffer());
  const jpegBuffer = await sharp(pngBuffer).jpeg({ quality: 82 }).toBuffer();
  return new Response(new Uint8Array(jpegBuffer), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
    },
  });
}

// For a response that's a public/ file as-is, with no per-request Satori
// render - same cache header as toCachedJpegResponse, since Como still
// hits this once per recipient per send either way.
async function toCachedFileResponse(publicRelativePath: string) {
  const buf = await readFile(path.join(process.cwd(), "public", publicRelativePath));
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
    },
  });
}

export async function GET(request: NextRequest) {
  // Como sends a member's ID under different param names depending on which
  // of its own features built the link — "member" (Como Member ID) or
  // "memberkey" (Membership Key) — so accept either.
  const memberParam = request.nextUrl.searchParams.get("member")?.trim();
  const memberkeyParam = request.nextUrl.searchParams.get("memberkey")?.trim();
  const member = memberParam || memberkeyParam;
  const paramName = memberParam ? "member" : memberkeyParam ? "memberkey" : undefined;
  // This same route also renders the "Your top items" image directly on
  // the member-offer page itself (src/app/member-offer/page.tsx), not just
  // Como's Dynamic Url email image - so the holiday backdrop has to be
  // opt-in, or the page picks it up too. Como's campaign should add
  // &holiday=1 to the url it already uses; the page's own embed is left
  // exactly as it was, with no query change needed there.
  const holiday = request.nextUrl.searchParams.get("holiday") === "1";
  // The member-offer page's own "Your top items" embed of this route sits
  // right under the page's own "Hey {name}!" heading - without this, the
  // success-card's "Hey {name}," greeting (below) would repeat that right
  // inside the tile. Como's real email (the only place that greeting is
  // actually needed) never sends this param, so it keeps showing there.
  const isEmbed = request.nextUrl.searchParams.get("embed") === "1";
  // An "Email link" (paramName "member") on this route almost never means a
  // real Como email was opened - the member-offer page's own "Your top
  // items" embed also hits this route with ?member=, regardless of which
  // param name got IT opened, so most "member" hits here are really just
  // that embed loading, not a Dynamic Url image fetch. &holiday=1 is the one
  // thing only the real email campaign sends, so it's the only reliable
  // signal that this is a genuine email open worth logging as one. An "App
  // link" (paramName "memberkey") never has this ambiguity - the page never
  // embeds this route with memberkey - so those still log unconditionally.
  const shouldLogCollageView = Boolean(member && paramName && (paramName !== "member" || holiday));
  const fonts = await loadFonts();

  const data = member ? await getMemberCollageData(member) : null;
  const items = data?.items ?? [];

  // Shared by the two "nothing to show a photo of" messages below: a real
  // visit with every item excluded (e.g. a side-only order) isn't the same
  // claim as never having visited at all, so each needs its own headline,
  // but both otherwise reuse the same food-photo-backdrop treatment.
  async function flatlayMessage(headline: string, subtitle: string) {
    // No personal photos to draw on, so this uses a broadly appealing photo
    // instead — food, not a logo, is what should sell someone on coming
    // back. Pulled straight from the real site's own homepage hero
    // (rachelskitchen.com): a single real flat lay, several real dishes
    // shot together as one photo, is the design that site already leans on
    // for exactly this "come try everything" feeling - stitching separate
    // individual menu photos together (tried first, both as one photo and
    // as three side by side) only ever read as a patchwork, never as the
    // real thing.
    const backdropPhoto = await loadImageDataUri("hero-flatlay.jpg", "image/jpeg");
    return new ImageResponse(
      (
        <div
          style={{
            width: WIDTH,
            height: HEIGHT,
            position: "relative",
            display: "flex",
            background: BG,
            overflow: "hidden",
          }}
        >
          <img
            src={backdropPhoto}
            width={WIDTH}
            height={HEIGHT}
            style={{ position: "absolute", top: 0, left: 0, objectFit: "cover", opacity: 0.85 }}
          />
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              display: "flex",
              background: "linear-gradient(180deg, rgba(60,20,12,0.3) 0%, rgba(60,20,12,0.75) 100%)",
            }}
          />

          <div
            style={{
              position: "absolute",
              top: 18,
              left: 22,
              display: "flex",
              fontFamily: "Nunito",
              fontSize: 12,
              fontWeight: 900,
              fontStyle: "italic",
              letterSpacing: 2,
              color: CREAM,
              textTransform: "uppercase",
            }}
          >
            Rachel&apos;s Wrapped
          </div>

          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              padding: "0 40px",
              textAlign: "center",
            }}
          >
            <div
              style={{
                display: "flex",
                fontFamily: "Grandstander",
                fontSize: 30,
                fontWeight: 900,
                fontStyle: "italic",
                color: CREAM,
                lineHeight: 1.2,
              }}
            >
              {headline}
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 10,
                fontFamily: "Nunito",
                fontSize: 20,
                fontWeight: 900,
                fontStyle: "italic",
                color: CREAM,
              }}
            >
              {subtitle}
            </div>
          </div>
        </div>
      ),
      { width: WIDTH, height: HEIGHT, fonts }
    );
  }

  if (data && items.length === 0) {
    // A real visit happened (data isn't null), but every item on it got
    // excluded from Top Items (e.g. a side-only order) - this member wasn't
    // actually missed, so the win-back "we missed you" message below would
    // be wrong for them. firstName already comes from their own purchase
    // row, so there's no need for the roster lookup the win-back case below
    // uses to get one.
    const noItems = await flatlayMessage(
      `We have no items recorded in 2026, ${data.firstName}`,
      "We look forward to seeing you in 2027"
    );
    if (shouldLogCollageView) recordPageView(member!, paramName!, "no_items", "collage_image");
    return toCachedJpegResponse(noItems);
  }

  if (!data) {
    // No purchase data at all. Tell apart a real member who just hasn't
    // ordered in 2026 (show the win-back message) from an unknown/bad link
    // (show the plain logo, same as always) by checking the full roster.
    const lapsedMember = member ? await findLapsedMember(member) : null;

    if (lapsedMember) {
      if (shouldLogCollageView) recordPageView(member!, paramName!, "lapsed", "collage_image");
      // The holiday send doesn't personalize this one - it's the same
      // "come back and see us" ask for every lapsed member, not a per-member
      // render, so it's served as-is rather than composited like the
      // success-case card is. Plain (non-holiday) requests, including the
      // member-offer page's own embed, keep the existing named win-back.
      if (holiday) return toCachedFileResponse("holiday-winback-static.jpg");
      const winBack = await flatlayMessage(
        lapsedMember.firstName ? `We missed you in 2026, ${lapsedMember.firstName}` : "We missed you in 2026",
        "Looking forward to seeing you in 2027"
      );
      return toCachedJpegResponse(winBack);
    }

    if (shouldLogCollageView) recordPageView(member!, paramName!, "not_found", "collage_image");
    const logo = await loadImageDataUri("rk-logo.png", "image/png");
    const placeholder = new ImageResponse(
      (
        <div
          style={{
            width: WIDTH,
            height: HEIGHT,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: BG,
          }}
        >
          <img src={logo} width={110} height={110} />
        </div>
      ),
      { width: WIDTH, height: HEIGHT, fonts }
    );
    return toCachedJpegResponse(placeholder);
  }

  // findMenuImage() can return either a .jpg or a .png path - a data URI
  // with the wrong declared MIME (most menu images are .jpg, so this used
  // to be hardcoded) makes Satori's image decoder throw on the handful of
  // .png ones instead of just rendering them.
  const mimeForPath = (p: string) => (p.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg");
  const itemsWithDataUris = await Promise.all(
    items.map(async (i) => ({
      name: i.name,
      count: i.count,
      image: i.image ? await loadImageDataUri(i.image.replace(/^\//, ""), mimeForPath(i.image)) : null,
      isCatering: i.isCatering,
    }))
  );
  // A real tie for #1 - not just "close," the exact same count - has no
  // single rightful winner, and which one `topItems` happens to rank
  // first depends on DB row order rather than anything meaningful (ticket
  // rows that tie in date/location/total have no further tiebreak). Rather
  // than present an arbitrary pick as "Your #1 this year," a tie gets its
  // own layout below: every tied/runner-up photo shown at one equal size,
  // centered, under a plain "Your Top Items" label.
  const isTiedForTop = items.length > 1 && items[0].count === items[1].count;
  const [hero, ...runnerUps] = itemsWithDataUris;
  const forkSpoonIcon = await loadImageDataUri("fork-spoon-icon.png", "image/png");

  // This panel's own palette - white, with the same brand red (#be4227)
  // the rest of the page's white panels use for their own text, and the
  // vivid orange (rgb(247,161,26)) order.rachelskitchen.com uses for its
  // nav links for the small count badges only. Distinct from the red/cream
  // "12 Days" campaign colors (BG/CREAM) the win-back and not-found images
  // below still use.
  const PANEL_BG = "#ffffff";
  const TEXT_COLOR = "#be4227";
  const ORANGE = "#f7a11a";

  // A small "xN" chip in the same bottom-right corner on every photo,
  // hero or runner-up - one visual language for "how many times."
  function countBadge(count: number, size: "large" | "small") {
    return (
      <div
        style={{
          position: "absolute",
          right: size === "large" ? 8 : 5,
          bottom: size === "large" ? 8 : 5,
          display: "flex",
          background: ORANGE,
          color: "#ffffff",
          fontFamily: "Nunito",
          fontWeight: 900,
          fontStyle: "italic",
          fontSize: size === "large" ? 14 : 11,
          padding: size === "large" ? "4px 10px" : "2px 7px",
          borderRadius: 999,
        }}
      >
        &times;{count}
      </div>
    );
  }

  // Rachel's Kitchen's own fork-and-spoon flower mark - shown in place of a
  // photo for an item that doesn't have one yet, at a third of its box so
  // it reads as a placeholder rather than another dish photo.
  function utensilsIcon(size: "large" | "small") {
    const dim = size === "large" ? 70 : 42;
    return <img src={forkSpoonIcon} alt="" width={dim} height={dim} />;
  }

  // Tied layout: one equal-size tile per item, under a plain "Your Top
  // Items" label instead of one hero + smaller runner-ups. Wrapped at 3 per row
  // (so 5 items make a 3-then-2 grid, 2 items stay a single centered row)
  // rather than squeezing every tied item into one row, which is what
  // forced tiles down to a blurry ~100px for a 5-way tie - the balanced
  // split below lets tiles grow to fill both the available width and the
  // available height, maximizing them instead of shrinking only width-wise.
  function splitIntoRows<T>(arr: T[], maxPerRow: number): T[][] {
    const numRows = Math.ceil(arr.length / maxPerRow);
    const base = Math.floor(arr.length / numRows);
    const extra = arr.length % numRows;
    const rows: T[][] = [];
    let idx = 0;
    for (let r = 0; r < numRows; r++) {
      const count = base + (r < extra ? 1 : 0);
      rows.push(arr.slice(idx, idx + count));
      idx += count;
    }
    return rows;
  }
  const tiedRows = splitIntoRows(itemsWithDataUris, 3);
  const tiedAvailableWidth = WIDTH - 24 * 2;
  const tiedTileGap = 14;
  const tiedRowGap = 10;
  const tiedLabelAreaHeight = 50;
  const tiedNameAreaHeight = 26;
  const maxItemsInARow = Math.max(...tiedRows.map((r) => r.length));
  const tiedGridHeight = HEIGHT - tiedLabelAreaHeight - 16;
  const tileWidthFromWidth = (tiedAvailableWidth - tiedTileGap * (maxItemsInARow - 1)) / maxItemsInARow;
  const tileHeightFromHeight =
    (tiedGridHeight - tiedRowGap * (tiedRows.length - 1) - tiedRows.length * tiedNameAreaHeight) / tiedRows.length;
  // Tiles keep the same 1.5 (width:height) ratio the old single-row layout
  // used, so whichever axis is tighter (width, for a short wide tie;
  // height, once rows stack up) decides the final size.
  const tiedTileWidth = Math.min(tileWidthFromWidth, tileHeightFromHeight * 1.5);
  const tiedTileHeight = Math.round(tiedTileWidth / 1.5);
  // Scaled to the tile's own width, on the same ratio the runner-up tiles
  // already use (120px wide, 34 chars) - a wider tied tile gets more room
  // for a name before it needs the "…" cutoff.
  const tiedNameMaxLength = Math.max(20, Math.round(tiedTileWidth / 3.3));
  // With only one item ever ordered there are no runner-ups to fill the
  // panel's lower half, and the hero's own left-aligned photo-then-text
  // row left that empty space looking unbalanced/off-center. Centered as
  // its own case rather than folded into the hero layout below, since the
  // hero's text column relies on flex:1 to stretch into where the
  // runner-ups would otherwise sit - exactly the stretch this case has
  // nothing to stretch into.
  const isSingleItem = items.length === 1;

  // The page's own embed already has its own "Hey {name}!" heading right
  // above the tile, so this greeting only renders for a real email open.
  const cardHeight = isEmbed ? HEIGHT : SUCCESS_HEIGHT;

  const collageImage = new ImageResponse(
    (
      <div
        style={{
          width: WIDTH,
          height: cardHeight,
          display: "flex",
          flexDirection: "column",
          background: PANEL_BG,
          overflow: "hidden",
        }}
      >
        {!isEmbed && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: WIDTH,
              height: GREETING_HEIGHT,
              fontFamily: "Grandstander",
              fontSize: 26,
              fontWeight: 800,
              fontStyle: "italic",
              color: TEXT_COLOR,
            }}
          >
            Hey {data.firstName},
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", width: WIDTH, height: HEIGHT }}>
        {data.isSunsetHomeBase ? (
          // Sunset is closed - every photo above came from orders placed
          // there, which would read as if it's still somewhere to go. The
          // member-offer page's own embed of this same member already
          // falls back to a plain item list instead of a photo for exactly
          // this reason (see its isSunsetHomeBase case); this mirrors that.
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              width: WIDTH,
              height: HEIGHT,
              alignItems: "center",
              justifyContent: "center",
              gap: 14,
              padding: "0 32px",
            }}
          >
            <div
              style={{
                display: "flex",
                fontFamily: "Nunito",
                fontSize: 20,
                fontWeight: 900,
                fontStyle: "italic",
                letterSpacing: 1.5,
                color: TEXT_COLOR,
                textTransform: "uppercase",
              }}
            >
              Your Top Items
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              {items.map((item, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    fontFamily: "Grandstander",
                    fontSize: 25,
                    fontWeight: 800,
                    fontStyle: "italic",
                    color: TEXT_COLOR,
                    textAlign: "center",
                  }}
                >
                  {truncateName(labelFor(item), 40)}
                </div>
              ))}
            </div>
          </div>
        ) : isTiedForTop ? (
          <div style={{ display: "flex", flexDirection: "column", width: WIDTH, height: HEIGHT }}>
            <div style={{ display: "flex", width: WIDTH, justifyContent: "center", padding: "16px 24px 0" }}>
              <div
                style={{
                  display: "flex",
                  fontFamily: "Nunito",
                  fontSize: 20,
                  fontWeight: 900,
                  fontStyle: "italic",
                  letterSpacing: 1.5,
                  color: TEXT_COLOR,
                  textTransform: "uppercase",
                }}
              >
                Your Top Items
              </div>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                width: WIDTH,
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                gap: tiedRowGap,
                padding: "6px 24px",
              }}
            >
              {tiedRows.map((row, r) => (
                <div key={r} style={{ display: "flex", justifyContent: "center", gap: tiedTileGap }}>
                  {row.map((item, i) => (
                    <div
                      key={i}
                      style={{ display: "flex", flexDirection: "column", alignItems: "center", width: tiedTileWidth }}
                    >
                      <div
                        style={{
                          position: "relative",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: tiedTileWidth,
                          height: tiedTileHeight,
                          borderRadius: 8,
                          overflow: "hidden",
                          background: "#ffffff",
                        }}
                      >
                        {item.image ? (
                          <img
                            src={item.image}
                            alt=""
                            width={tiedTileWidth}
                            height={tiedTileHeight}
                            style={{ objectFit: "contain" }}
                          />
                        ) : (
                          utensilsIcon("small")
                        )}
                        {countBadge(item.count, "small")}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          marginTop: 4,
                          textAlign: "center",
                          fontFamily: "Grandstander",
                          fontSize: 12,
                          fontWeight: 800,
                          fontStyle: "italic",
                          color: TEXT_COLOR,
                        }}
                      >
                        {truncateName(labelFor(item), tiedNameMaxLength)}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        ) : isSingleItem ? (
          // Satori (the renderer behind ImageResponse) needs flexDirection
          // spelled out here - leaving it to default to "row" the way a
          // browser would left this unsymmetrically off-center, confirmed
          // by diffing left/right pixel margins directly, not just by eye.
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              width: WIDTH,
              height: HEIGHT,
              alignItems: "center",
              justifyContent: "center",
              gap: 18,
            }}
          >
            <div
              style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 264,
                height: 176,
                flexShrink: 0,
                borderRadius: 12,
                overflow: "hidden",
                background: "#ffffff",
              }}
            >
              {hero.image ? (
                <img src={hero.image} alt="" width={264} height={176} style={{ objectFit: "contain" }} />
              ) : (
                utensilsIcon("large")
              )}
              {countBadge(hero.count, "large")}
            </div>
            <div style={{ display: "flex", flexDirection: "column", maxWidth: 280, gap: 4 }}>
              <div
                style={{
                  display: "flex",
                  fontFamily: "Nunito",
                  fontSize: 12,
                  fontWeight: 900,
                  fontStyle: "italic",
                  letterSpacing: 1.5,
                  color: "rgba(190,66,39,0.7)",
                  textTransform: "uppercase",
                }}
              >
                Your #1 this year
              </div>
              <div
                style={{
                  display: "flex",
                  fontFamily: "Grandstander",
                  fontSize: 25,
                  fontWeight: 800,
                  fontStyle: "italic",
                  color: TEXT_COLOR,
                  lineHeight: 1.15,
                }}
              >
                {truncateName(labelFor(hero), 34)}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", width: WIDTH, height: HEIGHT }}>
            {/* The hero: the #1 item's own photo, bigger than it's shown on
                order.rachelskitchen.com so it reads as the headline photo. */}
            <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "20px 24px 0" }}>
              <div
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 264,
                  height: 176,
                  flexShrink: 0,
                  borderRadius: 12,
                  overflow: "hidden",
                  background: "#ffffff",
                }}
              >
                {hero.image ? (
                  <img src={hero.image} alt="" width={264} height={176} style={{ objectFit: "contain" }} />
                ) : (
                  utensilsIcon("large")
                )}
                {countBadge(hero.count, "large")}
              </div>
              <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, gap: 4 }}>
                <div
                  style={{
                    display: "flex",
                    fontFamily: "Nunito",
                    fontSize: 12,
                    fontWeight: 900,
                    fontStyle: "italic",
                    letterSpacing: 1.5,
                    color: "rgba(190,66,39,0.7)",
                    textTransform: "uppercase",
                  }}
                >
                  Your #1 this year
                </div>
                <div
                  style={{
                    display: "flex",
                    fontFamily: "Grandstander",
                    fontSize: 25,
                    fontWeight: 800,
                    fontStyle: "italic",
                    color: TEXT_COLOR,
                    lineHeight: 1.15,
                  }}
                >
                  {truncateName(labelFor(hero), 34)}
                </div>
              </div>
            </div>

            {/* The runner-ups: smaller photo cards, same full-photo treatment. */}
            {runnerUps.length > 0 && (
              <div
                style={{
                  display: "flex",
                  flex: 1,
                  alignItems: "center",
                  gap: 10,
                  padding: "8px 24px 10px",
                }}
              >
                {runnerUps.map((item, i) => (
                  <div key={i} style={{ display: "flex", flexDirection: "column", width: 120 }}>
                    <div
                      style={{
                        position: "relative",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 120,
                        height: 80,
                        borderRadius: 8,
                        overflow: "hidden",
                        background: "#ffffff",
                      }}
                    >
                      {item.image ? (
                        <img src={item.image} alt="" width={120} height={80} style={{ objectFit: "contain" }} />
                      ) : (
                        utensilsIcon("small")
                      )}
                      {countBadge(item.count, "small")}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        marginTop: 4,
                        fontFamily: "Grandstander",
                        fontSize: 12,
                        fontWeight: 800,
                        fontStyle: "italic",
                        color: TEXT_COLOR,
                      }}
                    >
                      {truncateName(labelFor(item), 34)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        </div>
      </div>
    ),
    { width: WIDTH, height: cardHeight, fonts }
  );

  if (shouldLogCollageView) recordPageView(member!, paramName!, "wrapped", "collage_image");

  if (!holiday) return toCachedJpegResponse(collageImage);

  const holidayBackdrop = await loadImageDataUri("holiday-collage-backdrop.jpg", "image/jpeg");

  const cardDataUri = await imageResponseToPngDataUri(collageImage);
  const holidayImage = new ImageResponse(
    (
      <div style={{ display: "flex", width: HOLIDAY_WIDTH, height: HOLIDAY_HEIGHT, position: "relative" }}>
        <img
          src={holidayBackdrop}
          width={HOLIDAY_WIDTH}
          height={HOLIDAY_HEIGHT}
          style={{ position: "absolute", top: 0, left: 0 }}
        />
        <img
          src={cardDataUri}
          width={HOLIDAY_CARD.width}
          height={HOLIDAY_CARD.height}
          style={{ position: "absolute", left: HOLIDAY_CARD.left, top: HOLIDAY_CARD.top, borderRadius: 10 }}
        />
      </div>
    ),
    { width: HOLIDAY_WIDTH, height: HOLIDAY_HEIGHT }
  );
  return toCachedJpegResponse(holidayImage);
}
