import "server-only";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { and, asc, desc, eq, inArray, max, sql } from "drizzle-orm";
import mammoth from "mammoth";
import { withContext, type Tx } from "@/db/context";
import {
  documentRequest,
  company,
  contract,
  contractChange,
  department,
  documentCategory,
  documentSetting,
  documentTemplate,
  generatedDocument,
  leaveRequest,
  leaveType,
  person,
  register,
  registerEntry,
  suspension,
  termination,
  workPoint,
  workSchedule,
} from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { formatRo, type IsoDate } from "@/lib/dates";
import { durationText, REGISTER_LABELS, terminationBasis, type RegisterKind } from "@/lib/employment-events";
import { CONTRACT_FIELDS, fullName, type ContractField } from "@/lib/personnel-labels";
import { PROBATION_UNIT_LABELS } from "@/lib/probation";
import {
  DOCUMENT_SETTINGS,
  FIELD_LABELS,
  TELEWORK_FIELDS,
  TEMPLATES,
  isTemplateCode,
  type ManualField,
  type TemplateCode,
} from "@/lib/template-catalog";
import { readPrivateFile, removePrivateFile, uploadDocument, writePrivateFile } from "./documents";
import { ensureDocumentCategories, todayIso, toColumnValue } from "./personnel";
import { renderDocx, templateTags, TemplateError, type TemplateData } from "./templates/render";

// Document generation (SPEC §6.3): values come from the platform, HR adds the
// few that only exist on paper (decision number, COR denomination…), the file
// is rendered in memory on every download and only the log entry is stored.

const exec = promisify(execFile);
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// ---------------------------------------------------------------- templates

const defaultTemplatePath = (code: TemplateCode) => path.resolve(process.cwd(), "templates", TEMPLATES[code].file);

async function activeCompanyTemplate(tx: Tx, code: TemplateCode) {
  const [row] = await tx
    .select()
    .from(documentTemplate)
    .where(and(eq(documentTemplate.code, code), eq(documentTemplate.isActive, true)))
    .orderBy(desc(documentTemplate.version))
    .limit(1);
  return row ?? null;
}

/** The template bytes of a given version (0 = platform default). */
async function templateBytes(tx: Tx, code: TemplateCode, version?: number): Promise<{ bytes: Buffer; version: number }> {
  if (version === 0) return { bytes: await readFile(defaultTemplatePath(code)), version: 0 };
  const row =
    version === undefined
      ? await activeCompanyTemplate(tx, code)
      : ((await tx.select().from(documentTemplate).where(and(eq(documentTemplate.code, code), eq(documentTemplate.version, version))))[0] ?? null);
  if (!row && version !== undefined) throw new Error("Template version not found");
  if (!row) return { bytes: await readFile(defaultTemplatePath(code)), version: 0 };
  return { bytes: await readPrivateFile(row.storageKey), version: row.version };
}

/** Company fields shared by all templates (employer and representative). */
export function companyValues(co: typeof company.$inferSelect): Record<string, string> {
  return {
    angajator_denumire: co.name,
    angajator_sediu: co.registeredOffice,
    angajator_reg_com: co.tradeRegisterNo,
    angajator_cui: co.cui,
    reprezentant_nume: co.legalRepName,
    reprezentant_calitate: co.legalRepTitle,
    director_nume: co.directorName ?? co.legalRepName,
  };
}

/** Renders the company's active version of a template with the given values (company-level documents). */
export async function renderCompanyTemplate(tx: Tx, code: TemplateCode, data: Record<string, unknown>) {
  const tpl = await templateBytes(tx, code);
  return { bytes: renderDocx(tpl.bytes, data), version: tpl.version };
}

export async function listTemplates(companyId: string) {
  const own = await withContext({ companyId }, (tx) => tx.select().from(documentTemplate).orderBy(asc(documentTemplate.code), desc(documentTemplate.version)));
  return Object.values(TEMPLATES).map((t) => {
    const versions = own.filter((v) => v.code === t.code);
    const active = versions.find((v) => v.isActive) ?? null;
    return { ...t, versions, active };
  });
}

export type TemplateUploadResult = { ok: true; version: number; warnings: string[] } | { ok: false; error: string };

/**
 * A company's own version of a template. It must keep the platform's fields:
 * unknown fields are refused (they would print empty), missing ones are reported.
 */
export async function uploadTemplate(actor: AuditActor, companyId: string, code: string, file: File | null, note: string): Promise<TemplateUploadResult> {
  if (!isTemplateCode(code)) return { ok: false, error: "Model necunoscut." };
  if (!file || file.size === 0) return { ok: false, error: "Alegeți fișierul Word (.docx)." };
  if (file.size > 5 * 1024 * 1024) return { ok: false, error: "Fișierul depășește 5 MB." };
  const bytes = Buffer.from(await file.arrayBuffer());
  let tags: ReturnType<typeof templateTags>;
  try {
    tags = templateTags(bytes);
  } catch (e) {
    return { ok: false, error: e instanceof TemplateError ? e.message : "Fișierul nu a putut fi citit." };
  }
  const reference = templateTags(await readFile(defaultTemplatePath(code)));
  const known = new Set([...reference.fields, ...reference.sections, ...(code === "contract" || code === "addendum" ? TELEWORK_FIELDS.map((f) => f.key) : [])]);
  const unknown = [...tags.fields, ...tags.sections].filter((f) => !known.has(f));
  if (unknown.length) return { ok: false, error: `Câmpuri necunoscute: ${unknown.map((f) => `{{${f}}}`).join(", ")}. Folosiți doar câmpurile din modelul implicit.` };
  const present = new Set([...tags.fields, ...tags.sections]);
  const missing = [...reference.fields, ...reference.sections].filter((f) => !present.has(f));
  const key = await writePrivateFile(bytes);
  try {
    const version = await withContext({ companyId }, async (tx) => {
      const [{ v }] = await tx.select({ v: max(documentTemplate.version) }).from(documentTemplate).where(eq(documentTemplate.code, code));
      const next = (v ?? 0) + 1;
      await tx.update(documentTemplate).set({ isActive: false }).where(eq(documentTemplate.code, code));
      await tx.insert(documentTemplate).values({
        companyId,
        code,
        version: next,
        fileName: path.basename(file.name).slice(0, 150),
        storageKey: key,
        sizeBytes: bytes.length,
        note: note.trim().slice(0, 300) || null,
        uploadedById: actor.userId,
        uploadedByName: actor.name,
      });
      await recordAudit(tx, actor, { companyId, action: "template.uploaded", entityType: "document_template", entityId: code, summary: `${TEMPLATES[code].title} – versiunea ${next}` });
      return next;
    });
    return { ok: true, version, warnings: missing.length ? [`Modelul nu folosește: ${missing.map((f) => `{{${f}}}`).join(", ")}.`] : [] };
  } catch (e) {
    await removePrivateFile(key);
    throw e;
  }
}

/** Makes a version the one in use; version 0 goes back to the platform default. */
export async function activateTemplateVersion(actor: AuditActor, companyId: string, code: string, version: number) {
  if (!isTemplateCode(code)) return;
  await withContext({ companyId }, async (tx) => {
    await tx.update(documentTemplate).set({ isActive: false }).where(eq(documentTemplate.code, code));
    if (version > 0) await tx.update(documentTemplate).set({ isActive: true }).where(and(eq(documentTemplate.code, code), eq(documentTemplate.version, version)));
    await recordAudit(tx, actor, {
      companyId,
      action: "template.activated",
      entityType: "document_template",
      entityId: code,
      summary: `${TEMPLATES[code].title} – ${version > 0 ? `versiunea ${version}` : "modelul implicit"}`,
    });
  });
}

export async function templateFile(companyId: string, code: string, version: number) {
  if (!isTemplateCode(code)) return null;
  try {
    const t = await withContext({ companyId }, (tx) => templateBytes(tx, code, version));
    return { bytes: t.bytes, fileName: version > 0 ? `${TEMPLATES[code].file.replace(/\.docx$/, "")}_v${version}.docx` : TEMPLATES[code].file };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- settings

export async function getDocumentSettings(companyId: string, tx?: Tx): Promise<Record<string, string>> {
  const read = async (t: Tx) => (await t.select().from(documentSetting))[0]?.values ?? {};
  const own = tx ? await read(tx) : await withContext({ companyId }, read);
  return Object.fromEntries(DOCUMENT_SETTINGS.map((s) => [s.key, own[s.key]?.trim() || s.default]));
}

export async function saveDocumentSettings(actor: AuditActor, companyId: string, raw: Record<string, unknown>) {
  const values = Object.fromEntries(DOCUMENT_SETTINGS.map((s) => [s.key, String(raw[s.key] ?? "").trim().slice(0, 1000)]));
  await withContext({ companyId }, async (tx) => {
    await tx
      .insert(documentSetting)
      .values({ companyId, values })
      .onConflictDoUpdate({ target: documentSetting.companyId, set: { values, updatedAt: new Date() } });
    await recordAudit(tx, actor, { companyId, action: "document_settings.updated", entityType: "company", entityId: companyId, summary: "Valori pentru documente" });
  });
}

// ---------------------------------------------------------------- values

const ro = (d: IsoDate | null | undefined) => (d ? formatRo(d) : "");
const money = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === "" ? "" : Number(v).toLocaleString("ro-RO", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV"];

/** How the work mode is written in contract clause E.2 (wording "de confirmat"). */
const WORK_MODE_CLAUSE: Record<string, string> = {
  office: "activitate la punctul de lucru al angajatorului",
  field: "activitate pe teren, cu deplasări în interesul serviciului",
  hybrid: "hibrid – telemuncă și activitate la punctul de lucru al angajatorului",
  telework: "telemuncă",
  remote: "muncă la domiciliu",
};
const isTelework = (mode: string) => mode === "hybrid" || mode === "telework";

type ContractRow = typeof contract.$inferSelect;
type PersonRow = typeof person.$inferSelect;

async function contractContext(tx: Tx, contractId: string) {
  const [c] = await tx.select().from(contract).where(eq(contract.id, contractId));
  if (!c) return null;
  const [p] = await tx.select().from(person).where(eq(person.id, c.personId));
  const [co] = await tx.select().from(company).where(eq(company.id, c.companyId));
  return { c, p, co };
}

async function contractValues(tx: Tx, c: ContractRow) {
  const [wp] = c.workPointId ? await tx.select().from(workPoint).where(eq(workPoint.id, c.workPointId)) : [];
  const [ws] = c.workScheduleId ? await tx.select().from(workSchedule).where(eq(workSchedule.id, c.workScheduleId)) : [];
  const [dep] = c.departmentId ? await tx.select().from(department).where(eq(department.id, c.departmentId)) : [];
  const hours = c.hoursPerDay;
  const pause = ws?.breakMinutes ? `${ws.breakMinutes} de minute` : "";
  let program = "";
  if (ws?.kind === "fixed" && ws.startTime && ws.endTime) {
    program = `programul de lucru este în intervalul orar ${ws.startTime} – ${ws.endTime}${pause ? `, cu ${pause} pauză de masă` : ""}`;
  } else if (ws?.kind === "shifts") program = "în ture, conform graficului de lucru comunicat de angajator";
  else if (ws?.kind === "individual") program = "individualizat, stabilit cu acordul salariatului, în condițiile legii";
  const probation =
    c.probationDays > 0 ? `${c.probationDays} ${c.probationDays === 1 ? "zi" : "zile"} ${PROBATION_UNIT_LABELS[c.probationUnit]}` : "";
  return {
    cim_numar: c.number,
    cim_data: ro(c.signedOn),
    marca: c.employeeNo,
    functie: c.jobTitle,
    cod_cor: c.corCode,
    data_inceput: ro(c.startDate),
    data_sfarsit: ro(c.endDate),
    daca_nedeterminata: c.durationType === "indefinite",
    daca_determinata: c.durationType === "fixed",
    motiv_durata_determinata: c.fixedTermReason ?? "",
    cim_durata: c.durationType === "fixed" ? `determinată, până la ${ro(c.endDate)}` : "nedeterminată",
    perioada_proba: probation || "0 zile (fără perioadă de probă)",
    punct_lucru: wp?.name ?? "",
    punct_lucru_nou: wp?.name ?? "",
    punct_lucru_adresa: wp?.address ?? "",
    departament: dep?.name ?? "",
    mod_lucru: WORK_MODE_CLAUSE[c.workMode] ?? c.workMode,
    daca_telemunca: isTelework(c.workMode),
    program_lucru: program,
    program_inceput: ws?.startTime ?? "",
    program_sfarsit: ws?.endTime ?? "",
    pauza_masa: pause,
    norma: c.normType === "full" ? "O normă întreagă" : `Normă parțială de ${hours} ${hours === 1 ? "oră" : "ore"}/zi`,
    ore_zi: String(hours),
    ore_saptamana: String(hours * 5),
    zile_lucru: ws?.workDays || "luni până vineri",
    salariu_baza: money(c.baseSalary),
    zile_co: String(c.annualLeaveDays),
    preaviz_concediere: String(c.noticeDismissalDays),
    preaviz_demisie: String(c.noticeResignationDays),
  };
}

function partyValues(co: typeof company.$inferSelect, p: PersonRow, settings: Record<string, string>) {
  return {
    angajator_denumire: co.name,
    angajator_sediu: co.registeredOffice,
    angajator_reg_com: co.tradeRegisterNo,
    angajator_cui: co.cui,
    reprezentant_nume: co.legalRepName,
    reprezentant_calitate: co.legalRepTitle,
    director_nume: co.directorName ?? co.legalRepName,
    tribunal: co.competentCourt ?? "",
    angajat_nume: fullName(p),
    angajat_nume_familie: p.lastName,
    angajat_prenume: p.firstName,
    angajat_domiciliu: p.domicileAddress ?? "",
    ci_serie: p.idSeries ?? "",
    ci_numar: p.idNumber ?? "",
    ci_emitent: p.idIssuer ?? "",
    ci_data: ro(p.idIssuedOn),
    cnp: p.cnp ?? "",
    ...settings,
  };
}

/** Addendum blocks (SPEC §6.4): one clause block per kind of change, numbered I, II, III… */
function addendumBlocks(changed: Set<ContractField>, v: Awaited<ReturnType<typeof contractValues>>, c: ContractRow, extra: { functie_noua_denumire_cor?: string }) {
  let n = 0;
  const next = () => ROMAN[n++] ?? String(n);
  const out: TemplateData = {};
  const has = (...f: ContractField[]) => f.some((x) => changed.has(x));
  if (has("baseSalary")) out.bloc_salariu = { nr: next(), salariu_nou: v.salariu_baza };
  if (has("jobTitle", "corCode", "functionType"))
    out.bloc_functie = { nr: next(), nr2: next(), functie_noua: v.functie, cod_cor_nou: v.cod_cor, functie_noua_denumire_cor: extra.functie_noua_denumire_cor || v.functie };
  if (has("workPointId")) out.bloc_loc_munca = { nr: next(), punct_lucru_nou: v.punct_lucru, punct_lucru_adresa: v.punct_lucru_adresa };
  if (has("workMode")) out.bloc_mod_lucru = isTelework(c.workMode) ? { nr: next(), nr2: next(), mod_lucru_nou: v.mod_lucru } : { nr: next(), mod_lucru_nou: v.mod_lucru };
  if (has("workScheduleId", "normType", "hoursPerDay")) out.bloc_program = { nr: next(), nr2: next() };
  if (has("durationType", "endDate", "fixedTermReason"))
    out.bloc_durata = { nr: next(), durata_noua: c.durationType === "fixed" ? `determinată, până la data de ${v.data_sfarsit}, pentru ${v.motiv_durata_determinata}` : "nedeterminată" };
  if (has("annualLeaveDays")) out.bloc_concediu = { nr: next(), zile_co_nou: v.zile_co };
  if (has("noticeResignationDays", "noticeDismissalDays")) out.bloc_preaviz = { nr: next(), preaviz_concediere_nou: v.preaviz_concediere, preaviz_demisie_nou: v.preaviz_demisie };
  const other: { nr: string; text: string }[] = [];
  if (has("mealTicketValue"))
    other.push({
      nr: next(),
      text: c.mealTicketValue ? `Salariatul beneficiază de tichete de masă cu valoarea nominală de ${money(c.mealTicketValue)} lei/tichet, în condițiile legii.` : "Salariatul nu mai beneficiază de tichete de masă.",
    });
  out.alte_clauze = other;
  return { blocks: out, count: n };
}

export type GenerationSource = { code: TemplateCode; contractId: string; addendumNo?: number; suspensionId?: string; terminationId?: string; leaveRequestId?: string; documentRequestId?: string };

export type Prepared = {
  code: TemplateCode;
  title: string;
  personId: string;
  personName: string;
  contractId: string;
  data: TemplateData;
  manual: (ManualField & { value: string })[];
  missing: string[];
  warnings: string[];
  sourceKind: string;
  sourceId: string | null;
  addendumNo: number | null;
};

/** Collects the values for a document and reports what is missing (SPEC §6.3). */
async function prepareIn(tx: Tx, companyId: string, src: GenerationSource): Promise<Prepared | null> {
  const ctx = await contractContext(tx, src.contractId);
  if (!ctx) return null;
  const { p, co } = ctx;
  let c = ctx.c;
  const settings = await getDocumentSettings(companyId, tx);
  const tpl = TEMPLATES[src.code];
  const today = todayIso();
  const warnings: string[] = [];
  const defaults: Record<string, string> = { data_decizie: today, data_nota: today, emitent_titlu: settings.emitent_titlu };
  let data: TemplateData = {};
  let title = tpl.title;
  let sourceKind: string = src.code;
  let sourceId: string | null = null;
  let addendumNo: number | null = null;
  let telework = false;

  if (src.code === "addendum") {
    if (!src.addendumNo) return null;
    const changes = await tx
      .select()
      .from(contractChange)
      .where(and(eq(contractChange.contractId, c.id), eq(contractChange.addendumNo, src.addendumNo)));
    if (!changes.length) return null;
    // The addendum shows the contract as it is once its own changes apply.
    const overlay: Partial<ContractRow> = {};
    for (const ch of changes) if (ch.field in CONTRACT_FIELDS) Object.assign(overlay, { [ch.field]: toColumnValue(ch.field as ContractField, ch.newValue) });
    c = { ...c, ...overlay };
    const v = await contractValues(tx, c);
    const effective = changes[0].effectiveDate;
    const { blocks } = addendumBlocks(new Set(changes.map((ch) => ch.field as ContractField)), v, c, {});
    data = { ...v, ...blocks, aa_numar: String(src.addendumNo), data_aplicare: ro(effective), data_aplicare_iso: effective };
    title = `Act adițional AA${src.addendumNo} – ${v.cim_numar}`;
    sourceKind = "addendum";
    addendumNo = src.addendumNo;
    telework = Boolean(blocks.bloc_mod_lucru) && isTelework(c.workMode);
    defaults.aa_data = today < effective ? today : "";
    if (changes.some((ch) => ch.field === "jobTitle" || ch.field === "corCode" || ch.field === "functionType")) defaults.functie_noua_denumire_cor = c.jobTitle;
    if (effective <= today) warnings.push(`Data aplicării (${ro(effective)}) a trecut sau este azi: actul adițional trebuie încheiat înainte de aplicarea modificării.`);
  } else {
    data = await contractValues(tx, c);
    if (src.code === "contract") {
      title = `Contract individual de muncă nr. ${c.number}`;
      telework = isTelework(c.workMode);
      // The COR name HR typed last time for the same code, otherwise the job title.
      const [prev] = await tx
        .select({ name: sql<string>`${generatedDocument.data}->>'denumire_cor'` })
        .from(generatedDocument)
        .where(and(sql`${generatedDocument.data}->>'cod_cor' = ${c.corCode}`, sql`coalesce(${generatedDocument.data}->>'denumire_cor', '') <> ''`))
        .orderBy(desc(generatedDocument.createdAt))
        .limit(1);
      defaults.denumire_cor = prev?.name || c.jobTitle;
    }
  }

  if (src.code === "suspension" || src.code === "resumption") {
    const [s] = src.suspensionId ? await tx.select().from(suspension).where(and(eq(suspension.id, src.suspensionId), eq(suspension.contractId, c.id))) : [];
    if (!s) return null;
    sourceKind = src.code;
    sourceId = s.id;
    Object.assign(data, {
      tip_suspendare_titlu: s.title,
      motiv_suspendare: `suspendarea contractului individual de muncă ${s.title}`,
      articol_codul_muncii: s.article,
      temei_legal_suspendare: s.legalBasis,
      data_inceput_suspendare: ro(s.startDate),
      data_sfarsit_suspendare: ro(s.plannedEndDate),
      durata_suspendare: durationText(s.startDate, s.plannedEndDate),
      nr_cerere: s.requestNo ?? "",
      data_cerere: ro(s.requestDate),
      data_reluare: ro(s.resumedOn),
    });
    if (src.code === "suspension") title = `Decizie de suspendare – ${fullName(p)}`;
    else {
      title = `Decizie de încetare a suspendării – ${fullName(p)}`;
      defaults.motiv_reluare = s.requestNo ? `cererea înregistrată sub nr. ${s.requestNo}` : "încetarea cauzei care a determinat suspendarea";
    }
  }

  if (src.code === "termination" || src.code === "liquidation" || src.code === "probation_notice") {
    const [t] = src.terminationId ? await tx.select().from(termination).where(and(eq(termination.id, src.terminationId), eq(termination.contractId, c.id))) : [];
    if (!t) return null;
    sourceKind = src.code;
    sourceId = t.id;
    const basis = terminationBasis(t.basisCode);
    const debts = Object.fromEntries(Object.entries(t.debts).map(([k, v]) => [k, v ? `${money(v)} lei` : "—"]));
    Object.assign(data, debts, {
      data_incetare: ro(t.terminationDate),
      ultima_zi_lucrata: ro(t.lastWorkedDay),
      temei_legal_text: t.legalBasis,
      zile_co_compensat: String(t.leaveToCompensate),
      daca_co_compensat: t.leaveToCompensate > 0,
      zile_co_cuvenite: String(t.leaveDue),
      zile_co_efectuate: String(t.leaveTaken),
      sold_co: String(t.leaveDue - t.leaveTaken),
      zile_cfp: String(t.unpaidLeaveDays),
      zile_absente: String(t.unexcusedAbsenceDays),
      zile_cm: String(t.sickLeaveDays),
      an_curent: t.lastWorkedDay.slice(0, 4),
      titluri: [],
    });
    if (src.code === "termination") {
      title = `Dispoziție de încetare – ${fullName(p)}`;
      defaults.temei_documente = t.requestNo
        ? `${basis?.usesNotice || t.basisCode === "art81_8" ? "Cererea de demisie" : "Cererea"} nr. ${t.requestNo}${t.requestDate ? ` din ${ro(t.requestDate)}` : ""}`
        : basis?.label ?? "";
    } else if (src.code === "liquidation") title = `Notă de lichidare – ${fullName(p)}`;
    else title = `Notificare de încetare în perioada de probă – ${fullName(p)}`;
  }

  if (src.code.startsWith("leave_")) {
    // Leave requests (SPEC §6.10): the values come from the request in the platform.
    const [r] = src.leaveRequestId
      ? await tx
          .select({ r: leaveRequest, typeName: leaveType.name, typeKey: leaveType.key })
          .from(leaveRequest)
          .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
          .where(and(eq(leaveRequest.id, src.leaveRequestId), eq(leaveRequest.contractId, c.id)))
      : [];
    if (!r) return null;
    const [manager] = c.managerPersonId ? await tx.select().from(person).where(eq(person.id, c.managerPersonId)) : [];
    sourceKind = "leave_request";
    sourceId = r.r.id;
    const created = r.r.createdAt.toLocaleDateString("sv-SE", { timeZone: "Europe/Bucharest" });
    Object.assign(data, {
      nr_zile: String(r.r.days),
      data_inceput: ro(r.r.startDate),
      data_sfarsit: ro(r.r.endDate),
      data_cerere: ro(created),
      manager_nume: manager ? fullName(manager) : "",
      copil_relatie: r.r.eventRelation ?? "",
      ruda_decedata: r.r.eventRelation ?? "",
      data_eveniment: ro(r.r.eventDate),
      daca_puericultura: false,
      zile_puericultura: "",
      puericultura_inceput: "",
      puericultura_sfarsit: "",
      nr_inregistrare: "",
      data_inregistrare: "",
    });
    title = `Cerere ${r.typeName.charAt(0).toLowerCase()}${r.typeName.slice(1)} – ${fullName(p)}`;
  }

  if (src.documentRequestId) {
    // Certificates asked for by the employee (SPEC §6.13): purpose from the request.
    const [r] = await tx
      .select()
      .from(documentRequest)
      .where(and(eq(documentRequest.id, src.documentRequestId), eq(documentRequest.contractId, c.id)));
    if (!r) return null;
    sourceKind = "document_request";
    sourceId = r.id;
    Object.assign(data, { scop_adeverinta: r.purpose ?? "", daca_detalii: false, nr_inregistrare: "", data_inregistrare: "", data_emitere: ro(today) });
    title = `${tpl.title} – ${fullName(p)}`;
  }

  data = { ...partyValues(co, p, settings), ...data };
  if (src.code === "suspension" || src.code === "resumption") data.termen_contestare = settings.termen_contestare;

  const manualFields: ManualField[] = [...tpl.manual, ...(telework ? TELEWORK_FIELDS : [])];
  const manual = manualFields.map((f) => ({ ...f, value: defaults[f.key] ?? settings[f.key] ?? "" }));
  const missing = tpl.required.filter((f) => !String(data[f] ?? "").trim()).map((f) => FIELD_LABELS[f] ?? f);
  if (!p.cnp && tpl.required.includes("cnp")) warnings.push("Persoana nu are CNP: în document rămâne gol.");
  return { code: src.code, title, personId: p.id, personName: fullName(p), contractId: c.id, data, manual, missing, warnings, sourceKind, sourceId, addendumNo };
}

export async function prepareDocument(companyId: string, src: GenerationSource) {
  return withContext({ companyId }, (tx) => prepareIn(tx, companyId, src));
}

export type GenerateInput = GenerationSource & {
  manual: Record<string, string>;
  register?: { kind: RegisterKind; number: number; confirmDuplicate: boolean } | null;
};

export type GenerateResult = { ok: true; id: string } | { ok: false; message: string; fieldErrors?: Record<string, string[]>; duplicate?: boolean };

/** Writes the log entry (and the register entry, if asked). The file itself is built on download. */
export async function generateDocument(actor: AuditActor, companyId: string, input: GenerateInput): Promise<GenerateResult> {
  return withContext({ companyId }, async (tx) => {
    const prep = await prepareIn(tx, companyId, input);
    if (!prep) return { ok: false, message: "Documentul nu poate fi generat pentru această selecție." };
    if (prep.missing.length) return { ok: false, message: `Lipsesc date: ${prep.missing.join(", ")}.` };
    const fieldErrors: Record<string, string[]> = {};
    const values: Record<string, string> = {};
    for (const f of prep.manual) {
      const v = String(input.manual[f.key] ?? "").trim().slice(0, 2000);
      if (f.required && !v) fieldErrors[f.key] = ["Câmp obligatoriu."];
      if (f.date && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) fieldErrors[f.key] = ["Dată invalidă."];
      values[f.key] = f.date ? ro(v) : v;
    }
    if (input.code === "addendum" && input.manual.aa_data && String(prep.data.data_aplicare_iso) <= input.manual.aa_data && !fieldErrors.aa_data) {
      fieldErrors.aa_data = ["Actul adițional trebuie încheiat înainte de data aplicării."];
    }
    if (input.register) {
      if (!Number.isInteger(input.register.number) || input.register.number < 1) fieldErrors.registerNumber = ["Introduceți un număr valid."];
    }
    if (Object.keys(fieldErrors).length) return { ok: false, message: "Verificați câmpurile marcate.", fieldErrors };

    const data: TemplateData = { ...prep.data, ...values };
    // Requests are registered when received: the template shows the register number and date.
    if (input.register && "nr_inregistrare" in data) {
      data.nr_inregistrare = String(input.register.number);
      data.data_inregistrare = ro(todayIso());
    }
    // Block-scoped values (addendum) must see the HR values too.
    if (data.bloc_functie && values.functie_noua_denumire_cor) (data.bloc_functie as Record<string, unknown>).functie_noua_denumire_cor = values.functie_noua_denumire_cor;
    const tpl = await templateBytes(tx, input.code);
    try {
      renderDocx(tpl.bytes, data); // fail now, not at download time
    } catch (e) {
      return { ok: false, message: e instanceof TemplateError ? e.message : "Modelul nu a putut fi completat." };
    }

    let registerId: string | null = null;
    // The contract number is registered when the contract is saved: generating the document links to that entry.
    let ownEntryId: string | null = null;
    if (input.register) {
      const reg = await ensureRegister(tx, companyId, input.register.kind);
      const sameNumber = await tx
        .select({ id: registerEntry.id, personId: registerEntry.personId, generatedDocumentId: registerEntry.generatedDocumentId })
        .from(registerEntry)
        .where(and(eq(registerEntry.registerId, reg.id), eq(registerEntry.number, input.register.number)));
      ownEntryId = sameNumber.find((e) => e.personId === prep.personId && !e.generatedDocumentId)?.id ?? null;
      const dup = sameNumber.some((e) => e.id !== ownEntryId);
      if (dup && !input.register.confirmDuplicate) {
        return { ok: false, duplicate: true, message: `Numărul ${input.register.number} există deja în registrul ${REGISTER_LABELS[input.register.kind]}. Bifați confirmarea dacă vreți totuși să-l folosiți.`, fieldErrors: { registerNumber: ["Număr deja folosit."] } };
      }
      registerId = reg.id;
    }

    const [row] = await tx
      .insert(generatedDocument)
      .values({
        companyId,
        personId: prep.personId,
        contractId: prep.contractId,
        templateCode: input.code,
        templateVersion: tpl.version,
        title: prep.title,
        data,
        addendumNo: prep.addendumNo,
        sourceKind: prep.sourceKind,
        sourceId: prep.sourceId,
        createdById: actor.userId,
        createdByName: actor.name,
      })
      .returning({ id: generatedDocument.id });
    if (ownEntryId) {
      await tx.update(registerEntry).set({ generatedDocumentId: row.id }).where(eq(registerEntry.id, ownEntryId));
    } else if (registerId && input.register) {
      await tx.insert(registerEntry).values({
        companyId,
        registerId,
        number: input.register.number,
        entryDate: todayIso(),
        subject: prep.title,
        counterpart: prep.personName,
        personId: prep.personId,
        generatedDocumentId: row.id,
        createdById: actor.userId,
        createdByName: actor.name,
      });
    }
    await recordAudit(tx, actor, { companyId, action: "generated_document.created", entityType: "generated_document", entityId: row.id, summary: prep.title });
    return { ok: true, id: row.id };
  });
}

export async function ensureRegister(tx: Tx, companyId: string, kind: RegisterKind) {
  const [existing] = await tx.select().from(register).where(eq(register.kind, kind));
  if (existing) return existing;
  const [created] = await tx.insert(register).values({ companyId, kind }).onConflictDoNothing().returning();
  return created ?? (await tx.select().from(register).where(eq(register.kind, kind)))[0];
}

// ---------------------------------------------------------------- output

const safeName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._ -]+/g, "_").replace(/\s+/g, "_").slice(0, 120);

/** Rebuilds the .docx of a logged document. Moves it to "așteaptă copia semnată" on first download. */
export async function renderGenerated(actor: AuditActor, companyId: string, id: string, opts: { markDownloaded: boolean }) {
  return withContext({ companyId }, async (tx) => {
    const [g] = await tx.select().from(generatedDocument).where(and(eq(generatedDocument.id, id), eq(generatedDocument.companyId, companyId)));
    if (!g || !isTemplateCode(g.templateCode)) return null;
    const tpl = await templateBytes(tx, g.templateCode, g.templateVersion);
    const bytes = renderDocx(tpl.bytes, g.data);
    if (opts.markDownloaded && g.status === "generated") {
      await tx.update(generatedDocument).set({ status: "awaiting_signature", firstDownloadedAt: new Date() }).where(eq(generatedDocument.id, g.id));
      await recordAudit(tx, actor, { companyId, action: "generated_document.downloaded", entityType: "generated_document", entityId: g.id, summary: g.title });
    }
    return { bytes, fileName: `${safeName(g.title)}.docx`, title: g.title, mime: DOCX_MIME };
  });
}

/** HTML preview of a .docx (for the preview page and direct printing). */
export async function docxToHtml(bytes: Buffer): Promise<string> {
  const { value } = await mammoth.convertToHtml({ buffer: bytes });
  return value;
}

/** PDF through LibreOffice when it is installed on the server; null otherwise. */
export async function docxToPdf(bytes: Buffer): Promise<Buffer | null> {
  return officeToPdf(bytes, "docx");
}

/** PDF of a Word or Excel file through LibreOffice; null when it is not installed. */
export async function officeToPdf(bytes: Buffer, ext: "docx" | "xlsx"): Promise<Buffer | null> {
  const bin = process.env.SOFFICE_PATH || "soffice";
  const dir = await mkdtemp(path.join(os.tmpdir(), "hcm-pdf-"));
  try {
    const src = path.join(dir, `document.${ext}`);
    await writeFile(src, bytes, { mode: 0o600 });
    await exec(bin, ["--headless", "--norestore", `-env:UserInstallation=file://${dir}/profile`, "--convert-to", "pdf", "--outdir", dir, src], { timeout: 60_000 });
    return await readFile(path.join(dir, "document.pdf"));
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------- log & signed copies

export type GeneratedStatus = "generated" | "awaiting_signature" | "signed";

export async function listGenerated(companyId: string, filter: { status?: GeneratedStatus[]; personId?: string } = {}) {
  return withContext({ companyId }, async (tx) => {
    const conds = [];
    if (filter.status?.length) conds.push(inArray(generatedDocument.status, filter.status));
    if (filter.personId) conds.push(eq(generatedDocument.personId, filter.personId));
    return tx
      .select({
        id: generatedDocument.id,
        title: generatedDocument.title,
        templateCode: generatedDocument.templateCode,
        templateVersion: generatedDocument.templateVersion,
        status: generatedDocument.status,
        createdAt: generatedDocument.createdAt,
        createdByName: generatedDocument.createdByName,
        firstDownloadedAt: generatedDocument.firstDownloadedAt,
        signedAt: generatedDocument.signedAt,
        signedDocumentId: generatedDocument.signedDocumentId,
        personId: generatedDocument.personId,
        lastName: person.lastName,
        firstName: person.firstName,
      })
      .from(generatedDocument)
      .innerJoin(person, eq(person.id, generatedDocument.personId))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(generatedDocument.createdAt));
  });
}

export type SignedCopyResult = { ok: true } | { ok: false; fieldErrors: Record<string, string[]> };

/** Files the signed scan in the employee file, under the template's category; the document becomes "semnat". */
export async function attachSignedCopy(actor: AuditActor, companyId: string, generatedId: string, file: File | null): Promise<SignedCopyResult> {
  const g = await withContext({ companyId }, async (tx) => {
    const [row] = await tx.select().from(generatedDocument).where(eq(generatedDocument.id, generatedId));
    if (!row) return null;
    const wanted = isTemplateCode(row.templateCode) ? TEMPLATES[row.templateCode].category : "";
    await ensureDocumentCategories(tx, companyId);
    const cats = await tx.select().from(documentCategory).orderBy(asc(documentCategory.sortOrder));
    const cat = cats.find((c) => c.name === wanted) ?? cats.find((c) => c.name === "Altele") ?? cats[0];
    return { row, categoryId: cat?.id ?? "" };
  });
  if (!g) return { ok: false, fieldErrors: { file: ["Documentul nu există."] } };
  if (g.row.status === "signed") return { ok: false, fieldErrors: { file: ["Copia semnată a fost deja încărcată."] } };
  const up = await uploadDocument(actor, companyId, g.row.personId, { file, categoryId: g.categoryId, title: `${g.row.title} (semnat)`, expiresOn: "" });
  if (!up.ok) return up;
  await withContext({ companyId }, async (tx) => {
    await tx.update(generatedDocument).set({ status: "signed", signedAt: new Date(), signedDocumentId: up.documentId }).where(eq(generatedDocument.id, generatedId));
    await recordAudit(tx, actor, { companyId, action: "generated_document.signed", entityType: "generated_document", entityId: generatedId, summary: g.row.title });
  });
  return { ok: true };
}

/** Addenda of a contract that can be generated: one per AA number. */
export async function addendaOf(companyId: string, contractId: string) {
  return withContext({ companyId }, async (tx) => {
    const rows = await tx
      .select({ addendumNo: contractChange.addendumNo, effectiveDate: contractChange.effectiveDate, field: contractChange.field, status: contractChange.status })
      .from(contractChange)
      .where(eq(contractChange.contractId, contractId))
      .orderBy(asc(contractChange.addendumNo));
    const map = new Map<number, { addendumNo: number; effectiveDate: string; fields: string[]; scheduled: boolean }>();
    for (const r of rows) {
      if (!r.addendumNo) continue;
      const e = map.get(r.addendumNo) ?? { addendumNo: r.addendumNo, effectiveDate: r.effectiveDate, fields: [], scheduled: false };
      e.fields.push(CONTRACT_FIELDS[r.field as ContractField]?.label ?? r.field);
      if (r.status === "scheduled") e.scheduled = true;
      map.set(r.addendumNo, e);
    }
    return [...map.values()];
  });
}

/** One logged document with its person, for the preview page. */
export async function generatedDetail(companyId: string, id: string) {
  return withContext({ companyId }, async (tx) => {
    const [g] = await tx.select().from(generatedDocument).where(and(eq(generatedDocument.id, id), eq(generatedDocument.companyId, companyId)));
    if (!g) return null;
    const [p] = await tx.select({ id: person.id, lastName: person.lastName, firstName: person.firstName }).from(person).where(eq(person.id, g.personId));
    const entries = await tx
      .select({ number: registerEntry.number, entryDate: registerEntry.entryDate, kind: register.kind })
      .from(registerEntry)
      .innerJoin(register, eq(register.id, registerEntry.registerId))
      .where(eq(registerEntry.generatedDocumentId, id));
    return { ...g, personName: p ? fullName(p) : "", registerEntries: entries };
  });
}
