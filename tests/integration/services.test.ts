// Server-side services against the test database: structure, holidays, company
// updates and invitations – including the audit trail they must leave.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { withContext } from "@/db/context";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { acceptInvitation, findInvitation } from "@/lib/invitations";
import { addCompanyHrUser, createCompany, listCompanies, updateCompany } from "@/server/companies";
import { addHolidayOverride, listCompanyHolidays } from "@/server/holidays";
import { createStructureItem, listStructure, setStructureItemActive, updateStructureItem } from "@/server/structure";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const actor: AuditActor = { userId: "admin-1", name: "Admin Test" };
let companyId = "";
let otherCompanyId = "";

const companyData = (name: string, cui: string) => ({
  name,
  registeredOffice: "București",
  tradeRegisterNo: "J40/1/2020",
  cui,
  legalRepName: "Ion Popescu",
  legalRepTitle: "Administrator",
  directorName: null,
  competentCourt: null,
});

beforeAll(async () => {
  await resetDatabase(owner.pool);
  await owner.db.insert(s.user).values({ id: actor.userId, name: actor.name, email: "admin@test.test", status: "active", isPlatformAdmin: true });
  companyId = await createCompany(actor, companyData("Delta SRL", "18547290"));
  otherCompanyId = await createCompany(actor, companyData("Epsilon SRL", "14399840"));
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

const auditFor = (cid: string) =>
  withContext({ companyId: cid }, (tx) => tx.select().from(s.auditLog).where(eq(s.auditLog.companyId, cid)));

describe("company structure", () => {
  it("creates, renames and deactivates a department, auditing each step", async () => {
    expect(await createStructureItem(actor, companyId, "department", { name: "Producție" })).toEqual({ ok: true });
    const [dept] = (await listStructure(companyId)).departments;
    expect(await updateStructureItem(actor, companyId, "department", dept.id, { name: "Producție și ambalare" })).toEqual({ ok: true });
    await setStructureItemActive(actor, companyId, "department", dept.id, false);

    const after = (await listStructure(companyId)).departments[0];
    expect(after.name).toBe("Producție și ambalare");
    expect(after.isActive).toBe(false);

    const log = await auditFor(companyId);
    const rename = log.find((l) => l.action === "department.updated" && l.changes?.name);
    expect(rename?.changes).toEqual({ name: { old: "Producție", new: "Producție și ambalare" } });
    expect(log.some((l) => l.changes?.isActive)).toBe(true);
  });

  it("refuses duplicates with a clear message", async () => {
    await createStructureItem(actor, companyId, "cost_center", { code: "CC1", name: "Unu" });
    const dup = await createStructureItem(actor, companyId, "cost_center", { code: "CC1", name: "Doi" });
    expect(dup).toEqual({ ok: false, fieldErrors: { code: ["Există deja un centru de cost cu acest cod."] } });
  });

  it("the same name is allowed in another company", async () => {
    expect(await createStructureItem(actor, otherCompanyId, "cost_center", { code: "CC1", name: "Unu" })).toEqual({ ok: true });
  });

  it("a team needs a department of the same company", async () => {
    const [foreignDept] = await owner.db
      .insert(s.department)
      .values({ companyId: otherCompanyId, name: "Străin" })
      .returning();
    const res = await createStructureItem(actor, companyId, "team", { name: "Echipa X", departmentId: foreignDept.id });
    expect(res.ok).toBe(false);
  });

  it("an item of another company cannot be renamed", async () => {
    const [foreign] = await owner.db.select().from(s.costCenter).where(eq(s.costCenter.companyId, otherCompanyId));
    const res = await updateStructureItem(actor, companyId, "cost_center", foreign.id, { code: "HACK", name: "Hack" });
    expect(res.ok).toBe(false);
    const [still] = await owner.db.select().from(s.costCenter).where(eq(s.costCenter.id, foreign.id));
    expect(still.code).toBe("CC1");
  });
});

describe("company data", () => {
  it("records old → new values", async () => {
    await updateCompany(actor, { companyId }, companyId, { ...companyData("Delta SRL", "18547290"), directorName: "Dana Stan" });
    const log = await auditFor(companyId);
    expect(log.find((l) => l.action === "company.updated")?.changes).toEqual({ directorName: { old: null, new: "Dana Stan" } });
  });

  it("HR context of one company cannot update another company", async () => {
    await expect(updateCompany(actor, { companyId }, otherCompanyId, companyData("Furat", "14399840"))).rejects.toThrow();
  });
});

describe("holiday corrections", () => {
  it("adds a company day off", async () => {
    const res = await addHolidayOverride(actor, companyId, { date: "2027-12-24", kind: "added", name: "Ajun", reason: "" });
    expect(res.ok).toBe(true);
    const { holidays } = await listCompanyHolidays(companyId, 2027);
    expect(holidays.find((h) => h.date === "2027-12-24")?.source).toBe("company");
    // Not visible to the other company.
    const other = await listCompanyHolidays(otherCompanyId, 2027);
    expect(other.holidays.some((h) => h.date === "2027-12-24")).toBe(false);
  });

  it("removing requires a legal holiday and a reason", async () => {
    const res = await addHolidayOverride(actor, companyId, { date: "2027-03-03", kind: "removed", name: "", reason: "" });
    expect(res.ok).toBe(false);
  });
});

describe("HR invitation", () => {
  it("creates the account, grants HR and issues a single-use 48 h link", async () => {
    const { userId, invitationUrl } = await addCompanyHrUser(actor, { platformAdmin: true }, companyId, {
      name: "Ana Test",
      email: "ana@delta.test",
    });
    expect(invitationUrl).toMatch(/\/invite\//);
    const token = invitationUrl!.split("/invite/")[1];

    const found = await findInvitation(token);
    expect(found.ok).toBe(true);
    const in47h = new Date(Date.now() + 47 * 3_600_000);
    const in49h = new Date(Date.now() + 49 * 3_600_000);
    expect((await findInvitation(token, in47h)).ok).toBe(true);
    expect(await findInvitation(token, in49h)).toEqual({ ok: false, reason: "expired" });

    expect(await acceptInvitation(token, "slaba")).toMatchObject({ ok: false });
    expect(await acceptInvitation(token, "Delta-Parola-2026")).toEqual({ ok: true, email: "ana@delta.test" });
    expect(await findInvitation(token)).toEqual({ ok: false, reason: "used" });

    const [u] = await owner.db.select().from(s.user).where(eq(s.user.id, userId));
    expect(u.status).toBe("active");
    const roles = await owner.db.select().from(s.companyUserRole).where(eq(s.companyUserRole.userId, userId));
    expect(roles.map((r) => [r.companyId, r.role])).toEqual([[companyId, "hr"]]);
  });

  it("a new invitation revokes the previous link", async () => {
    const { invitationUrl: first } = await addCompanyHrUser(actor, { platformAdmin: true }, otherCompanyId, {
      name: "Bogdan Test",
      email: "bogdan@epsilon.test",
    });
    const [u] = await owner.db.select().from(s.user).where(eq(s.user.email, "bogdan@epsilon.test"));
    const { sendInvitation } = await import("@/lib/invitations");
    await sendInvitation({ userId: u.id, invitedBy: actor.userId });
    expect(await findInvitation(first!.split("/invite/")[1])).toEqual({ ok: false, reason: "not_found" });
  });

  it("granting HR twice is refused", async () => {
    await expect(
      addCompanyHrUser(actor, { platformAdmin: true }, companyId, { name: "Ana Test", email: "ana@delta.test" }),
    ).rejects.toThrow(/deja rolul HR/);
  });

  it("the companies list counts each company's HR users (audit 2026-12-08: it showed 0)", async () => {
    const rows = await listCompanies();
    expect(rows.find((r) => r.id === companyId)?.hrCount).toBe(1);
    expect(rows.find((r) => r.id === otherCompanyId)?.hrCount).toBe(1);
  });

  it("a new company starts with a default full-time schedule", async () => {
    const schedules = await withContext({ companyId }, (tx) => tx.select().from(s.workSchedule));
    expect(schedules.map((x) => [x.name, x.kind, x.startTime, x.endTime])).toEqual([["L–V 8 ore", "fixed", "09:00", "17:30"]]);
  });
});
