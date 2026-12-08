import "server-only";
import { asc, desc, eq, lte, ne } from "drizzle-orm";
import { withContext, type Tx } from "@/db/context";
import { contract, department, evaluation, evaluationCycle, person, termination } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { ReportSheet } from "./reports";
import { averageScore, evaluationState, parseCriteria, parseScores, SCALE } from "@/lib/performance";
import { AccessError, type LeaveActor } from "./leave";
import { type FieldErrors, type Result } from "./personnel";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const nameOf = (p: { lastName: string; firstName: string }) => `${p.lastName} ${p.firstName}`;

// ---------------------------------------------------------------- HR: cycles

/**
 * HR opens a cycle: one evaluation for each contract active at some point in the
 * period, evaluated by the contract's manager (de confirmat).
 */
export async function createCycle(actor: LeaveActor, raw: Record<string, unknown>): Promise<Result<{ id: string; count: number }>> {
  if (!actor.isHr) throw new AccessError();
  const name = String(raw.name ?? "").trim();
  const periodFrom = String(raw.periodFrom ?? "");
  const periodTo = String(raw.periodTo ?? "");
  const dueOn = String(raw.dueOn ?? "");
  const errors: FieldErrors = {};
  if (!name) errors.name = ["Denumirea este obligatorie."];
  if (!ISO.test(periodFrom)) errors.periodFrom = ["Data de început este obligatorie."];
  if (!ISO.test(periodTo)) errors.periodTo = ["Data de sfârșit este obligatorie."];
  else if (ISO.test(periodFrom) && periodTo < periodFrom) errors.periodTo = ["Sfârșitul este înaintea începutului."];
  if (!ISO.test(dueOn)) errors.dueOn = ["Termenul este obligatoriu."];
  const crit = parseCriteria(String(raw.criteria ?? ""));
  if (!crit.ok) errors.criteria = [crit.error];
  if (Object.keys(errors).length || !crit.ok) return { ok: false, fieldErrors: errors };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    // contracts started by the end of the period and not ended before it began
    const contracts = await tx
      .select({ id: contract.id, personId: contract.personId, managerPersonId: contract.managerPersonId })
      .from(contract)
      .where(lte(contract.startDate, periodTo));
    const endedIds = new Set((await tx.select({ id: termination.contractId }).from(termination).where(lte(termination.terminationDate, periodFrom))).map((e) => e.id));
    const included = contracts.filter((c) => !endedIds.has(c.id));
    const [cycle] = await tx
      .insert(evaluationCycle)
      .values({ companyId: actor.companyId, name, periodFrom, periodTo, dueOn, criteria: crit.criteria, createdByName: actor.audit.name })
      .returning();
    if (included.length)
      await tx.insert(evaluation).values(included.map((c) => ({ companyId: actor.companyId, cycleId: cycle.id, contractId: c.id, personId: c.personId, evaluatorPersonId: c.managerPersonId })));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "evaluation.cycle_created", entityType: "evaluation_cycle", entityId: cycle.id, summary: `Evaluare „${name}” pornită pentru ${included.length} contracte` });
    return { ok: true, id: cycle.id, count: included.length };
  });
}

/** HR: the cycles, newest first, with their progress. */
export async function listCycles(actor: LeaveActor) {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const cycles = await tx.select().from(evaluationCycle).orderBy(desc(evaluationCycle.createdAt));
    const rows = await tx.select({ cycleId: evaluation.cycleId, s: evaluation.selfSubmittedAt, m: evaluation.managerSubmittedAt, a: evaluation.acknowledgedAt }).from(evaluation);
    return cycles.map((c) => {
      const mine = rows.filter((r) => r.cycleId === c.id);
      return { ...c, total: mine.length, evaluated: mine.filter((r) => r.m).length, acknowledged: mine.filter((r) => r.a).length };
    });
  });
}

async function cycleRows(tx: Tx, cycleId: string) {
  const evaluator = tx.select({ id: person.id, lastName: person.lastName, firstName: person.firstName }).from(person).as("evaluator");
  const rows = await tx
    .select({ e: evaluation, lastName: person.lastName, firstName: person.firstName, employeeNo: contract.employeeNo, jobTitle: contract.jobTitle, departmentName: department.name, evLast: evaluator.lastName, evFirst: evaluator.firstName })
    .from(evaluation)
    .innerJoin(person, eq(person.id, evaluation.personId))
    .innerJoin(contract, eq(contract.id, evaluation.contractId))
    .leftJoin(department, eq(department.id, contract.departmentId))
    .leftJoin(evaluator, eq(evaluator.id, evaluation.evaluatorPersonId))
    .where(eq(evaluation.cycleId, cycleId))
    .orderBy(asc(person.lastName), asc(person.firstName));
  return rows.map((r) => ({
    id: r.e.id,
    personId: r.e.personId,
    name: nameOf(r),
    employeeNo: r.employeeNo,
    jobTitle: r.jobTitle,
    departmentName: r.departmentName,
    evaluatorPersonId: r.e.evaluatorPersonId,
    evaluatorName: r.evLast ? `${r.evLast} ${r.evFirst}` : null,
    state: evaluationState(r.e),
    selfAverage: averageScore(r.e.selfScores),
    managerAverage: averageScore(r.e.managerScores),
    overall: r.e.overall,
  }));
}

/** HR: one cycle with every evaluation's progress. */
export async function getCycle(actor: LeaveActor, cycleId: string) {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [cycle] = await tx.select().from(evaluationCycle).where(eq(evaluationCycle.id, cycleId));
    if (!cycle) return null;
    return { cycle, rows: await cycleRows(tx, cycleId) };
  });
}

/** HR: the cycle in Excel. */
export async function cycleSheet(actor: LeaveActor, cycleId: string): Promise<{ name: string; sheet: ReportSheet } | null> {
  const data = await getCycle(actor, cycleId);
  if (!data) return null;
  return {
    name: data.cycle.name,
    sheet: {
      name: "Evaluări",
      columns: [
        { key: "name", header: "Angajat", width: 26 },
        { key: "employeeNo", header: "Marca", width: 8 },
        { key: "departmentName", header: "Departament", width: 20 },
        { key: "evaluatorName", header: "Evaluator", width: 24 },
        { key: "state", header: "Stadiu", width: 20 },
        { key: "selfAverage", header: "Media autoevaluării", width: 12, kind: "number" },
        { key: "managerAverage", header: "Media evaluatorului", width: 12, kind: "number" },
        { key: "overall", header: "Calificativ general", width: 12, kind: "number" },
        { key: "overallLabel", header: "Calificativ", width: 26 },
      ],
      rows: data.rows.map((r) => ({ ...r, state: { self: "Autoevaluare", manager: "La evaluator", acknowledge: "De luat la cunoștință", done: "Încheiată" }[r.state], overallLabel: r.overall ? SCALE[r.overall] : null })),
    },
  };
}

export async function closeCycle(actor: LeaveActor, cycleId: string): Promise<Result> {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [cycle] = await tx.select().from(evaluationCycle).where(eq(evaluationCycle.id, cycleId));
    if (!cycle) return { ok: false, fieldErrors: {}, message: "Evaluarea nu există." };
    if (cycle.status === "closed") return { ok: false, fieldErrors: {}, message: "Evaluarea este deja închisă." };
    await tx.update(evaluationCycle).set({ status: "closed", closedAt: new Date() }).where(eq(evaluationCycle.id, cycleId));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "evaluation.cycle_closed", entityType: "evaluation_cycle", entityId: cycleId, summary: `Evaluare „${cycle.name}” închisă` });
    return { ok: true };
  });
}

/** HR changes who evaluates (e.g. the manager left). */
export async function setEvaluator(actor: LeaveActor, evaluationId: string, evaluatorPersonId: string): Promise<Result> {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [e] = await tx.select().from(evaluation).where(eq(evaluation.id, evaluationId));
    if (!e) return { ok: false, fieldErrors: {} as FieldErrors, message: "Evaluarea nu există." };
    const [p] = await tx.select({ id: person.id }).from(person).where(eq(person.id, evaluatorPersonId));
    if (!p || evaluatorPersonId === e.personId) return { ok: false, fieldErrors: { evaluatorPersonId: ["Alegeți o altă persoană din firmă."] } };
    if (e.managerSubmittedAt) return { ok: false, fieldErrors: {} as FieldErrors, message: "Evaluarea a fost deja completată de evaluator." };
    await tx.update(evaluation).set({ evaluatorPersonId }).where(eq(evaluation.id, evaluationId));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "evaluation.evaluator_changed", entityType: "evaluation", entityId: evaluationId, summary: "Evaluator schimbat", changes: { evaluatorPersonId: { old: e.evaluatorPersonId, new: evaluatorPersonId } } });
    return { ok: true };
  });
}

// ---------------------------------------------------------------- people

/** The evaluations of the actor's own person (employee). */
export async function myEvaluations(actor: LeaveActor) {
  if (!actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const rows = await tx
      .select({ e: evaluation, cycle: evaluationCycle })
      .from(evaluation)
      .innerJoin(evaluationCycle, eq(evaluationCycle.id, evaluation.cycleId))
      .where(eq(evaluation.personId, actor.personId!))
      .orderBy(desc(evaluationCycle.createdAt));
    return rows.map((r) => ({ id: r.e.id, cycleName: r.cycle.name, dueOn: r.cycle.dueOn, open: r.cycle.status === "open", state: evaluationState(r.e), overall: r.e.managerSubmittedAt ? r.e.overall : null }));
  });
}

/** The evaluations the actor has to complete as evaluator (manager). */
export async function toEvaluate(actor: LeaveActor) {
  if (!actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const rows = await tx
      .select({ e: evaluation, cycle: evaluationCycle, lastName: person.lastName, firstName: person.firstName, jobTitle: contract.jobTitle })
      .from(evaluation)
      .innerJoin(evaluationCycle, eq(evaluationCycle.id, evaluation.cycleId))
      .innerJoin(person, eq(person.id, evaluation.personId))
      .innerJoin(contract, eq(contract.id, evaluation.contractId))
      .where(eq(evaluation.evaluatorPersonId, actor.personId!))
      .orderBy(desc(evaluationCycle.createdAt), asc(person.lastName));
    return rows.map((r) => ({ id: r.e.id, name: nameOf(r), jobTitle: r.jobTitle, cycleName: r.cycle.name, dueOn: r.cycle.dueOn, open: r.cycle.status === "open", state: evaluationState(r.e), overall: r.e.overall }));
  });
}

type Role = "hr" | "self" | "evaluator";

async function load(tx: Tx, actor: LeaveActor, id: string) {
  const [row] = await tx
    .select({ e: evaluation, cycle: evaluationCycle, lastName: person.lastName, firstName: person.firstName, jobTitle: contract.jobTitle })
    .from(evaluation)
    .innerJoin(evaluationCycle, eq(evaluationCycle.id, evaluation.cycleId))
    .innerJoin(person, eq(person.id, evaluation.personId))
    .innerJoin(contract, eq(contract.id, evaluation.contractId))
    .where(eq(evaluation.id, id));
  if (!row) return null;
  const role: Role | null = actor.personId && row.e.personId === actor.personId ? "self" : actor.personId && row.e.evaluatorPersonId === actor.personId ? "evaluator" : actor.isHr ? "hr" : null;
  if (!role) throw new AccessError();
  return { ...row, role };
}

/**
 * One evaluation as the actor may see it: the employee sees the evaluator's part
 * only once it is submitted; the evaluator sees the self-assessment once submitted.
 */
export async function getEvaluation(actor: LeaveActor, id: string) {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const r = await load(tx, actor, id);
    if (!r) return null;
    const e = r.e;
    const showManager = r.role !== "self" || !!e.managerSubmittedAt;
    const showSelf = r.role !== "evaluator" || !!e.selfSubmittedAt;
    let evaluatorName: string | null = null;
    if (e.evaluatorPersonId) {
      const [p] = await tx.select({ lastName: person.lastName, firstName: person.firstName }).from(person).where(eq(person.id, e.evaluatorPersonId));
      evaluatorName = p ? nameOf(p) : null;
    }
    evaluatorName ??= e.managerName;
    return {
      id: e.id,
      role: r.role,
      name: nameOf(r),
      jobTitle: r.jobTitle,
      cycle: { id: r.cycle.id, name: r.cycle.name, periodFrom: r.cycle.periodFrom, periodTo: r.cycle.periodTo, dueOn: r.cycle.dueOn, open: r.cycle.status === "open", criteria: r.cycle.criteria },
      state: evaluationState(e),
      evaluatorName,
      self: showSelf ? { scores: e.selfScores, comment: e.selfComment, submittedAt: e.selfSubmittedAt } : { scores: null, comment: null, submittedAt: e.selfSubmittedAt },
      manager: showManager ? { scores: e.managerScores, comment: e.managerComment, goals: e.goals, overall: e.overall, submittedAt: e.managerSubmittedAt } : null,
      acknowledgedAt: e.acknowledgedAt,
      employeeComment: e.employeeComment,
    };
  });
}

const closedMsg = { ok: false as const, fieldErrors: {} as FieldErrors, message: "Evaluarea a fost închisă de HR." };

/** The employee's self-assessment (once). */
export async function submitSelf(actor: LeaveActor, id: string, raw: Record<string, unknown>): Promise<Result> {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const r = await load(tx, actor, id);
    if (!r || r.role !== "self") throw new AccessError();
    if (r.cycle.status !== "open") return closedMsg;
    if (r.e.selfSubmittedAt) return { ok: false, fieldErrors: {}, message: "Autoevaluarea a fost deja trimisă." };
    const parsed = parseScores(raw, r.cycle.criteria);
    if (!parsed.ok) return { ok: false, fieldErrors: parsed.errors };
    await tx.update(evaluation).set({ selfScores: parsed.scores, selfComment: String(raw.comment ?? "").trim() || null, selfSubmittedAt: new Date() }).where(eq(evaluation.id, id));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "evaluation.self_submitted", entityType: "evaluation", entityId: id, summary: `Autoevaluare trimisă (${r.cycle.name})` });
    return { ok: true };
  });
}

/** The evaluator's assessment (once): scores, overall rating, comment, goals. */
export async function submitManager(actor: LeaveActor, id: string, raw: Record<string, unknown>): Promise<Result> {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const r = await load(tx, actor, id);
    if (!r || r.role !== "evaluator") throw new AccessError();
    if (r.cycle.status !== "open") return closedMsg;
    if (r.e.managerSubmittedAt) return { ok: false, fieldErrors: {}, message: "Evaluarea a fost deja trimisă." };
    const parsed = parseScores(raw, r.cycle.criteria);
    const overall = Number(String(raw.overall ?? ""));
    const errors: FieldErrors = parsed.ok ? {} : { ...parsed.errors };
    if (!Number.isInteger(overall) || overall < 1 || overall > 5) errors.overall = ["Alegeți calificativul general."];
    if (!parsed.ok || Object.keys(errors).length) return { ok: false, fieldErrors: errors };
    await tx
      .update(evaluation)
      .set({ managerScores: parsed.scores, overall, managerComment: String(raw.comment ?? "").trim() || null, goals: String(raw.goals ?? "").trim() || null, managerSubmittedAt: new Date(), managerName: actor.audit.name })
      .where(eq(evaluation.id, id));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "evaluation.manager_submitted", entityType: "evaluation", entityId: id, summary: `Evaluare completată pentru ${nameOf(r)} (${r.cycle.name})` });
    return { ok: true };
  });
}

/** The employee confirms having read the result, with an optional comment. */
export async function acknowledgeEvaluation(actor: LeaveActor, id: string, comment: string): Promise<Result> {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const r = await load(tx, actor, id);
    if (!r || r.role !== "self") throw new AccessError();
    if (!r.e.managerSubmittedAt) return { ok: false, fieldErrors: {}, message: "Evaluatorul nu a completat încă evaluarea." };
    if (r.e.acknowledgedAt) return { ok: false, fieldErrors: {}, message: "Ați confirmat deja." };
    await tx.update(evaluation).set({ acknowledgedAt: new Date(), employeeComment: comment.trim() || null }).where(eq(evaluation.id, id));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "evaluation.acknowledged", entityType: "evaluation", entityId: id, summary: `Evaluare luată la cunoștință (${r.cycle.name})` });
    return { ok: true };
  });
}

/** For HR's evaluator picker: managers and anyone with subordinates first. */
export async function evaluatorChoices(actor: LeaveActor) {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const rows = await tx.select({ id: person.id, lastName: person.lastName, firstName: person.firstName }).from(contract).innerJoin(person, eq(person.id, contract.personId)).where(ne(contract.status, "terminated")).orderBy(asc(person.lastName), asc(person.firstName));
    return [...new Map(rows.map((r) => [r.id, { id: r.id, name: nameOf(r) }])).values()];
  });
}

