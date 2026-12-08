// Performance evaluation (from the Global Records comparison; de confirmat with
// HR): HR runs cycles, the employee assesses themselves, the manager evaluates,
// the employee confirms having read the result. Company tables carry company_id
// and are protected by RLS (drizzle/0023_performance_rls.sql).
import { date, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { contract, person } from "./personnel";
import { company } from "./tenancy";

const ts = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const companyRef = () =>
  uuid("company_id")
    .notNull()
    .references(() => company.id, { onDelete: "cascade" });
const day = (name: string) => date(name, { mode: "string" });

export const evaluationCycleStatus = pgEnum("evaluation_cycle_status", ["open", "closed"]);

export type EvaluationCriterion = { key: string; label: string };
export type Scores = Record<string, number>;

/** An evaluation round (e.g. "Evaluare anuală 2026"). */
export const evaluationCycle = pgTable("evaluation_cycle", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: companyRef(),
  name: text("name").notNull(),
  periodFrom: day("period_from").notNull(),
  periodTo: day("period_to").notNull(),
  /** Self-evaluations and manager evaluations are due by this day. */
  dueOn: day("due_on").notNull(),
  criteria: jsonb("criteria").$type<EvaluationCriterion[]>().notNull(),
  status: evaluationCycleStatus("status").notNull().default("open"),
  createdByName: text("created_by_name"),
  createdAt: ts("created_at"),
  closedAt: timestamp("closed_at", { withTimezone: true }),
});

/** One contract's evaluation in a cycle. */
export const evaluation = pgTable(
  "evaluation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: companyRef(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => evaluationCycle.id, { onDelete: "cascade" }),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    /** The evaluator: the contract's manager when the cycle started (HR can change it). */
    evaluatorPersonId: uuid("evaluator_person_id").references(() => person.id, { onDelete: "set null" }),
    selfScores: jsonb("self_scores").$type<Scores>(),
    selfComment: text("self_comment"),
    selfSubmittedAt: timestamp("self_submitted_at", { withTimezone: true }),
    managerScores: jsonb("manager_scores").$type<Scores>(),
    managerComment: text("manager_comment"),
    goals: text("goals"),
    overall: integer("overall"),
    managerSubmittedAt: timestamp("manager_submitted_at", { withTimezone: true }),
    managerName: text("manager_name"),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    employeeComment: text("employee_comment"),
    createdAt: ts("created_at"),
  },
  (t) => [unique("evaluation_cycle_contract_uq").on(t.cycleId, t.contractId), index("evaluation_person_idx").on(t.personId), index("evaluation_evaluator_idx").on(t.evaluatorPersonId)],
);
