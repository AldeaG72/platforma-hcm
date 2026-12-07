-- Fix: payroll_same_company() read payroll_file fields in a condition evaluated for every table.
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
