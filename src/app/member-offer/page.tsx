import Image from "next/image";
import { getMemberWrapped } from "@/lib/stats";

function formatMoney(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function formatMonthYear(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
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
  const member =
    typeof rawParams.member === "string"
      ? rawParams.member
      : typeof rawParams.memberkey === "string"
        ? rawParams.memberkey
        : undefined;
  const memberIdentifier = member?.trim();
  const wrapped = memberIdentifier ? await getMemberWrapped(memberIdentifier) : null;

  // Vercel's own CDN/function logs never keep the query string (by design,
  // since it can carry PII) — so this is the only way to see which member a
  // given page view was actually for. Logging the whole raw params object
  // (not just the "member" key we expect) so an unexpected param name or
  // extra junk shows up instead of just reading as "(none)".
  console.log(
    `[member-offer] raw=${JSON.stringify(rawParams)} resolved=${wrapped ? wrapped.firstName : "not found"}`
  );

  if (!wrapped) {
    return (
      <main className="flex min-h-full flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <Image src="/rk-logo.png" alt="Rachel's Kitchen" width={120} height={120} priority />
        <h1 className="text-2xl font-bold">We couldn&rsquo;t find that member</h1>
        <p className="max-w-sm text-white/70">
          Double check the link from your email or text — or just come visit us and we&rsquo;ll get you set up.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-full w-full max-w-md flex-1 flex-col gap-6 px-5 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <Image src="/rk-logo.png" alt="Rachel's Kitchen" width={88} height={88} priority />
        <p className="text-sm font-medium uppercase tracking-widest text-accent">
          Your Rachel&rsquo;s Kitchen, Wrapped
        </p>
        <h1 className="text-3xl font-bold">
          Hey {wrapped.firstName}! Here&rsquo;s your {formatMonthYear(wrapped.firstVisit)}&ndash;
          {formatMonthYear(wrapped.lastVisit)}
        </h1>
      </div>

      <section className="flex flex-col items-center gap-1 rounded-3xl bg-brand px-6 py-10 text-center text-white shadow-lg">
        <p className="text-sm font-medium uppercase tracking-wide text-white/80">You spent</p>
        <p className="text-5xl font-extrabold">{formatMoney(wrapped.totalSpent)}</p>
        <p className="text-sm text-white/80">across {wrapped.visitCount} visits</p>
      </section>

      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-white/10 px-4 py-6 text-center">
          <p className="text-3xl font-extrabold text-accent">{wrapped.visitCount}</p>
          <p className="text-xs uppercase tracking-wide text-white/70">Visits</p>
        </div>
        <div className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-white/10 px-4 py-6 text-center">
          <p className="text-3xl font-extrabold text-accent">{formatMoney(wrapped.avgPerVisit)}</p>
          <p className="text-xs uppercase tracking-wide text-white/70">Average per visit</p>
        </div>
      </div>

      <section className="flex flex-col items-center gap-1 rounded-2xl bg-white/10 px-6 py-6 text-center">
        <p className="text-xs font-medium uppercase tracking-wide text-white/70">Your go-to order</p>
        {wrapped.favoriteItemImage && (
          <Image
            src={wrapped.favoriteItemImage}
            alt={wrapped.favoriteItem}
            width={160}
            height={160}
            className="my-2 h-40 w-40 rounded-2xl object-cover"
          />
        )}
        <p className="text-2xl font-bold text-accent">{wrapped.favoriteItem}</p>
        {wrapped.topItems.length > 1 && (
          <p className="mt-2 text-sm text-white/70">
            Also on repeat:{" "}
            {wrapped.topItems
              .slice(1)
              .map((i) => i.name)
              .join(", ")}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-1 rounded-2xl bg-white/10 px-6 py-6 text-center">
        <p className="text-xs font-medium uppercase tracking-wide text-white/70">Your home base</p>
        <p className="text-2xl font-bold text-accent">{wrapped.favoriteLocation}</p>
        {wrapped.locationsVisited > 1 && (
          <p className="mt-2 text-sm text-white/70">
            You also stopped by {wrapped.locationsVisited - 1} other location
            {wrapped.locationsVisited - 1 === 1 ? "" : "s"}
          </p>
        )}
      </section>

      <p className="mt-2 text-center text-sm text-white/60">
        Thanks for being part of Rachel&rsquo;s Kitchen. Here&rsquo;s to more good meals ahead.
      </p>
    </main>
  );
}
