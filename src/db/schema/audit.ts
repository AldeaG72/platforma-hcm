// Append-only audit log. The application role may only INSERT and SELECT;
// a trigger additionally rejects any UPDATE or DELETE (see drizzle/0001_rls.sql).
import { bigserial, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { company } from "./tenancy";

export type FieldChanges = Record<string, { old: unknown; new: unknown }>;

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    companyId: uuid("company_id").references(() => company.id, { onDelete: "set null" }),
    actorUserId: text("actor_user_id"),
    actorName: text("actor_name"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    summary: text("summary"),
    changes: jsonb("changes").$type<FieldChanges>(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_company_created_idx").on(t.companyId, t.createdAt), index("audit_log_entity_idx").on(t.entityType, t.entityId)],
);
