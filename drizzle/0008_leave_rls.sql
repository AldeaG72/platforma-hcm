-- Company isolation for the leave tables (same rule as 0001_rls.sql).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leave_type', 'leave_setting', 'leave_entitlement', 'leave_request',
                           'leave_request_event', 'correction_request', 'manager_visibility'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (company_id = app_company_id() OR app_is_platform_admin()) '
      'WITH CHECK (company_id = app_company_id() OR app_is_platform_admin())',
      t || '_tenant', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Every referenced row must belong to the same company (defence against mixing ids).
CREATE OR REPLACE FUNCTION leave_same_company() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE other uuid;
BEGIN
  IF TG_TABLE_NAME IN ('leave_entitlement', 'leave_request') THEN
    SELECT company_id INTO other FROM contract WHERE id = NEW.contract_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'contract belongs to another company'; END IF;
  END IF;
  IF TG_TABLE_NAME = 'leave_request' THEN
    SELECT company_id INTO other FROM person WHERE id = NEW.person_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'person belongs to another company'; END IF;
    SELECT company_id INTO other FROM leave_type WHERE id = NEW.leave_type_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'leave type belongs to another company'; END IF;
    IF NEW.document_id IS NOT NULL THEN
      SELECT company_id INTO other FROM employee_document WHERE id = NEW.document_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'document belongs to another company'; END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'leave_request_event' THEN
    SELECT company_id INTO other FROM leave_request WHERE id = NEW.request_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'request belongs to another company'; END IF;
  END IF;
  IF TG_TABLE_NAME = 'correction_request' THEN
    SELECT company_id INTO other FROM person WHERE id = NEW.person_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'person belongs to another company'; END IF;
  END IF;
  -- Nested IF: PL/pgSQL would resolve NEW.manager_person_id on the other tables too.
  IF TG_TABLE_NAME = 'manager_visibility' THEN
    IF NEW.manager_person_id IS NOT NULL THEN
      SELECT company_id INTO other FROM person WHERE id = NEW.manager_person_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'person belongs to another company'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER leave_entitlement_same_company BEFORE INSERT OR UPDATE ON leave_entitlement FOR EACH ROW EXECUTE FUNCTION leave_same_company();
--> statement-breakpoint
CREATE TRIGGER leave_request_same_company BEFORE INSERT OR UPDATE ON leave_request FOR EACH ROW EXECUTE FUNCTION leave_same_company();
--> statement-breakpoint
CREATE TRIGGER leave_request_event_same_company BEFORE INSERT OR UPDATE ON leave_request_event FOR EACH ROW EXECUTE FUNCTION leave_same_company();
--> statement-breakpoint
CREATE TRIGGER correction_request_same_company BEFORE INSERT OR UPDATE ON correction_request FOR EACH ROW EXECUTE FUNCTION leave_same_company();
--> statement-breakpoint
CREATE TRIGGER manager_visibility_same_company BEFORE INSERT OR UPDATE ON manager_visibility FOR EACH ROW EXECUTE FUNCTION leave_same_company();
