// Company isolation tests (SPEC §2.1): every attempt to read or change another
// company's data through the APPLICATION role must fail, whatever the query.
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { withContext } from "@/db/context";
import * as s from "@/db/schema";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const ids = {
  companyA: "",
  companyB: "",
  userA: "user-a",
  userB: "user-b",
  deptA: "",
  deptB: "",
};

beforeAll(async () => {
  await resetDatabase(owner.pool);
  const db = owner.db;
  await db.insert(s.user).values([
    { id: ids.userA, name: "HR Alfa", email: "hr@alfa.test", status: "active" },
    { id: ids.userB, name: "HR Beta", email: "hr@beta.test", status: "active" },
  ]);
  const [a, b] = await db
    .insert(s.company)
    .values([
      companyRow("Alfa Test SRL", "RO100"),
      companyRow("Beta Test SRL", "RO200"),
    ])
    .returning();
  ids.companyA = a.id;
  ids.companyB = b.id;
  await db.insert(s.companyUserRole).values([
    { companyId: a.id, userId: ids.userA, role: "hr" },
    { companyId: b.id, userId: ids.userB, role: "hr" },
  ]);
  for (const c of [a, b]) {
    await db.insert(s.workPoint).values({ companyId: c.id, name: `Sediu ${c.name}`, address: "Str. Test 1" });
    const [d] = await db.insert(s.department).values({ companyId: c.id, name: `Vânzări ${c.name}` }).returning();
    if (c.id === a.id) ids.deptA = d.id;
    else ids.deptB = d.id;
    await db.insert(s.team).values({ companyId: c.id, departmentId: d.id, name: "Echipa 1" });
    await db.insert(s.costCenter).values({ companyId: c.id, code: "CC1", name: "Centru 1" });
    await db.insert(s.holidayOverride).values({ companyId: c.id, date: "2027-03-08", kind: "added", name: "Zi liberă firmă" });
    await db.insert(s.auditLog).values({ companyId: c.id, action: "test", entityType: "company", entityId: c.id });
  }
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

/** Drizzle wraps PostgreSQL errors; the original message is in `cause`. */
async function expectDbError(promise: Promise<unknown>, pattern: RegExp) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e as Error & { cause?: Error },
  );
  expect(err, "query should have failed").not.toBeNull();
  expect(err?.cause?.message ?? err?.message).toMatch(pattern);
}

function companyRow(name: string, cui: string) {
  return {
    name,
    registeredOffice: "București",
    tradeRegisterNo: "J40/1/2020",
    cui,
    legalRepName: "Ion Popescu",
    legalRepTitle: "Administrator",
  };
}

const tenantTables = [
  ["work_point", s.workPoint],
  ["department", s.department],
  ["team", s.team],
  ["cost_center", s.costCenter],
  ["holiday_override", s.holidayOverride],
  ["company_user_role", s.companyUserRole],
  ["audit_log", s.auditLog],
] as const;

describe("company isolation (Row Level Security)", () => {
  it.each(tenantTables)("%s: company A sees only its own rows", async (_name, table) => {
    const rows = await withContext({ companyId: ids.companyA }, (tx) => tx.select().from(table));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.companyId === ids.companyA)).toBe(true);
  });

  it.each(tenantTables)("%s: an explicit filter on company B returns nothing", async (_name, table) => {
    const rows = await withContext({ companyId: ids.companyA }, (tx) =>
      tx.select().from(table).where(eq(table.companyId, ids.companyB)),
    );
    expect(rows).toHaveLength(0);
  });

  it.each(tenantTables)("%s: without a company context nothing is visible", async (_name, table) => {
    const rows = await withContext({}, (tx) => tx.select().from(table));
    expect(rows).toHaveLength(0);
  });

  it("company table: A cannot see B", async () => {
    const rows = await withContext({ companyId: ids.companyA }, (tx) => tx.select().from(s.company));
    expect(rows.map((r) => r.id)).toEqual([ids.companyA]);
  });

  it("raw SQL cannot bypass the policies either", async () => {
    const res = await withContext({ companyId: ids.companyA }, (tx) =>
      tx.execute(sql`select count(*)::int as n from department where company_id = ${ids.companyB}`),
    );
    expect(res.rows[0]).toEqual({ n: 0 });
  });

  it("A cannot update B's rows", async () => {
    const updated = await withContext({ companyId: ids.companyA }, (tx) =>
      tx.update(s.department).set({ name: "Furat" }).where(eq(s.department.id, ids.deptB)).returning(),
    );
    expect(updated).toHaveLength(0);
    const [row] = await owner.db.select().from(s.department).where(eq(s.department.id, ids.deptB));
    expect(row.name).not.toBe("Furat");
  });

  it("A cannot update B's company record", async () => {
    const updated = await withContext({ companyId: ids.companyA }, (tx) =>
      tx.update(s.company).set({ name: "Furat" }).where(eq(s.company.id, ids.companyB)).returning(),
    );
    expect(updated).toHaveLength(0);
  });

  it("A cannot delete B's rows", async () => {
    const deleted = await withContext({ companyId: ids.companyA }, (tx) =>
      tx.delete(s.costCenter).where(eq(s.costCenter.companyId, ids.companyB)).returning(),
    );
    expect(deleted).toHaveLength(0);
  });

  it("A cannot insert rows into company B", async () => {
    await expect(
      withContext({ companyId: ids.companyA }, (tx) =>
        tx.insert(s.department).values({ companyId: ids.companyB, name: "Infiltrat" }),
      ),
    ).rejects.toThrow();
  });

  it("A cannot move its own row into company B", async () => {
    await expect(
      withContext({ companyId: ids.companyA }, (tx) =>
        tx.update(s.department).set({ companyId: ids.companyB }).where(eq(s.department.id, ids.deptA)),
      ),
    ).rejects.toThrow();
  });

  it("A cannot grant itself a role in company B", async () => {
    await expect(
      withContext({ companyId: ids.companyA, userId: ids.userA }, (tx) =>
        tx.insert(s.companyUserRole).values({ companyId: ids.companyB, userId: ids.userA, role: "hr" }),
      ),
    ).rejects.toThrow();
  });

  it("only platform administrators can create companies", async () => {
    await expect(
      withContext({ companyId: ids.companyA }, (tx) => tx.insert(s.company).values(companyRow("Nouă SRL", "RO300"))),
    ).rejects.toThrow();
  });

  it("a user context lists only the companies the user belongs to", async () => {
    const rows = await withContext({ userId: ids.userA }, (tx) => tx.select().from(s.company));
    expect(rows.map((r) => r.id)).toEqual([ids.companyA]);
  });

  it("settings from one transaction do not leak into the next one", async () => {
    await withContext({ companyId: ids.companyA }, (tx) => tx.select().from(s.department));
    const rows = await withContext({}, (tx) => tx.select().from(s.department));
    expect(rows).toHaveLength(0);
  });

  it("platform administrator context sees every company", async () => {
    const rows = await withContext({ platformAdmin: true }, (tx) => tx.select().from(s.company));
    expect(rows).toHaveLength(2);
  });
});

describe("audit log is append-only", () => {
  it("the application cannot change audit entries", async () => {
    await expectDbError(
      withContext({ companyId: ids.companyA }, (tx) => tx.update(s.auditLog).set({ action: "modificat" })),
      /permission denied/,
    );
  });

  it("the application cannot delete audit entries", async () => {
    await expectDbError(
      withContext({ companyId: ids.companyA }, (tx) => tx.delete(s.auditLog)),
      /permission denied/,
    );
  });

  it("not even the database owner can change audit entries", async () => {
    await expect(owner.pool.query("update audit_log set action = 'x'")).rejects.toThrow(/append-only/);
  });

  it("A cannot write audit entries for company B", async () => {
    await expect(
      withContext({ companyId: ids.companyA }, (tx) =>
        tx.insert(s.auditLog).values({ companyId: ids.companyB, action: "fals", entityType: "company" }),
      ),
    ).rejects.toThrow();
  });
});
