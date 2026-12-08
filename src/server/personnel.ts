import "server-only";
import { and, asc, desc, eq, inArray, lte, max, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { withContext, type Tx } from "@/db/context";
import { formatCycle, parseCycle } from "@/lib/timesheet";
import type { ShiftDay } from "@/db/schema";
import { contract, contractChange, costCenter, department, dependent, documentCategory, employeeDocument, holidayOverride, person, register, registerEntry, team, workPoint, workSchedule } from "@/db/schema";
import { diffFields, recordAudit, type AuditActor } from "@/lib/audit";
import { isoDate } from "@/lib/dates";
import { createsCycle, type ManagerEdge } from "@/lib/hierarchy";
import { CONTRACT_FIELD_KEYS, CONTRACT_FIELDS, DEFAULT_DOCUMENT_CATEGORIES, fullName, type ContractField } from "@/lib/personnel-labels";
import { probationEndDate, probationRule } from "@/lib/probation";
import { RO_BANKS } from "@/lib/validation/iban";
import { holidayChecker } from "@/lib/working-days";
import { applyDueEvents } from "./contract-status";
import { contractChangeInput, contractInput, dependentInput, personInput, type ContractChangeInput, type ContractInput, type PersonInput } from "./personnel-input";

export type FieldErrors = Record<string, string[]>;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; fieldErrors: FieldErrors; message?: string };

export const errorsOf = (error: z.ZodError): FieldErrors => {
  const out: FieldErrors = {};
  for (const issue of error.issues) (out[String(issue.path[0] ?? "_form")] ??= []).push(issue.message);
  return out;
};

export class InputError extends Error {
  constructor(public fieldErrors: FieldErrors) {
    super("input");
  }
}

export const todayIso = () => {
  const now = new Date();
  // Romanian calendar day (server may run in UTC).
  const ro = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Bucharest" }));
  return isoDate(ro.getFullYear(), ro.getMonth() + 1, ro.getDate());
};

/** CNP and IBAN appear masked in the audit log (data minimisation). */
const mask = (v: unknown) => (typeof v === "string" && v.length > 4 ? `•••${v.slice(-4)}` : v);
function maskSensitive(changes: ReturnType<typeof diffFields>) {
  for (const key of ["cnp", "iban"]) {
    if (changes[key])
      changes[key] = {
        old: mask(changes[key].old),
        new: mask(changes[key].new),
      };
  }
  return changes;
}

// ---------------------------------------------------------------- lookups

export async function ensureDocumentCategories(tx: Tx, companyId: string) {
  const [existing] = await tx.select({ id: documentCategory.id }).from(documentCategory).limit(1);
  if (existing) return;
  await tx.insert(documentCategory).values(
    DEFAULT_DOCUMENT_CATEGORIES.map((c, i) => ({
      companyId,
      name: c.name,
      isSensitive: c.isSensitive ?? false,
      sortOrder: (i + 1) * 10,
    })),
  );
}

export async function getLookups(companyId: string) {
  return withContext({ companyId }, async (tx) => {
    await ensureDocumentCategories(tx, companyId);
    const managers = await tx
      .selectDistinct({
        id: person.id,
        lastName: person.lastName,
        firstName: person.firstName,
      })
      .from(person)
      .innerJoin(contract, eq(contract.personId, person.id))
      .where(ne(contract.status, "terminated"));
    return {
      departments: await tx.select().from(department).orderBy(asc(department.name)),
      teams: await tx.select().from(team).orderBy(asc(team.name)),
      workPoints: await tx.select().from(workPoint).orderBy(asc(workPoint.name)),
      costCenters: await tx.select().from(costCenter).orderBy(asc(costCenter.code)),
      schedules: await tx.select().from(workSchedule).orderBy(asc(workSchedule.name)),
      categories: await tx.select().from(documentCategory).orderBy(asc(documentCategory.sortOrder), asc(documentCategory.name)),
      managers: managers.map((m) => ({ id: m.id, name: fullName(m) })).sort((a, b) => a.name.localeCompare(b.name, "ro")),
    };
  });
}
export type Lookups = Awaited<ReturnType<typeof getLookups>>;

export async function holidayCheckFor(tx: Tx) {
  const overrides = await tx
    .select({
      date: holidayOverride.date,
      kind: holidayOverride.kind,
      name: holidayOverride.name,
    })
    .from(holidayOverride);
  return holidayChecker(overrides);
}

async function managerEdges(tx: Tx): Promise<(ManagerEdge & { contractId: string })[]> {
  return tx
    .select({
      contractId: contract.id,
      personId: contract.personId,
      managerPersonId: contract.managerPersonId,
    })
    .from(contract)
    .where(ne(contract.status, "terminated"));
}

/** Checks that referenced lists belong to the company and are coherent. */
async function checkReferences(tx: Tx, c: Partial<ContractInput>, personId: string | null, ignoreContractId?: string) {
  const errors: FieldErrors = {};
  const exists = async (table: typeof department | typeof workPoint | typeof costCenter | typeof workSchedule, id?: string) =>
    !id || (await tx.select({ id: table.id }).from(table).where(eq(table.id, id))).length > 0;
  if (!(await exists(department, c.departmentId))) errors.departmentId = ["Departamentul nu există."];
  if (!(await exists(workPoint, c.workPointId))) errors.workPointId = ["Punctul de lucru nu există."];
  if (!(await exists(costCenter, c.costCenterId))) errors.costCenterId = ["Centrul de cost nu există."];
  if (!(await exists(workSchedule, c.workScheduleId))) errors.workScheduleId = ["Programul nu există."];
  if (c.teamId) {
    const [t] = await tx.select().from(team).where(eq(team.id, c.teamId));
    if (!t) errors.teamId = ["Echipa nu există."];
    else if (c.departmentId && t.departmentId !== c.departmentId) errors.teamId = ["Echipa nu face parte din departamentul ales."];
  }
  if (c.managerPersonId) {
    const [m] = await tx
      .select({ id: person.id })
      .from(person)
      .innerJoin(contract, eq(contract.personId, person.id))
      .where(and(eq(person.id, c.managerPersonId), ne(contract.status, "terminated")))
      .limit(1);
    if (!m) errors.managerPersonId = ["Managerul trebuie să fie un angajat activ al firmei."];
    else if (personId) {
      // The contract being changed loses its current manager edge.
      const edges = (await managerEdges(tx)).filter((e) => e.contractId !== ignoreContractId);
      if (createsCycle(edges, personId, c.managerPersonId)) {
        errors.managerPersonId = [
          c.managerPersonId === personId ? "O persoană nu poate fi propriul manager." : "Alegerea ar crea un cerc în ierarhie (managerul este deja subordonatul acestei persoane).",
        ];
      }
    }
  }
  if (c.employeeNo) {
    const clash = await tx
      .select({ id: contract.id })
      .from(contract)
      .where(ignoreContractId ? and(eq(contract.employeeNo, c.employeeNo), ne(contract.id, ignoreContractId)) : eq(contract.employeeNo, c.employeeNo));
    if (clash.length) errors.employeeNo = ["Marca este deja folosită de alt contract."];
  }
  return errors;
}

async function cnpTaken(tx: Tx, cnp: string | undefined, exceptPersonId?: string) {
  if (!cnp) return false;
  const rows = await tx.select({ id: person.id }).from(person).where(eq(person.cnp, cnp));
  return rows.some((r) => r.id !== exceptPersonId);
}

const personValues = (p: PersonInput) =>
  ({
    ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? null])),
    bankName: p.bankName ?? (p.iban ? (RO_BANKS[p.iban.slice(4, 8)] ?? null) : null),
  }) as typeof person.$inferInsert;

/** Contract row from validated input, with the probation period computed (SPEC §6.2). */
async function contractValues(tx: Tx, companyId: string, personId: string, c: ContractInput) {
  const rule = probationRule({
    durationType: c.durationType,
    functionType: c.functionType,
    startDate: c.startDate,
    endDate: c.endDate,
  });
  const days = c.probationDays ?? rule.maxDays;
  if (days > rule.maxDays)
    throw new InputError({
      probationDays: [`Depășește maximul legal. ${rule.label}`],
    });
  const isHoliday = await holidayCheckFor(tx);
  const rest: Partial<ContractInput> = { ...c };
  delete rest.probationDays;
  return {
    ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v ?? null])),
    companyId,
    personId,
    probationDays: days,
    probationUnit: rule.unit,
    probationEndDate: probationEndDate(c.startDate, days, rule.unit, isHoliday),
  } as typeof contract.$inferInsert;
}

/**
 * Writes the contract number into the "Numere contracte" register (SPEC §6.7), so the register
 * matches the contracts and proposes the next free number. Non-numeric numbers ("12/A") are skipped.
 */
export async function registerContractNumber(
  tx: Tx,
  companyId: string,
  actor: { userId: string | null; name: string | null },
  k: { number: string; signedOn: string; personId: string; personName: string },
) {
  if (!/^\d{1,7}$/.test(k.number.trim())) return;
  const n = Number(k.number.trim());
  let [reg] = await tx.select().from(register).where(eq(register.kind, "contracts"));
  if (!reg) [reg] = await tx.insert(register).values({ companyId, kind: "contracts" }).onConflictDoNothing().returning();
  if (!reg) [reg] = await tx.select().from(register).where(eq(register.kind, "contracts"));
  const [same] = await tx
    .select({ id: registerEntry.id })
    .from(registerEntry)
    .where(and(eq(registerEntry.registerId, reg.id), eq(registerEntry.number, n), eq(registerEntry.personId, k.personId)));
  if (same) return;
  await tx.insert(registerEntry).values({
    companyId,
    registerId: reg.id,
    number: n,
    entryDate: k.signedOn,
    subject: "Contract individual de muncă",
    counterpart: k.personName,
    personId: k.personId,
    createdById: actor.userId,
    createdByName: actor.name,
  });
}

/** Inserts a validated contract (used by the Excel import). */
export async function insertContractRow(tx: Tx, companyId: string, personId: string, c: ContractInput, actor?: AuditActor) {
  const values = await contractValues(tx, companyId, personId, c);
  const [k] = await tx.insert(contract).values(values).returning({ id: contract.id });
  const [p] = await tx.select({ lastName: person.lastName, firstName: person.firstName }).from(person).where(eq(person.id, personId));
  await registerContractNumber(tx, companyId, { userId: actor?.userId ?? null, name: actor?.name ?? "Import Excel" }, { number: values.number, signedOn: values.signedOn, personId, personName: p ? fullName(p) : "" });
  return k.id;
}

// ---------------------------------------------------------------- queries

export type EmployeeListFilter = {
  q?: string;
  departmentId?: string;
  status?: "active" | "terminated" | "all";
};

export async function listEmployees(companyId: string, filter: EmployeeListFilter = {}) {
  await applyDueChanges(companyId);
  return withContext({ companyId }, async (tx) => {
    const rows = await tx
      .select({
        personId: person.id,
        lastName: person.lastName,
        firstName: person.firstName,
        cnp: person.cnp,
        citizenship: person.citizenship,
        contractId: contract.id,
        employeeNo: contract.employeeNo,
        jobTitle: contract.jobTitle,
        startDate: contract.startDate,
        status: contract.status,
        departmentId: contract.departmentId,
        departmentName: department.name,
        managerPersonId: contract.managerPersonId,
        probationEndDate: contract.probationEndDate,
      })
      .from(person)
      .leftJoin(contract, eq(contract.personId, person.id))
      .leftJoin(department, eq(department.id, contract.departmentId))
      .orderBy(asc(person.lastName), asc(person.firstName), asc(contract.startDate));
    const names = new Map(rows.map((r) => [r.personId, fullName(r)]));
    const q = filter.q?.trim().toLowerCase();
    const byPerson = new Map<
      string,
      {
        personId: string;
        name: string;
        cnp: string | null;
        foreign: boolean;
        contracts: ((typeof rows)[number] & { managerName: string | null })[];
      }
    >();
    for (const r of rows) {
      const entry = byPerson.get(r.personId) ?? {
        personId: r.personId,
        name: fullName(r),
        cnp: r.cnp,
        foreign: r.citizenship.toLowerCase() !== "română",
        contracts: [],
      };
      if (r.contractId)
        entry.contracts.push({
          ...r,
          managerName: r.managerPersonId ? (names.get(r.managerPersonId) ?? null) : null,
        });
      byPerson.set(r.personId, entry);
    }
    return [...byPerson.values()]
      .filter((e) => {
        const status = filter.status ?? "active";
        const active = e.contracts.some((c) => c.status !== "terminated");
        if (status === "active" && !active && e.contracts.length) return false;
        if (status === "terminated" && active) return false;
        if (filter.departmentId && !e.contracts.some((c) => c.departmentId === filter.departmentId)) return false;
        if (q && !(e.name.toLowerCase().includes(q) || e.cnp?.includes(q) || e.contracts.some((c) => c.employeeNo?.toLowerCase() === q))) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, "ro"));
  });
}

export async function getEmployee(companyId: string, personId: string) {
  await applyDueChanges(companyId);
  return withContext({ companyId }, async (tx) => {
    const [p] = await tx.select().from(person).where(eq(person.id, personId));
    if (!p) return null;
    const contracts = await tx.select().from(contract).where(eq(contract.personId, personId)).orderBy(asc(contract.startDate));
    const contractIds = contracts.map((c) => c.id);
    const changes = contractIds.length
      ? await tx.select().from(contractChange).where(inArray(contractChange.contractId, contractIds)).orderBy(desc(contractChange.effectiveDate), asc(contractChange.field))
      : [];
    const dependents = await tx.select().from(dependent).where(eq(dependent.personId, personId)).orderBy(asc(dependent.fromDate));
    const documents = await tx
      .select({
        id: employeeDocument.id,
        title: employeeDocument.title,
        fileName: employeeDocument.fileName,
        mimeType: employeeDocument.mimeType,
        sizeBytes: employeeDocument.sizeBytes,
        expiresOn: employeeDocument.expiresOn,
        uploadedByName: employeeDocument.uploadedByName,
        createdAt: employeeDocument.createdAt,
        categoryId: employeeDocument.categoryId,
        categoryName: documentCategory.name,
      })
      .from(employeeDocument)
      .innerJoin(documentCategory, eq(documentCategory.id, employeeDocument.categoryId))
      .where(eq(employeeDocument.personId, personId))
      .orderBy(asc(documentCategory.sortOrder), desc(employeeDocument.createdAt));
    const managerIds = [...new Set(contracts.map((c) => c.managerPersonId).filter(Boolean))] as string[];
    const directReports = await tx
      .selectDistinct({
        id: person.id,
        lastName: person.lastName,
        firstName: person.firstName,
      })
      .from(contract)
      .innerJoin(person, eq(person.id, contract.personId))
      .where(and(eq(contract.managerPersonId, personId), ne(contract.status, "terminated")));
    const managers = managerIds.length
      ? await tx
          .select({
            id: person.id,
            lastName: person.lastName,
            firstName: person.firstName,
          })
          .from(person)
          .where(inArray(person.id, managerIds))
      : [];
    return {
      person: p,
      contracts,
      changes,
      dependents,
      documents,
      managers,
      directReports,
    };
  });
}

// ---------------------------------------------------------------- writes

export async function createEmployee(actor: AuditActor, companyId: string, raw: Record<string, unknown>): Promise<Result<{ personId: string }>> {
  const p = personInput.safeParse(raw);
  const c = contractInput.safeParse(raw);
  if (!p.success || !c.success) {
    return {
      ok: false,
      fieldErrors: {
        ...(p.success ? {} : errorsOf(p.error)),
        ...(c.success ? {} : errorsOf(c.error)),
      },
    };
  }
  try {
    const personId = await withContext({ companyId }, async (tx) => {
      const errors = await checkReferences(tx, c.data, null);
      if (await cnpTaken(tx, p.data.cnp)) errors.cnp = ["Există deja o persoană cu acest CNP. Pentru un contract nou (cumul sau reangajare), deschideți fișa ei."];
      if (Object.keys(errors).length) throw new InputError(errors);
      const [created] = await tx
        .insert(person)
        .values({ ...personValues(p.data), companyId })
        .returning({ id: person.id });
      const values = await contractValues(tx, companyId, created.id, c.data);
      const [k] = await tx.insert(contract).values(values).returning({ id: contract.id });
      await registerContractNumber(tx, companyId, actor, { number: values.number, signedOn: values.signedOn, personId: created.id, personName: fullName(p.data) });
      await recordAudit(tx, actor, {
        companyId,
        action: "person.created",
        entityType: "person",
        entityId: created.id,
        summary: fullName(p.data),
        changes: maskSensitive(diffFields(null, p.data)),
      });
      await recordAudit(tx, actor, {
        companyId,
        action: "contract.created",
        entityType: "contract",
        entityId: k.id,
        summary: `${fullName(p.data)} – marca ${c.data.employeeNo}`,
        changes: diffFields(null, values as Record<string, unknown>, [...CONTRACT_FIELD_KEYS, "number", "signedOn", "employeeNo", "startDate", "probationDays", "probationEndDate"]),
      });
      return created.id;
    });
    return { ok: true, personId };
  } catch (err) {
    if (err instanceof InputError) return { ok: false, fieldErrors: err.fieldErrors };
    throw err;
  }
}

export async function updatePerson(actor: AuditActor, companyId: string, personId: string, raw: Record<string, unknown>): Promise<Result> {
  const p = personInput.safeParse(raw);
  if (!p.success) return { ok: false, fieldErrors: errorsOf(p.error) };
  try {
    await withContext({ companyId }, async (tx) => {
      const [before] = await tx.select().from(person).where(eq(person.id, personId));
      if (!before) throw new InputError({ _form: ["Persoana nu există."] });
      if (await cnpTaken(tx, p.data.cnp, personId)) throw new InputError({ cnp: ["Există deja o persoană cu acest CNP."] });
      const values = personValues(p.data);
      const changes = diffFields(before as Record<string, unknown>, values as Record<string, unknown>, Object.keys(values));
      if (!Object.keys(changes).length) return;
      await tx
        .update(person)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(person.id, personId));
      await recordAudit(tx, actor, {
        companyId,
        action: "person.updated",
        entityType: "person",
        entityId: personId,
        summary: fullName(p.data),
        changes: maskSensitive(changes),
      });
    });
    return { ok: true };
  } catch (err) {
    if (err instanceof InputError) return { ok: false, fieldErrors: err.fieldErrors };
    throw err;
  }
}

/** A further contract for an existing person: concurrent job or re-hiring (SPEC §7.1, §7.7). */
export async function addContract(actor: AuditActor, companyId: string, personId: string, raw: Record<string, unknown>): Promise<Result<{ contractId: string }>> {
  const c = contractInput.safeParse(raw);
  if (!c.success) return { ok: false, fieldErrors: errorsOf(c.error) };
  try {
    const contractId = await withContext({ companyId }, async (tx) => {
      const [p] = await tx.select().from(person).where(eq(person.id, personId));
      if (!p) throw new InputError({ _form: ["Persoana nu există."] });
      const errors = await checkReferences(tx, c.data, personId);
      if (Object.keys(errors).length) throw new InputError(errors);
      const values = await contractValues(tx, companyId, personId, c.data);
      const [k] = await tx.insert(contract).values(values).returning({ id: contract.id });
      await registerContractNumber(tx, companyId, actor, { number: values.number, signedOn: values.signedOn, personId, personName: fullName(p) });
      await recordAudit(tx, actor, {
        companyId,
        action: "contract.created",
        entityType: "contract",
        entityId: k.id,
        summary: `${fullName(p)} – marca ${c.data.employeeNo}`,
        changes: diffFields(null, values as Record<string, unknown>, [...CONTRACT_FIELD_KEYS, "number", "signedOn", "employeeNo", "startDate", "probationDays", "probationEndDate"]),
      });
      return k.id;
    });
    return { ok: true, contractId };
  } catch (err) {
    if (err instanceof InputError) return { ok: false, fieldErrors: err.fieldErrors };
    throw err;
  }
}

const toText = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));

export function toColumnValue(field: ContractField, value: string | null): unknown {
  if (value === null) return null;
  if (["hoursPerDay", "annualLeaveDays", "noticeResignationDays", "noticeDismissalDays"].includes(field)) return Number(value);
  return value;
}

const sameValue = (field: ContractField, a: string | null, b: string | null) =>
  field === "baseSalary" || field === "mealTicketValue" ? (a === null ? null : Number(a)) === (b === null ? null : Number(b)) : a === b;

/**
 * Changes an existing contract from a date (SPEC §6.4). Every changed field is
 * recorded with old → new value. Clause changes share one addendum number per
 * date (AA1, AA2, … per contract). Dated today or earlier → applied now;
 * in the future → scheduled and applied on that day.
 */
export async function changeContract(
  actor: AuditActor,
  companyId: string,
  contractId: string,
  raw: Record<string, unknown>,
  today = todayIso(),
): Promise<
  Result<{
    addendumNo: number | null;
    scheduled: boolean;
    warning?: string;
    changed: number;
  }>
> {
  const parsed = contractChangeInput.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error) };
  try {
    return await withContext({ companyId }, (tx) => changeContractIn(tx, actor, companyId, contractId, parsed.data, today));
  } catch (err) {
    if (err instanceof InputError) return { ok: false, fieldErrors: err.fieldErrors };
    throw err;
  }
}

/** The change itself, inside the caller's transaction (also used by the Excel import). Throws InputError. */
export async function changeContractIn(tx: Tx, actor: AuditActor, companyId: string, contractId: string, input: ContractChangeInput, today: string) {
  const [current] = await tx.select().from(contract).where(eq(contract.id, contractId));
  if (!current) throw new InputError({ _form: ["Contractul nu există."] });
  if (current.status === "terminated")
    throw new InputError({
      _form: ["Contractul este încetat și nu mai poate fi modificat."],
    });
  if (input.effectiveDate < current.startDate)
    throw new InputError({
      effectiveDate: ["Data aplicării nu poate fi înainte de începerea contractului."],
    });
  if (input.endDate && input.endDate < current.startDate)
    throw new InputError({
      endDate: ["Data de final nu poate fi înainte de data începerii."],
    });

  const diffs: {
    field: ContractField;
    oldValue: string | null;
    newValue: string | null;
  }[] = [];
  for (const field of CONTRACT_FIELD_KEYS) {
    const oldValue = toText(current[field]);
    const newValue = toText((input as Record<string, unknown>)[field]);
    if (!sameValue(field, oldValue, newValue)) diffs.push({ field, oldValue, newValue });
  }
  if (!diffs.length) throw new InputError({ _form: ["Nu ați modificat nimic."] });

  const errors = await checkReferences(tx, input, current.personId, contractId);
  if (Object.keys(errors).length) throw new InputError(errors);

  const pending = await tx
    .select({ field: contractChange.field })
    .from(contractChange)
    .where(and(eq(contractChange.contractId, contractId), eq(contractChange.status, "scheduled")));
  const clash = diffs.filter((d) => pending.some((p) => p.field === d.field));
  if (clash.length) {
    throw new InputError({
      _form: [`Există deja o modificare programată pentru: ${clash.map((d) => CONTRACT_FIELDS[d.field].label).join(", ")}. Anulați-o întâi din istoric.`],
    });
  }

  const needsAddendum = diffs.some((d) => CONTRACT_FIELDS[d.field].addendum);
  let addendumNo: number | null = null;
  if (needsAddendum) {
    const [sameDay] = await tx
      .select({ n: contractChange.addendumNo })
      .from(contractChange)
      .where(and(eq(contractChange.contractId, contractId), eq(contractChange.effectiveDate, input.effectiveDate), sql`${contractChange.addendumNo} is not null`))
      .limit(1);
    if (sameDay?.n) addendumNo = sameDay.n;
    else {
      const [m] = await tx
        .select({ n: max(contractChange.addendumNo) })
        .from(contractChange)
        .where(eq(contractChange.contractId, contractId));
      addendumNo = (m?.n ?? 0) + 1;
    }
  }
  const scheduled = input.effectiveDate > today;
  await tx.insert(contractChange).values(
    diffs.map((d) => ({
      companyId,
      contractId,
      field: d.field,
      oldValue: d.oldValue,
      newValue: d.newValue,
      effectiveDate: input.effectiveDate,
      reason: input.reason ?? null,
      addendumNo: CONTRACT_FIELDS[d.field].addendum ? addendumNo : null,
      status: scheduled ? ("scheduled" as const) : ("applied" as const),
      createdByUserId: actor.userId,
      createdByName: actor.name,
      appliedAt: scheduled ? null : new Date(),
    })),
  );
  if (!scheduled) {
    const set = Object.fromEntries(diffs.map((d) => [d.field, toColumnValue(d.field, d.newValue)]));
    await tx
      .update(contract)
      .set({ ...set, updatedAt: new Date() })
      .where(eq(contract.id, contractId));
  }
  await recordAudit(tx, actor, {
    companyId,
    action: scheduled ? "contract.change_scheduled" : "contract.changed",
    entityType: "contract",
    entityId: contractId,
    summary: `Marca ${current.employeeNo}, de la ${input.effectiveDate}${addendumNo ? `, AA${addendumNo}` : ""}`,
    changes: Object.fromEntries(diffs.map((d) => [d.field, { old: d.oldValue, new: d.newValue }])),
  });
  // An addendum must be signed before the change applies (SPEC §6.4).
  const warning = needsAddendum && input.effectiveDate <= today ? "Atenție: actul adițional trebuie încheiat înainte de data aplicării; data aleasă este azi sau în trecut." : undefined;
  return {
    ok: true as const,
    addendumNo,
    scheduled,
    warning,
    changed: diffs.length,
  };
}

/** Cancels a change that has not been applied yet. */
export async function cancelScheduledChange(actor: AuditActor, companyId: string, changeId: string) {
  await withContext({ companyId }, async (tx) => {
    const [ch] = await tx.select().from(contractChange).where(eq(contractChange.id, changeId));
    if (!ch || ch.status !== "scheduled") return;
    await tx.delete(contractChange).where(eq(contractChange.id, changeId));
    await recordAudit(tx, actor, {
      companyId,
      action: "contract.change_cancelled",
      entityType: "contract",
      entityId: ch.contractId,
      summary: `Modificare programată pentru ${ch.effectiveDate} anulată`,
      changes: { [ch.field]: { old: ch.newValue, new: ch.oldValue } },
    });
  });
}

/** Applies scheduled changes whose date has come (called when personnel screens load). */
export async function applyDueChanges(companyId: string, today = todayIso()) {
  await withContext({ companyId }, async (tx) => {
    const due = await tx
      .select()
      .from(contractChange)
      .where(and(eq(contractChange.status, "scheduled"), lte(contractChange.effectiveDate, today)))
      .orderBy(asc(contractChange.effectiveDate));
    for (const ch of due) {
      const field = ch.field as ContractField;
      if (!(field in CONTRACT_FIELDS)) continue;
      await tx
        .update(contract)
        .set({
          [field]: toColumnValue(field, ch.newValue),
          updatedAt: new Date(),
        })
        .where(and(eq(contract.id, ch.contractId), ne(contract.status, "terminated")));
      await tx.update(contractChange).set({ status: "applied", appliedAt: new Date() }).where(eq(contractChange.id, ch.id));
    }
    await applyDueEvents(tx, today);
  });
}

// ---------------------------------------------------------------- dependents

export async function addDependent(actor: AuditActor, companyId: string, personId: string, raw: Record<string, unknown>): Promise<Result> {
  const parsed = dependentInput.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error) };
  const d = parsed.data;
  if (d.toDate && d.toDate < d.fromDate)
    return {
      ok: false,
      fieldErrors: {
        toDate: ["Data de final este înainte de data de început."],
      },
    };
  await withContext({ companyId }, async (tx) => {
    const [row] = await tx
      .insert(dependent)
      .values({
        companyId,
        personId,
        name: d.name,
        cnp: d.cnp ?? null,
        relation: d.relation,
        fromDate: d.fromDate,
        toDate: d.toDate ?? null,
      })
      .returning({ id: dependent.id });
    await recordAudit(tx, actor, {
      companyId,
      action: "dependent.added",
      entityType: "person",
      entityId: personId,
      summary: `${d.name} (${d.relation})`,
      changes: maskSensitive(diffFields(null, d)),
    });
    return row;
  });
  return { ok: true };
}

export async function removeDependent(actor: AuditActor, companyId: string, dependentId: string) {
  await withContext({ companyId }, async (tx) => {
    const [d] = await tx.select().from(dependent).where(eq(dependent.id, dependentId));
    if (!d) return;
    await tx.delete(dependent).where(eq(dependent.id, dependentId));
    await recordAudit(tx, actor, {
      companyId,
      action: "dependent.removed",
      entityType: "person",
      entityId: d.personId,
      summary: `${d.name} (${d.relation})`,
    });
  });
}

// ---------------------------------------------------------------- schedules

export const scheduleInput = z.object({
  name: z.string().trim().min(1, "Denumirea este obligatorie.").max(100),
  kind: z.enum(["fixed", "shifts", "individual"], "Alegeți tipul."),
  hoursPerDay: z.coerce.number().int().min(1, "Minimum 1 oră.").max(24, "Maximum 24 de ore."),
  startTime: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Ora în formatul HH:MM.")
      .optional(),
  ),
  endTime: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Ora în formatul HH:MM.")
      .optional(),
  ),
  breakMinutes: z.preprocess((v) => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().min(0, "Minimum 0.").max(240, "Maximum 240.").optional()),
  workDays: z.string().trim().max(100).optional(),
  description: z.string().trim().max(300).optional(),
});

/** Working weekdays from the form (`wd_1` … `wd_7`) and the shift cycle (text + start date). */
export function schedulePattern(raw: Record<string, unknown>, kind: string): { ok: true; weekdays: number[]; cycle: ShiftDay[] | null; cycleStart: string | null } | { ok: false; fieldErrors: FieldErrors } {
  const weekdays = [1, 2, 3, 4, 5, 6, 7].filter((d) => raw[`wd_${d}`] === "on" || raw[`wd_${d}`] === "true");
  const anyWeekday = [1, 2, 3, 4, 5, 6, 7].some((d) => raw[`wd_${d}`] !== undefined);
  if (kind === "fixed" && anyWeekday && !weekdays.length) return { ok: false, fieldErrors: { weekdays: ["Alegeți cel puțin o zi de lucru."] } };
  if (kind !== "shifts") return { ok: true, weekdays: weekdays.length ? weekdays : [1, 2, 3, 4, 5], cycle: null, cycleStart: null };
  const text = String(raw.cycle ?? "").trim();
  const start = String(raw.cycleStart ?? "").trim();
  if (!text && !start) return { ok: true, weekdays: [1, 2, 3, 4, 5], cycle: null, cycleStart: null };
  const errors: FieldErrors = {};
  const parsed = parseCycle(text);
  if (!parsed.ok) errors.cycle = [parsed.error];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) errors.cycleStart = ["Data primei zile din ciclu este obligatorie."];
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
  return { ok: true, weekdays: [1, 2, 3, 4, 5], cycle: (parsed as { cycle: ShiftDay[] }).cycle, cycleStart: start };
}

export async function createSchedule(actor: AuditActor, companyId: string, raw: Record<string, unknown>): Promise<Result> {
  const parsed = scheduleInput.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error) };
  const pattern = schedulePattern(raw, parsed.data.kind);
  if (!pattern.ok) return pattern;
  try {
    await withContext({ companyId }, async (tx) => {
      const d = parsed.data;
      const [row] = await tx
        .insert(workSchedule)
        .values({
          ...d,
          weekdays: pattern.weekdays,
          cycle: pattern.cycle,
          cycleStart: pattern.cycleStart,
          startTime: d.startTime ?? null,
          endTime: d.endTime ?? null,
          breakMinutes: d.breakMinutes ?? null,
          workDays: d.workDays || null,
          description: d.description || null,
          companyId,
        })
        .returning({ id: workSchedule.id });
      await recordAudit(tx, actor, {
        companyId,
        action: "work_schedule.created",
        entityType: "work_schedule",
        entityId: row.id,
        summary: parsed.data.name,
        changes: diffFields(null, parsed.data),
      });
    });
  } catch (err) {
    const e = err as { code?: string; cause?: { code?: string } };
    if (e?.code === "23505" || e?.cause?.code === "23505")
      return {
        ok: false,
        fieldErrors: { name: ["Există deja un program cu această denumire."] },
      };
    throw err;
  }
  return { ok: true };
}

/** Changes the working days of a fixed schedule or the cycle of a shift schedule. */
export async function updateSchedulePattern(actor: AuditActor, companyId: string, id: string, raw: Record<string, unknown>): Promise<Result> {
  return withContext({ companyId }, async (tx) => {
    const [before] = await tx.select().from(workSchedule).where(eq(workSchedule.id, id));
    if (!before) return { ok: false, fieldErrors: {}, message: "Programul nu există." };
    const pattern = schedulePattern(raw, before.kind);
    if (!pattern.ok) return pattern;
    if (before.kind === "shifts" && !pattern.cycle) return { ok: false, fieldErrors: { cycle: ["Scrieți ciclul turelor."] } };
    const next = { weekdays: pattern.weekdays, cycle: pattern.cycle, cycleStart: pattern.cycleStart };
    await tx.update(workSchedule).set(next).where(eq(workSchedule.id, id));
    await recordAudit(tx, actor, {
      companyId,
      action: "work_schedule.updated",
      entityType: "work_schedule",
      entityId: id,
      summary: before.name,
      changes: diffFields({ weekdays: before.weekdays.join(","), cycle: formatCycle(before.cycle), cycleStart: before.cycleStart }, { weekdays: next.weekdays.join(","), cycle: formatCycle(next.cycle), cycleStart: next.cycleStart }),
    });
    return { ok: true };
  });
}

export async function setScheduleActive(actor: AuditActor, companyId: string, id: string, isActive: boolean) {
  await withContext({ companyId }, async (tx) => {
    const [before] = await tx.select().from(workSchedule).where(eq(workSchedule.id, id));
    if (!before || before.isActive === isActive) return;
    await tx.update(workSchedule).set({ isActive }).where(eq(workSchedule.id, id));
    await recordAudit(tx, actor, {
      companyId,
      action: "work_schedule.updated",
      entityType: "work_schedule",
      entityId: id,
      summary: before.name,
      changes: { isActive: { old: before.isActive, new: isActive } },
    });
  });
}

/** Upcoming expiries for the HR dashboard (probation, ID documents, permits, fixed-term ends, medical fitness). */
export async function upcomingExpiries(companyId: string, today = todayIso(), horizonDays = 60) {
  const until = new Date(`${today}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + horizonDays);
  const end = until.toISOString().slice(0, 10);
  return withContext({ companyId }, async (tx) => {
    const within = (col: string) => sql`${sql.raw(col)} between ${today} and ${end}`;
    const people = await tx
      .select({
        id: person.id,
        lastName: person.lastName,
        firstName: person.firstName,
        idExpiresOn: person.idExpiresOn,
        residencePermitExpiresOn: person.residencePermitExpiresOn,
        workPermitExpiresOn: person.workPermitExpiresOn,
      })
      .from(person)
      .where(or(within("person.id_expires_on"), within("person.residence_permit_expires_on"), within("person.work_permit_expires_on")));
    const contracts = await tx
      .select({
        personId: person.id,
        lastName: person.lastName,
        firstName: person.firstName,
        employeeNo: contract.employeeNo,
        probationEndDate: contract.probationEndDate,
        endDate: contract.endDate,
      })
      .from(contract)
      .innerJoin(person, eq(person.id, contract.personId))
      .where(and(ne(contract.status, "terminated"), or(within("contract.probation_end_date"), within("contract.end_date"))));
    const docs = await tx
      .select({
        personId: person.id,
        lastName: person.lastName,
        firstName: person.firstName,
        title: employeeDocument.title,
        expiresOn: employeeDocument.expiresOn,
      })
      .from(employeeDocument)
      .innerJoin(person, eq(person.id, employeeDocument.personId))
      .where(within("employee_document.expires_on"));
    const items: {
      personId: string;
      name: string;
      what: string;
      date: string;
    }[] = [];
    const add = (personId: string, p: { lastName: string; firstName: string }, what: string, date: string | null) => {
      if (date && date >= today && date <= end) items.push({ personId, name: fullName(p), what, date });
    };
    for (const p of people) {
      add(p.id, p, "Actul de identitate expiră", p.idExpiresOn);
      add(p.id, p, "Permisul de ședere expiră", p.residencePermitExpiresOn);
      add(p.id, p, "Avizul / permisul de muncă expiră", p.workPermitExpiresOn);
    }
    for (const c of contracts) {
      add(c.personId, c, `Se termină perioada de probă (marca ${c.employeeNo})`, c.probationEndDate);
      add(c.personId, c, `Se termină contractul pe durată determinată (marca ${c.employeeNo})`, c.endDate);
    }
    for (const d of docs) add(d.personId, d, `Expiră: ${d.title}`, d.expiresOn);
    return items.sort((a, b) => a.date.localeCompare(b.date));
  });
}

/** People for the org chart (SPEC §6.18): only work-related fields, no private data. */
export async function orgChartPeople(companyId: string) {
  await applyDueChanges(companyId);
  return withContext({ companyId }, async (tx) => {
    const rows = await tx
      .select({
        personId: person.id,
        lastName: person.lastName,
        firstName: person.firstName,
        workEmail: person.workEmail,
        workPhone: person.workPhone,
        jobTitle: contract.jobTitle,
        employeeNo: contract.employeeNo,
        startDate: contract.startDate,
        managerPersonId: contract.managerPersonId,
        department: department.name,
        team: team.name,
        workPoint: workPoint.name,
        costCenter: costCenter.code,
      })
      .from(contract)
      .innerJoin(person, eq(person.id, contract.personId))
      .leftJoin(department, eq(department.id, contract.departmentId))
      .leftJoin(team, eq(team.id, contract.teamId))
      .leftJoin(workPoint, eq(workPoint.id, contract.workPointId))
      .leftJoin(costCenter, eq(costCenter.id, contract.costCenterId))
      .where(ne(contract.status, "terminated"))
      .orderBy(asc(contract.startDate));
    // One card per person (first active contract); other contracts are listed on it.
    const byPerson = new Map<string, (typeof rows)[number] & { name: string; otherJobs: string[] }>();
    for (const r of rows) {
      const existing = byPerson.get(r.personId);
      if (existing) existing.otherJobs.push(r.jobTitle);
      else byPerson.set(r.personId, { ...r, name: fullName(r), otherJobs: [] });
    }
    return [...byPerson.values()];
  });
}
export type OrgPerson = Awaited<ReturnType<typeof orgChartPeople>>[number];
