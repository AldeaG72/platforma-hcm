-- Company isolation for the timesheet rules (same rule as 0001_rls.sql).
ALTER TABLE timesheet_setting ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY timesheet_setting_tenant ON timesheet_setting FOR ALL
  USING (company_id = app_company_id() OR app_is_platform_admin())
  WITH CHECK (company_id = app_company_id() OR app_is_platform_admin());
