import type {
  ActivityFeed,
  ApprovalEvent,
  ClaimEvidenceItem,
  ClaimEvidenceType,
  CreateProspectInput,
  DeliveryEvent,
  EmailDraft,
  IntegrationStatus,
  Prospect,
  ProspectDetail,
  ReplyCheckResult,
  ResearchNote,
  SuppressionEntry,
  WorkflowRun,
} from '../types';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!response.ok) {
    const errObj = data as { error?: string; message?: string } | null;
    const message =
      errObj?.error || errObj?.message || `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}

function normalizeStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item).trim()).filter(Boolean);
        }
      } catch {
        // Fallback to line splitting
      }
    }
    return trimmed
      .split(/\r?\n|•/)
      .map((line) => line.replace(/^[-*]\s*/, '').trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeProspect(raw: unknown): Prospect {
  const p = (raw ?? {}) as Record<string, unknown>;
  return {
    id: Number(p.id ?? 0),
    name: String(p.name ?? ''),
    email: String(p.email ?? ''),
    company: String(p.company ?? ''),
    role: String(p.role ?? ''),
    website: String(p.website ?? ''),
    notes: String(p.notes ?? ''),
    status: (p.status as Prospect['status']) ?? 'new',
    hubspot_contact_id: String(p.hubspot_contact_id ?? ''),
    hubspot_sync_status: String(p.hubspot_sync_status ?? 'not_synced'),
    hubspot_sync_error: String(p.hubspot_sync_error ?? ''),
    hubspot_synced_at: String(p.hubspot_synced_at ?? ''),
    created_at: String(p.created_at ?? ''),
    updated_at: String(p.updated_at ?? ''),
  };
}

function normalizeResearch(raw: unknown): ResearchNote | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!r.id && !r.summary) return null;
  return {
    id: Number(r.id ?? 0),
    prospect_id: Number(r.prospect_id ?? 0),
    summary: String(r.summary ?? ''),
    pain_points: normalizeStringList(r.pain_points),
    talking_points: normalizeStringList(r.talking_points),
    source: String(r.source ?? 'ai_research'),
    source_urls: normalizeStringList(r.source_urls),
    observed_facts: normalizeStringList(r.observed_facts),
    inferred_signals: normalizeStringList(r.inferred_signals),
    evidence_status: String(r.evidence_status ?? ''),
    researched_at: String(r.researched_at ?? ''),
    created_at: String(r.created_at ?? ''),
  };
}

function normalizeClaimEvidenceMap(raw: unknown): ClaimEvidenceItem[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const items: ClaimEvidenceItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const claim = String(rec.claim ?? '').trim();
    const rawType = String(rec.evidence_type ?? '').trim();
    const evidenceType: ClaimEvidenceType =
      rawType === 'verified_fact' ||
      rawType === 'supplied_prospect_field' ||
      rawType === 'hypothesis'
        ? rawType
        : 'hypothesis';
    const source = String(rec.source ?? '').trim();
    const supported =
      typeof rec.supported === 'boolean' ? rec.supported : Boolean(source);
    if (claim) {
      items.push({ claim, evidence_type: evidenceType, source, supported });
    }
  }
  return items;
}

function normalizeDraft(raw: unknown): EmailDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (!d.id && !d.subject && !d.body) return null;
  return {
    id: Number(d.id ?? 0),
    prospect_id: Number(d.prospect_id ?? 0),
    subject: String(d.subject ?? ''),
    body: String(d.body ?? ''),
    personalization_rationale: String(d.personalization_rationale ?? ''),
    claim_evidence_map: normalizeClaimEvidenceMap(d.claim_evidence_map),
    status: (d.status as EmailDraft['status']) ?? 'pending_review',
    model: String(d.model ?? ''),
    generated_at: String(d.generated_at ?? ''),
    provider_message_id: String(d.provider_message_id ?? ''),
    provider_thread_id: String(d.provider_thread_id ?? ''),
    delivery_status: String(d.delivery_status ?? ''),
    sent_at: String(d.sent_at ?? ''),
    last_error: String(d.last_error ?? ''),
    idempotency_key: d.idempotency_key ? String(d.idempotency_key) : undefined,
    created_at: String(d.created_at ?? ''),
    updated_at: String(d.updated_at ?? ''),
  };
}

export async function fetchIntegrationStatus(): Promise<IntegrationStatus> {
  return request<IntegrationStatus>('/api/integrations/status');
}

export async function fetchProspects(): Promise<Prospect[]> {
  const data = await request<Prospect[] | { prospects?: Prospect[]; items?: Prospect[] }>(
    '/api/prospects'
  );
  const list = Array.isArray(data) ? data : (data.prospects ?? data.items ?? []);
  return list.map(normalizeProspect);
}

export async function fetchProspectDetail(id: number): Promise<ProspectDetail> {
  const data = await request<Record<string, unknown>>(`/api/prospects/${id}`);

  if (data.prospect && typeof data.prospect === 'object') {
    const researchRaw =
      data.research ??
      data.research_note ??
      (Array.isArray(data.research_notes) ? data.research_notes[0] : null);
    const draftRaw =
      data.draft ??
      data.email_draft ??
      (Array.isArray(data.email_drafts) ? data.email_drafts[0] : null);

    return {
      prospect: normalizeProspect(data.prospect),
      research: normalizeResearch(researchRaw),
      draft: normalizeDraft(draftRaw),
      approval_events: Array.isArray(data.approval_events)
        ? (data.approval_events as ApprovalEvent[])
        : [],
      workflow_runs: Array.isArray(data.workflow_runs)
        ? (data.workflow_runs as WorkflowRun[])
        : [],
      delivery_events: Array.isArray(data.delivery_events)
        ? (data.delivery_events as DeliveryEvent[])
        : [],
    };
  }

  const researchRaw =
    data.research ??
    data.research_note ??
    (Array.isArray(data.research_notes) ? data.research_notes[0] : null);
  const draftRaw =
    data.draft ??
    data.email_draft ??
    (Array.isArray(data.email_drafts) ? data.email_drafts[0] : null);

  return {
    prospect: normalizeProspect(data),
    research: normalizeResearch(researchRaw),
    draft: normalizeDraft(draftRaw),
    approval_events: [],
    workflow_runs: [],
    delivery_events: [],
  };
}

export async function createProspect(
  input: CreateProspectInput
): Promise<Prospect> {
  const data = await request<Prospect | { prospect: Prospect }>(
    '/api/prospects',
    {
      method: 'POST',
      body: JSON.stringify(input),
    }
  );
  if ('prospect' in data && data.prospect) {
    return data.prospect;
  }
  return data as Prospect;
}

export async function runResearch(prospectId: number): Promise<{
  prospect?: Prospect;
  research: ResearchNote | null;
}> {
  const data = await request<Record<string, unknown>>(
    `/api/prospects/${prospectId}/research`,
    { method: 'POST' }
  );
  const researchRaw = data.research ?? data.research_note ?? data;
  return {
    prospect: data.prospect as Prospect | undefined,
    research: normalizeResearch(researchRaw),
  };
}

export async function generateDraft(prospectId: number): Promise<{
  prospect?: Prospect;
  draft: EmailDraft | null;
}> {
  const data = await request<Record<string, unknown>>(
    `/api/prospects/${prospectId}/draft`,
    { method: 'POST' }
  );
  const draftRaw = data.draft ?? data.email_draft ?? data;
  return {
    prospect: data.prospect as Prospect | undefined,
    draft: normalizeDraft(draftRaw),
  };
}

export async function approveDraft(
  draftId: number,
  payload: { subject: string; body: string; reviewer?: string; comment?: string }
): Promise<{ prospect?: Prospect; draft: EmailDraft | null }> {
  const data = await request<Record<string, unknown>>(
    `/api/drafts/${draftId}/approve`,
    {
      method: 'POST',
      body: JSON.stringify({
        reviewer: 'Human Reviewer',
        ...payload,
      }),
    }
  );
  const draftRaw = data.draft ?? data.email_draft ?? data;
  return {
    prospect: data.prospect as Prospect | undefined,
    draft: normalizeDraft(draftRaw),
  };
}

export async function rejectDraft(
  draftId: number,
  payload: { reason: string; reviewer?: string }
): Promise<{ prospect?: Prospect; draft: EmailDraft | null }> {
  const data = await request<Record<string, unknown>>(
    `/api/drafts/${draftId}/reject`,
    {
      method: 'POST',
      body: JSON.stringify({
        reviewer: 'Human Reviewer',
        reason: payload.reason,
        comment: payload.reason,
      }),
    }
  );
  const draftRaw = data.draft ?? data.email_draft ?? data;
  return {
    prospect: data.prospect as Prospect | undefined,
    draft: normalizeDraft(draftRaw),
  };
}

export async function sendDraft(draftId: number): Promise<{
  prospect?: Prospect;
  draft: EmailDraft | null;
}> {
  const data = await request<Record<string, unknown>>(
    `/api/drafts/${draftId}/send`,
    { method: 'POST' }
  );
  const draftRaw = data.draft ?? data.email_draft ?? data;
  return {
    prospect: data.prospect as Prospect | undefined,
    draft: normalizeDraft(draftRaw),
  };
}

export async function fetchActivity(): Promise<ActivityFeed> {
  const data = await request<Partial<ActivityFeed>>('/api/activity');
  return {
    approval_events: data.approval_events ?? [],
    workflow_runs: data.workflow_runs ?? [],
    delivery_events: data.delivery_events ?? [],
  };
}

export async function syncHubSpot(prospectId: number): Promise<{
  prospect: Prospect;
  contactId: string;
  action: 'created' | 'updated';
  syncedAt: string;
}> {
  const data = await request<Record<string, unknown>>(
    `/api/prospects/${prospectId}/hubspot-sync`,
    { method: 'POST' }
  );
  return {
    prospect: normalizeProspect(data.prospect),
    contactId: String(data.contactId ?? ''),
    action: (data.action as 'created' | 'updated') ?? 'created',
    syncedAt: String(data.syncedAt ?? ''),
  };
}

export async function checkReplies(prospectId: number): Promise<{
  prospect: Prospect;
  draft: EmailDraft | null;
  reply: ReplyCheckResult;
}> {
  const data = await request<Record<string, unknown>>(
    `/api/prospects/${prospectId}/check-replies`,
    { method: 'POST' }
  );
  return {
    prospect: normalizeProspect(data.prospect),
    draft: normalizeDraft(data.draft),
    reply: (data.reply as ReplyCheckResult) ?? { hasReply: false, replyCount: 0 },
  };
}

export async function suppressEmail(
  email: string,
  reason: string
): Promise<{ entry: SuppressionEntry }> {
  return request<{ entry: SuppressionEntry }>('/api/suppression', {
    method: 'POST',
    body: JSON.stringify({ email, reason, source: 'manual' }),
  });
}
