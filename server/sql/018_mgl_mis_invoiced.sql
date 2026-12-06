-- 018 · Dashboard on invoiced actuals. Revenue and gross profit are what was invoiced (by invoice date, net of tax,
-- credit notes deducted); won quotations stay as the sales pipeline measure. Every job (MGL Ref) is followed through the
-- whole chain: Quotation → Booking → Dock receipt → ITN → Departed → B/L released → Invoiced → Paid.
-- Views apply the caller's row-level security (security_invoker), so each person sees only the jobs they may see.
-- All migrations run again on every schema change, so views here are dropped and created, never altered in place.
BEGIN;

-- the dashboard's USD rates (modules/dashboard and Invoicing use the same defaults); most MGL invoices are in USD
CREATE OR REPLACE FUNCTION mgl.fx_usd(c text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT (CASE upper(COALESCE(NULLIF(c, ''), 'USD')) WHEN 'USD' THEN 1 WHEN 'EUR' THEN 1.08 WHEN 'GBP' THEN 1.27 WHEN 'AED' THEN 0.2723
          WHEN 'INR' THEN 0.0119 WHEN 'CNY' THEN 0.138 WHEN 'CAD' THEN 0.72 WHEN 'MXN' THEN 0.05 ELSE 1 END)::numeric $$;

-- one invoice's revenue (net of tax) and gross profit in USD, signed: a credit note is negative
CREATE OR REPLACE FUNCTION mgl.inv_revenue_usd(t text, subtotal numeric, total numeric, tax numeric, cur text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT (CASE WHEN t = 'Credit note' THEN -1 ELSE 1 END) * abs(COALESCE(subtotal, total - COALESCE(tax, 0), 0)) * mgl.fx_usd(cur) $$;
CREATE OR REPLACE FUNCTION mgl.inv_gp_usd(t text, profit numeric, cur text) RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT (CASE WHEN t = 'Credit note' THEN -1 ELSE 1 END) * COALESCE(profit, 0) * mgl.fx_usd(cur) $$;

-- the whole chain per job: everything in v_mis_job_360 plus the steps after the dock receipt
DROP VIEW IF EXISTS mgl.v_mis_job_chain;
CREATE VIEW mgl.v_mis_job_chain WITH (security_invoker = true) AS
SELECT v.*,
       bk.created_at AS booking_created_at, bc.confirmed_at AS booking_confirmed_at,
       drx.date_issued AS dr_issued, drx.received_at AS dr_received_at,
       aes.srn AS aes_srn, aes.status AS aes_status, aes.response AS aes_response, aes.itn, aes.itn_at, aes.deadline_at AS aes_deadline_at,
       aes.sent_at AS aes_sent_at, aes.exemption AS aes_exemption,
       dep.departed_at,
       bl.hbl_no, bl.status AS bl_status, bl.released_at AS bl_released_at,
       round(inv.invoiced_usd, 2) AS invoiced_usd, round(inv.inv_gp_usd, 2) AS inv_gp_usd, round(inv.inv_balance_usd, 2) AS inv_balance_usd,
       COALESCE(inv.invoices, 0) AS invoices, COALESCE(inv.draft_invoices, 0) AS draft_invoices, inv.first_invoice_date, inv.paid_at
FROM mgl.v_mis_job_360 v
LEFT JOIN mgl.booking bk ON bk.mgl_ref = v.mgl_ref
LEFT JOIN LATERAL (SELECT min(r.responded_at) AS confirmed_at FROM mgl.booking_request r WHERE r.booking_id = bk.id AND r.status = 'Confirmed') bc ON true
LEFT JOIN LATERAL (SELECT x.date_issued, x.received_at FROM mgl.dock_receipt x WHERE x.dr_no = v.dr_no) drx ON true
LEFT JOIN LATERAL (SELECT a.srn, a.status, a.response, a.itn, a.itn_at, a.deadline_at, a.sent_at, a.exemption FROM mgl.aes_filing a
                   WHERE a.mgl_ref = v.mgl_ref AND a.status <> 'cancelled' ORDER BY (a.itn IS NOT NULL) DESC, a.updated_at DESC LIMIT 1) aes ON true
LEFT JOIN LATERAL (SELECT min(e.local_at) AS departed_at FROM mgl.track_event e WHERE e.mgl_ref = v.mgl_ref AND e.milestone = 'DEPARTED' AND e.classifier = 'ACT') dep ON true
LEFT JOIN LATERAL (SELECT y.hbl_no, y.status, y.released_at FROM mgl.bl_file y WHERE y.mgl_ref = v.mgl_ref AND y.status <> 'Cancelled' ORDER BY y.updated_at DESC LIMIT 1) bl ON true
LEFT JOIN LATERAL (
  SELECT sum(mgl.inv_revenue_usd(z.inv_type, z.subtotal, z.total, z.tax, z.currency)) FILTER (WHERE z.status <> 'Draft') AS invoiced_usd,
         sum(mgl.inv_gp_usd(z.inv_type, z.profit, z.currency)) FILTER (WHERE z.status <> 'Draft') AS inv_gp_usd,
         sum(COALESCE(z.balance, 0) * mgl.fx_usd(z.currency)) FILTER (WHERE z.inv_type = 'Invoice' AND z.status IN ('Approved','Sent','Partially paid')) AS inv_balance_usd,
         count(*) FILTER (WHERE z.inv_type = 'Invoice' AND z.status <> 'Draft') AS invoices,
         count(*) FILTER (WHERE z.status = 'Draft') AS draft_invoices,
         min(z.inv_date) FILTER (WHERE z.inv_type = 'Invoice' AND z.status <> 'Draft') AS first_invoice_date,
         CASE WHEN count(*) FILTER (WHERE z.inv_type = 'Invoice' AND z.status <> 'Draft') > 0
               AND bool_and(z.status = 'Paid') FILTER (WHERE z.inv_type = 'Invoice' AND z.status <> 'Draft')
              THEN max(z.paid_at) FILTER (WHERE z.inv_type = 'Invoice') END AS paid_at
  FROM mgl.invoice z WHERE z.mgl_ref = v.mgl_ref AND z.status <> 'Void') inv ON true;

-- month by month on invoiced actuals, for SQL / BI tools (v_mis_monthly keeps the won-quotation figures)
DROP VIEW IF EXISTS mgl.v_mis_monthly_finance;
CREATE VIEW mgl.v_mis_monthly_finance WITH (security_invoker = true) AS
WITH m AS (SELECT to_char(d, 'YYYY-MM') AS period FROM generate_series(date_trunc('month', now()) - interval '23 months', date_trunc('month', now()), interval '1 month') d),
ii AS (SELECT to_char(inv_date, 'YYYY-MM') p, sum(mgl.inv_revenue_usd(inv_type, subtotal, total, tax, currency)) rev, sum(mgl.inv_gp_usd(inv_type, profit, currency)) gp,
              count(*) FILTER (WHERE inv_type = 'Invoice') n_inv, count(*) FILTER (WHERE inv_type = 'Credit note') n_cn
       FROM mgl.invoice WHERE status NOT IN ('Draft','Void') AND inv_date IS NOT NULL GROUP BY 1),
pp AS (SELECT to_char(paid_at, 'YYYY-MM') p, count(*) paid, round(avg(paid_at - inv_date), 1) days_to_pay
       FROM mgl.invoice WHERE inv_type = 'Invoice' AND status = 'Paid' AND paid_at IS NOT NULL AND inv_date IS NOT NULL GROUP BY 1),
qq AS (SELECT to_char(quote_date, 'YYYY-MM') p, sum(total_sell_usd) FILTER (WHERE status = 'Accepted') won, sum(profit_usd) FILTER (WHERE status = 'Accepted') won_gp
       FROM mgl.quotation WHERE is_current GROUP BY 1)
SELECT m.period, round(COALESCE(ii.rev, 0), 2) AS invoiced_usd, round(COALESCE(ii.gp, 0), 2) AS invoiced_gp_usd,
       CASE WHEN COALESCE(ii.rev, 0) > 0 THEN round(ii.gp / ii.rev * 100, 2) END AS invoiced_margin_pct,
       COALESCE(ii.n_inv, 0) AS invoices, COALESCE(ii.n_cn, 0) AS credit_notes, COALESCE(pp.paid, 0) AS invoices_paid, pp.days_to_pay,
       COALESCE(qq.won, 0) AS won_quoted_usd, COALESCE(qq.won_gp, 0) AS won_quoted_gp_usd,
       t_rev.value AS target_revenue, t_gp.value AS target_gp
FROM m LEFT JOIN ii ON ii.p = m.period LEFT JOIN pp ON pp.p = m.period LEFT JOIN qq ON qq.p = m.period
LEFT JOIN mgl.mis_target t_rev ON t_rev.period = m.period AND t_rev.metric = 'revenue'
LEFT JOIN mgl.mis_target t_gp ON t_gp.period = m.period AND t_gp.metric = 'gp'
ORDER BY m.period;

DO $$ BEGIN
  GRANT SELECT ON mgl.v_mis_job_chain, mgl.v_mis_monthly_finance TO mgl_rls;
  GRANT EXECUTE ON FUNCTION mgl.fx_usd(text), mgl.inv_revenue_usd(text, numeric, numeric, numeric, text), mgl.inv_gp_usd(text, numeric, text) TO mgl_rls;
EXCEPTION WHEN undefined_object THEN RAISE WARNING 'Role mgl_rls missing — run the migration with a role that can create it';
END $$;
COMMIT;
