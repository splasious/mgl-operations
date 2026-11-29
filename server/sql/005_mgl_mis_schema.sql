-- =====================================================================
--  Miami Global Lines — Dashboard + Management Report System (MIS)
--  Reads from every module (001 quotation, 002 booking, 003 CRM, 004 dock receipt).
--  * mgl.mis_report   saved custom reports / dashboard widgets (spec JSON)
--  * mgl.mis_target   monthly management targets (revenue, GP, margin, bookings …)
--  * mgl.v_mis_job_360  one row per MGL Ref across all modules (for drill-down)
--  * mgl.v_mis_monthly  month-by-month KPI roll-up (for SQL / BI tools such as Power BI)
-- =====================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS mgl.mis_report (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  description text,
  spec        jsonb NOT NULL,                 -- {dataset, filters, groupBy, measures, chart, sort, limit}
  owner       text,
  shared      boolean NOT NULL DEFAULT true,
  pinned      boolean NOT NULL DEFAULT false, -- show on "My dashboard"
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mgl.mis_target (
  period     char(7) NOT NULL,                -- YYYY-MM
  metric     text NOT NULL CHECK (metric IN ('revenue','gp','margin','quotes','win_rate','bookings','teu','receipts','new_customers')),
  value      numeric(16,2) NOT NULL,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (period, metric)
);

-- one row per job (MGL Ref) with the latest state from every module
CREATE OR REPLACE VIEW mgl.v_mis_job_360 AS
SELECT j.mgl_ref, j.stage, COALESCE(q.mode, b.mode, j.mode) AS mode, COALESCE(c.company, q.client_name, b.shipper) AS client,
       COALESCE(q.pol, b.pol, j.origin) AS pol, COALESCE(q.pod, b.pod, j.destination) AS pod, COALESCE(q.sales_person, j.sales_person) AS sales_person,
       j.created_at,
       q.quote_no, q.status AS quote_status, q.quote_date, q.valid_until, q.total_sell_usd, q.profit_usd, q.margin_pct, q.teu AS quote_teu,
       b.status AS booking_status, b.confirmed_carrier, b.carrier_booking_no, b.etd, b.teu AS booking_teu, b.updated_at AS booking_updated,
       dr.dr_no, dr.kind AS dr_kind, dr.status AS dr_status, dr.port_cutoff AS dr_port_cutoff, dr.units AS dr_units, dr.delivered_at AS dr_delivered_at,
       COALESCE(q.direction, b.direction, j.direction) AS direction
FROM mgl.job j
LEFT JOIN mgl.client c ON c.id = j.client_id
LEFT JOIN LATERAL (SELECT x.*, x.payload->'client'->>'company' AS client_name FROM mgl.quotation x WHERE x.mgl_ref = j.mgl_ref AND x.is_current ORDER BY x.rev DESC LIMIT 1) q ON true
LEFT JOIN mgl.booking b ON b.mgl_ref = j.mgl_ref
LEFT JOIN LATERAL (SELECT x.* FROM mgl.dock_receipt x WHERE x.mgl_ref = j.mgl_ref AND x.status <> 'Cancelled' ORDER BY x.updated_at DESC LIMIT 1) dr ON true;

-- month-by-month roll-up for BI tools
CREATE OR REPLACE VIEW mgl.v_mis_monthly AS
WITH m AS (SELECT to_char(d, 'YYYY-MM') AS period FROM generate_series(date_trunc('month', now()) - interval '23 months', date_trunc('month', now()), interval '1 month') d),
qq AS (SELECT to_char(quote_date, 'YYYY-MM') p, count(*) quotes, count(*) FILTER (WHERE status = 'Accepted') won, count(*) FILTER (WHERE status IN ('Rejected','Expired')) lost,
              sum(total_sell_usd) FILTER (WHERE status = 'Accepted') revenue, sum(profit_usd) FILTER (WHERE status = 'Accepted') gp, sum(total_sell_usd) quoted
       FROM mgl.quotation WHERE is_current GROUP BY 1),
bb AS (SELECT to_char(created_at, 'YYYY-MM') p, count(*) bookings, count(*) FILTER (WHERE status = 'Confirmed') confirmed, sum(teu) teu FROM mgl.booking GROUP BY 1),
dd AS (SELECT to_char(COALESCE(date_issued, created_at::date), 'YYYY-MM') p, count(*) receipts, sum(units) units, count(*) FILTER (WHERE status = 'Delivered to terminal') delivered FROM mgl.dock_receipt GROUP BY 1),
cc AS (SELECT to_char(created_at, 'YYYY-MM') p, count(*) new_orgs, count(*) FILTER (WHERE 'CUSTOMER' = ANY(types)) new_customers FROM mgl.crm_org GROUP BY 1)
SELECT m.period, COALESCE(qq.quotes,0) quotes, COALESCE(qq.won,0) won, COALESCE(qq.lost,0) lost, COALESCE(qq.quoted,0) quoted_usd, COALESCE(qq.revenue,0) revenue_usd, COALESCE(qq.gp,0) gp_usd,
       CASE WHEN COALESCE(qq.revenue,0) > 0 THEN round(qq.gp / qq.revenue * 100, 2) END AS margin_pct,
       CASE WHEN COALESCE(qq.won,0) + COALESCE(qq.lost,0) > 0 THEN round(qq.won::numeric / (qq.won + qq.lost) * 100, 1) END AS win_rate_pct,
       COALESCE(bb.bookings,0) bookings, COALESCE(bb.confirmed,0) bookings_confirmed, COALESCE(bb.teu,0) teu,
       COALESCE(dd.receipts,0) dock_receipts, COALESCE(dd.units,0) dr_units, COALESCE(dd.delivered,0) dr_delivered,
       COALESCE(cc.new_orgs,0) new_crm_companies, COALESCE(cc.new_customers,0) new_customers,
       t_rev.value AS target_revenue, t_gp.value AS target_gp
FROM m LEFT JOIN qq ON qq.p = m.period LEFT JOIN bb ON bb.p = m.period LEFT JOIN dd ON dd.p = m.period LEFT JOIN cc ON cc.p = m.period
LEFT JOIN mgl.mis_target t_rev ON t_rev.period = m.period AND t_rev.metric = 'revenue'
LEFT JOIN mgl.mis_target t_gp ON t_gp.period = m.period AND t_gp.metric = 'gp'
ORDER BY m.period;

COMMIT;
