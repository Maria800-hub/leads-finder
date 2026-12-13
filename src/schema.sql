CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS searches (
  id SERIAL PRIMARY KEY,
  category TEXT NOT NULL,
  region TEXT NOT NULL,
  region_label TEXT NOT NULL,
  sources JSONB NOT NULL DEFAULT '[]',
  sources_skipped JSONB NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'RUNNING',
  stage TEXT NOT NULL DEFAULT 'PLANNING',
  plan JSONB,
  counts JSONB NOT NULL DEFAULT '{}',
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS leads (
  id SERIAL PRIMARY KEY,
  search_id INT REFERENCES searches(id) ON DELETE SET NULL,
  domain TEXT NOT NULL UNIQUE,
  company_name TEXT,
  website_url TEXT,
  country_code TEXT,
  country_name TEXT,
  found_via JSONB NOT NULL DEFAULT '[]',
  email TEXT,
  email_mx_ok BOOLEAN,
  phone TEXT,
  local_language TEXT,
  description_en TEXT,
  score INT,
  score_reason TEXT,
  status TEXT NOT NULL DEFAULT 'FOUND',
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leads_search_idx ON leads(search_id);

CREATE TABLE IF NOT EXISTS drafts (
  id SERIAL PRIMARY KEY,
  lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  to_email TEXT NOT NULL,
  subject_en TEXT NOT NULL,
  body_en TEXT NOT NULL,
  subject_local TEXT,
  body_local TEXT,
  local_language TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  sent_language TEXT,
  simulated BOOLEAN,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS drafts_one_open_per_lead ON drafts(lead_id) WHERE status IN ('PENDING', 'SENDING');

CREATE TABLE IF NOT EXISTS suppression (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE,
  domain TEXT,
  reason TEXT NOT NULL DEFAULT 'MANUAL_EXCLUSION',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE leads ADD COLUMN IF NOT EXISTS email_source TEXT;
ALTER TABLE searches ADD COLUMN IF NOT EXISTS options JSONB NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS shipment_rows (
  id SERIAL PRIMARY KEY,
  company TEXT NOT NULL,
  country TEXT,
  product TEXT,
  website TEXT,
  shipments INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE leads ADD COLUMN IF NOT EXISTS page_summary JSONB;

-- Each search keeps its own view of a lead (found via, and a score for THAT category).
CREATE TABLE IF NOT EXISTS search_leads (
  search_id INT NOT NULL REFERENCES searches(id) ON DELETE CASCADE,
  lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  found_via JSONB NOT NULL DEFAULT '[]',
  score INT,
  score_reason TEXT,
  PRIMARY KEY (search_id, lead_id)
);
CREATE INDEX IF NOT EXISTS search_leads_lead_idx ON search_leads(lead_id);

-- Older leads (made before this table existed) belong to the search that found them.
INSERT INTO search_leads (search_id, lead_id, found_via, score, score_reason)
SELECT search_id, id, found_via, score, score_reason FROM leads WHERE search_id IS NOT NULL
ON CONFLICT DO NOTHING;
