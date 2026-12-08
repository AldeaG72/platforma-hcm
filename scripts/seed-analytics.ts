// Fictitious stage-7 data for the development database (SPEC §15.3): documents
// to acknowledge with some confirmations, and a scheduled addendum so that the
// alerts screen has something to show. Pages are rendered with pdftoppm, like
// an upload in the application.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { and, eq, ne, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../src/db/schema";
import { makePdf } from "../src/lib/dev/fake-pdf";

type Db = NodePgDatabase<typeof s>;
const exec = promisify(execFile);

async function store(storageDir: string, bytes: Uint8Array) {
  const key = randomUUID();
  const dir = path.join(storageDir, key.slice(0, 2));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, key), bytes, { mode: 0o600 });
  return key;
}

async function pages(pdf: Buffer): Promise<Buffer[]> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "hcm-seed-"));
  try {
    await writeFile(path.join(dir, "d.pdf"), pdf);
    await exec(process.env.PDFTOPPM_PATH || "pdftoppm", ["-r", "96", "-png", path.join(dir, "d.pdf"), path.join(dir, "p")]);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".png")).sort();
    return Promise.all(files.map((f) => readFile(path.join(dir, f))));
  } catch {
    console.warn("  (pdftoppm lipsește: documentele de luat la cunoștință nu au pagini)");
    return [];
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function publish(db: Db, companyId: string, storageDir: string, docId: string, version: number, text: string[], publishedByName: string, publishedAt: Date) {
  const pdf = makePdf(text);
  const storageKey = await store(storageDir, new Uint8Array(pdf));
  const pageKeys = [];
  for (const p of await pages(pdf)) pageKeys.push(await store(storageDir, new Uint8Array(p)));
  const [v] = await db.insert(s.ackDocumentVersion).values({ companyId, documentId: docId, version, fileName: `document-v${version}.pdf`, storageKey, pageKeys, note: version > 1 ? "Actualizare (exemplu fictiv)" : null, publishedByName, publishedAt }).returning();
  await db.update(s.ackDocument).set({ currentVersion: version }).where(eq(s.ackDocument.id, docId));
  return v;
}

export async function seedAnalytics(db: Db, companyId: string, opts: { actorName: string; storageDir: string; today: string }) {
  const days = (n: number) => new Date(Date.now() - n * 86_400_000);
  const contracts = await db
    .select({ c: s.contract, p: s.person })
    .from(s.contract)
    .innerJoin(s.person, eq(s.person.id, s.contract.personId))
    .where(and(eq(s.contract.companyId, companyId), ne(s.contract.status, "terminated")));
  const people = [...new Map(contracts.map((r) => [r.p.id, r.p])).values()].sort((a, b) => a.lastName.localeCompare(b.lastName, "ro"));

  // 1. SSM instruction for everybody: about two thirds confirmed; Ioana Neagu and Cosmin Barbu not yet.
  const [ssm] = await db.insert(s.ackDocument).values({ companyId, title: "Instruire SSM periodică 2026", kind: "ssm", description: "Instrucțiuni proprii de securitate și sănătate în muncă (document fictiv)." }).returning();
  const ssmV = await publish(db, companyId, opts.storageDir, ssm.id, 1, ["Instruire SSM periodica - DOCUMENT FICTIV", "Reguli generale de securitate", "Situatii de urgenta"], opts.actorName, days(40));
  const pending = new Set(["Neagu", "Barbu"]);
  let confirmed = 0;
  for (const [i, p] of people.entries()) {
    if (pending.has(p.lastName) || i % 3 === 2) continue;
    await db.insert(s.acknowledgement).values({ companyId, documentId: ssm.id, versionId: ssmV.id, version: 1, personId: p.id, secondsSpent: 60 + i * 7, pageCount: ssmV.pageKeys.length, ipAddress: "127.0.0.1", userAgent: "seed", acknowledgedAt: days(30 - (i % 20)) });
    confirmed++;
  }

  // 2. Internal rules, version 2 published recently: confirmations of version 1 are outdated.
  const [rules] = await db.insert(s.ackDocument).values({ companyId, title: "Regulament intern", kind: "internal_rules", description: "Ediția revizuită (document fictiv)." }).returning();
  const v1 = await publish(db, companyId, opts.storageDir, rules.id, 1, ["Regulament intern - DOCUMENT FICTIV", "Capitolul I"], opts.actorName, days(200));
  const v2 = await publish(db, companyId, opts.storageDir, rules.id, 2, ["Regulament intern v2 - DOCUMENT FICTIV", "Capitolul I", "Capitolul II (nou)"], opts.actorName, days(5));
  for (const [i, p] of people.entries()) {
    if (pending.has(p.lastName)) continue;
    const onV2 = i % 2 === 0;
    const v = onV2 ? v2 : v1;
    await db.insert(s.acknowledgement).values({ companyId, documentId: rules.id, versionId: v.id, version: v.version, personId: p.id, secondsSpent: 90, pageCount: v.pageKeys.length, ipAddress: "127.0.0.1", userAgent: "seed", acknowledgedAt: onV2 ? days(3) : days(190) });
  }

  // 3. A scheduled addendum (salary increase) applying in 10 days, for the alerts screen.
  const target = contracts.find((r) => r.p.lastName === "Neagu") ?? contracts[0];
  const eff = days(-10).toISOString().slice(0, 10);
  const [{ max }] = await db.select({ max: sql<number | null>`max(${s.contractChange.addendumNo})` }).from(s.contractChange).where(eq(s.contractChange.contractId, target.c.id));
  await db.insert(s.contractChange).values({ companyId, contractId: target.c.id, field: "baseSalary", oldValue: target.c.baseSalary, newValue: String(Number(target.c.baseSalary ?? 0) + 500), effectiveDate: eff, reason: "Majorare salarială (exemplu fictiv)", addendumNo: (max ?? 0) + 1, status: "scheduled", createdByName: opts.actorName });

  // 4. Two older payroll months with approved statements (fictitious amounts), so the
  // dashboard shows the real cost next to the base cost. The previous month stays
  // free for the payroll flow (stages 5–6).
  const cur = opts.today.slice(0, 7);
  const back = (n: number) => {
    const [y, m] = cur.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 - n, 1));
    return d.toISOString().slice(0, 7);
  };
  const payslipCat = (await db.select().from(s.documentCategory).where(eq(s.documentCategory.companyId, companyId))).find((c) => c.name === "Fluturași");
  const r2 = (x: number) => Math.round(x * 100) / 100;
  for (const [n, extra] of [[3, 0.03], [2, 0.05]] as const) {
    const month = back(n);
    // Realistic order: package downloaded, statement uploaded, then approved by HR.
    const approvedAt = days(n * 30 - 25);
    const [pm] = await db
      .insert(s.payrollMonth)
      .values({ companyId, month, status: "approved", downloadedAt: days(n * 30 - 21), approvedAt, approvedByName: opts.actorName, createdAt: days(n * 30 - 20) })
      .returning();
    const [st] = await db
      .insert(s.payrollStatement)
      .values({ companyId, payrollMonthId: pm.id, fileName: `Stat_${month}_fictiv.xlsx`, uploadedByName: "Furnizor (fictiv)", uploadedByRole: "provider", createdAt: days(n * 30 - 23) })
      .returning();
    const inMonth = contracts.filter((r) => r.c.startDate.slice(0, 7) <= month);
    const lines = inMonth.map((r, i) => {
      const base = Number(r.c.baseSalary ?? 0);
      const gross = r2(base * (1 + extra + (i % 4) * 0.02)); // bonuses / overtime, fictitious
      // Simplified Romanian contributions (fictitious, not a payroll calculation): CAS 25%, CASS 10%, tax 10%.
      const cas = r2(gross * 0.25);
      const cass = r2(gross * 0.1);
      const incomeTax = r2((gross - cas - cass) * 0.1);
      const net = r2(gross - cas - cass - incomeTax);
      const cam = r2(gross * 0.0225);
      return { companyId, statementId: st.id, contractId: r.c.id, employeeNo: r.c.employeeNo, name: `${r.p.lastName} ${r.p.firstName}`, baseSalary: base, gross, cas, cass, incomeTax, net, deductions: 0, payable: net, cam, totalCost: r2(gross + cam) };
    });
    if (lines.length) await db.insert(s.payrollStatementLine).values(lines);

    // Published payslips (fictitious PDFs), so employees see them under "Documentele mele".
    for (const r of inMonth) {
      const line = lines.find((l) => l.contractId === r.c.id)!;
      const pdf = makePdf([`Fluturas de salariu ${month} - DOCUMENT FICTIV`, `${r.p.lastName} ${r.p.firstName}, marca ${r.c.employeeNo}`, `Brut ${line.gross} lei, net ${line.net} lei`]);
      const key = await store(opts.storageDir, pdf);
      const title = `Fluturaș ${month}`;
      const fileName = `${r.c.employeeNo}_fluturas_${month}.pdf`;
      const [doc] = payslipCat
        ? await db
            .insert(s.employeeDocument)
            .values({ companyId, personId: r.p.id, categoryId: payslipCat.id, title, fileName, storageKey: key, mimeType: "application/pdf", sizeBytes: pdf.length, uploadedByName: "Furnizor (fictiv) (furnizor payroll)" })
            .returning()
        : [];
      await db.insert(s.payrollFile).values({ companyId, payrollMonthId: pm.id, kind: "payslip", title, fileName, storageKey: key, sizeBytes: pdf.length, contractId: r.c.id, status: doc ? "published" : "pending", documentId: doc?.id ?? null, uploadedByName: "Furnizor (fictiv)", publishedAt: doc ? approvedAt : null, createdAt: approvedAt });
    }
  }

  return { documents: 2, confirmed };
}
