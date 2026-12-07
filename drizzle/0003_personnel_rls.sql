-- Company isolation for the personnel tables (same rule as 0001_rls.sql).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['work_schedule', 'document_category', 'person', 'dependent', 'contract',
                           'contract_change', 'employee_document', 'import_batch'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (company_id = app_company_id() OR app_is_platform_admin()) '
      'WITH CHECK (company_id = app_company_id() OR app_is_platform_admin())',
      t || '_tenant', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- A contract, its history and documents must belong to the same company as the
-- person they reference (defence against mixing ids across companies).
CREATE OR REPLACE FUNCTION personnel_same_company() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE other uuid;
BEGIN
  IF TG_TABLE_NAME IN ('contract', 'dependent', 'employee_document') THEN
    SELECT company_id INTO other FROM person WHERE id = NEW.person_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'person belongs to another company'; END IF;
  END IF;
  IF TG_TABLE_NAME = 'contract' THEN
    IF NEW.manager_person_id IS NOT NULL THEN
      SELECT company_id INTO other FROM person WHERE id = NEW.manager_person_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'manager belongs to another company'; END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'contract_change' THEN
    SELECT company_id INTO other FROM contract WHERE id = NEW.contract_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'contract belongs to another company'; END IF;
  END IF;
  IF TG_TABLE_NAME = 'employee_document' THEN
    SELECT company_id INTO other FROM document_category WHERE id = NEW.category_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'category belongs to another company'; END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER contract_same_company BEFORE INSERT OR UPDATE ON contract
  FOR EACH ROW EXECUTE FUNCTION personnel_same_company();
--> statement-breakpoint
CREATE TRIGGER dependent_same_company BEFORE INSERT OR UPDATE ON dependent
  FOR EACH ROW EXECUTE FUNCTION personnel_same_company();
--> statement-breakpoint
CREATE TRIGGER contract_change_same_company BEFORE INSERT OR UPDATE ON contract_change
  FOR EACH ROW EXECUTE FUNCTION personnel_same_company();
--> statement-breakpoint
CREATE TRIGGER employee_document_same_company BEFORE INSERT OR UPDATE ON employee_document
  FOR EACH ROW EXECUTE FUNCTION personnel_same_company();
--> statement-breakpoint
-- Everyone below a manager, recursively, through active and suspended contracts
-- (SPEC §2.2). Runs with the caller's rights, so RLS still applies.
CREATE OR REPLACE FUNCTION subordinate_person_ids(manager uuid) RETURNS TABLE (person_id uuid)
  LANGUAGE sql STABLE AS $$
  WITH RECURSIVE below(person_id) AS (
    SELECT c.person_id FROM contract c
     WHERE c.manager_person_id = manager AND c.status <> 'terminated'
    UNION
    SELECT c.person_id FROM contract c JOIN below b ON c.manager_person_id = b.person_id
     WHERE c.status <> 'terminated'
  )
  SELECT person_id FROM below WHERE person_id <> manager
$$;
