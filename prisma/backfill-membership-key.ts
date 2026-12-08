// One-time backfill: the purchase export doesn't include Membership Key, so
// this fills it in on already-imported rows by matching email against a
// separate member-ID export (the "Member IDs" spreadsheet from Como). Loads
// the mapping into a temp table and does the match in bulk SQL rather than
// one round trip per member — there can be tens of thousands of members.
//
// Usage: npx tsx prisma/backfill-membership-key.ts "<path to Member IDs.xlsx>"
import XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const xlsxPath = process.argv[2];
  if (!xlsxPath) {
    console.error("Usage: npx tsx prisma/backfill-membership-key.ts <path to Member IDs.xlsx>");
    process.exit(1);
  }

  console.log("Reading spreadsheet...");
  const wb = XLSX.readFile(xlsxPath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });

  const emails: string[] = [];
  const membershipKeys: string[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const email = (r[3] as string)?.trim().toLowerCase();
    const membershipKey = (r[4] as string)?.trim();
    if (email && membershipKey) {
      emails.push(email);
      membershipKeys.push(membershipKey);
    }
  }
  console.log(`Loaded ${emails.length} email -> Membership Key mappings.`);

  console.log("Updating purchases in bulk...");
  const updated = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(
        `CREATE TEMP TABLE email_membership_map (email text, membership_key text) ON COMMIT DROP`
      );
      const BATCH = 5000;
      for (let i = 0; i < emails.length; i += BATCH) {
        const emailBatch = emails.slice(i, i + BATCH);
        const keyBatch = membershipKeys.slice(i, i + BATCH);
        await tx.$executeRaw`
          INSERT INTO email_membership_map (email, membership_key)
          SELECT * FROM UNNEST(${emailBatch}::text[], ${keyBatch}::text[])
        `;
      }
      return tx.$executeRaw`
        UPDATE "Purchase" p
        SET "membershipKey" = m.membership_key
        FROM email_membership_map m
        WHERE lower(trim(p.email)) = m.email
      `;
    },
    { timeout: 120_000 }
  );

  console.log(`Done. ${updated} purchase row(s) updated with a Membership Key.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
