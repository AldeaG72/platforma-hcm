-- Audit 2026-12-08: the "Numere contracte" register was empty although contracts had numbers.
-- From now on every new contract writes its number there; this fills it in for existing contracts.
INSERT INTO register (company_id, kind)
SELECT DISTINCT c.company_id, 'contracts'::register_kind FROM contract c
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO register_entry (company_id, register_id, number, entry_date, subject, counterpart, person_id, created_by_name)
SELECT c.company_id, r.id, c.number::int, c.signed_on, 'Contract individual de muncă', p.last_name || ' ' || p.first_name, c.person_id, 'Preluat din contracte'
FROM contract c
JOIN person p ON p.id = c.person_id
JOIN register r ON r.company_id = c.company_id AND r.kind = 'contracts'
WHERE c.number ~ '^[0-9]{1,7}$'
  AND NOT EXISTS (
    SELECT 1 FROM register_entry e WHERE e.register_id = r.id AND e.number = c.number::int AND e.person_id = c.person_id
  );
