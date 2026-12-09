// Loads the full "data_explorer members" roster export into the Member
// table — the whole Como membership, independent of whether they've ever
// bought anything. Column order confirmed from the export's header row:
// First Name, Last Name, Phone, Email, Membership Key, Common External
// Member ID (unused here), Como Member ID, Internal Member ID (unused).
// Name/phone are frequently blank in this export.
//
// Usage: npx tsx prisma/import-members.ts "<path to data_explorer members .xlsx>"
import XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function clean(v: unknown): string | null {
  const s = (v as string)?.toString().trim();
  return s ? s : null;
}

async function main() {
  const path = process.argv[2];
  if (!path) {
    console.error("Usage: npx tsx prisma/import-members.ts <path to xlsx>");
    process.exit(1);
  }

  const wb = XLSX.readFile(path);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });

  const members = rows.slice(1).map((r) => ({
    firstName: clean(r[0]),
    lastName: clean(r[1]),
    phone: clean(r[2]),
    email: clean(r[3])?.toLowerCase() ?? null,
    membershipKey: clean(r[4]),
    comoMemberId: clean(r[6]),
  }));

  const usable = members.filter((m) => m.comoMemberId || m.membershipKey || m.email);
  console.log(`Parsed ${members.length} rows, ${usable.length} with at least one identifier.`);

  const batchSize = 2000;
  for (let i = 0; i < usable.length; i += batchSize) {
    const batch = usable.slice(i, i + batchSize);
    await prisma.member.createMany({ data: batch });
    console.log(`Inserted ${Math.min(i + batchSize, usable.length)} / ${usable.length}`);
  }

  console.log("Done.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
