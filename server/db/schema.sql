-- Multi-Document Intelligence Workbench schema (SQLite).
-- Applied automatically on server start (idempotent).

PRAGMA foreign_keys = ON;

-- One row per analysis request (instruction + set of uploaded documents).
CREATE TABLE IF NOT EXISTS analyses (
  id              TEXT PRIMARY KEY,           -- UUID
  instruction     TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
  provider        TEXT NOT NULL,              -- e.g. "anthropic:claude-opus-5-5" or "mock"
  summary         TEXT,                       -- AI-generated consolidated summary
  comparison_json TEXT,                       -- AI-generated comparison table (JSON array)
  warnings_json   TEXT NOT NULL DEFAULT '[]', -- server-side output validation warnings
  error           TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One row per uploaded file. Raw file bytes are never persisted; only metadata,
-- a content hash, and a short text preview for provenance.
CREATE TABLE IF NOT EXISTS documents (
  analysis_id   TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  label         TEXT NOT NULL,                -- "D1", "D2", ... stable citation label
  filename      TEXT NOT NULL,                -- sanitised original filename
  format        TEXT,                         -- pdf | text | csv (NULL if rejected)
  mime_type     TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL,
  sha256        TEXT,
  status        TEXT NOT NULL CHECK (status IN ('rejected','unreadable','extracted','analysed','analysis_failed')),
  error         TEXT,
  page_count    INTEGER,
  text_length   INTEGER NOT NULL DEFAULT 0,
  truncated     INTEGER NOT NULL DEFAULT 0,
  document_type TEXT,
  summary       TEXT,
  notes_json    TEXT NOT NULL DEFAULT '[]',
  text_preview  TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (analysis_id, label)
);

-- FACTS: values extracted from exactly one document, with a verbatim quote.
CREATE TABLE IF NOT EXISTS facts (
  analysis_id    TEXT NOT NULL,
  label          TEXT NOT NULL,               -- "F1", "F2", ...
  document_label TEXT NOT NULL,
  field          TEXT NOT NULL,
  value          TEXT NOT NULL,
  category       TEXT NOT NULL,
  source_quote   TEXT NOT NULL,
  quote_verified INTEGER NOT NULL,            -- 1 if quote found verbatim in extracted text
  PRIMARY KEY (analysis_id, label),
  FOREIGN KEY (analysis_id, document_label) REFERENCES documents(analysis_id, label) ON DELETE CASCADE
);

-- INTERPRETATIONS: cross-document findings that cite documents and facts.
CREATE TABLE IF NOT EXISTS findings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  analysis_id   TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('discrepancy','missing','insight')),
  title         TEXT NOT NULL,
  description   TEXT NOT NULL,
  severity      TEXT,                         -- discrepancies only
  document_ids  TEXT NOT NULL DEFAULT '[]',   -- JSON array of document labels
  fact_ids      TEXT NOT NULL DEFAULT '[]',   -- JSON array of fact labels
  extra_json    TEXT NOT NULL DEFAULT '{}'    -- kind-specific fields
);

CREATE INDEX IF NOT EXISTS idx_findings_analysis ON findings(analysis_id);
CREATE INDEX IF NOT EXISTS idx_analyses_created ON analyses(created_at);
