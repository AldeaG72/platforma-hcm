// Fictitious employees for the development database (SPEC §15.3).
// All names, CNPs and IBANs are invented; CNPs and IBANs are only structurally valid.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../src/db/schema";
import { addDays } from "../src/lib/dates";
import { LIQUIDATION_CHECKLIST, leaveEarned, proposedResignationDate, SUSPENSION_REASONS, TERMINATION_BASES } from "../src/lib/employment-events";
import { DEFAULT_DOCUMENT_CATEGORIES } from "../src/lib/personnel-labels";
import { probationEndDate, probationRule } from "../src/lib/probation";
import { makeCnp } from "../src/lib/validation/cnp";
import { makeRoIban, RO_BANKS } from "../src/lib/validation/iban";
import { holidayChecker } from "../src/lib/working-days";

type Db = NodePgDatabase<typeof s>;

type Emp = {
  key: string;
  last: string;
  first: string;
  gender: "M" | "F";
  born: string;
  job: string;
  cor: string;
  dept?: string;
  team?: string;
  manager?: string;
  mgmt?: boolean;
  salary: number;
  start: string;
  point?: string;
  cc?: string;
  schedule?: string;
  mode?: "office" | "field" | "hybrid" | "telework" | "remote";
  fixedEnd?: string;
  foreign?: { citizenship: string; permitExpires: string };
  part?: number;
  kids?: [string, string][];
  history?: { date: string; salary: number }[];
  scheduledRaise?: { date: string; salary: number };
  terminated?: boolean;
  idExpires?: string;
};

let serial = 100;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export async function seedPersonnel(db: Db, companyId: string, opts: { which: "alfa" | "beta"; actorName: string; storageDir: string }) {
  const today = iso(new Date());
  const rel = (days: number) => addDays(today, days);
  const isHoliday = holidayChecker();

  await db.insert(s.documentCategory).values(DEFAULT_DOCUMENT_CATEGORIES.map((c, i) => ({ companyId, name: c.name, isSensitive: c.isSensitive ?? false, sortOrder: (i + 1) * 10 })));
  const schedules =
    opts.which === "alfa"
      ? [
          { name: "L–V 9–17", kind: "fixed" as const, hoursPerDay: 8, description: "Luni–vineri, 8 ore", startTime: "09:00", endTime: "17:30", breakMinutes: 30, workDays: "luni până vineri" },
          { name: "Ture 12/24 depozit", kind: "shifts" as const, hoursPerDay: 12, description: "12 ore lucru / 24 libere" },
          { name: "Program individual", kind: "individual" as const, hoursPerDay: 8, description: "Stabilit lunar de manager" },
        ]
      : [{ name: "L–V 9–18", kind: "fixed" as const, hoursPerDay: 8, description: "Luni–vineri, cu o oră pauză", startTime: "09:00", endTime: "18:00", breakMinutes: 60, workDays: "luni până vineri" }];
  const sched = await db.insert(s.workSchedule).values(schedules.map((x) => ({ ...x, companyId }))).returning();

  const depts = await db.select().from(s.department).where(eq(s.department.companyId, companyId));
  const teams = await db.select().from(s.team).where(eq(s.team.companyId, companyId));
  const points = await db.select().from(s.workPoint).where(eq(s.workPoint.companyId, companyId));
  const ccs = await db.select().from(s.costCenter).where(eq(s.costCenter.companyId, companyId));
  const cats = await db.select().from(s.documentCategory).where(eq(s.documentCategory.companyId, companyId));
  const id = <T extends { id: string; name: string }>(list: T[], name?: string) => (name ? list.find((x) => x.name === name)?.id ?? null : null);

  const alfa: Emp[] = [
    { key: "maria", last: "Constantinescu", first: "Maria", gender: "F", born: "1975-04-12", job: "Director general", cor: "112018", mgmt: true, salary: 18000, start: "2015-03-02", dept: "Financiar-Contabilitate", cc: "CC100" },
    { key: "mihai", last: "Stan", first: "Mihai", gender: "M", born: "1980-09-03", job: "Director vânzări", cor: "122101", mgmt: true, salary: 12500, start: "2016-01-11", dept: "Vânzări", manager: "maria", cc: "CC200", history: [{ date: "2025-03-01", salary: 11500 }, { date: "2026-01-01", salary: 12500 }] },
    { key: "alina", last: "Dobre", first: "Alina", gender: "F", born: "1987-02-20", job: "Șef echipă vânzări B2B", cor: "122101", mgmt: true, salary: 8500, start: "2018-05-14", dept: "Vânzări", team: "Vânzări B2B", manager: "mihai", cc: "CC200", scheduledRaise: { date: rel(25), salary: 9200 }, kids: [["Dobre Matei", "2016-07-01"]] },
    { key: "b2b1", last: "Iordache", first: "Florin", gender: "M", born: "1990-11-30", job: "Agent comercial", cor: "332203", salary: 5200, start: "2019-09-02", dept: "Vânzări", team: "Vânzări B2B", manager: "alina", cc: "CC200", mode: "field" },
    { key: "b2b2", last: "Neagu", first: "Ioana", gender: "F", born: "1993-06-18", job: "Agent comercial", cor: "332203", salary: 5000, start: "2021-02-15", dept: "Vânzări", team: "Vânzări B2B", manager: "alina", cc: "CC200", mode: "hybrid", kids: [["Neagu Sofia", "2020-03-10"], ["Neagu Luca", "2023-08-22"]] },
    { key: "b2b3", last: "Barbu", first: "Cosmin", gender: "M", born: "1996-01-09", job: "Agent comercial", cor: "332203", salary: 4800, start: rel(-30), dept: "Vânzări", team: "Vânzări B2B", manager: "alina", cc: "CC200", mode: "field" },
    { key: "b2b4", last: "Lungu", first: "Adriana", gender: "F", born: "1998-10-25", job: "Asistent vânzări", cor: "524902", salary: 4300, start: "2024-04-01", dept: "Vânzări", team: "Vânzări B2B", manager: "alina", cc: "CC200", fixedEnd: rel(40) },
    { key: "paul", last: "Georgescu", first: "Paul", gender: "M", born: "1985-12-01", job: "Șef magazin", cor: "142001", mgmt: true, salary: 7800, start: "2017-08-21", dept: "Vânzări", team: "Vânzări retail", manager: "mihai", cc: "CC200" },
    { key: "r1", last: "Ene", first: "Larisa", gender: "F", born: "1995-05-05", job: "Vânzător", cor: "522101", salary: 4100, start: "2022-03-01", dept: "Vânzări", team: "Vânzări retail", manager: "paul", cc: "CC200", schedule: "Program individual" },
    { key: "r2", last: "Sandu", first: "Gabriel", gender: "M", born: "1999-03-14", job: "Vânzător", cor: "522101", salary: 4050, start: "2023-06-12", dept: "Vânzări", team: "Vânzări retail", manager: "paul", cc: "CC200", schedule: "Program individual", part: 4 },
    { key: "r3", last: "Preda", first: "Roxana", gender: "F", born: "1992-08-08", job: "Casier", cor: "523001", salary: 4100, start: "2020-10-05", dept: "Vânzări", team: "Vânzări retail", manager: "paul", cc: "CC200" },
    { key: "cristian", last: "Tudor", first: "Cristian", gender: "M", born: "1979-07-19", job: "Director logistică", cor: "132404", mgmt: true, salary: 11000, start: "2016-04-04", dept: "Logistică", manager: "maria", cc: "CC300", point: "Depozit Ploiești" },
    { key: "vasile", last: "Nistor", first: "Vasile", gender: "M", born: "1983-01-27", job: "Șef depozit", cor: "432102", mgmt: true, salary: 7200, start: "2018-02-19", dept: "Logistică", team: "Depozit", manager: "cristian", cc: "CC300", point: "Depozit Ploiești", schedule: "Ture 12/24 depozit", idExpires: rel(50) },
    { key: "d1", last: "Olteanu", first: "Marian", gender: "M", born: "1988-04-30", job: "Manipulant mărfuri", cor: "933303", salary: 4200, start: "2019-11-11", dept: "Logistică", team: "Depozit", manager: "vasile", cc: "CC300", point: "Depozit Ploiești", schedule: "Ture 12/24 depozit", mode: "field" },
    { key: "d2", last: "Moldovan", first: "Daniel", gender: "M", born: "1991-09-17", job: "Operator stivuitor", cor: "834401", salary: 4600, start: "2020-07-01", dept: "Logistică", team: "Depozit", manager: "vasile", cc: "CC300", point: "Depozit Ploiești", schedule: "Ture 12/24 depozit", mode: "field" },
    { key: "d3", last: "Thapa", first: "Ramesh", gender: "M", born: "1994-02-02", job: "Manipulant mărfuri", cor: "933303", salary: 4100, start: "2024-09-02", dept: "Logistică", team: "Depozit", manager: "vasile", cc: "CC300", point: "Depozit Ploiești", schedule: "Ture 12/24 depozit", mode: "field", foreign: { citizenship: "nepaleză", permitExpires: rel(25) } },
    { key: "d4", last: "Perera", first: "Nuwan", gender: "M", born: "1996-06-21", job: "Manipulant mărfuri", cor: "933303", salary: 4100, start: "2025-02-03", dept: "Logistică", team: "Depozit", manager: "vasile", cc: "CC300", point: "Depozit Ploiești", schedule: "Ture 12/24 depozit", mode: "field", foreign: { citizenship: "srilankeză", permitExpires: rel(140) } },
    { key: "t1", last: "Ciobanu", first: "Ionuț", gender: "M", born: "1986-12-12", job: "Șofer autocamion", cor: "833201", salary: 5500, start: "2019-03-18", dept: "Logistică", team: "Transport", manager: "cristian", cc: "CC300", mode: "field", kids: [["Ciobanu Andrei", "2012-05-30"]] },
    { key: "t2", last: "Rusu", first: "Bogdan", gender: "M", born: "1990-10-10", job: "Șofer autocamion", cor: "833201", salary: 5500, start: rel(-100), dept: "Logistică", team: "Transport", manager: "cristian", cc: "CC300", mode: "field", fixedEnd: rel(80) },
    { key: "diana", last: "Matei", first: "Diana", gender: "F", born: "1982-05-23", job: "Contabil-șef", cor: "121101", mgmt: true, salary: 10500, start: "2016-09-01", dept: "Financiar-Contabilitate", team: "Contabilitate", manager: "maria", cc: "CC100", mode: "hybrid" },
    { key: "c1", last: "Voicu", first: "Andreea", gender: "F", born: "1994-03-03", job: "Contabil", cor: "241101", salary: 6200, start: "2020-01-13", dept: "Financiar-Contabilitate", team: "Contabilitate", manager: "diana", cc: "CC100", mode: "hybrid", history: [{ date: "2025-07-01", salary: 6200 }] },
    { key: "c2", last: "Pavel", first: "Sorina", gender: "F", born: "1989-11-11", job: "Economist", cor: "263106", salary: 6800, start: "2018-10-01", dept: "Financiar-Contabilitate", team: "Contabilitate", manager: "diana", cc: "CC100", mode: "telework" },
    { key: "elena", last: "Popa", first: "Elena", gender: "F", born: "1986-08-14", job: "Specialist resurse umane", cor: "242314", salary: 7000, start: "2017-02-01", dept: "Resurse Umane", team: "HR", manager: "maria", cc: "CC100" },
    { key: "radu", last: "Marinescu", first: "Radu", gender: "M", born: "1991-12-24", job: "Inspector resurse umane", cor: "333304", salary: 5600, start: "2021-05-10", dept: "Resurse Umane", team: "HR", manager: "elena", cc: "CC100" },
    { key: "sorin", last: "Ilie", first: "Sorin", gender: "M", born: "1984-04-04", job: "Șef achiziții", cor: "122102", mgmt: true, salary: 8200, start: "2019-01-07", dept: "Achiziții", team: "Achiziții", manager: "maria", cc: "CC100" },
    { key: "a1", last: "Dinu", first: "Laura", gender: "F", born: "1997-07-07", job: "Referent achiziții", cor: "333101", salary: 4700, start: "2023-01-09", dept: "Achiziții", team: "Achiziții", manager: "sorin", cc: "CC100" },
    { key: "rehired", last: "Toma", first: "Valentin", gender: "M", born: "1990-02-14", job: "Agent comercial", cor: "332203", salary: 4600, start: "2021-03-01", dept: "Vânzări", team: "Vânzări retail", manager: "paul", cc: "CC200", terminated: true },
  ];
  const beta: Emp[] = [
    { key: "ioana", last: "Dumitrescu", first: "Ioana", gender: "F", born: "1981-01-01", job: "Director general", cor: "112018", mgmt: true, salary: 16000, start: "2019-06-03", dept: "Dezvoltare" },
    { key: "dev1", last: "Pop", first: "Alexandru", gender: "M", born: "1993-03-21", job: "Programator", cor: "251201", salary: 9000, start: "2020-02-03", dept: "Dezvoltare", team: "Backend", manager: "ioana", mode: "remote" },
    { key: "sup1", last: "Crișan", first: "Bianca", gender: "F", born: "1997-12-05", job: "Operator suport clienți", cor: "422301", salary: 5000, start: "2022-09-12", dept: "Suport", team: "Suport clienți", manager: "ioana", mode: "hybrid" },
  ];
  const list = opts.which === "alfa" ? alfa : beta;
  const banks = Object.keys(RO_BANKS);
  const personIds = new Map<string, string>();

  for (const e of list) {
    serial++;
    const cnp = e.foreign && e.key === "d3" ? null : makeCnp({ gender: e.gender, birthDate: e.born, county: e.foreign ? 70 : 40, serial });
    const bank = banks[serial % banks.length];
    const iban = makeRoIban(bank, String(1000000 + serial * 7919));
    const [p] = await db
      .insert(s.person)
      .values({
        companyId,
        lastName: e.last,
        firstName: e.first,
        cnp,
        birthDate: e.born,
        gender: e.gender,
        citizenship: e.foreign?.citizenship ?? "română",
        idDocType: e.foreign ? "Pașaport" : "Carte de identitate",
        idSeries: e.foreign ? null : "RX",
        idNumber: String(400000 + serial),
        idIssuer: e.foreign ? "Autoritatea emitentă (fictiv)" : "SPCLEP (fictiv)",
        idIssuedOn: "2021-06-01",
        idExpiresOn: e.idExpires ?? "2031-06-01",
        domicileAddress: `Localitate fictivă, Str. Test nr. ${serial}`,
        personalEmail: `${e.first.toLowerCase()}.${e.last.toLowerCase()}@exemplu.test`.normalize("NFD").replace(/[̀-ͯ]/g, ""),
        personalPhone: `07${String(10000000 + serial * 37).slice(0, 8)}`,
        workEmail: `${e.first.toLowerCase()}.${e.last.toLowerCase()}@${opts.which}.test`.normalize("NFD").replace(/[̀-ͯ]/g, ""),
        educationLevel: e.mgmt ? "Universitară (licență)" : "Liceu",
        maritalStatus: e.kids ? "Căsătorit(ă)" : "Necăsătorit(ă)",
        iban,
        bankName: RO_BANKS[bank],
        residencePermitNo: e.foreign ? `RP-${serial}` : null,
        residencePermitExpiresOn: e.foreign?.permitExpires ?? null,
        workPermitNo: e.foreign ? `AV-${serial}` : null,
        workPermitIssuedOn: e.foreign ? "2024-06-01" : null,
        workPermitExpiresOn: e.foreign?.permitExpires ?? null,
      })
      .returning();
    personIds.set(e.key, p.id);
    for (const [name, born] of e.kids ?? []) {
      await db.insert(s.dependent).values({ companyId, personId: p.id, name, relation: "Copil", fromDate: born, cnp: makeCnp({ gender: "M", birthDate: born, serial: serial + 500 }) });
    }
  }

  let marca = opts.which === "alfa" ? 1000 : 2000;
  const insertContract = async (e: Emp, over: Partial<typeof s.contract.$inferInsert> = {}) => {
    marca++;
    const durationType = e.fixedEnd ? ("fixed" as const) : ("indefinite" as const);
    const functionType = e.mgmt ? ("management" as const) : ("execution" as const);
    const start = over.startDate ?? e.start;
    const rule = probationRule({ durationType, functionType, startDate: start, endDate: e.fixedEnd });
    const firstSalary = e.history?.length ? (e.history.length > 1 ? e.history[e.history.length - 2].salary : e.salary - 300) : e.salary;
    const [k] = await db
      .insert(s.contract)
      .values({
        companyId,
        personId: personIds.get(e.key)!,
        number: `${marca - (opts.which === "alfa" ? 1000 : 2000)}`,
        signedOn: addDays(start, -3),
        employeeNo: String(marca),
        durationType,
        endDate: e.fixedEnd ?? null,
        fixedTermReason: e.fixedEnd ? "art. 83 lit. b) – creșterea și/sau modificarea temporară a structurii activității" : null,
        startDate: start,
        jobTitle: e.job,
        corCode: e.cor,
        functionType,
        normType: e.part ? "part" : "full",
        hoursPerDay: e.part ?? 8,
        workScheduleId: id(sched, e.schedule ?? schedules[0].name),
        workPointId: id(points, e.point ?? points[0]?.name),
        workMode: e.mode ?? "office",
        departmentId: id(depts, e.dept),
        teamId: e.team ? (teams.find((t) => t.name === e.team && t.departmentId === id(depts, e.dept))?.id ?? null) : null,
        costCenterId: e.cc ? (ccs.find((c) => c.code === e.cc)?.id ?? null) : (ccs[0]?.id ?? null),
        managerPersonId: e.manager ? (personIds.get(e.manager) ?? null) : null,
        baseSalary: String(e.history ? firstSalary : e.salary),
        annualLeaveDays: e.mgmt ? 25 : 21,
        noticeResignationDays: e.mgmt ? 45 : 20,
        noticeDismissalDays: 20,
        probationDays: rule.maxDays,
        probationUnit: rule.unit,
        probationEndDate: probationEndDate(start, rule.maxDays, rule.unit, isHoliday),
        mealTicketValue: "40.00",
        ...over,
      })
      .returning();
    return k;
  };

  for (const e of list) {
    if (e.terminated) {
      // Re-hired person: an ended contract (stage 3 adds the termination record) and a new one.
      const old = await insertContract(e, { status: "terminated", startDate: e.start, endDate: null });
      const ended = rel(-400);
      const resigned = TERMINATION_BASES.find((b) => b.code === "art81_1")!;
      await db.insert(s.termination).values({
        companyId,
        contractId: old.id,
        terminationDate: ended,
        lastWorkedDay: addDays(ended, -1),
        basisCode: resigned.code,
        legalBasis: resigned.legal,
        category: resigned.category,
        requestNo: "112",
        requestDate: addDays(ended, -30),
        leaveDue: 3,
        leaveTaken: 3,
        checklist: Object.fromEntries(LIQUIDATION_CHECKLIST.map((c) => [c.key, true])),
        createdByName: opts.actorName,
        appliedAt: new Date(`${ended}T06:00:00Z`),
      });
      await insertContract({ ...e, terminated: false }, { startDate: rel(-200), number: "R1" });
      continue;
    }
    const k = await insertContract(e);
    let previous = Number(k.baseSalary);
    let aa = 0;
    for (const h of e.history ?? []) {
      if (h.salary === previous) continue;
      aa++;
      await db.insert(s.contractChange).values({
        companyId,
        contractId: k.id,
        field: "baseSalary",
        oldValue: previous.toFixed(2),
        newValue: h.salary.toFixed(2),
        effectiveDate: h.date,
        reason: "Evaluare anuală",
        addendumNo: aa,
        status: "applied",
        createdByName: opts.actorName,
        appliedAt: new Date(`${h.date}T08:00:00Z`),
      });
      previous = h.salary;
    }
    if (e.history?.length) await db.update(s.contract).set({ baseSalary: e.salary.toFixed(2) }).where(eq(s.contract.id, k.id));
    if (e.scheduledRaise) {
      await db.insert(s.contractChange).values({
        companyId,
        contractId: k.id,
        field: "baseSalary",
        oldValue: Number(k.baseSalary).toFixed(2),
        newValue: e.scheduledRaise.salary.toFixed(2),
        effectiveDate: e.scheduledRaise.date,
        reason: "Promovare",
        addendumNo: aa + 1,
        status: "scheduled",
        createdByName: opts.actorName,
      });
    }
  }

  if (opts.which === "alfa") {
    // Concurrent job: the accountant also works 4 h/day as sales analyst.
    const c1 = alfa.find((e) => e.key === "c1")!;
    await insertContract({ ...c1, job: "Analist vânzări", cor: "263102", dept: "Vânzări", team: "Vânzări B2B", manager: "mihai", salary: 2600, part: 4, cc: "CC200", history: undefined }, { startDate: "2024-01-08" });

    // Stage 3 events: an unpaid leave in progress, a past childcare leave and a resignation in its notice period.
    const contractOf = async (key: string) => (await db.select().from(s.contract).where(eq(s.contract.personId, personIds.get(key)!)))[0];
    const r3 = await contractOf("r3");
    const unpaid = SUSPENSION_REASONS.find((r) => r.code === "unpaid_leave")!;
    await db.insert(s.suspension).values({ companyId, contractId: r3.id, reasonCode: unpaid.code, title: unpaid.title, article: unpaid.article, legalBasis: unpaid.legal, startDate: rel(-10), plannedEndDate: rel(20), requestNo: "57", requestDate: rel(-25), createdByName: opts.actorName });
    await db.update(s.contract).set({ status: "suspended" }).where(eq(s.contract.id, r3.id));
    const b2b2 = await contractOf("b2b2");
    const child = SUSPENSION_REASONS.find((r) => r.code === "child_care")!;
    await db.insert(s.suspension).values({ companyId, contractId: b2b2.id, reasonCode: child.code, title: child.title, article: child.article, legalBasis: child.legal, startDate: "2023-09-01", plannedEndDate: "2025-08-21", resumedOn: "2025-08-22", createdByName: opts.actorName });
    const a1 = await contractOf("a1");
    const resignation = TERMINATION_BASES.find((b) => b.code === "art81_1")!;
    const requestDate = rel(-5);
    const terminationDate = proposedResignationDate(requestDate, a1.noticeResignationDays, isHoliday);
    await db.insert(s.termination).values({
      companyId,
      contractId: a1.id,
      terminationDate,
      lastWorkedDay: addDays(terminationDate, -1),
      basisCode: resignation.code,
      legalBasis: resignation.legal,
      category: resignation.category,
      requestNo: "61",
      requestDate,
      leaveDue: leaveEarned(a1.annualLeaveDays, a1.startDate, addDays(terminationDate, -1)),
      leaveTaken: 6,
      createdByName: opts.actorName,
    });

    // Company document values and a few register entries.
    await db.insert(s.documentSetting).values({ companyId, values: { data_plata_salariu: "ziua de 12 a lunii următoare", emitent_titlu: "DIRECTORULUI GENERAL" } });
    const [incoming] = await db.insert(s.register).values({ companyId, kind: "incoming", startNumber: 1 }).returning();
    const [outgoing] = await db.insert(s.register).values({ companyId, kind: "outgoing", startNumber: 300 }).returning();
    await db.insert(s.registerEntry).values([
      { companyId, registerId: incoming.id, number: 57, entryDate: rel(-25), subject: "Cerere concediu fără plată", counterpart: "Preda Roxana", personId: personIds.get("r3"), createdByName: opts.actorName },
      { companyId, registerId: incoming.id, number: 61, entryDate: requestDate, subject: "Cerere de demisie", counterpart: "Dinu Laura", personId: personIds.get("a1"), createdByName: opts.actorName },
      { companyId, registerId: outgoing.id, number: 300, entryDate: rel(-3), subject: "Răspuns solicitare ITM", counterpart: "ITM București", createdByName: opts.actorName },
    ]);

    // A medical fitness certificate that expires soon, in private storage.
    const key = crypto.randomUUID();
    const dir = path.join(opts.storageDir, key.slice(0, 2));
    await mkdir(dir, { recursive: true });
    const pdf = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj 4 0 obj<</Length 60>>stream\nBT /F1 18 Tf 72 760 Td (Fisa de aptitudine - DOCUMENT FICTIV) Tj ET\nendstream endobj 5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";
    await writeFile(path.join(dir, key), pdf, { mode: 0o600 });
    await db.insert(s.employeeDocument).values({
      companyId,
      personId: personIds.get("vasile")!,
      categoryId: cats.find((c) => c.name === "Medicina muncii")!.id,
      title: "Fișă de aptitudine",
      fileName: "fisa-aptitudine.pdf",
      storageKey: key,
      mimeType: "application/pdf",
      sizeBytes: Buffer.byteLength(pdf),
      expiresOn: rel(20),
      uploadedByName: opts.actorName,
    });
  }
  return list.length;
}
