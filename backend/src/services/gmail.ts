import {
  BadGatewayError,
  ConflictError,
  HttpError,
  ServiceUnavailableError,
} from '../errors.ts';

const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL_PROFILE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const GMAIL_THREADS_BASE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/threads';
const GMAIL_TIMEOUT_MS = 15000;

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  senderEmail: string;
  allowedTestRecipients: string[];
}

export interface GmailDeps {
  fetchImpl?: typeof fetch;
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  senderEmail?: string;
  allowedTestRecipients?: string[];
}

export interface SendGmailInput {
  to: string;
  subject: string;
  body: string;
}

export interface SendGmailResult {
  providerMessageId: string;
  threadId: string;
  senderEmail: string;
  acceptedAt: string;
}

export interface GmailThreadReplyCheckResult {
  threadId: string;
  hasReply: boolean;
  replyCount: number;
  latestReplyFrom?: string;
  latestReplySnippet?: string;
  checkedAt: string;
}

function parseAllowlist(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function getGmailConfig(): GmailConfig {
  return {
    clientId: process.env.GMAIL_CLIENT_ID?.trim() ?? '',
    clientSecret: process.env.GMAIL_CLIENT_SECRET?.trim() ?? '',
    refreshToken: process.env.GMAIL_REFRESH_TOKEN?.trim() ?? '',
    senderEmail: process.env.GMAIL_SENDER_EMAIL?.trim() ?? '',
    allowedTestRecipients: parseAllowlist(process.env.OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS),
  };
}

function resolveGmailCredentials(deps: GmailDeps = {}): GmailConfig {
  const envConfig = getGmailConfig();
  const allowedList =
    deps.allowedTestRecipients !== undefined
      ? deps.allowedTestRecipients.map((e) => e.trim().toLowerCase()).filter(Boolean)
      : envConfig.allowedTestRecipients;

  return {
    clientId: (deps.clientId ?? envConfig.clientId).trim(),
    clientSecret: (deps.clientSecret ?? envConfig.clientSecret).trim(),
    refreshToken: (deps.refreshToken ?? envConfig.refreshToken).trim(),
    senderEmail: (deps.senderEmail ?? envConfig.senderEmail).trim(),
    allowedTestRecipients: allowedList,
  };
}

export function isGmailConfigured(deps: GmailDeps = {}): boolean {
  const resolved = resolveGmailCredentials(deps);
  return Boolean(resolved.clientId && resolved.clientSecret && resolved.refreshToken);
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function extractEmailAddress(headerValue: string): string {
  const angleMatch = headerValue.match(/<([^>]+)>/);
  const candidate = angleMatch ? angleMatch[1] : headerValue;
  return candidate.trim().toLowerCase();
}

async function exchangeRefreshToken(
  config: GmailConfig,
  fetchImpl: typeof fetch
): Promise<string> {
  const params = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: config.refreshToken,
    grant_type: 'refresh_token',
  });

  let response: Response;
  try {
    response = await fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
      signal: AbortSignal.timeout(GMAIL_TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BadGatewayError(`Gmail OAuth2 token exchange failed: ${message}`);
  }

  let data: { access_token?: string; error?: string; error_description?: string } = {};
  try {
    data = (await response.json()) as typeof data;
  } catch {
    // Non-JSON error body handled below
  }

  if (!response.ok || !data.access_token) {
    const detail = data.error_description || data.error || `HTTP ${response.status}`;
    throw new BadGatewayError(`Gmail OAuth2 token exchange failed: ${detail}`);
  }

  return data.access_token;
}

async function fetchSenderProfileEmail(
  accessToken: string,
  fetchImpl: typeof fetch
): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(GMAIL_PROFILE_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(GMAIL_TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BadGatewayError(`Gmail profile lookup failed: ${message}`);
  }

  let data: { emailAddress?: string; error?: { message?: string } } = {};
  try {
    data = (await response.json()) as typeof data;
  } catch {
    // Non-JSON error body handled below
  }

  if (!response.ok || !data.emailAddress) {
    const detail = data.error?.message || `HTTP ${response.status}`;
    throw new BadGatewayError(`Gmail profile lookup failed: ${detail}`);
  }

  return data.emailAddress.trim();
}

function buildRawRfc2822Message(input: {
  from: string;
  to: string;
  subject: string;
  body: string;
}): string {
  const lines = [
    `From: ${sanitizeHeaderValue(input.from)}`,
    `To: ${sanitizeHeaderValue(input.to)}`,
    `Subject: ${sanitizeHeaderValue(input.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    input.body,
  ];
  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}

export async function sendViaGmail(
  input: SendGmailInput,
  deps: GmailDeps = {}
): Promise<SendGmailResult> {
  const config = resolveGmailCredentials(deps);
  if (!config.clientId || !config.clientSecret || !config.refreshToken) {
    throw new ServiceUnavailableError(
      'Gmail OAuth2 credentials (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN) are not configured.'
    );
  }

  const recipientNormalized = input.to.trim().toLowerCase();
  if (
    config.allowedTestRecipients.length === 0 ||
    !config.allowedTestRecipients.includes(recipientNormalized)
  ) {
    throw new ConflictError(
      'Recipient is not in OUTREACHFLOW_ALLOWED_TEST_RECIPIENTS allowlist.'
    );
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const accessToken = await exchangeRefreshToken(config, fetchImpl);
  const senderEmail =
    config.senderEmail || (await fetchSenderProfileEmail(accessToken, fetchImpl));

  const raw = buildRawRfc2822Message({
    from: senderEmail,
    to: input.to.trim(),
    subject: input.subject,
    body: input.body,
  });

  let response: Response;
  try {
    response = await fetchImpl(GMAIL_SEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(GMAIL_TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BadGatewayError(`Gmail messages.send request failed: ${message}`);
  }

  let data: { id?: string; threadId?: string; error?: { message?: string } } = {};
  try {
    data = (await response.json()) as typeof data;
  } catch {
    // Non-JSON error body handled below
  }

  if (response.status === 429) {
    const detail = data.error?.message || 'Gmail API rate limit exceeded (HTTP 429).';
    throw new HttpError(429, detail);
  }

  if (!response.ok || !data.id) {
    const detail = data.error?.message || `HTTP ${response.status}`;
    throw new BadGatewayError(`Gmail messages.send failed: ${detail}`);
  }

  return {
    providerMessageId: data.id,
    threadId: data.threadId ?? '',
    senderEmail,
    acceptedAt: new Date().toISOString(),
  };
}

export async function checkGmailThreadReplies(
  threadId: string,
  senderEmail: string,
  deps: GmailDeps = {}
): Promise<GmailThreadReplyCheckResult> {
  const config = resolveGmailCredentials(deps);
  if (!config.clientId || !config.clientSecret || !config.refreshToken) {
    throw new ServiceUnavailableError(
      'Gmail OAuth2 credentials (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN) are not configured.'
    );
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const accessToken = await exchangeRefreshToken(config, fetchImpl);
  const resolvedSender = (
    senderEmail.trim() ||
    config.senderEmail ||
    (await fetchSenderProfileEmail(accessToken, fetchImpl))
  ).toLowerCase();

  const url = `${GMAIL_THREADS_BASE_URL}/${encodeURIComponent(
    threadId
  )}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(GMAIL_TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BadGatewayError(`Gmail thread check failed: ${message}`);
  }

  let data: {
    id?: string;
    messages?: Array<{
      id?: string;
      snippet?: string;
      payload?: {
        headers?: Array<{ name?: string; value?: string }>;
      };
    }>;
    error?: { message?: string };
  } = {};
  try {
    data = (await response.json()) as typeof data;
  } catch {
    // Non-JSON error body handled below
  }

  if (!response.ok) {
    const detail = data.error?.message || `HTTP ${response.status}`;
    throw new BadGatewayError(`Gmail thread check failed: ${detail}`);
  }

  const messages = Array.isArray(data.messages) ? data.messages : [];
  const externalReplies = messages.filter((msg) => {
    const headers = msg.payload?.headers ?? [];
    const fromHeader = headers.find((h) => h.name?.toLowerCase() === 'from')?.value ?? '';
    const fromEmail = extractEmailAddress(fromHeader);
    return Boolean(fromEmail) && fromEmail !== resolvedSender;
  });

  const latestReply = externalReplies[externalReplies.length - 1];
  const latestFrom = latestReply?.payload?.headers?.find(
    (h) => h.name?.toLowerCase() === 'from'
  )?.value;

  return {
    threadId,
    hasReply: externalReplies.length > 0,
    replyCount: externalReplies.length,
    latestReplyFrom: latestFrom ? extractEmailAddress(latestFrom) : undefined,
    latestReplySnippet: latestReply?.snippet,
    checkedAt: new Date().toISOString(),
  };
}
