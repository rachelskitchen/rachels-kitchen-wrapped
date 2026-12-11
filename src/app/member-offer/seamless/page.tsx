import Image from "next/image";
import { getMemberWrapped, getMemberVisitPattern, findLapsedMember } from "@/lib/stats";

// Design comparison only - same data and routes as /member-offer, laid out
// as one continuous page instead of stacked cards. Not linked from Como;
// visit directly with the same ?member=... or ?memberkey=... query to see
// it against a real member. Delete this route (and its duplicated fetch
// logic) once a direction is picked, rather than keeping both long-term.

const TRADITIONAL_VALLEY_LOCATIONS = [
  "The Star",
  "The District",
  "The Trails",
  "Hualapai",
  "Centennial Hills",
  "Town Square",
];
const ALL_LOCATIONS = [...TRADITIONAL_VALLEY_LOCATIONS, "The Airport"];

// A thin rule instead of a card edge - the seam between sections is a line,
// not a box.
function Divider() {
  return <div className="h-px w-full bg-brand/15" />;
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-medium uppercase tracking-[0.2em] text-brand/60">{children}</p>;
}

export default async function MemberOfferSeamlessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParams;
  const paramName =
    typeof rawParams.member === "string" ? "member" : typeof rawParams.memberkey === "string" ? "memberkey" : undefined;
  const member = paramName === "member" ? (rawParams.member as string) : paramName === "memberkey" ? (rawParams.memberkey as string) : undefined;
  const memberIdentifier = member?.trim();
  const wrapped = memberIdentifier ? await getMemberWrapped(memberIdentifier) : null;
  const visitPattern = memberIdentifier ? await getMemberVisitPattern(memberIdentifier) : null;
  const lapsedMember = !wrapped && memberIdentifier ? await findLapsedMember(memberIdentifier) : null;
  const isSunsetHomeBase = wrapped?.favoriteLocation === "Sunset";
  const isSunsetOnly = isSunsetHomeBase && wrapped!.locationsVisited === 1;

  // This variant is for visual comparison only - it doesn't call
  // recordPageView itself (only the embedded top-items image's own route
  // does, same as on /member-offer), so trying it out doesn't skew the real
  // wrapped/lapsed/not_found counts Como's campaign reporting depends on.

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
            src={`/api/go-to-order-collage?member=${encodeURIComponent(memberIdentifier!)}`}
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
            <p className="font-display text-xl font-extrabold text-brand">Come see us at any of our 7 locations</p>
            <p className="text-sm text-brand/70">{ALL_LOCATIONS.join(" · ")}</p>
            <p className="text-sm text-brand/70">We&rsquo;d love to catch up over a meal.</p>
          </div>

          <p className="text-center text-base text-brand/60">
            Thanks for being a loyal member of our Preferred Guest program. Here&rsquo;s to more wholesome &amp;
            delicious meals ahead.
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
        <div className="flex flex-col items-center gap-1 text-center">
          <Eyebrow>Your Top Items</Eyebrow>
          <div className="mt-1 flex flex-col items-center gap-1">
            {wrapped.topItems.map((item) => (
              <p key={item.name} className="font-display text-xl font-extrabold text-brand">
                {item.name}
              </p>
            ))}
          </div>
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- server-rendered PNG/JPEG from our own API, not a static asset next/image can optimize
        <img
          src={`/api/go-to-order-collage?member=${encodeURIComponent(memberIdentifier!)}`}
          alt="Your top items"
          width={600}
          height={350}
          className="w-full rounded-2xl"
        />
      )}

      <Divider />

      {!isSunsetHomeBase && (
        <div className="flex flex-col items-center gap-1 text-center">
          <Eyebrow>Your home base</Eyebrow>
          <p className="font-display text-2xl font-extrabold text-brand">{wrapped.favoriteLocation}</p>
          {wrapped.locationsVisited > 1 && (
            <p className="mt-1 text-sm text-brand/70">
              {wrapped.locationStyle}, {wrapped.locationsVisited} locations and counting
            </p>
          )}
        </div>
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
                  Usually stops by on {visitPattern.favoriteDayOfWeek}s &middot; {visitPattern.dayStyle}
                </p>
              </>
            ) : (
              <>
                <p className="font-display text-2xl font-extrabold text-brand">
                  {visitPattern.visitorType.replace(" Regular", "")}
                </p>
                <p className="mt-1 text-sm text-brand/70">Seen on a {visitPattern.favoriteDayOfWeek} so far</p>
              </>
            )}
          </div>
        </>
      )}

      <Divider />

      {isSunsetOnly ? (
        <div className="flex flex-col items-center gap-2 text-center">
          <Eyebrow>For Your 2027 Consideration</Eyebrow>
          <p className="font-display text-xl font-extrabold text-brand">Visit one of our 6 Traditional Valley locations</p>
          <p className="text-sm text-brand/70">{TRADITIONAL_VALLEY_LOCATIONS.join(" · ")}</p>
          <p className="text-sm text-brand/70">
            Our Sunset location has closed &mdash; we&rsquo;d love to see you at another one.
          </p>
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
        Thanks for being a loyal member of our Preferred Guest program. Here&rsquo;s to more wholesome &amp; delicious
        meals ahead.
      </p>
    </main>
  );
}
