-- Company isolation for the document tables (same rule as 0001_rls.sql).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['document_template', 'document_setting', 'generated_document', 'register',
                           'register_entry', 'suspension', 'termination'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (company_id = app_company_id() OR app_is_platform_admin()) '
      'WITH CHECK (company_id = app_company_id() OR app_is_platform_admin())',
      t || '_tenant', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Every referenced row must belong to the same company (defence against mixing ids).
CREATE OR REPLACE FUNCTION documents_same_company() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE other uuid;
BEGIN
  IF TG_TABLE_NAME IN ('generated_document', 'suspension', 'termination') THEN
    IF NEW.contract_id IS NOT NULL THEN
      SELECT company_id INTO other FROM contract WHERE id = NEW.contract_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'contract belongs to another company'; END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'generated_document' THEN
    SELECT company_id INTO other FROM person WHERE id = NEW.person_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'person belongs to another company'; END IF;
    IF NEW.signed_document_id IS NOT NULL THEN
      SELECT company_id INTO other FROM employee_document WHERE id = NEW.signed_document_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'document belongs to another company'; END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'register_entry' THEN
    SELECT company_id INTO other FROM register WHERE id = NEW.register_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'register belongs to another company'; END IF;
    IF NEW.person_id IS NOT NULL THEN
      SELECT company_id INTO other FROM person WHERE id = NEW.person_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'person belongs to another company'; END IF;
    END IF;
    IF NEW.generated_document_id IS NOT NULL THEN
      SELECT company_id INTO other FROM generated_document WHERE id = NEW.generated_document_id;
      IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'generated document belongs to another company'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER generated_document_same_company BEFORE INSERT OR UPDATE ON generated_document
  FOR EACH ROW EXECUTE FUNCTION documents_same_company();
--> statement-breakpoint
CREATE TRIGGER suspension_same_company BEFORE INSERT OR UPDATE ON suspension
  FOR EACH ROW EXECUTE FUNCTION documents_same_company();
--> statement-breakpoint
CREATE TRIGGER termination_same_company BEFORE INSERT OR UPDATE ON termination
  FOR EACH ROW EXECUTE FUNCTION documents_same_company();
--> statement-breakpoint
CREATE TRIGGER register_entry_same_company BEFORE INSERT OR UPDATE ON register_entry
  FOR EACH ROW EXECUTE FUNCTION documents_same_company();
