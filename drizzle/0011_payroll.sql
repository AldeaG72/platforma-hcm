CREATE TYPE "public"."payroll_author_role" AS ENUM('hr', 'provider');--> statement-breakpoint
CREATE TYPE "public"."payroll_file_kind" AS ENUM('payslip', 'document');--> statement-breakpoint
CREATE TYPE "public"."payroll_file_status" AS ENUM('pending', 'published');--> statement-breakpoint
CREATE TYPE "public"."payroll_month_status" AS ENUM('timesheet_validated', 'downloaded', 'statement_uploaded', 'approved', 'returned');--> statement-breakpoint
CREATE TYPE "public"."document_request_route" AS ENUM('hr_only', 'outsourcing');--> statement-breakpoint
CREATE TYPE "public"."document_request_status" AS ENUM('new', 'at_provider', 'to_check', 'to_sign', 'done', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TABLE "bonus_decision_record" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"month" text NOT NULL,
	"number" text NOT NULL,
	"decision_date" date NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bonus_decision_record_uq" UNIQUE("company_id","month")
);
--> statement-breakpoint
CREATE TABLE "document_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"purpose" text,
	"period_from" date,
	"period_to" date,
	"copies" integer DEFAULT 1 NOT NULL,
	"note" text,
	"status" "document_request_status" DEFAULT 'new' NOT NULL,
	"provider_file_key" text,
	"provider_file_name" text,
	"register_no" text,
	"register_date" date,
	"final_document_id" uuid,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_request_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"action" text NOT NULL,
	"from_status" text,
	"to_status" text,
	"message" text,
	"by_name" text NOT NULL,
	"by_role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_request_type" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"route" "document_request_route" NOT NULL,
	"template_code" text,
	"ask_purpose" boolean DEFAULT true NOT NULL,
	"ask_period" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	CONSTRAINT "document_request_type_key_uq" UNIQUE("company_id","key"),
	CONSTRAINT "document_request_type_name_uq" UNIQUE("company_id","name")
);
--> statement-breakpoint
CREATE TABLE "payroll_file" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"payroll_month_id" uuid NOT NULL,
	"kind" "payroll_file_kind" NOT NULL,
	"title" text NOT NULL,
	"file_name" text NOT NULL,
	"storage_key" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"contract_id" uuid,
	"status" "payroll_file_status" DEFAULT 'pending' NOT NULL,
	"document_id" uuid,
	"uploaded_by_name" text NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_file_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "payroll_message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"payroll_month_id" uuid NOT NULL,
	"author_name" text NOT NULL,
	"author_role" "payroll_author_role" NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payroll_month" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"month" text NOT NULL,
	"status" "payroll_month_status" DEFAULT 'timesheet_validated' NOT NULL,
	"downloaded_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"approved_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_month_uq" UNIQUE("company_id","month")
);
--> statement-breakpoint
CREATE TABLE "payroll_provider" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"cui" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_provider_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "payroll_provider_client" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"provider_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_provider_client_company_uq" UNIQUE("company_id")
);
--> statement-breakpoint
CREATE TABLE "payroll_provider_user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_provider_user_uq" UNIQUE("provider_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "payroll_statement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"payroll_month_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"differences" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"uploaded_by_name" text NOT NULL,
	"uploaded_by_role" "payroll_author_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payroll_statement_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"statement_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"employee_no" text NOT NULL,
	"cnp" text,
	"name" text NOT NULL,
	"working_days" numeric(12, 2),
	"worked_days" numeric(12, 2),
	"worked_hours" numeric(12, 2),
	"annual_leave_days" numeric(12, 2),
	"sick_days_employer" numeric(12, 2),
	"sick_days_fnuass" numeric(12, 2),
	"base_salary" numeric(12, 2),
	"allowances" numeric(12, 2),
	"overtime_pay" numeric(12, 2),
	"bonuses" numeric(12, 2),
	"annual_leave_pay" numeric(12, 2),
	"sick_pay" numeric(12, 2),
	"gross" numeric(12, 2),
	"cas" numeric(12, 2),
	"cass" numeric(12, 2),
	"personal_deduction" numeric(12, 2),
	"income_tax" numeric(12, 2),
	"meal_ticket_count" numeric(12, 2),
	"meal_ticket_value" numeric(12, 2),
	"deductions" numeric(12, 2),
	"net" numeric(12, 2),
	"payable" numeric(12, 2),
	"cam" numeric(12, 2),
	"total_cost" numeric(12, 2)
);
--> statement-breakpoint
ALTER TABLE "bonus_decision_record" ADD CONSTRAINT "bonus_decision_record_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request" ADD CONSTRAINT "document_request_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request" ADD CONSTRAINT "document_request_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request" ADD CONSTRAINT "document_request_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request" ADD CONSTRAINT "document_request_type_id_document_request_type_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."document_request_type"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request" ADD CONSTRAINT "document_request_final_document_id_employee_document_id_fk" FOREIGN KEY ("final_document_id") REFERENCES "public"."employee_document"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_event" ADD CONSTRAINT "document_request_event_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_event" ADD CONSTRAINT "document_request_event_request_id_document_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."document_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_type" ADD CONSTRAINT "document_request_type_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_file" ADD CONSTRAINT "payroll_file_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_file" ADD CONSTRAINT "payroll_file_payroll_month_id_payroll_month_id_fk" FOREIGN KEY ("payroll_month_id") REFERENCES "public"."payroll_month"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_file" ADD CONSTRAINT "payroll_file_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_file" ADD CONSTRAINT "payroll_file_document_id_employee_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."employee_document"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_message" ADD CONSTRAINT "payroll_message_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_message" ADD CONSTRAINT "payroll_message_payroll_month_id_payroll_month_id_fk" FOREIGN KEY ("payroll_month_id") REFERENCES "public"."payroll_month"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_month" ADD CONSTRAINT "payroll_month_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_provider_client" ADD CONSTRAINT "payroll_provider_client_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_provider_client" ADD CONSTRAINT "payroll_provider_client_provider_id_payroll_provider_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."payroll_provider"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_provider_user" ADD CONSTRAINT "payroll_provider_user_provider_id_payroll_provider_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."payroll_provider"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_provider_user" ADD CONSTRAINT "payroll_provider_user_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_statement" ADD CONSTRAINT "payroll_statement_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_statement" ADD CONSTRAINT "payroll_statement_payroll_month_id_payroll_month_id_fk" FOREIGN KEY ("payroll_month_id") REFERENCES "public"."payroll_month"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_statement_line" ADD CONSTRAINT "payroll_statement_line_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_statement_line" ADD CONSTRAINT "payroll_statement_line_statement_id_payroll_statement_id_fk" FOREIGN KEY ("statement_id") REFERENCES "public"."payroll_statement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_statement_line" ADD CONSTRAINT "payroll_statement_line_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_request_status_idx" ON "document_request" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "document_request_person_idx" ON "document_request" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "document_request_event_request_idx" ON "document_request_event" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "payroll_file_month_idx" ON "payroll_file" USING btree ("payroll_month_id");--> statement-breakpoint
CREATE INDEX "payroll_file_contract_idx" ON "payroll_file" USING btree ("contract_id");--> statement-breakpoint
CREATE INDEX "payroll_message_month_idx" ON "payroll_message" USING btree ("payroll_month_id");--> statement-breakpoint
CREATE INDEX "payroll_provider_client_provider_idx" ON "payroll_provider_client" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "payroll_provider_user_user_idx" ON "payroll_provider_user" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "payroll_statement_month_idx" ON "payroll_statement" USING btree ("payroll_month_id");--> statement-breakpoint
CREATE INDEX "payroll_statement_line_statement_idx" ON "payroll_statement_line" USING btree ("statement_id");