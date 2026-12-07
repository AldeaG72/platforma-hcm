CREATE TYPE "public"."contract_change_status" AS ENUM('scheduled', 'applied');--> statement-breakpoint
CREATE TYPE "public"."contract_status" AS ENUM('active', 'suspended', 'terminated');--> statement-breakpoint
CREATE TYPE "public"."duration_type" AS ENUM('indefinite', 'fixed');--> statement-breakpoint
CREATE TYPE "public"."function_type" AS ENUM('execution', 'management');--> statement-breakpoint
CREATE TYPE "public"."gender" AS ENUM('M', 'F');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('checked', 'applied', 'discarded');--> statement-breakpoint
CREATE TYPE "public"."norm_type" AS ENUM('full', 'part');--> statement-breakpoint
CREATE TYPE "public"."probation_unit" AS ENUM('calendar', 'working');--> statement-breakpoint
CREATE TYPE "public"."schedule_kind" AS ENUM('fixed', 'shifts', 'individual');--> statement-breakpoint
CREATE TYPE "public"."work_mode" AS ENUM('office', 'field', 'hybrid', 'telework', 'remote');--> statement-breakpoint
CREATE TABLE "contract" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"number" text NOT NULL,
	"signed_on" date NOT NULL,
	"employee_no" text NOT NULL,
	"duration_type" "duration_type" NOT NULL,
	"end_date" date,
	"fixed_term_reason" text,
	"start_date" date NOT NULL,
	"job_title" text NOT NULL,
	"cor_code" text NOT NULL,
	"function_type" "function_type" NOT NULL,
	"norm_type" "norm_type" NOT NULL,
	"hours_per_day" integer NOT NULL,
	"work_schedule_id" uuid,
	"work_point_id" uuid,
	"work_mode" "work_mode" NOT NULL,
	"department_id" uuid,
	"team_id" uuid,
	"cost_center_id" uuid,
	"manager_person_id" uuid,
	"base_salary" numeric(12, 2) NOT NULL,
	"annual_leave_days" integer NOT NULL,
	"notice_resignation_days" integer NOT NULL,
	"notice_dismissal_days" integer NOT NULL,
	"probation_days" integer DEFAULT 0 NOT NULL,
	"probation_unit" "probation_unit" DEFAULT 'calendar' NOT NULL,
	"probation_end_date" date,
	"meal_ticket_value" numeric(8, 2),
	"status" "contract_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_employee_no_uq" UNIQUE("company_id","employee_no")
);
--> statement-breakpoint
CREATE TABLE "contract_change" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"field" text NOT NULL,
	"old_value" text,
	"new_value" text,
	"effective_date" date NOT NULL,
	"reason" text,
	"addendum_no" integer,
	"status" "contract_change_status" NOT NULL,
	"created_by_user_id" text,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dependent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"name" text NOT NULL,
	"cnp" text,
	"relation" text NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_category" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"is_sensitive" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_category_name_uq" UNIQUE("company_id","name")
);
--> statement-breakpoint
CREATE TABLE "employee_document" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"title" text NOT NULL,
	"file_name" text NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"expires_on" date,
	"uploaded_by_user_id" text,
	"uploaded_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employee_document_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "import_batch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"status" "import_status" DEFAULT 'checked' NOT NULL,
	"payload" jsonb NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "person" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"last_name" text NOT NULL,
	"first_name" text NOT NULL,
	"cnp" text,
	"birth_date" date,
	"gender" "gender",
	"citizenship" text DEFAULT 'română' NOT NULL,
	"id_doc_type" text,
	"id_series" text,
	"id_number" text,
	"id_issuer" text,
	"id_issued_on" date,
	"id_expires_on" date,
	"domicile_address" text,
	"residence_address" text,
	"personal_email" text,
	"personal_phone" text,
	"work_email" text,
	"work_phone" text,
	"emergency_contact_name" text,
	"emergency_contact_phone" text,
	"education_level" text,
	"education_institution" text,
	"education_specialization" text,
	"marital_status" text,
	"iban" text,
	"bank_name" text,
	"residence_permit_no" text,
	"residence_permit_expires_on" date,
	"work_permit_no" text,
	"work_permit_issued_on" date,
	"work_permit_expires_on" date,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_cnp_uq" UNIQUE("company_id","cnp")
);
--> statement-breakpoint
CREATE TABLE "work_schedule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "schedule_kind" NOT NULL,
	"hours_per_day" integer DEFAULT 8 NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_schedule_name_uq" UNIQUE("company_id","name")
);
--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_work_schedule_id_work_schedule_id_fk" FOREIGN KEY ("work_schedule_id") REFERENCES "public"."work_schedule"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_work_point_id_work_point_id_fk" FOREIGN KEY ("work_point_id") REFERENCES "public"."work_point"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_department_id_department_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."department"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_cost_center_id_cost_center_id_fk" FOREIGN KEY ("cost_center_id") REFERENCES "public"."cost_center"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_manager_person_id_person_id_fk" FOREIGN KEY ("manager_person_id") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_change" ADD CONSTRAINT "contract_change_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_change" ADD CONSTRAINT "contract_change_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dependent" ADD CONSTRAINT "dependent_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dependent" ADD CONSTRAINT "dependent_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_category" ADD CONSTRAINT "document_category_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_document" ADD CONSTRAINT "employee_document_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_document" ADD CONSTRAINT "employee_document_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_document" ADD CONSTRAINT "employee_document_category_id_document_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."document_category"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_schedule" ADD CONSTRAINT "work_schedule_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contract_person_idx" ON "contract" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "contract_manager_idx" ON "contract" USING btree ("manager_person_id");--> statement-breakpoint
CREATE INDEX "contract_change_contract_idx" ON "contract_change" USING btree ("contract_id","effective_date");--> statement-breakpoint
CREATE INDEX "employee_document_person_idx" ON "employee_document" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "person_name_idx" ON "person" USING btree ("company_id","last_name","first_name");