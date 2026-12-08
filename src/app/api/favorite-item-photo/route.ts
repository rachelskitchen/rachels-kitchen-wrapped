import { NextRequest, NextResponse } from "next/server";
import { getMemberWrapped } from "@/lib/stats";

// Used as a Dynamic Url image source in Como email campaigns — Como fetches
// this per recipient at send time, so it needs to redirect to a real image
// URL rather than return JSON. Falls back to the logo when the member isn't
// found or their favorite item has no matching photo.
const FALLBACK_IMAGE = "/rk-logo.png";

export async function GET(request: NextRequest) {
  const member = request.nextUrl.searchParams.get("member")?.trim();
  const wrapped = member ? await getMemberWrapped(member) : null;
  const image = wrapped?.favoriteItemImage ?? FALLBACK_IMAGE;

  return NextResponse.redirect(new URL(image, request.nextUrl.origin), 302);
}
