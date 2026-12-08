-- Company isolation for the alert thresholds (same rule as 0001_rls.sql).
ALTER TABLE alert_setting ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY alert_setting_tenant ON alert_setting FOR ALL
  USING (company_id = app_company_id() OR app_is_platform_admin())
  WITH CHECK (company_id = app_company_id() OR app_is_platform_admin());
