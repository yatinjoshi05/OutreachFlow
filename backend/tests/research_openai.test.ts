import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createDatabase } from '../src/db.ts';
import {
  BadGatewayError,
  HttpError,
  ServiceUnavailableError,
} from '../src/errors.ts';
import { createAppServer } from '../src/server.ts';
import {
  generatePersonalizedEmail,
  getOpenAIConfig,
} from '../src/services/openai.ts';
import { PipelineService } from '../src/services/pipeline.ts';
import { researchWebsite } from '../src/services/research.ts';

const baseContext = {
  name: 'Jordan Patel',
  company: 'BrightScale',
  role: 'Head of Revenue',
  notes: 'Scaling enterprise outbound',
};

describe('Phase B: SSRF-Safe Website Research', () => {
  it('blocks private, loopback, link-local, localhost, IPv6, and non-HTTP(S) URLs without calling fetch', async () => {
    const blockedUrls = [
      'http://127.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/internal',
      'http://172.16.0.1/secret',
      'http://192.168.1.1/router',
      'http://0.0.0.0/',
      'http://localhost:3000/api',
      'http://api.localhost/health',
      'http://[::1]:8080/',
      'http://[fe80::1]/',
      'http://[fc00::1]/',
      'file:///etc/passwd',
    ];

    for (const url of blockedUrls) {
      let fetchCalled = false;
      const result = await researchWebsite(url, baseContext, {
        fetchImpl: async () => {
          fetchCalled = true;
          throw new Error('fetch should not be called for blocked URL');
        },
        lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
      });

      assert.equal(fetchCalled, false, `Expected fetch not to be called for ${url}`);
      assert.equal(result.evidence_status, 'insufficient_evidence');
      assert.equal(result.source, 'insufficient_evidence');
      assert.deepEqual(result.observed_facts, []);
      assert.match(result.summary, /insufficient evidence/i);
    }
  });

  it('blocks hostnames whose DNS resolves to a private IP', async () => {
    let fetchCalled = false;
    const result = await researchWebsite('https://rebind.example.com', baseContext, {
      fetchImpl: async () => {
        fetchCalled = true;
        return new Response('should not reach');
      },
      lookupImpl: async () => [{ address: '10.0.0.5', family: 4 }],
    });

    assert.equal(fetchCalled, false);
    assert.equal(result.evidence_status, 'insufficient_evidence');
    assert.equal(result.source, 'insufficient_evidence');
    assert.deepEqual(result.source_urls, ['https://rebind.example.com/']);
  });

  it('re-checks SSRF on redirects and blocks redirect to metadata IP', async () => {
    const requestedUrls: string[] = [];
    const result = await researchWebsite('https://public.example.com', baseContext, {
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        requestedUrls.push(url);
        return new Response(null, {
          status: 302,
          headers: {
            Location: 'http://169.254.169.254/latest/meta-data/',
          },
        });
      },
      lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    });

    assert.deepEqual(requestedUrls, ['https://public.example.com/']);
    assert.equal(result.evidence_status, 'insufficient_evidence');
    assert.equal(result.source, 'insufficient_evidence');
    assert.ok(result.source_urls.includes('http://169.254.169.254/latest/meta-data/'));
  });

  it('follows safe relative redirects and extracts HTML title, meta, headings, and sanitized visible text', async () => {
    const requestedUrls: string[] = [];
    const html = `<!doctype html>
      <html>
        <head>
          <title>BrightScale &amp; Co — Revenue Platform</title>
          <meta name="description" content="Automated account intelligence for B2B revenue teams." />
          <style>.hidden { display: none; }</style>
        </head>
        <body>
          <script>window.__SECRET__ = "do_not_include_script_text";</script>
          <h1>Revenue Intelligence at Scale</h1>
          <h2>Built for Outbound Teams</h2>
          <p>BrightScale helps revenue leaders research accounts and personalize outreach with verified facts.</p>
        </body>
      </html>`;

    const result = await researchWebsite('https://brightscale.example.com', baseContext, {
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        requestedUrls.push(url);
        if (url === 'https://brightscale.example.com/') {
          return new Response(null, {
            status: 301,
            headers: { Location: '/platform' },
          });
        }
        return new Response(html, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
      lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    });

    assert.deepEqual(requestedUrls, [
      'https://brightscale.example.com/',
      'https://brightscale.example.com/platform',
    ]);
    assert.equal(result.evidence_status, 'sufficient');
    assert.equal(result.source, 'http_website_extract');
    assert.deepEqual(result.source_urls, ['https://brightscale.example.com/platform']);
    assert.ok(
      result.observed_facts.some((f) =>
        f.includes('BrightScale & Co — Revenue Platform')
      )
    );
    assert.ok(
      result.observed_facts.some((f) =>
        f.includes('Automated account intelligence for B2B revenue teams.')
      )
    );
    assert.ok(
      result.observed_facts.some((f) =>
        f.includes('Revenue Intelligence at Scale')
      )
    );
    assert.equal(
      result.observed_facts.some((f) => f.includes('do_not_include_script_text')),
      false
    );
    assert.ok(result.inferred_signals.length >= 1);
    assert.ok(result.researched_at.length > 0);
  });

  it('returns insufficient_evidence when website is missing, unreachable, or has < 40 chars of text', async () => {
    const missing = await researchWebsite('', baseContext);
    assert.equal(missing.evidence_status, 'insufficient_evidence');
    assert.equal(missing.source, 'insufficient_evidence');
    assert.deepEqual(missing.source_urls, []);

    const shortHtml = await researchWebsite('https://short.example.com', baseContext, {
      fetchImpl: async () =>
        new Response('<html><body><p>Hi</p></body></html>', { status: 200 }),
      lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    assert.equal(shortHtml.evidence_status, 'insufficient_evidence');
    assert.equal(shortHtml.source, 'insufficient_evidence');
    assert.deepEqual(shortHtml.source_urls, ['https://short.example.com/']);

    const unreachable = await researchWebsite('https://down.example.com', baseContext, {
      fetchImpl: async () => new Response('Server Error', { status: 503 }),
      lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    assert.equal(unreachable.evidence_status, 'insufficient_evidence');
    assert.equal(unreachable.source, 'insufficient_evidence');
  });
});

describe('Phase C: OpenAI Personalization Engine', () => {
  it('getOpenAIConfig returns defaults when env vars are unset', () => {
    const prevKey = process.env.OPENAI_API_KEY;
    const prevModel = process.env.OPENAI_MODEL;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_MODEL;
    try {
      const cfg = getOpenAIConfig();
      assert.equal(cfg.apiKey, '');
      assert.equal(cfg.model, 'gpt-4o-mini');
      assert.ok(cfg.productContext.includes('OutreachFlow'));
    } finally {
      if (prevKey !== undefined) process.env.OPENAI_API_KEY = prevKey;
      if (prevModel !== undefined) process.env.OPENAI_MODEL = prevModel;
    }
  });

  it('throws ServiceUnavailableError (503) when OPENAI_API_KEY is missing', async () => {
    const prevKey = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      await assert.rejects(
        () =>
          generatePersonalizedEmail(
            {
              prospect: baseContext,
              research: {
                observed_facts: ['Website title: BrightScale'],
                inferred_signals: [],
                source_urls: ['https://brightscale.io'],
                evidence_status: 'sufficient',
              },
            },
            { apiKey: '' }
          ),
        (err: unknown) => {
          assert.ok(err instanceof ServiceUnavailableError);
          assert.equal(err.statusCode, 503);
          assert.match(err.message, /OPENAI_API_KEY/);
          return true;
        }
      );
    } finally {
      if (prevKey !== undefined) process.env.OPENAI_API_KEY = prevKey;
    }
  });

  it('maps OpenAI HTTP 429 to HttpError 429', async () => {
    await assert.rejects(
      () =>
        generatePersonalizedEmail(
          {
            prospect: baseContext,
            research: { observed_facts: ['Fact 1'], evidence_status: 'sufficient' },
          },
          {
            apiKey: 'test-key',
            fetchImpl: async () =>
              new Response(
                JSON.stringify({ error: { message: 'Rate limit reached' } }),
                { status: 429, headers: { 'Content-Type': 'application/json' } }
              ),
          }
        ),
      (err: unknown) => {
        assert.ok(err instanceof HttpError);
        assert.equal(err.statusCode, 429);
        assert.match(err.message, /Rate limit reached/);
        return true;
      }
    );
  });

  it('validates structured output and throws 502 BadGatewayError when required fields are empty or invalid', async () => {
    await assert.rejects(
      () =>
        generatePersonalizedEmail(
          {
            prospect: baseContext,
            research: { observed_facts: ['Fact 1'], evidence_status: 'sufficient' },
          },
          {
            apiKey: 'test-key',
            fetchImpl: async () =>
              new Response(
                JSON.stringify({
                  model: 'gpt-4o-mini',
                  choices: [
                    {
                      message: {
                        content: JSON.stringify({
                          subject: 'Hello',
                          body: '',
                          personalization_rationale: 'Because',
                        }),
                      },
                    },
                  ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              ),
          }
        ),
      (err: unknown) => {
        assert.ok(err instanceof BadGatewayError);
        assert.equal(err.statusCode, 502);
        return true;
      }
    );
  });

  it('persists Phase B research fields and Phase C model/generated_at via PipelineService and HTTP API', async () => {
    const db = createDatabase({ dbPath: ':memory:', seedIfEmpty: false });
    const service = new PipelineService(db, {
      researchDeps: {
        lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () =>
          new Response(
            `<html><head><title>Acme Cloud</title><meta name="description" content="Enterprise cloud security platform." /></head><body><h1>Zero Trust Cloud</h1><p>Acme Cloud secures distributed infrastructure for engineering teams worldwide.</p></body></html>`,
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          ),
      },
      openaiDeps: {
        apiKey: 'test-openai-key',
        model: 'gpt-4o-mini',
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              model: 'gpt-4o-mini-2024-07-18',
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      subject: 'Zero Trust Cloud outbound at Acme',
                      body: 'Hi Dana,\n\nSaw Acme Cloud focuses on Zero Trust Cloud.\n\nBest,\nOutreachFlow',
                      personalization_rationale:
                        'Referenced verified H1 heading and meta description from acme.example.com.',
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          ),
      },
    });

    const server = createAppServer(service);
    let baseUrl = '';

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    try {
      const createRes = await fetch(`${baseUrl}/api/prospects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Dana Kim',
          email: 'dana@acme.example.com',
          company: 'Acme Cloud',
          role: 'VP Security',
          website: 'https://acme.example.com',
          notes: 'Expanding enterprise outbound',
        }),
      });
      assert.equal(createRes.status, 201);
      const { prospect } = (await createRes.json()) as { prospect: { id: number } };

      const researchRes = await fetch(
        `${baseUrl}/api/prospects/${prospect.id}/research`,
        { method: 'POST' }
      );
      assert.equal(researchRes.status, 200);
      const researched = (await researchRes.json()) as any;
      assert.equal(researched.research.evidence_status, 'sufficient');
      assert.equal(researched.research.source, 'http_website_extract');
      assert.deepEqual(researched.research.source_urls, [
        'https://acme.example.com/',
      ]);
      assert.ok(researched.research.observed_facts.length >= 2);
      assert.ok(researched.research.inferred_signals.length >= 1);
      assert.ok(researched.research.researched_at);

      const draftRes = await fetch(
        `${baseUrl}/api/prospects/${prospect.id}/draft`,
        { method: 'POST' }
      );
      assert.equal(draftRes.status, 200);
      const drafted = (await draftRes.json()) as any;
      assert.equal(drafted.draft.model, 'gpt-4o-mini-2024-07-18');
      assert.ok(drafted.draft.generated_at);
      assert.equal(drafted.draft.subject, 'Zero Trust Cloud outbound at Acme');
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      db.close();
    }
  });
});
