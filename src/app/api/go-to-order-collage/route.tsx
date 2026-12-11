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
// Satori has no CSS text-overflow support, so long names are truncated by
// hand instead of relying on the browser to clip them.
function truncateName(name: string, maxLength: number): string {
  return name.length > maxLength ? `${name.slice(0, maxLength - 1).trimEnd()}…` : name;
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

export async function GET(request: NextRequest) {
  // Como sends a member's ID under different param names depending on which
  // of its own features built the link — "member" (Como Member ID) or
  // "memberkey" (Membership Key) — so accept either.
  const memberParam = request.nextUrl.searchParams.get("member")?.trim();
  const memberkeyParam = request.nextUrl.searchParams.get("memberkey")?.trim();
  const member = memberParam || memberkeyParam;
  const paramName = memberParam ? "member" : memberkeyParam ? "memberkey" : undefined;
  const fonts = await loadFonts();

  const data = member ? await getMemberCollageData(member) : null;
  const items = data?.items ?? [];

  if (!data || items.length === 0) {
    // No purchase data at all. Tell apart a real member who just hasn't
    // ordered in 2026 (show the win-back message) from an unknown/bad link
    // (show the plain logo, same as always) by checking the full roster.
    const lapsedMember = member ? await findLapsedMember(member) : null;

    if (lapsedMember) {
      // No purchase history means no personal photos to draw on, so this
      // uses a fixed, broadly appealing spread of real menu photos instead —
      // food, not a logo, is what should sell someone on coming back.
      const backdropFiles = ["arugula-pear-salad.jpg", "bbq-chicken-wrap.jpg", "buttermilk-pancakes.jpg"];
      const backdropPhotos = await Promise.all(
        backdropFiles.map((f) => loadImageDataUri(`menu-images/${f}`, "image/jpeg"))
      );
      const tileWidth = WIDTH / backdropPhotos.length;
      const winBack = new ImageResponse(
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
            <div style={{ position: "absolute", top: 0, left: 0, display: "flex" }}>
              {backdropPhotos.map((src, i) => (
                <img
                  key={i}
                  src={src}
                  width={tileWidth}
                  height={HEIGHT}
                  style={{ objectFit: "cover", opacity: 0.5 }}
                />
              ))}
            </div>
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                display: "flex",
                background: "linear-gradient(180deg, rgba(60,20,12,0.55) 0%, rgba(60,20,12,0.92) 100%)",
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
                {lapsedMember.firstName
                  ? `We missed you in 2026, ${lapsedMember.firstName}`
                  : "We missed you in 2026"}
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
                Looking forward to seeing you in 2027
              </div>
            </div>
          </div>
        ),
        { width: WIDTH, height: HEIGHT, fonts }
      );
      if (member && paramName) recordPageView(member, paramName, "lapsed", "collage_image");
      return toCachedJpegResponse(winBack);
    }

    if (member && paramName) recordPageView(member, paramName, "not_found", "collage_image");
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

  const itemsWithDataUris = await Promise.all(
    items.map(async (i) => ({
      name: i.name,
      count: i.count,
      image: i.image ? await loadImageDataUri(i.image.replace(/^\//, ""), "image/jpeg") : null,
    }))
  );
  const [hero, ...runnerUps] = itemsWithDataUris;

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

  // The same fork/knife/spoon mark order.rachelskitchen.com uses on its own
  // "Begin Order" buttons - shown in place of a photo for an item that
  // doesn't have one yet, muted rather than solid so it reads as a
  // placeholder rather than a button.
  function utensilsIcon(size: "large" | "small") {
    const height = size === "large" ? 56 : 32;
    const width = Math.round(height * (416 / 512));
    return (
      <svg width={width} height={height} viewBox="0 0 416 512" fill="rgba(190,66,39,0.3)">
        <path d="M207.9 15.2c.8 4.7 16.1 94.5 16.1 128.8 0 52.3-27.8 89.6-68.9 104.6L168 486.7c.7 13.7-10.2 25.3-24 25.3H80c-13.7 0-24.7-11.5-24-25.3l12.9-238.1C27.7 233.6 0 196.2 0 144 0 109.6 15.3 19.9 16.1 15.2 19.3-5.1 61.4-5.4 64 16.3v141.2c1.3 3.4 15.1 3.2 16 0 1.4-25.3 7.9-139.2 8-141.8 3.3-20.8 44.7-20.8 47.9 0 .2 2.7 6.6 116.5 8 141.8.9 3.2 14.8 3.4 16 0V16.3c2.6-21.6 44.8-21.4 48-1.1zm119.2 285.7l-15 185.1c-1.2 14 9.9 26 23.9 26h56c13.3 0 24-10.7 24-24V24c0-13.2-10.7-24-24-24-82.5 0-221.4 178.5-64.9 300.9z" />
      </svg>
    );
  }

  const collageImage = new ImageResponse(
    (
      <div
        style={{
          width: WIDTH,
          height: HEIGHT,
          display: "flex",
          flexDirection: "column",
          background: PANEL_BG,
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", padding: "12px 24px 0" }}>
          <div
            style={{
              display: "flex",
              fontFamily: "Nunito",
              fontSize: 11,
              fontWeight: 900,
              fontStyle: "italic",
              letterSpacing: 2,
              color: TEXT_COLOR,
              textTransform: "uppercase",
            }}
          >
            Rachel&apos;s Wrapped
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 3,
              fontFamily: "Grandstander",
              fontSize: 18,
              fontWeight: 800,
              fontStyle: "italic",
              color: TEXT_COLOR,
            }}
          >
            Hey {data.firstName}, here&apos;s your top items
          </div>
        </div>

        {/* The hero: the #1 item's own photo, at the same 205x137 size it's
            shown at on order.rachelskitchen.com, so this reads as "the real
            photo from the menu" rather than a shrunken thumbnail. */}
        <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "10px 24px 0" }}>
          <div
            style={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 205,
              height: 137,
              flexShrink: 0,
              borderRadius: 10,
              overflow: "hidden",
              background: "#ffffff",
            }}
          >
            {hero.image ? (
              <img src={hero.image} alt="" width={205} height={137} style={{ objectFit: "contain" }} />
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
              {truncateName(hero.name, 34)}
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
                  {truncateName(item.name, 20)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    ),
    { width: WIDTH, height: HEIGHT, fonts }
  );

  if (member && paramName) recordPageView(member, paramName, "wrapped", "collage_image");
  return toCachedJpegResponse(collageImage);
}
