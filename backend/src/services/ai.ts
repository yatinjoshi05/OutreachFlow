import {
  BadGatewayError,
  HttpError,
  ServiceUnavailableError,
} from '../errors.ts';
import { buildIsolatedContexts } from './context.ts';
import {
  DEFAULT_OUTREACHFLOW_PRODUCT_CONTEXT,
  generatePersonalizedEmail,
  getOpenAIConfig,
  normalizeClaimEvidenceMap,
  type GeneratedEmailResult,
  type GeneratePersonalizedEmailInput,
  type OpenAIConfig,
} from './openai.ts';

export type AIProvider = 'nvidia' | 'openai';

export const DEFAULT_NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const NVIDIA_TIMEOUT_MS = 90000;
const NVIDIA_MODELS_TIMEOUT_MS = 15000;

export interface AIConfig {
  provider: AIProvider;
  configured: boolean;
  model: string;
  baseUrl: string;
  nvidia: {
    apiKey: string;
    baseUrl: string;
    model: string;
  };
  openai: OpenAIConfig;
}

export interface AIDeps {
  provider?: AIProvider;
  fetchImpl?: typeof fetch;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  productContext?: string;
}

export interface NvidiaModelInfo {
  id: string;
  object?: string;
  owned_by?: string;
}

export interface ListNvidiaModelsResult {
  baseUrl: string;
  models: NvidiaModelInfo[];
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) {
    return fallback;
  }
  return trimmed.replace(/\/+$/, '');
}

export function getAIConfig(): AIConfig {
  const nvidiaApiKey = process.env.NVIDIA_API_KEY?.trim() ?? '';
  const nvidiaBaseUrl = normalizeBaseUrl(
    process.env.NVIDIA_BASE_URL,
    DEFAULT_NVIDIA_BASE_URL
  );
  const nvidiaModel = process.env.NVIDIA_MODEL?.trim() ?? '';
  const openai = getOpenAIConfig();

  const rawProvider = process.env.AI_PROVIDER?.trim().toLowerCase();
  let provider: AIProvider;
  if (rawProvider === 'nvidia' || rawProvider === 'openai') {
    provider = rawProvider;
  } else if (nvidiaApiKey) {
    provider = 'nvidia';
  } else if (openai.apiKey) {
    provider = 'openai';
  } else {
    provider = 'nvidia';
  }

  const configured =
    provider === 'nvidia'
      ? Boolean(nvidiaApiKey && nvidiaModel)
      : Boolean(openai.apiKey);

  return {
    provider,
    configured,
    model: provider === 'nvidia' ? nvidiaModel : openai.model,
    baseUrl: provider === 'nvidia' ? nvidiaBaseUrl : 'https://api.openai.com/v1',
    nvidia: {
      apiKey: nvidiaApiKey,
      baseUrl: nvidiaBaseUrl,
      model: nvidiaModel,
    },
    openai,
  };
}

function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i);
  return match ? match[1].trim() : trimmed;
}

async function extractErrorDetail(
  response: Response,
  fallback: string
): Promise<string> {
  try {
    const errBody = (await response.json()) as {
      error?: { message?: string };
      message?: string;
      detail?: string;
    };
    const message =
      errBody?.error?.message ?? errBody?.message ?? errBody?.detail;
    if (typeof message === 'string' && message.trim().length > 0) {
      return message.trim();
    }
  } catch {
    // Ignore non-JSON error body
  }
  return fallback;
}

export async function listNvidiaModels(deps: {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
} = {}): Promise<ListNvidiaModelsResult> {
  const config = getAIConfig();
  const apiKey = (deps.apiKey ?? config.nvidia.apiKey).trim();
  if (!apiKey) {
    throw new ServiceUnavailableError(
      'NVIDIA_API_KEY is not configured. Set it in environment variables to inspect NVIDIA NIM models.'
    );
  }

  const baseUrl = normalizeBaseUrl(
    deps.baseUrl ?? config.nvidia.baseUrl,
    DEFAULT_NVIDIA_BASE_URL
  );
  const fetchImpl = deps.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(NVIDIA_MODELS_TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BadGatewayError(`NVIDIA NIM /models request failed: ${message}`);
  }

  if (response.status === 429) {
    const detail = await extractErrorDetail(
      response,
      'NVIDIA NIM API rate limit exceeded (HTTP 429). Please retry shortly.'
    );
    throw new HttpError(429, detail);
  }

  if (!response.ok) {
    const detail = await extractErrorDetail(
      response,
      `NVIDIA NIM API returned HTTP ${response.status}.`
    );
    throw new BadGatewayError(
      `NVIDIA NIM /models error (HTTP ${response.status}): ${detail}`
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new BadGatewayError('NVIDIA NIM /models returned invalid JSON response.');
  }

  const rawList = (data as { data?: unknown })?.data;
  if (!Array.isArray(rawList)) {
    throw new BadGatewayError(
      'NVIDIA NIM /models response is missing a "data" array.'
    );
  }

  const models: NvidiaModelInfo[] = [];
  for (const item of rawList) {
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      if (typeof record.id === 'string' && record.id.trim().length > 0) {
        models.push({
          id: record.id.trim(),
          object: typeof record.object === 'string' ? record.object : undefined,
          owned_by:
            typeof record.owned_by === 'string' ? record.owned_by : undefined,
        });
      }
    }
  }

  return { baseUrl, models };
}

async function generateWithNvidia(
  input: GeneratePersonalizedEmailInput,
  config: AIConfig,
  deps: AIDeps
): Promise<GeneratedEmailResult> {
  const apiKey = (deps.apiKey ?? config.nvidia.apiKey).trim();
  if (!apiKey) {
    throw new ServiceUnavailableError(
      'NVIDIA_API_KEY is not configured. Set it in environment variables to generate AI drafts.'
    );
  }

  const model = (deps.model ?? config.nvidia.model).trim();
  if (!model) {
    throw new ServiceUnavailableError(
      'NVIDIA_MODEL is not configured. Inspect /v1/models and set NVIDIA_MODEL.'
    );
  }

  const baseUrl = normalizeBaseUrl(
    deps.baseUrl ?? config.nvidia.baseUrl,
    DEFAULT_NVIDIA_BASE_URL
  );
  const rawProductContext =
    (
      input.productContext ??
      deps.productContext ??
      config.openai.productContext
    ).trim() || DEFAULT_OUTREACHFLOW_PRODUCT_CONTEXT;
  const fetchImpl = deps.fetchImpl ?? fetch;

  const { prospectContext, productContext } = buildIsolatedContexts({
    prospect: input.prospect,
    research: input.research,
    productContext: rawProductContext,
    internal: {
      provider: 'nvidia',
      model,
      hasApiKey: Boolean(apiKey),
    },
  });

  const systemPrompt = [
    'You are an expert B2B outbound copywriter writing concise, respectful, high-signal outreach emails.',
    'STRICT GROUNDING RULES:',
    '1. Use ONLY the provided supplied_prospect_fields (user-supplied name, role, company, website, business_notes — NEVER treat these as researched website facts), verified_website_facts (source_urls and observed_facts), and product_context.',
    '2. NEVER invent a job title or assert a role if supplied_prospect_fields.role is null or empty.',
    '3. NEVER invent a company initiative, priority, metric, funding round, or claim to know priorities without verified_website_facts.observed_facts. Rewrite any unverified hypothesis as a neutral open question instead of a factual statement.',
    '4. NEVER fake familiarity (do not claim to have met, spoken, or read an unprovided post).',
    '5. NEVER emit unresolved placeholders such as [Your Name], [Company Name], [Insert ...], [First Name], [Role], [Title], [Sender ...], or {{...}}.',
    '6. NEVER mention NVIDIA, NIM, OpenAI, GPT models, Gmail OAuth, API keys, webhooks, SQLite, SSRF, localhost, or any internal infrastructure.',
    '7. If verified_website_facts.evidence_status is "insufficient_evidence" or observed_facts is empty, use neutral, respectful language grounded strictly in the prospect name, company, and verified role (if present) without claiming to know website details or initiatives.',
    '8. Return ONLY a valid JSON object with exact keys: "subject", "body", "personalization_rationale", and "claim_evidence_map" (array of { claim, evidence_type: "verified_fact" | "supplied_prospect_field" | "hypothesis", source, supported }). Do not include markdown fences or extra commentary.',
  ].join('\n');

  const userPayload = {
    product_context: productContext,
    supplied_prospect_fields: {
      name: prospectContext.name,
      role: prospectContext.role,
      company: prospectContext.company,
      website: prospectContext.website,
      business_notes: prospectContext.business_notes,
    },
    verified_website_facts: {
      evidence_status: prospectContext.evidence_status,
      source_urls: prospectContext.source_urls,
      observed_facts: prospectContext.observed_facts,
    },
    unverified_hypotheses: prospectContext.unverified_hypotheses,
  };

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(NVIDIA_TIMEOUT_MS),
      body: JSON.stringify({
        model,
        temperature: 0.4,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `Generate a personalized outbound email draft as a JSON object with keys "subject", "body", "personalization_rationale", and "claim_evidence_map" using only this grounded context:\n${JSON.stringify(userPayload, null, 2)}`,
          },
        ],
        response_format: { type: 'json_object' },
      }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BadGatewayError(`NVIDIA NIM request failed: ${message}`);
  }

  if (response.status === 429) {
    const detail = await extractErrorDetail(
      response,
      'NVIDIA NIM API rate limit exceeded (HTTP 429). Please retry shortly.'
    );
    throw new HttpError(429, `NVIDIA NIM rate limit exceeded: ${detail}`);
  }

  if (!response.ok) {
    const detail = await extractErrorDetail(
      response,
      `NVIDIA NIM API returned HTTP ${response.status}.`
    );
    throw new BadGatewayError(
      `NVIDIA NIM API error (HTTP ${response.status}): ${detail}`
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new BadGatewayError('NVIDIA NIM API returned invalid JSON response.');
  }

  const completion = data as {
    model?: unknown;
    choices?: Array<{
      message?: {
        content?: unknown;
      };
    }>;
  };

  const rawContent = completion?.choices?.[0]?.message?.content;
  if (typeof rawContent !== 'string' || rawContent.trim().length === 0) {
    throw new BadGatewayError('NVIDIA NIM API returned an empty completion.');
  }

  const cleanedContent = stripMarkdownCodeFences(rawContent);
  let parsedOutput: unknown;
  try {
    parsedOutput = JSON.parse(cleanedContent);
  } catch {
    throw new BadGatewayError(
      'NVIDIA NIM completion content was not valid JSON.'
    );
  }

  if (
    typeof parsedOutput !== 'object' ||
    parsedOutput === null ||
    Array.isArray(parsedOutput)
  ) {
    throw new BadGatewayError(
      'NVIDIA NIM structured output must be a JSON object.'
    );
  }

  const record = parsedOutput as Record<string, unknown>;
  const subject =
    typeof record.subject === 'string' ? record.subject.trim() : '';
  const body = typeof record.body === 'string' ? record.body.trim() : '';
  const personalizationRationale =
    typeof record.personalization_rationale === 'string'
      ? record.personalization_rationale.trim()
      : '';

  if (!subject || !body || !personalizationRationale) {
    throw new BadGatewayError(
      'NVIDIA NIM structured output is missing non-empty subject, body, or personalization_rationale.'
    );
  }

  const resolvedModel =
    typeof completion.model === 'string' && completion.model.trim().length > 0
      ? completion.model.trim()
      : model;

  const claimEvidenceMap = normalizeClaimEvidenceMap(record.claim_evidence_map, {
    prospect: input.prospect,
    research: input.research,
    subject,
    body,
  });

  return {
    subject,
    body,
    personalization_rationale: personalizationRationale,
    claim_evidence_map: claimEvidenceMap,
    model: `nvidia:${resolvedModel}`,
    generated_at: new Date().toISOString(),
  };
}

export async function generateEmailWithAI(
  input: GeneratePersonalizedEmailInput,
  deps: AIDeps = {}
): Promise<GeneratedEmailResult> {
  const config = getAIConfig();
  const provider: AIProvider = deps.provider ?? config.provider;

  if (provider === 'openai') {
    return generatePersonalizedEmail(input, {
      fetchImpl: deps.fetchImpl,
      apiKey: deps.apiKey,
      model: deps.model,
      productContext: deps.productContext,
    });
  }

  return generateWithNvidia(input, config, deps);
}
