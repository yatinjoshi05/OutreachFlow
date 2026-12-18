import dns from 'node:dns';
import net from 'node:net';
import { sanitizeBusinessNotes } from './context.ts';

export interface ResearchContext {
  name: string;
  company: string;
  role: string;
  notes: string;
}

export interface LookupAddress {
  address: string;
  family?: number;
}

export type LookupImpl = (
  hostname: string,
  options?: { all: true }
) => Promise<LookupAddress[] | LookupAddress>;

export interface ResearchDeps {
  fetchImpl?: typeof fetch;
  lookupImpl?: LookupImpl;
}

export type EvidenceStatus = 'sufficient' | 'insufficient_evidence';

export interface ResearchWebsiteResult {
  summary: string;
  pain_points: string[];
  talking_points: string[];
  source_urls: string[];
  observed_facts: string[];
  inferred_signals: string[];
  evidence_status: EvidenceStatus;
  source: string;
  researched_at: string;
}

const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 8000;
const MAX_BODY_BYTES = 262144; // 256 KB
const SUBPAGE_TIMEOUT_MS = 4000;
const SUBPAGE_MAX_BYTES = 131072; // 128 KB
const MAX_SUBPAGES = 2;
const MIN_EXTRACTED_TEXT_CHARS = 40;
const SUBPAGE_PATH_PATTERN = /^\/(about|company|product|platform|solutions|customers|pricing)([/-]|$)/i;

const defaultLookup: LookupImpl = async (hostname) => {
  return dns.promises.lookup(hostname, { all: true });
};

function stripIpv6BracketsAndZone(host: string): string {
  let clean = host.trim().toLowerCase();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  const zoneIdx = clean.indexOf('%');
  if (zoneIdx !== -1) {
    clean = clean.slice(0, zoneIdx);
  }
  return clean;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const n = Number(part);
    if (n < 0 || n > 255) {
      return null;
    }
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isBlockedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) {
    return true;
  }
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  return false;
}

function expandIpv6Hextets(ip: string): number[] | null {
  let normalized = stripIpv6BracketsAndZone(ip);
  // Handle embedded IPv4 suffix (e.g., ::ffff:127.0.0.1)
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes('.')) {
    const ipv4Part = normalized.slice(lastColon + 1);
    const octets = parseIpv4Octets(ipv4Part);
    if (!octets) {
      return null;
    }
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) {
    return null;
  }

  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];

  const totalExplicit = left.length + right.length;
  if (halves.length === 1 && totalExplicit !== 8) {
    return null;
  }
  if (halves.length === 2 && totalExplicit >= 8) {
    return null;
  }

  const missingZeros = halves.length === 2 ? 8 - totalExplicit : 0;
  const fullParts = [...left, ...Array<string>(missingZeros).fill('0'), ...right];
  if (fullParts.length !== 8) {
    return null;
  }

  const hextets: number[] = [];
  for (const part of fullParts) {
    if (!/^[0-9a-f]{1,4}$/i.test(part)) {
      return null;
    }
    hextets.push(parseInt(part, 16));
  }
  return hextets;
}

function isBlockedIpv6(ip: string): boolean {
  const hextets = expandIpv6Hextets(ip);
  if (!hextets) {
    return true;
  }

  const isAllZero = hextets.every((h) => h === 0);
  if (isAllZero) return true; // ::

  const isLoopback =
    hextets.slice(0, 7).every((h) => h === 0) && hextets[7] === 1;
  if (isLoopback) return true; // ::1

  // IPv4-mapped IPv6 ::ffff:0:0/96
  const isIpv4Mapped =
    hextets.slice(0, 5).every((h) => h === 0) && hextets[5] === 0xffff;
  if (isIpv4Mapped) {
    const a = (hextets[6] >> 8) & 0xff;
    const b = hextets[6] & 0xff;
    const c = (hextets[7] >> 8) & 0xff;
    const d = hextets[7] & 0xff;
    return isBlockedIpv4(`${a}.${b}.${c}.${d}`);
  }

  if ((hextets[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 (unique local)
  if ((hextets[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((hextets[0] & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)

  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const clean = stripIpv6BracketsAndZone(ip);
  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) {
    return isBlockedIpv4(clean);
  }
  if (ipVersion === 6) {
    return isBlockedIpv6(clean);
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const clean = stripIpv6BracketsAndZone(hostname).replace(/\.+$/, '');
  if (!clean) {
    return true;
  }
  if (clean === 'localhost' || clean.endsWith('.localhost')) {
    return true;
  }
  if (net.isIP(clean) !== 0) {
    return isBlockedIpAddress(clean);
  }
  return false;
}

async function assertSafePublicUrl(
  rawUrl: string,
  lookupImpl: LookupImpl
): Promise<{ ok: true; url: URL } | { ok: false; reason: string; attemptedUrl?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Invalid website URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: `Blocked unsupported URL protocol "${parsed.protocol}". Only http: and https: are allowed.`,
      attemptedUrl: parsed.toString(),
    };
  }

  const cleanHost = stripIpv6BracketsAndZone(parsed.hostname);
  if (isBlockedHostname(parsed.hostname)) {
    return {
      ok: false,
      reason: `Blocked private or reserved host "${parsed.hostname}" (SSRF protection).`,
      attemptedUrl: parsed.toString(),
    };
  }

  if (net.isIP(cleanHost) === 0) {
    let records: LookupAddress[];
    try {
      const resolved = await lookupImpl(cleanHost, { all: true });
      records = Array.isArray(resolved) ? resolved : [resolved];
    } catch {
      return {
        ok: false,
        reason: `DNS resolution failed for "${parsed.hostname}".`,
        attemptedUrl: parsed.toString(),
      };
    }

    if (records.length === 0) {
      return {
        ok: false,
        reason: `DNS resolution returned no addresses for "${parsed.hostname}".`,
        attemptedUrl: parsed.toString(),
      };
    }

    for (const record of records) {
      if (isBlockedIpAddress(record.address)) {
        return {
          ok: false,
          reason: `Blocked resolved private or reserved IP address "${record.address}" for "${parsed.hostname}" (SSRF protection).`,
          attemptedUrl: parsed.toString(),
        };
      }
    }
  }

  return { ok: true, url: parsed };
}

async function readResponseWithLimit(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    const buf = Buffer.from(text, 'utf8');
    return buf.length > maxBytes ? buf.subarray(0, maxBytes).toString('utf8') : text;
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) {
        break;
      }
      const remaining = maxBytes - totalBytes;
      if (value.byteLength > remaining) {
        chunks.push(Buffer.from(value.subarray(0, remaining)));
        totalBytes += remaining;
        await reader.cancel();
        break;
      }
      chunks.push(Buffer.from(value));
      totalBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks).toString('utf8');
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

function cleanTextFragment(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractHtmlContent(html: string): {
  title: string;
  metaDescription: string;
  headings: string[];
  visibleText: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? cleanTextFragment(titleMatch[1]) : '';

  const metaDescMatch =
    html.match(
      /<meta\b[^>]*\bname\s*=\s*["']description["'][^>]*\bcontent\s*=\s*["']([\s\S]*?)["'][^>]*>/i
    ) ??
    html.match(
      /<meta\b[^>]*\bcontent\s*=\s*["']([\s\S]*?)["'][^>]*\bname\s*=\s*["']description["'][^>]*>/i
    ) ??
    html.match(
      /<meta\b[^>]*\bproperty\s*=\s*["']og:description["'][^>]*\bcontent\s*=\s*["']([\s\S]*?)["'][^>]*>/i
    );
  const metaDescription = metaDescMatch ? cleanTextFragment(metaDescMatch[1]) : '';

  const headings: string[] = [];
  const seenHeadings = new Set<string>();
  const headingRegex = /<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/gi;
  let match: RegExpExecArray | null;
  while ((match = headingRegex.exec(html)) !== null && headings.length < 8) {
    const cleaned = cleanTextFragment(match[1]);
    if (cleaned && !seenHeadings.has(cleaned.toLowerCase())) {
      seenHeadings.add(cleaned.toLowerCase());
      headings.push(cleaned);
    }
  }

  const withoutNonVisible = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ');

  const visibleText = cleanTextFragment(withoutNonVisible);

  return { title, metaDescription, headings, visibleText };
}

function extractCandidateSubpageUrls(html: string, baseUrl: string): string[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }

  const candidates: string[] = [];
  const seen = new Set<string>([base.toString()]);
  const anchorRegex = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
  let match: RegExpExecArray | null;

  while ((match = anchorRegex.exec(html)) !== null && candidates.length < MAX_SUBPAGES) {
    const rawHref = (match[1] ?? match[2] ?? '').trim();
    if (!rawHref || rawHref.startsWith('#') || /^(mailto:|tel:|javascript:)/i.test(rawHref)) {
      continue;
    }

    let resolved: URL;
    try {
      resolved = new URL(rawHref, base);
    } catch {
      continue;
    }

    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      continue;
    }
    if (resolved.origin !== base.origin) {
      continue;
    }

    resolved.hash = '';
    if (!SUBPAGE_PATH_PATTERN.test(resolved.pathname)) {
      continue;
    }

    const normalized = resolved.toString();
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    candidates.push(normalized);
  }

  return candidates;
}

function appendObservedFactsForPage(
  observedFacts: string[],
  pageUrl: string,
  extracted: ReturnType<typeof extractHtmlContent>
): void {
  const prefix = `[source: ${pageUrl}]`;
  if (extracted.title) {
    observedFacts.push(`${prefix} Website title: ${extracted.title}`);
  }
  if (extracted.metaDescription) {
    observedFacts.push(`${prefix} Meta description: ${extracted.metaDescription}`);
  }
  if (extracted.headings.length > 0) {
    observedFacts.push(`${prefix} Key headings: ${extracted.headings.slice(0, 4).join(' | ')}`);
  }
  const snippet =
    extracted.visibleText.length > 260
      ? `${extracted.visibleText.slice(0, 260).trim()}...`
      : extracted.visibleText;
  observedFacts.push(`${prefix} Page excerpt: ${snippet}`);
}

async function fetchSafePublicHtml(
  rawUrl: string,
  lookupImpl: LookupImpl,
  fetchImpl: typeof fetch,
  options: { timeoutMs: number; maxBytes: number }
): Promise<
  | { ok: true; finalUrl: string; rawBody: string; attemptedUrls: string[] }
  | { ok: false; reason: string; attemptedUrls: string[] }
> {
  let currentUrl = rawUrl;
  let finalResponse: Response | null = null;
  const attemptedUrls: string[] = [];

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
    const safety = await assertSafePublicUrl(currentUrl, lookupImpl);
    if (!safety.ok) {
      if (safety.attemptedUrl && !attemptedUrls.includes(safety.attemptedUrl)) {
        attemptedUrls.push(safety.attemptedUrl);
      }
      return { ok: false, reason: safety.reason, attemptedUrls };
    }

    const safeUrlStr = safety.url.toString();
    if (!attemptedUrls.includes(safeUrlStr)) {
      attemptedUrls.push(safeUrlStr);
    }

    let response: Response;
    try {
      response = await fetchImpl(safeUrlStr, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(options.timeoutMs),
        headers: {
          'User-Agent': 'OutreachFlow-ResearchBot/1.0',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        reason: `website request failed (${msg}).`,
        attemptedUrls,
      };
    }

    if (response.status >= 300 && response.status < 400) {
      if (redirectCount >= MAX_REDIRECTS) {
        return {
          ok: false,
          reason: `exceeded maximum redirect limit (${MAX_REDIRECTS}).`,
          attemptedUrls,
        };
      }
      const location = response.headers.get('location');
      if (!location) {
        return {
          ok: false,
          reason: `received HTTP ${response.status} redirect without a Location header.`,
          attemptedUrls,
        };
      }
      try {
        currentUrl = new URL(location, safeUrlStr).toString();
      } catch {
        return {
          ok: false,
          reason: `received invalid redirect Location "${location}".`,
          attemptedUrls,
        };
      }
      continue;
    }

    finalResponse = response;
    currentUrl = safeUrlStr;
    break;
  }

  if (!finalResponse) {
    return {
      ok: false,
      reason: 'no HTTP response received from target website.',
      attemptedUrls,
    };
  }

  if (!finalResponse.ok) {
    return {
      ok: false,
      reason: `website returned HTTP ${finalResponse.status}.`,
      attemptedUrls,
    };
  }

  let rawBody: string;
  try {
    rawBody = await readResponseWithLimit(finalResponse, options.maxBytes);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: `failed reading website response (${msg}).`,
      attemptedUrls,
    };
  }

  return {
    ok: true,
    finalUrl: currentUrl,
    rawBody,
    attemptedUrls,
  };
}

function buildInsufficientEvidenceResult(
  context: ResearchContext,
  reason: string,
  attemptedUrls: string[],
  researchedAt: string
): ResearchWebsiteResult {
  const safeNotes = sanitizeBusinessNotes(context.notes);
  return {
    summary: `Insufficient evidence for ${context.company}: ${reason} No unverified company facts were fabricated.`,
    pain_points: [
      `Insufficient public website evidence to confirm specific operational bottlenecks at ${context.company}`,
      `Manual discovery or a verified public URL is needed before referencing ${context.company}'s product or initiatives`,
      `Unverified personalization risks inaccurate claims with ${context.role} stakeholders`,
    ],
    talking_points: [
      `Keep outreach to ${context.name} (${context.role}) grounded strictly in verified prospect notes rather than assumed website details`,
      safeNotes
        ? `Reference only the provided context ("${safeNotes}") and ask open discovery questions`
        : `Verify ${context.company}'s public website URL and re-run research before final approval`,
      `Use human-in-the-loop review to confirm tone and factual accuracy prior to dispatch`,
    ],
    source_urls: attemptedUrls,
    observed_facts: [],
    inferred_signals: [],
    evidence_status: 'insufficient_evidence',
    source: 'insufficient_evidence',
    researched_at: researchedAt,
  };
}

export async function researchWebsite(
  website: string,
  context: ResearchContext,
  deps: ResearchDeps = {}
): Promise<ResearchWebsiteResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const lookupImpl = deps.lookupImpl ?? defaultLookup;
  const researchedAt = new Date().toISOString();
  const trimmedWebsite = typeof website === 'string' ? website.trim() : '';

  if (!trimmedWebsite) {
    return buildInsufficientEvidenceResult(
      context,
      'no website URL was provided.',
      [],
      researchedAt
    );
  }

  const homepageFetch = await fetchSafePublicHtml(
    trimmedWebsite,
    lookupImpl,
    fetchImpl,
    {
      timeoutMs: FETCH_TIMEOUT_MS,
      maxBytes: MAX_BODY_BYTES,
    }
  );

  if (!homepageFetch.ok) {
    return buildInsufficientEvidenceResult(
      context,
      homepageFetch.reason,
      homepageFetch.attemptedUrls,
      researchedAt
    );
  }

  const currentUrl = homepageFetch.finalUrl;
  const extracted = extractHtmlContent(homepageFetch.rawBody);
  if (extracted.visibleText.length < MIN_EXTRACTED_TEXT_CHARS) {
    return buildInsufficientEvidenceResult(
      context,
      `extracted visible text was too short (${extracted.visibleText.length} chars; minimum ${MIN_EXTRACTED_TEXT_CHARS}).`,
      [currentUrl],
      researchedAt
    );
  }

  const sourceUrls: string[] = [currentUrl];
  const observedFacts: string[] = [];
  appendObservedFactsForPage(observedFacts, currentUrl, extracted);

  // Multi-page SSRF-safe depth: fetch up to 2 same-origin candidate subpages
  const subpageCandidates = extractCandidateSubpageUrls(
    homepageFetch.rawBody,
    currentUrl
  );
  for (const subpageUrl of subpageCandidates) {
    const subFetch = await fetchSafePublicHtml(
      subpageUrl,
      lookupImpl,
      fetchImpl,
      {
        timeoutMs: SUBPAGE_TIMEOUT_MS,
        maxBytes: SUBPAGE_MAX_BYTES,
      }
    );
    if (!subFetch.ok) {
      continue;
    }
    const subExtracted = extractHtmlContent(subFetch.rawBody);
    if (subExtracted.visibleText.length < MIN_EXTRACTED_TEXT_CHARS) {
      continue;
    }
    if (!sourceUrls.includes(subFetch.finalUrl)) {
      sourceUrls.push(subFetch.finalUrl);
    }
    appendObservedFactsForPage(observedFacts, subFetch.finalUrl, subExtracted);
  }

  const safeNotes = sanitizeBusinessNotes(context.notes);

  const inferredSignals: string[] = [
    `[Inferred GTM signal] ${context.name} (${context.role}) is a relevant stakeholder for outbound workflow alignment at ${context.company}.`,
  ];
  if (safeNotes) {
    inferredSignals.push(
      `[Inferred GTM signal] Prospect notes highlight active priority: "${safeNotes}".`
    );
  }
  if (extracted.headings.length > 0) {
    inferredSignals.push(
      `[Inferred GTM signal] Public positioning emphasizes "${extracted.headings[0]}", suggesting messaging should align with this value proposition.`
    );
  }

  const headlineContext =
    extracted.title || extracted.headings[0] || context.company;
  const summaryParts = [
    `Verified public website content for ${context.company} (${sourceUrls.join(', ')}): ${headlineContext}.`,
    extracted.metaDescription
      ? extracted.metaDescription
      : `Extracted ${extracted.visibleText.length} characters of visible page text.`,
  ];
  if (safeNotes) {
    summaryParts.push(`Prospect notes: ${safeNotes}.`);
  }

  const painPoints = [
    `Scaling outbound personalization for ${context.role} stakeholders at ${context.company} without sacrificing factual accuracy`,
    `Connecting public account signals (${extracted.headings[0] ?? headlineContext}) to consistent, reviewable messaging`,
    `Preventing unvetted outreach from reaching ${context.company} contacts without a human approval gate`,
  ];

  const talkingPoints = [
    `Reference verified positioning from ${currentUrl} ("${extracted.headings[0] ?? headlineContext}") in outreach to ${context.name}`,
    safeNotes
      ? `Connect ${context.company}'s noted priority ("${safeNotes}") to an auditable research-to-draft workflow`
      : `Align ${context.company}'s GTM messaging with ${context.role}-level priorities`,
    `Keep human-in-the-loop approval before any automated dispatch`,
  ];

  return {
    summary: summaryParts.join(' '),
    pain_points: painPoints,
    talking_points: talkingPoints,
    source_urls: sourceUrls,
    observed_facts: observedFacts,
    inferred_signals: inferredSignals,
    evidence_status: 'sufficient',
    source: 'http_website_extract',
    researched_at: researchedAt,
  };
}
