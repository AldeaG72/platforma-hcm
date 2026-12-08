// Performance evaluation: HR opens a cycle, the employee assesses themselves,
// the manager evaluates, the employee confirms. Who sees what, and isolation.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makeCnp } from "@/lib/validation/cnp";
import { createCompany } from "@/server/companies";
import { AccessError, type LeaveActor } from "@/server/leave";
import { acknowledgeEvaluation, closeCycle, createCycle, cycleSheet, getCycle, getEvaluation, listCycles, myEvaluations, setEvaluator, submitManager, submitSelf, toEvaluate } from "@/server/performance";
import { createEmployee } from "@/server/personnel";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const admin: AuditActor = { userId: "admin-perf", name: "Admin" };
let companyId = "";
let otherId = "";
const ids: Record<string, string> = {};

const companyData = (name: string, cui: string) => ({ name, registeredOffice: "Sibiu", tradeRegisterNo: "J32/1/2021", cui, legalRepName: "Ion Pop", legalRepTitle: "Administrator", directorName: null, competentCourt: null });

let serial = 1;
async function hire(company: string, firstName: string, managerPersonId = "") {
  const n = serial++;
  const res = await createEmployee(admin, company, {
    lastName: "Eval",
    firstName,
    cnp: makeCnp({ gender: "M", birthDate: "1990-05-05", serial: 800 + n }),
    number: `E${n}`,
    signedOn: "2026-01-05",
    employeeNo: String(n).padStart(4, "0"),
    durationType: "indefinite",
    startDate: "2026-01-05",
    jobTitle: "Specialist",
    corCode: "242203",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    baseSalary: "6000",
    annualLeaveDays: "21",
    managerPersonId,
    departmentId: "",
  });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
  const [p] = await owner.db.select().from(s.person).where(eq(s.person.firstName, firstName));
  ids[firstName] = p.id;
}

const hr = (company = companyId): LeaveActor => ({ audit: { userId: "hr", name: "HR Evaluări" }, companyId: company, personId: null, isHr: true });
const as = (name: string, company = companyId): LeaveActor => ({ audit: { userId: `u-${name}`, name: `${name} Eval` }, companyId: company, personId: ids[name], isHr: false });
const cycleInput = { name: "Evaluare anuală 2026", periodFrom: "2026-01-01", periodTo: "2026-12-31", dueOn: "2027-01-31", criteria: "Calitatea muncii\nTermene" };
let cycleId = "";
let anaEval = "";

beforeAll(async () => {
  await resetDatabase(owner.pool);
  companyId = await createCompany(admin, companyData("Eval SRL", "18547290"));
  otherId = await createCompany(admin, companyData("Alt Eval SRL", "14399840"));
  await hire(companyId, "Sef");
  await hire(companyId, "Ana", ids.Sef);
  await hire(companyId, "Bob", ids.Sef);
  await hire(otherId, "Strain");
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("cycles", () => {
  it("only HR opens a cycle; the form is checked", async () => {
    await expect(createCycle(as("Sef"), cycleInput)).rejects.toBeInstanceOf(AccessError);
    const bad = await createCycle(hr(), { ...cycleInput, periodTo: "2025-01-01", criteria: "" });
    expect(!bad.ok && Object.keys(bad.fieldErrors).sort()).toEqual(["criteria", "periodTo"]);
  });

  it("creates one evaluation per contract, evaluated by the manager", async () => {
    const res = await createCycle(hr(), cycleInput);
    expect(res.ok && res.count).toBe(3);
    cycleId = res.ok ? res.id : "";
    const data = await getCycle(hr(), cycleId);
    const ana = data!.rows.find((r) => r.name === "Eval Ana")!;
    anaEval = ana.id;
    expect([ana.evaluatorName, ana.state]).toEqual(["Eval Sef", "self"]);
    expect(data!.rows.find((r) => r.name === "Eval Sef")!.evaluatorName).toBeNull();
    expect((await listCycles(hr()))[0]).toMatchObject({ total: 3, evaluated: 0 });
  });

  it("isolation: another company sees neither the cycle nor the evaluations", async () => {
    expect(await listCycles(hr(otherId))).toEqual([]);
    expect(await getCycle(hr(otherId), cycleId)).toBeNull();
    expect(await getEvaluation(hr(otherId), anaEval)).toBeNull();
    expect(await myEvaluations(as("Strain", otherId))).toEqual([]);
  });
});

describe("flow", () => {
  it("strangers cannot open someone else's evaluation", async () => {
    await expect(getEvaluation(as("Bob"), anaEval)).rejects.toBeInstanceOf(AccessError);
    await expect(submitSelf(as("Bob"), anaEval, {})).rejects.toBeInstanceOf(AccessError);
    await expect(submitManager(as("Ana"), anaEval, {})).rejects.toBeInstanceOf(AccessError);
  });

  it("self-assessment: every criterion 1–5, sent once; the manager sees it only after", async () => {
    expect((await getEvaluation(as("Sef"), anaEval))?.self.scores).toBeNull();
    const bad = await submitSelf(as("Ana"), anaEval, { score_c1: "7" });
    expect(!bad.ok && Object.keys(bad.fieldErrors)).toEqual(["score_c1", "score_c2"]);
    expect(await submitSelf(as("Ana"), anaEval, { score_c1: "4", score_c2: "3", comment: "An bun" })).toEqual({ ok: true });
    expect((await submitSelf(as("Ana"), anaEval, { score_c1: "5", score_c2: "5" })).ok).toBe(false);
    const forManager = await getEvaluation(as("Sef"), anaEval);
    expect([forManager?.role, forManager?.self.scores, forManager?.state]).toEqual(["evaluator", { c1: 4, c2: 3 }, "manager"]);
  });

  it("the employee does not see the manager's part until it is sent", async () => {
    expect((await getEvaluation(as("Ana"), anaEval))?.manager).toBeNull();
    expect((await acknowledgeEvaluation(as("Ana"), anaEval, "")).ok).toBe(false);
    expect((await toEvaluate(as("Sef"))).map((e) => e.name).sort()).toEqual(["Eval Ana", "Eval Bob"]);
  });

  it("the manager evaluates with an overall rating; the employee reads and confirms", async () => {
    const bad = await submitManager(as("Sef"), anaEval, { score_c1: "4", score_c2: "4" });
    expect(!bad.ok && Object.keys(bad.fieldErrors)).toEqual(["overall"]);
    expect(await submitManager(as("Sef"), anaEval, { score_c1: "4", score_c2: "5", overall: "4", comment: "Foarte bine", goals: "Certificare" })).toEqual({ ok: true });
    const mine = await getEvaluation(as("Ana"), anaEval);
    expect(mine?.manager).toMatchObject({ scores: { c1: 4, c2: 5 }, overall: 4, goals: "Certificare" });
    expect(mine?.evaluatorName).toBe("Sef Eval");
    expect(await acknowledgeEvaluation(as("Ana"), anaEval, "Mulțumesc")).toEqual({ ok: true });
    expect((await myEvaluations(as("Ana")))[0]).toMatchObject({ state: "done", overall: 4 });
    const sheet = await cycleSheet(hr(), cycleId);
    expect(sheet?.sheet.rows.find((r) => r.name === "Eval Ana")).toMatchObject({ selfAverage: 3.5, managerAverage: 4.5, overall: 4, overallLabel: "Peste așteptări", state: "Încheiată" });
  });

  it("HR changes the evaluator; a closed cycle takes no more answers", async () => {
    const bobEval = (await getCycle(hr(), cycleId))!.rows.find((r) => r.name === "Eval Bob")!.id;
    expect((await setEvaluator(hr(), bobEval, ids.Bob)).ok).toBe(false); // not themselves
    expect(await setEvaluator(hr(), bobEval, ids.Ana)).toEqual({ ok: true });
    expect((await toEvaluate(as("Ana"))).map((e) => e.name)).toEqual(["Eval Bob"]);
    await expect(getEvaluation(as("Sef"), bobEval)).rejects.toBeInstanceOf(AccessError);
    expect(await closeCycle(hr(), cycleId)).toEqual({ ok: true });
    expect((await submitSelf(as("Bob"), bobEval, { score_c1: "3", score_c2: "3" })).ok).toBe(false);
    const audit = await owner.db.select({ action: s.auditLog.action }).from(s.auditLog);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["evaluation.cycle_created", "evaluation.self_submitted", "evaluation.manager_submitted", "evaluation.acknowledged", "evaluation.evaluator_changed", "evaluation.cycle_closed"]));
  });
});
