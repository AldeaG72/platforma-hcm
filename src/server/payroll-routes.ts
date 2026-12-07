import "server-only";
import { fileResponse } from "@/lib/route-auth";
import { isValidMonth } from "@/lib/timesheet";
import { providerFileOf } from "@/server/document-requests";
import { AccessError } from "@/server/leave";
import { bankFile, payrollPackage, readPayrollFile, statementTemplate, statementWorkbook, XLSX_MIME, type PayrollActor } from "@/server/payroll";

// Download handlers shared by the HR routes (/app/payroll/…) and the payroll
// provider routes (/provider/[companyId]/…). The actor is resolved by the route.

export type PayrollDownload = "package" | "template" | "statement" | "bank";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const messagePage = (message: string, status = 422) =>
  new Response(
    `<!doctype html><html lang="ro"><meta charset="utf-8"><title>Descărcare</title><body style="font-family:system-ui;padding:2rem;max-width:40rem"><p>${esc(message)}</p><p><a href="javascript:history.back()">Înapoi</a></p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } },
  );

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

async function guarded(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AccessError) return new Response("Acces interzis", { status: 403 });
    throw err;
  }
}

export function payrollDownload(actor: PayrollActor | Response, kind: PayrollDownload, req: Request) {
  if (actor instanceof Response) return actor;
  const url = new URL(req.url);
  const month = url.searchParams.get("month") ?? "";
  if (!isValidMonth(month)) return new Response("Cerere invalidă", { status: 400 });
  return guarded(async () => {
    if (kind === "package") {
      const res = await payrollPackage(actor, month);
      return "error" in res ? messagePage(res.error) : fileResponse(res.bytes, "application/zip", res.fileName);
    }
    if (kind === "template") return fileResponse(await statementTemplate(actor, month), XLSX_MIME, `Model_stat_${month}.xlsx`);
    if (kind === "statement") {
      const res = await statementWorkbook(actor, month);
      return res ? fileResponse(res.bytes, XLSX_MIME, res.fileName) : messagePage("Nu există un stat încărcat pentru luna aceasta.", 404);
    }
    const res = await bankFile(actor, month, url.searchParams.get("format") ?? "");
    return "error" in res ? messagePage(res.error) : fileResponse(res.bytes, res.mime, res.fileName);
  });
}

/** A payslip / document of the month (PDF preview). */
export function payrollFileDownload(actor: PayrollActor | Response, id: string) {
  if (actor instanceof Response) return actor;
  if (!isUuid(id)) return new Response("Negăsit", { status: 404 });
  return guarded(async () => {
    const res = await readPayrollFile(actor, id);
    return res ? fileResponse(res.bytes, "application/pdf", res.file.fileName, true) : new Response("Negăsit", { status: 404 });
  });
}

/** The provider's draft of a document request. */
export function requestFileDownload(actor: PayrollActor | Response, id: string) {
  if (actor instanceof Response) return actor;
  if (!isUuid(id)) return new Response("Negăsit", { status: 404 });
  return guarded(async () => {
    const res = await providerFileOf({ audit: actor.audit, companyId: actor.companyId, role: actor.role }, id);
    if (!res) return new Response("Negăsit", { status: 404 });
    const pdf = res.fileName.toLowerCase().endsWith(".pdf");
    return fileResponse(res.bytes, pdf ? "application/pdf" : "application/octet-stream", res.fileName, pdf);
  });
}
