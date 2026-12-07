import { hasAnyRole } from "@/lib/access";
import { fileResponse } from "@/lib/route-auth";
import { isValidMonth } from "@/lib/timesheet";
import { getViewer, leaveActorOf } from "@/lib/viewer";
import { AccessError } from "@/server/leave";
import { exportTimesheet, type ExportFormat } from "@/server/timesheet";

const FORMATS: ExportFormat[] = ["classic", "attendance", "meal_tickets"];

/** Timesheet downloads (Excel / PDF). HR: the whole company; a manager: only their people. */
export async function GET(req: Request) {
  const viewer = await getViewer();
  if (!viewer || viewer.needsSecondFactor || !viewer.activeCompany) return new Response("Neautorizat", { status: 401 });
  if (!hasAnyRole(new Set(viewer.activeCompany.roles), ["hr", "manager"])) return new Response("Acces interzis", { status: 403 });
  const url = new URL(req.url);
  const month = url.searchParams.get("month") ?? "";
  const format = url.searchParams.get("format") as ExportFormat;
  if (!isValidMonth(month) || !FORMATS.includes(format)) return new Response("Cerere invalidă", { status: 400 });
  const uuid = (v: string | null) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
  const actor = await leaveActorOf({ ...viewer, companyId: viewer.activeCompany.companyId });
  try {
    const res = await exportTimesheet(actor, month, {
      format,
      pdf: url.searchParams.get("pdf") === "1",
      departmentId: uuid(url.searchParams.get("dept")),
      contractId: uuid(url.searchParams.get("contract")),
      signature: url.searchParams.get("signature") !== "0",
    });
    if ("error" in res) return new Response(page(res.error), { status: 422, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
    return fileResponse(res.bytes, res.mime, res.fileName);
  } catch (err) {
    if (err instanceof AccessError) return new Response("Acces interzis", { status: 403 });
    throw err;
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const page = (message: string) =>
  `<!doctype html><html lang="ro"><meta charset="utf-8"><title>Export</title><body style="font-family:system-ui;padding:2rem;max-width:40rem"><p>${esc(message)}</p><p><a href="javascript:history.back()">Înapoi</a></p></body></html>`;
