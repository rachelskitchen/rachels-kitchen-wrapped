// The Member roster (import-members.ts) is only as current as its last
// export, so a member who signed up recently has no Como Member ID or
// Membership Key on file - any Purchase row of theirs can't be linked to
// the ID their Wrapped link actually uses, and their own link resolves to
// nothing. The "Purchase timing" exports carry both IDs directly (confirmed
// against every real occurrence - row 4 is Membership Key, row 5 is Como
// Member ID), covering visits far more recently than the last full roster
// export. This reads every Purchase timing file given, and for each email:
// adds a brand-new Member row if none exists, or fills in a missing
// Membership Key / Como Member ID (and name/phone, if blank) on an existing
// one - never overwrites a value that's already there.
//
// Usage: npx tsx prisma/update-member-roster-from-timing.ts "<file1.xlsx>" ["<file2.xlsx>" ...]
import XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

interface Row {
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string;
  membershipKey: string | null;
  comoMemberId: string | null;
}

function readFile(xlsxPath: string): Row[] {
  const wb = XLSX.readFile(xlsxPath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
  const out: Row[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const email = (r[3] as string)?.trim().toLowerCase();
    if (!email) continue;
    out.push({
      firstName: (r[0] as string)?.trim() || null,
      lastName: (r[1] as string)?.trim() || null,
      phone: (r[2] as string)?.trim() || null,
      email,
      membershipKey: (r[4] as string)?.trim() || null,
      comoMemberId: (r[5] as string)?.trim() || null,
    });
  }
  return out;
}

async function main() {
  const paths = process.argv.slice(2);
  if (paths.length === 0) {
    console.error("Usage: npx tsx prisma/update-member-roster-from-timing.ts <file1.xlsx> [file2.xlsx ...]");
    process.exit(1);
  }

  const byEmail = new Map<string, Row>();
  for (const p of paths) {
    console.log(`Reading ${p}...`);
    const rows = readFile(p);
    console.log(`  ${rows.length} rows.`);
    for (const row of rows) {
      const existing = byEmail.get(row.email);
      // Later files win on conflict - each is a newer snapshot than the last.
      byEmail.set(row.email, existing ? { ...existing, ...row } : row);
    }
  }
  console.log(`\n${byEmail.size} distinct members across all file(s).`);

  console.log("Loading existing Member roster...");
  const existingMembers = await prisma.member.findMany();
  const existingByEmail = new Map<string, (typeof existingMembers)[number]>();
  for (const m of existingMembers) {
    if (m.email) existingByEmail.set(m.email.trim().toLowerCase(), m);
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;

  for (const [email, row] of byEmail) {
    const existing = existingByEmail.get(email);
    if (!existing) {
      await prisma.member.create({
        data: {
          firstName: row.firstName,
          lastName: row.lastName,
          phone: row.phone,
          email,
          comoMemberId: row.comoMemberId,
          membershipKey: row.membershipKey,
        },
      });
      created++;
      continue;
    }

    const patch: Record<string, string> = {};
    if (!existing.membershipKey && row.membershipKey) patch.membershipKey = row.membershipKey;
    if (!existing.comoMemberId && row.comoMemberId) patch.comoMemberId = row.comoMemberId;
    if (!existing.firstName && row.firstName) patch.firstName = row.firstName;
    if (!existing.lastName && row.lastName) patch.lastName = row.lastName;
    if (!existing.phone && row.phone) patch.phone = row.phone;

    if (Object.keys(patch).length > 0) {
      await prisma.member.update({ where: { id: existing.id }, data: patch });
      updated++;
    } else {
      unchanged++;
    }
  }

  console.log(`\nDone. Created ${created} new member(s), updated ${updated} existing member(s), ${unchanged} already current.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
