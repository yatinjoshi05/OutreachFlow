export type ClaimEvidenceType =
  | 'verified_fact'
  | 'supplied_prospect_field'
  | 'hypothesis';

export interface ClaimEvidenceItem {
  claim: string;
  evidence_type: ClaimEvidenceType;
  source: string;
  supported: boolean;
}

export const DEFAULT_SAFE_PRODUCT_CONTEXT =
  'OutreachFlow helps B2B revenue teams research public company websites, draft grounded outreach messages, and enforce human review before any email is sent.';

const INTERNAL_NOTE_MARKER_PATTERNS: RegExp[] = [
  /\bnvidia\b/i,
  /\bnim\b/i,
  /\bopenai\b/i,
  /gpt-/i,
  /\boauth2?\b/i,
  /gmail\s+api/i,
  /api[\s_]?key/i,
  /\bsqlite\b/i,
  /\bssrf\b/i,
  /\bwebhook\b/i,
  /\bn8n\b/i,
  /\blocalhost\b/i,
  /127\.0\.0\.1/i,
  /testing\s+live/i,
  /\bdebug\b/i,
  /\[demo\b/i,
];

const PRODUCT_CONTEXT_FORBIDDEN_PATTERNS: RegExp[] = [
  /\bnvidia\b/i,
  /\bnim\b/i,
  /\bopenai\b/i,
  /gpt-/i,
  /\boauth2?\b/i,
  /gmail\s+api/i,
  /api[\s_]?key/i,
  /\bsqlite\b/i,
  /\bssrf\b/i,
  /\bwebhook\b/i,
  /\bn8n\b/i,
  /\blocalhost\b/i,
  /127\.0\.0\.1/i,
  /\bcrm\s+sync\b/i,
];

function containsAnyPattern(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

/**
 * Strips sentences/lines containing internal engineering, debug, provider, or demo markers
 * from prospect notes so they never leak into AI prompts or customer-facing emails.
 */
export function sanitizeBusinessNotes(notes: string): string {
  if (typeof notes !== 'string') {
    return '';
  }

  const trimmed = notes.trim();
  if (!trimmed) {
    return '';
  }

  const segments = trimmed
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  const safeSegments = segments.filter(
    (segment) => !containsAnyPattern(segment, INTERNAL_NOTE_MARKER_PATTERNS)
  );

  const joined = safeSegments.join(' ').trim();
  if (!joined || containsAnyPattern(joined, INTERNAL_NOTE_MARKER_PATTERNS)) {
    return '';
  }

  return joined;
}

export interface DemoCheckProspect {
  name?: string;
  email?: string;
  notes?: string;
}

export function isDemoProspect(prospect: DemoCheckProspect): boolean {
  const name = typeof prospect.name === 'string' ? prospect.name : '';
  const notes = typeof prospect.notes === 'string' ? prospect.notes : '';
  const email = typeof prospect.email === 'string' ? prospect.email.trim().toLowerCase() : '';

  if (/\[demo\b/i.test(name) || /\[demo\b/i.test(notes)) {
    return true;
  }

  if (email.endsWith('@example.com')) {
    return true;
  }

  return false;
}

export interface ContextProspectInput {
  name: string;
  email?: string;
  company: string;
  role?: string | null;
  website?: string;
  notes?: string;
}

export interface ContextResearchInput {
  observed_facts?: string[];
  inferred_signals?: string[];
  source_urls?: string[];
  evidence_status?: string;
}

export interface InternalContextInput {
  provider?: string | null;
  model?: string | null;
  hasApiKey?: boolean;
}

export interface ProspectContext {
  name: string;
  role: string | null;
  company: string;
  website: string;
  source_urls: string[];
  observed_facts: string[];
  evidence_status: string;
  business_notes: string;
  unverified_hypotheses: string[];
}

export interface InternalContext {
  provider: string | null;
  model: string | null;
  hasApiKey: boolean;
  rawNotes: string;
}

export interface IsolatedContexts {
  prospectContext: ProspectContext;
  productContext: string;
  internalContext: InternalContext;
}

export function sanitizeProductContext(rawProductContext?: string): string {
  const trimmed = typeof rawProductContext === 'string' ? rawProductContext.trim() : '';
  if (!trimmed || containsAnyPattern(trimmed, PRODUCT_CONTEXT_FORBIDDEN_PATTERNS)) {
    return DEFAULT_SAFE_PRODUCT_CONTEXT;
  }
  return trimmed;
}

export function buildIsolatedContexts(input: {
  prospect: ContextProspectInput;
  research?: ContextResearchInput | null;
  productContext?: string;
  internal?: InternalContextInput;
}): IsolatedContexts {
  const rawRole = typeof input.prospect.role === 'string' ? input.prospect.role.trim() : '';
  const observedFacts = Array.isArray(input.research?.observed_facts)
    ? input.research.observed_facts.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const sourceUrls = Array.isArray(input.research?.source_urls)
    ? input.research.source_urls.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const unverifiedHypotheses = Array.isArray(input.research?.inferred_signals)
    ? input.research.inferred_signals.map((item) => String(item).trim()).filter(Boolean)
    : [];

  const evidenceStatus =
    input.research?.evidence_status?.trim() ||
    (observedFacts.length > 0 ? 'sufficient' : 'insufficient_evidence');

  const rawNotes = typeof input.prospect.notes === 'string' ? input.prospect.notes : '';

  const prospectContext: ProspectContext = {
    name: input.prospect.name.trim(),
    role: rawRole.length > 0 ? rawRole : null,
    company: typeof input.prospect.company === 'string' ? input.prospect.company.trim() : '',
    website: typeof input.prospect.website === 'string' ? input.prospect.website.trim() : '',
    source_urls: sourceUrls,
    observed_facts: observedFacts,
    evidence_status: evidenceStatus,
    business_notes: sanitizeBusinessNotes(rawNotes),
    unverified_hypotheses: unverifiedHypotheses,
  };

  const productContext = sanitizeProductContext(input.productContext);

  const internalContext: InternalContext = {
    provider: input.internal?.provider ?? null,
    model: input.internal?.model ?? null,
    hasApiKey: Boolean(input.internal?.hasApiKey),
    rawNotes,
  };

  return {
    prospectContext,
    productContext,
    internalContext,
  };
}
