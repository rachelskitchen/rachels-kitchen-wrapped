import Image from "next/image";
import { getMemberWrapped, getMemberVisitPattern, findLapsedMember, recordPageView } from "@/lib/stats";

// The 7 locations open today. "Traditional Valley" means all of these
// except Harry Reid International Airport - its own terminal counter isn't
// somewhere a former Sunset regular would casually drop by for a meal.
const TRADITIONAL_VALLEY_LOCATIONS = [
  "The Star",
  "The District",
  "The Trails",
  "Hualapai",
  "Centennial Hills",
  "Town Square",
];
const ALL_LOCATIONS = [...TRADITIONAL_VALLEY_LOCATIONS, "Harry Reid International Airport"];

// What a former Sunset regular is pointed to instead: The Star swapped out
// for Harry Reid International Airport, at the end of the list.
const SUNSET_SUGGESTED_LOCATIONS = [
  ...TRADITIONAL_VALLEY_LOCATIONS.filter((location) => location !== "The Star"),
  "Harry Reid International Airport",
];

// A thin rule instead of a card edge - the seam between sections is a line,
// not a box.
function Divider() {
  return <div className="h-px w-full bg-brand/15" />;
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-medium uppercase tracking-[0.2em] text-brand/60">{children}</p>;
}

// "Mondays and Wednesdays" / "Mondays, Wednesdays, and Fridays" - only ever
// called with 2 or 3 days (a 2-3 way tie for most-visited); a wider tie gets
// its own generic phrasing instead of a long list, so this never needs to
// handle more than that.
function joinDays(days: string[]): string {
  const plural = days.map((day) => `${day}s`);
  if (plural.length === 2) return plural.join(" and ");
  return `${plural.slice(0, -1).join(", ")}, and ${plural[plural.length - 1]}`;
}

export default async function MemberOfferPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParams;
  // Como sends a member's ID under different param names depending on which
  // of its own features built the link — "member" (Como Member ID, from the
  // Dynamic Url mechanism) or "memberkey" (Membership Key, from Web Views) —
  // so accept either and let the lookup itself match whichever ID it is.
  const paramName =
    typeof rawParams.member === "string" ? "member" : typeof rawParams.memberkey === "string" ? "memberkey" : undefined;
  const member = paramName === "member" ? (rawParams.member as string) : paramName === "memberkey" ? (rawParams.memberkey as string) : undefined;
  const memberIdentifier = member?.trim();
  const wrapped = memberIdentifier ? await getMemberWrapped(memberIdentifier) : null;
  const visitPattern = memberIdentifier ? await getMemberVisitPattern(memberIdentifier) : null;
  // Purchase has nothing for a member who simply hasn't ordered in 2026 —
  // checked only when the purchase-based lookup came up empty, so this
  // never runs for the common case.
  const lapsedMember = !wrapped && memberIdentifier ? await findLapsedMember(memberIdentifier) : null;
  // Sunset is closed. Anyone whose home base is Sunset but who has also
  // visited elsewhere already has somewhere else to go, so they get the
  // ordinary page; only someone who only ever knew Sunset needs the
  // closure callout instead of a now-meaningless dish recommendation.
  const isSunsetHomeBase = wrapped?.favoriteLocation === "Sunset";
  const isSunsetOnly = isSunsetHomeBase && wrapped!.locationsVisited === 1;

  // Vercel's own CDN/function logs never keep the query string (by design,
  // since it can carry PII) — so this is the only way to see which member a
  // given page view was actually for. Logging the whole raw params object
  // (not just the "member" key we expect) so an unexpected param name or
  // extra junk shows up instead of just reading as "(none)".
  console.log(
    `[member-offer] raw=${JSON.stringify(rawParams)} resolved=${
      wrapped ? wrapped.firstName : lapsedMember ? "lapsed member" : "not found"
    }`
  );

  if (memberIdentifier && paramName) {
    recordPageView(
      memberIdentifier,
      paramName,
      wrapped ? (isSunsetOnly ? "sunset_only" : "wrapped") : lapsedMember ? "lapsed" : "not_found"
    );
  }

  if (!wrapped) {
    if (lapsedMember) {
      return (
        <main className="mx-auto flex min-h-full w-full max-w-md flex-1 flex-col gap-8 px-5 py-10">
          <div className="flex flex-col items-center gap-3 text-center">
            <Image src="/12-days-logo.png" alt="12 Days of Rachel's" width={180} height={120} priority />
            {lapsedMember.firstName && (
              <h1 className="font-display text-3xl font-black text-brand">Hey {lapsedMember.firstName}!</h1>
            )}
          </div>

          {/* eslint-disable-next-line @next/next/no-img-element -- server-rendered JPEG from our own API, not a static asset next/image can optimize */}
          <img
            src={`/api/go-to-order-collage?member=${encodeURIComponent(memberIdentifier!)}&embed=1`}
            alt="We missed you in 2026"
            width={600}
            height={350}
            className="w-full rounded-2xl"
          />

          <p className="text-center text-sm text-brand/70">
            It looks like we don&rsquo;t have visits logged on this Preferred Guest account. Let&rsquo;s start 2027
            right with a visit to your local Rachel&rsquo;s Kitchen. We hope to see you soon!
          </p>

          <Divider />

          <div className="flex flex-col items-center gap-3 text-center">
            <Eyebrow>For Your 2027 Consideration</Eyebrow>
            <p className="font-display text-xl font-extrabold text-brand">Come see us at any of our locations</p>
            <p className="text-sm text-brand/70">{ALL_LOCATIONS.join(" · ")}</p>
            <p className="text-sm text-brand/70">We&rsquo;d love to catch up over a meal.</p>
          </div>

          <p className="text-center text-base text-brand/60">
            Thanks for being a member of our Preferred Guest program. Here&rsquo;s to more wholesome &amp; delicious
            meals ahead.
          </p>
        </main>
      );
    }

    return (
      <main className="flex min-h-full flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <Image src="/12-days-logo.png" alt="12 Days of Rachel's" width={180} height={120} priority />
        <h1 className="font-display text-2xl font-black text-brand">We couldn&rsquo;t find that member</h1>
        <p className="max-w-sm text-brand/70">
          Double check the link from your email or text, or just come visit us and we&rsquo;ll get you set up.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-full w-full max-w-md flex-1 flex-col gap-8 px-5 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <Image src="/12-days-logo.png" alt="12 Days of Rachel's" width={180} height={120} priority />
        <h1 className="font-display text-3xl font-black text-brand">
          Hey {wrapped.firstName}! Here&rsquo;s your Rachel&rsquo;s Wrapped year in food for{" "}
          {wrapped.lastVisit.getUTCFullYear()}.
        </h1>
      </div>

      <div className="flex flex-col items-center gap-1 text-center">
        <p className="font-display text-7xl font-black text-brand">{wrapped.visitCount}</p>
        <p className="text-sm font-medium uppercase tracking-[0.2em] text-brand/60">
          visit{wrapped.visitCount === 1 ? "" : "s"} this year
        </p>
      </div>

      <div className="flex items-center justify-center gap-8 text-center">
        <div className="flex flex-col items-center gap-1">
          <p className="font-display text-3xl font-extrabold text-brand">{wrapped.distinctItemsCount}</p>
          <p className="text-xs uppercase tracking-wide text-brand/60">Dishes tried</p>
        </div>
        <div className="h-10 w-px bg-brand/15" />
        <div className="flex flex-col items-center gap-1">
          <p className="font-display text-3xl font-extrabold text-brand">{wrapped.locationsVisited}</p>
          <p className="text-xs uppercase tracking-wide text-brand/60">
            Location{wrapped.locationsVisited === 1 ? "" : "s"} visited
          </p>
        </div>
      </div>

      <Divider />

      {isSunsetHomeBase ? (
        // The image is built from their own order photos, all tied to a
        // store that's gone now — fall back to a plain text list instead.
        <div className="flex flex-col items-center gap-1 text-center">
          <Eyebrow>Your Top Items</Eyebrow>
          <div className="mt-1 flex flex-col items-center gap-1">
            {wrapped.topItems.map((item) => (
              <p key={item.name} className="font-display text-xl font-extrabold text-brand">
                {item.isCatering ? `Catering: ${item.name}` : item.name}
              </p>
            ))}
          </div>
        </div>
      ) : (
        // The image already shows each item's own photo next to its own
        // name and count, so there's nothing left for a text list to add.
        // eslint-disable-next-line @next/next/no-img-element -- server-rendered PNG/JPEG from our own API, not a static asset next/image can optimize
        <img
          src={`/api/go-to-order-collage?member=${encodeURIComponent(memberIdentifier!)}&embed=1`}
          alt="Your top items"
          width={600}
          height={350}
          className="w-full rounded-2xl"
        />
      )}

      {/* Sunset has closed — naming it as someone's home base reads as if
          it's still open, so this card (divider included) is skipped for
          them entirely rather than pointed at a location that no longer
          exists. A standalone divider here would otherwise still render
          next to the one below, leaving an empty gap between two lines
          where this card's content used to be. They still get a location
          nudge, just in the closing section below instead. */}
      {!isSunsetHomeBase && (
        <>
          <Divider />
          <div className="flex flex-col items-center gap-1 text-center">
            <Eyebrow>Your home base</Eyebrow>
            <p className="font-display text-2xl font-extrabold text-brand">{wrapped.favoriteLocation}</p>
            {wrapped.locationsVisited > 1 && (
              <p className="mt-1 text-sm text-brand/70">
                You&rsquo;re an {wrapped.locationStyle} &mdash; {wrapped.locationsVisited} locations and counting
              </p>
            )}
          </div>
        </>
      )}

      {visitPattern && (
        <>
          <Divider />
          <div className="flex flex-col items-center gap-1 text-center">
            <Eyebrow>Your pattern</Eyebrow>
            {visitPattern.sampleSize >= 3 ? (
              <>
                <p className="font-display text-2xl font-extrabold text-brand">{visitPattern.visitorType}</p>
                <p className="mt-1 text-sm text-brand/70">
                  {visitPattern.hasDominantDay
                    ? `Usually stops by on ${visitPattern.favoriteDayOfWeek}s`
                    : visitPattern.topDaysOfWeek.length <= 3
                      ? `Usually stops by on ${joinDays(visitPattern.topDaysOfWeek)}`
                      : "A regular on any day of the week"}
                </p>
              </>
            ) : (
              // Too few logged visits to call anything "usual" — a couple
              // of visits is a data point, not a pattern, so this stays a
              // plain observation instead of a confident label.
              <>
                <p className="font-display text-2xl font-extrabold text-brand">
                  {visitPattern.visitorType.replace(" Regular", "")}
                </p>
                <p className="mt-1 text-sm text-brand/70">
                  Seen on a {visitPattern.topDaysOfWeek.join(" and a ")} so far
                </p>
              </>
            )}
          </div>
        </>
      )}

      <Divider />

      {/* The closing beat: a 2026 recap leads naturally into a nudge toward
          2027. For someone who only ever knew Sunset, a dish suggestion
          means nothing without first telling them where to go, so this spot
          becomes a location nudge instead — but only for them; a Sunset
          regular who already visits other locations gets the ordinary
          recommendation, since they don't need pointing anywhere new. */}
      {isSunsetOnly ? (
        <div className="flex flex-col items-center gap-2 text-center">
          <Eyebrow>For Your 2027 Consideration</Eyebrow>
          <p className="font-display text-xl font-extrabold text-brand">Visit one of our Traditional Valley locations</p>
          <p className="text-sm text-brand/70">{SUNSET_SUGGESTED_LOCATIONS.join(" · ")}</p>
          <p className="text-sm text-brand/70">We&rsquo;d love to see you at one of these.</p>
        </div>
      ) : (
        wrapped.popularWithFans && (
          <div className="flex flex-col items-center gap-2 text-center">
            <Eyebrow>For Your 2027 Consideration</Eyebrow>
            <div className="flex flex-col gap-1">
              {wrapped.popularWithFans.map((item) => (
                <p key={item} className="font-display text-xl font-extrabold text-brand">
                  {item}
                </p>
              ))}
            </div>
            <p className="text-sm text-brand/70">Popular with other {wrapped.favoriteItem} fans</p>
          </div>
        )
      )}

      <p className="mt-2 text-center text-base text-brand/60">
        {/* "Loyal" undersells a regular and oversells someone on their first
        or second visit - 4+ is where that word starts being true. */}
        Thanks for being a{wrapped.visitCount >= 4 ? " loyal" : ""} member of our Preferred Guest program.
        Here&rsquo;s to more wholesome &amp; delicious meals ahead.
      </p>
    </main>
  );
}
