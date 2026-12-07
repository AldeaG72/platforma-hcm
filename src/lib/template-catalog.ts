// The document templates the platform knows (SPEC §10) and, for the ones HR
// generates in stage 3, which values are required and which HR types in at
// generation time. Field meanings: docs/TEMPLATE_FIELDS.md.

export type TemplateCode =
  | "contract"
  | "addendum"
  | "suspension"
  | "resumption"
  | "termination"
  | "liquidation"
  | "probation_notice"
  | "leave_request"
  | "leave_paternal"
  | "leave_marriage_own"
  | "leave_marriage_child"
  | "leave_death"
  | "leave_blood"
  | "certificate_employee"
  | "certificate_seniority"
  | "certificate_contributions"
  | "bonus_decision";

export type ManualField = {
  key: string;
  label: string;
  /** Long text → textarea. */
  long?: boolean;
  /** Date → date input (ISO), printed as dd.mm.yyyy. */
  date?: boolean;
  required?: boolean;
  hint?: string;
};

export type TemplateInfo = {
  code: TemplateCode;
  title: string;
  file: string;
  /** Stage from which HR can generate it from the platform. */
  stage: number;
  /** Document category where the signed copy is filed. */
  category: string;
  /** Values that must not be empty before generating (labels in FIELD_LABELS). */
  required: string[];
  /** Values HR types in on the generation form. */
  manual: ManualField[];
};

const DECISION_NO: ManualField[] = [
  { key: "nr_decizie", label: "Număr", required: true },
  { key: "data_decizie", label: "Data", date: true, required: true },
];

const PARTIES = ["angajator_denumire", "angajator_sediu", "angajator_reg_com", "angajator_cui", "reprezentant_nume", "reprezentant_calitate", "angajat_nume"];
const IDENTITY = ["angajat_domiciliu", "ci_numar", "ci_emitent", "ci_data", "cnp"];

export const TELEWORK_FIELDS: ManualField[] = [
  { key: "telemunca_zile", label: "Zilele de telemuncă", hint: "ex. „zilele de marți și joi”" },
  { key: "birou_zile", label: "Zilele la birou", hint: "ex. „celelalte zile lucrătoare”" },
  { key: "telemunca_locatie", label: "Locul de desfășurare a telemuncii", long: true },
  { key: "telemunca_interval_control", label: "Intervalul în care angajatorul poate verifica activitatea" },
  { key: "telemunca_mod_control", label: "Modalitatea de control", long: true },
  { key: "telemunca_evidenta_ore", label: "Evidența orelor de muncă", long: true },
  { key: "telemunca_echipamente", label: "Echipamente puse la dispoziție", long: true },
  { key: "telemunca_transport", label: "Transportul echipamentelor se asigură de" },
  { key: "telemunca_masuri_izolare", label: "Măsuri pentru prevenirea izolării", long: true },
  { key: "telemunca_cheltuieli", label: "Cheltuieli suportate de angajator", long: true },
];

export const TEMPLATES: Record<TemplateCode, TemplateInfo> = {
  contract: {
    code: "contract",
    title: "Contract individual de muncă",
    file: "Contract_individual_munca.docx",
    stage: 3,
    category: "Contracte și acte semnate",
    required: [...PARTIES, ...IDENTITY, "cim_numar", "cim_data", "functie", "cod_cor", "punct_lucru", "salariu_baza", "data_inceput", "program_lucru", "data_plata_salariu", "metoda_plata"],
    manual: [{ key: "denumire_cor", label: "Denumirea ocupației în COR", required: true, hint: "Așa cum apare în Clasificarea ocupațiilor din România." }],
  },
  addendum: {
    code: "addendum",
    title: "Act adițional",
    file: "Act_aditional.docx",
    stage: 3,
    category: "Contracte și acte semnate",
    required: [...PARTIES, ...IDENTITY, "cim_numar", "cim_data", "aa_numar", "data_aplicare"],
    manual: [{ key: "aa_data", label: "Data actului adițional", date: true, required: true, hint: "Actul adițional se încheie înainte de data aplicării." }],
  },
  suspension: {
    code: "suspension",
    title: "Decizie de suspendare",
    file: "Decizie_suspendare.docx",
    stage: 3,
    category: "Contracte și acte semnate",
    required: [...PARTIES, "functie", "data_inceput_suspendare", "temei_legal_suspendare", "tribunal", "termen_contestare"],
    manual: DECISION_NO,
  },
  resumption: {
    code: "resumption",
    title: "Decizie de încetare a suspendării",
    file: "Decizie_incetare_suspendare.docx",
    stage: 3,
    category: "Contracte și acte semnate",
    required: [...PARTIES, "functie", "cnp", "cim_numar", "cim_data", "data_reluare", "temei_legal_suspendare", "tribunal", "termen_contestare"],
    manual: [...DECISION_NO, { key: "motiv_reluare", label: "Având în vedere", long: true, required: true }],
  },
  termination: {
    code: "termination",
    title: "Dispoziție de încetare",
    file: "Dispozitie_incetare.docx",
    stage: 3,
    category: "Contracte și acte semnate",
    required: ["angajator_denumire", "angajator_cui", "reprezentant_nume", "angajat_nume", "cnp", "functie", "cim_numar", "cim_data", "data_incetare", "temei_legal_text"],
    manual: [
      ...DECISION_NO,
      { key: "emitent_titlu", label: "Dispoziția cui (titlu)", required: true, hint: "ex. ADMINISTRATORULUI" },
      { key: "temei_documente", label: "Având în vedere", long: true, required: true },
    ],
  },
  liquidation: {
    code: "liquidation",
    title: "Notă de lichidare",
    file: "Nota_lichidare.docx",
    stage: 3,
    category: "Contracte și acte semnate",
    required: ["angajat_nume_familie", "angajat_prenume", "functie", "cim_numar", "cim_data", "data_incetare"],
    manual: [
      { key: "data_nota", label: "Data notei", date: true, required: true },
      { key: "data_comunicare", label: "Data comunicării", date: true },
    ],
  },
  probation_notice: {
    code: "probation_notice",
    title: "Notificare de încetare în perioada de probă (angajator)",
    file: "Notificare_incetare_proba_angajator.docx",
    stage: 3,
    category: "Contracte și acte semnate",
    required: ["angajator_denumire", "reprezentant_nume", "angajat_nume", "functie", "cim_numar", "cim_data", "perioada_proba", "data_incetare"],
    manual: DECISION_NO,
  },
  leave_request: { code: "leave_request", title: "Cerere de concediu de odihnă", file: "Cerere_concediu_odihna.docx", stage: 4, category: "Concedii (documente justificative)", required: ["angajator_denumire", "angajat_nume", "functie"], manual: [] },
  leave_paternal: { code: "leave_paternal", title: "Cerere de concediu paternal", file: "Cerere_nastere_copil_paternal.docx", stage: 4, category: "Concedii (documente justificative)", required: ["angajator_denumire", "angajat_nume", "functie"], manual: [] },
  leave_marriage_own: { code: "leave_marriage_own", title: "Cerere de concediu pentru căsătoria salariatului", file: "Cerere_casatorie_salariat.docx", stage: 4, category: "Concedii (documente justificative)", required: ["angajator_denumire", "angajat_nume", "functie"], manual: [] },
  leave_marriage_child: { code: "leave_marriage_child", title: "Cerere de concediu pentru căsătoria unui copil", file: "Cerere_casatorie_copil.docx", stage: 4, category: "Concedii (documente justificative)", required: ["angajator_denumire", "angajat_nume", "functie"], manual: [] },
  leave_death: { code: "leave_death", title: "Cerere de concediu pentru decesul unei rude", file: "Cerere_deces.docx", stage: 4, category: "Concedii (documente justificative)", required: ["angajator_denumire", "angajat_nume", "functie"], manual: [] },
  leave_blood: { code: "leave_blood", title: "Cerere de zi liberă pentru donare de sânge", file: "Cerere_donare_sange.docx", stage: 4, category: "Concedii (documente justificative)", required: ["angajator_denumire", "angajat_nume", "functie"], manual: [] },
  certificate_employee: { code: "certificate_employee", title: "Adeverință de salariat", file: "Adeverinta_salariat.docx", stage: 6, category: "Adeverințe", required: [], manual: [] },
  certificate_seniority: { code: "certificate_seniority", title: "Adeverință de vechime", file: "Adeverinta_vechime.docx", stage: 6, category: "Adeverințe", required: [], manual: [] },
  certificate_contributions: { code: "certificate_contributions", title: "Adeverință de stagiu de cotizare", file: "Adeverinta_stagiu_cotizare.docx", stage: 6, category: "Adeverințe", required: [], manual: [] },
  bonus_decision: {
    code: "bonus_decision",
    title: "Decizie de acordare a primei",
    file: "Decizie_prima.docx",
    stage: 5,
    category: "Contracte și acte semnate",
    required: ["angajator_denumire", "total_prime", "luna_prime", "an_prime"],
    manual: [
      { key: "nr_decizie", label: "Numărul deciziei", required: true },
      { key: "data_decizie", label: "Data deciziei", date: true, required: true },
    ],
  },
};

export const TEMPLATE_CODES = Object.keys(TEMPLATES) as TemplateCode[];
export const isTemplateCode = (v: string): v is TemplateCode => v in TEMPLATES;

/** Human labels of the values checked before generating (shown in "ce lipsește"). */
export const FIELD_LABELS: Record<string, string> = {
  angajator_denumire: "Denumirea firmei",
  angajator_sediu: "Sediul firmei",
  angajator_reg_com: "Nr. Registrul Comerțului",
  angajator_cui: "CUI",
  reprezentant_nume: "Reprezentantul legal",
  reprezentant_calitate: "Calitatea reprezentantului legal",
  angajat_nume: "Numele angajatului",
  angajat_nume_familie: "Numele de familie",
  angajat_prenume: "Prenumele",
  angajat_domiciliu: "Domiciliul angajatului",
  ci_numar: "Numărul actului de identitate",
  ci_emitent: "Emitentul actului de identitate",
  ci_data: "Data eliberării actului de identitate",
  cnp: "CNP",
  cim_numar: "Numărul contractului",
  cim_data: "Data contractului",
  functie: "Funcția",
  cod_cor: "Codul COR",
  punct_lucru: "Punctul de lucru",
  salariu_baza: "Salariul de bază",
  data_inceput: "Data începerii activității",
  program_lucru: "Programul de lucru",
  data_plata_salariu: "Data plății salariului (Setări firmă → Documente)",
  metoda_plata: "Metoda de plată (Setări firmă → Documente)",
  aa_numar: "Numărul actului adițional",
  data_aplicare: "Data aplicării modificării",
  data_inceput_suspendare: "Data începerii suspendării",
  temei_legal_suspendare: "Temeiul legal al suspendării",
  tribunal: "Tribunalul competent (Setări firmă)",
  termen_contestare: "Termenul de contestare (Setări firmă → Documente)",
  data_reluare: "Data reluării activității",
  data_incetare: "Data încetării",
  temei_legal_text: "Temeiul legal al încetării",
  perioada_proba: "Perioada de probă",
};

/** Company values used in documents, edited in Setări firmă → Documente. */
export const DOCUMENT_SETTINGS: { key: string; label: string; default: string; long?: boolean }[] = [
  { key: "data_plata_salariu", label: "Data plății salariului", default: "ziua de 10 a lunii următoare celei pentru care se datorează salariul" },
  { key: "metoda_plata", label: "Metoda de plată a salariului", default: "virament bancar în contul indicat de salariat" },
  { key: "termen_contestare", label: "Termenul de contestare a deciziilor (zile)", default: "45" },
  { key: "emitent_titlu", label: "Emitentul dispozițiilor de încetare", default: "ADMINISTRATORULUI" },
  { key: "ssm_echipament_protectie", label: "Echipament individual de protecție", default: "conform evaluării riscurilor pentru post" },
  { key: "ssm_echipament_lucru", label: "Echipament individual de lucru", default: "conform evaluării riscurilor pentru post" },
  { key: "ssm_materiale_igienico_sanitare", label: "Materiale igienico-sanitare", default: "conform normelor interne" },
  { key: "ssm_alimentatie_protectie", label: "Alimentație de protecție", default: "nu este cazul" },
  { key: "ssm_alte", label: "Alte drepturi și obligații SSM", default: "conform legislației în vigoare și instrucțiunilor proprii", long: true },
  { key: "telemunca_zile", label: "Telemuncă – zilele de telemuncă (implicit)", default: "zilele stabilite de comun acord cu managerul direct" },
  { key: "birou_zile", label: "Telemuncă – zilele la birou (implicit)", default: "celelalte zile lucrătoare" },
  { key: "telemunca_locatie", label: "Telemuncă – locul desfășurării", default: "domiciliul salariatului sau alt loc ales de acesta, comunicat în prealabil angajatorului", long: true },
  { key: "telemunca_interval_control", label: "Telemuncă – intervalul de control", default: "în cadrul programului de lucru" },
  { key: "telemunca_mod_control", label: "Telemuncă – modalitatea de control", default: "prin mijloace electronice de comunicare (e-mail, apeluri video, aplicații de lucru)", long: true },
  { key: "telemunca_evidenta_ore", label: "Telemuncă – evidența orelor", default: "pontaj completat de salariat în platformă și validat de managerul direct", long: true },
  { key: "telemunca_echipamente", label: "Telemuncă – echipamente puse la dispoziție", default: "laptop și accesoriile necesare", long: true },
  { key: "telemunca_transport", label: "Telemuncă – transportul echipamentelor", default: "angajator" },
  { key: "telemunca_masuri_izolare", label: "Telemuncă – prevenirea izolării", default: "ședințe periodice ale echipei și prezență la birou în zilele stabilite", long: true },
  { key: "telemunca_cheltuieli", label: "Telemuncă – cheltuieli suportate", default: "conform regulamentului intern", long: true },
];
