// Personnel (SPEC §5.2, §5.4): person and contract are separate, because one
// person can have several contracts in the same company and can be re-hired.
// Every table carries company_id and is protected by RLS (drizzle/0003_personnel_rls.sql).
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { user } from "./auth";
import { company, costCenter, department, team, workPoint } from "./tenancy";

const ts = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const day = (name: string) => date(name, { mode: "string" });
const companyRef = () =>
  uuid("company_id")
    .notNull()
    .references(() => company.id, { onDelete: "cascade" });

// ---------- company settings used by contracts ----------

/** One day of a shift cycle. */
export type ShiftDay = { hours: number; start?: string | null; end?: string | null };

export const scheduleKind = pgEnum("schedule_kind", ["fixed", "shifts", "individual"]);

/** Work schedule types of the company (SPEC §7.2). Shift patterns are detailed in the timesheet stage. */
export const workSchedule = pgTable(
  "work_schedule",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    name: text("name").notNull(),
    kind: scheduleKind("kind").notNull(),
    hoursPerDay: integer("hours_per_day").notNull().default(8),
    /** Fixed schedules: interval and lunch break, used in contracts and addenda. */
    startTime: text("start_time"),
    endTime: text("end_time"),
    breakMinutes: integer("break_minutes"),
    /** e.g. "luni până vineri". */
    workDays: text("work_days"),
    /** Fixed schedules: working weekdays, 1 = Monday … 7 = Sunday. */
    weekdays: integer("weekdays").array().notNull().default(sql`'{1,2,3,4,5}'::integer[]`),
    /** Shift schedules: the repeating cycle (one entry per day, hours 0 = rest) and the date its first day falls on. */
    cycle: jsonb("cycle").$type<ShiftDay[]>(),
    cycleStart: day("cycle_start"),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: ts("created_at"),
  },
  (t) => [unique("work_schedule_name_uq").on(t.companyId, t.name)],
);

export const documentCategory = pgTable(
  "document_category",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(100),
    /** Medical documents etc.: hidden from managers by default (SPEC §2.3). */
    isSensitive: boolean("is_sensitive").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: ts("created_at"),
  },
  (t) => [unique("document_category_name_uq").on(t.companyId, t.name)],
);

// ---------- person ----------

export const gender = pgEnum("gender", ["M", "F"]);

export const person = pgTable(
  "person",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    lastName: text("last_name").notNull(),
    firstName: text("first_name").notNull(),
    /** Optional for foreigners without a CNP. Unique within the company. */
    cnp: text("cnp"),
    birthDate: day("birth_date"),
    gender: gender("gender"),
    citizenship: text("citizenship").notNull().default("română"),
    idDocType: text("id_doc_type"),
    idSeries: text("id_series"),
    idNumber: text("id_number"),
    idIssuer: text("id_issuer"),
    idIssuedOn: day("id_issued_on"),
    idExpiresOn: day("id_expires_on"),
    domicileAddress: text("domicile_address"),
    residenceAddress: text("residence_address"),
    personalEmail: text("personal_email"),
    personalPhone: text("personal_phone"),
    workEmail: text("work_email"),
    workPhone: text("work_phone"),
    emergencyContactName: text("emergency_contact_name"),
    emergencyContactPhone: text("emergency_contact_phone"),
    /** The person agreed that colleagues see their birthday (day and month) and work anniversary. */
    celebrationsConsent: boolean("celebrations_consent").notNull().default(false),
    educationLevel: text("education_level"),
    educationInstitution: text("education_institution"),
    educationSpecialization: text("education_specialization"),
    maritalStatus: text("marital_status"),
    iban: text("iban"),
    bankName: text("bank_name"),
    // Foreign nationals
    residencePermitNo: text("residence_permit_no"),
    residencePermitExpiresOn: day("residence_permit_expires_on"),
    workPermitNo: text("work_permit_no"),
    workPermitIssuedOn: day("work_permit_issued_on"),
    workPermitExpiresOn: day("work_permit_expires_on"),
    /** Employee account (stage 4). */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at"),
    updatedAt: ts("updated_at"),
  },
  (t) => [
    unique("person_cnp_uq").on(t.companyId, t.cnp),
    index("person_name_idx").on(t.companyId, t.lastName, t.firstName),
  ],
);

export const dependent = pgTable("dependent", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: companyRef(),
  personId: uuid("person_id")
    .notNull()
    .references(() => person.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  cnp: text("cnp"),
  relation: text("relation").notNull(),
  fromDate: day("from_date").notNull(),
  toDate: day("to_date"),
  createdAt: ts("created_at"),
});

// ---------- contract ----------

export const durationType = pgEnum("duration_type", ["indefinite", "fixed"]);
export const functionType = pgEnum("function_type", ["execution", "management"]);
export const normType = pgEnum("norm_type", ["full", "part"]);
export const workMode = pgEnum("work_mode", ["office", "field", "hybrid", "telework", "remote"]);
export const probationUnit = pgEnum("probation_unit", ["calendar", "working"]);
export const contractStatus = pgEnum("contract_status", ["active", "suspended", "terminated"]);

export const contract = pgTable(
  "contract",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "restrict" }),
    number: text("number").notNull(),
    signedOn: day("signed_on").notNull(),
    /** Marca: belongs to the contract, not to the person. */
    employeeNo: text("employee_no").notNull(),
    durationType: durationType("duration_type").notNull(),
    endDate: day("end_date"),
    fixedTermReason: text("fixed_term_reason"),
    startDate: day("start_date").notNull(),
    jobTitle: text("job_title").notNull(),
    corCode: text("cor_code").notNull(),
    functionType: functionType("function_type").notNull(),
    normType: normType("norm_type").notNull(),
    hoursPerDay: integer("hours_per_day").notNull(),
    workScheduleId: uuid("work_schedule_id").references(() => workSchedule.id, { onDelete: "restrict" }),
    workPointId: uuid("work_point_id").references(() => workPoint.id, { onDelete: "restrict" }),
    workMode: workMode("work_mode").notNull(),
    departmentId: uuid("department_id").references(() => department.id, { onDelete: "restrict" }),
    teamId: uuid("team_id").references(() => team.id, { onDelete: "restrict" }),
    costCenterId: uuid("cost_center_id").references(() => costCenter.id, { onDelete: "restrict" }),
    /** Reporting line: the manager is a person (SPEC §2.2). */
    managerPersonId: uuid("manager_person_id").references((): AnyPgColumn => person.id, { onDelete: "set null" }),
    baseSalary: numeric("base_salary", { precision: 12, scale: 2 }).notNull(),
    annualLeaveDays: integer("annual_leave_days").notNull(),
    noticeResignationDays: integer("notice_resignation_days").notNull(),
    noticeDismissalDays: integer("notice_dismissal_days").notNull(),
    probationDays: integer("probation_days").notNull().default(0),
    probationUnit: probationUnit("probation_unit").notNull().default("calendar"),
    probationEndDate: day("probation_end_date"),
    mealTicketValue: numeric("meal_ticket_value", { precision: 8, scale: 2 }),
    status: contractStatus("status").notNull().default("active"),
    createdAt: ts("created_at"),
    updatedAt: ts("updated_at"),
  },
  (t) => [
    unique("contract_employee_no_uq").on(t.companyId, t.employeeNo),
    index("contract_person_idx").on(t.personId),
    index("contract_manager_idx").on(t.managerPersonId),
  ],
);

export const changeStatus = pgEnum("contract_change_status", ["scheduled", "applied"]);

/**
 * Contract history (SPEC §5.2, §6.4): one row per changed field, with the date
 * it applies from. Changes of contract clauses get an addendum number
 * (AA1, AA2, … per contract); changes with the same date share the same addendum.
 * A change dated in the future stays "scheduled" until that day.
 */
export const contractChange = pgTable(
  "contract_change",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "cascade" }),
    field: text("field").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    effectiveDate: day("effective_date").notNull(),
    reason: text("reason"),
    addendumNo: integer("addendum_no"),
    status: changeStatus("status").notNull(),
    createdByUserId: text("created_by_user_id"),
    createdByName: text("created_by_name").notNull(),
    createdAt: ts("created_at"),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
  },
  (t) => [index("contract_change_contract_idx").on(t.contractId, t.effectiveDate)],
);

// ---------- employee file ----------

export const employeeDocument = pgTable(
  "employee_document",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => documentCategory.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    fileName: text("file_name").notNull(),
    /** Random key in private storage; never derived from personal data. */
    storageKey: text("storage_key").notNull().unique(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    expiresOn: day("expires_on"),
    uploadedByUserId: text("uploaded_by_user_id"),
    uploadedByName: text("uploaded_by_name").notNull(),
    createdAt: ts("created_at"),
  },
  (t) => [index("employee_document_person_idx").on(t.personId)],
);

// ---------- Excel import (checked first, saved after confirmation) ----------

export const importStatus = pgEnum("import_status", ["checked", "applied", "discarded"]);

export const importBatch = pgTable("import_batch", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: companyRef(),
  fileName: text("file_name").notNull(),
  status: importStatus("status").notNull().default("checked"),
  /** Parsed, validated rows ready to be saved. */
  payload: jsonb("payload").notNull(),
  createdByUserId: text("created_by_user_id").notNull(),
  createdAt: ts("created_at"),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
});

