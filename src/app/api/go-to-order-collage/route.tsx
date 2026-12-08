import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { getMemberWrapped, getMemberCollageItems } from "@/lib/stats";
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
const BG = "#171717";
const ACCENT = "#bde23b";

let fontsPromise: Promise<
  { name: string; data: Buffer; weight: 400 | 500 | 700 | 800; style: "normal" }[]
> | null = null;

function loadFonts() {
  if (!fontsPromise) {
    const dir = path.join(process.cwd(), "public", "fonts");
    fontsPromise = Promise.all([
      readFile(path.join(dir, "Rubik-Regular.ttf")),
      readFile(path.join(dir, "Rubik-Medium.ttf")),
      readFile(path.join(dir, "Rubik-Bold.ttf")),
      readFile(path.join(dir, "Rubik-ExtraBold.ttf")),
    ]).then(([regular, medium, bold, extraBold]) => [
      { name: "Rubik", data: regular, weight: 400 as const, style: "normal" as const },
      { name: "Rubik", data: medium, weight: 500 as const, style: "normal" as const },
      { name: "Rubik", data: bold, weight: 700 as const, style: "normal" as const },
      { name: "Rubik", data: extraBold, weight: 800 as const, style: "normal" as const },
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

export async function GET(request: NextRequest) {
  const member = request.nextUrl.searchParams.get("member")?.trim();
  const fonts = await loadFonts();

  const wrapped = member ? await getMemberWrapped(member) : null;
  const items = wrapped && member ? await getMemberCollageItems(member) : [];

  if (!wrapped || items.length === 0) {
    const logo = await loadImageDataUri("rk-logo.png", "image/png");
    return new ImageResponse(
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
  }

  const itemsWithDataUris = await Promise.all(
    items.map(async (i) => ({
      name: i.name,
      count: i.count,
      image: await loadImageDataUri(i.image.replace(/^\//, ""), "image/jpeg"),
    }))
  );

  const tiles = layoutCollage(itemsWithDataUris, WIDTH, HEIGHT, { minSize: 100, maxSize: 240 });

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
                  color: "#ffffff",
                  fontWeight: 700,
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
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: 2,
              color: ACCENT,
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
              fontSize: 14,
              fontWeight: 500,
              color: ACCENT,
              textTransform: "uppercase",
              letterSpacing: 1,
            }}
          >
            Hey {wrapped.firstName} &mdash; your go-to order
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 28,
              fontWeight: 800,
              color: "#ffffff",
              marginTop: 2,
            }}
          >
            {wrapped.favoriteItem}
          </div>
        </div>
      </div>
    ),
    { width: WIDTH, height: HEIGHT, fonts }
  );
}
