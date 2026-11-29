-- UN/LOCODE reference locations (ports, rail terminals, airports) for location look-up in the modules.
-- Data is loaded from sql/data/unlocode_*.sql (UN/LOCODE edition file) by the server on start-up when the tables are empty,
-- or by hand:  psql "$DATABASE_URL" -f server/sql/data/unlocode_maritime_rail_2025-1.sql
CREATE TABLE IF NOT EXISTS public.unlocode_maritime_locations (
  unlocode         text PRIMARY KEY CHECK (unlocode ~ '^[A-Z]{2}[A-Z0-9]{3}$'),
  name             text NOT NULL,
  country_code     char(2) NOT NULL,
  subdivision      text,
  function_code    text,
  location_status  text,
  change_indicator text,
  edition          text,
  active           boolean NOT NULL DEFAULT true,
  imported_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.unlocode_rail_locations (LIKE public.unlocode_maritime_locations INCLUDING ALL);
CREATE INDEX IF NOT EXISTS unlocode_maritime_name_idx ON public.unlocode_maritime_locations (lower(name) text_pattern_ops);
CREATE INDEX IF NOT EXISTS unlocode_rail_name_idx ON public.unlocode_rail_locations (lower(name) text_pattern_ops);

-- one row per code: is it a sea port, rail terminal, airport (UN/LOCODE function digits 1, 2, 4)
CREATE OR REPLACE VIEW mgl.v_location AS
SELECT unlocode, max(name) AS name, max(country_code) AS country_code, max(subdivision) AS subdivision,
       bool_or(substr(function_code, 1, 1) = '1') AS is_port,
       bool_or(substr(function_code, 2, 1) = '2') AS is_rail,
       bool_or(substr(function_code, 4, 1) = '4') AS is_airport,
       max(length(regexp_replace(coalesce(function_code, ''), '[^0-9B]', '', 'g'))) AS n_functions,
       max(location_status) AS location_status, max(edition) AS edition
FROM (SELECT * FROM public.unlocode_maritime_locations WHERE active
      UNION ALL SELECT * FROM public.unlocode_rail_locations WHERE active) u
GROUP BY unlocode;

GRANT SELECT ON public.unlocode_maritime_locations, public.unlocode_rail_locations, mgl.v_location TO mgl_rls;
