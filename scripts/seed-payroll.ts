// Fictitious payroll data for the development database (SPEC §15.3, stage 6):
// a payroll provider with one user serving Alfa and Beta, and a few document
// requests in different stages. The payroll month itself starts when HR
// validates a timesheet (Pontaj → "Validează pontajul lunii").
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../src/db/schema";
import { DEFAULT_REQUEST_TYPES } from "../src/lib/payroll";

type Db = NodePgDatabase<typeof s>;
type MkUser = (name: string, email: string) => Promise<string>;

export const PROVIDER_ACCOUNT = { name: "Mihai Contabilu", email: "contabil@gamma.test", provider: "Gamma Payroll SRL" };

export async function seedPayroll(db: Db, opts: { companyIds: string[]; alfaId: string; hrName: string; mkUser: MkUser }) {
  const [provider] = await db.insert(s.payrollProvider).values({ name: PROVIDER_ACCOUNT.provider }).returning();
  const userId = await opts.mkUser(PROVIDER_ACCOUNT.name, PROVIDER_ACCOUNT.email);
  await db.insert(s.payrollProviderUser).values({ providerId: provider.id, userId });
  for (const companyId of opts.companyIds) await db.insert(s.payrollProviderClient).values({ companyId, providerId: provider.id });

  const companyId = opts.alfaId;
  const types = await db
    .insert(s.documentRequestType)
    .values(DEFAULT_REQUEST_TYPES.map((t, i) => ({ companyId, key: t.key, name: t.name, route: t.route, templateCode: t.templateCode ?? null, askPeriod: t.askPeriod ?? false, sortOrder: (i + 1) * 10 })))
    .returning();
  const type = (key: string) => types.find((t) => t.key === key)!;
  const people = await db.select().from(s.person).where(eq(s.person.companyId, companyId));
  const contracts = await db.select().from(s.contract).where(eq(s.contract.companyId, companyId));
  const who = (last: string, first: string) => {
    const p = people.find((x) => x.lastName === last && x.firstName === first)!;
    return { p, c: contracts.find((c) => c.personId === p.id && c.status !== "terminated")! };
  };
  const ioana = who("Neagu", "Ioana");
  const cosmin = who("Barbu", "Cosmin");
  const days = (n: number) => new Date(Date.now() - n * 86_400_000);

  const rows: { w: typeof ioana; key: string; status: "new" | "at_provider" | "rejected"; purpose: string; age: number; events: [string, string | null, string, string | null, string][] }[] = [
    { w: ioana, key: "employee", status: "new", purpose: "Pentru bancă (credit)", age: 1, events: [] },
    { w: cosmin, key: "income", status: "at_provider", purpose: "Pentru grădiniță", age: 4, events: [["validate", "new", "at_provider", null, "hr"]] },
    { w: ioana, key: "reges", status: "rejected", purpose: "Dosar personal", age: 9, events: [["reject", "new", "rejected", "Extrasul REGES îl puteți descărca singură din portalul ITM (exemplu fictiv).", "hr"]] },
  ];
  for (const r of rows) {
    const name = `${r.w.p.lastName} ${r.w.p.firstName}`;
    const [req] = await db
      .insert(s.documentRequest)
      .values({ companyId, personId: r.w.p.id, contractId: r.w.c.id, typeId: type(r.key).id, purpose: r.purpose, status: r.status, createdByName: name, createdAt: days(r.age), updatedAt: days(r.age - 1 < 0 ? 0 : r.age - 1) })
      .returning();
    await db.insert(s.documentRequestEvent).values({ companyId, requestId: req.id, action: "create", toStatus: "new", byName: name, byRole: "employee", createdAt: days(r.age) });
    for (const [action, from, to, message, role] of r.events)
      await db.insert(s.documentRequestEvent).values({ companyId, requestId: req.id, action, fromStatus: from, toStatus: to, message, byName: opts.hrName, byRole: role, createdAt: days(r.age - 1) });
  }
  return { requests: rows.length };
}
