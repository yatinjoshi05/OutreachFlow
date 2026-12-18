import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createDatabase } from '../src/db.ts';
import {
  BadGatewayError,
  ConflictError,
  ServiceUnavailableError,
} from '../src/errors.ts';
import { createAppServer } from '../src/server.ts';
import {
  checkGmailThreadReplies,
  sendViaGmail,
} from '../src/services/gmail.ts';
import { syncContactToHubSpot } from '../src/services/hubspot.ts';
import { PipelineService } from '../src/services/pipeline.ts';

describe('Phases D, E, F, G: Gmail, HubSpot, Suppression, Provider Events, and Integration Status', () => {
  it('Gmail: throws 503 ServiceUnavailableError when OAuth2 credentials are missing', async () => {
    const prevId = process.env.GMAIL_CLIENT_ID;
    const prevSecret = process.env.GMAIL_CLIENT_SECRET;
    const prevRefresh = process.env.GMAIL_REFRESH_TOKEN;
    delete process.env.GMAIL_CLIENT_ID;
    delete process.env.GMAIL_CLIENT_SECRET;
    delete process.env.GMAIL_REFRESH_TOKEN;

    try {
      await assert.rejects(
        () =>
          sendViaGmail(
            { to: 'test@example.com', subject: 'Hi', body: 'Hello' },
            { clientId: '', clientSecret: '', refreshToken: '' }
          ),
        (err: unknown) =>
          err instanceof ServiceUnavailableError && err.statusCode === 503
      );
    } finally {
      if (prevId !== undefined) process.env.GMAIL_CLIENT_ID = prevId;
      if (prevSecret !== undefined) process.env.GMAIL_CLIENT_SECRET = prevSecret;
      if (prevRefresh !== undefined) process.env.GMAIL_REFRESH_TOKEN = prevRefresh;
    }
  });

  it('Gmail: throws 409 ConflictError when recipient is not in OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS', async () => {
    await assert.rejects(
      () =>
        sendViaGmail(
          { to: 'unauthorized@example.com', subject: 'Hi', body: 'Hello' },
          {
            clientId: 'cid',
            clientSecret: 'csecret',
            refreshToken: 'rtoken',
            allowedTestRecipients: ['allowed@example.com'],
            fetchImpl: async () => {
              throw new Error('fetch should not be called when allowlist blocks');
            },
          }
        ),
      (err: unknown) =>
        err instanceof ConflictError &&
        err.statusCode === 409 &&
        /OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS/.test(err.message)
    );

    await assert.rejects(
      () =>
        sendViaGmail(
          { to: 'anyone@example.com', subject: 'Hi', body: 'Hello' },
          {
            clientId: 'cid',
            clientSecret: 'csecret',
            refreshToken: 'rtoken',
            allowedTestRecipients: [],
          }
        ),
      (err: unknown) => err instanceof ConflictError && err.statusCode === 409
    );
  });

  it('Gmail: exchanges refresh token, fetches profile when senderEmail unset, and sends base64url RFC 2822 message', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body });

      if (url === 'https://oauth2.googleapis.com/token') {
        assert.match(body ?? '', /grant_type=refresh_token/);
        return new Response(JSON.stringify({ access_token: 'tok-xyz' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://gmail.googleapis.com/gmail/v1/users/me/profile') {
        return new Response(JSON.stringify({ emailAddress: 'sender@company.io' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') {
        const parsed = JSON.parse(body ?? '{}') as { raw?: string };
        assert.ok(parsed.raw);
        const decoded = Buffer.from(parsed.raw, 'base64url').toString('utf8');
        assert.match(decoded, /From: sender@company\.io/);
        assert.match(decoded, /To: Allowed@Example\.com/);
        assert.match(decoded, /Subject: Hello Test/);
        assert.match(decoded, /Content-Type: text\/plain; charset=utf-8/);
        assert.match(decoded, /Body line 1/);
        return new Response(
          JSON.stringify({ id: 'msg-999', threadId: 'thr-888' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const result = await sendViaGmail(
      { to: 'Allowed@Example.com', subject: 'Hello Test', body: 'Body line 1' },
      {
        clientId: 'cid',
        clientSecret: 'csecret',
        refreshToken: 'rtoken',
        senderEmail: '',
        allowedTestRecipients: ['allowed@example.com'],
        fetchImpl: mockFetch,
      }
    );

    assert.equal(result.providerMessageId, 'msg-999');
    assert.equal(result.threadId, 'thr-888');
    assert.equal(result.senderEmail, 'sender@company.io');
    assert.ok(result.acceptedAt);
    assert.equal(calls.length, 3);
  });

  it('Gmail: checkGmailThreadReplies detects replies from external senders only', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-abc' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/threads/thr-1')) {
        return new Response(
          JSON.stringify({
            id: 'thr-1',
            messages: [
              {
                id: 'm1',
                snippet: 'Initial outbound',
                payload: { headers: [{ name: 'From', value: 'Me <me@company.io>' }] },
              },
              {
                id: 'm2',
                snippet: 'Sure, let us chat Tuesday.',
                payload: {
                  headers: [{ name: 'From', value: 'Prospect <prospect@target.io>' }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const check = await checkGmailThreadReplies('thr-1', 'me@company.io', {
      clientId: 'cid',
      clientSecret: 'csecret',
      refreshToken: 'rtoken',
      fetchImpl: mockFetch,
    });

    assert.equal(check.hasReply, true);
    assert.equal(check.replyCount, 1);
    assert.equal(check.latestReplyFrom, 'prospect@target.io');
    assert.match(check.latestReplySnippet ?? '', /Tuesday/);
  });

  it('HubSpot: throws 503 when HUBSPOT_ACCESS_TOKEN is missing, creates when not found, updates when found', async () => {
    const prevToken = process.env.HUBSPOT_ACCESS_TOKEN;
    delete process.env.HUBSPOT_ACCESS_TOKEN;

    try {
      await assert.rejects(
        () =>
          syncContactToHubSpot(
            {
              name: 'Ada Lovelace',
              email: 'ada@analytical.io',
              company: 'Analytical Engines',
              role: 'Chief Mathematician',
            },
            undefined,
            { accessToken: '' }
          ),
        (err: unknown) =>
          err instanceof ServiceUnavailableError && err.statusCode === 503
      );
    } finally {
      if (prevToken !== undefined) process.env.HUBSPOT_ACCESS_TOKEN = prevToken;
    }

    // Create flow (search returns empty)
    const createResult = await syncContactToHubSpot(
      {
        name: 'Ada Lovelace',
        email: 'ada@analytical.io',
        company: 'Analytical Engines',
        role: 'Chief Mathematician',
        website: 'https://analytical.io',
      },
      undefined,
      {
        accessToken: 'hs-token',
        fetchImpl: async (input, init) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/search')) {
            return new Response(JSON.stringify({ results: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          assert.equal(init?.method, 'POST');
          const payload = JSON.parse(String(init?.body)) as {
            properties: Record<string, string>;
          };
          assert.equal(payload.properties.firstname, 'Ada');
          assert.equal(payload.properties.lastname, 'Lovelace');
          assert.equal(payload.properties.jobtitle, 'Chief Mathematician');
          return new Response(JSON.stringify({ id: 'hs-101' }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          });
        },
      }
    );
    assert.equal(createResult.contactId, 'hs-101');
    assert.equal(createResult.action, 'created');

    // Update flow (search returns existing id)
    const updateResult = await syncContactToHubSpot(
      {
        name: 'Ada Lovelace',
        email: 'ada@analytical.io',
        company: 'Analytical Engines',
        role: 'Chief Mathematician',
      },
      undefined,
      {
        accessToken: 'hs-token',
        fetchImpl: async (input, init) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/search')) {
            return new Response(JSON.stringify({ results: [{ id: 'hs-101' }] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          assert.equal(init?.method, 'PATCH');
          assert.ok(url.endsWith('/hs-101'));
          return new Response(JSON.stringify({ id: 'hs-101' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        },
      }
    );
    assert.equal(updateResult.contactId, 'hs-101');
    assert.equal(updateResult.action, 'updated');
  });

  it('Pipeline & HTTP API: 503 when unconfigured, suppression list blocks send (409), HubSpot failure/retry, provider events, and /api/integrations/status', async () => {
    const db = createDatabase({ dbPath: ':memory:', seedIfEmpty: false });
    let hubspotShouldFail = true;
    let gmailAllowlist = ['alice@acme.io'];

    const service = new PipelineService(db, {
      openaiDeps: {
        apiKey: 'sk-super-secret-openai-key',
        model: 'gpt-4o-mini',
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              model: 'gpt-4o-mini',
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      subject: 'Hello Alice',
                      body: 'Hi Alice,\n\nQuick note.\n\nBest,\nOutreachFlow',
                      personalization_rationale: 'Grounded in metadata.',
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          ),
      },
      researchDeps: {
        fetchImpl: async () =>
          new Response('<html><body><p>Acme builds widgets for enterprise.</p></body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          }),
        lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
      },
      gmailDeps: {
        clientId: 'gmail-client-id',
        clientSecret: 'gmail-super-secret',
        refreshToken: 'gmail-refresh-secret',
        senderEmail: 'outreach@company.io',
        get allowedTestRecipients() {
          return gmailAllowlist;
        },
        fetchImpl: async (input) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.includes('oauth2.googleapis.com/token')) {
            return new Response(JSON.stringify({ access_token: 'tok-1' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (url.includes('/messages/send')) {
            return new Response(
              JSON.stringify({ id: 'g-msg-1', threadId: 'g-thr-1' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (url.includes('/threads/g-thr-1')) {
            return new Response(
              JSON.stringify({
                id: 'g-thr-1',
                messages: [
                  {
                    id: 'm1',
                    payload: { headers: [{ name: 'From', value: 'outreach@company.io' }] },
                  },
                  {
                    id: 'm2',
                    snippet: 'Interested! Let us talk.',
                    payload: { headers: [{ name: 'From', value: 'alice@acme.io' }] },
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          throw new Error(`Unexpected Gmail URL: ${url}`);
        },
      },
      hubspotDeps: {
        accessToken: 'hubspot-secret-token',
        fetchImpl: async (input) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (hubspotShouldFail) {
            return new Response(JSON.stringify({ message: 'HubSpot upstream 500' }), {
              status: 500,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (url.endsWith('/search')) {
            return new Response(JSON.stringify({ results: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ id: 'hs-contact-42' }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          });
        },
      },
    });

    const server = createAppServer(service);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    async function reqJson(method: string, route: string, body?: Record<string, unknown>) {
      const res = await fetch(`${baseUrl}${route}`, {
        method,
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, data: (await res.json()) as any };
    }

    try {
      // 1. /api/integrations/status never leaks secrets
      const statusRes = await reqJson('GET', '/api/integrations/status');
      assert.equal(statusRes.status, 200);
      assert.equal(statusRes.data.openai.configured, true);
      assert.equal(statusRes.data.openai.model, 'gpt-4o-mini');
      assert.equal(statusRes.data.gmail.configured, true);
      assert.equal(statusRes.data.gmail.senderEmail, 'outreach@company.io');
      assert.equal(statusRes.data.gmail.allowedTestRecipientsCount, 1);
      assert.equal(statusRes.data.hubspot.configured, true);
      const rawStatusJson = JSON.stringify(statusRes.data);
      assert.equal(rawStatusJson.includes('sk-super-secret-openai-key'), false);
      assert.equal(rawStatusJson.includes('gmail-super-secret'), false);
      assert.equal(rawStatusJson.includes('gmail-refresh-secret'), false);
      assert.equal(rawStatusJson.includes('hubspot-secret-token'), false);

      // 2. Create, draft, approve prospect
      const created = await reqJson('POST', '/api/prospects', {
        name: 'Alice Smith',
        email: 'alice@acme.io',
        company: 'Acme',
        role: 'VP Sales',
        website: 'https://acme.io',
      });
      assert.equal(created.status, 201);
      const prospectId = created.data.prospect.id;

      const drafted = await reqJson('POST', `/api/prospects/${prospectId}/draft`);
      assert.equal(drafted.status, 200);
      const draftId = drafted.data.draft.id;

      const approved = await reqJson('POST', `/api/drafts/${draftId}/approve`, {});
      assert.equal(approved.status, 200);

      // 3. HubSpot sync fails -> persists 'failed' state & returns 502, then retry succeeds
      const hsFail = await reqJson('POST', `/api/prospects/${prospectId}/hubspot-sync`);
      assert.equal(hsFail.status, 502);
      assert.equal(hsFail.data.prospect.hubspot_sync_status, 'failed');
      assert.match(hsFail.data.prospect.hubspot_sync_error, /500/);

      hubspotShouldFail = false;
      const hsSuccess = await reqJson('POST', `/api/prospects/${prospectId}/hubspot-sync`);
      assert.equal(hsSuccess.status, 200);
      assert.equal(hsSuccess.data.contactId, 'hs-contact-42');
      assert.equal(hsSuccess.data.prospect.hubspot_sync_status, 'synced');
      assert.equal(hsSuccess.data.prospect.hubspot_sync_error, '');

      // 4. Send via Gmail
      const sent = await reqJson('POST', `/api/drafts/${draftId}/send`);
      assert.equal(sent.status, 200);
      assert.equal(sent.data.draft.provider_message_id, 'g-msg-1');
      assert.equal(sent.data.draft.provider_thread_id, 'g-thr-1');
      assert.equal(sent.data.draft.delivery_status, 'accepted_by_provider');

      // 5. Check replies via Gmail thread
      const replyCheck = await reqJson('POST', `/api/prospects/${prospectId}/check-replies`);
      assert.equal(replyCheck.status, 200);
      assert.equal(replyCheck.data.reply.hasReply, true);
      assert.equal(replyCheck.data.prospect.status, 'replied');
      assert.equal(replyCheck.data.draft.status, 'replied');

      // 6. Provider events: bounced & opt_out add to suppression list and block future sends (409)
      const created2 = await reqJson('POST', '/api/prospects', {
        name: 'Bob Jones',
        email: 'bob@blocked.io',
        company: 'BlockedCo',
        role: 'CEO',
      });
      const prospect2Id = created2.data.prospect.id;
      const drafted2 = await reqJson('POST', `/api/prospects/${prospect2Id}/draft`);
      const draft2Id = drafted2.data.draft.id;
      await reqJson('POST', `/api/drafts/${draft2Id}/approve`, {});

      const bounceEvent = await reqJson('POST', '/api/events/provider', {
        draft_id: draft2Id,
        event_type: 'bounced',
        source: 'gmail_dsn',
        detail: '550 User unknown',
      });
      assert.equal(bounceEvent.status, 200);
      assert.equal(bounceEvent.data.prospect.status, 'bounced');

      const suppressionList = await reqJson('GET', '/api/suppression');
      assert.equal(suppressionList.status, 200);
      assert.ok(
        suppressionList.data.entries.some(
          (e: any) => e.email === 'bob@blocked.io' && e.reason === 'bounced'
        )
      );

      // Manual suppression + sendDraft 409 block
      const created3 = await reqJson('POST', '/api/prospects', {
        name: 'Carol Danvers',
        email: 'Carol@Suppressed.io',
        company: 'SpaceCo',
        role: 'Director',
      });
      const prospect3Id = created3.data.prospect.id;
      const drafted3 = await reqJson('POST', `/api/prospects/${prospect3Id}/draft`);
      const draft3Id = drafted3.data.draft.id;
      await reqJson('POST', `/api/drafts/${draft3Id}/approve`, {});

      const addSup = await reqJson('POST', '/api/suppression', {
        email: 'carol@suppressed.io',
        reason: 'opt_out',
        source: 'manual',
      });
      assert.equal(addSup.status, 201);

      const blockedSend = await reqJson('POST', `/api/drafts/${draft3Id}/send`);
      assert.equal(blockedSend.status, 409);
      assert.match(blockedSend.data.error, /suppression/i);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
    }
  });

  it('Pipeline: throws 503 when neither N8N_WEBHOOK_URL nor Gmail is configured and does NOT mark as sent', async () => {
    const db = createDatabase({ dbPath: ':memory:', seedIfEmpty: false });
    const prevWebhook = process.env.N8N_WEBHOOK_URL;
    const prevId = process.env.GMAIL_CLIENT_ID;
    const prevSecret = process.env.GMAIL_CLIENT_SECRET;
    const prevRefresh = process.env.GMAIL_REFRESH_TOKEN;
    delete process.env.N8N_WEBHOOK_URL;
    delete process.env.GMAIL_CLIENT_ID;
    delete process.env.GMAIL_CLIENT_SECRET;
    delete process.env.GMAIL_REFRESH_TOKEN;

    try {
      const service = new PipelineService(db, {
        openaiDeps: {
          apiKey: 'test-key',
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                model: 'gpt-4o-mini',
                choices: [
                  {
                    message: {
                      content: JSON.stringify({
                        subject: 'Hi',
                        body: 'Body',
                        personalization_rationale: 'Rationale',
                      }),
                    },
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            ),
        },
        researchDeps: {
          fetchImpl: async () =>
            new Response('<html><body><p>Company info text here for test.</p></body></html>', {
              status: 200,
              headers: { 'Content-Type': 'text/html' },
            }),
          lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
        },
      });

      const { prospect } = service.createProspect({
        name: 'No Provider',
        email: 'noprovider@example.com',
        company: 'TestCo',
        role: 'Lead',
      });
      const { draft } = await service.draftEmail(prospect.id);
      service.approveDraft(draft.id);

      await assert.rejects(
        () => service.sendDraft(draft.id),
        (err: unknown) =>
          err instanceof ServiceUnavailableError && err.statusCode === 503
      );

      const detail = service.getProspectDetail(prospect.id);
      assert.equal(detail.draft?.status, 'approved');
      assert.equal(detail.prospect.status, 'approved');
    } finally {
      if (prevWebhook !== undefined) process.env.N8N_WEBHOOK_URL = prevWebhook;
      if (prevId !== undefined) process.env.GMAIL_CLIENT_ID = prevId;
      if (prevSecret !== undefined) process.env.GMAIL_CLIENT_SECRET = prevSecret;
      if (prevRefresh !== undefined) process.env.GMAIL_REFRESH_TOKEN = prevRefresh;
      db.close();
    }
  });

  it('Phase E: n8n workflow JSON is valid and includes /api/events/provider callback node', () => {
    const workflowPath = path.resolve(
      import.meta.dirname,
      '..',
      '..',
      'n8n',
      'outreachflow-mvp.workflow.json'
    );
    const raw = fs.readFileSync(workflowPath, 'utf8');
    const parsed = JSON.parse(raw) as {
      nodes: Array<{ name: string; parameters?: { url?: string } }>;
      connections: Record<string, unknown>;
    };
    assert.ok(Array.isArray(parsed.nodes));
    const callbackNode = parsed.nodes.find((n) =>
      n.parameters?.url?.includes('/api/events/provider')
    );
    assert.ok(callbackNode, 'Expected n8n workflow to include /api/events/provider node');
    assert.ok(parsed.connections['Dispatch Email']);
  });
});
