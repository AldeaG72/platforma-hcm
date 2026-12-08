-- Company isolation for the stage 7 tables (same rule as 0001_rls.sql).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ack_document', 'ack_document_version', 'ack_reading', 'acknowledgement', 'dashboard_layout'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (company_id = app_company_id() OR app_is_platform_admin()) '
      'WITH CHECK (company_id = app_company_id() OR app_is_platform_admin())',
      t || '_tenant', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Every referenced row must belong to the same company (defence against mixing ids).
CREATE OR REPLACE FUNCTION ack_same_company() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE other uuid;
BEGIN
  IF TG_TABLE_NAME IN ('ack_document_version', 'acknowledgement') THEN
    SELECT company_id INTO other FROM ack_document WHERE id = NEW.document_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'document belongs to another company'; END IF;
  END IF;
  IF TG_TABLE_NAME IN ('ack_reading', 'acknowledgement') THEN
    SELECT company_id INTO other FROM ack_document_version WHERE id = NEW.version_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'version belongs to another company'; END IF;
    SELECT company_id INTO other FROM person WHERE id = NEW.person_id;
    IF other IS DISTINCT FROM NEW.company_id THEN RAISE EXCEPTION 'person belongs to another company'; END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER ack_document_version_same_company BEFORE INSERT OR UPDATE ON ack_document_version FOR EACH ROW EXECUTE FUNCTION ack_same_company();
CREATE TRIGGER ack_reading_same_company BEFORE INSERT OR UPDATE ON ack_reading FOR EACH ROW EXECUTE FUNCTION ack_same_company();
CREATE TRIGGER acknowledgement_same_company BEFORE INSERT OR UPDATE ON acknowledgement FOR EACH ROW EXECUTE FUNCTION ack_same_company();
