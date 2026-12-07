import "server-only";
import path from "node:path";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import { z } from "zod";
import { withContext, type Tx } from "@/db/context";
import {
  contract,
  correctionRequest,
  department,
  documentCategory,
  employeeDocument,
  holidayOverride as holidayOverrideTable,
  leaveEntitlement,
  leaveRequest,
  leaveRequestEvent,
  leaveSetting,
  leaveType,
  managerVisibility,
  person,
  termination,
} from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { addDays, type IsoDate } from "@/lib/dates";
import { subordinatesOf, type ManagerEdge } from "@/lib/hierarchy";
import {
  annualBalance,
  approversFor,
  carryoverExpiry,
  countLeaveDays,
  DEFAULT_LEAVE_TYPES,
  defaultLeaveType,
  earliestCancelFrom,
  firstStatus,
  LEAVE_STATUS_LABELS,
  sickOriginalDue,
  SENSITIVE_FIELDS,
  allowedSensitive,
  type AnnualBalance,
  type Employment,
  type Rounding,
  type TakenRange,
} from "@/lib/leave";
import { fullName } from "@/lib/personnel-labels";
import type { HolidayCheck } from "@/lib/working-days";
import { ALLOWED_TYPES, MAX_FILE_BYTES, removePrivateFile, sniffType, writePrivateFile } from "./documents";
import { dateField } from "./personnel-input";
import { workDayFor } from "./schedules";
import { ensureDocumentCategories, errorsOf, holidayCheckFor, InputError, todayIso, type FieldErrors, type Result } from "./personnel";

// Leave (SPEC §6.10). RLS keeps every query inside the company; on top of that,
// each function checks WHO acts: HR may do everything in its company, an
// employee only on their own contracts, a manager only on the people below
// them in the reporting line (checked here, on the server, not in the UI).

/** Who acts, resolved from the session by the caller (see src/lib/viewer.ts). */
export type LeaveActor = { audit: AuditActor; companyId: string; personId: string | null; isHr: boolean };

export class AccessError extends Error {
  constructor() {
    super("Acces interzis.");
  }
}

const LEAVE_DOC_CATEGORY = "Concedii (documente justificative)";
const OPEN_STATUSES = ["pending_manager", "pending_hr", "approved"] as const;

// ---------------------------------------------------------------- setup

/** Creates the company's leave types and rules from the platform defaults (idempotent). */
export async function ensureLeaveSetup(tx: Tx, companyId: string) {
  const have = new Set((await tx.select({ key: leaveType.key }).from(leaveType)).map((r) => r.key));
  const missing = DEFAULT_LEAVE_TYPES.map((t, i) => ({ t, i })).filter(({ t }) => !have.has(t.key));
  if (missing.length) {
    await tx
      .insert(leaveType)
      .values(
        missing.map(({ t, i }) => ({
          companyId,
          key: t.key,
          code: t.code,
          name: t.name,
          kind: t.kind,
          eventDays: t.eventDays ?? null,
          unit: t.unit,
          documentRequired: t.documentRequired,
          documentLabel: t.documentLabel ?? null,
          paid: t.paid,
          templateCode: t.templateCode ?? null,
          sortOrder: (i + 1) * 10,
        })),
      )
      .onConflictDoNothing();
  }
  await tx.insert(leaveSetting).values({ companyId }).onConflictDoNothing();
  const [s] = await tx.select().from(leaveSetting).where(eq(leaveSetting.companyId, companyId));
  return s;
}

export type LeaveTypeRow = typeof leaveType.$inferSelect;
export const relationOf = (t: Pick<LeaveTypeRow, "key">) => defaultLeaveType(t.key)?.relation ?? null;

export async function getLeaveSetup(companyId: string) {
  return withContext({ companyId }, async (tx) => {
    const setting = await ensureLeaveSetup(tx, companyId);
    const types = await tx.select().from(leaveType).orderBy(asc(leaveType.sortOrder));
    return { setting, types };
  });
}

const settingsInput = z.object({
  rounding: z.enum(["nearest", "down", "up"], { error: "Alegeți regula de rotunjire." }),
  carryoverMonths: z.coerce.number({ error: "Introduceți un număr." }).int("Număr întreg.").min(1, "Minimum 1 lună.").max(60, "Maximum 60 de luni."),
  sickOriginalDay: z.coerce.number({ error: "Introduceți un număr." }).int("Număr întreg.").min(1, "Minimum ziua 1.").max(28, "Maximum ziua 28."),
});

/** Leave rules and, per type, the days per event and whether the type can be requested. */
export async function updateLeaveSettings(actor: AuditActor, companyId: string, raw: Record<string, unknown>): Promise<Result> {
  const parsed = settingsInput.safeParse(raw);
  const errors: FieldErrors = parsed.success ? {} : errorsOf(parsed.error);
  return withContext({ companyId }, async (tx) => {
    await ensureLeaveSetup(tx, companyId);
    const types = await tx.select().from(leaveType);
    const typeUpdates: { id: string; eventDays: number | null; isActive: boolean }[] = [];
    for (const t of types) {
      let eventDays = t.eventDays;
      if (t.kind === "event") {
        const v = Number(raw[`days_${t.id}`]);
        if (!Number.isInteger(v) || v < 1 || v > 30) errors[`days_${t.id}`] = ["Între 1 și 30 de zile."];
        else eventDays = v;
      }
      typeUpdates.push({ id: t.id, eventDays, isActive: t.key === "co" || raw[`active_${t.id}`] === "on" });
    }
    if (Object.keys(errors).length || !parsed.success) return { ok: false as const, fieldErrors: errors };
    const [before] = await tx.select().from(leaveSetting).where(eq(leaveSetting.companyId, companyId));
    await tx
      .update(leaveSetting)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(leaveSetting.companyId, companyId));
    const changes: Record<string, { old: unknown; new: unknown }> = {};
    for (const k of ["rounding", "carryoverMonths", "sickOriginalDay"] as const) if (before[k] !== parsed.data[k]) changes[k] = { old: before[k], new: parsed.data[k] };
    for (const u of typeUpdates) {
      const t = types.find((x) => x.id === u.id)!;
      if (t.eventDays !== u.eventDays || t.isActive !== u.isActive) {
        await tx.update(leaveType).set({ eventDays: u.eventDays, isActive: u.isActive }).where(eq(leaveType.id, u.id));
        if (t.eventDays !== u.eventDays) changes[`${t.name} – zile`] = { old: t.eventDays, new: u.eventDays };
        if (t.isActive !== u.isActive) changes[`${t.name} – activ`] = { old: t.isActive, new: u.isActive };
      }
    }
    await recordAudit(tx, actor, { companyId, action: "leave.settings_updated", entityType: "leave_setting", entityId: companyId, summary: "Reguli de concediu modificate", changes });
    return { ok: true as const };
  });
}

// ---------------------------------------------------------------- hierarchy

async function managerEdges(tx: Tx): Promise<ManagerEdge[]> {
  return tx.select({ personId: contract.personId, managerPersonId: contract.managerPersonId }).from(contract).where(ne(contract.status, "terminated"));
}

/** People below `managerPersonId` (all levels), through contracts that are not terminated. */
export async function subordinateIds(tx: Tx, managerPersonId: string): Promise<Set<string>> {
  return subordinatesOf(await managerEdges(tx), managerPersonId);
}

/** Whether the person manages anyone (the derived "manager" role, SPEC §2). */
export async function isManager(tx: Tx, personId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: contract.id })
    .from(contract)
    .where(and(eq(contract.managerPersonId, personId), ne(contract.status, "terminated")))
    .limit(1);
  return Boolean(row);
}

// ---------------------------------------------------------------- balances

type ContractRow = typeof contract.$inferSelect;

async function employmentOf(tx: Tx, c: ContractRow): Promise<Employment> {
  const [t] = await tx.select({ d: termination.terminationDate }).from(termination).where(eq(termination.contractId, c.id));
  // The termination date is the first day not worked; the contract ends the day before.
  const end = t ? addDays(t.d, -1) : c.durationType === "fixed" ? c.endDate : null;
  return { annualDays: c.annualLeaveDays, startDate: c.startDate, endDate: end };
}

const toRanges = (rows: { startDate: string; endDate: string }[]): TakenRange[] => rows.map((r) => ({ startDate: r.startDate, endDate: r.endDate }));

async function annualRequests(tx: Tx, contractId: string, year: number) {
  return tx
    .select({ startDate: leaveRequest.startDate, endDate: leaveRequest.endDate, status: leaveRequest.status })
    .from(leaveRequest)
    .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
    .where(
      and(
        eq(leaveRequest.contractId, contractId),
        eq(leaveType.kind, "annual"),
        inArray(leaveRequest.status, [...OPEN_STATUSES]),
        lte(leaveRequest.startDate, `${year}-12-31`),
        gte(leaveRequest.endDate, `${year}-01-01`),
      ),
    );
}

/**
 * Annual-leave balance of a contract in `year`. Carry-over: what HR set for that
 * year, otherwise what was left of the previous year when the platform holds
 * that year (de confirmat: computed one year back, with the previous year's own
 * carry-over as HR set it); otherwise 0 until HR sets it.
 */
export async function annualBalanceIn(
  tx: Tx,
  c: ContractRow,
  year: number,
  today: IsoDate,
  opts: { rounding: Rounding; carryoverMonths: number; isHoliday: HolidayCheck; exclude?: string },
): Promise<AnnualBalance & { carryoverSet: boolean }> {
  const employment = await employmentOf(tx, c);
  const workDay = await workDayFor(tx, c, opts.isHoliday);
  const rows = await tx
    .select()
    .from(leaveEntitlement)
    .where(and(eq(leaveEntitlement.contractId, c.id), inArray(leaveEntitlement.year, [year, year - 1])));
  const cur = rows.find((r) => r.year === year);
  const prev = rows.find((r) => r.year === year - 1);
  let carryover = cur?.carryoverDays ?? 0;
  if (!cur && Number(c.startDate.slice(0, 4)) < year) {
    const prevReq = await annualRequests(tx, c.id, year - 1);
    // Only when the platform holds the previous year (data for it, or the contract began then);
    // otherwise HR sets the carry-over at go-live.
    const known = Boolean(prev) || prevReq.length > 0 || Number(c.startDate.slice(0, 4)) === year - 1;
    if (known) {
      const pb = annualBalance({
        employment,
        year: year - 1,
        today: `${year - 1}-12-31`,
        rounding: opts.rounding,
        carryover: prev?.carryoverDays ?? 0,
        carryoverExpiresOn: prev ? (prev.carryoverExpiresOn ?? carryoverExpiry(year - 1, opts.carryoverMonths)) : null,
        approved: toRanges(prevReq.filter((r) => r.status === "approved")),
        pending: [],
        isHoliday: opts.isHoliday,
        workDay,
      });
      carryover = Math.max(0, pb.remainingYear);
    }
  }
  const reqs = await annualRequests(tx, c.id, year);
  const b = annualBalance({
    employment,
    year,
    today,
    rounding: opts.rounding,
    carryover,
    carryoverExpiresOn: carryover > 0 ? (cur?.carryoverExpiresOn ?? carryoverExpiry(year, opts.carryoverMonths)) : null,
    approved: toRanges(reqs.filter((r) => r.status === "approved")),
    pending: toRanges(reqs.filter((r) => r.status !== "approved")),
    isHoliday: opts.isHoliday,
    workDay,
  });
  return { ...b, carryoverSet: Boolean(cur) };
}

/** Balances of all the person's contracts: annual leave plus days used per other type, in `year`. */
export async function personBalances(companyId: string, personId: string, year: number, today = todayIso()) {
  return withContext({ companyId }, async (tx) => {
    const setting = await ensureLeaveSetup(tx, companyId);
    const isHoliday = await holidayCheckFor(tx);
    const contracts = await tx.select().from(contract).where(eq(contract.personId, personId)).orderBy(asc(contract.startDate));
    const out = [];
    for (const c of contracts) {
      if (c.startDate > `${year}-12-31`) continue;
      const annual = await annualBalanceIn(tx, c, year, today, { rounding: setting.rounding, carryoverMonths: setting.carryoverMonths, isHoliday });
      if (c.status === "terminated" && annual.right === 0 && annual.taken === 0) continue;
      const others = await tx
        .select({ typeId: leaveType.id, name: leaveType.name, code: leaveType.code, kind: leaveType.kind, days: leaveRequest.days, startDate: leaveRequest.startDate })
        .from(leaveRequest)
        .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
        .where(
          and(
            eq(leaveRequest.contractId, c.id),
            ne(leaveType.kind, "annual"),
            eq(leaveRequest.status, "approved"),
            gte(leaveRequest.startDate, `${year}-01-01`),
            lte(leaveRequest.startDate, `${year}-12-31`),
          ),
        );
      const byType = new Map<string, { name: string; code: string; days: number; count: number }>();
      for (const o of others) {
        const e = byType.get(o.typeId) ?? { name: o.name, code: o.code, days: 0, count: 0 };
        e.days += o.days;
        e.count += 1;
        byType.set(o.typeId, e);
      }
      out.push({ contract: c, annual, others: [...byType.values()] });
    }
    return out;
  });
}

const entitlementInput = z.object({
  carryoverDays: z.coerce.number({ error: "Introduceți un număr." }).int("Număr întreg.").min(0, "Minimum 0.").max(200, "Maximum 200."),
  carryoverExpiresOn: z.preprocess((v) => (v === "" ? undefined : v), dateField().optional()),
  note: z.string().trim().max(300).optional(),
});

/** HR sets the days carried over into a year (e.g. at go-live) and, if needed, their expiry date. */
export async function setCarryover(actor: AuditActor, companyId: string, contractId: string, year: number, raw: Record<string, unknown>): Promise<Result> {
  const parsed = entitlementInput.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error) };
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { ok: false, fieldErrors: { year: ["An invalid."] } };
  return withContext({ companyId }, async (tx) => {
    const [c] = await tx.select().from(contract).where(eq(contract.id, contractId));
    if (!c) return { ok: false as const, fieldErrors: { _form: ["Contractul nu există."] } };
    const [p] = await tx.select().from(person).where(eq(person.id, c.personId));
    const values = {
      carryoverDays: parsed.data.carryoverDays,
      carryoverExpiresOn: parsed.data.carryoverExpiresOn ?? null,
      note: parsed.data.note || null,
      updatedByName: actor.name,
      updatedAt: new Date(),
    };
    const [before] = await tx
      .select()
      .from(leaveEntitlement)
      .where(and(eq(leaveEntitlement.contractId, contractId), eq(leaveEntitlement.year, year)));
    await tx
      .insert(leaveEntitlement)
      .values({ companyId, contractId, year, ...values })
      .onConflictDoUpdate({ target: [leaveEntitlement.contractId, leaveEntitlement.year], set: values });
    await recordAudit(tx, actor, {
      companyId,
      action: "leave.carryover_set",
      entityType: "contract",
      entityId: contractId,
      summary: `${fullName(p)} – zile reportate în ${year}: ${values.carryoverDays}`,
      changes: { carryoverDays: { old: before?.carryoverDays ?? null, new: values.carryoverDays }, carryoverExpiresOn: { old: before?.carryoverExpiresOn ?? null, new: values.carryoverExpiresOn } },
    });
    return { ok: true as const };
  });
}

// ---------------------------------------------------------------- requests

const requestInput = z
  .object({
    contractId: z.uuid("Alegeți contractul."),
    leaveTypeId: z.uuid("Alegeți tipul de concediu."),
    startDate: dateField("Data de început este invalidă."),
    endDate: dateField("Data de sfârșit este invalidă."),
    eventRelation: z.string().trim().max(100).optional(),
    eventDate: z.preprocess((v) => (v === "" ? undefined : v), dateField().optional()),
    note: z.string().trim().max(500).optional(),
    sickSeries: z.string().trim().max(20).optional(),
    sickNumber: z.string().trim().max(30).optional(),
    sickCode: z.string().trim().max(10).optional(),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "Data de sfârșit este înaintea datei de început." });

export type LeaveFile = File | null | undefined;

async function loadContract(tx: Tx, contractId: string) {
  const [c] = await tx.select().from(contract).where(eq(contract.id, contractId));
  return c ?? null;
}

async function logEvent(tx: Tx, actor: LeaveActor, requestId: string, action: string, reason?: string | null) {
  await tx.insert(leaveRequestEvent).values({ companyId: actor.companyId, requestId, action, reason: reason || null, actorUserId: actor.audit.userId, actorName: actor.audit.name });
}

async function overlapping(tx: Tx, contractId: string, from: IsoDate, to: IsoDate, exceptId?: string) {
  const rows = await tx
    .select({ id: leaveRequest.id, startDate: leaveRequest.startDate, endDate: leaveRequest.endDate })
    .from(leaveRequest)
    .where(and(eq(leaveRequest.contractId, contractId), inArray(leaveRequest.status, [...OPEN_STATUSES]), lte(leaveRequest.startDate, to), gte(leaveRequest.endDate, from)));
  return rows.filter((r) => r.id !== exceptId);
}

/** Stores the supporting document in the employee file, category "Concedii (documente justificative)". */
async function storeLeaveDocument(tx: Tx, actor: LeaveActor, personId: string, title: string, file: File, key: string, type: string, size: number) {
  await ensureDocumentCategories(tx, actor.companyId);
  let [cat] = await tx.select().from(documentCategory).where(eq(documentCategory.name, LEAVE_DOC_CATEGORY));
  if (!cat) [cat] = await tx.insert(documentCategory).values({ companyId: actor.companyId, name: LEAVE_DOC_CATEGORY, isSensitive: true, sortOrder: 200 }).returning();
  const fileName =
    path
      .basename(file.name)
      .replace(/[^\p{L}\p{N}._ -]/gu, "_")
      .slice(0, 150) || `document.${ALLOWED_TYPES[type]}`;
  const [doc] = await tx
    .insert(employeeDocument)
    .values({
      companyId: actor.companyId,
      personId,
      categoryId: cat.id,
      title,
      fileName,
      storageKey: key,
      mimeType: type,
      sizeBytes: size,
      uploadedByUserId: actor.audit.userId,
      uploadedByName: actor.audit.name,
    })
    .returning({ id: employeeDocument.id });
  return doc.id;
}

async function readUpload(file: LeaveFile): Promise<{ ok: true; bytes: Uint8Array; type: string } | { ok: false; error: string } | null> {
  if (!file || file.size === 0) return null;
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: "Fișierul depășește 10 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffType(bytes);
  if (!type || type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return { ok: false, error: "Sunt acceptate doar fișiere PDF, JPG sau PNG." };
  return { ok: true, bytes, type };
}

export type SubmitOutcome = Result<{ requestId: string; days: number; status: string; warning: string | null }>;

/**
 * A new leave request (SPEC §6.10). The employee asks for one of their own
 * contracts and the request goes to the manager (or to HR when there is no
 * manager). HR may enter a leave for anyone; it is recorded as approved
 * (e.g. from a paper request or a medical certificate brought in person).
 */
export async function submitLeave(actor: LeaveActor, raw: Record<string, unknown>, file?: LeaveFile, today = todayIso()): Promise<SubmitOutcome> {
  const parsed = requestInput.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error) };
  const v = parsed.data;
  const upload = await readUpload(file);
  if (upload && !upload.ok) return { ok: false, fieldErrors: { file: [upload.error] } };
  const key = upload?.ok ? await writePrivateFile(upload.bytes) : null;
  try {
    return await withContext({ companyId: actor.companyId }, async (tx) => {
      const setting = await ensureLeaveSetup(tx, actor.companyId);
      const c = await loadContract(tx, v.contractId);
      if (!c) throw new InputError({ contractId: ["Contractul nu există."] });
      if (!actor.isHr && c.personId !== actor.personId) throw new AccessError();
      const [t] = await tx.select().from(leaveType).where(eq(leaveType.id, v.leaveTypeId));
      if (!t || !t.isActive) throw new InputError({ leaveTypeId: ["Tipul de concediu nu este disponibil."] });
      const errors: FieldErrors = {};
      const employment = await employmentOf(tx, c);
      if (c.status === "terminated" && (!employment.endDate || v.startDate > employment.endDate)) errors.contractId = ["Contractul este încetat."];
      if (v.startDate < c.startDate) errors.startDate = [`Contractul începe pe ${c.startDate.split("-").reverse().join(".")}.`];
      if (employment.endDate && v.endDate > employment.endDate) errors.endDate = [`Contractul se încheie pe ${employment.endDate.split("-").reverse().join(".")}.`];
      const isHoliday = await holidayCheckFor(tx);
      const days = countLeaveDays(v.startDate, v.endDate, t.unit, isHoliday, await workDayFor(tx, c, isHoliday));
      if (days === 0) errors.endDate = ["Perioada nu conține nicio zi lucrătoare."];
      if (t.kind === "event" && t.eventDays && days > t.eventDays) errors.endDate = [`${t.name}: maximum ${t.eventDays} ${t.eventDays === 1 ? "zi" : "zile"} lucrătoare.`];
      if (t.kind === "event" && !v.eventDate) errors.eventDate = ["Data evenimentului este obligatorie."];
      if (relationOf(t) && !v.eventRelation) errors.eventRelation = ["Alegeți gradul de rudenie."];
      if (t.key === "cm") {
        if (!v.sickSeries) errors.sickSeries = ["Seria certificatului este obligatorie."];
        if (!v.sickNumber) errors.sickNumber = ["Numărul certificatului este obligatoriu."];
      }
      if (t.documentRequired && !key && !actor.isHr) errors.file = [`Atașați ${t.documentLabel?.toLowerCase() ?? "documentul justificativ"} (PDF, JPG sau PNG).`];
      let warning: string | null = null;
      if (t.kind === "annual") {
        if (v.startDate.slice(0, 4) !== v.endDate.slice(0, 4)) errors.endDate = ["Concediul de odihnă se cere separat pentru fiecare an (împărțiți perioada la 31 decembrie)."];
        else {
          const year = Number(v.startDate.slice(0, 4));
          const b = await annualBalanceIn(tx, c, year, today, { rounding: setting.rounding, carryoverMonths: setting.carryoverMonths, isHoliday });
          const leftYear = b.remainingYear - b.pending;
          if (days > leftYear) errors.endDate = [`Depășește zilele rămase pe ${year}: ${Math.max(0, leftYear)} (inclusiv cererile în așteptare).`];
          else if (year === Number(today.slice(0, 4)) && days > b.availableToday - b.pending)
            warning = `Sold negativ: concediul depășește zilele acumulate până azi cu ${days - (b.availableToday - b.pending)} ${days - (b.availableToday - b.pending) === 1 ? "zi" : "zile"} (concediu luat în avans).`;
        }
      }
      if (!errors.startDate && !errors.endDate && (await overlapping(tx, c.id, v.startDate, v.endDate)).length) errors.startDate = ["Există deja o cerere de concediu în această perioadă."];
      if (Object.keys(errors).length) throw new InputError(errors);

      const [p] = await tx.select().from(person).where(eq(person.id, c.personId));
      const ownRequest = c.personId === actor.personId;
      const status = actor.isHr && !ownRequest ? "approved" : firstStatus(c.managerPersonId, c.personId);
      const documentId =
        key && upload?.ok ? await storeLeaveDocument(tx, actor, c.personId, `${t.name} ${v.startDate.split("-").reverse().join(".")}`, file!, key, upload.type, upload.bytes.length) : null;
      const [row] = await tx
        .insert(leaveRequest)
        .values({
          companyId: actor.companyId,
          contractId: c.id,
          personId: c.personId,
          leaveTypeId: t.id,
          startDate: v.startDate,
          endDate: v.endDate,
          days,
          status,
          eventRelation: v.eventRelation || null,
          eventDate: v.eventDate ?? null,
          note: v.note || null,
          documentId,
          sickSeries: v.sickSeries || null,
          sickNumber: v.sickNumber || null,
          sickCode: v.sickCode || null,
          createdByUserId: actor.audit.userId,
          createdByName: actor.audit.name,
        })
        .returning({ id: leaveRequest.id });
      await logEvent(tx, actor, row.id, status === "approved" ? "submitted_by_hr" : "submitted");
      await recordAudit(tx, actor.audit, {
        companyId: actor.companyId,
        action: "leave.submitted",
        entityType: "leave_request",
        entityId: row.id,
        summary: `${fullName(p)} – ${t.name}, ${v.startDate} – ${v.endDate} (${days} zile) – ${LEAVE_STATUS_LABELS[status]}`,
      });
      return { ok: true as const, requestId: row.id, days, status, warning };
    });
  } catch (err) {
    if (key) await removePrivateFile(key);
    if (err instanceof InputError) return { ok: false, fieldErrors: err.fieldErrors };
    throw err;
  }
}

type RequestRow = typeof leaveRequest.$inferSelect;

/** Whether `actor` may act at the manager step of this request: a manager above the requester. */
async function isApproverOf(tx: Tx, actor: LeaveActor, r: RequestRow): Promise<boolean> {
  if (!actor.personId || actor.personId === r.personId) return false;
  const c = await loadContract(tx, r.contractId);
  if (!c) return false;
  return approversFor(c.managerPersonId, r.personId, await managerEdges(tx)).has(actor.personId);
}

/** Whether `actor` may see this request: HR, the requester, or a manager above them. */
async function canSee(tx: Tx, actor: LeaveActor, r: RequestRow): Promise<boolean> {
  if (actor.isHr || (actor.personId && r.personId === actor.personId)) return true;
  if (!actor.personId) return false;
  return (await subordinateIds(tx, actor.personId)).has(r.personId);
}

async function lockRequest(tx: Tx, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await tx.select().from(leaveRequest).where(eq(leaveRequest.id, id)).for("update");
  return r ?? null;
}

/** Applies an approved cancellation: the whole leave, or the days from `cancelFrom` on. */
async function applyCancellation(tx: Tx, r: RequestRow, from: IsoDate) {
  if (from <= r.startDate) {
    await tx.update(leaveRequest).set({ status: "cancelled", cancelStatus: null, updatedAt: new Date() }).where(eq(leaveRequest.id, r.id));
    return;
  }
  const [t] = await tx.select().from(leaveType).where(eq(leaveType.id, r.leaveTypeId));
  const end = addDays(from, -1);
  const isHoliday = await holidayCheckFor(tx);
  const [c] = await tx.select({ id: contract.id, workScheduleId: contract.workScheduleId }).from(contract).where(eq(contract.id, r.contractId));
  const days = countLeaveDays(r.startDate, end, t.unit, isHoliday, c ? await workDayFor(tx, c, isHoliday) : undefined);
  await tx
    .update(leaveRequest)
    .set({ endDate: end, days, originalEndDate: r.originalEndDate ?? r.endDate, cancelStatus: null, updatedAt: new Date() })
    .where(eq(leaveRequest.id, r.id));
}

/**
 * Approve or reject a request, or a pending cancellation of it (SPEC §6.10):
 * the manager step (any manager above the requester), then HR. HR may also
 * decide at the manager step (e.g. the manager is away). A rejection needs a reason.
 */
export async function decideLeave(actor: LeaveActor, requestId: string, decision: "approve" | "reject", reason = ""): Promise<Result> {
  reason = reason.trim().slice(0, 500);
  if (decision === "reject" && !reason) return { ok: false, fieldErrors: { reason: ["Motivul respingerii este obligatoriu."] } };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const r = await lockRequest(tx, requestId);
    if (!r || !(await canSee(tx, actor, r))) throw new AccessError();
    const step = r.cancelStatus ?? (r.status === "pending_manager" || r.status === "pending_hr" ? r.status : null);
    if (!step) return { ok: false as const, fieldErrors: { _form: ["Cererea nu mai așteaptă o decizie."] } };
    if (r.personId === actor.personId) return { ok: false as const, fieldErrors: { _form: ["Nu vă puteți aproba propria cerere."] } };
    const asManager = step === "pending_manager" && (await isApproverOf(tx, actor, r));
    if (!asManager && !actor.isHr) throw new AccessError();
    const byHr = !asManager;
    const isCancel = Boolean(r.cancelStatus);
    let action: string;
    if (decision === "reject") {
      if (isCancel) {
        await tx.update(leaveRequest).set({ cancelStatus: null, cancelFrom: null, updatedAt: new Date() }).where(eq(leaveRequest.id, r.id));
        action = "cancel_rejected";
      } else {
        await tx.update(leaveRequest).set({ status: "rejected", updatedAt: new Date() }).where(eq(leaveRequest.id, r.id));
        action = byHr ? "hr_rejected" : "manager_rejected";
      }
    } else if (!byHr) {
      // Manager approved: goes on to HR.
      if (isCancel) await tx.update(leaveRequest).set({ cancelStatus: "pending_hr", updatedAt: new Date() }).where(eq(leaveRequest.id, r.id));
      else await tx.update(leaveRequest).set({ status: "pending_hr", updatedAt: new Date() }).where(eq(leaveRequest.id, r.id));
      action = isCancel ? "cancel_manager_approved" : "manager_approved";
    } else {
      if (isCancel) await applyCancellation(tx, r, r.cancelFrom!);
      else await tx.update(leaveRequest).set({ status: "approved", updatedAt: new Date() }).where(eq(leaveRequest.id, r.id));
      action = isCancel ? "cancel_approved" : "hr_approved";
      if (step === "pending_manager" && !reason) reason = "Aprobată de HR fără pasul managerului.";
    }
    await logEvent(tx, actor, r.id, action, reason);
    const [p] = await tx.select().from(person).where(eq(person.id, r.personId));
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: `leave.${action}`,
      entityType: "leave_request",
      entityId: r.id,
      summary: `${fullName(p)} – ${r.startDate} – ${r.endDate}${reason ? ` – ${reason}` : ""}`,
    });
    return { ok: true as const };
  });
}

/**
 * Cancel a leave (SPEC §6.10).
 * - The employee: a request still waiting is withdrawn at once; an approved
 *   leave can only be cancelled for the days not taken yet, and the
 *   cancellation goes through the same approvals.
 * - HR: cancels at once, fully or from a date, with a mandatory reason.
 */
export async function cancelLeave(actor: LeaveActor, requestId: string, raw: { reason?: string; cancelFrom?: string }, today = todayIso()): Promise<Result<{ pending: boolean }>> {
  const reason = (raw.reason ?? "").trim().slice(0, 500);
  const from = (raw.cancelFrom ?? "").trim();
  if (from && !dateField().safeParse(from).success) return { ok: false, fieldErrors: { cancelFrom: ["Dată invalidă."] } };
  return withContext({ companyId: actor.companyId }, async (tx): Promise<Result<{ pending: boolean }>> => {
    const r = await lockRequest(tx, requestId);
    if (!r || !(await canSee(tx, actor, r))) throw new AccessError();
    if (r.status === "rejected" || r.status === "cancelled") return { ok: false as const, fieldErrors: { _form: ["Cererea este deja închisă."] } };
    const own = r.personId === actor.personId;
    const [p] = await tx.select().from(person).where(eq(person.id, r.personId));
    const audit = (action: string, summary: string) =>
      recordAudit(tx, actor.audit, { companyId: actor.companyId, action, entityType: "leave_request", entityId: r.id, summary: `${fullName(p)} – ${summary}` });

    if (actor.isHr && !own) {
      if (!reason) return { ok: false as const, fieldErrors: { reason: ["Motivul anulării este obligatoriu."] } };
      if (from && (from < r.startDate || from > r.endDate)) return { ok: false as const, fieldErrors: { cancelFrom: ["Data trebuie să fie în perioada concediului."] } };
      await applyCancellation(tx, r, from || r.startDate);
      await tx
        .update(leaveRequest)
        .set({ cancelFrom: from || r.startDate, cancelReason: reason })
        .where(eq(leaveRequest.id, r.id));
      await logEvent(tx, actor, r.id, "hr_cancelled", reason);
      await audit("leave.hr_cancelled", `anulat${from && from > r.startDate ? ` de la ${from}` : ""}: ${reason}`);
      return { ok: true as const, pending: false };
    }
    if (!own) throw new AccessError();
    if (r.status !== "approved") {
      await tx
        .update(leaveRequest)
        .set({ status: "cancelled", cancelReason: reason || null, updatedAt: new Date() })
        .where(eq(leaveRequest.id, r.id));
      await logEvent(tx, actor, r.id, "withdrawn", reason);
      await audit("leave.withdrawn", "cerere retrasă");
      return { ok: true as const, pending: false };
    }
    if (r.cancelStatus) return { ok: false as const, fieldErrors: { _form: ["Există deja o cerere de anulare în așteptare."] } };
    const earliest = earliestCancelFrom(r, today);
    if (!earliest) return { ok: false as const, fieldErrors: { _form: ["Concediul s-a încheiat; nu mai poate fi anulat."] } };
    const cancelFrom = from || earliest;
    if (cancelFrom < earliest || cancelFrom > r.endDate)
      return {
        ok: false as const,
        fieldErrors: { cancelFrom: [`Se pot anula doar zilele neefectuate: de la ${earliest.split("-").reverse().join(".")} la ${r.endDate.split("-").reverse().join(".")}.`] },
      };
    const c = await loadContract(tx, r.contractId);
    await tx
      .update(leaveRequest)
      .set({ cancelFrom, cancelStatus: firstStatus(c?.managerPersonId ?? null, r.personId), cancelReason: reason || null, updatedAt: new Date() })
      .where(eq(leaveRequest.id, r.id));
    await logEvent(tx, actor, r.id, "cancel_requested", reason);
    await audit("leave.cancel_requested", `cerere de anulare de la ${cancelFrom}`);
    return { ok: true as const, pending: true };
  });
}

/** HR records that the original medical certificate was handed in. */
export async function markSickOriginal(actor: LeaveActor, requestId: string, receivedOn: string): Promise<Result> {
  if (!actor.isHr) throw new AccessError();
  if (!dateField().safeParse(receivedOn).success) return { ok: false, fieldErrors: { receivedOn: ["Dată invalidă."] } };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const r = await lockRequest(tx, requestId);
    if (!r) throw new AccessError();
    if (!r.sickSeries) return { ok: false as const, fieldErrors: { _form: ["Cererea nu este un concediu medical."] } };
    await tx.update(leaveRequest).set({ sickOriginalReceivedOn: receivedOn, updatedAt: new Date() }).where(eq(leaveRequest.id, r.id));
    await logEvent(tx, actor, r.id, "original_received", receivedOn.split("-").reverse().join("."));
    const [p] = await tx.select().from(person).where(eq(person.id, r.personId));
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "leave.original_received",
      entityType: "leave_request",
      entityId: r.id,
      summary: `${fullName(p)} – CM ${r.sickSeries} ${r.sickNumber}`,
    });
    return { ok: true as const };
  });
}

// ---------------------------------------------------------------- reading

const requestColumns = {
  id: leaveRequest.id,
  contractId: leaveRequest.contractId,
  personId: leaveRequest.personId,
  leaveTypeId: leaveRequest.leaveTypeId,
  startDate: leaveRequest.startDate,
  endDate: leaveRequest.endDate,
  days: leaveRequest.days,
  status: leaveRequest.status,
  eventRelation: leaveRequest.eventRelation,
  eventDate: leaveRequest.eventDate,
  note: leaveRequest.note,
  documentId: leaveRequest.documentId,
  sickSeries: leaveRequest.sickSeries,
  sickNumber: leaveRequest.sickNumber,
  sickCode: leaveRequest.sickCode,
  sickOriginalReceivedOn: leaveRequest.sickOriginalReceivedOn,
  cancelFrom: leaveRequest.cancelFrom,
  cancelStatus: leaveRequest.cancelStatus,
  cancelReason: leaveRequest.cancelReason,
  originalEndDate: leaveRequest.originalEndDate,
  createdByName: leaveRequest.createdByName,
  createdAt: leaveRequest.createdAt,
  typeName: leaveType.name,
  typeCode: leaveType.code,
  typeKey: leaveType.key,
  typeKind: leaveType.kind,
  typeTemplate: leaveType.templateCode,
  lastName: person.lastName,
  firstName: person.firstName,
  employeeNo: contract.employeeNo,
  jobTitle: contract.jobTitle,
};

function requestQuery(tx: Tx) {
  return tx
    .select(requestColumns)
    .from(leaveRequest)
    .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
    .innerJoin(person, eq(person.id, leaveRequest.personId))
    .innerJoin(contract, eq(contract.id, leaveRequest.contractId))
    .$dynamic();
}

export type LeaveRequestItem = Awaited<ReturnType<typeof requestQuery>>[number];

export type LeaveListFilter = { view?: "pending" | "all" | "approved" | "sick"; year?: number; personId?: string; q?: string };

/** HR list of requests. */
export async function listLeaveRequests(actor: LeaveActor, filter: LeaveListFilter = {}) {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const conds = [];
    if (filter.view === "pending") conds.push(or(inArray(leaveRequest.status, ["pending_manager", "pending_hr"]), isNotNull(leaveRequest.cancelStatus)));
    if (filter.view === "approved") conds.push(eq(leaveRequest.status, "approved"));
    if (filter.view === "sick") conds.push(isNotNull(leaveRequest.sickSeries), eq(leaveRequest.status, "approved"));
    if (filter.year) conds.push(lte(leaveRequest.startDate, `${filter.year}-12-31`), gte(leaveRequest.endDate, `${filter.year}-01-01`));
    if (filter.personId) conds.push(eq(leaveRequest.personId, filter.personId));
    const rows = await requestQuery(tx)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(leaveRequest.startDate))
      .limit(500);
    const q = filter.q?.trim().toLocaleLowerCase("ro");
    return q ? rows.filter((r) => `${r.lastName} ${r.firstName} ${r.employeeNo}`.toLocaleLowerCase("ro").includes(q)) : rows;
  });
}

/** Requests of one person (the employee's own list, or HR on the profile). */
export async function personRequests(actor: LeaveActor, personId: string) {
  if (!actor.isHr && actor.personId !== personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, (tx) => requestQuery(tx).where(eq(leaveRequest.personId, personId)).orderBy(desc(leaveRequest.startDate)));
}

/** Requests waiting for this manager (requests and cancellations at the manager step). */
export async function pendingForManager(actor: LeaveActor) {
  if (!actor.personId) return [];
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const edges = await managerEdges(tx);
    const rows = await requestQuery(tx)
      .where(or(eq(leaveRequest.status, "pending_manager"), eq(leaveRequest.cancelStatus, "pending_manager")))
      .orderBy(asc(leaveRequest.startDate));
    const managerOf = new Map((await tx.select({ id: contract.id, m: contract.managerPersonId }).from(contract)).map((c) => [c.id, c.m]));
    return rows.filter((r) => approversFor(managerOf.get(r.contractId) ?? null, r.personId, edges).has(actor.personId!));
  });
}

/** One request with its history, if `actor` may see it. */
export async function getLeaveRequest(actor: LeaveActor, requestId: string, today = todayIso()) {
  if (!/^[0-9a-f-]{36}$/.test(requestId)) return null;
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [r] = await tx.select().from(leaveRequest).where(eq(leaveRequest.id, requestId));
    if (!r || !(await canSee(tx, actor, r))) return null;
    const [item] = await requestQuery(tx).where(eq(leaveRequest.id, requestId));
    const events = await tx.select().from(leaveRequestEvent).where(eq(leaveRequestEvent.requestId, requestId)).orderBy(asc(leaveRequestEvent.createdAt));
    const step = r.cancelStatus ?? (r.status === "pending_manager" || r.status === "pending_hr" ? r.status : null);
    const own = r.personId === actor.personId;
    const canDecide = !own && !!step && ((step === "pending_manager" && (await isApproverOf(tx, actor, r))) || actor.isHr);
    const setting = await ensureLeaveSetup(tx, actor.companyId);
    return {
      request: item,
      events,
      step,
      canDecide,
      canCancel:
        (own && (r.status === "pending_manager" || r.status === "pending_hr" || (r.status === "approved" && !r.cancelStatus && earliestCancelFrom(r, today) !== null))) ||
        (actor.isHr && !own && OPEN_STATUSES.includes(r.status as (typeof OPEN_STATUSES)[number])),
      earliestCancel: r.status === "approved" ? earliestCancelFrom(r, today) : r.startDate,
      originalDue: r.sickSeries ? sickOriginalDue(r.endDate, setting.sickOriginalDay) : null,
    };
  });
}

/**
 * What a manager sees before deciding (SPEC §6.10): the balance after approval
 * and who else from the same team is away in that period.
 */
export async function decisionContext(actor: LeaveActor, requestId: string, today = todayIso()) {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [r] = await tx.select().from(leaveRequest).where(eq(leaveRequest.id, requestId));
    if (!r || !(await canSee(tx, actor, r))) return null;
    const [t] = await tx.select().from(leaveType).where(eq(leaveType.id, r.leaveTypeId));
    const c = (await loadContract(tx, r.contractId))!;
    let balanceAfter: number | null = null;
    if (t.kind === "annual") {
      const setting = await ensureLeaveSetup(tx, actor.companyId);
      const b = await annualBalanceIn(tx, c, Number(r.startDate.slice(0, 4)), today, { rounding: setting.rounding, carryoverMonths: setting.carryoverMonths, isHoliday: await holidayCheckFor(tx) });
      // Pending days already include this request; after approval they become planned.
      balanceAfter = r.status === "approved" ? b.availableToday : b.availableToday - r.days;
    }
    const colleagues = await tx
      .select({ personId: contract.personId })
      .from(contract)
      .where(
        and(
          ne(contract.status, "terminated"),
          c.managerPersonId ? eq(contract.managerPersonId, c.managerPersonId) : c.departmentId ? eq(contract.departmentId, c.departmentId) : eq(contract.id, c.id),
        ),
      );
    const ids = [...new Set(colleagues.map((x) => x.personId))].filter((id) => id !== r.personId);
    const away = ids.length
      ? await requestQuery(tx)
          .where(and(inArray(leaveRequest.personId, ids), inArray(leaveRequest.status, [...OPEN_STATUSES]), lte(leaveRequest.startDate, r.endDate), gte(leaveRequest.endDate, r.startDate)))
          .orderBy(asc(leaveRequest.startDate))
      : [];
    return {
      balanceAfter,
      away: away.map((a) => ({
        name: `${a.lastName} ${a.firstName}`,
        startDate: a.startDate,
        endDate: a.endDate,
        status: a.status,
        typeName: actor.isHr ? a.typeName : a.typeKey === "cm" ? "Absent" : a.typeName,
      })),
    };
  });
}

/** Approved and pending leaves overlapping [from, to] for the given people (team calendar). */
export async function absences(actor: LeaveActor, personIds: string[] | "all", from: IsoDate, to: IsoDate) {
  if (personIds === "all" && !actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    if (personIds !== "all" && !actor.isHr) {
      const allowed = actor.personId ? await subordinateIds(tx, actor.personId) : new Set<string>();
      if (actor.personId) allowed.add(actor.personId);
      personIds = personIds.filter((id) => allowed.has(id));
    }
    if (personIds !== "all" && !personIds.length) return [];
    const conds = [inArray(leaveRequest.status, [...OPEN_STATUSES]), lte(leaveRequest.startDate, to), gte(leaveRequest.endDate, from)];
    if (personIds !== "all") conds.push(inArray(leaveRequest.personId, personIds));
    const rows = await requestQuery(tx)
      .where(and(...conds))
      .orderBy(asc(person.lastName), asc(leaveRequest.startDate));
    // Medical details are sensitive: managers only see that the person is absent.
    return rows.map((r) => (actor.isHr ? r : { ...r, typeName: r.typeKey === "cm" ? "Absent (medical)" : r.typeName, sickSeries: null, sickNumber: null, sickCode: null, note: null }));
  });
}

/** Approved medical leaves whose original certificate has not been handed in (SPEC §6.10). */
export async function missingSickOriginals(actor: LeaveActor, today = todayIso()) {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const setting = await ensureLeaveSetup(tx, actor.companyId);
    const rows = await requestQuery(tx)
      .where(and(isNotNull(leaveRequest.sickSeries), isNull(leaveRequest.sickOriginalReceivedOn), inArray(leaveRequest.status, ["approved", "pending_hr", "pending_manager"])))
      .orderBy(asc(leaveRequest.endDate));
    return rows.map((r) => {
      const due = sickOriginalDue(r.endDate, setting.sickOriginalDay);
      return { ...r, due, late: today > due };
    });
  });
}

/** Counts for the HR dashboard and menu badges. */
export async function leaveCounts(actor: LeaveActor, today = todayIso()) {
  if (!actor.isHr) return { pending: 0, missingOriginals: 0, lateOriginals: 0, openCorrections: 0 };
  const pending = await listLeaveRequests(actor, { view: "pending" });
  const originals = await missingSickOriginals(actor, today);
  const corrections = await withContext({ companyId: actor.companyId }, (tx) => tx.select({ id: correctionRequest.id }).from(correctionRequest).where(eq(correctionRequest.status, "open")));
  return {
    pending: pending.filter((r) => r.status === "pending_hr" || r.cancelStatus === "pending_hr").length,
    missingOriginals: originals.length,
    lateOriginals: originals.filter((o) => o.late).length,
    openCorrections: corrections.length,
  };
}

// ---------------------------------------------------------------- the manager's team

/** Visibility rules: the company rule and the exceptions per manager. */
export async function getManagerVisibility(companyId: string) {
  return withContext({ companyId }, async (tx) => {
    const rows = await tx.select().from(managerVisibility);
    const managers = await tx
      .selectDistinct({ id: person.id, lastName: person.lastName, firstName: person.firstName })
      .from(contract)
      .innerJoin(person, eq(person.id, contract.managerPersonId))
      .where(ne(contract.status, "terminated"))
      .orderBy(asc(person.lastName), asc(person.firstName));
    return { companyRule: rows.find((r) => r.managerPersonId === null)?.fields ?? {}, exceptions: rows.filter((r) => r.managerPersonId !== null), managers };
  });
}

/** Saves the company rule (managerPersonId null) or one manager's exception. */
export async function setManagerVisibility(actor: AuditActor, companyId: string, managerPersonId: string | null, raw: Record<string, unknown>, remove = false): Promise<Result> {
  return withContext({ companyId }, async (tx) => {
    if (managerPersonId) {
      const [p] = await tx.select({ id: person.id }).from(person).where(eq(person.id, managerPersonId));
      if (!p) return { ok: false as const, fieldErrors: { managerPersonId: ["Alegeți managerul."] } };
    }
    const where = and(eq(managerVisibility.companyId, companyId), managerPersonId ? eq(managerVisibility.managerPersonId, managerPersonId) : isNull(managerVisibility.managerPersonId));
    if (remove && managerPersonId) {
      await tx.delete(managerVisibility).where(where);
    } else {
      const fields: Record<string, boolean> = {};
      for (const f of SENSITIVE_FIELDS) fields[f.key] = raw[`f_${f.key}`] === "on";
      const [existing] = await tx.select().from(managerVisibility).where(where);
      if (existing) await tx.update(managerVisibility).set({ fields, updatedByName: actor.name, updatedAt: new Date() }).where(eq(managerVisibility.id, existing.id));
      else await tx.insert(managerVisibility).values({ companyId, managerPersonId, fields, updatedByName: actor.name });
    }
    await recordAudit(tx, actor, {
      companyId,
      action: "leave.manager_visibility",
      entityType: "manager_visibility",
      entityId: managerPersonId,
      summary: managerPersonId ? (remove ? "Excepție de vizibilitate ștearsă" : "Excepție de vizibilitate pentru un manager") : "Regula de vizibilitate pentru manageri",
    });
    return { ok: true as const };
  });
}

/**
 * The manager's people (all levels below them) with only the fields a manager
 * may see; sensitive ones only if HR allowed them (SPEC §2.3).
 */
export async function teamMembers(actor: LeaveActor, today = todayIso()) {
  if (!actor.personId) return { members: [], allowed: new Set<string>() };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const ids = [...(await subordinateIds(tx, actor.personId!))];
    const rules = await tx.select().from(managerVisibility);
    const allowed = allowedSensitive(rules.find((r) => r.managerPersonId === null)?.fields, rules.find((r) => r.managerPersonId === actor.personId)?.fields);
    if (!ids.length) return { members: [], allowed };
    const rows = await tx
      .select({ p: person, c: contract, departmentName: department.name })
      .from(contract)
      .innerJoin(person, eq(person.id, contract.personId))
      .leftJoin(department, eq(department.id, contract.departmentId))
      .where(and(inArray(contract.personId, ids), ne(contract.status, "terminated")))
      .orderBy(asc(person.lastName), asc(person.firstName));
    const managerNames = new Map((await tx.select({ id: person.id, lastName: person.lastName, firstName: person.firstName }).from(person)).map((m) => [m.id, fullName(m)]));
    const away = await tx
      .select({ personId: leaveRequest.personId, endDate: leaveRequest.endDate, key: leaveType.key, name: leaveType.name })
      .from(leaveRequest)
      .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
      .where(and(inArray(leaveRequest.personId, ids), eq(leaveRequest.status, "approved"), lte(leaveRequest.startDate, today), gte(leaveRequest.endDate, today)));
    const members = rows.map(({ p, c, departmentName }) => {
      const a = away.find((x) => x.personId === p.id);
      return {
        personId: p.id,
        contractId: c.id,
        name: fullName(p),
        employeeNo: c.employeeNo,
        jobTitle: c.jobTitle,
        departmentName,
        status: c.status,
        startDate: c.startDate,
        endDate: c.durationType === "fixed" ? c.endDate : null,
        probationEndDate: c.probationEndDate,
        direct: c.managerPersonId === actor.personId,
        managerName: c.managerPersonId ? (managerNames.get(c.managerPersonId) ?? null) : null,
        workEmail: p.workEmail,
        workPhone: p.workPhone,
        awayUntil: a ? { endDate: a.endDate, label: a.key === "cm" && !allowed.has("medical") ? "Absent" : a.name } : null,
        sensitive: {
          cnp: allowed.has("cnp") ? p.cnp : undefined,
          birthDate: allowed.has("birthDate") ? p.birthDate : undefined,
          address: allowed.has("address") ? p.domicileAddress : undefined,
          maritalStatus: allowed.has("maritalStatus") ? p.maritalStatus : undefined,
          identity: allowed.has("identity") ? [p.idSeries, p.idNumber].filter(Boolean).join(" ") || null : undefined,
          salary: allowed.has("salary") ? c.baseSalary : undefined,
          iban: allowed.has("iban") ? p.iban : undefined,
        },
      };
    });
    return { members, allowed };
  });
}

/** Alerts for the manager: probation and fixed-term contracts ending soon, requests to decide. */
export async function teamAlerts(actor: LeaveActor, today = todayIso(), horizonDays = 45) {
  const { members } = await teamMembers(actor, today);
  const until = addDays(today, horizonDays);
  const alerts: { kind: "probation" | "contract_end"; date: string; name: string; personId: string; text: string }[] = [];
  for (const m of members) {
    if (m.probationEndDate && m.probationEndDate >= today && m.probationEndDate <= until)
      alerts.push({ kind: "probation", date: m.probationEndDate, name: m.name, personId: m.personId, text: "Se încheie perioada de probă" });
    if (m.endDate && m.endDate >= today && m.endDate <= until)
      alerts.push({ kind: "contract_end", date: m.endDate, name: m.name, personId: m.personId, text: "Expiră contractul pe durată determinată" });
  }
  return alerts.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------- colleagues

/** Company directory for employees: work contact data only, and who is away today. */
export async function colleagues(actor: LeaveActor, today = todayIso()) {
  if (!actor.personId && !actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const rows = await tx
      .select({
        id: person.id,
        lastName: person.lastName,
        firstName: person.firstName,
        workEmail: person.workEmail,
        workPhone: person.workPhone,
        jobTitle: contract.jobTitle,
        departmentName: department.name,
      })
      .from(contract)
      .innerJoin(person, eq(person.id, contract.personId))
      .leftJoin(department, eq(department.id, contract.departmentId))
      .where(ne(contract.status, "terminated"))
      .orderBy(asc(person.lastName), asc(person.firstName));
    const away = new Map(
      (
        await tx
          .select({ personId: leaveRequest.personId, endDate: leaveRequest.endDate })
          .from(leaveRequest)
          .where(and(eq(leaveRequest.status, "approved"), lte(leaveRequest.startDate, today), gte(leaveRequest.endDate, today)))
      ).map((a) => [a.personId, a.endDate]),
    );
    const seen = new Set<string>();
    return rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true))).map((r) => ({ ...r, awayUntil: away.get(r.id) ?? null }));
  });
}

// ---------------------------------------------------------------- correction requests

export async function createCorrection(actor: LeaveActor, message: string): Promise<Result> {
  if (!actor.personId) throw new AccessError();
  const text = message.trim();
  if (text.length < 5) return { ok: false, fieldErrors: { message: ["Descrieți ce trebuie corectat."] } };
  if (text.length > 2000) return { ok: false, fieldErrors: { message: ["Maximum 2000 de caractere."] } };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [row] = await tx
      .insert(correctionRequest)
      .values({ companyId: actor.companyId, personId: actor.personId!, message: text, createdByUserId: actor.audit.userId })
      .returning({ id: correctionRequest.id });
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "correction.requested", entityType: "correction_request", entityId: row.id, summary: "Cerere de corectare a datelor" });
    return { ok: true as const };
  });
}

export async function listCorrections(actor: LeaveActor, opts: { personId?: string; open?: boolean } = {}) {
  if (!actor.isHr && (!actor.personId || opts.personId !== actor.personId)) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const conds = [];
    if (opts.personId) conds.push(eq(correctionRequest.personId, opts.personId));
    if (opts.open) conds.push(eq(correctionRequest.status, "open"));
    return tx
      .select({
        id: correctionRequest.id,
        personId: correctionRequest.personId,
        message: correctionRequest.message,
        status: correctionRequest.status,
        response: correctionRequest.response,
        createdAt: correctionRequest.createdAt,
        resolvedByName: correctionRequest.resolvedByName,
        resolvedAt: correctionRequest.resolvedAt,
        lastName: person.lastName,
        firstName: person.firstName,
      })
      .from(correctionRequest)
      .innerJoin(person, eq(person.id, correctionRequest.personId))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(correctionRequest.createdAt));
  });
}

export async function resolveCorrection(actor: LeaveActor, id: string, status: "resolved" | "rejected", response: string): Promise<Result> {
  if (!actor.isHr) throw new AccessError();
  const text = response.trim().slice(0, 2000);
  if (status === "rejected" && !text) return { ok: false, fieldErrors: { response: ["Explicați de ce nu se poate face corectarea."] } };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [row] = await tx
      .update(correctionRequest)
      .set({ status, response: text || null, resolvedByName: actor.audit.name, resolvedAt: new Date() })
      .where(and(eq(correctionRequest.id, id), eq(correctionRequest.status, "open")))
      .returning({ id: correctionRequest.id });
    if (!row) return { ok: false as const, fieldErrors: { _form: ["Cererea nu mai este deschisă."] } };
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: `correction.${status}`,
      entityType: "correction_request",
      entityId: id,
      summary: status === "resolved" ? "Corectare efectuată" : "Corectare respinsă",
    });
    return { ok: true as const };
  });
}

// ---------------------------------------------------------------- request form

/**
 * What the request form needs: the person's contracts still in force with their
 * annual balance, the active leave types and the company's holiday changes (so
 * the browser can count the days while the person types; the server counts again).
 */
export async function requestFormData(companyId: string, personId: string, today = todayIso()) {
  return withContext({ companyId }, async (tx) => {
    const setting = await ensureLeaveSetup(tx, companyId);
    const isHoliday = await holidayCheckFor(tx);
    const types = await tx.select().from(leaveType).where(eq(leaveType.isActive, true)).orderBy(asc(leaveType.sortOrder));
    const contracts = await tx
      .select()
      .from(contract)
      .where(and(eq(contract.personId, personId), ne(contract.status, "terminated")))
      .orderBy(asc(contract.startDate));
    const year = Number(today.slice(0, 4));
    const withBalances = [];
    for (const c of contracts) {
      const years: Record<number, { availableToday: number; remainingYear: number; pending: number }> = {};
      for (const y of [year, year + 1]) {
        const b = await annualBalanceIn(tx, c, y, today, { rounding: setting.rounding, carryoverMonths: setting.carryoverMonths, isHoliday });
        years[y] = { availableToday: y === year ? b.availableToday : b.remainingYear, remainingYear: b.remainingYear, pending: b.pending };
      }
      withBalances.push({ id: c.id, label: `Marca ${c.employeeNo} · ${c.jobTitle}`, startDate: c.startDate, years });
    }
    const overrides = await tx.select({ date: holidayOverrideTable.date, kind: holidayOverrideTable.kind, name: holidayOverrideTable.name }).from(holidayOverrideTable);
    return {
      contracts: withBalances,
      types: types.map((t) => ({
        id: t.id,
        key: t.key,
        name: t.name,
        kind: t.kind,
        unit: t.unit,
        eventDays: t.eventDays,
        documentRequired: t.documentRequired,
        documentLabel: t.documentLabel,
        relation: relationOf(t),
      })),
      overrides,
    };
  });
}
