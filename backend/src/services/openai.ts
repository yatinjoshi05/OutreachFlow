import {
  BadGatewayError,
  HttpError,
  ServiceUnavailableError,
} from '../errors.ts';
import {
  buildIsolatedContexts,
  DEFAULT_SAFE_PRODUCT_CONTEXT,
  type ClaimEvidenceItem,
  type ClaimEvidenceType,
} from './context.ts';
import { buildClaimEvidenceMap } from './validator.ts';

export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export const DEFAULT_OUTREACHFLOW_PRODUCT_CONTEXT = DEFAULT_SAFE_PRODUCT_CONTEXT;

export interface OpenAIConfig {
  apiKey: string;
  model: string;
  productContext: string;
}

export function getOpenAIConfig(): OpenAIConfig {
  return {
    apiKey: process.env.OPENAI_API_KEY?.trim() ?? '',
    model: process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    productContext:
      process.env.OUTREACHFLOW_PRODUCT_CONTEXT?.trim() ||
      DEFAULT_OUTREACHFLOW_PRODUCT_CONTEXT,
  };
}

export interface OpenAIDeps {
  fetchImpl?: typeof fetch;
  apiKey?: string;
  model?: string;
  productContext?: string;
}

export interface GeneratePersonalizedEmailInput {
  prospect: {
    name: string;
    email?: string;
    company: string;
    role: string;
    website?: string;
    notes?: string;
  };
  research: {
    observed_facts?: string[];
    inferred_signals?: string[];
    source_urls?: string[];
    evidence_status?: string;
  };
  productContext?: string;
}

export interface GeneratedEmailResult {
  subject: string;
  body: string;
  personalization_rationale: string;
  claim_evidence_map: ClaimEvidenceItem[];
  model: string;
  generated_at: string;
}

const VALID_EVIDENCE_TYPES = new Set<ClaimEvidenceType>([
  'verified_fact',
  'supplied_prospect_field',
  'hypothesis',
]);

export function normalizeClaimEvidenceMap(
  raw: unknown,
  fallbackInput: {
    prospect: GeneratePersonalizedEmailInput['prospect'];
    research: GeneratePersonalizedEmailInput['research'];
    subject: string;
    body: string;
  }
): ClaimEvidenceItem[] {
  if (Array.isArray(raw) && raw.length > 0) {
    const normalized: ClaimEvidenceItem[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const claim = typeof rec.claim === 'string' ? rec.claim.trim() : '';
      const evidenceType =
        typeof rec.evidence_type === 'string' &&
        VALID_EVIDENCE_TYPES.has(rec.evidence_type as ClaimEvidenceType)
          ? (rec.evidence_type as ClaimEvidenceType)
          : null;
      const source = typeof rec.source === 'string' ? rec.source.trim() : '';
      const supported =
        typeof rec.supported === 'boolean' ? rec.supported : Boolean(source);
      if (claim && evidenceType) {
        normalized.push({
          claim,
          evidence_type: evidenceType,
          source,
          supported,
        });
      }
    }
    if (normalized.length > 0) {
      return normalized;
    }
  }
  return buildClaimEvidenceMap(fallbackInput);
}

const OPENAI_CHAT_COMPLETIONS_URL = 'https://api.openai.com/v1/chat/completions';
const OPENAI_TIMEOUT_MS = 15000;

export async function generatePersonalizedEmail(
  input: GeneratePersonalizedEmailInput,
  deps: OpenAIDeps = {}
): Promise<GeneratedEmailResult> {
  const config = getOpenAIConfig();
  const apiKey = (deps.apiKey ?? config.apiKey).trim();

  if (!apiKey) {
    throw new ServiceUnavailableError(
      'OPENAI_API_KEY is not configured. Set it in Windows User environment variables to generate AI drafts.'
    );
  }

  const model = (deps.model ?? config.model).trim() || DEFAULT_OPENAI_MODEL;
  const rawProductContext =
    (input.productContext ?? deps.productContext ?? config.productContext).trim() ||
    DEFAULT_OUTREACHFLOW_PRODUCT_CONTEXT;
  const fetchImpl = deps.fetchImpl ?? fetch;

  const { prospectContext, productContext } = buildIsolatedContexts({
    prospect: input.prospect,
    research: input.research,
    productContext: rawProductContext,
    internal: {
      provider: 'openai',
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
    '8. Return valid JSON matching the required schema with non-empty "subject", "body", "personalization_rationale", and "claim_evidence_map" (array of { claim, evidence_type: "verified_fact" | "supplied_prospect_field" | "hypothesis", source, supported }).',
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
    response = await fetchImpl(OPENAI_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
      body: JSON.stringify({
        model,
        temperature: 0.4,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `Generate a personalized outbound email draft as JSON using only this grounded context:\n${JSON.stringify(userPayload, null, 2)}`,
          },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'personalized_email_draft',
            strict: true,
            schema: {
              type: 'object',
              additionalProperties: false,
              required: ['subject', 'body', 'personalization_rationale', 'claim_evidence_map'],
              properties: {
                subject: { type: 'string' },
                body: { type: 'string' },
                personalization_rationale: { type: 'string' },
                claim_evidence_map: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['claim', 'evidence_type', 'source', 'supported'],
                    properties: {
                      claim: { type: 'string' },
                      evidence_type: {
                        type: 'string',
                        enum: ['verified_fact', 'supplied_prospect_field', 'hypothesis'],
                      },
                      source: { type: 'string' },
                      supported: { type: 'boolean' },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BadGatewayError(`OpenAI request failed: ${message}`);
  }

  if (response.status === 429) {
    let detail = 'OpenAI API rate limit exceeded (HTTP 429). Please retry shortly.';
    try {
      const errBody = (await response.json()) as { error?: { message?: string } };
      if (errBody?.error?.message) {
        detail = `OpenAI rate limit exceeded: ${errBody.error.message}`;
      }
    } catch {
      // Keep default 429 message
    }
    throw new HttpError(429, detail);
  }

  if (!response.ok) {
    let detail = `OpenAI API returned HTTP ${response.status}.`;
    try {
      const errBody = (await response.json()) as { error?: { message?: string } };
      if (errBody?.error?.message) {
        detail = `OpenAI API error (HTTP ${response.status}): ${errBody.error.message}`;
      }
    } catch {
      // Keep default error message
    }
    throw new BadGatewayError(detail);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new BadGatewayError('OpenAI API returned invalid JSON response.');
  }

  const completion = data as {
    model?: unknown;
    choices?: Array<{
      message?: {
        content?: unknown;
      };
    }>;
  };

  const content = completion?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new BadGatewayError('OpenAI API returned an empty completion.');
  }

  let parsedOutput: unknown;
  try {
    parsedOutput = JSON.parse(content);
  } catch {
    throw new BadGatewayError('OpenAI completion content was not valid JSON.');
  }

  if (
    typeof parsedOutput !== 'object' ||
    parsedOutput === null ||
    Array.isArray(parsedOutput)
  ) {
    throw new BadGatewayError('OpenAI structured output must be a JSON object.');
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
      'OpenAI structured output is missing non-empty subject, body, or personalization_rationale.'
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
    model: resolvedModel,
    generated_at: new Date().toISOString(),
  };
}
