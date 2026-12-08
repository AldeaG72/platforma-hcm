CREATE TABLE "timesheet_setting" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"manager_close_day" integer,
	"updated_by_name" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "timesheet_setting" ADD CONSTRAINT "timesheet_setting_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;