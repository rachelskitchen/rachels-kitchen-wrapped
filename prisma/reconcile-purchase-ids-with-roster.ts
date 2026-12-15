// A handful of members have purchases recorded under a Como Member ID or
// Membership Key that no longer matches what's on file for them in the
// Member roster (Como apparently re-issued an ID for these accounts at
// some point - confirmed across 8 real members, their conflicting
// purchases going back as far as February, well before anything this
// session touched). Since the OR-based lookup (comoMemberId or
// membershipKey) already finds a member's purchases under whichever ID
// still matches, this only matters for someone whose campaign link happens
// to use exactly the stale field - but there's no reason to leave a known
// mismatch in place. The roster is treated as current/authoritative (the
// same convention backfill-membership-key-from-roster.ts and
// backfill-como-id-from-roster.ts already use), so this overwrites the
// stale value on the Purchase side to match it - only where both sides
// already have a non-null value that actually differs, never touching a
// row that's already correct or blank.
//
// Usage: npx tsx prisma/reconcile-purchase-ids-with-roster.ts
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const comoUpdated = await prisma.$executeRaw`
    UPDATE "Purchase" p
    SET "comoMemberId" = m."comoMemberId"
    FROM "Member" m
    WHERE p."comoMemberId" IS NOT NULL
      AND m."comoMemberId" IS NOT NULL
      AND p."comoMemberId" != m."comoMemberId"
      AND m.email IS NOT NULL
      AND lower(trim(p.email)) = lower(trim(m.email))
  `;
  console.log(`Reconciled Como Member ID on ${comoUpdated} purchase row(s).`);

  const keyUpdated = await prisma.$executeRaw`
    UPDATE "Purchase" p
    SET "membershipKey" = m."membershipKey"
    FROM "Member" m
    WHERE p."membershipKey" IS NOT NULL
      AND m."membershipKey" IS NOT NULL
      AND p."membershipKey" != m."membershipKey"
      AND m.email IS NOT NULL
      AND lower(trim(p.email)) = lower(trim(m.email))
  `;
  console.log(`Reconciled Membership Key on ${keyUpdated} purchase row(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
