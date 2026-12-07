"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/payroll/forms";
import { isValidMonth } from "@/lib/timesheet";
import { auditActor, requireCompanyRole, requireProviderClient } from "@/lib/viewer";
import {
  acceptProviderDocument,
  addRequestMessage,
  cancelRequest,
  createRequest,
  createRequestType,
  finalizeRequest,
  providerUpload,
  rejectRequest,
  returnToProvider,
  updateRequestType,
  validateRequest,
  type RequestActorCtx,
} from "@/server/document-requests";
import { generateDocument } from "@/server/hr-documents";
import { AccessError } from "@/server/leave";
import { addPayrollMessage, assignPayrollFile, decideStatement, deletePayrollFile, publishPayrollFiles, uploadPayrollFiles, uploadStatement, type PayrollActor } from "@/server/payroll";

// Server actions of the payroll month and the document requests. The actor is
// always resolved from the session: HR of the active company, or a payroll
// provider user whose provider serves the company named in the call (checked
// again here – a bound company id from the browser is never trusted alone).

export type Scope = { kind: "hr" } | { kind: "provider"; companyId: string };

const denied: ActionState = { ok: false, message: "Nu aveți dreptul să faceți această operațiune." };
const done = (message: string): ActionState => ({ ok: true, message, nonce: Date.now() });
const fail = (message: string, issues?: string[]): ActionState => ({ ok: false, message, issues, nonce: Date.now() });

async function payrollActor(scope: Scope): Promise<PayrollActor> {
  if (scope.kind === "hr") {
    const v = await requireCompanyRole(["hr"]);
    return { audit: await auditActor(v), companyId: v.companyId, role: "hr" };
  }
  const v = await requireProviderClient(scope.companyId);
  return { audit: await auditActor(v), companyId: v.companyId, role: "provider" };
}

async function requestActor(scope: Scope | { kind: "employee" }): Promise<RequestActorCtx> {
  if (scope.kind === "employee") {
    const v = await requireCompanyRole(["employee"]);
    return { audit: await auditActor(v), companyId: v.companyId, role: "employee", personId: v.personId };
  }
  const a = await payrollActor(scope);
  return { audit: a.audit, companyId: a.companyId, role: a.role };
}

function refresh() {
  revalidatePath("/app", "layout");
  revalidatePath("/provider", "layout");
}

async function guard(fn: () => Promise<ActionState>): Promise<ActionState> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AccessError) return denied;
    throw err;
  }
}

// ---------------------------------------------------------------- payroll month

export async function uploadStatementAction(scope: Scope, month: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  if (!isValidMonth(month)) return denied;
  return guard(async () => {
    const res = await uploadStatement(await payrollActor(scope), month, fd.get("file") as File | null);
    if (!res.ok) return fail(res.message, res.issues.map((i) => (i.row ? `Rândul ${i.row}: ${i.message}` : i.message)));
    refresh();
    return done(res.differences ? `Statul a fost încărcat. HR vede ${res.differences} ${res.differences === 1 ? "diferență" : "diferențe"} înainte de aprobare.` : "Statul a fost încărcat, fără diferențe. Așteaptă aprobarea HR.");
  });
}

export async function decideStatementAction(month: string, decision: "approve" | "return", _p: ActionState, fd: FormData): Promise<ActionState> {
  if (!isValidMonth(month)) return denied;
  return guard(async () => {
    const res = await decideStatement(await payrollActor({ kind: "hr" }), month, decision, String(fd.get("message") ?? ""));
    if (!res.ok) return fail(res.message);
    refresh();
    return done(decision === "approve" ? "Statul a fost aprobat. Este final și se poate genera fișierul pentru bancă." : "Statul a fost returnat furnizorului, cu mesajul dumneavoastră.");
  });
}

export async function payrollMessageAction(scope: Scope, month: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  if (!isValidMonth(month)) return denied;
  return guard(async () => {
    const res = await addPayrollMessage(await payrollActor(scope), month, String(fd.get("body") ?? ""));
    if (!res.ok) return fail(res.message);
    refresh();
    return done("Mesajul a fost trimis.");
  });
}

export async function uploadFilesAction(scope: Scope, month: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  if (!isValidMonth(month)) return denied;
  return guard(async () => {
    const kind = fd.get("kind") === "document" ? "document" : "payslip";
    const files = fd.getAll("files").filter((f): f is File => f instanceof File);
    const res = await uploadPayrollFiles(await payrollActor(scope), month, kind, files, String(fd.get("title") ?? ""));
    if (!res.ok) return fail(res.message);
    refresh();
    const issues = [...res.unmatched.map((n) => `${n}: nu se potrivește cu nicio marcă (rămâne nepublicat)`), ...res.skipped.map((n) => `Ignorat: ${n}`)];
    return { ok: true, message: `${res.matched} ${res.matched === 1 ? "fișier potrivit" : "fișiere potrivite"}. Verificați lista și apăsați „Publică”.`, issues, nonce: Date.now() };
  });
}

export async function publishFilesAction(scope: Scope, month: string): Promise<void> {
  if (!isValidMonth(month)) return;
  try {
    await publishPayrollFiles(await payrollActor(scope), month);
  } catch (err) {
    if (!(err instanceof AccessError)) throw err;
  }
  refresh();
}

export async function assignFileAction(scope: Scope, fileId: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async () => {
    const res = await assignPayrollFile(await payrollActor(scope), fileId, String(fd.get("contractId") ?? ""));
    if (!res.ok) return fail(res.message);
    refresh();
    return done("Atribuit.");
  });
}

export async function deleteFileAction(scope: Scope, fileId: string): Promise<void> {
  try {
    await deletePayrollFile(await payrollActor(scope), fileId);
  } catch (err) {
    if (!(err instanceof AccessError)) throw err;
  }
  refresh();
}

// ---------------------------------------------------------------- document requests

export async function createRequestAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async () => {
    const res = await createRequest(await requestActor({ kind: "employee" }), Object.fromEntries(fd.entries()));
    if (!res.ok) return { ok: false, message: res.message ?? "Verificați câmpurile marcate.", fieldErrors: res.fieldErrors, values: Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>, nonce: Date.now() };
    refresh();
    return done("Solicitarea a fost trimisă la HR.");
  });
}

export async function cancelRequestAction(id: string): Promise<void> {
  try {
    await cancelRequest(await requestActor({ kind: "employee" }), id);
  } catch (err) {
    if (!(err instanceof AccessError)) throw err;
  }
  refresh();
}

type HrStep = "validate" | "accept";
export async function requestStepAction(id: string, step: HrStep): Promise<void> {
  try {
    const actor = await requestActor({ kind: "hr" });
    if (step === "validate") await validateRequest(actor, id);
    else await acceptProviderDocument(actor, id);
  } catch (err) {
    if (!(err instanceof AccessError)) throw err;
  }
  refresh();
}

export async function rejectRequestAction(id: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async () => {
    const res = await rejectRequest(await requestActor({ kind: "hr" }), id, String(fd.get("message") ?? ""));
    if (!res.ok) return fail(res.message);
    refresh();
    return done("Solicitarea a fost respinsă. Angajatul vede motivul.");
  });
}

export async function returnRequestAction(id: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async () => {
    const res = await returnToProvider(await requestActor({ kind: "hr" }), id, String(fd.get("message") ?? ""));
    if (!res.ok) return fail(res.message);
    refresh();
    return done("Documentul a fost returnat furnizorului.");
  });
}

export async function requestMessageAction(scope: Scope, id: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async () => {
    const res = await addRequestMessage(await requestActor(scope), id, String(fd.get("body") ?? ""));
    if (!res.ok) return fail(res.message);
    refresh();
    return done("Mesajul a fost adăugat.");
  });
}

export async function providerUploadAction(companyId: string, id: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async () => {
    const res = await providerUpload(await requestActor({ kind: "provider", companyId }), id, fd.get("file") as File | null);
    if (!res.ok) return fail(res.message);
    refresh();
    return done("Documentul a fost încărcat. HR îl verifică.");
  });
}

export async function generateCertificateAction(id: string, contractId: string, code: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async () => {
    const v = await requireCompanyRole(["hr"]);
    if (code !== "certificate_employee" && code !== "certificate_seniority" && code !== "certificate_contributions") return denied;
    const res = await generateDocument(await auditActor(v), v.companyId, {
      code,
      contractId,
      documentRequestId: id,
      manual: {},
      register: { kind: "certificates", number: Number(fd.get("registerNumber")), confirmDuplicate: fd.get("confirmDuplicate") === "on" },
    });
    if (!res.ok) return { ok: false, message: res.message, fieldErrors: res.fieldErrors, nonce: Date.now() };
    refresh();
    return done("Documentul a fost generat și înregistrat. Descărcați-l, semnați-l, ștampilați-l și încărcați scanul.");
  });
}

export async function finalizeRequestAction(id: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async () => {
    const res = await finalizeRequest(await requestActor({ kind: "hr" }), id, {
      file: fd.get("file") as File | null,
      registerNumber: String(fd.get("registerNumber") ?? ""),
      confirmDuplicate: fd.get("confirmDuplicate") === "on",
    });
    if (!res.ok) return fail(res.message ?? Object.values(res.fieldErrors).flat().join(" ") ?? "Verificați câmpurile.");
    refresh();
    return done("Solicitarea este finalizată: angajatul vede documentul în contul lui.");
  });
}

export async function createRequestTypeAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return guard(async () => {
    const v = await requireCompanyRole(["hr"]);
    const res = await createRequestType(await auditActor(v), v.companyId, Object.fromEntries(fd.entries()));
    if (!res.ok) return { ok: false, message: res.message ?? Object.values(res.fieldErrors).flat().join(" "), nonce: Date.now() };
    refresh();
    return done("Tipul a fost adăugat.");
  });
}

export async function updateRequestTypeAction(id: string, patch: { route?: string; isActive?: "on" | "off" }): Promise<void> {
  const v = await requireCompanyRole(["hr"]);
  await updateRequestType(await auditActor(v), v.companyId, id, patch);
  refresh();
}
