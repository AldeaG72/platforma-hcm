// Stage 7 (SPEC §6.8, §6.16): documents employees must read and acknowledge
// (versions, reading sessions measured on the server, confirmations) and the
// customizable HR dashboard. Company tables carry company_id and are protected
// by RLS (drizzle/0015_analytics_rls.sql).
import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { person } from "./personnel";
import { company } from "./tenancy";

const ts = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const companyRef = () =>
  uuid("company_id")
    .notNull()
    .references(() => company.id, { onDelete: "cascade" });

export const ackKind = pgEnum("ack_kind", ["ssm", "internal_rules", "policy", "other"]);

/** A document to acknowledge (SSM training, internal rules, a policy). */
export const ackDocument = pgTable("ack_document", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: companyRef(),
  title: text("title").notNull(),
  kind: ackKind("kind").notNull(),
  description: text("description"),
  /** Department ids it applies to; null = every active employee. */
  departmentIds: jsonb("department_ids").$type<string[] | null>(),
  currentVersion: integer("current_version").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: ts("created_at"),
});

/** One published version: the PDF and its pages as images (what the employee scrolls through). */
export const ackDocumentVersion = pgTable(
  "ack_document_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => ackDocument.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    fileName: text("file_name").notNull(),
    storageKey: text("storage_key").notNull(),
    pageKeys: jsonb("page_keys").$type<string[]>().notNull(),
    note: text("note"),
    publishedByName: text("published_by_name").notNull(),
    publishedAt: ts("published_at"),
  },
  (t) => [unique("ack_document_version_uq").on(t.documentId, t.version)],
);

/** Reading progress of one person on one version, measured on the server. */
export const ackReading = pgTable(
  "ack_reading",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => ackDocumentVersion.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    /** Page indexes (0-based) the person has scrolled to. */
    pagesSeen: jsonb("pages_seen").$type<number[]>().notNull().default([]),
    /** Seconds on the document, counted from the browser's heartbeats (each one capped). */
    secondsSpent: integer("seconds_spent").notNull().default(0),
    lastBeatAt: timestamp("last_beat_at", { withTimezone: true }),
    createdAt: ts("created_at"),
  },
  (t) => [unique("ack_reading_uq").on(t.versionId, t.personId)],
);

/** "Am luat la cunoștință": date and time, version and time spent (SPEC §6.8). */
export const acknowledgement = pgTable(
  "acknowledgement",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => ackDocument.id, { onDelete: "cascade" }),
    versionId: uuid("version_id")
      .notNull()
      .references(() => ackDocumentVersion.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    secondsSpent: integer("seconds_spent").notNull(),
    pageCount: integer("page_count").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    acknowledgedAt: ts("acknowledged_at"),
  },
  (t) => [unique("acknowledgement_uq").on(t.versionId, t.personId), index("acknowledgement_person_idx").on(t.personId)],
);

export type DashboardWidget = { key: string; chart?: "line" | "bar" | "pie" };

/** The HR dashboard layout of a user; user_id "*" is the company default for new users. */
export const dashboardLayout = pgTable(
  "dashboard_layout",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    userId: text("user_id").notNull(),
    widgets: jsonb("widgets").$type<DashboardWidget[]>().notNull(),
    period: text("period").notNull().default("year"),
    updatedAt: ts("updated_at"),
  },
  (t) => [unique("dashboard_layout_uq").on(t.companyId, t.userId)],
);

/**
 * Alert thresholds of a company (SPEC §6.20), set by HR: how many days ahead
 * each kind of alert appears and becomes urgent, and which kinds are on.
 * Missing values fall back to the platform defaults (src/lib/alerts.ts).
 */
export const alertSetting = pgTable("alert_setting", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: companyRef().unique(),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  updatedByName: text("updated_by_name"),
  updatedAt: ts("updated_at"),
});
