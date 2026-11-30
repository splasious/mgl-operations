-- 012 · QuickBooks documents created through this server.
-- An invoice's qb_id used to be taken from the browser, so a user could point their own invoice at another
-- team's QuickBooks invoice and then read, change or re-send it. Now only ids the server itself received from
-- QuickBooks (createInvoice) can be linked, and each id to one invoice only.
BEGIN;
CREATE TABLE IF NOT EXISTS mgl.qbo_doc (
  qb_id      text NOT NULL,
  entity     text NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (qb_id, entity)
);
-- links that already exist are trusted (they were written before this check existed)
INSERT INTO mgl.qbo_doc (qb_id, entity, created_by)
SELECT DISTINCT qb_id, CASE WHEN inv_type = 'Credit note' THEN 'creditmemo' ELSE 'invoice' END, 'existing link'
FROM mgl.invoice WHERE qb_id IS NOT NULL
ON CONFLICT DO NOTHING;
-- only the server's own (system) connection reads or writes it
REVOKE ALL ON mgl.qbo_doc FROM mgl_rls;
COMMIT;
