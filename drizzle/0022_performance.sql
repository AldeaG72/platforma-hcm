CREATE TYPE "public"."evaluation_cycle_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TABLE "evaluation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"cycle_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"evaluator_person_id" uuid,
	"self_scores" jsonb,
	"self_comment" text,
	"self_submitted_at" timestamp with time zone,
	"manager_scores" jsonb,
	"manager_comment" text,
	"goals" text,
	"overall" integer,
	"manager_submitted_at" timestamp with time zone,
	"manager_name" text,
	"acknowledged_at" timestamp with time zone,
	"employee_comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluation_cycle_contract_uq" UNIQUE("cycle_id","contract_id")
);
--> statement-breakpoint
CREATE TABLE "evaluation_cycle" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"period_from" date NOT NULL,
	"period_to" date NOT NULL,
	"due_on" date NOT NULL,
	"criteria" jsonb NOT NULL,
	"status" "evaluation_cycle_status" DEFAULT 'open' NOT NULL,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "evaluation" ADD CONSTRAINT "evaluation_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation" ADD CONSTRAINT "evaluation_cycle_id_evaluation_cycle_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."evaluation_cycle"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation" ADD CONSTRAINT "evaluation_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation" ADD CONSTRAINT "evaluation_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation" ADD CONSTRAINT "evaluation_evaluator_person_id_person_id_fk" FOREIGN KEY ("evaluator_person_id") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_cycle" ADD CONSTRAINT "evaluation_cycle_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evaluation_person_idx" ON "evaluation" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "evaluation_evaluator_idx" ON "evaluation" USING btree ("evaluator_person_id");