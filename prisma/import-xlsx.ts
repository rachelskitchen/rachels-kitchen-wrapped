// Loads the "data_explorer purchase" export (a different report than the
// Como "Item Sales" CSV — see import-csv.ts). This one has no item
// price/discount columns, and resolves location purely from Location ID,
// since Location Name is blank for a lot of rows (an unmapped coffee-cart
// terminal, and a newer online-ordering integration).
//
// The purchase export doesn't include Como Member ID either — that comes
// from a separate "Member IDs" export, matched here by email — since links
// are keyed on Como Member ID rather than a plain email address.
//
// Usage: npx tsx prisma/import-xlsx.ts "<path to purchase .xlsx>" "<path to Member IDs .xlsx>"
import XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function loadComoMemberIds(xlsxPath: string): Map<string, string> {
  const wb = XLSX.readFile(xlsxPath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
  const emailToComoId = new Map<string, string>();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const email = (r[3] as string)?.trim().toLowerCase();
    const comoMemberId = (r[6] as string)?.trim();
    if (email && comoMemberId) emailToComoId.set(email, comoMemberId);
  }
  return emailToComoId;
}

// Online orders and in-store orders use different Location IDs for the same
// physical restaurant (a small number for online, a UUID for in-store, and
// a "revelup.com_est_N" URL for a newer online integration where N matches
// the online numeric ID). This maps every variant to one display name.
const LOCATION_BY_ID: Record<string, string> = {
  "11": "Centennial Hills",
  "061b0eda-f14a-450d-b9df-4e02061265bd": "Centennial Hills",
  "3": "The District",
  "2b10cb35-5439-4457-b0f1-d190d18c6665": "The District",
  "8": "Hualapai",
  "4685670c-9805-448c-8f28-dc925ed4b737": "Hualapai",
  "15": "The Star",
  "bc37117f-db4a-4b6d-8032-dfb4f4d7fa26": "The Star",
  "2": "The Trails",
  "c8e730a1-0e20-404d-a719-adbd40a9c758": "The Trails",
  "12": "Town Square",
  "3f349780-79a7-43e8-8944-ac3c05f19b00": "Town Square",
  "13": "Sunset",
  "c0b6ae29-bd6b-4938-b172-d7dae643c921": "Sunset",
  "d4b875c3-74f7-41ea-bd65-5752900ca9c9": "Harry Reid International Airport",
  // Every other location has a matching online ID; by elimination "10" is
  // the Airport's (it has no UUID-style in-store ID of its own, unlike the
  // other locations, so this can't be cross-checked the same way).
  "10": "Harry Reid International Airport",
};

function resolveLocation(id: string): string {
  if (LOCATION_BY_ID[id]) return LOCATION_BY_ID[id];
  const revelupMatch = id.match(/revelup\.com_est_(\w+)$/);
  if (revelupMatch && LOCATION_BY_ID[revelupMatch[1]]) {
    return LOCATION_BY_ID[revelupMatch[1]];
  }
  return "Other";
}

function excelDateToJSDate(serial: number): Date {
  const utcDays = Math.floor(serial - 25569);
  return new Date(utcDays * 86400 * 1000);
}

async function main() {
  const xlsxPath = process.argv[2];
  const memberIdsPath = process.argv[3];
  if (!xlsxPath) {
    console.error("Usage: npx tsx prisma/import-xlsx.ts <path to purchase .xlsx> [path to Member IDs .xlsx]");
    process.exit(1);
  }

  const emailToComoId = memberIdsPath ? loadComoMemberIds(memberIdsPath) : new Map<string, string>();
  if (memberIdsPath) console.log(`Loaded ${emailToComoId.size} Como Member ID mappings.`);
  else console.log("No Member IDs file given — comoMemberId will be left blank for every row.");

  console.log("Reading spreadsheet...");
  const wb = XLSX.readFile(xlsxPath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });

  console.log("Clearing existing purchase data...");
  await prisma.purchase.deleteMany();

  const unresolvedLocationIds = new Set<string>();
  const BATCH_SIZE = 1000;
  let batch: Array<{
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    comoMemberId: string | null;
    ticketDate: Date;
    location: string;
    itemName: string;
    ticketSales: number;
  }> = [];
  let total = 0;
  let unmatchedComoId = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const email = (r[3] as string)?.trim().toLowerCase();
    if (!email) continue;

    const locationId = String(r[6] ?? "");
    const location = resolveLocation(locationId);
    if (location === "Other") unresolvedLocationIds.add(locationId);

    const comoMemberId = emailToComoId.get(email) ?? null;
    if (!comoMemberId) unmatchedComoId++;

    batch.push({
      firstName: (r[0] as string)?.trim() ?? "",
      lastName: (r[1] as string)?.trim() ?? "",
      phone: (r[2] as string)?.trim() ?? "",
      email,
      comoMemberId,
      ticketDate: excelDateToJSDate(r[4] as number),
      location,
      itemName: (r[5] as string)?.trim() ?? "",
      ticketSales: Number(r[8]) || 0,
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
  if (memberIdsPath && unmatchedComoId > 0) {
    console.log(`Note: ${unmatchedComoId} row(s) had no Como Member ID match and were left blank.`);
  }
  if (unresolvedLocationIds.size > 0) {
    console.log(
      `Note: ${unresolvedLocationIds.size} location ID(s) had no known mapping, labeled "Other":`,
      [...unresolvedLocationIds]
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
