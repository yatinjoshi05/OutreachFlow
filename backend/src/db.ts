import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATABASE_DIR = path.resolve(import.meta.dirname, '..', '..', 'database');
export const DEFAULT_DB_PATH = path.join(DATABASE_DIR, 'outreachflow.db');
export const SCHEMA_PATH = path.join(DATABASE_DIR, 'schema.sql');
export const SEED_PATH = path.join(DATABASE_DIR, 'seed.sql');

export interface DatabaseOptions {
  dbPath?: string;
  seedIfEmpty?: boolean;
}

interface TableInfoRow {
  name: string;
}

function getTableColumns(db: DatabaseSync, tableName: string): Set<string> {
  const rows = db
    .prepare(`PRAGMA table_info(${tableName})`)
    .all() as unknown as TableInfoRow[];
  return new Set(rows.map((r) => r.name));
}

function addMissingColumns(
  db: DatabaseSync,
  tableName: string,
  columns: Array<{ name: string; definition: string }>
): Set<string> {
  const existing = getTableColumns(db, tableName);
  const added = new Set<string>();
  for (const col of columns) {
    if (!existing.has(col.name)) {
      db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${col.name} ${col.definition};`);
      added.add(col.name);
    }
  }
  return added;
}

function getTableCreateSql(db: DatabaseSync, tableName: string): string {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { sql?: string } | undefined;
  return row?.sql ?? '';
}

function rebuildTablePreservingRows(
  db: DatabaseSync,
  tableName: string,
  createNewTableSql: string,
  targetColumns: string[],
  postRebuildSql?: string
): void {
  const existingCols = getTableColumns(db, tableName);
  const commonCols = targetColumns.filter((col) => existingCols.has(col));
  const colList = commonCols.join(', ');

  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE;');
    db.exec(createNewTableSql);
    db.exec(
      `INSERT INTO ${tableName}_new (${colList}) SELECT ${colList} FROM ${tableName};`
    );
    db.exec(`DROP TABLE ${tableName};`);
    db.exec(`ALTER TABLE ${tableName}_new RENAME TO ${tableName};`);
    if (postRebuildSql) {
      db.exec(postRebuildSql);
    }
    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback error if transaction already closed
    }
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export function migrateDatabase(db: DatabaseSync): void {
  // 1. Migrate prospects table if it has the old narrower CHECK constraint
  const prospectsSql = getTableCreateSql(db, 'prospects');
  if (prospectsSql && !prospectsSql.includes("'queued'")) {
    rebuildTablePreservingRows(
      db,
      'prospects',
      `CREATE TABLE prospects_new (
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
      );`,
      [
        'id',
        'name',
        'email',
        'company',
        'role',
        'website',
        'notes',
        'status',
        'hubspot_contact_id',
        'hubspot_sync_status',
        'hubspot_sync_error',
        'hubspot_synced_at',
        'created_at',
        'updated_at',
      ]
    );
  } else {
    addMissingColumns(db, 'prospects', [
      { name: 'hubspot_contact_id', definition: "TEXT DEFAULT ''" },
      { name: 'hubspot_sync_status', definition: "TEXT DEFAULT 'not_synced'" },
      { name: 'hubspot_sync_error', definition: "TEXT DEFAULT ''" },
      { name: 'hubspot_synced_at', definition: "TEXT DEFAULT ''" },
    ]);
  }

  // 2. Migrate research_notes columns
  const addedResearchCols = addMissingColumns(db, 'research_notes', [
    { name: 'source_urls', definition: "TEXT NOT NULL DEFAULT '[]'" },
    { name: 'observed_facts', definition: "TEXT NOT NULL DEFAULT '[]'" },
    { name: 'inferred_signals', definition: "TEXT NOT NULL DEFAULT '[]'" },
    { name: 'evidence_status', definition: "TEXT NOT NULL DEFAULT 'sufficient'" },
    { name: 'researched_at', definition: "TEXT NOT NULL DEFAULT ''" },
  ]);
  if (addedResearchCols.has('researched_at')) {
    db.exec(
      "UPDATE research_notes SET researched_at = created_at WHERE researched_at = '';"
    );
  }

  // 3. Migrate email_drafts table if it has the old narrower CHECK constraint
  const draftsSql = getTableCreateSql(db, 'email_drafts');
  if (draftsSql && !draftsSql.includes("'queued'")) {
    rebuildTablePreservingRows(
      db,
      'email_drafts',
      `CREATE TABLE email_drafts_new (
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
      );`,
      [
        'id',
        'prospect_id',
        'subject',
        'body',
        'personalization_rationale',
        'status',
        'model',
        'generated_at',
        'claim_evidence_map',
        'provider_message_id',
        'provider_thread_id',
        'delivery_status',
        'sent_at',
        'last_error',
        'idempotency_key',
        'created_at',
        'updated_at',
      ],
      'CREATE INDEX IF NOT EXISTS idx_email_drafts_prospect_id ON email_drafts(prospect_id);'
    );
  } else {
    addMissingColumns(db, 'email_drafts', [
      { name: 'model', definition: "TEXT DEFAULT ''" },
      { name: 'generated_at', definition: "TEXT DEFAULT ''" },
      { name: 'claim_evidence_map', definition: "TEXT NOT NULL DEFAULT '[]'" },
      { name: 'provider_message_id', definition: "TEXT DEFAULT ''" },
      { name: 'provider_thread_id', definition: "TEXT DEFAULT ''" },
      { name: 'delivery_status', definition: "TEXT DEFAULT ''" },
      { name: 'sent_at', definition: "TEXT DEFAULT ''" },
      { name: 'last_error', definition: "TEXT DEFAULT ''" },
      { name: 'idempotency_key', definition: "TEXT DEFAULT ''" },
    ]);
  }

  // 4. Migrate workflow_runs table if it has the narrower CHECK constraint without 'gmail_api'
  const workflowRunsSql = getTableCreateSql(db, 'workflow_runs');
  if (workflowRunsSql && !workflowRunsSql.includes("'gmail_api'")) {
    rebuildTablePreservingRows(
      db,
      'workflow_runs',
      `CREATE TABLE workflow_runs_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
        draft_id INTEGER NOT NULL REFERENCES email_drafts(id) ON DELETE CASCADE,
        mode TEXT NOT NULL CHECK (mode IN ('local_dispatch', 'n8n_webhook', 'gmail_api')),
        status TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`,
      ['id', 'prospect_id', 'draft_id', 'mode', 'status', 'detail', 'created_at'],
      'CREATE INDEX IF NOT EXISTS idx_workflow_runs_draft_id ON workflow_runs(draft_id);'
    );
  }
}

export function createDatabase(options: DatabaseOptions | string = {}): DatabaseSync {
  const opts: DatabaseOptions = typeof options === 'string' ? { dbPath: options } : options;
  const dbPath = opts.dbPath ?? process.env.OUTREACHFLOW_DB_PATH ?? DEFAULT_DB_PATH;
  const seedIfEmpty = opts.seedIfEmpty ?? true;

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');

  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);
  migrateDatabase(db);

  if (seedIfEmpty) {
    const row = db.prepare('SELECT COUNT(*) AS count FROM prospects').get() as { count: number };
    if (row.count === 0) {
      const seedSql = fs.readFileSync(SEED_PATH, 'utf8');
      db.exec(seedSql);
    }
  }

  return db;
}
