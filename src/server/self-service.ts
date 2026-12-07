import "server-only";
import { and, asc, count, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { withContext } from "@/db/context";
import { company, companyUserRole, contract, correctionRequest, department, dependent, documentCategory, documentRequest, employeeDocument, generatedDocument, leaveRequest, leaveType, payrollFile, payrollMonth, payrollStatement, payrollStatementLine, person, user } from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { sendInvitation } from "@/lib/invitations";
import { fullName } from "@/lib/personnel-labels";
import { errorsOf, type Result } from "./personnel";
import { AccessError, type LeaveActor } from "./leave";

// The employee's own account (SPEC §2.4, §6.9): HR opens an account linked to
// the person record; the employee sees only their own data and signed documents.

const accountInput = z.object({ email: z.email("Adresa de email este invalidă.").trim().toLowerCase().max(200) });

/** HR creates (or links) the employee's account and sends the invitation. */
export async function createEmployeeAccount(actor: AuditActor, companyId: string, personId: string, raw: Record<string, unknown>): Promise<Result<{ invitationUrl: string | null }>> {
  const parsed = accountInput.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error) };
  const email = parsed.data.email;
  const found = await withContext({ companyId }, async (tx) => {
    const [p] = await tx.select().from(person).where(eq(person.id, personId));
    const [c] = await tx.select({ name: company.name }).from(company).where(eq(company.id, companyId));
    return p && c ? { p, companyName: c.name } : null;
  });
  if (!found) return { ok: false, fieldErrors: { _form: ["Angajatul nu există."] } };
  if (found.p.userId) return { ok: false, fieldErrors: { _form: ["Angajatul are deja cont."] } };

  let [u] = await db.select().from(user).where(eq(user.email, email));
  if (u && (u.status === "blocked" || u.status === "deactivated")) return { ok: false, fieldErrors: { email: ["Contul cu acest email este blocat sau dezactivat."] } };
  if (!u) [u] = await db.insert(user).values({ id: crypto.randomUUID(), name: fullName(found.p), email, status: "invited" }).returning();

  const linked = await withContext({ companyId }, async (tx) => {
    const [other] = await tx.select({ id: person.id }).from(person).where(and(eq(person.userId, u.id), ne(person.id, personId)));
    if (other) return false;
    await tx.update(person).set({ userId: u.id, updatedAt: new Date() }).where(eq(person.id, personId));
    const [{ n }] = await tx
      .select({ n: count() })
      .from(companyUserRole)
      .where(and(eq(companyUserRole.companyId, companyId), eq(companyUserRole.userId, u.id), eq(companyUserRole.role, "employee")));
    if (n === 0) await tx.insert(companyUserRole).values({ companyId, userId: u.id, role: "employee" });
    await recordAudit(tx, actor, {
      companyId,
      action: "user.employee_account",
      entityType: "person",
      entityId: personId,
      summary: `Cont de angajat: ${fullName(found.p)} (${email})`,
      changes: { role: { old: null, new: "employee" } },
    });
    return true;
  });
  if (!linked) return { ok: false, fieldErrors: { email: ["Acest email este deja folosit de alt angajat al firmei."] } };
  const invitationUrl = u.status === "invited" ? await sendInvitation({ userId: u.id, invitedBy: actor.userId, companyName: found.companyName, roleLabel: "Angajat" }) : null;
  return { ok: true, invitationUrl };
}

/** Account state shown on the profile. */
export async function employeeAccount(companyId: string, personId: string) {
  const p = await withContext({ companyId }, async (tx) => (await tx.select({ userId: person.userId }).from(person).where(eq(person.id, personId)))[0]);
  if (!p?.userId) return null;
  const [u] = await db.select({ id: user.id, email: user.email, status: user.status }).from(user).where(eq(user.id, p.userId));
  return u ?? null;
}

/** Re-sends the invitation of an account that was not activated yet. */
export async function resendEmployeeInvitation(actor: AuditActor, companyId: string, personId: string) {
  const acc = await employeeAccount(companyId, personId);
  if (!acc || acc.status !== "invited") return null;
  const [c] = await withContext({ companyId }, (tx) => tx.select({ name: company.name }).from(company).where(eq(company.id, companyId)));
  return sendInvitation({ userId: acc.id, invitedBy: actor.userId, companyName: c.name, roleLabel: "Angajat" });
}

/** The employee's own record: person, contracts (with department and manager), dependents. */
export async function myProfile(actor: LeaveActor) {
  if (!actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [p] = await tx.select().from(person).where(eq(person.id, actor.personId!));
    const contracts = await tx
      .select({ c: contract, departmentName: department.name })
      .from(contract)
      .leftJoin(department, eq(department.id, contract.departmentId))
      .where(eq(contract.personId, actor.personId!))
      .orderBy(asc(contract.startDate));
    const managerIds = [...new Set(contracts.map((c) => c.c.managerPersonId).filter(Boolean))] as string[];
    const managers = managerIds.length ? await tx.select({ id: person.id, lastName: person.lastName, firstName: person.firstName }).from(person).where(inArray(person.id, managerIds)) : [];
    const dependents = await tx.select().from(dependent).where(eq(dependent.personId, actor.personId!)).orderBy(asc(dependent.fromDate));
    return { person: p, contracts, managers, dependents };
  });
}

/** Signed documents only (SPEC §6.9): the scanned signed copies of generated documents. */
export async function mySignedDocuments(actor: LeaveActor) {
  if (!actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, (tx) =>
    tx
      .select({ id: generatedDocument.id, title: generatedDocument.title, signedAt: generatedDocument.signedAt, documentId: employeeDocument.id, fileName: employeeDocument.fileName, mimeType: employeeDocument.mimeType })
      .from(generatedDocument)
      .innerJoin(employeeDocument, eq(employeeDocument.id, generatedDocument.signedDocumentId))
      .where(and(eq(generatedDocument.personId, actor.personId!), eq(generatedDocument.status, "signed")))
      .orderBy(desc(generatedDocument.signedAt)),
  );
}

/**
 * Whether the employee may download this stored file: a signed copy of one of
 * their documents, or a supporting document of one of their leave requests.
 */
export async function employeeMayRead(actor: LeaveActor, documentId: string): Promise<boolean> {
  if (!actor.personId) return false;
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [signed] = await tx
      .select({ id: generatedDocument.id })
      .from(generatedDocument)
      .where(and(eq(generatedDocument.signedDocumentId, documentId), eq(generatedDocument.personId, actor.personId!), eq(generatedDocument.status, "signed")));
    if (signed) return true;
    const [leave] = await tx
      .select({ id: leaveRequest.id })
      .from(leaveRequest)
      .where(and(eq(leaveRequest.documentId, documentId), eq(leaveRequest.personId, actor.personId!)));
    if (leave) return true;
    // Payslips and provider documents published to the employee, final certificates of their requests.
    const [paid] = await tx
      .select({ id: payrollFile.id })
      .from(payrollFile)
      .innerJoin(contract, eq(contract.id, payrollFile.contractId))
      .where(and(eq(payrollFile.documentId, documentId), eq(payrollFile.status, "published"), eq(contract.personId, actor.personId!)));
    if (paid) return true;
    const [req] = await tx
      .select({ id: documentRequest.id })
      .from(documentRequest)
      .where(and(eq(documentRequest.finalDocumentId, documentId), eq(documentRequest.personId, actor.personId!), eq(documentRequest.status, "done")));
    return Boolean(req);
  });
}

/** GDPR export (art. 15, 20): everything the platform keeps about the person, as JSON. */
export async function exportMyData(actor: LeaveActor) {
  if (!actor.personId) throw new AccessError();
  const personId = actor.personId;
  const data = await withContext({ companyId: actor.companyId }, async (tx) => {
    const [p] = await tx.select().from(person).where(eq(person.id, personId));
    const contracts = await tx.select().from(contract).where(eq(contract.personId, personId));
    const dependents = await tx.select().from(dependent).where(eq(dependent.personId, personId));
    const leave = await tx
      .select({ type: leaveType.name, startDate: leaveRequest.startDate, endDate: leaveRequest.endDate, days: leaveRequest.days, status: leaveRequest.status, note: leaveRequest.note, createdAt: leaveRequest.createdAt })
      .from(leaveRequest)
      .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
      .where(eq(leaveRequest.personId, personId));
    const documents = await tx
      .select({ title: employeeDocument.title, category: documentCategory.name, fileName: employeeDocument.fileName, createdAt: employeeDocument.createdAt })
      .from(employeeDocument)
      .innerJoin(documentCategory, eq(documentCategory.id, employeeDocument.categoryId))
      .where(eq(employeeDocument.personId, personId));
    const generated = await tx.select({ title: generatedDocument.title, status: generatedDocument.status, createdAt: generatedDocument.createdAt }).from(generatedDocument).where(eq(generatedDocument.personId, personId));
    const corrections = await tx.select({ message: correctionRequest.message, status: correctionRequest.status, response: correctionRequest.response, createdAt: correctionRequest.createdAt }).from(correctionRequest).where(eq(correctionRequest.personId, personId));
    const documentRequests = await tx
      .select({ purpose: documentRequest.purpose, status: documentRequest.status, registerNo: documentRequest.registerNo, createdAt: documentRequest.createdAt })
      .from(documentRequest)
      .where(eq(documentRequest.personId, personId));
    const payroll = contracts.length
      ? await tx
          .select({ month: payrollMonth.month, employeeNo: payrollStatementLine.employeeNo, gross: payrollStatementLine.gross, net: payrollStatementLine.net, payable: payrollStatementLine.payable })
          .from(payrollStatementLine)
          .innerJoin(payrollStatement, eq(payrollStatement.id, payrollStatementLine.statementId))
          .innerJoin(payrollMonth, eq(payrollMonth.id, payrollStatement.payrollMonthId))
          .where(and(inArray(payrollStatementLine.contractId, contracts.map((c) => c.id)), eq(payrollStatement.isCurrent, true), eq(payrollMonth.status, "approved")))
      : [];
    const personData = omit(p, ["userId", "companyId"]);
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "gdpr.export", entityType: "person", entityId: personId, summary: "Export date personale" });
    return {
      exportedAt: new Date().toISOString(),
      person: personData,
      contracts: contracts.map((c) => omit(c, ["companyId"])),
      dependents: dependents.map((d) => omit(d, ["companyId"])),
      leave,
      documents,
      generatedDocuments: generated,
      correctionRequests: corrections,
      documentRequests,
      approvedPayrollStatements: payroll,
    };
  });
  return data;
}

/** A copy without internal keys (account and company links are not personal data of the employee). */
function omit<T extends object, K extends keyof T>(row: T, keys: K[]): Omit<T, K> {
  const copy = { ...row };
  for (const k of keys) delete copy[k];
  return copy;
}
