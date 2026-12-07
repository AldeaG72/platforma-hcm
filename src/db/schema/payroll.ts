// Payroll provider and the payroll month (SPEC §5.7, §6.13–6.15): the external
// payroll firm, its client companies, the monthly status, messages, the uploaded
// payroll statement, payslips and per-employee files, and document requests.
// Company tables carry company_id and are protected by RLS (drizzle/0012_payroll_rls.sql).
import { boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { contract, employeeDocument, person } from "./personnel";
import { company } from "./tenancy";

const ts = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const day = (name: string) => date(name, { mode: "string" });
const money = (name: string) => numeric(name, { precision: 12, scale: 2, mode: "number" });
const companyRef = () =>
  uuid("company_id")
    .notNull()
    .references(() => company.id, { onDelete: "cascade" });

// ---------- payroll provider (platform level) ----------

export const payrollProvider = pgTable("payroll_provider", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  cui: text("cui"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: ts("created_at"),
});

export const payrollProviderUser = pgTable(
  "payroll_provider_user",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerId: uuid("provider_id")
      .notNull()
      .references(() => payrollProvider.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: ts("created_at"),
  },
  (t) => [unique("payroll_provider_user_uq").on(t.providerId, t.userId), index("payroll_provider_user_user_idx").on(t.userId)],
);

/** A company is served by at most one payroll provider. */
export const payrollProviderClient = pgTable(
  "payroll_provider_client",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    providerId: uuid("provider_id")
      .notNull()
      .references(() => payrollProvider.id, { onDelete: "cascade" }),
    createdAt: ts("created_at"),
  },
  (t) => [unique("payroll_provider_client_company_uq").on(t.companyId), index("payroll_provider_client_provider_idx").on(t.providerId)],
);

// ---------- payroll month ----------

export const payrollMonthStatus = pgEnum("payroll_month_status", ["timesheet_validated", "downloaded", "statement_uploaded", "approved", "returned"]);

export const payrollMonth = pgTable(
  "payroll_month",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    /** "YYYY-MM". */
    month: text("month").notNull(),
    status: payrollMonthStatus("status").notNull().default("timesheet_validated"),
    downloadedAt: timestamp("downloaded_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedByName: text("approved_by_name"),
    createdAt: ts("created_at"),
    updatedAt: ts("updated_at"),
  },
  (t) => [unique("payroll_month_uq").on(t.companyId, t.month)],
);

export const payrollAuthorRole = pgEnum("payroll_author_role", ["hr", "provider"]);

export const payrollMessage = pgTable(
  "payroll_message",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    payrollMonthId: uuid("payroll_month_id")
      .notNull()
      .references(() => payrollMonth.id, { onDelete: "cascade" }),
    authorName: text("author_name").notNull(),
    authorRole: payrollAuthorRole("author_role").notNull(),
    body: text("body").notNull(),
    createdAt: ts("created_at"),
  },
  (t) => [index("payroll_message_month_idx").on(t.payrollMonthId)],
);

/** The bonus decision HR generated for a month (number and date), for the monthly package. */
export const bonusDecisionRecord = pgTable(
  "bonus_decision_record",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    month: text("month").notNull(),
    number: text("number").notNull(),
    decisionDate: day("decision_date").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: ts("created_at"),
  },
  (t) => [unique("bonus_decision_record_uq").on(t.companyId, t.month)],
);

// ---------- payroll statement (SPEC §12.3) ----------

export type StatementIssue = { row?: number; employeeNo?: string; name?: string; kind: string; message: string };

export const payrollStatement = pgTable(
  "payroll_statement",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    payrollMonthId: uuid("payroll_month_id")
      .notNull()
      .references(() => payrollMonth.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    /** The newest upload is current; earlier ones are kept for the history. */
    isCurrent: boolean("is_current").notNull().default(true),
    /** Differences shown to HR before approval (missing employees, sums, base salary). */
    differences: jsonb("differences").$type<StatementIssue[]>().notNull().default([]),
    uploadedByName: text("uploaded_by_name").notNull(),
    uploadedByRole: payrollAuthorRole("uploaded_by_role").notNull(),
    createdAt: ts("created_at"),
  },
  (t) => [index("payroll_statement_month_idx").on(t.payrollMonthId)],
);

export const payrollStatementLine = pgTable(
  "payroll_statement_line",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    statementId: uuid("statement_id")
      .notNull()
      .references(() => payrollStatement.id, { onDelete: "cascade" }),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "restrict" }),
    employeeNo: text("employee_no").notNull(),
    cnp: text("cnp"),
    name: text("name").notNull(),
    workingDays: money("working_days"),
    workedDays: money("worked_days"),
    workedHours: money("worked_hours"),
    annualLeaveDays: money("annual_leave_days"),
    sickDaysEmployer: money("sick_days_employer"),
    sickDaysFnuass: money("sick_days_fnuass"),
    baseSalary: money("base_salary"),
    allowances: money("allowances"),
    overtimePay: money("overtime_pay"),
    bonuses: money("bonuses"),
    annualLeavePay: money("annual_leave_pay"),
    sickPay: money("sick_pay"),
    gross: money("gross"),
    cas: money("cas"),
    cass: money("cass"),
    personalDeduction: money("personal_deduction"),
    incomeTax: money("income_tax"),
    mealTicketCount: money("meal_ticket_count"),
    mealTicketValue: money("meal_ticket_value"),
    deductions: money("deductions"),
    net: money("net"),
    payable: money("payable"),
    cam: money("cam"),
    totalCost: money("total_cost"),
  },
  (t) => [index("payroll_statement_line_statement_idx").on(t.statementId)],
);

// ---------- payslips and per-employee files from the provider ----------

export const payrollFileKind = pgEnum("payroll_file_kind", ["payslip", "document"]);
export const payrollFileStatus = pgEnum("payroll_file_status", ["pending", "published"]);

/**
 * An uploaded payslip (or another per-employee document such as a contribution
 * certificate). Matched to a contract by the employee number in the file name;
 * unmatched files stay pending and are listed. Publishing files it in the
 * employee's folder (employee_document) where the employee sees it.
 */
export const payrollFile = pgTable(
  "payroll_file",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    payrollMonthId: uuid("payroll_month_id")
      .notNull()
      .references(() => payrollMonth.id, { onDelete: "cascade" }),
    kind: payrollFileKind("kind").notNull(),
    title: text("title").notNull(),
    fileName: text("file_name").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    sizeBytes: integer("size_bytes").notNull(),
    contractId: uuid("contract_id").references(() => contract.id, { onDelete: "restrict" }),
    status: payrollFileStatus("status").notNull().default("pending"),
    documentId: uuid("document_id").references(() => employeeDocument.id, { onDelete: "set null" }),
    uploadedByName: text("uploaded_by_name").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: ts("created_at"),
  },
  (t) => [index("payroll_file_month_idx").on(t.payrollMonthId), index("payroll_file_contract_idx").on(t.contractId)],
);

// ---------- document requests (SPEC §6.13) ----------

export const requestRoute = pgEnum("document_request_route", ["hr_only", "outsourcing"]);

export const documentRequestType = pgTable(
  "document_request_type",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    route: requestRoute("route").notNull(),
    /** Template generated by HR (hr_only route), e.g. certificate_employee. */
    templateCode: text("template_code"),
    askPurpose: boolean("ask_purpose").notNull().default(true),
    askPeriod: boolean("ask_period").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
  },
  (t) => [unique("document_request_type_key_uq").on(t.companyId, t.key), unique("document_request_type_name_uq").on(t.companyId, t.name)],
);

export const requestStatus = pgEnum("document_request_status", ["new", "at_provider", "to_check", "to_sign", "done", "rejected", "cancelled"]);

export const documentRequest = pgTable(
  "document_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "restrict" }),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "restrict" }),
    typeId: uuid("type_id")
      .notNull()
      .references(() => documentRequestType.id, { onDelete: "restrict" }),
    purpose: text("purpose"),
    periodFrom: day("period_from"),
    periodTo: day("period_to"),
    copies: integer("copies").notNull().default(1),
    note: text("note"),
    status: requestStatus("status").notNull().default("new"),
    /** Draft uploaded by the provider (private storage), checked by HR. */
    providerFileKey: text("provider_file_key"),
    providerFileName: text("provider_file_name"),
    registerNo: text("register_no"),
    registerDate: day("register_date"),
    /** The final signed scan, filed in the employee's folder. */
    finalDocumentId: uuid("final_document_id").references(() => employeeDocument.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: ts("created_at"),
    updatedAt: ts("updated_at"),
  },
  (t) => [index("document_request_status_idx").on(t.companyId, t.status), index("document_request_person_idx").on(t.personId)],
);

export const documentRequestEvent = pgTable(
  "document_request_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => documentRequest.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    message: text("message"),
    byName: text("by_name").notNull(),
    byRole: text("by_role").notNull(),
    createdAt: ts("created_at"),
  },
  (t) => [index("document_request_event_request_idx").on(t.requestId)],
);
