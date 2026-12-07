// Validation of person and contract data (shared by the forms and the Excel import).
import { z } from "zod";
import { parseIso } from "@/lib/dates";
import { parseCnp } from "@/lib/validation/cnp";
import { parseIban } from "@/lib/validation/iban";

const empty = (v: unknown) => (v === null || (typeof v === "string" && v.trim() === "") ? undefined : typeof v === "string" ? v.trim() : v);

const isValidDate = (d: string) => {
  try {
    parseIso(d);
    return true;
  } catch {
    return false;
  }
};

export const dateField = (message = "Dată invalidă.") => z.string().refine(isValidDate, message);
export const optional = <T extends z.ZodType>(schema: T) => z.preprocess(empty, schema.optional());
export const required = <T extends z.ZodType>(schema: T, message: string) =>
  z.preprocess((v) => empty(v) ?? "", z.string().min(1, message).pipe(schema as unknown as z.ZodString));

const text = (max = 300) => z.string().max(max, `Maximum ${max} caractere.`);
const uuidOpt = optional(z.uuid("Valoare invalidă."));
const intField = (min: number, max: number, label: string) =>
  z.coerce.number({ error: `${label}: introduceți un număr.` }).int(`${label}: număr întreg.`).min(min, `${label}: minimum ${min}.`).max(max, `${label}: maximum ${max}.`);
const moneyField = (label: string) =>
  z.coerce
    .number({ error: `${label}: introduceți o sumă.` })
    .positive(`${label}: suma trebuie să fie pozitivă.`)
    .max(10_000_000, `${label}: sumă prea mare.`)
    .transform((n) => n.toFixed(2));

// ---------------- person ----------------

export const personInput = z
  .object({
    lastName: required(text(100), "Numele este obligatoriu."),
    firstName: required(text(100), "Prenumele este obligatoriu."),
    cnp: optional(z.string()),
    birthDate: optional(dateField()),
    gender: optional(z.enum(["M", "F"], "Alegeți genul.")),
    citizenship: z.preprocess((v) => empty(v) ?? "română", text(100)),
    idDocType: optional(text(100)),
    idSeries: optional(text(10)),
    idNumber: optional(text(20)),
    idIssuer: optional(text(200)),
    idIssuedOn: optional(dateField()),
    idExpiresOn: optional(dateField()),
    domicileAddress: optional(text(500)),
    residenceAddress: optional(text(500)),
    personalEmail: optional(z.email("Email invalid.")),
    personalPhone: optional(text(30)),
    workEmail: optional(z.email("Email invalid.")),
    workPhone: optional(text(30)),
    emergencyContactName: optional(text(200)),
    emergencyContactPhone: optional(text(30)),
    educationLevel: optional(text(100)),
    educationInstitution: optional(text(200)),
    educationSpecialization: optional(text(200)),
    maritalStatus: optional(text(50)),
    iban: optional(z.string()),
    bankName: optional(text(100)),
    residencePermitNo: optional(text(50)),
    residencePermitExpiresOn: optional(dateField()),
    workPermitNo: optional(text(50)),
    workPermitIssuedOn: optional(dateField()),
    workPermitExpiresOn: optional(dateField()),
  })
  .transform((p, ctx) => {
    const out = { ...p };
    if (p.cnp) {
      const r = parseCnp(p.cnp);
      if (!r.ok) {
        ctx.addIssue({ code: "custom", path: ["cnp"], message: r.error });
        return z.NEVER;
      }
      out.cnp = p.cnp.replace(/\s+/g, "");
      // Birth date and gender come from the CNP (SPEC §6.2).
      out.birthDate = r.info.birthDate;
      if (Number(out.cnp[0]) !== 9) out.gender = r.info.gender;
    } else if (!p.birthDate) {
      ctx.addIssue({ code: "custom", path: ["birthDate"], message: "Fără CNP, data nașterii este obligatorie." });
    }
    if (!out.gender) ctx.addIssue({ code: "custom", path: ["gender"], message: "Alegeți genul." });
    if (!p.cnp && p.citizenship.toLowerCase() === "română") {
      ctx.addIssue({ code: "custom", path: ["cnp"], message: "CNP-ul este obligatoriu pentru cetățenii români." });
    }
    if (p.iban) {
      const r = parseIban(p.iban);
      if (!r.ok) ctx.addIssue({ code: "custom", path: ["iban"], message: r.error });
      else out.iban = r.iban;
    }
    if (p.idIssuedOn && p.idExpiresOn && p.idExpiresOn <= p.idIssuedOn) {
      ctx.addIssue({ code: "custom", path: ["idExpiresOn"], message: "Data expirării trebuie să fie după data emiterii." });
    }
    return out;
  });

export type PersonInput = z.output<typeof personInput>;

// ---------------- contract ----------------

const contractShape = {
  number: required(text(50), "Numărul contractului este obligatoriu."),
  signedOn: required(dateField(), "Data contractului este obligatorie."),
  employeeNo: required(text(30), "Marca este obligatorie."),
  durationType: z.enum(["indefinite", "fixed"], "Alegeți durata."),
  endDate: optional(dateField()),
  fixedTermReason: optional(text(300)),
  startDate: required(dateField(), "Data începerii este obligatorie."),
  jobTitle: required(text(200), "Funcția este obligatorie."),
  corCode: required(z.string().regex(/^\d{6}$/, "Codul COR are 6 cifre."), "Codul COR este obligatoriu."),
  functionType: z.enum(["execution", "management"], "Alegeți tipul funcției."),
  normType: z.enum(["full", "part"], "Alegeți norma."),
  hoursPerDay: z.preprocess(empty, intField(1, 8, "Ore pe zi").optional()),
  workScheduleId: uuidOpt,
  workPointId: uuidOpt,
  workMode: z.enum(["office", "field", "hybrid", "telework", "remote"], "Alegeți modul de lucru."),
  departmentId: uuidOpt,
  teamId: uuidOpt,
  costCenterId: uuidOpt,
  managerPersonId: uuidOpt,
  baseSalary: z.preprocess((v) => empty(v) ?? undefined, moneyField("Salariu").optional()).refine((v) => v !== undefined, "Salariul este obligatoriu.").transform((v) => v as string),
  annualLeaveDays: z.preprocess((v) => empty(v) ?? 20, intField(20, 60, "Zile CO")),
  noticeResignationDays: z.preprocess((v) => empty(v) ?? 20, intField(0, 45, "Preaviz demisie")),
  noticeDismissalDays: z.preprocess((v) => empty(v) ?? 20, intField(20, 90, "Preaviz concediere")),
  mealTicketValue: z.preprocess(empty, moneyField("Tichet de masă").optional()),
};

function contractRules(c: Record<string, unknown>, ctx: z.RefinementCtx) {
  if (c.durationType === "fixed") {
    if (!c.endDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "Contractul pe durată determinată are nevoie de data de final." });
    if (!c.fixedTermReason) ctx.addIssue({ code: "custom", path: ["fixedTermReason"], message: "Alegeți temeiul duratei determinate." });
  }
  if (c.endDate && c.startDate && (c.endDate as string) < (c.startDate as string)) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "Data de final nu poate fi înainte de data începerii." });
  }
  if (c.normType === "part" && c.hoursPerDay !== undefined && (c.hoursPerDay as number) >= 8) {
    ctx.addIssue({ code: "custom", path: ["hoursPerDay"], message: "La normă parțială, mai puțin de 8 ore pe zi." });
  }
  if (c.normType === "part" && c.hoursPerDay === undefined) {
    ctx.addIssue({ code: "custom", path: ["hoursPerDay"], message: "Introduceți numărul de ore pe zi." });
  }
  if (c.functionType === "execution" && typeof c.noticeResignationDays === "number" && c.noticeResignationDays > 20) {
    ctx.addIssue({ code: "custom", path: ["noticeResignationDays"], message: "Pentru funcții de execuție, preavizul de demisie este de maximum 20 de zile lucrătoare." });
  }
}

const normalise = <T extends { normType: string; hoursPerDay?: number; durationType: string; endDate?: string; fixedTermReason?: string }>(c: T) => ({
  ...c,
  hoursPerDay: c.normType === "full" ? 8 : (c.hoursPerDay as number),
  endDate: c.durationType === "fixed" ? c.endDate : undefined,
  fixedTermReason: c.durationType === "fixed" ? c.fixedTermReason : undefined,
});

/** New contract: also takes the probation length (empty = the legal maximum). */
export const contractInput = z
  .object({ ...contractShape, probationDays: z.preprocess(empty, intField(0, 120, "Perioadă de probă").optional()) })
  .superRefine(contractRules)
  .transform(normalise);

export type ContractInput = z.output<typeof contractInput>;

/** Change of an existing contract: the changeable fields, plus the date it applies from and a reason. */
const { number: _n, signedOn: _s, employeeNo: _e, startDate: _st, ...changeableShape } = contractShape;
void [_n, _s, _e, _st];
export const contractChangeInput = z
  .object({
    ...changeableShape,
    effectiveDate: required(dateField(), "Data aplicării este obligatorie."),
    reason: optional(text(300)),
  })
  .superRefine(contractRules)
  .transform(normalise);

export type ContractChangeInput = z.output<typeof contractChangeInput>;

export const dependentInput = z.object({
  name: required(text(200), "Numele este obligatoriu."),
  cnp: optional(z.string().refine((v) => parseCnp(v).ok, "CNP invalid.")),
  relation: required(text(100), "Alegeți relația."),
  fromDate: required(dateField(), "Data de început este obligatorie."),
  toDate: optional(dateField()),
});

export const FIXED_TERM_REASONS = [
  "art. 83 lit. a) – înlocuirea unui salariat al cărui contract este suspendat",
  "art. 83 lit. b) – creșterea și/sau modificarea temporară a structurii activității",
  "art. 83 lit. c) – desfășurarea unor activități cu caracter sezonier",
  "art. 83 lit. h) – lucrări, proiecte sau programe",
  "Alt temei (art. 83)",
];
