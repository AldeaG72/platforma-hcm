// Stage 3 services against the test database: document generation and its log,
// addenda composed from grouped changes, company templates with versions,
// registers, suspension and termination – and isolation between companies.
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mammoth from "mammoth";
import PizZip from "pizzip";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { withContext } from "@/db/context";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makeCnp } from "@/lib/validation/cnp";
import { createCompany } from "@/server/companies";
import {
  cancelTermination,
  endSuspension,
  suspendContract,
  terminateContract,
  updateLiquidation,
} from "@/server/employment-events";
import {
  attachSignedCopy,
  generateDocument,
  generatedDetail,
  listGenerated,
  prepareDocument,
  renderGenerated,
  saveDocumentSettings,
  uploadTemplate,
} from "@/server/hr-documents";
import {
  applyDueChanges,
  changeContract,
  createEmployee,
  getEmployee,
} from "@/server/personnel";
import {
  addRegisterEntry,
  registerEntries,
  registerOverview,
} from "@/server/registers";
import { createStructureItem, listStructure } from "@/server/structure";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const actor: AuditActor = { userId: "hr-3", name: "HR Documente" };
let companyId = "";
let otherCompanyId = "";
let wpId = "";
let n = 0;

const company = (name: string, cui: string) => ({
  name,
  registeredOffice: "Cluj-Napoca, str. Exemplu nr. 1",
  tradeRegisterNo: "J12/100/2020",
  cui,
  legalRepName: "Maria Ionescu",
  legalRepTitle: "Administrator",
  directorName: null,
  competentCourt: "Cluj",
});

async function hire(over: Record<string, unknown> = {}, target = companyId) {
  n++;
  const r = await createEmployee(actor, target, {
    lastName: "Document",
    firstName: `Test${n}`,
    cnp: makeCnp({ gender: "F", birthDate: "1991-03-15", serial: 500 + n }),
    idSeries: "CJ",
    idNumber: `10${n}`,
    idIssuer: "SPCLEP Cluj",
    idIssuedOn: "2020-01-10",
    domicileAddress: "Cluj-Napoca, str. Fictivă nr. 3",
    number: `${n}`,
    signedOn: "2026-01-05",
    employeeNo: `${700 + n}`,
    durationType: "indefinite",
    startDate: "2026-01-05",
    jobTitle: "Contabil",
    corCode: "241103",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    workPointId: target === companyId ? wpId : undefined,
    baseSalary: "6000",
    ...over,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.fieldErrors));
  const e = await getEmployee(target, r.personId);
  return { personId: r.personId, contractId: e!.contracts[0].id };
}

/** changeContract takes the whole contract form: current values + the changes. */
async function change(
  target: string,
  contractId: string,
  values: Record<string, unknown>,
) {
  const row = (
    await withContext({ companyId: target }, (tx) =>
      tx.select().from(s.contract).where(eq(s.contract.id, contractId)),
    )
  )[0];
  return changeContract(actor, target, contractId, { ...row, ...values });
}

const text = async (buf: Buffer) =>
  (await mammoth.extractRawText({ buffer: buf })).value;

beforeAll(async () => {
  process.env.STORAGE_DIR = await mkdtemp(path.join(os.tmpdir(), "hcm-docs-"));
  await resetDatabase(owner.pool);
  await owner.db
    .insert(s.user)
    .values({
      id: actor.userId,
      name: actor.name,
      email: "hr3@test.test",
      status: "active",
    });
  companyId = await createCompany(
    actor,
    company("Zeta Documente SRL", "18547290"),
  );
  otherCompanyId = await createCompany(
    actor,
    company("Eta Servicii SRL", "14399840"),
  );
  await createStructureItem(actor, companyId, "work_point", {
    name: "Sediu Cluj",
    address: "Cluj-Napoca, str. Exemplu nr. 1",
  });
  wpId = (await listStructure(companyId)).workPoints[0].id;
  await withContext({ companyId }, (tx) =>
    tx
      .insert(s.workSchedule)
      .values({
        companyId,
        name: "L–V 9–17",
        kind: "fixed",
        hoursPerDay: 8,
        startTime: "09:00",
        endTime: "17:30",
        breakMinutes: 30,
      }),
  );
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("contract generation", () => {
  it("lists the missing data before generating", async () => {
    const { contractId } = await hire({
      domicileAddress: "",
      workPointId: undefined,
    });
    const prep = await prepareDocument(companyId, {
      code: "contract",
      contractId,
    });
    expect(prep?.missing).toEqual(
      expect.arrayContaining([
        "Domiciliul angajatului",
        "Punctul de lucru",
        "Programul de lucru",
      ]),
    );
    const r = await generateDocument(actor, companyId, {
      code: "contract",
      contractId,
      manual: { denumire_cor: "Contabil" },
    });
    expect(r.ok === false && r.message).toContain("Lipsesc date");
  });

  it("generates the contract, logs it with the values, registers its number; the file is rebuilt on download", async () => {
    const schedule = (
      await withContext({ companyId }, (tx) => tx.select().from(s.workSchedule))
    )[0];
    const { personId, contractId } = await hire({
      workScheduleId: schedule.id,
    });
    await saveDocumentSettings(actor, companyId, {
      data_plata_salariu: "ziua de 12 a lunii următoare",
    });
    const r = await generateDocument(actor, companyId, {
      code: "contract",
      contractId,
      manual: { denumire_cor: "Contabil" },
      register: { kind: "contracts", number: n, confirmDuplicate: false },
    });
    expect(r.ok).toBe(true);
    const id = (r as { id: string }).id;
    const detail = await generatedDetail(companyId, id);
    expect(detail).toMatchObject({
      status: "generated",
      templateVersion: 0,
      personId,
      title: `Contract individual de muncă nr. ${n}`,
    });
    expect(detail?.data).toMatchObject({
      salariu_baza: "6.000",
      program_lucru: expect.stringContaining(
        "09:00 – 17:30, cu 30 de minute pauză de masă",
      ),
    });
    expect(detail?.registerEntries).toEqual([
      expect.objectContaining({ kind: "contracts", number: n }),
    ]);

    const out = await renderGenerated(actor, companyId, id, {
      markDownloaded: true,
    });
    const body = await text(out!.bytes);
    expect(body).toContain("Salariatul/Salariata – Document Test");
    expect(body).toContain("Salariul de bază lunar brut: 6.000 lei");
    expect(body).toContain("ziua de 12 a lunii următoare");
    expect(body).toContain("Sediu Cluj, situat în Cluj-Napoca");
    expect((await generatedDetail(companyId, id))?.status).toBe(
      "awaiting_signature",
    );

    // The same register number again: warning first, accepted only when confirmed.
    const again = await generateDocument(actor, companyId, {
      code: "contract",
      contractId,
      manual: { denumire_cor: "Contabil" },
      register: { kind: "contracts", number: n, confirmDuplicate: false },
    });
    expect(again.ok === false && again.duplicate).toBe(true);
    const confirmed = await generateDocument(actor, companyId, {
      code: "contract",
      contractId,
      manual: { denumire_cor: "Contabil" },
      register: { kind: "contracts", number: n, confirmDuplicate: true },
    });
    expect(confirmed.ok).toBe(true);
    const { entries } = await registerEntries(companyId, "contracts");
    expect(
      entries.filter((e) => e.number === n).every((e) => e.duplicate),
    ).toBe(true);
  });

  it("a signed copy goes into the employee file and the document becomes signed", async () => {
    const { contractId, personId } = await hire({
      workScheduleId: (
        await withContext({ companyId }, (tx) =>
          tx.select().from(s.workSchedule),
        )
      )[0].id,
    });
    const r = (await generateDocument(actor, companyId, {
      code: "contract",
      contractId,
      manual: { denumire_cor: "Contabil" },
    })) as { id: string };
    const scan = new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "semnat.pdf", {
      type: "application/pdf",
    });
    expect((await attachSignedCopy(actor, companyId, r.id, scan)).ok).toBe(
      true,
    );
    const detail = await generatedDetail(companyId, r.id);
    expect(detail?.status).toBe("signed");
    const e = await getEmployee(companyId, personId);
    expect(e?.documents).toEqual([
      expect.objectContaining({
        id: detail?.signedDocumentId,
        categoryName: "Contracte și acte semnate",
      }),
    ]);
    expect(
      (
        await listGenerated(companyId, {
          status: ["generated", "awaiting_signature"],
          personId,
        })
      ).map((g) => g.id),
    ).not.toContain(r.id);
    expect((await attachSignedCopy(actor, companyId, r.id, scan)).ok).toBe(
      false,
    );
  });
});

describe("addenda", () => {
  it("one addendum composed from the clauses of the changes with the same date; must be signed before the date", async () => {
    const { contractId } = await hire();
    const ch = await change(companyId, contractId, {
      effectiveDate: "2031-02-01",
      reason: "Evaluare",
      baseSalary: "7200",
      mealTicketValue: "40",
      annualLeaveDays: "23",
    });
    expect(ch.ok && ch.addendumNo).toBe(1);
    const late = await generateDocument(actor, companyId, {
      code: "addendum",
      contractId,
      addendumNo: 1,
      manual: { aa_data: "2031-02-01" },
    });
    expect(late.ok === false && late.fieldErrors?.aa_data?.[0]).toContain(
      "înainte de data aplicării",
    );
    const ok = (await generateDocument(actor, companyId, {
      code: "addendum",
      contractId,
      addendumNo: 1,
      manual: { aa_data: "2031-01-20" },
    })) as { id: string };
    const body = await text(
      (await renderGenerated(actor, companyId, ok.id, {
        markDownloaded: false,
      }))!.bytes,
    );
    expect(body).toContain("ACT ADIȚIONAL nr. 1 din 20.01.2031");
    expect(body).toContain("I. Litera I. „Salariul”");
    expect(body).toContain("7.200 lei");
    expect(body).toContain("II. Litera H. „Concediul”");
    expect(body).toContain("23 zile lucrătoare");
    expect(body).toContain(
      "III. Salariatul beneficiază de tichete de masă cu valoarea nominală de 40 lei/tichet",
    );
    expect(body).toContain("începând cu data de 01.02.2031");
    expect(body).not.toContain("Felul muncii");
  });

  it("a scheduled change does not alter the contract before its date, but the addendum shows the new values", async () => {
    const { contractId } = await hire();
    await change(companyId, contractId, {
      effectiveDate: "2031-05-01",
      reason: "Promovare",
      jobTitle: "Contabil șef",
      corCode: "241101",
      functionType: "management",
    });
    const prep = await prepareDocument(companyId, {
      code: "addendum",
      contractId,
      addendumNo: 1,
    });
    expect(prep?.data.bloc_functie).toMatchObject({
      nr: "I",
      nr2: "II",
      functie_noua: "Contabil șef",
      cod_cor_nou: "241101",
    });
    expect(prep?.manual.map((m) => m.key)).toEqual(["aa_data"]);
  });
});

describe("company templates", () => {
  it("refuses unknown fields; a new version is used for new documents, old ones keep their version", async () => {
    const { contractId } = await hire();
    await change(companyId, contractId, {
      effectiveDate: "2031-03-01",
      reason: "x",
      baseSalary: "6500",
    });
    const before = (await generateDocument(actor, companyId, {
      code: "addendum",
      contractId,
      addendumNo: 1,
      manual: { aa_data: "2031-02-10" },
    })) as { id: string };

    const zip = new PizZip(readFileSync("templates/Act_aditional.docx"));
    const xml = zip.file("word/document.xml")!.asText();
    const bad = new PizZip(readFileSync("templates/Act_aditional.docx"));
    bad.file(
      "word/document.xml",
      xml.replace("{{aa_numar}}", "{{aa_numar}} {{camp_inventat}}"),
    );
    const refused = await uploadTemplate(
      actor,
      companyId,
      "addendum",
      new File(
        [new Uint8Array(bad.generate({ type: "nodebuffer" }))],
        "aa.docx",
      ),
      "",
    );
    expect(refused.ok === false && refused.error).toContain(
      "{{camp_inventat}}",
    );

    zip.file(
      "word/document.xml",
      xml.replace("ACT ADIȚIONAL nr.", "ACT ADIȚIONAL (model firmă) nr."),
    );
    const v1 = await uploadTemplate(
      actor,
      companyId,
      "addendum",
      new File(
        [new Uint8Array(zip.generate({ type: "nodebuffer" }))],
        "aa-firma.docx",
      ),
      "antet nou",
    );
    expect(v1).toMatchObject({ ok: true, version: 1 });
    const after = (await generateDocument(actor, companyId, {
      code: "addendum",
      contractId,
      addendumNo: 1,
      manual: { aa_data: "2031-02-10" },
    })) as { id: string };
    expect(
      await text(
        (await renderGenerated(actor, companyId, after.id, {
          markDownloaded: false,
        }))!.bytes,
      ),
    ).toContain("(model firmă)");
    expect(
      await text(
        (await renderGenerated(actor, companyId, before.id, {
          markDownloaded: false,
        }))!.bytes,
      ),
    ).not.toContain("(model firmă)");
    // The other company still gets the platform default.
    const other = await hire({}, otherCompanyId);
    await change(otherCompanyId, other.contractId, {
      effectiveDate: "2031-03-01",
      reason: "x",
      baseSalary: "6500",
    });
    const g = (await generateDocument(actor, otherCompanyId, {
      code: "addendum",
      contractId: other.contractId,
      addendumNo: 1,
      manual: { aa_data: "2031-02-10" },
    })) as { id: string };
    expect((await generatedDetail(otherCompanyId, g.id))?.templateVersion).toBe(
      0,
    );
  });
});

describe("suspension", () => {
  it("suspends from a date, refuses overlaps, resumes and generates both decisions", async () => {
    const { contractId } = await hire();
    const r = await suspendContract(
      actor,
      companyId,
      contractId,
      {
        reasonCode: "child_care",
        startDate: "2026-06-01",
        requestNo: "45",
        requestDate: "2026-05-20",
      },
      "2026-06-10",
    );
    expect(r.ok).toBe(true);
    const sid = (r as { suspensionId: string }).suspensionId;
    const status = async () =>
      (
        await withContext({ companyId }, (tx) =>
          tx.select().from(s.contract).where(eq(s.contract.id, contractId)),
        )
      )[0].status;
    expect(await status()).toBe("suspended");
    const overlap = await suspendContract(
      actor,
      companyId,
      contractId,
      { reasonCode: "unpaid_leave", startDate: "2026-09-01" },
      "2026-06-10",
    );
    expect(
      overlap.ok === false && overlap.fieldErrors.startDate?.[0],
    ).toContain("Există deja o suspendare");

    const dec = (await generateDocument(actor, companyId, {
      code: "suspension",
      contractId,
      suspensionId: sid,
      manual: { nr_decizie: "12", data_decizie: "2026-05-25" },
    })) as { id: string };
    const body = await text(
      (await renderGenerated(actor, companyId, dec.id, {
        markDownloaded: false,
      }))!.bytes,
    );
    expect(body).toContain("pe durata concediului pentru creșterea copilului");
    expect(body).toContain(
      "cererea înregistrată sub nr. 45 din data de 20.05.2026",
    );
    expect(body).toContain("art. 51 alin. (1) lit. a)");
    expect(body).toContain("Tribunalul Cluj");

    expect(
      (await endSuspension(actor, companyId, sid, "2026-05-01", "2026-06-10"))
        .ok,
    ).toBe(false);
    expect(
      (await endSuspension(actor, companyId, sid, "2027-06-01", "2027-06-01"))
        .ok,
    ).toBe(true);
    expect(await status()).toBe("active");
    const res = (await generateDocument(actor, companyId, {
      code: "resumption",
      contractId,
      suspensionId: sid,
      manual: {
        nr_decizie: "80",
        data_decizie: "2027-05-25",
        motiv_reluare: "cererea nr. 120",
      },
    })) as { id: string };
    expect(
      await text(
        (await renderGenerated(actor, companyId, res.id, {
          markDownloaded: false,
        }))!.bytes,
      ),
    ).toContain("Începând cu data de 01.06.2027 încetează suspendarea");
  });
});

describe("termination", () => {
  it("terminates on a future date: the contract stays active until then, then the account loses the employee role", async () => {
    const { personId, contractId } = await hire();
    await owner.db
      .insert(s.user)
      .values({
        id: "emp-term",
        name: "Angajat",
        email: "emp-term@test.test",
        status: "active",
      });
    await owner.db
      .update(s.person)
      .set({ userId: "emp-term" })
      .where(eq(s.person.id, personId));
    await owner.db
      .insert(s.companyUserRole)
      .values({ companyId, userId: "emp-term", role: "employee" });

    const missing = await terminateContract(actor, companyId, contractId, {
      basisCode: "art81_1",
      terminationDate: "2026-12-01",
    });
    expect(
      missing.ok === false && missing.fieldErrors.requestDate,
    ).toBeTruthy();
    const r = await terminateContract(
      actor,
      companyId,
      contractId,
      {
        basisCode: "art81_1",
        requestNo: "77",
        requestDate: "2026-11-02",
        terminationDate: "2026-12-01",
        leaveDue: "19",
        leaveTaken: "15",
        leaveToCompensate: "4",
      },
      "2026-11-03",
    );
    expect(r.ok).toBe(true);
    const tid = (r as { terminationId: string }).terminationId;
    const contractStatus = async () =>
      (
        await withContext({ companyId }, (tx) =>
          tx.select().from(s.contract).where(eq(s.contract.id, contractId)),
        )
      )[0].status;
    expect(await contractStatus()).toBe("active");
    expect(
      (
        await terminateContract(actor, companyId, contractId, {
          basisCode: "art55_b",
          terminationDate: "2026-12-05",
        })
      ).ok,
    ).toBe(false);

    await applyDueChanges(companyId, "2026-12-01");
    expect(await contractStatus()).toBe("terminated");
    const roles = await owner.db
      .select()
      .from(s.companyUserRole)
      .where(eq(s.companyUserRole.userId, "emp-term"));
    expect(roles).toHaveLength(0);

    expect(
      (
        await updateLiquidation(actor, companyId, tid, {
          leaveDue: "19",
          leaveTaken: "15",
          leaveToCompensate: "4",
          debit_avansuri: "abc",
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await updateLiquidation(actor, companyId, tid, {
          leaveDue: "19",
          leaveTaken: "15",
          leaveToCompensate: "4",
          debit_avansuri: "150,50",
          check_equipment: "on",
        })
      ).ok,
    ).toBe(true);

    const disp = (await generateDocument(actor, companyId, {
      code: "termination",
      contractId,
      terminationId: tid,
      manual: {
        nr_decizie: "9",
        data_decizie: "2026-11-30",
        emitent_titlu: "ADMINISTRATORULUI",
        temei_documente: "Cererea de demisie nr. 77 din 02.11.2026",
      },
    })) as { id: string };
    const body = await text(
      (await renderGenerated(actor, companyId, disp.id, {
        markDownloaded: false,
      }))!.bytes,
    );
    expect(body).toContain(
      "Începând cu data de 01.12.2026 încetează contractul",
    );
    expect(body).toContain("art. 81 alin. (1)");
    expect(body).toContain("Ultima zi de activitate este 30.11.2026");
    expect(body).toContain("contravaloarea a 4 zile de concediu de odihnă");

    const note = (await generateDocument(actor, companyId, {
      code: "liquidation",
      contractId,
      terminationId: tid,
      manual: { data_nota: "2026-11-30" },
    })) as { id: string };
    const noteBody = await text(
      (await renderGenerated(actor, companyId, note.id, {
        markDownloaded: false,
      }))!.bytes,
    );
    expect(noteBody).toContain("150,5 lei");
    expect(noteBody).toContain("Durata concediului de odihna este de 19 zile");
    expect(noteBody).toContain("Sold concediu de odihnă: 4 zile");
  });

  it("a termination entered by mistake can be cancelled; the person can be re-hired with a new contract", async () => {
    const { personId, contractId } = await hire();
    const r = (await terminateContract(
      actor,
      companyId,
      contractId,
      { basisCode: "art55_b", terminationDate: "2026-03-01" },
      "2026-03-02",
    )) as { terminationId: string };
    await cancelTermination(actor, companyId, r.terminationId, "2026-03-02");
    let e = await getEmployee(companyId, personId);
    expect(e?.contracts[0].status).toBe("active");
    await terminateContract(
      actor,
      companyId,
      contractId,
      {
        basisCode: "other",
        legalBasis: "art. 56 alin. (1) lit. e) din Codul muncii",
        category: "law",
        terminationDate: "2026-03-01",
      },
      "2026-03-02",
    );
    e = await getEmployee(companyId, personId);
    expect(e?.contracts[0].status).toBe("terminated");
  });
});

describe("registers", () => {
  it("proposes the next number, warns about duplicates and numbers below the start", async () => {
    const reg = (await registerOverview(companyId)).find(
      (r) => r.kind === "incoming",
    )!;
    expect(reg.suggested).toBe(1);
    expect(
      (
        await addRegisterEntry(actor, companyId, "incoming", {
          number: "1",
          entryDate: "2026-12-01",
          subject: "Cerere demisie",
        })
      ).ok,
    ).toBe(true);
    const dup = await addRegisterEntry(actor, companyId, "incoming", {
      number: "1",
      entryDate: "2026-12-01",
      subject: "Altă cerere",
    });
    expect(dup.ok === false && "duplicate" in dup && dup.duplicate).toBe(true);
    expect(
      (
        await addRegisterEntry(actor, companyId, "incoming", {
          number: "1",
          entryDate: "2026-12-01",
          subject: "Altă cerere",
          confirmDuplicate: "on",
        })
      ).ok,
    ).toBe(true);
    expect(
      (await registerOverview(companyId)).find((r) => r.kind === "incoming")
        ?.suggested,
    ).toBe(2);
  });
});

describe("isolation between companies", () => {
  it("another company cannot see, render or generate from this company's documents and contracts", async () => {
    const { contractId } = await hire({
      workScheduleId: (
        await withContext({ companyId }, (tx) =>
          tx.select().from(s.workSchedule),
        )
      )[0].id,
    });
    const g = (await generateDocument(actor, companyId, {
      code: "contract",
      contractId,
      manual: { denumire_cor: "Contabil" },
    })) as { id: string };
    expect(await generatedDetail(otherCompanyId, g.id)).toBeNull();
    expect(
      await renderGenerated(actor, otherCompanyId, g.id, {
        markDownloaded: true,
      }),
    ).toBeNull();
    expect(
      await prepareDocument(otherCompanyId, { code: "contract", contractId }),
    ).toBeNull();
    expect(
      (
        await generateDocument(actor, otherCompanyId, {
          code: "contract",
          contractId,
          manual: { denumire_cor: "x" },
        })
      ).ok,
    ).toBe(false);
    expect(
      (await listGenerated(otherCompanyId)).map((x) => x.id),
    ).not.toContain(g.id);
    expect(
      (
        await suspendContract(actor, otherCompanyId, contractId, {
          reasonCode: "unpaid_leave",
          startDate: "2026-02-01",
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await terminateContract(actor, otherCompanyId, contractId, {
          basisCode: "art55_b",
          terminationDate: "2026-02-01",
        })
      ).ok,
    ).toBe(false);
    expect(
      (await registerEntries(otherCompanyId, "contracts")).entries,
    ).toHaveLength(0);
    const scan = new File([Buffer.from("%PDF-1.4\n")], "x.pdf");
    expect((await attachSignedCopy(actor, otherCompanyId, g.id, scan)).ok).toBe(
      false,
    );
  });

  it("the database refuses a log entry that mixes companies, even written directly", async () => {
    const mine = await hire();
    const other = await hire({}, otherCompanyId);
    await expect(
      withContext({ companyId: otherCompanyId }, (tx) =>
        tx
          .insert(s.generatedDocument)
          .values({
            companyId: otherCompanyId,
            personId: mine.personId,
            contractId: other.contractId,
            templateCode: "contract",
            templateVersion: 0,
            title: "x",
            data: {},
          }),
      ),
    ).rejects.toThrow();
    await expect(
      withContext({ companyId: otherCompanyId }, (tx) =>
        tx
          .insert(s.suspension)
          .values({
            companyId: otherCompanyId,
            contractId: mine.contractId,
            reasonCode: "x",
            title: "x",
            legalBasis: "x",
            startDate: "2026-01-01",
          }),
      ),
    ).rejects.toThrow();
  });
});
