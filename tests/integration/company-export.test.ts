// Full company export against the test database (SPEC §6.21): the ZIP holds the
// import-structure Excel and the documents of this company only, one folder per person.
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import PizZip from "pizzip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makePdf } from "@/lib/dev/fake-pdf";
import { makeCnp } from "@/lib/validation/cnp";
import { createCompany } from "@/server/companies";
import { exportCompany, safeName } from "@/server/company-export";
import { uploadDocument } from "@/server/documents";
import { AccessError, type LeaveActor } from "@/server/leave";
import { createEmployee } from "@/server/personnel";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const admin: AuditActor = { userId: "admin-exp", name: "Admin Platformă" };
const hrAudit: AuditActor = { userId: "hr-exp", name: "HR Export" };
let companyId = "";
let otherId = "";

const companyData = (name: string, cui: string) => ({
  name,
  registeredOffice: "Arad",
  tradeRegisterNo: "J02/1/2021",
  cui,
  legalRepName: "Ion Pop",
  legalRepTitle: "Administrator",
  directorName: null,
  competentCourt: null,
});

let serial = 1;
async function hire(company: string, lastName: string, firstName: string) {
  const n = serial++;
  const res = await createEmployee(hrAudit, company, {
    lastName,
    firstName,
    cnp: makeCnp({ gender: "M", birthDate: "1988-08-08", serial: 500 + n }),
    number: `E${n}`,
    signedOn: "2026-01-12",
    employeeNo: String(n).padStart(4, "0"),
    durationType: "indefinite",
    startDate: "2026-01-12",
    jobTitle: "Operator",
    corCode: "432102",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    baseSalary: "5000",
    annualLeaveDays: "21",
    managerPersonId: "",
    departmentId: "",
  });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
  return res.personId;
}

async function upload(company: string, personId: string, title: string) {
  let [cat] = await owner.db.select().from(s.documentCategory).where(eq(s.documentCategory.companyId, company)).limit(1);
  if (!cat) [cat] = await owner.db.insert(s.documentCategory).values({ companyId: company, name: "Contracte" }).returning();
  const file = new File([new Uint8Array(makePdf([title]))], "x.pdf", { type: "application/pdf" });
  const res = await uploadDocument(hrAudit, company, personId, { file, categoryId: cat.id, title, expiresOn: "" });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
}

const hr = (company = companyId): LeaveActor => ({ audit: hrAudit, companyId: company, personId: null, isHr: true });

beforeAll(async () => {
  process.env.STORAGE_DIR = await mkdtemp(path.join(os.tmpdir(), "hcm-exp-"));
  await resetDatabase(owner.pool);
  companyId = await createCompany(admin, companyData("Export SRL", "18547290"));
  otherId = await createCompany(admin, companyData("Alt Export SRL", "14399840"));
  const ana = await hire(companyId, "Ștefănescu", "Ana");
  await hire(companyId, "Pop", "Ion");
  const str = await hire(otherId, "Străin", "Radu");
  await upload(companyId, ana, "Contract individual de muncă");
  await upload(companyId, ana, "Contract individual de muncă");
  await upload(otherId, str, "Secret");
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("company export", () => {
  it("names files safely", () => {
    expect(safeName("Ștefănescu Ana/0001")).toBe("Stefanescu_Ana_0001");
    expect(safeName("???")).toBe("fisier");
  });

  it("zips the import Excel, the confirmations and the documents per person", async () => {
    const res = await exportCompany(hr(), "2026-12-08");
    expect([res.people, res.files, res.missing]).toEqual([2, 2, 0]);
    expect(res.fileName).toBe("Export_Export_SRL_2026-12-08.zip");
    const zip = new PizZip(res.bytes);
    const names = Object.keys(zip.files)
      .filter((n) => !zip.files[n].dir)
      .sort();
    expect(names).toContain("Angajati_structura_import.xlsx");
    expect(names).toContain("Confirmari_luat_la_cunostinta.xlsx");
    expect(names).toContain("CITESTE-MA.txt");
    const docs = names.filter((n) => n.startsWith("Documente/"));
    expect(docs).toHaveLength(2);
    expect(docs.every((n) => n.startsWith("Documente/Stefanescu_Ana_0001/"))).toBe(true);
    expect(docs.some((n) => n.endsWith("Contract_individual_de_munca_2.pdf"))).toBe(true);
    expect(names.some((n) => n.includes("Strain") || n.includes("Secret"))).toBe(false);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(zip.file("Angajati_structura_import.xlsx")!.asUint8Array().buffer as ArrayBuffer);
    const people = wb.getWorksheet("Angajați")!;
    const values: string[] = [];
    people.eachRow((r) => values.push(String(r.getCell(3).value ?? "")));
    expect(values).toContain("Ștefănescu");
    expect(values).not.toContain("Străin");

    const audit = await owner.db.select().from(s.auditLog).where(eq(s.auditLog.action, "company.exported"));
    expect(audit.map((a) => a.companyId)).toEqual([companyId]);
  });

  it("only HR exports the company", async () => {
    await expect(exportCompany({ audit: hrAudit, companyId, personId: null, isHr: false })).rejects.toThrow(AccessError);
  });
});
