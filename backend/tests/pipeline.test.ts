import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { createDatabase, migrateDatabase } from '../src/db.ts';
import { createAppServer } from '../src/server.ts';
import { PipelineService } from '../src/services/pipeline.ts';

describe('OutreachFlow Pipeline API', () => {
  const db = createDatabase({ dbPath: ':memory:', seedIfEmpty: true });
  const mockResearchFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    const html = `<!doctype html>
      <html>
        <head>
          <title>BrightScale - Revenue Outbound Platform</title>
          <meta name="description" content="BrightScale helps enterprise revenue teams scale personalized outbound workflows." />
        </head>
        <body>
          <h1>Enterprise Outbound Intelligence</h1>
          <p>BrightScale automates account research and pipeline routing for B2B revenue leaders.</p>
          <p>Requested URL: ${url}</p>
        </body>
      </html>`;
    return new Response(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  };
  const mockOpenAIFetch: typeof fetch = async (_input, init) => {
    const bodyText = typeof init?.body === 'string' ? init.body : '{}';
    const parsed = JSON.parse(bodyText) as {
      messages?: Array<{ role: string; content: string }>;
    };
    const userContent = parsed.messages?.find((m) => m.role === 'user')?.content ?? '';
    const companyMatch = userContent.match(/"company":\s*"([^"]+)"/);
    const nameMatch = userContent.match(/"name":\s*"([^"]+)"/);
    const company = companyMatch?.[1] ?? 'your company';
    const firstName = (nameMatch?.[1] ?? 'there').split(/\s+/)[0];

    return new Response(
      JSON.stringify({
        model: 'gpt-4o-mini',
        choices: [
          {
            message: {
              content: JSON.stringify({
                subject: `Personalizing outbound for ${company}`,
                body: `Hi ${firstName},\n\nWanted to share a grounded note on ${company}'s outbound workflow.\n\nBest,\nOutreachFlow`,
                personalization_rationale: `Grounded in prospect metadata and verified research for ${company}.`,
              }),
            },
          },
        ],
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  };
  const mockGmailFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'mock-gmail-access-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/messages/send')) {
      return new Response(
        JSON.stringify({ id: 'gmail-msg-123', threadId: 'gmail-thread-456' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected URL' } }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const service = new PipelineService(db, {
    researchDeps: {
      fetchImpl: mockResearchFetch,
      lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    },
    openaiDeps: {
      fetchImpl: mockOpenAIFetch,
      apiKey: 'test-openai-key',
      model: 'gpt-4o-mini',
    },
    gmailDeps: {
      fetchImpl: mockGmailFetch,
      clientId: 'test-gmail-client-id',
      clientSecret: 'test-gmail-client-secret',
      refreshToken: 'test-gmail-refresh-token',
      senderEmail: 'sender@outreachflow.test',
      allowedTestRecipients: ['jordan.patel@brightscale.io', 'taylor@failtest.io'],
    },
  });
  const server = createAppServer(service);
  let baseUrl = '';

  before(async () => {
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
  });

  async function requestJson(
    method: string,
    path: string,
    body?: Record<string, unknown>
  ): Promise<{ status: number; data: any }> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  it('GET /api/health returns connected status and seeded counts', async () => {
    const { status, data } = await requestJson('GET', '/api/health');
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.db, 'connected');
    assert.equal(data.counts.prospects, 4);
    assert.equal(data.counts.drafts, 2);
    assert.equal(data.counts.sent, 0);
  });

  it('GET /api/prospects returns seeded prospects with latest research and draft', async () => {
    const { status, data } = await requestJson('GET', '/api/prospects');
    assert.equal(status, 200);
    assert.equal(Array.isArray(data.prospects), true);
    assert.equal(data.prospects.length, 4);

    const statuses = new Set(data.prospects.map((p: any) => p.status));
    assert.deepEqual(statuses, new Set(['new', 'researched', 'drafted', 'approved']));

    const drafted = data.prospects.find((p: any) => p.status === 'drafted');
    assert.ok(drafted.research);
    assert.equal(Array.isArray(drafted.research.pain_points), true);
    assert.ok(drafted.draft);
    assert.equal(drafted.draft.status, 'pending_review');
  });

  it('GET /api/prospects/:id returns 200 with prospect, research, draft, and history arrays; 404 for missing ID; 400 for invalid ID', async () => {
    const listRes = await requestJson('GET', '/api/prospects');
    assert.equal(listRes.status, 200);
    const drafted = listRes.data.prospects.find((p: any) => p.status === 'drafted');
    assert.ok(drafted);

    const detailRes = await requestJson('GET', `/api/prospects/${drafted.id}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.data.prospect.id, drafted.id);
    assert.equal(detailRes.data.prospect.email, drafted.email);
    assert.ok(detailRes.data.research);
    assert.equal(detailRes.data.research.prospect_id, drafted.id);
    assert.ok(detailRes.data.draft);
    assert.equal(detailRes.data.draft.prospect_id, drafted.id);
    assert.equal(Array.isArray(detailRes.data.approval_events), true);
    assert.equal(Array.isArray(detailRes.data.workflow_runs), true);
    assert.equal(Array.isArray(detailRes.data.delivery_events), true);

    const missingRes = await requestJson('GET', '/api/prospects/9999');
    assert.equal(missingRes.status, 404);
    assert.match(missingRes.data.error, /not found/i);

    const invalidRes = await requestJson('GET', '/api/prospects/not-a-number');
    assert.equal(invalidRes.status, 400);
    assert.match(invalidRes.data.error, /invalid/i);
  });

  it('POST /api/prospects validates required fields and email format (400)', async () => {
    const missingField = await requestJson('POST', '/api/prospects', {
      name: 'Alex Rivera',
      email: 'alex@acme.io',
      company: 'Acme',
    });
    assert.equal(missingField.status, 400);
    assert.match(missingField.data.error, /role/i);

    const badEmail = await requestJson('POST', '/api/prospects', {
      name: 'Alex Rivera',
      email: 'not-an-email',
      company: 'Acme',
      role: 'VP Sales',
    });
    assert.equal(badEmail.status, 400);
    assert.match(badEmail.data.error, /email/i);
  });

  it('runs full lifecycle: new -> researched -> drafted -> (409 send guard) -> approved -> sent', async () => {
    // 1. Create prospect (new)
    const created = await requestJson('POST', '/api/prospects', {
      name: 'Jordan Patel',
      email: 'jordan.patel@brightscale.io',
      company: 'BrightScale',
      role: 'Head of Revenue',
      website: 'https://brightscale.io',
      notes: 'Expanding enterprise outbound in Q3',
    });
    assert.equal(created.status, 201);
    const prospectId = created.data.prospect.id;
    assert.equal(created.data.prospect.status, 'new');

    // 2. Research prospect (researched)
    const researched = await requestJson('POST', `/api/prospects/${prospectId}/research`);
    assert.equal(researched.status, 200);
    assert.equal(researched.data.prospect.status, 'researched');
    assert.ok(researched.data.research.summary.includes('BrightScale'));
    assert.equal(researched.data.research.pain_points.length, 3);
    assert.equal(researched.data.research.talking_points.length, 3);

    // 3. Draft email (drafted / pending_review)
    const drafted = await requestJson('POST', `/api/prospects/${prospectId}/draft`);
    assert.equal(drafted.status, 200);
    assert.equal(drafted.data.prospect.status, 'drafted');
    assert.equal(drafted.data.draft.status, 'pending_review');
    assert.ok(drafted.data.draft.subject.includes('BrightScale'));
    assert.ok(drafted.data.draft.body.includes('Jordan'));
    const draftId = drafted.data.draft.id;

    // 4. Attempting to send before approval must fail with 409
    const blockedSend = await requestJson('POST', `/api/drafts/${draftId}/send`);
    assert.equal(blockedSend.status, 409);
    assert.match(blockedSend.data.error, /approval/i);

    // 5. Approve with inline edits
    const editedSubject = 'Quick note on BrightScale Q3 outbound';
    const editedBody = 'Hi Jordan,\n\nEdited body for BrightScale.\n\nBest,\nOutreachFlow';
    const approved = await requestJson('POST', `/api/drafts/${draftId}/approve`, {
      subject: editedSubject,
      body: editedBody,
      reviewer: 'Sarah Chen',
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.prospect.status, 'approved');
    assert.equal(approved.data.draft.status, 'approved');
    assert.equal(approved.data.draft.subject, editedSubject);
    assert.equal(approved.data.draft.body, editedBody);
    assert.equal(approved.data.event.decision, 'approved');
    assert.equal(approved.data.event.reviewer, 'Sarah Chen');

    // 6. Send approved draft
    const sent = await requestJson('POST', `/api/drafts/${draftId}/send`);
    assert.equal(sent.status, 200);
    assert.equal(sent.data.prospect.status, 'sent');
    assert.equal(sent.data.draft.status, 'sent');
    assert.equal(sent.data.draft.delivery_status, 'accepted_by_provider');
    assert.equal(sent.data.draft.provider_message_id, 'gmail-msg-123');
    assert.equal(sent.data.draft.provider_thread_id, 'gmail-thread-456');
    assert.ok(sent.data.draft.sent_at);
    assert.ok(sent.data.draft.idempotency_key);
    assert.equal(sent.data.run.mode, 'gmail_api');
    assert.equal(sent.data.run.status, 'dispatched');

    // 7. Activity log includes approval event, workflow run, and delivery event with standardized keys
    const activity = await requestJson('GET', '/api/activity');
    assert.equal(activity.status, 200);
    assert.equal(activity.data.events, undefined);
    assert.equal(activity.data.runs, undefined);
    assert.ok(
      activity.data.approval_events.some(
        (e: any) => e.draft_id === draftId && e.decision === 'approved'
      )
    );
    assert.ok(
      activity.data.workflow_runs.some(
        (r: any) => r.draft_id === draftId && r.status === 'dispatched'
      )
    );
    assert.ok(
      activity.data.delivery_events.some(
        (d: any) => d.draft_id === draftId && d.event_type === 'accepted_by_provider'
      )
    );

    // 8. Prospect detail includes approval_events, workflow_runs, and delivery_events
    const detail = await requestJson('GET', `/api/prospects/${prospectId}`);
    assert.equal(detail.status, 200);
    assert.ok(detail.data.approval_events.some((e: any) => e.draft_id === draftId));
    assert.ok(detail.data.workflow_runs.some((r: any) => r.draft_id === draftId));
    assert.ok(detail.data.delivery_events.some((d: any) => d.draft_id === draftId));

    // 9. Idempotency: duplicate send on an already-sent draft must fail with 409
    const duplicateSend = await requestJson('POST', `/api/drafts/${draftId}/send`);
    assert.equal(duplicateSend.status, 409);
    assert.match(duplicateSend.data.error, /duplicate|sent/i);
  });

  it('auto-researches when drafting for a new prospect and supports rejection (409 on send)', async () => {
    const created = await requestJson('POST', '/api/prospects', {
      name: 'Priya Nair',
      email: 'priya@novadata.ai',
      company: 'NovaData',
      role: 'VP Marketing',
    });
    assert.equal(created.status, 201);
    const prospectId = created.data.prospect.id;

    // Draft directly without calling /research first
    const drafted = await requestJson('POST', `/api/prospects/${prospectId}/draft`);
    assert.equal(drafted.status, 200);
    assert.equal(drafted.data.prospect.status, 'drafted');
    const draftId = drafted.data.draft.id;

    // Reject the draft
    const rejected = await requestJson('POST', `/api/drafts/${draftId}/reject`, {
      reason: 'Tone too formal for NovaData',
      reviewer: 'Lead Reviewer',
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.data.prospect.status, 'rejected');
    assert.equal(rejected.data.draft.status, 'rejected');
    assert.equal(rejected.data.event.decision, 'rejected');
    assert.equal(rejected.data.event.comment, 'Tone too formal for NovaData');

    // Sending a rejected draft must also fail with 409
    const blockedSend = await requestJson('POST', `/api/drafts/${draftId}/send`);
    assert.equal(blockedSend.status, 409);
  });

  it('sets status = failed (never sent) and returns 502 when N8N_WEBHOOK_URL fails, then allows retry', async () => {
    const created = await requestJson('POST', '/api/prospects', {
      name: 'Taylor Brooks',
      email: 'taylor@failtest.io',
      company: 'FailTest Inc',
      role: 'CTO',
    });
    assert.equal(created.status, 201);
    const prospectId = created.data.prospect.id;

    const drafted = await requestJson('POST', `/api/prospects/${prospectId}/draft`);
    assert.equal(drafted.status, 200);
    const draftId = drafted.data.draft.id;

    const approved = await requestJson('POST', `/api/drafts/${draftId}/approve`, {
      reviewer: 'QA Reviewer',
    });
    assert.equal(approved.status, 200);

    // Start a mock webhook server that returns HTTP 500
    const mockWebhook = createServer((_req, res) => {
      res.statusCode = 500;
      res.end('Internal webhook error');
    });
    await new Promise<void>((resolve) => {
      mockWebhook.listen(0, '127.0.0.1', () => resolve());
    });
    const webhookAddr = mockWebhook.address() as AddressInfo;
    const prevWebhook = process.env.N8N_WEBHOOK_URL;
    process.env.N8N_WEBHOOK_URL = `http://127.0.0.1:${webhookAddr.port}/webhook`;

    try {
      const failedSend = await requestJson('POST', `/api/drafts/${draftId}/send`);
      assert.equal(failedSend.status, 502);
      assert.match(failedSend.data.error, /500/);
      assert.equal(failedSend.data.draft.status, 'failed');
      assert.equal(failedSend.data.prospect.status, 'failed');
      assert.notEqual(failedSend.data.draft.status, 'sent');
      assert.match(failedSend.data.draft.last_error, /500/);
      assert.equal(failedSend.data.run.status, 'failed');

      const detail = await requestJson('GET', `/api/prospects/${prospectId}`);
      assert.equal(detail.status, 200);
      assert.equal(detail.data.draft.status, 'failed');
      assert.equal(detail.data.prospect.status, 'failed');
      assert.ok(
        detail.data.delivery_events.some(
          (d: any) => d.draft_id === draftId && d.event_type === 'failed'
        )
      );
    } finally {
      if (prevWebhook === undefined) {
        delete process.env.N8N_WEBHOOK_URL;
      } else {
        process.env.N8N_WEBHOOK_URL = prevWebhook;
      }
      await new Promise<void>((resolve, reject) => {
        mockWebhook.close((err) => (err ? reject(err) : resolve()));
      });
    }

    // Retry sending the failed draft via local dispatch now that N8N_WEBHOOK_URL is cleared
    const retrySend = await requestJson('POST', `/api/drafts/${draftId}/send`);
    assert.equal(retrySend.status, 200);
    assert.equal(retrySend.data.draft.status, 'sent');
    assert.equal(retrySend.data.prospect.status, 'sent');
    assert.equal(retrySend.data.draft.last_error, '');
  });

  it('safely migrates legacy schema with narrower CHECK constraints while preserving all existing rows', () => {
    const legacyDb = new DatabaseSync(':memory:');
    legacyDb.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE prospects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        company TEXT NOT NULL,
        role TEXT NOT NULL,
        website TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'new'
          CHECK (status IN ('new', 'researched', 'drafted', 'approved', 'rejected', 'sent')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE research_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
        summary TEXT NOT NULL,
        pain_points TEXT NOT NULL,
        talking_points TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'deterministic_enrichment',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE email_drafts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        personalization_rationale TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending_review'
          CHECK (status IN ('pending_review', 'approved', 'rejected', 'sent')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE approval_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        draft_id INTEGER NOT NULL REFERENCES email_drafts(id) ON DELETE CASCADE,
        prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
        decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
        reviewer TEXT NOT NULL DEFAULT 'human_reviewer',
        comment TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      INSERT INTO prospects (id, name, email, company, role, status)
        VALUES (42, 'Legacy User', 'legacy@example.com', 'LegacyCo', 'VP', 'approved');
      INSERT INTO research_notes (id, prospect_id, summary, pain_points, talking_points)
        VALUES (7, 42, 'Legacy summary', '["p1"]', '["t1"]');
      INSERT INTO email_drafts (id, prospect_id, subject, body, personalization_rationale, status)
        VALUES (19, 42, 'Legacy Subject', 'Legacy Body', 'Legacy Rationale', 'approved');
      INSERT INTO approval_events (id, draft_id, prospect_id, decision, reviewer, comment)
        VALUES (3, 19, 42, 'approved', 'Alice', 'Looks good');
    `);

    migrateDatabase(legacyDb);

    const prospect = legacyDb.prepare('SELECT * FROM prospects WHERE id = 42').get() as any;
    assert.equal(prospect.name, 'Legacy User');
    assert.equal(prospect.hubspot_sync_status, 'not_synced');

    const research = legacyDb.prepare('SELECT * FROM research_notes WHERE id = 7').get() as any;
    assert.equal(research.evidence_status, 'sufficient');
    assert.equal(research.source_urls, '[]');
    assert.ok(research.researched_at);

    const draft = legacyDb.prepare('SELECT * FROM email_drafts WHERE id = 19').get() as any;
    assert.equal(draft.subject, 'Legacy Subject');
    assert.equal(draft.last_error, '');

    // Verify new CHECK constraints allow 'queued' and 'failed'
    legacyDb.exec("UPDATE prospects SET status = 'queued' WHERE id = 42;");
    legacyDb.exec("UPDATE email_drafts SET status = 'failed' WHERE id = 19;");
    const updatedDraft = legacyDb.prepare('SELECT status FROM email_drafts WHERE id = 19').get() as any;
    assert.equal(updatedDraft.status, 'failed');

    const approval = legacyDb.prepare('SELECT * FROM approval_events WHERE id = 3').get() as any;
    assert.equal(approval.reviewer, 'Alice');

    legacyDb.close();
  });
});
