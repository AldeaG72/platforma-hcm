// Payroll month, payroll provider and document requests against the test
// database (SPEC §6.13–6.15): the provider serves only its clients; package,
// statement checks, approval and return; payslips matched by employee number;
// bank file; both request routes; isolation between companies.
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import PizZip from "pizzip";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { STATEMENT_COLUMNS, STATEMENT_EXAMPLE } from "@/lib/payroll";
import { makeCnp } from "@/lib/validation/cnp";
import { makeRoIban } from "@/lib/validation/iban";
import { createCompany } from "@/server/companies";
import {
  acceptProviderDocument,
  cancelRequest,
  createRequest,
  finalizeRequest,
  myRequestDocuments,
  myRequests,
  providerRequests,
  providerUpload,
  rejectRequest,
  requestBoard,
  requestDetail,
  returnToProvider,
  validateRequest,
  type RequestActorCtx,
} from "@/server/document-requests";
import { generateDocument } from "@/server/hr-documents";
import { AccessError } from "@/server/leave";
import {
  addPayrollMessage,
  assignPayrollFile,
  bankFile,
  bankPayments,
  decideStatement,
  myPayrollDocuments,
  payrollMonthView,
  payrollPackage,
  publishPayrollFiles,
  statementTemplate,
  uploadPayrollFiles,
  uploadStatement,
  type PayrollActor,
} from "@/server/payroll";
import { createEmployee } from "@/server/personnel";
import { addProviderUser, createProvider, providerClients, providerOfUser, providerServes, setCompanyProvider } from "@/server/providers";
import { employeeMayRead } from "@/server/self-service";
import { validateTimesheet } from "@/server/timesheet";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const admin: AuditActor = { userId: "admin-pay", name: "Admin Platformă" };
const hrAudit: AuditActor = { userId: "hr-pay", name: "HR Payroll" };
const MONTH = "2027-04";
let companyId = "";
let otherId = "";
let providerUserId = "";

const companyData = (name: string, cui: string) => ({ name, registeredOffice: "Iași", tradeRegisterNo: "J22/1/2021", cui, legalRepName: "Ion Pop", legalRepTitle: "Administrator", directorName: null, competentCourt: null });

let serial = 1;
async function hire(company: string, firstName: string, salary = "5000") {
  const n = serial++;
  const res = await createEmployee(hrAudit, company, {
    lastName: "Salariu",
    firstName,
    cnp: makeCnp({ gender: n % 2 ? "M" : "F", birthDate: "1990-02-10", serial: 600 + n }),
    number: `P${n}`,
    signedOn: "2027-01-04",
    employeeNo: String(n).padStart(4, "0"),
    durationType: "indefinite",
    startDate: "2027-01-04",
    jobTitle: "Operator",
    corCode: "432102",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    baseSalary: salary,
    annualLeaveDays: "21",
    managerPersonId: "",
  });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
  const [c] = await owner.db.select().from(s.contract).where(eq(s.contract.personId, res.personId));
  const [p] = await owner.db.select().from(s.person).where(eq(s.person.id, res.personId));
  return { personId: res.personId, contractId: c.id, employeeNo: c.employeeNo, cnp: p.cnp! };
}
type Who = Awaited<ReturnType<typeof hire>>;
let ana: Who, bogdan: Who, carmen: Who, outsider: Who;

const hr = (company = companyId): PayrollActor => ({ audit: hrAudit, companyId: company, role: "hr" });
const prov = (company = companyId): PayrollActor => ({ audit: { userId: providerUserId, name: "Contabil Furnizor" }, companyId: company, role: "provider" });
const reqHr = (company = companyId): RequestActorCtx => ({ audit: hrAudit, companyId: company, role: "hr" });
const reqProv = (company = companyId): RequestActorCtx => ({ audit: { userId: providerUserId, name: "Contabil Furnizor" }, companyId: company, role: "provider" });
const reqEmp = (w: Who): RequestActorCtx => ({ audit: { userId: `u-${w.personId}`, name: "Angajat" }, companyId, role: "employee", personId: w.personId });
const leaveActor = (w: Who) => ({ audit: { userId: `u-${w.personId}`, name: "Angajat" }, companyId, personId: w.personId, isHr: false });

const PDF = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
const pdfFile = (name: string) => new File([PDF(name)], name, { type: "application/pdf" });

/** A statement filled from the downloaded template: every contract, consistent sums. */
async function filledStatement(edit?: (row: Record<string, number>, employeeNo: string) => void, extraRows: (string | number)[][] = []) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await statementTemplate(hr(), MONTH)) as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  const salaries: Record<string, number> = { [ana.employeeNo]: 5000, [bogdan.employeeNo]: 6000, [carmen.employeeNo]: 4000 };
  ws.eachRow((r, n) => {
    if (n < 3) return;
    const no = String(r.getCell(2).value);
    const gross = salaries[no];
    const v: Record<string, number> = { ...STATEMENT_EXAMPLE, baseSalary: gross, gross, cas: gross * 0.25, cass: gross * 0.1, incomeTax: Math.round(gross * 0.65 * 0.1), cam: Math.round(gross * 0.0225), totalCost: 0 };
    v.net = v.gross - v.cas - v.cass - v.incomeTax;
    v.payable = v.net;
    v.totalCost = v.gross + v.cam;
    edit?.(v, no);
    STATEMENT_COLUMNS.forEach((c, i) => (r.getCell(6 + i).value = v[c.key]));
  });
  for (const extra of extraRows) ws.addRow(extra);
  return new File([Buffer.from(await wb.xlsx.writeBuffer())], "stat.xlsx");
}

beforeAll(async () => {
  process.env.STORAGE_DIR = await mkdtemp(path.join(os.tmpdir(), "hcm-pay-"));
  await resetDatabase(owner.pool);
  await owner.db.insert(s.user).values([
    { id: hrAudit.userId, name: hrAudit.name, email: "hr@pay.test", status: "active" },
    { id: admin.userId, name: admin.name, email: "admin@pay.test", status: "active", isPlatformAdmin: true },
  ]);
  companyId = await createCompany(admin, companyData("Theta Retail SRL", "18547290"));
  otherId = await createCompany(admin, companyData("Iota Service SRL", "14399840"));
  ana = await hire(companyId, "Ana", "5000");
  bogdan = await hire(companyId, "Bogdan", "6000");
  carmen = await hire(companyId, "Carmen", "4000");
  outsider = await hire(otherId, "Străin");
  await owner.db.update(s.person).set({ iban: makeRoIban("BTRL", "0000000000000011") }).where(eq(s.person.id, ana.personId));
  await owner.db.update(s.person).set({ iban: makeRoIban("RNCB", "0000000000000022") }).where(eq(s.person.id, bogdan.personId));

  const p1 = await createProvider(admin, { name: "Kappa Payroll SRL", cui: "" });
  const p2 = await createProvider(admin, { name: "Lambda Salarizare SRL", cui: "" });
  if (!p1.ok || !p2.ok) throw new Error("providers");
  const u = await addProviderUser(admin, p1.id, { name: "Contabil Furnizor", email: "contabil@kappa.test" });
  if (!u.ok) throw new Error("provider user");
  providerUserId = (await owner.db.select().from(s.user).where(eq(s.user.email, "contabil@kappa.test")))[0].id;
  await setCompanyProvider(admin, companyId, p1.id);
  await setCompanyProvider(admin, otherId, p2.id);
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("payroll provider", () => {
  it("serves only its own clients", async () => {
    const provider = await providerOfUser(providerUserId);
    expect(provider?.name).toBe("Kappa Payroll SRL");
    const clients = await providerClients(providerUserId, provider!.id);
    expect(clients.map((c) => c.name)).toEqual(["Theta Retail SRL"]);
    expect(await providerServes(providerUserId, provider!.id, companyId)).toBe(true);
    expect(await providerServes(providerUserId, provider!.id, otherId)).toBe(false);
    expect(await providerOfUser(hrAudit.userId)).toBeNull();
  });
});

describe("payroll month", () => {
  it("starts when HR validates the timesheet; the package is not available before", async () => {
    expect((await payrollMonthView(hr(), MONTH)).payroll).toBeNull();
    expect(await payrollPackage(prov(), MONTH)).toEqual({ error: expect.stringContaining("nu a fost validat") });
    const v = await validateTimesheet({ audit: hrAudit, companyId, personId: null, isHr: true }, MONTH, true);
    expect(v.ok).toBe(true);
    const view = await payrollMonthView(hr(), MONTH);
    expect(view.payroll?.status).toBe("timesheet_validated");
  });

  it("the provider downloads the package: timesheet, variables, changes, medical leave", async () => {
    const res = await payrollPackage(prov(), MONTH);
    if ("error" in res) throw new Error(res.error);
    const names = Object.keys(new PizZip(res.bytes).files);
    expect(names).toEqual(expect.arrayContaining(["01_Pontaj_clasic.xlsx", "02_Condica_de_prezenta.xlsx", "03_Tichete_de_masa.xlsx", "04_Variabilele_lunii.xlsx", "06_Modificarile_lunii.xlsx", "07_Concedii_medicale.xlsx"]));
    expect((await payrollMonthView(hr(), MONTH)).payroll?.status).toBe("downloaded");
    const [log] = await owner.db.select().from(s.auditLog).where(eq(s.auditLog.action, "payroll.package_downloaded"));
    expect(log.actorName).toBe("Contabil Furnizor");
  });

  it("refuses a statement with an unknown employee number or a CNP that does not match", async () => {
    const res = await uploadStatement(prov(), MONTH, await filledStatement(undefined, [[outsider.cnp, outsider.employeeNo, "Străin", 4, 2027]]));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.issues.some((i) => i.message.includes("nu are contract") || i.message.includes("CNP"))).toBe(true);
    const bad = await uploadStatement(prov(), MONTH, await filledStatement((v) => (v.gross = Number.NaN)));
    expect(bad.ok).toBe(false);
  });

  it("stores a consistent statement and lists the differences for HR", async () => {
    const res = await uploadStatement(prov(), MONTH, await filledStatement((v, no) => {
      if (no === carmen.employeeNo) v.baseSalary = 4100; // differs from the profile
    }));
    expect(res).toEqual({ ok: true, differences: 1 });
    const view = await payrollMonthView(hr(), MONTH);
    expect(view.payroll?.status).toBe("statement_uploaded");
    expect(view.payroll?.lines).toHaveLength(3);
    expect(view.payroll?.current?.differences[0].message).toContain("diferă de cel din profil");
    expect(view.payroll?.totals.gross).toBe(15000);
  });

  it("HR returns it with a message, the provider uploads again, HR approves; then it is locked", async () => {
    expect(await decideStatement(hr(), MONTH, "return", "")).toEqual({ ok: false, message: expect.any(String) });
    await expect(decideStatement(prov(), MONTH, "approve", "")).rejects.toBeInstanceOf(AccessError);
    expect((await decideStatement(hr(), MONTH, "return", "Salariul Carmen este 4.000 lei.")).ok).toBe(true);
    expect((await payrollMonthView(prov(), MONTH)).payroll?.status).toBe("returned");
    expect((await uploadStatement(prov(), MONTH, await filledStatement())).ok).toBe(true);
    expect((await addPayrollMessage(prov(), MONTH, "Am corectat salariul.")).ok).toBe(true);
    expect((await decideStatement(hr(), MONTH, "approve", "")).ok).toBe(true);
    const view = await payrollMonthView(hr(), MONTH);
    expect(view.payroll?.status).toBe("approved");
    expect(view.payroll?.history).toHaveLength(1);
    expect(view.payroll?.messages.map((m) => m.authorRole)).toEqual(["hr", "provider"]);
    const again = await uploadStatement(prov(), MONTH, await filledStatement());
    expect(again).toEqual({ ok: false, message: "Statul lunii a fost deja aprobat de HR.", issues: [] });
  });

  it("bank file from the approved statement: name + IBAN, missing IBANs listed", async () => {
    const pay = await bankPayments(hr(), MONTH);
    expect(pay?.ok).toHaveLength(2);
    expect(pay?.problems.map((p) => p.employeeNo)).toEqual([carmen.employeeNo]);
    const file = await bankFile(hr(), MONTH, "generic_csv");
    if ("error" in file) throw new Error(file.error);
    expect(file.bytes.toString("utf8")).toContain("Salariu Ana;RO");
    await expect(bankFile(prov(), MONTH, "generic_csv")).rejects.toBeInstanceOf(AccessError);
  });

  it("payslips: matched by employee number in the file name, the rest stays unpublished", async () => {
    const zip = new PizZip();
    zip.file(`${ana.employeeNo}.pdf`, PDF("ana"));
    zip.file(`fluturasi/${Number(bogdan.employeeNo)}_Bogdan.pdf`, PDF("bogdan"));
    zip.file("necunoscut.pdf", PDF("x"));
    zip.file("notite.txt", "nu");
    const archive = new File([Buffer.from(zip.generate({ type: "uint8array" }))], "fluturasi.zip");
    const up = await uploadPayrollFiles(prov(), MONTH, "payslip", [archive], "");
    expect(up).toMatchObject({ ok: true, matched: 2, unmatched: ["necunoscut.pdf"] });
    if (up.ok) expect(up.skipped[0]).toContain("notite.txt");
    const pub = await publishPayrollFiles(prov(), MONTH);
    expect(pub).toEqual({ ok: true, published: 2, unmatched: 1 });
    const mine = await myPayrollDocuments(companyId, ana.personId);
    expect(mine).toHaveLength(1);
    expect(await employeeMayRead(leaveActor(ana), mine[0].documentId!)).toBe(true);
    expect(await employeeMayRead(leaveActor(carmen), mine[0].documentId!)).toBe(false);

    const view = await payrollMonthView(hr(), MONTH);
    const pending = view.payroll!.files.find((f) => f.status === "pending")!;
    expect((await assignPayrollFile(hr(), pending.id, carmen.contractId)).ok).toBe(true);
    expect(await publishPayrollFiles(hr(), MONTH)).toEqual({ ok: true, published: 1, unmatched: 0 });
    expect(await myPayrollDocuments(companyId, carmen.personId)).toHaveLength(1);
  });
});

describe("document requests", () => {
  it("HR-only route: employee asks, HR validates, generates, registers and uploads the signed scan", async () => {
    const { types } = await myRequests(reqEmp(ana));
    const employeeCert = types.find((t) => t.key === "employee")!;
    expect(employeeCert.route).toBe("hr_only");
    const missing = await createRequest(reqEmp(ana), { typeId: employeeCert.id, purpose: "", copies: "1" });
    expect(missing.ok).toBe(false);
    const created = await createRequest(reqEmp(ana), { typeId: employeeCert.id, purpose: "pentru bancă", copies: "2" });
    if (!created.ok) throw new Error("create");
    expect((await validateRequest(reqHr(), created.id)).ok).toBe(true);
    const gen = await generateDocument(hrAudit, companyId, { code: "certificate_employee", contractId: ana.contractId, documentRequestId: created.id, manual: {}, register: { kind: "certificates", number: 15, confirmDuplicate: false } });
    expect(gen.ok).toBe(true);
    const detail = await requestDetail(reqHr(), created.id);
    expect(detail?.generated).toHaveLength(1);
    const done = await finalizeRequest(reqHr(), created.id, { file: pdfFile("adeverinta.pdf"), registerNumber: "", confirmDuplicate: false });
    expect(done.ok).toBe(true);
    const after = await requestDetail(reqHr(), created.id);
    expect(after?.status).toBe("done");
    expect(after?.registerNo).toBe("15");
    const docs = await myRequestDocuments(companyId, ana.personId);
    expect(docs).toHaveLength(1);
    expect(await employeeMayRead(leaveActor(ana), docs[0].documentId!)).toBe(true);
  });

  it("an outsourcing request HR rejects before sending it stays hidden from the provider", async () => {
    const { types } = await myRequests(reqEmp(bogdan));
    const income = types.find((t) => t.key === "income")!;
    const created = await createRequest(reqEmp(bogdan), { typeId: income.id, purpose: "test", periodFrom: "2026-10-01", periodTo: "2026-12-31", copies: "1" });
    if (!created.ok) throw new Error("create");
    expect((await rejectRequest(reqHr(), created.id, "Nu este cazul.")).ok).toBe(true);
    expect((await providerRequests(reqProv())).map((r) => r.id)).not.toContain(created.id);
    expect(await requestDetail(reqProv(), created.id)).toBeNull();
  });

  it("outsourcing route: provider uploads, HR returns, provider uploads again, HR accepts and finalizes", async () => {
    const { types } = await myRequests(reqEmp(bogdan));
    const income = types.find((t) => t.key === "income")!;
    const noPeriod = await createRequest(reqEmp(bogdan), { typeId: income.id, purpose: "credit", copies: "1" });
    expect(noPeriod.ok).toBe(false);
    const created = await createRequest(reqEmp(bogdan), { typeId: income.id, purpose: "credit", periodFrom: "2026-10-01", periodTo: "2027-03-31", copies: "1" });
    if (!created.ok) throw new Error("create");
    // Not visible to the provider before HR validates it.
    expect(await requestDetail(reqProv(), created.id)).toBeNull();
    expect((await validateRequest(reqHr(), created.id)).ok).toBe(true);
    expect((await cancelRequest(reqEmp(bogdan), created.id)).ok).toBe(false);
    expect((await providerRequests(reqProv())).map((r) => r.id)).toContain(created.id);
    expect((await providerUpload(reqProv(), created.id, pdfFile("venit.pdf"))).ok).toBe(true);
    expect((await returnToProvider(reqHr(), created.id, "Lipsește luna martie.")).ok).toBe(true);
    expect((await providerUpload(reqProv(), created.id, pdfFile("venit2.pdf"))).ok).toBe(true);
    expect((await acceptProviderDocument(reqHr(), created.id)).ok).toBe(true);
    const noNumber = await finalizeRequest(reqHr(), created.id, { file: pdfFile("scan.pdf"), registerNumber: "", confirmDuplicate: false });
    expect(noNumber.ok).toBe(false);
    const dup = await finalizeRequest(reqHr(), created.id, { file: pdfFile("scan.pdf"), registerNumber: "15", confirmDuplicate: false });
    expect(dup.ok).toBe(false);
    expect((await finalizeRequest(reqHr(), created.id, { file: pdfFile("scan.pdf"), registerNumber: "16", confirmDuplicate: false })).ok).toBe(true);
    const detail = await requestDetail(reqHr(), created.id);
    expect(detail?.events.map((e) => e.toStatus).filter(Boolean)).toEqual(["new", "at_provider", "to_check", "at_provider", "to_check", "to_sign", "done"]);
    expect((await myRequestDocuments(companyId, bogdan.personId))[0].registerNo).toBe("16");
  });

  it("the employee cancels a new request; HR rejects with a reason the employee sees", async () => {
    const { types } = await myRequests(reqEmp(carmen));
    const doctor = types.find((t) => t.key === "doctor")!;
    const a = await createRequest(reqEmp(carmen), { typeId: doctor.id, purpose: "medic", copies: "1" });
    const b = await createRequest(reqEmp(carmen), { typeId: doctor.id, purpose: "medic", copies: "1" });
    if (!a.ok || !b.ok) throw new Error("create");
    expect((await cancelRequest(reqEmp(ana), a.id)).ok).toBe(false); // not hers
    expect((await cancelRequest(reqEmp(carmen), a.id)).ok).toBe(true);
    expect((await rejectRequest(reqHr(), b.id, "")).ok).toBe(false);
    expect((await rejectRequest(reqHr(), b.id, "Adeverința se eliberează de medicul de medicina muncii.")).ok).toBe(true);
    const mine = await myRequests(reqEmp(carmen));
    expect(mine.requests.find((r) => r.id === b.id)?.rejectReason).toContain("medicina muncii");
    const board = await requestBoard(reqHr());
    expect(board.find((r) => r.id === a.id)?.status).toBe("cancelled");
    await expect(requestBoard(reqProv())).rejects.toBeInstanceOf(AccessError);
  });
});

describe("isolation between companies", () => {
  it("another company sees neither the payroll month nor the requests", async () => {
    expect((await payrollMonthView(hr(otherId), MONTH)).payroll).toBeNull();
    const [req] = await owner.db.select().from(s.documentRequest).limit(1);
    expect(await requestDetail(reqHr(otherId), req.id)).toBeNull();
    expect(await requestBoard(reqHr(otherId))).toEqual([]);
  });

  it("the database refuses a payroll file linked to a contract of another company", async () => {
    const [pm] = await owner.db.select().from(s.payrollMonth).where(eq(s.payrollMonth.companyId, companyId));
    await expect(
      owner.db.insert(s.payrollFile).values({ companyId, payrollMonthId: pm.id, kind: "payslip", title: "x", fileName: "x.pdf", storageKey: crypto.randomUUID(), sizeBytes: 1, contractId: outsider.contractId, uploadedByName: "x" }),
    ).rejects.toThrow();
  });
});
