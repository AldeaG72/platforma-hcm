CREATE TYPE "public"."generated_document_status" AS ENUM('generated', 'awaiting_signature', 'signed');--> statement-breakpoint
CREATE TYPE "public"."register_kind" AS ENUM('contracts', 'incoming', 'outgoing', 'certificates');--> statement-breakpoint
CREATE TYPE "public"."termination_category" AS ENUM('voluntary', 'employer', 'law');--> statement-breakpoint
CREATE TABLE "document_setting" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_template" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"version" integer NOT NULL,
	"file_name" text NOT NULL,
	"storage_key" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"note" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"uploaded_by_id" text,
	"uploaded_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_template_version_uq" UNIQUE("company_id","code","version")
);
--> statement-breakpoint
CREATE TABLE "generated_document" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"contract_id" uuid,
	"template_code" text NOT NULL,
	"template_version" integer NOT NULL,
	"title" text NOT NULL,
	"status" "generated_document_status" DEFAULT 'generated' NOT NULL,
	"data" jsonb NOT NULL,
	"addendum_no" integer,
	"source_kind" text,
	"source_id" uuid,
	"signed_document_id" uuid,
	"created_by_id" text,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_downloaded_at" timestamp with time zone,
	"signed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "register" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" "register_kind" NOT NULL,
	"start_number" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "register_kind_uq" UNIQUE("company_id","kind")
);
--> statement-breakpoint
CREATE TABLE "register_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"register_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"entry_date" date NOT NULL,
	"subject" text NOT NULL,
	"counterpart" text,
	"person_id" uuid,
	"generated_document_id" uuid,
	"created_by_id" text,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suspension" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"reason_code" text NOT NULL,
	"title" text NOT NULL,
	"legal_basis" text NOT NULL,
	"start_date" date NOT NULL,
	"planned_end_date" date,
	"resumed_on" date,
	"request_no" text,
	"request_date" date,
	"note" text,
	"created_by_id" text,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "termination" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"termination_date" date NOT NULL,
	"last_worked_day" date NOT NULL,
	"basis_code" text NOT NULL,
	"legal_basis" text NOT NULL,
	"category" "termination_category" NOT NULL,
	"request_no" text,
	"request_date" date,
	"leave_due" integer DEFAULT 0 NOT NULL,
	"leave_taken" integer DEFAULT 0 NOT NULL,
	"leave_to_compensate" integer DEFAULT 0 NOT NULL,
	"unpaid_leave_days" integer DEFAULT 0 NOT NULL,
	"unexcused_absence_days" integer DEFAULT 0 NOT NULL,
	"sick_leave_days" integer DEFAULT 0 NOT NULL,
	"debts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"checklist" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"note" text,
	"applied_at" timestamp with time zone,
	"created_by_id" text,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "termination_contract_uq" UNIQUE("contract_id")
);
--> statement-breakpoint
ALTER TABLE "work_schedule" ADD COLUMN "start_time" text;--> statement-breakpoint
ALTER TABLE "work_schedule" ADD COLUMN "end_time" text;--> statement-breakpoint
ALTER TABLE "work_schedule" ADD COLUMN "break_minutes" integer;--> statement-breakpoint
ALTER TABLE "work_schedule" ADD COLUMN "work_days" text;--> statement-breakpoint
ALTER TABLE "document_setting" ADD CONSTRAINT "document_setting_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_template" ADD CONSTRAINT "document_template_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_document" ADD CONSTRAINT "generated_document_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_document" ADD CONSTRAINT "generated_document_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_document" ADD CONSTRAINT "generated_document_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_document" ADD CONSTRAINT "generated_document_signed_document_id_employee_document_id_fk" FOREIGN KEY ("signed_document_id") REFERENCES "public"."employee_document"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register" ADD CONSTRAINT "register_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register_entry" ADD CONSTRAINT "register_entry_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register_entry" ADD CONSTRAINT "register_entry_register_id_register_id_fk" FOREIGN KEY ("register_id") REFERENCES "public"."register"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register_entry" ADD CONSTRAINT "register_entry_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register_entry" ADD CONSTRAINT "register_entry_generated_document_id_generated_document_id_fk" FOREIGN KEY ("generated_document_id") REFERENCES "public"."generated_document"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suspension" ADD CONSTRAINT "suspension_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suspension" ADD CONSTRAINT "suspension_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "termination" ADD CONSTRAINT "termination_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "termination" ADD CONSTRAINT "termination_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "generated_document_person_idx" ON "generated_document" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "generated_document_status_idx" ON "generated_document" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "register_entry_number_idx" ON "register_entry" USING btree ("register_id","number");--> statement-breakpoint
CREATE INDEX "suspension_contract_idx" ON "suspension" USING btree ("contract_id");