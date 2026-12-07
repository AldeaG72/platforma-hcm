// Company (tenant) data. Every table here except `company` itself carries
// `company_id`; Row Level Security policies (drizzle/0001_rls.sql) make sure
// a query only ever sees rows of the company set for the current transaction.
import { boolean, date, index, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

export const company = pgTable("company", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  registeredOffice: text("registered_office").notNull(),
  tradeRegisterNo: text("trade_register_no").notNull(),
  cui: text("cui").notNull().unique(),
  legalRepName: text("legal_rep_name").notNull(),
  legalRepTitle: text("legal_rep_title").notNull(),
  directorName: text("director_name"),
  competentCourt: text("competent_court"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Explicitly assigned roles of a user inside a company.
 * "manager" is not stored: it is derived from the reporting line (stage 2).
 * "employee" is linked to a person record from stage 2 onwards.
 */
export const companyRole = pgEnum("company_role", ["hr", "employee"]);

export const companyUserRole = pgTable(
  "company_user_role",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: companyRole("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("company_user_role_uq").on(t.companyId, t.userId, t.role), index("company_user_role_user_idx").on(t.userId)],
);

export const workPoint = pgTable(
  "work_point",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    address: text("address").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("work_point_name_uq").on(t.companyId, t.name)],
);

export const department = pgTable(
  "department",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("department_name_uq").on(t.companyId, t.name)],
);

export const team = pgTable(
  "team",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id, { onDelete: "cascade" }),
    departmentId: uuid("department_id")
      .notNull()
      .references(() => department.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("team_name_uq").on(t.companyId, t.departmentId, t.name)],
);

export const costCenter = pgTable(
  "cost_center",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("cost_center_code_uq").on(t.companyId, t.code)],
);

/** Company-level corrections of the legal holiday calendar. */
export const holidayOverrideKind = pgEnum("holiday_override_kind", ["added", "removed"]);

export const holidayOverride = pgTable(
  "holiday_override",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    kind: holidayOverrideKind("kind").notNull(),
    name: text("name").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("holiday_override_date_uq").on(t.companyId, t.date)],
);
