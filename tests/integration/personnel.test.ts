// Personnel services against the test database: employees, contracts and their
// dated history (AA numbering), reporting lines, documents, Excel import – and
// isolation between companies for all of it.
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { withContext } from "@/db/context";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makeCnp } from "@/lib/validation/cnp";
import { makeRoIban } from "@/lib/validation/iban";
import { createCompany } from "@/server/companies";
import {
  readDocument,
  signedFileUrl,
  uploadDocument,
  verifyFileSignature,
} from "@/server/documents";
import { applyImport, buildWorkbook, checkImport } from "@/server/import-excel";
import {
  addContract,
  applyDueChanges,
  changeContract,
  createEmployee,
  getEmployee,
  getLookups,
  listEmployees,
  updatePerson,
} from "@/server/personnel";
import { createStructureItem, listStructure } from "@/server/structure";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const actor: AuditActor = { userId: "hr-1", name: "HR Test" };
let companyId = "";
let otherCompanyId = "";
let deptId = "";

const companyData = (name: string, cui: string) => ({
  name,
  registeredOffice: "București",
  tradeRegisterNo: "J40/1/2020",
  cui,
  legalRepName: "Ion Popescu",
  legalRepTitle: "Administrator",
  directorName: null,
  competentCourt: null,
});

let serial = 1;
const employee = (over: Record<string, unknown> = {}) => {
  const n = serial++;
  return {
    lastName: "Test",
    firstName: `Persoana${n}`,
    cnp: makeCnp({
      gender: n % 2 ? "M" : "F",
      birthDate: "1990-05-10",
      serial: n,
    }),
    number: `${n}`,
    signedOn: "2027-01-04",
    employeeNo: `${100 + n}`,
    durationType: "indefinite",
    startDate: "2027-01-04",
    jobTitle: "Operator",
    corCode: "432102",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    baseSalary: "5000",
    departmentId: deptId,
    ...over,
  };
};

beforeAll(async () => {
  process.env.STORAGE_DIR = await mkdtemp(path.join(os.tmpdir(), "hcm-files-"));
  await resetDatabase(owner.pool);
  await owner.db
    .insert(s.user)
    .values({
      id: actor.userId,
      name: actor.name,
      email: "hr@test.test",
      status: "active",
    });
  companyId = await createCompany(actor, companyData("Delta SRL", "18547290"));
  otherCompanyId = await createCompany(
    actor,
    companyData("Epsilon SRL", "14399840"),
  );
  await createStructureItem(actor, companyId, "department", {
    name: "Producție",
  });
  deptId = (await listStructure(companyId)).departments[0].id;
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("employees", () => {
  it("creates a person with a first contract; birth date, gender and probation are derived", async () => {
    const data = employee({
      cnp: makeCnp({ gender: "F", birthDate: "1992-02-29", serial: 900 }),
      iban: makeRoIban("BTRL", "77"),
    });
    const r = await createEmployee(actor, companyId, data);
    expect(r.ok).toBe(true);
    const e = await getEmployee(
      companyId,
      (r as { personId: string }).personId,
    );
    expect(e?.person).toMatchObject({
      birthDate: "1992-02-29",
      gender: "F",
      bankName: "Banca Transilvania",
    });
    expect(e?.contracts[0]).toMatchObject({
      probationDays: 90,
      probationUnit: "calendar",
      probationEndDate: "2027-04-03",
      hoursPerDay: 8,
      annualLeaveDays: 20,
    });
  });

  it("rejects an invalid CNP, a duplicate CNP, a duplicate marca and probation over the legal maximum", async () => {
    const bad = await createEmployee(
      actor,
      companyId,
      employee({ cnp: "1234567890123" }),
    );
    expect(bad.ok === false && bad.fieldErrors.cnp).toBeTruthy();

    const first = employee();
    expect((await createEmployee(actor, companyId, first)).ok).toBe(true);
    const dupCnp = await createEmployee(
      actor,
      companyId,
      employee({ cnp: first.cnp }),
    );
    expect(dupCnp.ok === false && dupCnp.fieldErrors.cnp?.[0]).toContain(
      "Există deja o persoană",
    );
    const dupMarca = await createEmployee(
      actor,
      companyId,
      employee({ employeeNo: first.employeeNo }),
    );
    expect(
      dupMarca.ok === false && dupMarca.fieldErrors.employeeNo,
    ).toBeTruthy();

    const tooLong = await createEmployee(
      actor,
      companyId,
      employee({
        durationType: "fixed",
        endDate: "2027-03-31",
        fixedTermReason: "x",
        probationDays: "10",
      }),
    );
    expect(
      tooLong.ok === false && tooLong.fieldErrors.probationDays?.[0],
    ).toContain("5 zile lucrătoare");
  });

  it("allows a foreigner without CNP when birth date and gender are given", async () => {
    const r = await createEmployee(
      actor,
      companyId,
      employee({
        cnp: "",
        citizenship: "nepaleză",
        birthDate: "1995-01-20",
        gender: "M",
        workPermitNo: "AV123",
      }),
    );
    expect(r.ok).toBe(true);
    const ro = await createEmployee(actor, companyId, employee({ cnp: "" }));
    expect(ro.ok === false && ro.fieldErrors.cnp?.[0]).toContain(
      "obligatoriu pentru cetățenii români",
    );
  });

  it("supports a second contract for the same person (concurrent job)", async () => {
    const r = (await createEmployee(actor, companyId, employee())) as {
      personId: string;
    };
    const second = await addContract(actor, companyId, r.personId, {
      ...employee(),
      normType: "part",
      hoursPerDay: "4",
    });
    expect(second.ok).toBe(true);
    const e = await getEmployee(companyId, r.personId);
    expect(e?.contracts.map((c) => c.hoursPerDay)).toEqual([8, 4]);
    const list = await listEmployees(companyId, {
      q: e!.contracts[1].employeeNo,
    });
    expect(list).toHaveLength(1);
    expect(list[0].contracts).toHaveLength(2);
  });

  it("masks CNP and IBAN in the audit log", async () => {
    const r = (await createEmployee(actor, companyId, employee())) as {
      personId: string;
    };
    const e = await getEmployee(companyId, r.personId);
    await updatePerson(actor, companyId, r.personId, {
      ...e!.person,
      iban: makeRoIban("INGB", "5"),
      birthDate: undefined,
    });
    const log = await withContext({ companyId }, (tx) =>
      tx.select().from(s.auditLog).where(eq(s.auditLog.entityId, r.personId)),
    );
    const update = log.find((l) => l.action === "person.updated");
    expect(String(update?.changes?.iban?.new)).toMatch(/^•••\d{4}$/);
  });
});

describe("reporting lines", () => {
  it("prevents cycles and lists subordinates recursively", async () => {
    const a = (await createEmployee(
      actor,
      companyId,
      employee({ functionType: "management" }),
    )) as { personId: string };
    const b = (await createEmployee(
      actor,
      companyId,
      employee({ managerPersonId: a.personId }),
    )) as { personId: string };
    const c = (await createEmployee(
      actor,
      companyId,
      employee({ managerPersonId: b.personId }),
    )) as { personId: string };
    const aContract = (await getEmployee(companyId, a.personId))!.contracts[0];
    const r = await changeContract(
      actor,
      companyId,
      aContract.id,
      {
        ...aContract,
        managerPersonId: c.personId,
        effectiveDate: "2027-02-01",
      },
      "2027-02-01",
    );
    expect(r.ok === false && r.fieldErrors.managerPersonId?.[0]).toContain(
      "cerc",
    );

    const ids = await withContext({ companyId }, (tx) =>
      tx.execute<{ person_id: string }>(
        sql`select person_id from subordinate_person_ids(${a.personId})`,
      ),
    );
    expect(ids.rows.map((x) => x.person_id).sort()).toEqual(
      [b.personId, c.personId].sort(),
    );
  });
});

describe("contract history and addenda", () => {
  it("numbers addenda per contract, groups changes of the same date and schedules future changes", async () => {
    const r = (await createEmployee(actor, companyId, employee())) as {
      personId: string;
    };
    const k = (await getEmployee(companyId, r.personId))!.contracts[0];
    const base = { ...k, baseSalary: k.baseSalary };

    const raise = await changeContract(
      actor,
      companyId,
      k.id,
      {
        ...base,
        baseSalary: "5500",
        effectiveDate: "2027-03-01",
        reason: "Evaluare",
      },
      "2027-03-10",
    );
    expect(raise).toMatchObject({ ok: true, addendumNo: 1, scheduled: false });
    expect(raise.ok && raise.warning).toBeTruthy(); // dated in the past

    // Same date, other clause → same AA1.
    const sameDay = await changeContract(
      actor,
      companyId,
      k.id,
      {
        ...base,
        baseSalary: "5500",
        workMode: "hybrid",
        effectiveDate: "2027-03-01",
      },
      "2027-03-10",
    );
    expect(sameDay).toMatchObject({ ok: true, addendumNo: 1 });

    // Organisational change only → no addendum.
    await createStructureItem(actor, companyId, "department", {
      name: "Logistică",
    });
    const logistics = (await listStructure(companyId)).departments.find(
      (d) => d.name === "Logistică",
    )!;
    const move = await changeContract(
      actor,
      companyId,
      k.id,
      {
        ...base,
        baseSalary: "5500",
        workMode: "hybrid",
        departmentId: logistics.id,
        effectiveDate: "2027-03-05",
      },
      "2027-03-10",
    );
    expect(move).toMatchObject({ ok: true, addendumNo: null });

    // Future change → AA2, scheduled; contract unchanged until the date.
    const future = await changeContract(
      actor,
      companyId,
      k.id,
      {
        ...base,
        baseSalary: "6000",
        workMode: "hybrid",
        departmentId: logistics.id,
        effectiveDate: "2027-06-01",
      },
      "2027-03-10",
    );
    expect(future).toMatchObject({ ok: true, addendumNo: 2, scheduled: true });
    expect(future.ok && future.warning).toBeUndefined();
    let now = (await getEmployee(companyId, r.personId))!;
    expect(Number(now.contracts[0].baseSalary)).toBe(5500);

    // A second change of the same field while one is scheduled is refused.
    const clash = await changeContract(
      actor,
      companyId,
      k.id,
      {
        ...base,
        baseSalary: "6100",
        workMode: "hybrid",
        departmentId: logistics.id,
        effectiveDate: "2027-07-01",
      },
      "2027-03-10",
    );
    expect(clash.ok === false && clash.fieldErrors._form?.[0]).toContain(
      "programată",
    );

    await applyDueChanges(companyId, "2027-06-01");
    now = (await getEmployee(companyId, r.personId))!;
    expect(Number(now.contracts[0].baseSalary)).toBe(6000);
    expect(now.changes.every((c) => c.status === "applied")).toBe(true);
    const salary = now.changes
      .filter((c) => c.field === "baseSalary")
      .map((c) => [c.oldValue, c.newValue, c.addendumNo]);
    expect(salary).toEqual([
      ["5500.00", "6000.00", 2],
      ["5000.00", "5500.00", 1],
    ]);
  });

  it("refuses an empty change", async () => {
    const r = (await createEmployee(actor, companyId, employee())) as {
      personId: string;
    };
    const k = (await getEmployee(companyId, r.personId))!.contracts[0];
    const res = await changeContract(actor, companyId, k.id, {
      ...k,
      effectiveDate: "2027-05-01",
    });
    expect(res.ok === false && res.fieldErrors._form?.[0]).toBe(
      "Nu ați modificat nimic.",
    );
  });
});

describe("isolation between companies", () => {
  it("another company sees none of the personnel data", async () => {
    const counts = await withContext(
      { companyId: otherCompanyId },
      async (tx) => ({
        persons: (await tx.select().from(s.person)).length,
        contracts: (await tx.select().from(s.contract)).length,
        changes: (await tx.select().from(s.contractChange)).length,
      }),
    );
    expect(counts).toEqual({ persons: 0, contracts: 0, changes: 0 });
    expect(await listEmployees(otherCompanyId)).toEqual([]);
  });

  it("cannot read an employee of another company by id, nor attach a contract to it", async () => {
    const r = (await createEmployee(actor, companyId, employee())) as {
      personId: string;
    };
    expect(await getEmployee(otherCompanyId, r.personId)).toBeNull();
    const res = await addContract(
      actor,
      otherCompanyId,
      r.personId,
      employee(),
    );
    expect(res.ok === false && res.fieldErrors._form?.[0]).toBe(
      "Persoana nu există.",
    );
    // Even writing directly in the other company's context is stopped by the database.
    await expect(
      withContext({ companyId: otherCompanyId }, (tx) =>
        tx
          .insert(s.dependent)
          .values({
            companyId: otherCompanyId,
            personId: r.personId,
            name: "X",
            relation: "Copil",
            fromDate: "2027-01-01",
          }),
      ),
    ).rejects.toThrow();
  });

  it("cannot name a manager from another company", async () => {
    const other = await createEmployee(
      actor,
      otherCompanyId,
      employee({ departmentId: undefined }),
    );
    const res = await createEmployee(
      actor,
      companyId,
      employee({ managerPersonId: (other as { personId: string }).personId }),
    );
    expect(res.ok === false && res.fieldErrors.managerPersonId).toBeTruthy();
  });
});

describe("employee documents", () => {
  it("stores files privately and serves them only to the same company with a valid signed link", async () => {
    const r = (await createEmployee(actor, companyId, employee())) as {
      personId: string;
    };
    const { categories } = await getLookups(companyId);
    const medical = categories.find((c) => c.name === "Medicina muncii")!;
    const pdf = new File(
      [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])],
      "fisa aptitudine.pdf",
      { type: "application/pdf" },
    );
    const fake = new File([new Uint8Array([0x4d, 0x5a, 0x00])], "virus.pdf", {
      type: "application/pdf",
    });

    const bad = await uploadDocument(actor, companyId, r.personId, {
      file: fake,
      categoryId: medical.id,
      title: "",
      expiresOn: "",
    });
    expect(bad.ok === false && bad.fieldErrors.file?.[0]).toContain(
      "PDF, JPG, PNG sau DOCX",
    );
    expect(
      (
        await uploadDocument(actor, companyId, r.personId, {
          file: pdf,
          categoryId: medical.id,
          title: "Fișă aptitudine",
          expiresOn: "2028-01-04",
        })
      ).ok,
    ).toBe(true);

    const doc = (await getEmployee(companyId, r.personId))!.documents[0];
    expect(doc).toMatchObject({
      title: "Fișă aptitudine",
      categoryName: "Medicina muncii",
      expiresOn: "2028-01-04",
    });
    expect((await readDocument(companyId, doc.id))?.bytes.length).toBe(6);
    expect(await readDocument(otherCompanyId, doc.id)).toBeNull();

    const url = new URL(signedFileUrl(doc.id, actor.userId), "http://x");
    const [exp, sig] = [
      url.searchParams.get("exp"),
      url.searchParams.get("sig"),
    ];
    expect(verifyFileSignature(doc.id, actor.userId, exp, sig)).toBe(true);
    expect(verifyFileSignature(doc.id, "someone-else", exp, sig)).toBe(false);
    expect(
      verifyFileSignature(
        doc.id,
        actor.userId,
        exp,
        sig,
        Date.now() + 10 * 60 * 1000,
      ),
    ).toBe(false);
  });
});

describe("Excel import", () => {
  type Rows = Record<string, unknown>[];
  async function fill(rows: {
    persons?: Rows;
    contracts?: Rows;
    dependents?: Rows;
    changes?: Rows;
    suspensions?: Rows;
    terminations?: Rows;
  }) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      (await buildWorkbook(companyId, { withData: false })) as never,
    );
    const put = (sheet: string, data: Record<string, unknown>[] = []) => {
      const ws = wb.getWorksheet(sheet)!;
      const headers = (ws.getRow(1).values as string[]).slice(1);
      data.forEach((d, i) =>
        headers.forEach(
          (h, j) =>
            (ws.getCell(3 + i, j + 1).value = (d[h] ??
              null) as ExcelJS.CellValue),
        ),
      );
    };
    put("Angajați", rows.persons);
    put("Contracte", rows.contracts);
    put("Persoane în întreținere", rows.dependents);
    put("Modificări", rows.changes);
    put("Suspendări", rows.suspensions);
    put("Încetări", rows.terminations);
    return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  }
  const cnpA = makeCnp({ gender: "M", birthDate: "1980-01-15", serial: 501 });
  const cnpB = makeCnp({ gender: "F", birthDate: "1988-08-08", serial: 502 });
  const contractRow = (
    cnp: string,
    marca: string,
    extra: Record<string, unknown> = {},
  ) => ({
    "CNP angajat": cnp,
    Marcă: marca,
    "Nr. contract": `C${marca}`,
    "Data contract": "01.02.2027",
    "Data început": "01.02.2027",
    Durată: "Nedeterminată",
    Funcție: "Gestionar",
    "Cod COR": "432102",
    "Tip funcție": "Execuție",
    Normă: "Normă întreagă",
    "Mod de lucru": "Birou",
    Departament: "Producție",
    "Salariu de bază brut": 4800,
    ...extra,
  });

  it("reports every problem with sheet and row, and saves nothing", async () => {
    const file = await fill({
      persons: [{ CNP: "1111111111111", Nume: "Greșit", Prenume: "Ion" }],
      contracts: [
        contractRow(cnpA, "700", {
          "Manager (marcă sau CNP)": "99999",
          Departament: "Inexistent",
        }),
      ],
    });
    const check = await checkImport(actor, companyId, "test.xlsx", file);
    expect(check.batchId).toBeNull();
    const messages = check.errors.map(
      (e) => `${e.sheet}:${e.row}:${e.message}`,
    );
    expect(messages.some((m) => m.startsWith("Angajați:3:CNP"))).toBe(true);
    expect(
      messages.some((m) => m.includes("nu există nici în foaia Angajați")),
    ).toBe(true);
  });

  it("checks, then saves persons, contracts with managers from the same file and dependents in one go", async () => {
    const file = await fill({
      persons: [
        {
          CNP: cnpA,
          Nume: "Ionescu",
          Prenume: "Andrei",
          IBAN: makeRoIban("RNCB", "9"),
        },
        { CNP: cnpB, Nume: "Marin", Prenume: "Bianca" },
      ],
      contracts: [
        contractRow(cnpA, "801", { "Tip funcție": "Conducere" }),
        contractRow(cnpB, "802", { "Manager (marcă sau CNP)": "801" }),
      ],
      dependents: [
        {
          "CNP sau marcă angajat": cnpB,
          "Nume și prenume": "Marin Ana",
          Relație: "Copil",
          "De la": "01.02.2027",
        },
      ],
    });
    const check = await checkImport(actor, companyId, "angajati.xlsx", file);
    expect(check.errors).toEqual([]);
    expect(check.summary).toMatchObject({
      personsNew: 2,
      contractsNew: 2,
      dependents: 1,
    });
    const applied = await applyImport(actor, companyId, check.batchId!);
    expect(applied.ok).toBe(true);
    // A batch cannot be applied twice.
    expect((await applyImport(actor, companyId, check.batchId!)).ok).toBe(
      false,
    );

    const list = await listEmployees(companyId, { q: "Marin" });
    const bianca = await getEmployee(companyId, list[0].personId);
    const andrei = (await listEmployees(companyId, { q: "Ionescu" }))[0];
    expect(bianca?.contracts[0].managerPersonId).toBe(andrei.personId);
    expect(bianca?.dependents.map((d) => d.name)).toEqual(["Marin Ana"]);
    expect(bianca?.contracts[0].probationEndDate).toBe("2027-05-01");
  });

  it("shows what a re-import would overwrite", async () => {
    const file = await fill({
      persons: [{ CNP: cnpB, Nume: "Marin", Prenume: "Bianca-Maria" }],
      contracts: [
        contractRow(cnpB, "802", {
          "Manager (marcă sau CNP)": "801",
          "Salariu de bază brut": 5200,
        }),
      ],
    });
    const check = await checkImport(actor, companyId, "corectii.xlsx", file);
    expect(check.errors).toEqual([]);
    expect(check.plan.persons[0].overwrites).toEqual([
      "Prenume: Bianca → Bianca-Maria",
    ]);
    expect(
      check.plan.contracts[0].overwrites.some((o) =>
        o.startsWith("Salariu de bază brut: 4800.00 → 5200.00"),
      ),
    ).toBe(true);
  });

  it("imports dated changes (one addendum per marcă and date), suspensions and terminations, also for contracts created in the same file", async () => {
    const cnpC = makeCnp({ gender: "M", birthDate: "1979-03-03", serial: 503 });
    const file = await fill({
      persons: [{ CNP: cnpC, Nume: "Stan", Prenume: "Corneliu" }],
      contracts: [contractRow(cnpC, "803")],
      changes: [
        {
          Marcă: "802",
          "Data aplicării": "01.03.2027",
          "Salariu de bază brut": 5500,
          "Motiv / observații": "Promovare",
        },
        {
          Marcă: "802",
          "Data aplicării": "01.03.2027",
          Funcție: "Gestionar principal",
        },
        {
          Marcă: "803",
          "Data aplicării": "01.04.2027",
          Departament: "Producție",
          "Zile CO / an": 22,
        },
      ],
      suspensions: [
        {
          Marcă: "803",
          "Temei suspendare": "Concediu fără plată",
          "Data început": "01.05.2027",
          "Data sfârșit estimată": "31.05.2027",
          "Data reluării activității": "20.05.2027",
        },
      ],
      terminations: [
        {
          Marcă: "801",
          "Temei încetare": "Acordul părților",
          "Data încetării": "01.07.2027",
          "CO efectuat": 5,
        },
      ],
    });
    const check = await checkImport(
      actor,
      companyId,
      "evenimente.xlsx",
      file,
      "2027-08-01",
    );
    expect(check.errors).toEqual([]);
    expect(check.summary).toMatchObject({
      personsNew: 1,
      contractsNew: 1,
      changes: 2,
      suspensions: 1,
      terminations: 1,
    });
    // The check itself saved nothing.
    expect((await listEmployees(companyId, { q: "Stan" })).length).toBe(0);

    const applied = await applyImport(
      actor,
      companyId,
      check.batchId!,
      "2027-08-01",
    );
    expect(applied).toMatchObject({ ok: true });
    const bianca = await getEmployee(
      companyId,
      (await listEmployees(companyId, { q: "Marin" }))[0].personId,
    );
    expect(bianca?.contracts[0]).toMatchObject({
      jobTitle: "Gestionar principal",
      baseSalary: "5500.00",
    });
    const changes = await withContext({ companyId }, (tx) =>
      tx
        .select()
        .from(s.contractChange)
        .where(eq(s.contractChange.contractId, bianca!.contracts[0].id)),
    );
    expect(new Set(changes.map((c) => c.addendumNo))).toEqual(new Set([1]));

    const stan = await getEmployee(
      companyId,
      (await listEmployees(companyId, { q: "Stan" }))[0].personId,
    );
    expect(stan?.contracts[0].annualLeaveDays).toBe(22);
    const [susp] = await withContext({ companyId }, (tx) =>
      tx
        .select()
        .from(s.suspension)
        .where(eq(s.suspension.contractId, stan!.contracts[0].id)),
    );
    expect(susp).toMatchObject({
      reasonCode: "unpaid_leave",
      resumedOn: "2027-05-20",
    });

    const andrei = await getEmployee(
      companyId,
      (await listEmployees(companyId, { q: "Ionescu", status: "all" }))[0].personId,
    );
    expect(andrei?.contracts[0].status).toBe("terminated");
    const [term] = await withContext({ companyId }, (tx) =>
      tx
        .select()
        .from(s.termination)
        .where(eq(s.termination.contractId, andrei!.contracts[0].id)),
    );
    // 1 Feb – 30 Jun 2027 = 150 of 365 days × 20 = 8.2 → 8; 8 − 5 to compensate.
    expect(term).toMatchObject({
      basisCode: "art55_b",
      leaveDue: 8,
      leaveTaken: 5,
      leaveToCompensate: 3,
      lastWorkedDay: "2027-06-30",
    });
  });

  it("rejects events the platform would refuse, with sheet and row, and saves nothing", async () => {
    const file = await fill({
      changes: [
        { Marcă: "999999", "Data aplicării": "01.03.2027", Funcție: "X" },
        {
          Marcă: "801",
          "Data aplicării": "01.08.2027",
          Funcție: "După încetare",
        },
      ],
      suspensions: [
        {
          Marcă: "803",
          "Temei suspendare": "Concediu fără plată",
          "Data început": "10.05.2027",
        },
      ],
      terminations: [
        {
          Marcă: "801",
          "Temei încetare": "Acordul părților",
          "Data încetării": "01.09.2027",
        },
      ],
    });
    const check = await checkImport(
      actor,
      companyId,
      "gresit.xlsx",
      file,
      "2027-08-01",
    );
    expect(check.batchId).toBeNull();
    const messages = check.errors.map(
      (e) => `${e.sheet}:${e.row}:${e.message}`,
    );
    expect(
      messages.some((m) => m.startsWith("Modificări:3:Marca „999999”")),
    ).toBe(true);
    expect(
      messages.some(
        (m) => m.startsWith("Încetări:3:") && m.includes("deja încetat"),
      ),
    ).toBe(true);

    // Without the static errors, the dry run finds the overlapping suspension.
    const second = await fill({
      suspensions: [
        {
          Marcă: "803",
          "Temei suspendare": "Concediu fără plată",
          "Data început": "10.05.2027",
        },
      ],
    });
    const again = await checkImport(
      actor,
      companyId,
      "suprapunere.xlsx",
      second,
      "2027-08-01",
    );
    expect(again.errors).toEqual([
      {
        sheet: "Suspendări",
        row: 3,
        message: "Data început: Există deja o suspendare în această perioadă.",
      },
    ]);
  });

  it("the export can be read back by the import", async () => {
    const exported = await buildWorkbook(companyId, { withData: true });
    const check = await checkImport(
      actor,
      companyId,
      "export.xlsx",
      exported.buffer.slice(
        exported.byteOffset,
        exported.byteOffset + exported.byteLength,
      ) as ArrayBuffer,
    );
    expect(check.errors).toEqual([]);
    expect(check.summary.personsNew).toBe(0);
    expect(check.summary.contractsNew).toBe(0);
  });
});
