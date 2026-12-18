import {
  isDemoProspect,
  sanitizeBusinessNotes,
  type ClaimEvidenceItem,
} from './context.ts';

export type { ClaimEvidenceItem };

export interface ValidateDraftProspectInput {
  name?: string;
  email?: string;
  company?: string;
  role?: string | null;
  website?: string;
  notes?: string;
}

export interface ValidateDraftResearchInput {
  observed_facts?: string[];
  source_urls?: string[];
  evidence_status?: string;
  researched_at?: string;
}

export interface ValidateDraftQualityInput {
  prospect: ValidateDraftProspectInput;
  research?: ValidateDraftResearchInput | null;
  subject: string;
  body: string;
  claim_evidence_map?: ClaimEvidenceItem[];
}

export interface DraftQualityValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  mode: 'demo' | 'real';
  claim_evidence_map: ClaimEvidenceItem[];
}

interface PatternRule {
  label: string;
  pattern: RegExp;
}

const INTERNAL_LEAK_RULES: PatternRule[] = [
  { label: 'nvidia', pattern: /\bnvidia\b/i },
  { label: 'nim', pattern: /\bnim\b/i },
  { label: 'openai', pattern: /\bopenai\b/i },
  { label: 'gpt-4', pattern: /\bgpt-4[a-z0-9-]*\b/i },
  { label: 'gmail oauth', pattern: /gmail\s+oauth/i },
  { label: 'oauth2', pattern: /\boauth2\b/i },
  { label: 'api key', pattern: /api[\s_]?key/i },
  { label: 'sqlite', pattern: /\bsqlite\b/i },
  { label: 'ssrf', pattern: /\bssrf\b/i },
  { label: 'webhook', pattern: /\bwebhook\b/i },
  { label: 'localhost', pattern: /\blocalhost\b/i },
  { label: '127.0.0.1', pattern: /127\.0\.0\.1/i },
  { label: 'testing live', pattern: /testing\s+live/i },
  { label: 'n8n_webhook', pattern: /\bn8n_webhook\b/i },
];

const PLACEHOLDER_RULES: PatternRule[] = [
  { label: 'example domain', pattern: /\bexample\s+domain\b/i },
  { label: 'example.com', pattern: /\bexample\.com\b/i },
  { label: 'example corp', pattern: /\bexample\s+corp\b/i },
  { label: 'test co', pattern: /\btest\s+co\b/i },
  { label: 'acme corp', pattern: /\bacme\s+corp\b/i },
  { label: '[demo]', pattern: /\[demo\]/i },
];

const INVENTED_ROLE_RULES: PatternRule[] = [
  { label: 'your role as', pattern: /\byour role as\b/i },
  {
    label: 'as a <title>',
    pattern: /\bas a\s+(?!quick\b|brief\b|short\b|follow-up\b|followup\b|courtesy\b|reminder\b)/i,
  },
  {
    label: 'as the <title>',
    pattern: /\bas the\s+(?!only\b|first\b|best\b|next\b)/i,
  },
  { label: 'gtm lead', pattern: /\bgtm\s+lead\b/i },
  { label: 'vp of', pattern: /\bvp\s+of\b/i },
  { label: 'director of', pattern: /\bdirector\s+of\b/i },
  { label: 'head of', pattern: /\bhead\s+of\b/i },
  { label: 'ceo', pattern: /\bceo\b/i },
  { label: 'cto', pattern: /\bcto\b/i },
  { label: 'coo', pattern: /\bcoo\b/i },
];

const UNSUPPORTED_CLAIM_RULES: PatternRule[] = [
  { label: 'given your focus', pattern: /\bgiven your focus\b/i },
  { label: 'your recent initiative', pattern: /\byour recent initiative\b/i },
  { label: 'we noticed your team is', pattern: /\bwe noticed your team is\b/i },
  {
    label: 'based on your recent announcement',
    pattern: /\bbased on your recent announcement\b/i,
  },
  { label: 'given your priority', pattern: /\bgiven your priority\b/i },
];

const UNRESOLVED_PLACEHOLDER_RULES: PatternRule[] = [
  { label: '[Your Name]', pattern: /\[your\s+name\]/i },
  { label: '[Company Name]', pattern: /\[company\s+name\]/i },
  { label: '[Insert', pattern: /\[insert\b/i },
  { label: '[First Name]', pattern: /\[first\s+name\]/i },
  { label: '[Role]', pattern: /\[role\]/i },
  { label: '[Title]', pattern: /\[title\]/i },
  { label: '[Sender', pattern: /\[sender\b/i },
  { label: '{{', pattern: /\{\{/ },
  { label: '}}', pattern: /\}\}/ },
  { label: '<Insert', pattern: /<insert\b/i },
];

const UNSUPPORTED_FACT_ASSERTION_RULES: PatternRule[] = [
  { label: 'funding/series claim', pattern: /\b(?:recently\s+raised|series\s+[a-d]|funding\s+round)\b/i },
  { label: 'expansion claim', pattern: /\b(?:expanding\s+into|opened\s+(?:a\s+)?new\s+office)\b/i },
  { label: 'launch/announcement claim', pattern: /\b(?:recently\s+(?:launched|announced)|new\s+product\s+launch)\b/i },
  { label: 'hiring/headcount claim', pattern: /\b(?:hiring\s+spree|doubled\s+(?:your\s+)?headcount|growing\s+by\s+\d+%)\b/i },
  { label: 'unverified observation claim', pattern: /\b(?:we\s+noticed\s+your\s+team|saw\s+that\s+your\s+team)\b/i },
];

const STOPWORDS = new Set([
  'that', 'this', 'with', 'from', 'your', 'their', 'about', 'have', 'been',
  'will', 'would', 'could', 'should', 'what', 'when', 'where', 'which',
  'there', 'these', 'those', 'into', 'more', 'than', 'also', 'just', 'like',
  'only', 'some', 'such', 'very', 'well', 'team', 'teams', 'company',
  'wanted', 'reach', 'reaching', 'quick', 'note', 'share', 'idea', 'hello',
  'outreachflow', 'connect', 'introduce', 'email', 'message', 'help', 'helps',
]);

const DOMAIN_TOKEN_REGEX = /\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|io|ai|co|org|net|dev|app|tech))\b/gi;

function extractHostname(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withScheme).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function collectAllowedDomains(
  prospect: ValidateDraftProspectInput,
  research?: ValidateDraftResearchInput | null
): Set<string> {
  const allowed = new Set<string>([
    'outreachflow.com',
    'outreachflow.io',
    'outreachflow.ai',
  ]);

  if (typeof prospect.email === 'string' && prospect.email.includes('@')) {
    const emailDomain = prospect.email.split('@')[1]?.trim().toLowerCase().replace(/^www\./, '');
    if (emailDomain) {
      allowed.add(emailDomain);
    }
  }

  if (typeof prospect.website === 'string') {
    const host = extractHostname(prospect.website);
    if (host) {
      allowed.add(host);
    }
  }

  if (Array.isArray(research?.source_urls)) {
    for (const url of research.source_urls) {
      const host = extractHostname(String(url));
      if (host) {
        allowed.add(host);
      }
    }
  }

  return allowed;
}

function isDomainAllowed(domain: string, allowed: Set<string>): boolean {
  const normalized = domain.toLowerCase().replace(/^www\./, '');
  if (allowed.has(normalized)) {
    return true;
  }
  for (const item of allowed) {
    if (normalized.endsWith(`.${item}`) || item.endsWith(`.${normalized}`)) {
      return true;
    }
  }
  return false;
}

function tokenizeMeaningful(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
  return new Set(tokens);
}

function parseObservedFact(rawFact: string, fallbackUrls: string[]): {
  text: string;
  sourceUrl: string;
  tokens: Set<string>;
} {
  const match = rawFact.match(/^\[source:\s*(https?:\/\/[^\]]+)\]\s*(.*)$/i);
  const sourceUrl = match ? match[1].trim() : (fallbackUrls[0] ?? '');
  const text = match ? match[2].trim() : rawFact.trim();
  return {
    text,
    sourceUrl,
    tokens: tokenizeMeaningful(text),
  };
}

function isNeutralOpenQuestion(sentence: string): boolean {
  const trimmed = sentence.trim();
  if (trimmed.endsWith('?')) {
    return true;
  }
  return /\b(?:see\s+if|wondering\s+if|curious\s+if|curious\s+whether|on\s+your\s+radar|open\s+to|worth\s+a\s+quick)\b/i.test(
    trimmed
  );
}

function splitClaimSentences(body: string, subject: string): string[] {
  const rawSegments = body
    .split(/\r?\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const filtered = rawSegments.filter((seg) => {
    if (/^(?:hi|hello|hey|dear)\b[^.!?]*,?$/i.test(seg)) return false;
    if (/^(?:best|thanks|thank you|regards|sincerely|cheers),?$/i.test(seg)) return false;
    if (/^outreachflow$/i.test(seg)) return false;
    if (seg.length < 12) return false;
    return true;
  });

  if (filtered.length === 0 && subject.trim()) {
    return [subject.trim()];
  }
  return filtered;
}

export function buildClaimEvidenceMap(input: {
  prospect: ValidateDraftProspectInput;
  research?: ValidateDraftResearchInput | null;
  subject: string;
  body: string;
}): ClaimEvidenceItem[] {
  const sentences = splitClaimSentences(input.body ?? '', input.subject ?? '');
  const sourceUrls = Array.isArray(input.research?.source_urls)
    ? input.research.source_urls.map((u) => String(u).trim()).filter(Boolean)
    : [];
  const rawFacts = Array.isArray(input.research?.observed_facts)
    ? input.research.observed_facts.map((f) => String(f).trim()).filter(Boolean)
    : [];
  const parsedFacts = rawFacts.map((f) => parseObservedFact(f, sourceUrls));

  const companyLower = (input.prospect.company ?? '').trim().toLowerCase();
  const companyTokens = tokenizeMeaningful(companyLower);
  const nameTokens = tokenizeMeaningful(input.prospect.name ?? '');
  const roleLower = (input.prospect.role ?? '').trim().toLowerCase();
  const safeNotes = sanitizeBusinessNotes(input.prospect.notes ?? '');
  const noteTokens = tokenizeMeaningful(safeNotes);

  const items: ClaimEvidenceItem[] = [];

  for (const sentence of sentences) {
    const sentenceLower = sentence.toLowerCase();
    const sentenceTokens = tokenizeMeaningful(sentence);

    // 1. Check if grounded in verified_fact (observed_facts + source_urls)
    let bestFactMatch: { sourceUrl: string; overlap: number } | null = null;
    for (const fact of parsedFacts) {
      let overlap = 0;
      let nonCompanyOverlap = 0;
      for (const tok of sentenceTokens) {
        if (fact.tokens.has(tok)) {
          overlap++;
          if (!companyTokens.has(tok)) {
            nonCompanyOverlap++;
          }
        }
      }
      if (nonCompanyOverlap >= 2 || (nonCompanyOverlap >= 1 && overlap >= 2)) {
        if (!bestFactMatch || overlap > bestFactMatch.overlap) {
          bestFactMatch = { sourceUrl: fact.sourceUrl, overlap };
        }
      }
    }

    if (bestFactMatch) {
      items.push({
        claim: sentence,
        evidence_type: 'verified_fact',
        source: bestFactMatch.sourceUrl,
        supported: Boolean(bestFactMatch.sourceUrl),
      });
      continue;
    }

    // 2. Check for unverified factual assertion markers
    const hasUnsupportedFactAssertion =
      UNSUPPORTED_CLAIM_RULES.some((r) => r.pattern.test(sentence)) ||
      UNSUPPORTED_FACT_ASSERTION_RULES.some((r) => r.pattern.test(sentence));

    if (hasUnsupportedFactAssertion) {
      items.push({
        claim: sentence,
        evidence_type: 'hypothesis',
        source: 'unverified_claim',
        supported: false,
      });
      continue;
    }

    // 3. Neutral open question -> hypothesis (supported)
    if (isNeutralOpenQuestion(sentence)) {
      items.push({
        claim: sentence,
        evidence_type: 'hypothesis',
        source: 'neutral_open_question',
        supported: true,
      });
      continue;
    }

    // 4. Supplied prospect fields (name, company, role, website, sanitized notes)
    const matchedFields: string[] = [];
    if (companyLower && sentenceLower.includes(companyLower)) {
      matchedFields.push('prospect.company');
    }
    if (roleLower && sentenceLower.includes(roleLower)) {
      matchedFields.push('prospect.role');
    }
    if (
      Array.from(nameTokens).some((t) => sentenceTokens.has(t))
    ) {
      matchedFields.push('prospect.name');
    }
    if (
      safeNotes &&
      Array.from(noteTokens).some((t) => sentenceTokens.has(t))
    ) {
      matchedFields.push('prospect.business_notes');
    }

    if (matchedFields.length > 0 || /\boutreachflow\b/i.test(sentence)) {
      items.push({
        claim: sentence,
        evidence_type: 'supplied_prospect_field',
        source: matchedFields.length > 0 ? matchedFields.join(', ') : 'product_context',
        supported: true,
      });
      continue;
    }

    // 5. Fallback: neutral framing vs unsupported factual claim
    items.push({
      claim: sentence,
      evidence_type: 'hypothesis',
      source: 'neutral_framing',
      supported: true,
    });
  }

  return items;
}

function isSourceUrlValid(
  source: string,
  allowedSourceUrls: string[]
): boolean {
  const trimmed = source.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return false;
  }
  if (allowedSourceUrls.length === 0) {
    return false;
  }
  const sourceHost = extractHostname(trimmed);
  if (!sourceHost) {
    return false;
  }
  return allowedSourceUrls.some((u) => {
    const allowedHost = extractHostname(u);
    return u.trim() === trimmed || (allowedHost !== null && allowedHost === sourceHost);
  });
}

export function validateDraftQuality(
  input: ValidateDraftQualityInput
): DraftQualityValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const mode: 'demo' | 'real' = isDemoProspect(input.prospect) ? 'demo' : 'real';
  const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  const combinedText = `${subject}\n${body}`;

  // 1. Non-empty subject and body
  if (!subject) {
    errors.push('Draft subject cannot be empty.');
  }
  if (!body) {
    errors.push('Draft body cannot be empty.');
  }

  // 2. Internal leak check (always enforced in both demo and real modes)
  const leakedMarkers = INTERNAL_LEAK_RULES.filter((rule) =>
    rule.pattern.test(combinedText)
  ).map((rule) => rule.label);
  if (leakedMarkers.length > 0) {
    errors.push(
      `Draft contains internal engineering/infrastructure terms: ${leakedMarkers.join(', ')}.`
    );
  }

  // 2b. Unresolved template placeholder check (always enforced)
  const unresolvedHits = UNRESOLVED_PLACEHOLDER_RULES.filter((rule) =>
    rule.pattern.test(combinedText)
  ).map((rule) => rule.label);
  if (unresolvedHits.length > 0) {
    errors.push(
      `Draft contains unresolved template placeholder(s): ${unresolvedHits.join(', ')}.`
    );
  }

  // 3. Placeholder check in real-outreach mode
  if (mode === 'real') {
    const companyText =
      typeof input.prospect.company === 'string' ? input.prospect.company : '';
    const realCheckText = `${combinedText}\n${companyText}`;
    const placeholderHits = PLACEHOLDER_RULES.filter((rule) =>
      rule.pattern.test(realCheckText)
    ).map((rule) => rule.label);
    if (placeholderHits.length > 0) {
      errors.push(
        `Draft or prospect company contains placeholder/demo text in real-outreach mode: ${placeholderHits.join(', ')}.`
      );
    }
  }

  // 4. Invented role check when prospect.role is empty
  const hasRole =
    typeof input.prospect.role === 'string' && input.prospect.role.trim().length > 0;
  if (!hasRole) {
    const inventedRoleHits = INVENTED_ROLE_RULES.filter((rule) =>
      rule.pattern.test(combinedText)
    ).map((rule) => rule.label);
    if (inventedRoleHits.length > 0) {
      errors.push(
        `Draft asserts an unverified job title while prospect role is missing: ${inventedRoleHits.join(', ')}.`
      );
    }
  }

  // 5. Unsupported claim check when insufficient_evidence or observed_facts is empty
  const observedFactsCount = input.research?.observed_facts?.length ?? 0;
  const isInsufficientEvidence =
    input.research?.evidence_status === 'insufficient_evidence' ||
    observedFactsCount === 0;
  if (isInsufficientEvidence) {
    const unsupportedHits = UNSUPPORTED_CLAIM_RULES.filter((rule) =>
      rule.pattern.test(combinedText)
    ).map((rule) => rule.label);
    if (unsupportedHits.length > 0) {
      errors.push(
        `Draft makes unverified company initiative claims with insufficient research evidence: ${unsupportedHits.join(', ')}.`
      );
    }
  }

  // 6. Identity / company consistency check
  if (mode === 'real' && /\[demo\b/i.test(combinedText)) {
    errors.push('Draft contains [DEMO] marker in real-outreach mode.');
  }

  const company =
    typeof input.prospect.company === 'string' ? input.prospect.company.trim() : '';
  if (company) {
    const allowedDomains = collectAllowedDomains(input.prospect, input.research);
    const mentionedDomains = new Set<string>();
    let match: RegExpExecArray | null;
    const domainRegex = new RegExp(DOMAIN_TOKEN_REGEX.source, 'gi');
    while ((match = domainRegex.exec(combinedText)) !== null) {
      const candidate = match[1].toLowerCase();
      if (!isDomainAllowed(candidate, allowedDomains)) {
        mentionedDomains.add(candidate);
      }
    }
    if (mentionedDomains.size > 0) {
      errors.push(
        `Draft body mentions unverified external domain(s) inconsistent with prospect company "${company}": ${Array.from(mentionedDomains).join(', ')}.`
      );
    }

    // Check conflicting source_urls vs prospect.website
    const websiteHost =
      typeof input.prospect.website === 'string'
        ? extractHostname(input.prospect.website)
        : null;
    if (websiteHost && Array.isArray(input.research?.source_urls)) {
      for (const srcUrl of input.research.source_urls) {
        const srcHost = extractHostname(String(srcUrl));
        if (
          srcHost &&
          srcHost !== websiteHost &&
          !srcHost.endsWith(`.${websiteHost}`) &&
          !websiteHost.endsWith(`.${srcHost}`)
        ) {
          warnings.push(
            `Conflicting evidence: research source domain "${srcHost}" differs from prospect website "${websiteHost}".`
          );
          break;
        }
      }
    }
  }

  // 7. Outdated source & copyright year warnings
  if (input.research?.researched_at) {
    const researchedDate = new Date(input.research.researched_at);
    if (!Number.isNaN(researchedDate.getTime())) {
      const ageDays = Math.floor(
        (Date.now() - researchedDate.getTime()) / (24 * 60 * 60 * 1000)
      );
      if (ageDays > 30) {
        warnings.push(
          `Outdated research source: researched ${ageDays} days ago (>30 days). Consider refreshing website research.`
        );
      }
    }
  }

  const currentYear = new Date().getFullYear();
  const copyrightSourceText = [
    ...(input.research?.observed_facts ?? []),
    combinedText,
  ].join('\n');
  const copyrightMatch = copyrightSourceText.match(/(?:©|copyright)\s*(20\d{2})\b/i);
  if (copyrightMatch) {
    const year = Number(copyrightMatch[1]);
    if (Number.isFinite(year) && year < currentYear - 1) {
      warnings.push(
        `Outdated copyright year (${year}) detected in research source or draft.`
      );
    }
  }

  // 8. Compute & verify claim_evidence_map
  const allowedSourceUrls = Array.isArray(input.research?.source_urls)
    ? input.research.source_urls.map((u) => String(u).trim()).filter(Boolean)
    : [];

  let claimEvidenceMap: ClaimEvidenceItem[];
  if (Array.isArray(input.claim_evidence_map) && input.claim_evidence_map.length > 0) {
    claimEvidenceMap = input.claim_evidence_map.map((item) => {
      if (item.evidence_type === 'verified_fact') {
        const validSrc = isSourceUrlValid(item.source ?? '', allowedSourceUrls);
        return {
          ...item,
          supported: Boolean(item.supported && validSrc),
        };
      }
      return { ...item };
    });
  } else {
    claimEvidenceMap = buildClaimEvidenceMap({
      prospect: input.prospect,
      research: input.research,
      subject,
      body,
    });
  }

  const unsupportedMapItems = claimEvidenceMap.filter((item) => !item.supported);
  if (unsupportedMapItems.length > 0 && errors.length === 0) {
    errors.push(
      `Draft contains unsupported factual claim(s): ${unsupportedMapItems
        .map((c) => `"${c.claim}"`)
        .join(', ')}.`
    );
  } else if (
    unsupportedMapItems.some((item) => item.evidence_type === 'verified_fact')
  ) {
    errors.push(
      'One or more verified_fact claims are missing a valid source_url from research.'
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    mode,
    claim_evidence_map: claimEvidenceMap,
  };
}
