// append-purchase.ts resolves Como Member ID from the Member roster table
// but never backfilled Membership Key the same way - so every row it
// inserts is invisible to a membershipKey-only lookup (which many Wrapped
// links use) even though the member themselves already has one in the
// roster. This closes that gap directly from the roster, the same source
// append-purchase.ts already uses for Como Member ID, rather than needing
// a separate "Member IDs" export the way backfill-membership-key.ts does.
//
// Usage: npx tsx prisma/backfill-membership-key-from-roster.ts
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const updated = await prisma.$executeRaw`
    UPDATE "Purchase" p
    SET "membershipKey" = m."membershipKey"
    FROM "Member" m
    WHERE p."membershipKey" IS NULL
      AND m."membershipKey" IS NOT NULL
      AND m.email IS NOT NULL
      AND lower(trim(p.email)) = lower(trim(m.email))
  `;
  console.log(`Done. ${updated} purchase row(s) backfilled with a Membership Key from the roster.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
