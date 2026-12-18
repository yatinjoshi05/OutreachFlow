import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import { createDatabase } from '../src/db.ts';
import {
  BadGatewayError,
  HttpError,
  ServiceUnavailableError,
} from '../src/errors.ts';
import { createAppServer } from '../src/server.ts';
import {
  generateEmailWithAI,
  getAIConfig,
  listNvidiaModels,
} from '../src/services/ai.ts';
import { PipelineService } from '../src/services/pipeline.ts';

const sampleInput = {
  prospect: {
    name: 'Elena Vance',
    email: 'elena@vanguard.example.com',
    company: 'Vanguard Systems',
    role: 'VP of Engineering',
    website: 'https://vanguard.example.com',
    notes: 'Evaluating automated outbound workflows',
  },
  research: {
    observed_facts: ['Website title: Vanguard Systems — Cloud Reliability'],
    inferred_signals: ['Focuses on cloud reliability'],
    source_urls: ['https://vanguard.example.com/'],
    evidence_status: 'sufficient',
  },
};

function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => void | Promise<void>
): void | Promise<void> {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    const next = overrides[key];
    if (next === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = next;
    }
  }

  const restore = () => {
    for (const key of Object.keys(overrides)) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  };

  try {
    const result = fn();
    if (result && typeof (result as Promise<void>).then === 'function') {
      return (result as Promise<void>).finally(restore);
    }
    restore();
  } catch (err) {
    restore();
    throw err;
  }
}

describe('Task 1: Provider-Independent AI Interface & NVIDIA NIM Adapter', () => {
  it('getAIConfig selects nvidia when NVIDIA_API_KEY is set, openai when only OPENAI_API_KEY is set, and honors AI_PROVIDER override', () => {
    withEnv(
      {
        AI_PROVIDER: undefined,
        NVIDIA_API_KEY: 'nvapi-test-key',
        NVIDIA_MODEL: 'meta/llama-3.1-70b-instruct',
        NVIDIA_BASE_URL: undefined,
        OPENAI_API_KEY: 'sk-test-key',
      },
      () => {
        const cfg = getAIConfig();
        assert.equal(cfg.provider, 'nvidia');
        assert.equal(cfg.configured, true);
        assert.equal(cfg.model, 'meta/llama-3.1-70b-instruct');
        assert.equal(cfg.baseUrl, 'https://integrate.api.nvidia.com/v1');
      }
    );

    withEnv(
      {
        AI_PROVIDER: undefined,
        NVIDIA_API_KEY: undefined,
        NVIDIA_MODEL: undefined,
        OPENAI_API_KEY: 'sk-only-openai',
      },
      () => {
        const cfg = getAIConfig();
        assert.equal(cfg.provider, 'openai');
        assert.equal(cfg.configured, true);
        assert.equal(cfg.model, 'gpt-4o-mini');
      }
    );

    withEnv(
      {
        AI_PROVIDER: 'openai',
        NVIDIA_API_KEY: 'nvapi-test-key',
        NVIDIA_MODEL: 'meta/llama-3.1-70b-instruct',
        OPENAI_API_KEY: 'sk-override-openai',
      },
      () => {
        const cfg = getAIConfig();
        assert.equal(cfg.provider, 'openai');
        assert.equal(cfg.configured, true);
      }
    );

    withEnv(
      {
        AI_PROVIDER: 'nvidia',
        NVIDIA_API_KEY: 'nvapi-test-key',
        NVIDIA_MODEL: undefined,
        OPENAI_API_KEY: 'sk-override-openai',
      },
      () => {
        const cfg = getAIConfig();
        assert.equal(cfg.provider, 'nvidia');
        assert.equal(cfg.configured, false);
      }
    );
  });

  it('when AI_PROVIDER=nvidia, generateEmailWithAI calls integrate.api.nvidia.com/v1/chat/completions, never calls api.openai.com, and strips markdown code fences', async () => {
    const calledUrls: string[] = [];
    let capturedBody: Record<string, unknown> | null = null;

    await withEnv(
      {
        AI_PROVIDER: 'nvidia',
        NVIDIA_API_KEY: 'nvapi-live-secret',
        NVIDIA_MODEL: 'meta/llama-3.1-70b-instruct',
        NVIDIA_BASE_URL: undefined,
        OPENAI_API_KEY: 'sk-should-not-be-used',
      },
      async () => {
        const result = await generateEmailWithAI(sampleInput, {
          fetchImpl: async (input, init) => {
            const url = typeof input === 'string' ? input : input.toString();
            calledUrls.push(url);
            assert.equal(url.includes('api.openai.com'), false);
            capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<
              string,
              unknown
            >;
            return new Response(
              JSON.stringify({
                model: 'meta/llama-3.1-70b-instruct',
                choices: [
                  {
                    message: {
                      content:
                        '```json\n{"subject":"Cloud reliability at Vanguard","body":"Hi Elena,\\n\\nNoticed Vanguard Systems focuses on cloud reliability.","personalization_rationale":"Grounded in observed title from vanguard.example.com."}\n```',
                    },
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          },
        });

        assert.deepEqual(calledUrls, [
          'https://integrate.api.nvidia.com/v1/chat/completions',
        ]);
        assert.deepEqual(capturedBody?.response_format, { type: 'json_object' });
        assert.equal(result.subject, 'Cloud reliability at Vanguard');
        assert.match(result.body, /Vanguard Systems/);
        assert.equal(result.model, 'nvidia:meta/llama-3.1-70b-instruct');
        assert.ok(result.generated_at);
      }
    );
  });

  it('throws 503 ServiceUnavailableError when NVIDIA_API_KEY or NVIDIA_MODEL is missing', async () => {
    await withEnv(
      {
        AI_PROVIDER: 'nvidia',
        NVIDIA_API_KEY: undefined,
        NVIDIA_MODEL: 'meta/llama-3.1-70b-instruct',
      },
      async () => {
        await assert.rejects(
          () => generateEmailWithAI(sampleInput),
          (err: unknown) => {
            assert.ok(err instanceof ServiceUnavailableError);
            assert.equal(err.statusCode, 503);
            assert.match(err.message, /NVIDIA_API_KEY/);
            return true;
          }
        );
      }
    );

    await withEnv(
      {
        AI_PROVIDER: 'nvidia',
        NVIDIA_API_KEY: 'nvapi-test-key',
        NVIDIA_MODEL: undefined,
      },
      async () => {
        await assert.rejects(
          () => generateEmailWithAI(sampleInput),
          (err: unknown) => {
            assert.ok(err instanceof ServiceUnavailableError);
            assert.equal(err.statusCode, 503);
            assert.match(err.message, /NVIDIA_MODEL/);
            return true;
          }
        );
      }
    );
  });

  it('maps NVIDIA NIM 429 rate limit to HttpError(429) and malformed JSON to BadGatewayError(502)', async () => {
    await assert.rejects(
      () =>
        generateEmailWithAI(sampleInput, {
          provider: 'nvidia',
          apiKey: 'nvapi-test-key',
          model: 'meta/llama-3.1-70b-instruct',
          fetchImpl: async () =>
            new Response(
              JSON.stringify({ error: { message: 'Too many requests' } }),
              { status: 429, headers: { 'Content-Type': 'application/json' } }
            ),
        }),
      (err: unknown) => {
        assert.ok(err instanceof HttpError);
        assert.equal(err.statusCode, 429);
        assert.match(err.message, /Too many requests/);
        return true;
      }
    );

    await assert.rejects(
      () =>
        generateEmailWithAI(sampleInput, {
          provider: 'nvidia',
          apiKey: 'nvapi-test-key',
          model: 'meta/llama-3.1-70b-instruct',
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                choices: [{ message: { content: 'not valid json {{{' } }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            ),
        }),
      (err: unknown) => {
        assert.ok(err instanceof BadGatewayError);
        assert.equal(err.statusCode, 502);
        return true;
      }
    );
  });

  it('listNvidiaModels parses /models response and throws 503 when NVIDIA_API_KEY is missing', async () => {
    await withEnv({ NVIDIA_API_KEY: undefined }, async () => {
      await assert.rejects(
        () => listNvidiaModels(),
        (err: unknown) => {
          assert.ok(err instanceof ServiceUnavailableError);
          assert.equal(err.statusCode, 503);
          return true;
        }
      );
    });

    const result = await listNvidiaModels({
      apiKey: 'nvapi-test-key',
      baseUrl: 'https://integrate.api.nvidia.com/v1/',
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        assert.equal(url, 'https://integrate.api.nvidia.com/v1/models');
        assert.equal(
          (init?.headers as Record<string, string>)?.Authorization,
          'Bearer nvapi-test-key'
        );
        return new Response(
          JSON.stringify({
            object: 'list',
            data: [
              { id: 'meta/llama-3.1-70b-instruct', object: 'model', owned_by: 'meta' },
              { id: 'nvidia/llama-3.1-nemotron-70b-instruct', object: 'model', owned_by: 'nvidia' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });

    assert.equal(result.baseUrl, 'https://integrate.api.nvidia.com/v1');
    assert.equal(result.models.length, 2);
    assert.equal(result.models[0].id, 'meta/llama-3.1-70b-instruct');
    assert.equal(result.models[1].owned_by, 'nvidia');
  });

  it('falls back to OpenAI when AI_PROVIDER=openai', async () => {
    const calledUrls: string[] = [];

    await withEnv(
      {
        AI_PROVIDER: 'openai',
        NVIDIA_API_KEY: 'nvapi-unused',
        OPENAI_API_KEY: 'sk-openai-test',
        OPENAI_MODEL: 'gpt-4o-mini',
      },
      async () => {
        const result = await generateEmailWithAI(sampleInput, {
          fetchImpl: async (input) => {
            const url = typeof input === 'string' ? input : input.toString();
            calledUrls.push(url);
            return new Response(
              JSON.stringify({
                model: 'gpt-4o-mini',
                choices: [
                  {
                    message: {
                      content: JSON.stringify({
                        subject: 'OpenAI fallback subject',
                        body: 'Hi Elena, reaching out from OutreachFlow.',
                        personalization_rationale: 'Used verified prospect role.',
                      }),
                    },
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          },
        });

        assert.deepEqual(calledUrls, ['https://api.openai.com/v1/chat/completions']);
        assert.equal(result.subject, 'OpenAI fallback subject');
        assert.equal(result.model, 'gpt-4o-mini');
      }
    );
  });

  it('wires NVIDIA NIM through PipelineService and /api/integrations/status without leaking secrets', async () => {
    const db = createDatabase({ dbPath: ':memory:', seedIfEmpty: false });
    const service = new PipelineService(db, {
      researchDeps: {
        lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () =>
          new Response(
            '<html><head><title>Vanguard Systems</title></head><body><h1>Cloud Reliability</h1><p>Vanguard Systems automates reliability engineering for cloud platforms.</p></body></html>',
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          ),
      },
      aiDeps: {
        provider: 'nvidia',
        apiKey: 'nvapi-super-secret-do-not-leak',
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        model: 'meta/llama-3.1-70b-instruct',
        fetchImpl: async (input) => {
          const url = typeof input === 'string' ? input : input.toString();
          assert.equal(url, 'https://integrate.api.nvidia.com/v1/chat/completions');
          return new Response(
            JSON.stringify({
              model: 'meta/llama-3.1-70b-instruct',
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      subject: 'Reliability automation at Vanguard',
                      body: 'Hi Elena,\n\nSaw Vanguard Systems focuses on cloud reliability.',
                      personalization_rationale:
                        'Grounded in verified H1 heading on vanguard.example.com.',
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        },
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
      const statusRes = await fetch(`${baseUrl}/api/integrations/status`);
      assert.equal(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as any;
      assert.equal(statusJson.ai.provider, 'nvidia');
      assert.equal(statusJson.ai.configured, true);
      assert.equal(statusJson.ai.model, 'meta/llama-3.1-70b-instruct');
      assert.equal(statusJson.ai.baseUrl, 'https://integrate.api.nvidia.com/v1');
      assert.equal(
        JSON.stringify(statusJson).includes('nvapi-super-secret-do-not-leak'),
        false
      );

      const createRes = await fetch(`${baseUrl}/api/prospects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sampleInput.prospect),
      });
      assert.equal(createRes.status, 201);
      const { prospect } = (await createRes.json()) as { prospect: { id: number } };

      const draftRes = await fetch(`${baseUrl}/api/prospects/${prospect.id}/draft`, {
        method: 'POST',
      });
      assert.equal(draftRes.status, 200);
      const drafted = (await draftRes.json()) as any;
      assert.equal(drafted.draft.model, 'nvidia:meta/llama-3.1-70b-instruct');
      assert.equal(drafted.draft.subject, 'Reliability automation at Vanguard');
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      db.close();
    }
  });
});
