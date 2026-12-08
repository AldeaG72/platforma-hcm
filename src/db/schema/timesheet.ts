// Timesheet and monthly variables (SPEC §5.7, §6.11, §6.12). Every table carries
// company_id and is protected by RLS (drizzle/0010_timesheet_rls.sql).
import { boolean, date, index, jsonb, numeric, pgEnum, pgTable, text, timestamp, unique, uuid, integer } from "drizzle-orm/pg-core";
import { company, costCenter, department } from "./tenancy";
import { contract } from "./personnel";

const ts = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const day = (name: string) => date(name, { mode: "string" });
const hours = (name: string) => numeric(name, { precision: 5, scale: 2, mode: "number" });
const companyRef = () =>
  uuid("company_id")
    .notNull()
    .references(() => company.id, { onDelete: "cascade" });

export const timesheetStatus = pgEnum("timesheet_status", ["open", "validated"]);

/** One month of a company's timesheet; once validated by HR it is locked (later corrections are logged). */
export const timesheet = pgTable(
  "timesheet",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    /** "YYYY-MM". */
    month: text("month").notNull(),
    status: timesheetStatus("status").notNull().default("open"),
    generatedAt: ts("generated_at"),
    validatedAt: timestamp("validated_at", { withTimezone: true }),
    validatedByName: text("validated_by_name"),
  },
  (t) => [unique("timesheet_month_uq").on(t.companyId, t.month)],
);

/**
 * Company timesheet rules. With `managerCloseDay` set, a month closes for
 * managers on that day of the following month (HR can still edit and validate).
 */
export const timesheetSetting = pgTable("timesheet_setting", {
  companyId: uuid("company_id")
    .primaryKey()
    .references(() => company.id, { onDelete: "cascade" }),
  managerCloseDay: integer("manager_close_day"),
  updatedByName: text("updated_by_name"),
  updatedAt: ts("updated_at"),
});

export const overtimeMode = pgEnum("overtime_mode", ["paid", "time_off"]);

/**
 * One contract × day. The `auto*` columns are regenerated from the schedule, the
 * approved leave, holidays, suspensions and the employment dates while the month
 * is open; the other columns are entered by the manager or HR and survive
 * regeneration (effective value = entered ?? auto).
 */
export const timesheetDay = pgTable(
  "timesheet_day",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    timesheetId: uuid("timesheet_id")
      .notNull()
      .references(() => timesheet.id, { onDelete: "cascade" }),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "cascade" }),
    date: day("date").notNull(),
    /** False before the start or after the end of the contract (the cell stays empty). */
    employed: boolean("employed").notNull().default(true),
    plannedHours: hours("planned_hours").notNull().default(0),
    autoCode: text("auto_code"),
    autoHours: hours("auto_hours").notNull().default(0),
    autoStart: text("auto_start"),
    autoEnd: text("auto_end"),
    autoNightHours: hours("auto_night_hours").notNull().default(0),
    autoWeekendHolidayHours: hours("auto_weekend_holiday_hours").notNull().default(0),
    /** Department and cost centre on that day (transfers within the month, SPEC §7.5). */
    departmentId: uuid("department_id").references(() => department.id, { onDelete: "set null" }),
    costCenterId: uuid("cost_center_id").references(() => costCenter.id, { onDelete: "set null" }),
    /** Individual schedules: the planned shift entered for the month. */
    planHours: hours("plan_hours"),
    planStart: text("plan_start"),
    planEnd: text("plan_end"),
    /** Corrections: code (e.g. NE = absență nemotivată), hours, check-in/out for the attendance sheet. */
    code: text("code"),
    workedHours: hours("worked_hours"),
    startTime: text("start_time"),
    endTime: text("end_time"),
    nightHours: hours("night_hours"),
    weekendHolidayHours: hours("weekend_holiday_hours"),
    overtimeHours: hours("overtime_hours").notNull().default(0),
    overtimeMode: overtimeMode("overtime_mode"),
    note: text("note"),
    updatedByName: text("updated_by_name"),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (t) => [unique("timesheet_day_uq").on(t.contractId, t.date), index("timesheet_day_sheet_idx").on(t.timesheetId)],
);

/** History of manual entries; `afterValidation` marks corrections of a locked month. */
export const timesheetCorrection = pgTable(
  "timesheet_correction",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    timesheetId: uuid("timesheet_id")
      .notNull()
      .references(() => timesheet.id, { onDelete: "cascade" }),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "cascade" }),
    date: day("date").notNull(),
    changes: jsonb("changes").$type<Record<string, { old: unknown; new: unknown }>>().notNull(),
    reason: text("reason"),
    afterValidation: boolean("after_validation").notNull().default(false),
    byName: text("by_name").notNull(),
    byRole: text("by_role").notNull(),
    createdAt: ts("created_at"),
  },
  (t) => [index("timesheet_correction_sheet_idx").on(t.timesheetId, t.contractId)],
);

export const variableKind = pgEnum("variable_kind", ["earning", "deduction"]);

/** Types of monthly variables (bonus, advance, deduction…), configurable per company. */
export const variableType = pgTable(
  "variable_type",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    kind: variableKind("kind").notNull(),
    /** Goes into the bonus decision (decizia de primă). */
    inBonusDecision: boolean("in_bonus_decision").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
  },
  (t) => [unique("variable_type_key_uq").on(t.companyId, t.key), unique("variable_type_name_uq").on(t.companyId, t.name)],
);

/** One amount for one contract in one month. */
export const monthlyVariableLine = pgTable(
  "monthly_variable_line",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    month: text("month").notNull(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "restrict" }),
    variableTypeId: uuid("variable_type_id")
      .notNull()
      .references(() => variableType.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 12, scale: 2, mode: "number" }).notNull(),
    note: text("note"),
    source: text("source").notNull().default("manual"),
    createdByName: text("created_by_name").notNull(),
    createdAt: ts("created_at"),
  },
  (t) => [index("monthly_variable_month_idx").on(t.companyId, t.month)],
);
