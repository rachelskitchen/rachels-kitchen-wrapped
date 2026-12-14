import { cookies } from "next/headers";
import { getPageViewReport, type PageViewOutcome, type PageViewSource } from "@/lib/stats";

const COOKIE_NAME = "rk_admin_auth";

const OUTCOME_LABELS: Record<PageViewOutcome, string> = {
  wrapped: "Wrapped",
  sunset_only: "Sunset-only",
  lapsed: "Win-back",
  not_found: "Not found",
  no_items: "No items recorded",
};

const SOURCE_LABELS: Record<PageViewSource, string> = {
  member_offer: "Page views",
  collage_image: "Email Image",
};

async function login(formData: FormData) {
  "use server";
  const password = formData.get("password");
  const expected = process.env.ADMIN_PASSWORD;
  if (expected && typeof password === "string" && password === expected) {
    const store = await cookies();
    store.set(COOKIE_NAME, expected, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
      path: "/admin",
    });
  }
}

async function logout() {
  "use server";
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export default async function AdminPage() {
  const store = await cookies();
  const expected = process.env.ADMIN_PASSWORD;
  const isAuthed = !!expected && store.get(COOKIE_NAME)?.value === expected;

  if (!isAuthed) {
    return (
      <main
        className="flex min-h-full flex-1 flex-col items-center justify-center gap-4 p-8"
        style={{ fontFamily: "Arial, Helvetica, sans-serif", fontStyle: "normal", fontWeight: 400 }}
      >
        <form action={login} className="flex w-full max-w-xs flex-col gap-3">
          <h1 className="text-center text-lg font-semibold text-brand">Admin</h1>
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
        <form action={logout}>
          <button type="submit" className="text-sm text-brand/60 underline">
            Log out
          </button>
        </form>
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
                  <StatTile label="Email Open" value={breakdown.openTypeCounts["Email Open"]} />
                  <StatTile label="App Open" value={breakdown.openTypeCounts["App Open"]} />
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
                  {SOURCE_LABELS[row.source as PageViewSource] ?? row.source}
                </td>
                <td className="px-4 py-2 text-brand">{OUTCOME_LABELS[row.outcome as PageViewOutcome] ?? row.outcome}</td>
                <td className="px-4 py-2 text-brand/70">{row.openType}</td>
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
