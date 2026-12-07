// One-time load of the Como purchase history export into the database.
// Usage: npx tsx prisma/import-csv.ts "<path to csv>"
import { createReadStream } from "fs";
import { parse } from "csv-parse";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function parseDate(mdy: string): Date {
  const [month, day, year] = mdy.split("/").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function toNumber(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function main() {
  const csvPath = process.argv[2];
  if (!csvPath) {
    console.error("Usage: npx tsx prisma/import-csv.ts <path to csv>");
    process.exit(1);
  }

  console.log("Clearing existing purchase data...");
  await prisma.purchase.deleteMany();

  const parser = createReadStream(csvPath).pipe(
    parse({
      columns: [
        "firstName",
        "lastName",
        "phone",
        "email",
        "ticketDate",
        "location",
        "itemCode",
        "itemName",
        "itemPrice",
        "itemDiscount",
        "ticketSales",
      ],
      from_line: 2, // skip the header row
      relax_column_count: true,
      skip_empty_lines: true,
    })
  );

  const BATCH_SIZE = 1000;
  let batch: Array<{
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    ticketDate: Date;
    location: string;
    itemCode: string;
    itemName: string;
    itemPrice: number;
    itemDiscount: number;
    ticketSales: number;
  }> = [];
  let total = 0;

  for await (const record of parser) {
    const email = (record.email as string)?.trim().toLowerCase();
    if (!email) continue;

    batch.push({
      firstName: (record.firstName as string)?.trim(),
      lastName: (record.lastName as string)?.trim(),
      phone: (record.phone as string)?.trim(),
      email,
      ticketDate: parseDate(record.ticketDate as string),
      location: (record.location as string)?.trim(),
      itemCode: (record.itemCode as string)?.trim(),
      itemName: (record.itemName as string)?.trim(),
      itemPrice: toNumber(record.itemPrice as string),
      itemDiscount: toNumber(record.itemDiscount as string),
      ticketSales: toNumber(record.ticketSales as string),
    });

    if (batch.length >= BATCH_SIZE) {
      await prisma.purchase.createMany({ data: batch });
      total += batch.length;
      process.stdout.write(`\rImported ${total} rows...`);
      batch = [];
    }
  }

  if (batch.length > 0) {
    await prisma.purchase.createMany({ data: batch });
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
