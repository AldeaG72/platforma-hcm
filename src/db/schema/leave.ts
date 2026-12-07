// Leave (SPEC §5.6, §6.10), the employee's data-correction requests (§6.9) and
// what managers may see about their people (§2.3). Every table carries
// company_id and is protected by RLS (drizzle/0008_leave_rls.sql).
import { boolean, date, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { company } from "./tenancy";
import { contract, employeeDocument, person } from "./personnel";

const ts = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const day = (name: string) => date(name, { mode: "string" });
const companyRef = () =>
  uuid("company_id")
    .notNull()
    .references(() => company.id, { onDelete: "cascade" });

export const leaveKind = pgEnum("leave_kind", ["annual", "none", "event"]);
export const leaveUnit = pgEnum("leave_unit", ["working", "calendar"]);

/** A kind of leave in a company; created from the platform defaults and adjustable (days per event, active). */
export const leaveType = pgTable(
  "leave_type",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    /** Stable key of the platform default, e.g. "co", "death_1". */
    key: text("key").notNull(),
    /** Timesheet code: CO, CFP, CM, CP, EF, DS, CS. */
    code: text("code").notNull(),
    name: text("name").notNull(),
    kind: leaveKind("kind").notNull(),
    /** Days per event (kind = event). */
    eventDays: integer("event_days"),
    unit: leaveUnit("unit").notNull().default("working"),
    documentRequired: boolean("document_required").notNull().default(false),
    documentLabel: text("document_label"),
    paid: boolean("paid").notNull().default(true),
    /** Template code of the request document (template-catalog), when there is one. */
    templateCode: text("template_code"),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [unique("leave_type_key_uq").on(t.companyId, t.key)],
);

export const leaveRounding = pgEnum("leave_rounding", ["nearest", "down", "up"]);

/** Company leave rules. */
export const leaveSetting = pgTable("leave_setting", {
  companyId: uuid("company_id")
    .primaryKey()
    .references(() => company.id, { onDelete: "cascade" }),
  rounding: leaveRounding("rounding").notNull().default("nearest"),
  /** Days carried over from a year expire this many months after 1 January of the next year. */
  carryoverMonths: integer("carryover_months").notNull().default(18),
  /** Original medical certificates are due by this day of the following month. */
  sickOriginalDay: integer("sick_original_day").notNull().default(5),
  updatedAt: ts("updated_at"),
});

/** Annual-leave carry-over into a year for one contract (the yearly right comes from the contract). */
export const leaveEntitlement = pgTable(
  "leave_entitlement",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    carryoverDays: integer("carryover_days").notNull().default(0),
    carryoverExpiresOn: day("carryover_expires_on"),
    note: text("note"),
    updatedByName: text("updated_by_name"),
    updatedAt: ts("updated_at"),
  },
  (t) => [unique("leave_entitlement_uq").on(t.contractId, t.year)],
);

export const leaveStatus = pgEnum("leave_status", ["pending_manager", "pending_hr", "approved", "rejected", "cancelled"]);
export const cancelStatus = pgEnum("leave_cancel_status", ["pending_manager", "pending_hr"]);

export const leaveRequest = pgTable(
  "leave_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "restrict" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "restrict" }),
    leaveTypeId: uuid("leave_type_id")
      .notNull()
      .references(() => leaveType.id, { onDelete: "restrict" }),
    startDate: day("start_date").notNull(),
    endDate: day("end_date").notNull(),
    /** Days counted (working or calendar, per type), after any partial cancellation. */
    days: integer("days").notNull(),
    status: leaveStatus("status").notNull(),
    /** Family events: relation (e.g. "Mama") and the date of the event. */
    eventRelation: text("event_relation"),
    eventDate: day("event_date"),
    note: text("note"),
    /** Supporting document (medical certificate, birth certificate…) in the employee file. */
    documentId: uuid("document_id").references(() => employeeDocument.id, { onDelete: "set null" }),
    /** Medical leave details (SPEC §5.6). */
    sickSeries: text("sick_series"),
    sickNumber: text("sick_number"),
    sickCode: text("sick_code"),
    sickOriginalReceivedOn: day("sick_original_received_on"),
    /** An employee's request to cancel (from this day on), going through the same approvals. */
    cancelFrom: day("cancel_from"),
    cancelStatus: cancelStatus("cancel_status"),
    cancelReason: text("cancel_reason"),
    /** Original end before a partial cancellation. */
    originalEndDate: day("original_end_date"),
    createdByUserId: text("created_by_user_id"),
    createdByName: text("created_by_name"),
    createdAt: ts("created_at"),
    updatedAt: ts("updated_at"),
  },
  (t) => [index("leave_request_contract_idx").on(t.contractId, t.startDate), index("leave_request_status_idx").on(t.companyId, t.status)],
);

/** Every step of a request (SPEC §6.10: each step stays in the request history). */
export const leaveRequestEvent = pgTable(
  "leave_request_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => leaveRequest.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    reason: text("reason"),
    actorUserId: text("actor_user_id"),
    actorName: text("actor_name"),
    createdAt: ts("created_at"),
  },
  (t) => [index("leave_request_event_request_idx").on(t.requestId)],
);

export const correctionStatus = pgEnum("correction_status", ["open", "resolved", "rejected"]);

/** "Cer corectarea unor date" from the employee profile (SPEC §6.9). */
export const correctionRequest = pgTable("correction_request", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: companyRef(),
  personId: uuid("person_id")
    .notNull()
    .references(() => person.id, { onDelete: "cascade" }),
  message: text("message").notNull(),
  status: correctionStatus("status").notNull().default("open"),
  response: text("response"),
  createdByUserId: text("created_by_user_id"),
  createdAt: ts("created_at"),
  resolvedByName: text("resolved_by_name"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
});

/**
 * Sensitive fields managers may see (SPEC §2.3): the company rule (manager_person_id
 * null) and exceptions for one manager. Missing keys use the platform default (hidden).
 */
export const managerVisibility = pgTable(
  "manager_visibility",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    managerPersonId: uuid("manager_person_id").references(() => person.id, { onDelete: "cascade" }),
    fields: jsonb("fields").$type<Record<string, boolean>>().notNull().default({}),
    updatedByName: text("updated_by_name"),
    updatedAt: ts("updated_at"),
  },
  (t) => [unique("manager_visibility_uq").on(t.companyId, t.managerPersonId).nullsNotDistinct()],
);
