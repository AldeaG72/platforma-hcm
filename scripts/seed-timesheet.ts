// Fictitious timesheet and variable data for the development database (SPEC §15.3, stage 5):
// a shift cycle on the warehouse schedule, the default variable types and a few
// amounts for the current month. The timesheet itself is generated when it is opened.
import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../src/db/schema";
import { DEFAULT_VARIABLE_TYPES } from "../src/lib/variables";

type Db = NodePgDatabase<typeof s>;

export async function seedTimesheet(db: Db, companyId: string, opts: { actorName: string; today: string }) {
  const year = opts.today.slice(0, 4);
  const month = opts.today.slice(0, 7);

  // 12 h day, 12 h night, two days off (de confirmat with the real warehouse rota).
  await db
    .update(s.workSchedule)
    .set({ cycle: [{ hours: 12, start: "07:00", end: "19:00" }, { hours: 12, start: "19:00", end: "07:00" }, { hours: 0 }, { hours: 0 }], cycleStart: `${year}-01-01` })
    .where(and(eq(s.workSchedule.companyId, companyId), eq(s.workSchedule.kind, "shifts")));

  const types = await db
    .insert(s.variableType)
    .values(DEFAULT_VARIABLE_TYPES.map((t) => ({ ...t, companyId })))
    .returning();
  const type = (key: string) => types.find((t) => t.key === key)!.id;

  const people = await db.select().from(s.person).where(eq(s.person.companyId, companyId));
  const contracts = await db.select().from(s.contract).where(eq(s.contract.companyId, companyId));
  const contractOf = (last: string, first: string) => {
    const p = people.find((x) => x.lastName === last && x.firstName === first);
    return p ? contracts.find((c) => c.personId === p.id && c.status === "active")?.id : undefined;
  };

  const lines: [string, string, string, number, string | null][] = [
    ["Olteanu", "Marian", "bonus", 500, "Inventar trimestrial"],
    ["Moldovan", "Daniel", "bonus", 650, "Inventar trimestrial"],
    ["Nistor", "Vasile", "performance", 1200, null],
    ["Ene", "Larisa", "advance", 1000, "Avans chenzină"],
    ["Sandu", "Gabriel", "garnishment", 350, "Poprire executor (fictiv)"],
  ];
  let n = 0;
  for (const [last, first, key, amount, note] of lines) {
    const contractId = contractOf(last, first);
    if (!contractId) continue;
    await db.insert(s.monthlyVariableLine).values({ companyId, month, contractId, variableTypeId: type(key), amount, note, createdByName: opts.actorName });
    n++;
  }
  return { variables: n };
}
