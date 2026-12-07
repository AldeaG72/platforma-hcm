-- =====================================================================
-- Company isolation (Row Level Security), grants and audit-log protection.
--
-- The application connects as role `hcm_app` and, inside every transaction,
-- sets three variables (see src/db/context.ts):
--   app.company_id      – the company the request works in ('' = none)
--   app.user_id         – the signed-in user ('' = none)
--   app.platform_admin  – 'on' only for platform-administrator screens
-- The policies below compare every row with these variables, so a query can
-- never return or change another company's data, even if the application
-- code forgets a WHERE clause.
-- =====================================================================

CREATE OR REPLACE FUNCTION app_company_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.company_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app_user_id() RETURNS text
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '') $$;

CREATE OR REPLACE FUNCTION app_is_platform_admin() RETURNS boolean
  LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.platform_admin', true), '') = 'on' $$;

-- ---------- company ----------
ALTER TABLE company ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_select ON company FOR SELECT USING (
  id = app_company_id()
  OR app_is_platform_admin()
  OR EXISTS (SELECT 1 FROM company_user_role r WHERE r.company_id = company.id AND r.user_id = app_user_id())
);
CREATE POLICY company_insert ON company FOR INSERT WITH CHECK (app_is_platform_admin());
CREATE POLICY company_update ON company FOR UPDATE
  USING (id = app_company_id() OR app_is_platform_admin())
  WITH CHECK (id = app_company_id() OR app_is_platform_admin());
CREATE POLICY company_delete ON company FOR DELETE USING (app_is_platform_admin());

-- ---------- company_user_role ----------
ALTER TABLE company_user_role ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_user_role_select ON company_user_role FOR SELECT USING (
  company_id = app_company_id() OR user_id = app_user_id() OR app_is_platform_admin()
);
CREATE POLICY company_user_role_write ON company_user_role FOR ALL
  USING (company_id = app_company_id() OR app_is_platform_admin())
  WITH CHECK (company_id = app_company_id() OR app_is_platform_admin());

-- ---------- standard company-scoped tables ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['work_point', 'department', 'team', 'cost_center', 'holiday_override'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (company_id = app_company_id() OR app_is_platform_admin()) '
      'WITH CHECK (company_id = app_company_id() OR app_is_platform_admin())',
      t || '_tenant', t);
  END LOOP;
END $$;

-- ---------- audit_log (append-only) ----------
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_log_select ON audit_log FOR SELECT USING (
  company_id = app_company_id() OR app_is_platform_admin()
);
CREATE POLICY audit_log_insert ON audit_log FOR INSERT WITH CHECK (
  company_id IS NULL OR company_id = app_company_id() OR app_is_platform_admin()
);

CREATE OR REPLACE FUNCTION audit_log_block_changes() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END $$;

CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_block_changes();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_block_changes();

-- ---------- grants for the application role ----------
GRANT USAGE ON SCHEMA public TO hcm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO hcm_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO hcm_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM hcm_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hcm_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO hcm_app;
