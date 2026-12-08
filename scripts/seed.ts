// Fictitious development data (SPEC §15.3). NEVER real people or companies.
// Stage 1: platform administrator, two companies with HR users and structure.
// Stage 2: employees, contracts with history, dependents, one document.
// Stage 4: employee and manager accounts, leave requests and balances.
// Stage 5: shift cycle, variable types and monthly variables (timesheets are generated on open).
// Stage 6: payroll provider with a user and two clients, document requests.
//
// Usage: npm run db:seed   (wipes and re-creates the DEVELOPMENT database content)
import { hashPassword } from "better-auth/crypto";
import path from "node:path";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as s from "../src/db/schema";
import { withCuiControlDigit } from "../src/lib/validation/cui";
import { LEAVE_ACCOUNTS, seedLeave } from "./seed-leave";
import { seedAnalytics } from "./seed-analytics";
import { PROVIDER_ACCOUNT, seedPayroll } from "./seed-payroll";
import { seedPersonnel } from "./seed-personnel";
import { seedTimesheet } from "./seed-timesheet";

config({ path: ".env.local", quiet: true });

export const DEV_PASSWORD = "Parola-Test-2026";

async function main() {
  // Never on a real deployment; an online TEST deployment with fictitious data opts in explicitly.
  if (process.env.NODE_ENV === "production" && process.env.TEST_SEED !== "1") throw new Error("The seed must never run in production.");
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("DATABASE_OWNER_URL missing");
  const pool = new Pool({ connectionString: url, ssl: process.env.DATABASE_SSL === "require" ? { rejectUnauthorized: false } : undefined });
  const db = drizzle(pool, { schema: s });

  // Wipe (owner connection; the audit log trigger is suspended only for this).
  const { rows } = await pool.query<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public'");
  await pool.query("alter table audit_log disable trigger user");
  await pool.query(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`);
  await pool.query("alter table audit_log enable trigger user");

  const hash = await hashPassword(DEV_PASSWORD);
  const mkUser = async (name: string, email: string, opts: { admin?: boolean; status?: "active" | "invited" } = {}) => {
    const id = crypto.randomUUID();
    const status = opts.status ?? "active";
    await db.insert(s.user).values({ id, name, email, status, emailVerified: status === "active", isPlatformAdmin: opts.admin ?? false });
    if (status === "active") {
      await db.insert(s.account).values({ id: crypto.randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash });
    }
    return id;
  };

  const adminId = await mkUser("Administrator Platformă", "admin@hcm.test", { admin: true });

  const companies = [
    {
      data: {
        name: "Alfa Distribuție SRL",
        registeredOffice: "București, Sector 3, Str. Exemplului nr. 10",
        tradeRegisterNo: "J40/1111/2015",
        cui: withCuiControlDigit("4100001"),
        legalRepName: "Andrei Ionescu",
        legalRepTitle: "Administrator",
        directorName: "Maria Constantinescu",
        competentCourt: "Tribunalul București",
      },
      hr: [
        ["Elena Popa", "hr@alfa.test"],
        ["Radu Marinescu", "radu.hr@alfa.test"],
      ],
      workPoints: [
        ["Sediu central", "București, Sector 3, Str. Exemplului nr. 10"],
        ["Depozit Ploiești", "Ploiești, Str. Depozitelor nr. 5"],
      ],
      departments: {
        Vânzări: ["Vânzări B2B", "Vânzări retail"],
        Logistică: ["Depozit", "Transport"],
        "Financiar-Contabilitate": ["Contabilitate"],
        "Resurse Umane": ["HR"],
        Achiziții: ["Achiziții"],
      } as Record<string, string[]>,
      costCenters: [
        ["CC100", "Administrație"],
        ["CC200", "Vânzări"],
        ["CC300", "Logistică"],
      ],
    },
    {
      data: {
        name: "Beta Servicii IT SRL",
        registeredOffice: "Cluj-Napoca, Str. Fictivă nr. 7",
        tradeRegisterNo: "J12/2222/2019",
        cui: withCuiControlDigit("4200002"),
        legalRepName: "Ioana Dumitrescu",
        legalRepTitle: "Director general",
        directorName: "Ioana Dumitrescu",
        competentCourt: "Tribunalul Cluj",
      },
      hr: [["Cristina Vasile", "hr@beta.test"]],
      workPoints: [["Birou Cluj", "Cluj-Napoca, Str. Fictivă nr. 7"]],
      departments: { Dezvoltare: ["Backend", "Frontend"], Suport: ["Suport clienți"] } as Record<string, string[]>,
      costCenters: [["IT01", "Dezvoltare"]],
    },
  ];

  const created: { id: string; hr: string; alfa: boolean }[] = [];
  for (const c of companies) {
    const [company] = await db.insert(s.company).values(c.data).returning();
    created.push({ id: company.id, hr: c.hr[0][0], alfa: c.hr[0][1].endsWith("alfa.test") });
    for (const [name, email] of c.hr) {
      const id = await mkUser(name, email);
      await db.insert(s.companyUserRole).values({ companyId: company.id, userId: id, role: "hr" });
    }
    for (const [name, address] of c.workPoints) await db.insert(s.workPoint).values({ companyId: company.id, name, address });
    for (const [dept, teams] of Object.entries(c.departments)) {
      const [d] = await db.insert(s.department).values({ companyId: company.id, name: dept }).returning();
      for (const t of teams) await db.insert(s.team).values({ companyId: company.id, departmentId: d.id, name: t });
    }
    for (const [code, name] of c.costCenters) await db.insert(s.costCenter).values({ companyId: company.id, code, name });
    const n = await seedPersonnel(db, company.id, {
      which: c.hr[0][1].endsWith("alfa.test") ? "alfa" : "beta",
      actorName: c.hr[0][0],
      storageDir: path.resolve(process.env.STORAGE_DIR || "./storage"),
    });
    console.log(`  ${company.name}: ${n} angajați fictivi`);
    if (c.hr[0][1].endsWith("alfa.test")) {
      const leave = await seedLeave(db, company.id, { actorName: c.hr[0][0], actorUserId: null, mkUser, today: new Date().toISOString().slice(0, 10) });
      console.log(`  ${company.name}: ${leave.requests} cereri de concediu (${leave.pending} la manager)`);
      const ts = await seedTimesheet(db, company.id, { actorName: c.hr[0][0], today: new Date().toISOString().slice(0, 10) });
      console.log(`  ${company.name}: ${ts.variables} variabile lunare`);
      const an = await seedAnalytics(db, company.id, { actorName: c.hr[0][0], storageDir: path.resolve(process.env.STORAGE_DIR || "./storage"), today: new Date().toISOString().slice(0, 10) });
      console.log(`  ${company.name}: ${an.documents} documente de luat la cunoștință (${an.confirmed} confirmări SSM)`);
    }
    await db.insert(s.auditLog).values({
      companyId: company.id,
      actorUserId: adminId,
      actorName: "Administrator Platformă",
      action: "company.created",
      entityType: "company",
      entityId: company.id,
      summary: `Firmă creată (date de test): ${company.name}`,
    });
  }

  const alfa = created.find((c) => c.alfa)!;
  const pay = await seedPayroll(db, { companyIds: created.map((c) => c.id), alfaId: alfa.id, hrName: alfa.hr, mkUser });
  console.log(`  ${PROVIDER_ACCOUNT.provider}: furnizor payroll pentru ${created.length} firme; ${pay.requests} solicitări de documente`);

  await pool.end();
  console.log("Seed complete (fictitious data).");
  console.log(`  Platform admin : admin@hcm.test`);
  console.log(`  HR Alfa        : hr@alfa.test, radu.hr@alfa.test`);
  console.log(`  HR Beta        : hr@beta.test`);
  for (const a of LEAVE_ACCOUNTS) console.log(`  ${a.name.padEnd(15)}: ${a.email} (${a.note})`);
  console.log(`  Furnizor payroll: ${PROVIDER_ACCOUNT.email}`);
  console.log(`  Password (all) : ${DEV_PASSWORD}`);
  console.log("  HR and the administrator set up the second factor (authenticator app) at first sign-in.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
