import { NextResponse } from "next/server";
import { isAdminAuthed } from "@/lib/admin-auth";
import { getAllPageViewRows, type PageViewOutcome, type PageViewSource } from "@/lib/stats";
import { OUTCOME_LABELS, SOURCE_ROW_LABELS, openTypeLabel } from "@/lib/page-view-labels";

function csvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export async function GET() {
  if (!(await isAdminAuthed())) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const rows = await getAllPageViewRows();
  const header = ["Viewed At (Pacific)", "Source", "Outcome", "Open Type", "Guest Name", "Email"];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.viewedAt.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }),
        SOURCE_ROW_LABELS[row.source as PageViewSource] ?? row.source,
        OUTCOME_LABELS[row.outcome as PageViewOutcome] ?? row.outcome,
        openTypeLabel(row.source as PageViewSource, row.openType),
        row.guestName,
        row.email,
      ]
        .map(csvField)
        .join(","),
    );
  }

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="page-views-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
