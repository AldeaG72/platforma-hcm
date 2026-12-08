-- Company isolation for performance evaluation (same rule as 0001_rls.sql).
ALTER TABLE evaluation_cycle ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY evaluation_cycle_tenant ON evaluation_cycle FOR ALL
  USING (company_id = app_company_id() OR app_is_platform_admin())
  WITH CHECK (company_id = app_company_id() OR app_is_platform_admin());
--> statement-breakpoint
ALTER TABLE evaluation ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY evaluation_tenant ON evaluation FOR ALL
  USING (company_id = app_company_id() OR app_is_platform_admin())
  WITH CHECK (company_id = app_company_id() OR app_is_platform_admin());
