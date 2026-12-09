import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import sharp from "sharp";
import { getMemberCollageData, findLapsedMember, recordPageView } from "@/lib/stats";
import { layoutCollage } from "@/lib/collage-layout";

// Used as a Dynamic Url image source in Como email campaigns. Como fetches
// this per recipient at send time and expects a real image back, so instead
// of redirecting to one static photo (see /api/favorite-item-photo), this
// renders a one-off PNG per member: a cloud of their own order photos sized
// by how often they ordered each one, with their favorite spelled out in
// text underneath — so the wording always matches whichever photo is
// biggest, without depending on Como's own merge-tag fields.
const WIDTH = 600;
const HEIGHT = 350;
const CAPTION_HEIGHT = 96;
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
              Rachel&apos;s Kitchen, Wrapped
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
      image: await loadImageDataUri(i.image.replace(/^\//, ""), "image/jpeg"),
    }))
  );

  const tiles = layoutCollage(itemsWithDataUris, WIDTH, HEIGHT, { minSize: 100, maxSize: 240 });

  const collageImage = new ImageResponse(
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
        {/* Satori (the renderer behind ImageResponse) has no z-index — layers
            stack in DOM order — so the biggest tile is rendered last, to sit
            on top of whatever it overlaps. Tiles arrive sorted largest first,
            since that's also "most ordered" order. */}
        {[...tiles].reverse().map((t, i) => {
          const badgeFontSize = Math.max(11, Math.min(20, Math.round(t.size / 13)));
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: Math.round(t.x),
                top: Math.round(t.y),
                width: t.size,
                height: t.size,
                display: "flex",
                transform: `rotate(${t.rotate}deg)`,
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: t.size,
                  height: t.size,
                  display: "flex",
                  borderRadius: 22,
                  overflow: "hidden",
                  boxShadow: "0 12px 26px rgba(0,0,0,0.55)",
                }}
              >
                <img
                  src={t.item.image}
                  width={t.size}
                  height={t.size}
                  style={{ objectFit: "cover" }}
                />
              </div>
              <div
                style={{
                  position: "absolute",
                  right: 8,
                  bottom: 8,
                  display: "flex",
                  background: "rgba(10,10,10,0.82)",
                  color: CREAM,
                  fontFamily: "Nunito",
                  fontWeight: 900,
                  fontStyle: "italic",
                  fontSize: badgeFontSize,
                  padding: "3px 9px",
                  borderRadius: 999,
                }}
              >
                &times;{t.item.count}
              </div>
            </div>
          );
        })}

        <div
          style={{
            position: "absolute",
            top: 18,
            left: 22,
            display: "flex",
          }}
        >
          <div
            style={{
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
            Rachel&apos;s Kitchen, Wrapped
          </div>
        </div>

        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            width: WIDTH,
            height: CAPTION_HEIGHT,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            padding: "0 26px",
            background:
              "linear-gradient(to bottom, rgba(23,23,23,0) 0%, rgba(14,14,14,0.94) 60%)",
          }}
        >
          <div
            style={{
              display: "flex",
              fontFamily: "Nunito",
              fontSize: 14,
              fontWeight: 900,
              fontStyle: "italic",
              color: CREAM,
              textTransform: "uppercase",
              letterSpacing: 1,
            }}
          >
            Hey {data.firstName}, your go-to order
          </div>
          <div
            style={{
              display: "flex",
              fontFamily: "Grandstander",
              fontSize: 28,
              fontWeight: 800,
              fontStyle: "italic",
              color: CREAM,
              marginTop: 2,
            }}
          >
            {data.favoriteItem}
          </div>
        </div>
      </div>
    ),
    { width: WIDTH, height: HEIGHT, fonts }
  );

  if (member && paramName) recordPageView(member, paramName, "wrapped", "collage_image");
  return toCachedJpegResponse(collageImage);
}
