// Documents (SPEC §6.3–6.7): company templates with versions, the log of
// generated documents (the files themselves are never stored), registers,
// suspensions and terminations. Every table carries company_id and is protected
// by RLS (drizzle/0005_documents_rls.sql).
import { boolean, date, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { company } from "./tenancy";
import { contract, employeeDocument, person } from "./personnel";

const ts = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const day = (name: string) => date(name, { mode: "string" });
const companyRef = () =>
  uuid("company_id")
    .notNull()
    .references(() => company.id, { onDelete: "cascade" });

/** A company's own version of a template. Without one, the platform default from `templates/` is used. */
export const documentTemplate = pgTable(
  "document_template",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    code: text("code").notNull(),
    version: integer("version").notNull(),
    fileName: text("file_name").notNull(),
    storageKey: text("storage_key").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    note: text("note"),
    isActive: boolean("is_active").notNull().default(true),
    uploadedById: text("uploaded_by_id"),
    uploadedByName: text("uploaded_by_name"),
    createdAt: ts("created_at"),
  },
  (t) => [unique("document_template_version_uq").on(t.companyId, t.code, t.version)],
);

/** Company values used in documents (salary payment day, court, telework terms…). */
export const documentSetting = pgTable("document_setting", {
  companyId: uuid("company_id")
    .primaryKey()
    .references(() => company.id, { onDelete: "cascade" }),
  values: jsonb("values").$type<Record<string, string>>().notNull().default({}),
  updatedAt: ts("updated_at"),
});

export const generatedStatus = pgEnum("generated_document_status", ["generated", "awaiting_signature", "signed"]);

/**
 * GeneratedDocumentLog (SPEC §6.3): what was generated, for whom, from which
 * template version and with which values. The file is rebuilt from these on
 * every download and is never written to storage.
 */
export const generatedDocument = pgTable(
  "generated_document",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "restrict" }),
    contractId: uuid("contract_id").references(() => contract.id, { onDelete: "restrict" }),
    templateCode: text("template_code").notNull(),
    /** 0 = platform default. */
    templateVersion: integer("template_version").notNull(),
    title: text("title").notNull(),
    status: generatedStatus("status").notNull().default("generated"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    addendumNo: integer("addendum_no"),
    sourceKind: text("source_kind"),
    sourceId: uuid("source_id"),
    signedDocumentId: uuid("signed_document_id").references(() => employeeDocument.id, { onDelete: "set null" }),
    createdById: text("created_by_id"),
    createdByName: text("created_by_name"),
    createdAt: ts("created_at"),
    firstDownloadedAt: timestamp("first_downloaded_at", { withTimezone: true }),
    signedAt: timestamp("signed_at", { withTimezone: true }),
  },
  (t) => [index("generated_document_person_idx").on(t.personId), index("generated_document_status_idx").on(t.companyId, t.status)],
);

export const registerKind = pgEnum("register_kind", ["contracts", "incoming", "outgoing", "certificates"]);

export const register = pgTable(
  "register",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    kind: registerKind("kind").notNull(),
    startNumber: integer("start_number").notNull().default(1),
    createdAt: ts("created_at"),
  },
  (t) => [unique("register_kind_uq").on(t.companyId, t.kind)],
);

/** Numbers are typed in by HR (SPEC §6.7); duplicates are allowed only after a warning. */
export const registerEntry = pgTable(
  "register_entry",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    registerId: uuid("register_id")
      .notNull()
      .references(() => register.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    entryDate: day("entry_date").notNull(),
    subject: text("subject").notNull(),
    counterpart: text("counterpart"),
    personId: uuid("person_id").references(() => person.id, { onDelete: "set null" }),
    generatedDocumentId: uuid("generated_document_id").references(() => generatedDocument.id, { onDelete: "set null" }),
    createdById: text("created_by_id"),
    createdByName: text("created_by_name"),
    createdAt: ts("created_at"),
  },
  (t) => [index("register_entry_number_idx").on(t.registerId, t.number)],
);

export const suspension = pgTable(
  "suspension",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "restrict" }),
    reasonCode: text("reason_code").notNull(),
    /** Title shown in the decision, e.g. "Concediu pentru creșterea copilului". */
    title: text("title").notNull(),
    /** Short article reference, e.g. "art. 51 alin. (1) lit. a)". */
    article: text("article").notNull().default(""),
    legalBasis: text("legal_basis").notNull(),
    startDate: day("start_date").notNull(),
    /** Planned end (last day of the suspension), when known. */
    plannedEndDate: day("planned_end_date"),
    /** First day back at work, set when the suspension is ended. */
    resumedOn: day("resumed_on"),
    requestNo: text("request_no"),
    requestDate: day("request_date"),
    note: text("note"),
    createdById: text("created_by_id"),
    createdByName: text("created_by_name"),
    createdAt: ts("created_at"),
  },
  (t) => [index("suspension_contract_idx").on(t.contractId)],
);

export const terminationCategory = pgEnum("termination_category", ["voluntary", "employer", "law"]);

export const termination = pgTable(
  "termination",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "restrict" }),
    /** First day the person no longer works. */
    terminationDate: day("termination_date").notNull(),
    lastWorkedDay: day("last_worked_day").notNull(),
    basisCode: text("basis_code").notNull(),
    legalBasis: text("legal_basis").notNull(),
    category: terminationCategory("category").notNull(),
    requestNo: text("request_no"),
    requestDate: day("request_date"),
    /** Liquidation figures and HR's manual debts (SPEC §6.5). */
    leaveDue: integer("leave_due").notNull().default(0),
    leaveTaken: integer("leave_taken").notNull().default(0),
    leaveToCompensate: integer("leave_to_compensate").notNull().default(0),
    unpaidLeaveDays: integer("unpaid_leave_days").notNull().default(0),
    unexcusedAbsenceDays: integer("unexcused_absence_days").notNull().default(0),
    sickLeaveDays: integer("sick_leave_days").notNull().default(0),
    debts: jsonb("debts").$type<Record<string, string>>().notNull().default({}),
    checklist: jsonb("checklist").$type<Record<string, boolean>>().notNull().default({}),
    note: text("note"),
    /** Set once the contract status was switched to terminated (on or after terminationDate). */
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    createdById: text("created_by_id"),
    createdByName: text("created_by_name"),
    createdAt: ts("created_at"),
  },
  (t) => [unique("termination_contract_uq").on(t.contractId)],
);
