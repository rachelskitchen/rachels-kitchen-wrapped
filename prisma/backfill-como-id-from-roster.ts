// Companion to backfill-membership-key-from-roster.ts: fills in a missing
// Como Member ID on existing Purchase rows from the Member roster, by
// email, for rows that predate a member's roster entry existing at all.
//
// Usage: npx tsx prisma/backfill-como-id-from-roster.ts
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const updated = await prisma.$executeRaw`
    UPDATE "Purchase" p
    SET "comoMemberId" = m."comoMemberId"
    FROM "Member" m
    WHERE p."comoMemberId" IS NULL
      AND m."comoMemberId" IS NOT NULL
      AND m.email IS NOT NULL
      AND lower(trim(p.email)) = lower(trim(m.email))
  `;
  console.log(`Done. ${updated} purchase row(s) backfilled with a Como Member ID from the roster.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
