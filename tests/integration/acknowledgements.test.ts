// Documents to acknowledge against the test database (SPEC §6.8): pages rendered
// at upload, the button only after every page and 30 seconds (measured on the
// server), a new version asks for a new confirmation, department targeting,
// HR sees who confirmed – and isolation between companies.
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makePdf } from "@/lib/dev/fake-pdf";
import { makeCnp } from "@/lib/validation/cnp";
import {
  ackDocumentDetail,
  ackHeartbeat,
  ackOverview,
  ackPage,
  acknowledge,
  createAckDocument,
  listAckDocuments,
  myAckDocuments,
  openAckDocument,
  publishAckVersion,
} from "@/server/acknowledgements";
import { createCompany } from "@/server/companies";
import { AccessError, type LeaveActor } from "@/server/leave";
import { createEmployee } from "@/server/personnel";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const admin: AuditActor = { userId: "admin-ack", name: "Admin Platformă" };
const hrAudit: AuditActor = { userId: "hr-ack", name: "HR Ack" };
let companyId = "";
let otherId = "";
let deptA = "";
let deptB = "";

const companyData = (name: string, cui: string) => ({ name, registeredOffice: "Iași", tradeRegisterNo: "J22/1/2021", cui, legalRepName: "Ion Pop", legalRepTitle: "Administrator", directorName: null, competentCourt: null });

let serial = 1;
async function hire(company: string, firstName: string, departmentId = "") {
  const n = serial++;
  const res = await createEmployee(hrAudit, company, {
    lastName: "Citește",
    firstName,
    cnp: makeCnp({ gender: n % 2 ? "M" : "F", birthDate: "1991-03-10", serial: 700 + n }),
    number: `A${n}`,
    signedOn: "2026-01-05",
    employeeNo: String(n).padStart(4, "0"),
    durationType: "indefinite",
    startDate: "2026-01-05",
    jobTitle: "Operator",
    corCode: "432102",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    baseSalary: "5000",
    annualLeaveDays: "21",
    managerPersonId: "",
    departmentId,
  });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
  return res.personId;
}

const hr = (company = companyId): LeaveActor => ({ audit: hrAudit, companyId: company, personId: null, isHr: true });
const emp = (personId: string, company = companyId): LeaveActor => ({ audit: { userId: `u-${personId}`, name: "Angajat" }, companyId: company, personId, isHr: false });
const pdf = (pages: number, name = "doc.pdf") => new File([new Uint8Array(makePdf(Array.from({ length: pages }, (_, i) => `Pagina ${i + 1}`)))], name, { type: "application/pdf" });

let ana = "";
let bogdan = "";
let outsider = "";
let docAll = "";
let docB = "";

beforeAll(async () => {
  process.env.STORAGE_DIR = await mkdtemp(path.join(os.tmpdir(), "hcm-ack-"));
  await resetDatabase(owner.pool);
  companyId = await createCompany(admin, companyData("Citire SRL", "18547290"));
  otherId = await createCompany(admin, companyData("Altă Citire SRL", "14399840"));
  [{ id: deptA }] = await owner.db.insert(s.department).values({ companyId, name: "Producție" }).returning();
  [{ id: deptB }] = await owner.db.insert(s.department).values({ companyId, name: "Birou" }).returning();
  ana = await hire(companyId, "Ana", deptA);
  bogdan = await hire(companyId, "Bogdan", deptB);
  outsider = await hire(otherId, "Străin");
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("publishing", () => {
  it("renders the pages of the PDF and refuses other files", async () => {
    const bad = await createAckDocument(hr(), { title: "Regulament", kind: "internal_rules" }, [], new File([Buffer.from("nu e pdf")], "x.txt"));
    expect(bad.ok).toBe(false);
    const res = await createAckDocument(hr(), { title: "Regulament intern", kind: "internal_rules", description: "Ediția 2026" }, [], pdf(3));
    expect(res.ok).toBe(true);
    if (res.ok) docAll = res.id;
    const resB = await createAckDocument(hr(), { title: "Instruire SSM birou", kind: "ssm" }, [deptB], pdf(1, "ssm.pdf"));
    if (resB.ok) docB = resB.id;
    const [ver] = await owner.db.select().from(s.ackDocumentVersion).where(eq(s.ackDocumentVersion.documentId, docAll));
    expect(ver.pageKeys).toHaveLength(3);
    const png = await ackPage(hr(), ver.id, 0);
    expect(png?.subarray(1, 4).toString()).toBe("PNG");
  });

  it("only HR publishes and sees the list", async () => {
    await expect(listAckDocuments(emp(ana))).rejects.toThrow(AccessError);
    await expect(createAckDocument(emp(ana), { title: "X", kind: "other" }, [], pdf(1))).rejects.toThrow(AccessError);
    const list = await listAckDocuments(hr());
    expect(list.map((d) => [d.title, d.targets, d.confirmed])).toEqual([
      ["Instruire SSM birou", 1, 0],
      ["Regulament intern", 2, 0],
    ]);
  });

  it("department targeting: the SSM training of the office is shown only to office staff", async () => {
    expect((await myAckDocuments(emp(ana))).map((d) => d.title)).toEqual(["Regulament intern"]);
    expect((await myAckDocuments(emp(bogdan))).map((d) => d.title).sort()).toEqual(["Instruire SSM birou", "Regulament intern"]);
    expect(await openAckDocument(emp(ana), docB)).toBeNull();
  });
});

describe("reading and confirming", () => {
  it("the button needs every page and 30 seconds counted by the server", async () => {
    const open = await openAckDocument(emp(ana), docAll);
    expect(open?.reading.ready).toBe(false);
    const vid = open!.version.id;
    const t = (sec: number) => new Date(Date.UTC(2026, 11, 8, 10, 0, sec));
    await ackHeartbeat(emp(ana), vid, [0], t(0)); // first beat: no time yet
    let st = await ackHeartbeat(emp(ana), vid, [1], t(5));
    expect(st).toMatchObject({ pagesSeen: [0, 1], secondsSpent: 5, ready: false });
    // A browser that claims to have read everything at once is refused.
    expect(await acknowledge(emp(ana), vid)).toMatchObject({ ok: false });
    // A long pause counts at most 15 seconds.
    st = await ackHeartbeat(emp(ana), vid, [2, 99], t(55));
    expect(st).toMatchObject({ pagesSeen: [0, 1, 2], secondsSpent: 20, ready: false });
    st = await ackHeartbeat(emp(ana), vid, [], t(65));
    expect(st?.secondsSpent).toBe(30);
    expect(st?.ready).toBe(true);
    expect(await acknowledge(emp(ana), vid)).toEqual({ ok: true });
    // Twice is harmless.
    expect(await acknowledge(emp(ana), vid)).toEqual({ ok: true });
    const [ack] = await owner.db.select().from(s.acknowledgement).where(eq(s.acknowledgement.personId, ana));
    expect(ack).toMatchObject({ version: 1, secondsSpent: 30, pageCount: 3 });
  });

  it("HR sees who confirmed and who did not", async () => {
    const d = await ackDocumentDetail(hr(), docAll);
    expect(d?.rows.map((r) => [r.name, r.status])).toEqual([
      ["Citește Ana", "confirmed"],
      ["Citește Bogdan", "pending"],
    ]);
  });

  it("a new version must be confirmed again; the old pages are no longer served to employees", async () => {
    const [v1] = await owner.db.select().from(s.ackDocumentVersion).where(eq(s.ackDocumentVersion.documentId, docAll));
    const res = await publishAckVersion(hr(), docAll, pdf(2, "regulament-v2.pdf"), "Capitol nou despre telemuncă");
    expect(res).toEqual({ ok: true, version: 2 });
    expect((await myAckDocuments(emp(ana)))[0].status).toBe("outdated");
    expect(await ackPage(emp(ana), v1.id, 0)).toBeNull();
    expect(await ackPage(hr(), v1.id, 0)).not.toBeNull();
    const open = await openAckDocument(emp(ana), docAll);
    expect(open?.version.version).toBe(2);
    expect(open?.reading.pagesSeen).toEqual([]);
    // Confirming the old version is refused.
    expect(await acknowledge(emp(ana), v1.id)).toMatchObject({ ok: false });
    const overview = await ackOverview(companyId);
    expect(overview.filter((r) => r.title === "Regulament intern").map((r) => r.status)).toEqual(["outdated", "pending"]);
  });
});

describe("isolation", () => {
  it("another company sees nothing and cannot read the pages", async () => {
    expect(await listAckDocuments(hr(otherId))).toEqual([]);
    expect(await ackDocumentDetail(hr(otherId), docAll)).toBeNull();
    expect(await myAckDocuments(emp(outsider, otherId))).toEqual([]);
    const [ver] = await owner.db.select().from(s.ackDocumentVersion).where(eq(s.ackDocumentVersion.documentId, docAll));
    expect(await ackPage(hr(otherId), ver.id, 0)).toBeNull();
    expect(await openAckDocument(emp(outsider, otherId), docAll)).toBeNull();
  });

  it("the database refuses a confirmation that mixes companies", async () => {
    const [ver] = await owner.db.select().from(s.ackDocumentVersion).where(eq(s.ackDocumentVersion.documentId, docAll));
    await expect(
      owner.db.insert(s.acknowledgement).values({ companyId: otherId, documentId: docAll, versionId: ver.id, version: ver.version, personId: outsider, secondsSpent: 40, pageCount: 2 }),
    ).rejects.toThrow();
  });
});
