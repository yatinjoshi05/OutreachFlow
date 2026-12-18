PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS prospects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT NOT NULL,
  role TEXT NOT NULL,
  website TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'researched', 'drafted', 'approved', 'queued', 'sending', 'sent', 'failed', 'bounced', 'replied', 'rejected')),
  hubspot_contact_id TEXT DEFAULT '',
  hubspot_sync_status TEXT DEFAULT 'not_synced',
  hubspot_sync_error TEXT DEFAULT '',
  hubspot_synced_at TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS research_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  summary TEXT NOT NULL,
  pain_points TEXT NOT NULL,
  talking_points TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'deterministic_enrichment',
  source_urls TEXT NOT NULL DEFAULT '[]',
  observed_facts TEXT NOT NULL DEFAULT '[]',
  inferred_signals TEXT NOT NULL DEFAULT '[]',
  evidence_status TEXT NOT NULL DEFAULT 'sufficient',
  researched_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS email_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  personalization_rationale TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('draft', 'pending_review', 'approved', 'queued', 'sending', 'sent', 'failed', 'bounced', 'replied', 'rejected')),
  model TEXT DEFAULT '',
  generated_at TEXT DEFAULT '',
  claim_evidence_map TEXT NOT NULL DEFAULT '[]',
  provider_message_id TEXT DEFAULT '',
  provider_thread_id TEXT DEFAULT '',
  delivery_status TEXT DEFAULT '',
  sent_at TEXT DEFAULT '',
  last_error TEXT DEFAULT '',
  idempotency_key TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS approval_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER NOT NULL REFERENCES email_drafts(id) ON DELETE CASCADE,
  prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reviewer TEXT NOT NULL DEFAULT 'human_reviewer',
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  draft_id INTEGER NOT NULL REFERENCES email_drafts(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('local_dispatch', 'n8n_webhook', 'gmail_api')),
  status TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS suppression_list (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  reason TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS delivery_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER NOT NULL REFERENCES email_drafts(id) ON DELETE CASCADE,
  prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  provider_message_id TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_research_notes_prospect_id ON research_notes(prospect_id);
CREATE INDEX IF NOT EXISTS idx_email_drafts_prospect_id ON email_drafts(prospect_id);
CREATE INDEX IF NOT EXISTS idx_approval_events_draft_id ON approval_events(draft_id);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_draft_id ON workflow_runs(draft_id);
CREATE INDEX IF NOT EXISTS idx_delivery_events_draft_id ON delivery_events(draft_id);
CREATE INDEX IF NOT EXISTS idx_delivery_events_prospect_id ON delivery_events(prospect_id);
