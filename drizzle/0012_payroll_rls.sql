-- Company isolation for the payroll and document-request tables (same rule as 0001_rls.sql).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['payroll_month', 'payroll_message', 'bonus_decision_record', 'payroll_statement', 'payroll_statement_line',
                           'payroll_file', 'document_request_type', 'document_request', 'document_request_event'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (company_id = app_company_id() OR app_is_platform_admin()) '
      'WITH CHECK (company_id = app_company_id() OR app_is_platform_admin())',
      t || '_tenant', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Payroll providers are platform-level: managed by the platform administrator.
-- A provider user sees their provider and its client companies; HR sees the
-- provider of their own company.
ALTER TABLE payroll_provider_user ENABLE ROW LEVEL SECURITY;
CREATE POLICY payroll_provider_user_select ON payroll_provider_user FOR SELECT USING (user_id = app_user_id() OR app_is_platform_admin());
CREATE POLICY payroll_provider_user_write ON payroll_provider_user FOR ALL USING (app_is_platform_admin()) WITH CHECK (app_is_platform_admin());
--> statement-breakpoint
ALTER TABLE payroll_provider_client ENABLE ROW LEVEL SECURITY;
CREATE POLICY payroll_provider_client_select ON payroll_provider_client FOR SELECT USING (
  company_id = app_company_id()
  OR app_is_platform_admin()
  OR provider_id IN (SELECT u.provider_id FROM payroll_provider_user u WHERE u.user_id = app_user_id())
);
CREATE POLICY payroll_provider_client_write ON payroll_provider_client FOR ALL USING (app_is_platform_admin()) WITH CHECK (app_is_platform_admin());
--> statement-breakpoint
ALTER TABLE payroll_provider ENABLE ROW LEVEL SECURITY;
CREATE POLICY payroll_provider_select ON payroll_provider FOR SELECT USING (
  app_is_platform_admin()
  OR id IN (SELECT u.provider_id FROM payroll_provider_user u WHERE u.user_id = app_user_id())
  OR id IN (SELECT c.provider_id FROM payroll_provider_client c WHERE c.company_id = app_company_id())
);
CREATE POLICY payroll_provider_write ON payroll_provider FOR ALL USING (app_is_platform_admin()) WITH CHECK (app_is_platform_admin());
--> statement-breakpoint
-- A provider user may read the name of their client companies.
DROP POLICY company_select ON company;
CREATE POLICY company_select ON company FOR SELECT USING (
  id = app_company_id()
  OR app_is_platform_admin()
  OR EXISTS (SELECT 1 FROM company_user_role r WHERE r.company_id = company.id AND r.user_id = app_user_id())
  OR EXISTS (
    SELECT 1 FROM payroll_provider_client c JOIN payroll_provider_user u ON u.provider_id = c.provider_id
    WHERE c.company_id = company.id AND u.user_id = app_user_id()
  )
);
--> statement-breakpoint
-- Every referenced row must belong to the same company (defence against mixing ids).
CREATE OR REPLACE FUNCTION payroll_same_company() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE other uuid;
BEGIN
  IF TG_TABLE_NAME IN ('payroll_message', 'payroll_statement', 'payroll_file') THEN
    SELECT company_id INTO other FROM payroll_month WHERE id = NEW.payroll_month_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'payroll month belongs to another company'; END IF;
  END IF;
  IF TG_TABLE_NAME = 'payroll_statement_line' THEN
    SELECT company_id INTO other FROM payroll_statement WHERE id = NEW.statement_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'statement belongs to another company'; END IF;
  END IF;
  IF TG_TABLE_NAME IN ('payroll_statement_line', 'document_request') THEN
    SELECT company_id INTO other FROM contract WHERE id = NEW.contract_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'contract belongs to another company'; END IF;
  END IF;
  -- PL/pgSQL resolves every NEW.field of a condition, so table-specific fields are read in nested IFs.
  IF TG_TABLE_NAME = 'payroll_file' THEN
    IF NEW.contract_id IS NOT NULL THEN
      SELECT company_id INTO other FROM contract WHERE id = NEW.contract_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'contract belongs to another company'; END IF;
    END IF;
    IF NEW.document_id IS NOT NULL THEN
      SELECT company_id INTO other FROM employee_document WHERE id = NEW.document_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'document belongs to another company'; END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'document_request' THEN
    SELECT company_id INTO other FROM person WHERE id = NEW.person_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'person belongs to another company'; END IF;
    SELECT company_id INTO other FROM document_request_type WHERE id = NEW.type_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'request type belongs to another company'; END IF;
    IF NEW.final_document_id IS NOT NULL THEN
      SELECT company_id INTO other FROM employee_document WHERE id = NEW.final_document_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'document belongs to another company'; END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'document_request_event' THEN
    SELECT company_id INTO other FROM document_request WHERE id = NEW.request_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'request belongs to another company'; END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['payroll_message', 'payroll_statement', 'payroll_statement_line', 'payroll_file', 'document_request', 'document_request_event'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION payroll_same_company()', t || '_same_company', t);
  END LOOP;
END $$;
