// Loads the "Purchase timing" export — one row per ticket (visit) with the
// exact clock time it was rung up, separate from the line-item Purchase
// data which only has a date. Used purely to work out when a member tends
// to come in (morning/lunch/dinner/night, which day of week), not what they
// bought. Wipes and replaces all VisitTiming rows, same as the other
// importers.
//
// Usage: npx tsx prisma/import-purchase-timing.ts "<path to Purchase timing.xlsx>"
import XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const xlsxPath = process.argv[2];
  if (!xlsxPath) {
    console.error("Usage: npx tsx prisma/import-purchase-timing.ts <path to Purchase timing.xlsx>");
    process.exit(1);
  }

  console.log("Reading spreadsheet...");
  const wb = XLSX.readFile(xlsxPath, { cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });

  console.log("Wiping existing visit timing data...");
  await prisma.visitTiming.deleteMany();

  const BATCH_SIZE = 5000;
  let batch: {
    email: string;
    comoMemberId: string | null;
    membershipKey: string | null;
    visitTime: Date;
  }[] = [];
  let total = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const email = (r[3] as string)?.trim().toLowerCase();
    const visitTime = r[7] as Date | undefined;
    if (!email || !visitTime) continue;

    batch.push({
      email,
      comoMemberId: (r[5] as string)?.trim() || null,
      membershipKey: (r[4] as string)?.trim() || null,
      visitTime,
    });

    if (batch.length >= BATCH_SIZE) {
      await prisma.visitTiming.createMany({ data: batch });
      total += batch.length;
      process.stdout.write(`\rImported ${total} rows...`);
      batch = [];
    }
  }

  if (batch.length > 0) {
    await prisma.visitTiming.createMany({ data: batch });
    total += batch.length;
  }

  console.log(`\nDone. Imported ${total} rows.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
