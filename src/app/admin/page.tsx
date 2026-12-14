import { cookies } from "next/headers";
import {
  getPageViewReport,
  loginLockedUntil,
  recordFailedLogin,
  clearLoginAttempts,
  type PageViewOutcome,
  type PageViewSource,
} from "@/lib/stats";
import { OUTCOME_LABELS, SOURCE_LABELS, SOURCE_ROW_LABELS, openTypeLabel } from "@/lib/page-view-labels";
import { ADMIN_COOKIE_NAME, makeSessionToken, clientIp, isAdminAuthed } from "@/lib/admin-auth";

async function login(formData: FormData) {
  "use server";
  const password = formData.get("password");
  const expected = process.env.ADMIN_PASSWORD;
  const ip = await clientIp();

  // A fixed delay on every attempt, success or failure, slows down a
  // scripted guesser beyond what the lockout alone would - most of the cost
  // of an online attack is round trips, and this makes each one pricier.
  await new Promise((resolve) => setTimeout(resolve, 500));

  if ((await loginLockedUntil(ip)) !== null) return;

  if (expected && typeof password === "string" && password === expected) {
    await clearLoginAttempts(ip);
    const store = await cookies();
    store.set(ADMIN_COOKIE_NAME, makeSessionToken(expected), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });
    return;
  }

  await recordFailedLogin(ip);
}

async function logout() {
  "use server";
  const store = await cookies();
  store.delete(ADMIN_COOKIE_NAME);
}

export default async function AdminPage() {
  const isAuthed = await isAdminAuthed();

  if (!isAuthed) {
    const lockedUntil = await loginLockedUntil(await clientIp());
    return (
      <main
        className="flex min-h-full flex-1 flex-col items-center justify-center gap-4 p-8"
        style={{ fontFamily: "Arial, Helvetica, sans-serif", fontStyle: "normal", fontWeight: 400 }}
      >
        <form action={login} className="flex w-full max-w-xs flex-col gap-3">
          <h1 className="text-center text-lg font-semibold text-brand">Admin</h1>
          {lockedUntil && (
            <p className="text-center text-sm text-brand/70">
              Too many attempts. Try again after{" "}
              {lockedUntil.toLocaleTimeString("en-US", {
                timeZone: "America/Los_Angeles",
                hour: "numeric",
                minute: "2-digit",
              })}{" "}
              Pacific.
            </p>
          )}
          <input
            type="password"
            name="password"
            placeholder="Password"
            autoFocus
            className="rounded-lg border border-brand/20 px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-brand-light">
            Log in
          </button>
        </form>
      </main>
    );
  }

  const report = await getPageViewReport();

  return (
    <main
      className="mx-auto flex min-h-full w-full max-w-3xl flex-1 flex-col gap-6 px-5 py-10"
      style={{ fontFamily: "Arial, Helvetica, sans-serif", fontStyle: "normal", fontWeight: 400 }}
    >
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-brand">Wrapped page opens</h1>
        <div className="flex items-center gap-4">
          <a href="/api/admin/export-pageviews" className="text-sm text-brand/60 underline">
            Download CSV
          </a>
          <form action={logout}>
            <button type="submit" className="text-sm text-brand/60 underline">
              Log out
            </button>
          </form>
        </div>
      </div>

      {(Object.keys(SOURCE_LABELS) as PageViewSource[]).map((source) => {
        const breakdown = report.bySource[source];
        return (
          <div key={source} className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-brand/70">
              {SOURCE_LABELS[source]}
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatTile label="Total" value={breakdown.totalOpens} />
              <StatTile label="Distinct members" value={breakdown.distinctMembers} />
              <StatTile label="Wrapped" value={breakdown.counts.wrapped} />
              <StatTile label="Sunset-only" value={breakdown.counts.sunset_only} />
              <StatTile label="Win-back (lapsed)" value={breakdown.counts.lapsed} />
              <StatTile label="No items recorded" value={breakdown.counts.no_items} />
              <StatTile label="Not found" value={breakdown.counts.not_found} />
              {source === "member_offer" && (
                <>
                  <StatTile label="Email link" value={breakdown.openTypeCounts["Email link"]} />
                  <StatTile label="App link" value={breakdown.openTypeCounts["App link"]} />
                </>
              )}
            </div>
          </div>
        );
      })}

      <section className="overflow-hidden rounded-xl border border-brand/10">
        <table className="w-full text-left text-sm">
          <thead className="bg-brand/5 text-xs uppercase tracking-wide text-brand/60">
            <tr>
              <th className="px-4 py-2 font-medium">When (Pacific)</th>
              <th className="px-4 py-2 font-medium">Source</th>
              <th className="px-4 py-2 font-medium">Outcome</th>
              <th className="px-4 py-2 font-medium">Open type</th>
              <th className="px-4 py-2 font-medium">Guest</th>
            </tr>
          </thead>
          <tbody>
            {report.recent.map((row, i) => (
              <tr key={i} className="border-t border-brand/10">
                <td className="whitespace-nowrap px-4 py-2 text-brand/70">
                  {row.viewedAt.toLocaleString("en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "America/Los_Angeles",
                  })}
                </td>
                <td className="px-4 py-2 text-brand/70">
                  {SOURCE_ROW_LABELS[row.source as PageViewSource] ?? row.source}
                </td>
                <td className="px-4 py-2 text-brand">{OUTCOME_LABELS[row.outcome as PageViewOutcome] ?? row.outcome}</td>
                <td className="px-4 py-2 text-brand/70">
                  {openTypeLabel(row.source as PageViewSource, row.openType)}
                </td>
                <td className="px-4 py-2 text-brand/70">
                  {row.guestName}
                  <div className="text-xs text-brand/50">{row.email}</div>
                </td>
              </tr>
            ))}
            {report.recent.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-brand/50">
                  No opens logged yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <p className="text-xs text-brand/50">Showing the most recent {report.recent.length} opens.</p>
    </main>
  );
}

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-white px-4 py-3 shadow-sm">
      <p className="text-2xl font-semibold text-brand">{value}</p>
      <p className="text-xs uppercase tracking-wide text-brand/60">{label}</p>
    </div>
  );
}
