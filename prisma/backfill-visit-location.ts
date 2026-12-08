// The "Purchase timing" export has no location column, so recover it by
// matching each VisitTiming row back to Purchase on email + calendar day,
// picking whichever location had the most line items that day for that
// email (handles the rare case of two different-location visits same day).
// Needed so hour-of-day can be read in the right timezone per visit: The
// Star's tickets are Central time, everywhere else is Pacific.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Backfilling VisitTiming.location from Purchase...");
  const result = await prisma.$executeRawUnsafe(`
    UPDATE "VisitTiming" vt
    SET location = sub.location
    FROM (
      SELECT DISTINCT ON (email, ticket_day) email, ticket_day, location
      FROM (
        SELECT email, date_trunc('day', "ticketDate") AS ticket_day, location, count(*) AS cnt
        FROM "Purchase"
        GROUP BY email, date_trunc('day', "ticketDate"), location
      ) agg
      ORDER BY email, ticket_day, cnt DESC
    ) sub
    WHERE vt.email = sub.email
      AND date_trunc('day', vt."visitTime") = sub.ticket_day
  `);
  console.log(`Done. ${result} VisitTiming row(s) updated with a location.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
