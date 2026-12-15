// Loads an incremental "data_explorer purchase" export (just the last day or
// two) into the existing Purchase table, instead of wiping and reloading the
// whole table the way import-xlsx.ts does for a full export.
//
// Since there's no per-ticket/line ID to dedupe against, this replaces by
// *date*: every ticketDate present in the file is deleted from the existing
// table first, then the file's own rows for those dates are inserted fresh.
// That's safe for a same-day re-export (the previous day's rows are often
// a few short, since late-settling transactions land afterward) without
// relying on fragile row-by-row duplicate matching.
//
// Como Member ID is resolved from the existing Member roster table (by
// email) rather than a separate "Member IDs" export, since the roster is
// already kept current by import-members.ts.
//
// Usage: npx tsx prisma/append-purchase.ts "<path to purchase .xlsx>"
import XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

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
  if (!xlsxPath) {
    console.error("Usage: npx tsx prisma/append-purchase.ts <path to purchase .xlsx>");
    process.exit(1);
  }

  console.log("Reading spreadsheet...");
  const wb = XLSX.readFile(xlsxPath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });

  console.log("Loading Member roster for Como Member ID / Membership Key lookup...");
  const members = await prisma.member.findMany({
    where: { email: { not: null } },
    select: { email: true, comoMemberId: true, membershipKey: true },
  });
  const emailToComoId = new Map<string, string>();
  const emailToMembershipKey = new Map<string, string>();
  for (const m of members) {
    if (!m.email) continue;
    const email = m.email.trim().toLowerCase();
    if (m.comoMemberId) emailToComoId.set(email, m.comoMemberId);
    if (m.membershipKey) emailToMembershipKey.set(email, m.membershipKey);
  }
  console.log(
    `Loaded ${emailToComoId.size} Como Member ID and ${emailToMembershipKey.size} Membership Key mappings from the roster.`
  );

  const unresolvedLocationIds = new Set<string>();
  const datesInFile = new Set<number>();
  let unmatchedComoId = 0;
  const parsed: Array<{
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    comoMemberId: string | null;
    membershipKey: string | null;
    ticketDate: Date;
    location: string;
    itemName: string;
    ticketSales: number;
  }> = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const email = (r[3] as string)?.trim().toLowerCase();
    if (!email) continue;

    const locationId = String(r[6] ?? "");
    const location = resolveLocation(locationId);
    if (location === "Other") unresolvedLocationIds.add(locationId);

    const comoMemberId = emailToComoId.get(email) ?? null;
    if (!comoMemberId) unmatchedComoId++;
    const membershipKey = emailToMembershipKey.get(email) ?? null;

    const ticketDate = excelDateToJSDate(r[4] as number);
    datesInFile.add(ticketDate.getTime());

    parsed.push({
      firstName: (r[0] as string)?.trim() ?? "",
      lastName: (r[1] as string)?.trim() ?? "",
      phone: (r[2] as string)?.trim() ?? "",
      email,
      comoMemberId,
      membershipKey,
      ticketDate,
      location,
      itemName: (r[5] as string)?.trim() ?? "",
      ticketSales: Number(r[8]) || 0,
    });
  }
  console.log(`Parsed ${parsed.length} rows from the file.`);

  const dates = [...datesInFile].map((t) => new Date(t));
  console.log(`Dates covered by this file: ${dates.map((d) => d.toISOString().slice(0, 10)).join(", ")}`);

  const existingForDates = await prisma.purchase.count({ where: { ticketDate: { in: dates } } });
  console.log(`Replacing ${existingForDates} existing row(s) on those date(s) with this file's ${parsed.length} row(s)...`);
  await prisma.purchase.deleteMany({ where: { ticketDate: { in: dates } } });

  const BATCH_SIZE = 1000;
  let total = 0;
  for (let i = 0; i < parsed.length; i += BATCH_SIZE) {
    const batch = parsed.slice(i, i + BATCH_SIZE);
    await prisma.purchase.createMany({ data: batch });
    total += batch.length;
    process.stdout.write(`\rImported ${total} rows...`);
  }

  console.log(`\nDone. Imported ${total} rows.`);
  if (unmatchedComoId > 0) {
    console.log(`Note: ${unmatchedComoId} row(s) had no Como Member ID match in the roster and were left blank.`);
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
