CREATE TYPE "public"."overtime_mode" AS ENUM('paid', 'time_off');--> statement-breakpoint
CREATE TYPE "public"."timesheet_status" AS ENUM('open', 'validated');--> statement-breakpoint
CREATE TYPE "public"."variable_kind" AS ENUM('earning', 'deduction');--> statement-breakpoint
CREATE TABLE "monthly_variable_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"month" text NOT NULL,
	"contract_id" uuid NOT NULL,
	"variable_type_id" uuid NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"note" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "timesheet" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"month" text NOT NULL,
	"status" timesheet_status DEFAULT 'open' NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"validated_at" timestamp with time zone,
	"validated_by_name" text,
	CONSTRAINT "timesheet_month_uq" UNIQUE("company_id","month")
);
--> statement-breakpoint
CREATE TABLE "timesheet_correction" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"timesheet_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"date" date NOT NULL,
	"changes" jsonb NOT NULL,
	"reason" text,
	"after_validation" boolean DEFAULT false NOT NULL,
	"by_name" text NOT NULL,
	"by_role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "timesheet_day" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"timesheet_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"date" date NOT NULL,
	"employed" boolean DEFAULT true NOT NULL,
	"planned_hours" numeric(5, 2) DEFAULT 0 NOT NULL,
	"auto_code" text,
	"auto_hours" numeric(5, 2) DEFAULT 0 NOT NULL,
	"auto_start" text,
	"auto_end" text,
	"auto_night_hours" numeric(5, 2) DEFAULT 0 NOT NULL,
	"auto_weekend_holiday_hours" numeric(5, 2) DEFAULT 0 NOT NULL,
	"department_id" uuid,
	"cost_center_id" uuid,
	"plan_hours" numeric(5, 2),
	"plan_start" text,
	"plan_end" text,
	"code" text,
	"worked_hours" numeric(5, 2),
	"start_time" text,
	"end_time" text,
	"night_hours" numeric(5, 2),
	"weekend_holiday_hours" numeric(5, 2),
	"overtime_hours" numeric(5, 2) DEFAULT 0 NOT NULL,
	"overtime_mode" "overtime_mode",
	"note" text,
	"updated_by_name" text,
	"updated_at" timestamp with time zone,
	CONSTRAINT "timesheet_day_uq" UNIQUE("contract_id","date")
);
--> statement-breakpoint
CREATE TABLE "variable_type" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"kind" "variable_kind" NOT NULL,
	"in_bonus_decision" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	CONSTRAINT "variable_type_key_uq" UNIQUE("company_id","key"),
	CONSTRAINT "variable_type_name_uq" UNIQUE("company_id","name")
);
--> statement-breakpoint
ALTER TABLE "work_schedule" ADD COLUMN "weekdays" integer[] DEFAULT '{1,2,3,4,5}'::integer[] NOT NULL;--> statement-breakpoint
ALTER TABLE "work_schedule" ADD COLUMN "cycle" jsonb;--> statement-breakpoint
ALTER TABLE "work_schedule" ADD COLUMN "cycle_start" date;--> statement-breakpoint
ALTER TABLE "monthly_variable_line" ADD CONSTRAINT "monthly_variable_line_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_variable_line" ADD CONSTRAINT "monthly_variable_line_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_variable_line" ADD CONSTRAINT "monthly_variable_line_variable_type_id_variable_type_id_fk" FOREIGN KEY ("variable_type_id") REFERENCES "public"."variable_type"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timesheet" ADD CONSTRAINT "timesheet_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timesheet_correction" ADD CONSTRAINT "timesheet_correction_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timesheet_correction" ADD CONSTRAINT "timesheet_correction_timesheet_id_timesheet_id_fk" FOREIGN KEY ("timesheet_id") REFERENCES "public"."timesheet"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timesheet_correction" ADD CONSTRAINT "timesheet_correction_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timesheet_day" ADD CONSTRAINT "timesheet_day_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timesheet_day" ADD CONSTRAINT "timesheet_day_timesheet_id_timesheet_id_fk" FOREIGN KEY ("timesheet_id") REFERENCES "public"."timesheet"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timesheet_day" ADD CONSTRAINT "timesheet_day_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timesheet_day" ADD CONSTRAINT "timesheet_day_department_id_department_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."department"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timesheet_day" ADD CONSTRAINT "timesheet_day_cost_center_id_cost_center_id_fk" FOREIGN KEY ("cost_center_id") REFERENCES "public"."cost_center"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variable_type" ADD CONSTRAINT "variable_type_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "monthly_variable_month_idx" ON "monthly_variable_line" USING btree ("company_id","month");--> statement-breakpoint
CREATE INDEX "timesheet_correction_sheet_idx" ON "timesheet_correction" USING btree ("timesheet_id","contract_id");--> statement-breakpoint
CREATE INDEX "timesheet_day_sheet_idx" ON "timesheet_day" USING btree ("timesheet_id");