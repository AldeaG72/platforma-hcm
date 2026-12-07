-- Company isolation for the timesheet and monthly-variable tables (same rule as 0001_rls.sql).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['timesheet', 'timesheet_day', 'timesheet_correction', 'variable_type', 'monthly_variable_line'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (company_id = app_company_id() OR app_is_platform_admin()) '
      'WITH CHECK (company_id = app_company_id() OR app_is_platform_admin())',
      t || '_tenant', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Every referenced row must belong to the same company (defence against mixing ids).
CREATE OR REPLACE FUNCTION timesheet_same_company() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE other uuid;
BEGIN
  IF TG_TABLE_NAME IN ('timesheet_day', 'timesheet_correction', 'monthly_variable_line') THEN
    SELECT company_id INTO other FROM contract WHERE id = NEW.contract_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'contract belongs to another company'; END IF;
  END IF;
  IF TG_TABLE_NAME IN ('timesheet_day', 'timesheet_correction') THEN
    SELECT company_id INTO other FROM timesheet WHERE id = NEW.timesheet_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'timesheet belongs to another company'; END IF;
  END IF;
  IF TG_TABLE_NAME = 'timesheet_day' THEN
    IF NEW.department_id IS NOT NULL THEN
      SELECT company_id INTO other FROM department WHERE id = NEW.department_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'department belongs to another company'; END IF;
    END IF;
    IF NEW.cost_center_id IS NOT NULL THEN
      SELECT company_id INTO other FROM cost_center WHERE id = NEW.cost_center_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'cost centre belongs to another company'; END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'monthly_variable_line' THEN
    SELECT company_id INTO other FROM variable_type WHERE id = NEW.variable_type_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'variable type belongs to another company'; END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER timesheet_day_same_company BEFORE INSERT OR UPDATE ON timesheet_day FOR EACH ROW EXECUTE FUNCTION timesheet_same_company();
--> statement-breakpoint
CREATE TRIGGER timesheet_correction_same_company BEFORE INSERT OR UPDATE ON timesheet_correction FOR EACH ROW EXECUTE FUNCTION timesheet_same_company();
--> statement-breakpoint
CREATE TRIGGER monthly_variable_line_same_company BEFORE INSERT OR UPDATE ON monthly_variable_line FOR EACH ROW EXECUTE FUNCTION timesheet_same_company();
