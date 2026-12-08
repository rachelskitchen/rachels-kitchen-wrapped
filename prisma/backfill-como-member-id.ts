// One-time backfill: the purchase export doesn't include Como Member ID, so
// this fills it in on already-imported rows by matching email against a
// separate member-ID export (the "Member IDs" spreadsheet from Como). Loads
// the mapping into a temp table and does the match in bulk SQL rather than
// one round trip per member — there can be tens of thousands of members.
//
// Usage: npx tsx prisma/backfill-como-member-id.ts "<path to Member IDs.xlsx>"
import XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const xlsxPath = process.argv[2];
  if (!xlsxPath) {
    console.error("Usage: npx tsx prisma/backfill-como-member-id.ts <path to Member IDs.xlsx>");
    process.exit(1);
  }

  console.log("Reading spreadsheet...");
  const wb = XLSX.readFile(xlsxPath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });

  const emails: string[] = [];
  const comoIds: string[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const email = (r[3] as string)?.trim().toLowerCase();
    const comoMemberId = (r[6] as string)?.trim();
    if (email && comoMemberId) {
      emails.push(email);
      comoIds.push(comoMemberId);
    }
  }
  console.log(`Loaded ${emails.length} email -> Como Member ID mappings.`);

  console.log("Updating purchases in bulk...");
  const updated = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(
        `CREATE TEMP TABLE email_como_map (email text, como_member_id text) ON COMMIT DROP`
      );
      const BATCH = 5000;
      for (let i = 0; i < emails.length; i += BATCH) {
        const emailBatch = emails.slice(i, i + BATCH);
        const idBatch = comoIds.slice(i, i + BATCH);
        await tx.$executeRaw`
          INSERT INTO email_como_map (email, como_member_id)
          SELECT * FROM UNNEST(${emailBatch}::text[], ${idBatch}::text[])
        `;
      }
      return tx.$executeRaw`
        UPDATE "Purchase" p
        SET "comoMemberId" = m.como_member_id
        FROM email_como_map m
        WHERE lower(trim(p.email)) = m.email
      `;
    },
    { timeout: 120_000 }
  );

  console.log(`Done. ${updated} purchase row(s) updated with a Como Member ID.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
