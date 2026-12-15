// Appends an incremental "Purchase timing" export (e.g. just yesterday's
// visits) to the existing VisitTiming data, instead of wiping and replacing
// the whole table the way import-purchase-timing.ts does for a full export.
// Skips any row that already matches an existing (email, visitTime) pair,
// so it's safe to re-run on the same file.
//
// Usage: npx tsx prisma/append-purchase-timing.ts "<path to Purchase timing.xlsx>"
import XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const xlsxPath = process.argv[2];
  if (!xlsxPath) {
    console.error("Usage: npx tsx prisma/append-purchase-timing.ts <path to Purchase timing.xlsx>");
    process.exit(1);
  }

  console.log("Reading spreadsheet...");
  const wb = XLSX.readFile(xlsxPath, { cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });

  const parsed: { email: string; comoMemberId: string | null; membershipKey: string | null; visitTime: Date }[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const email = (r[3] as string)?.trim().toLowerCase();
    const visitTime = r[7] as Date | undefined;
    if (!email || !visitTime) continue;
    parsed.push({
      email,
      comoMemberId: (r[5] as string)?.trim() || null,
      membershipKey: (r[4] as string)?.trim() || null,
      visitTime,
    });
  }
  console.log(`Parsed ${parsed.length} rows from the file.`);

  const minTime = new Date(Math.min(...parsed.map((p) => p.visitTime.getTime())));
  const maxTime = new Date(Math.max(...parsed.map((p) => p.visitTime.getTime())));
  const existing = await prisma.visitTiming.findMany({
    where: { visitTime: { gte: minTime, lte: maxTime } },
    select: { email: true, visitTime: true },
  });
  const existingKeys = new Set(existing.map((e) => `${e.email}|${e.visitTime.getTime()}`));

  const toInsert = parsed.filter((p) => !existingKeys.has(`${p.email}|${p.visitTime.getTime()}`));
  console.log(`${parsed.length - toInsert.length} rows already present, inserting ${toInsert.length} new rows.`);

  if (toInsert.length > 0) {
    await prisma.visitTiming.createMany({ data: toInsert });
  }
  console.log("Done.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
