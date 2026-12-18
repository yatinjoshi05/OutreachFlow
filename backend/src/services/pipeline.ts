import type { DatabaseSync } from 'node:sqlite';
import {
  BadGatewayError,
  ConflictError,
  HttpError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '../errors.ts';
import {
  checkGmailThreadReplies,
  getGmailConfig,
  isGmailConfigured,
  sendViaGmail,
  type GmailDeps,
  type GmailThreadReplyCheckResult,
} from './gmail.ts';
import {
  getHubSpotConfig,
  isHubSpotConfigured,
  syncContactToHubSpot,
  type HubSpotDeps,
} from './hubspot.ts';
import {
  generateEmailWithAI,
  getAIConfig,
  type AIDeps,
  type AIProvider,
} from './ai.ts';
import {
  getOpenAIConfig,
  type OpenAIDeps,
} from './openai.ts';
import {
  researchWebsite,
  type ResearchDeps,
} from './research.ts';
import {
  buildClaimEvidenceMap,
  validateDraftQuality,
  type ClaimEvidenceItem,
  type DraftQualityValidationResult,
} from './validator.ts';

export {
  BadGatewayError,
  ConflictError,
  HttpError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
};

export type ProspectStatus =
  | 'new'
  | 'researched'
  | 'drafted'
  | 'approved'
  | 'queued'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'bounced'
  | 'replied'
  | 'rejected';

export type DraftStatus =
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'queued'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'bounced'
  | 'replied'
  | 'rejected';

export interface Prospect {
  id: number;
  name: string;
  email: string;
  company: string;
  role: string;
  website: string;
  notes: string;
  status: ProspectStatus;
  hubspot_contact_id?: string;
  hubspot_sync_status?: string;
  hubspot_sync_error?: string;
  hubspot_synced_at?: string;
  created_at: string;
  updated_at: string;
}

export interface ResearchNote {
  id: number;
  prospect_id: number;
  summary: string;
  pain_points: string[];
  talking_points: string[];
  source: string;
  source_urls?: string[];
  observed_facts?: string[];
  inferred_signals?: string[];
  evidence_status?: string;
  researched_at?: string;
  created_at: string;
}

export interface EmailDraft {
  id: number;
  prospect_id: number;
  subject: string;
  body: string;
  personalization_rationale: string;
  claim_evidence_map: ClaimEvidenceItem[];
  status: DraftStatus;
  model?: string;
  generated_at?: string;
  provider_message_id?: string;
  provider_thread_id?: string;
  delivery_status?: string;
  sent_at?: string;
  last_error?: string;
  idempotency_key?: string;
  created_at: string;
  updated_at: string;
}

export interface ProspectWithDetails extends Prospect {
  research: ResearchNote | null;
  draft: EmailDraft | null;
}

export interface ApprovalEvent {
  id: number;
  draft_id: number;
  prospect_id: number;
  decision: 'approved' | 'rejected';
  reviewer: string;
  comment: string;
  created_at: string;
}

export interface WorkflowRun {
  id: number;
  prospect_id: number;
  draft_id: number;
  mode: 'local_dispatch' | 'n8n_webhook' | 'gmail_api';
  status: string;
  detail: string;
  created_at: string;
}

export interface DeliveryEvent {
  id: number;
  draft_id: number;
  prospect_id: number;
  event_type: string;
  provider_message_id: string;
  source: string;
  detail: string;
  created_at: string;
}

export interface CreateProspectInput {
  name?: unknown;
  email?: unknown;
  company?: unknown;
  role?: unknown;
  website?: unknown;
  notes?: unknown;
}

export interface ApproveDraftInput {
  subject?: unknown;
  body?: unknown;
  reviewer?: unknown;
}

export interface RejectDraftInput {
  reason?: unknown;
  reviewer?: unknown;
}

export interface SuppressionEntry {
  id: number;
  email: string;
  reason: string;
  source: string;
  created_at: string;
}

export type ProviderEventType =
  | 'delivered'
  | 'bounced'
  | 'replied'
  | 'opt_out'
  | 'failed';

export interface RecordProviderEventInput {
  draft_id?: unknown;
  prospect_id?: unknown;
  provider_message_id?: unknown;
  event_type?: unknown;
  source?: unknown;
  detail?: unknown;
}

export interface IntegrationStatus {
  ai: {
    provider: AIProvider;
    configured: boolean;
    model: string;
    baseUrl: string;
  };
  openai: {
    configured: boolean;
    model: string;
  };
  gmail: {
    configured: boolean;
    senderEmail: string | null;
    allowedTestRecipientsCount: number;
  };
  n8n: {
    configured: boolean;
  };
  hubspot: {
    configured: boolean;
  };
}

export interface PipelineServiceOptions {
  researchDeps?: ResearchDeps;
  aiDeps?: AIDeps;
  openaiDeps?: OpenAIDeps;
  gmailDeps?: GmailDeps;
  hubspotDeps?: HubSpotDeps;
}

interface RawResearchRow {
  id: number;
  prospect_id: number;
  summary: string;
  pain_points: string;
  talking_points: string;
  source: string;
  source_urls?: string;
  observed_facts?: string;
  inferred_signals?: string;
  evidence_status?: string;
  researched_at?: string;
  created_at: string;
}

interface RawDraftRow {
  id: number;
  prospect_id: number;
  subject: string;
  body: string;
  personalization_rationale: string;
  claim_evidence_map?: string;
  status: DraftStatus;
  model?: string;
  generated_at?: string;
  provider_message_id?: string;
  provider_thread_id?: string;
  delivery_status?: string;
  sent_at?: string;
  last_error?: string;
  idempotency_key?: string;
  created_at: string;
  updated_at: string;
}

function parseClaimEvidenceMap(raw?: string): ClaimEvidenceItem[] {
  if (!raw || typeof raw !== 'string') {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is ClaimEvidenceItem =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as Record<string, unknown>).claim === 'string' &&
          typeof (item as Record<string, unknown>).evidence_type === 'string'
      );
    }
  } catch {
    // Ignore malformed JSON
  }
  return [];
}

function mapDraftRow(row: RawDraftRow): EmailDraft {
  return {
    ...row,
    claim_evidence_map: parseClaimEvidenceMap(row.claim_evidence_map),
  };
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((item) => String(item));
    }
  } catch {
    // Fallback below if stored as plain text
  }
  return raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function mapResearchRow(row: RawResearchRow): ResearchNote {
  return {
    id: row.id,
    prospect_id: row.prospect_id,
    summary: row.summary,
    pain_points: parseJsonStringArray(row.pain_points),
    talking_points: parseJsonStringArray(row.talking_points),
    source: row.source,
    source_urls: row.source_urls ? parseJsonStringArray(row.source_urls) : [],
    observed_facts: row.observed_facts
      ? parseJsonStringArray(row.observed_facts)
      : [],
    inferred_signals: row.inferred_signals
      ? parseJsonStringArray(row.inferred_signals)
      : [],
    evidence_status: row.evidence_status ?? 'sufficient',
    researched_at: row.researched_at ?? row.created_at,
    created_at: row.created_at,
  };
}

function requireNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(`Field "${fieldName}" is required and must be a non-empty string.`);
  }
  return value.trim();
}

function optionalString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class PipelineService {
  private db: DatabaseSync;
  private researchDeps?: ResearchDeps;
  private aiDeps?: AIDeps;
  private openaiDeps?: OpenAIDeps;
  private gmailDeps?: GmailDeps;
  private hubspotDeps?: HubSpotDeps;

  constructor(db: DatabaseSync, options: PipelineServiceOptions = {}) {
    this.db = db;
    this.researchDeps = options.researchDeps;
    this.aiDeps = options.aiDeps;
    this.openaiDeps = options.openaiDeps;
    this.gmailDeps = options.gmailDeps;
    this.hubspotDeps = options.hubspotDeps;
  }

  getHealth(): {
    ok: true;
    db: 'connected';
    counts: { prospects: number; drafts: number; sent: number };
  } {
    const prospectsRow = this.db
      .prepare('SELECT COUNT(*) AS count FROM prospects')
      .get() as { count: number };
    const draftsRow = this.db
      .prepare('SELECT COUNT(*) AS count FROM email_drafts')
      .get() as { count: number };
    const sentRow = this.db
      .prepare("SELECT COUNT(*) AS count FROM email_drafts WHERE status = 'sent'")
      .get() as { count: number };

    return {
      ok: true,
      db: 'connected',
      counts: {
        prospects: prospectsRow.count,
        drafts: draftsRow.count,
        sent: sentRow.count,
      },
    };
  }

  private getProspectOrThrow(prospectId: number): Prospect {
    const row = this.db
      .prepare('SELECT * FROM prospects WHERE id = ?')
      .get(prospectId) as Prospect | undefined;
    if (!row) {
      throw new NotFoundError(`Prospect ${prospectId} not found.`);
    }
    return row;
  }

  private getDraftOrThrow(draftId: number): EmailDraft {
    const row = this.db
      .prepare('SELECT * FROM email_drafts WHERE id = ?')
      .get(draftId) as RawDraftRow | undefined;
    if (!row) {
      throw new NotFoundError(`Draft ${draftId} not found.`);
    }
    return mapDraftRow(row);
  }

  private getLatestResearch(prospectId: number): ResearchNote | null {
    const row = this.db
      .prepare(
        'SELECT * FROM research_notes WHERE prospect_id = ? ORDER BY created_at DESC, id DESC LIMIT 1'
      )
      .get(prospectId) as RawResearchRow | undefined;
    return row ? mapResearchRow(row) : null;
  }

  private getLatestDraft(prospectId: number): EmailDraft | null {
    const row = this.db
      .prepare(
        'SELECT * FROM email_drafts WHERE prospect_id = ? ORDER BY created_at DESC, id DESC LIMIT 1'
      )
      .get(prospectId) as RawDraftRow | undefined;
    return row ? mapDraftRow(row) : null;
  }

  listProspects(): { prospects: ProspectWithDetails[] } {
    const rows = this.db
      .prepare('SELECT * FROM prospects ORDER BY updated_at DESC, id DESC')
      .all() as unknown as Prospect[];

    const prospects: ProspectWithDetails[] = rows.map((prospect) => ({
      ...prospect,
      research: this.getLatestResearch(prospect.id),
      draft: this.getLatestDraft(prospect.id),
    }));

    return { prospects };
  }

  getProspectDetail(prospectId: number): {
    prospect: Prospect;
    research: ResearchNote | null;
    draft: EmailDraft | null;
    approval_events: ApprovalEvent[];
    workflow_runs: WorkflowRun[];
    delivery_events: DeliveryEvent[];
  } {
    const prospect = this.getProspectOrThrow(prospectId);
    const approval_events = this.db
      .prepare(
        'SELECT * FROM approval_events WHERE prospect_id = ? ORDER BY created_at DESC, id DESC'
      )
      .all(prospectId) as unknown as ApprovalEvent[];
    const workflow_runs = this.db
      .prepare(
        'SELECT * FROM workflow_runs WHERE prospect_id = ? ORDER BY created_at DESC, id DESC'
      )
      .all(prospectId) as unknown as WorkflowRun[];
    const delivery_events = this.db
      .prepare(
        'SELECT * FROM delivery_events WHERE prospect_id = ? ORDER BY created_at DESC, id DESC'
      )
      .all(prospectId) as unknown as DeliveryEvent[];

    return {
      prospect,
      research: this.getLatestResearch(prospectId),
      draft: this.getLatestDraft(prospectId),
      approval_events,
      workflow_runs,
      delivery_events,
    };
  }

  createProspect(input: CreateProspectInput): { prospect: Prospect } {
    const name = requireNonEmptyString(input.name, 'name');
    const email = requireNonEmptyString(input.email, 'email');
    if (!EMAIL_REGEX.test(email)) {
      throw new ValidationError('Field "email" must be a valid email address.');
    }
    const company = requireNonEmptyString(input.company, 'company');
    const role = requireNonEmptyString(input.role, 'role');
    const website = optionalString(input.website);
    const notes = optionalString(input.notes);

    const result = this.db
      .prepare(
        `INSERT INTO prospects (name, email, company, role, website, notes, status)
         VALUES (?, ?, ?, ?, ?, ?, 'new')`
      )
      .run(name, email, company, role, website, notes);

    const prospect = this.getProspectOrThrow(Number(result.lastInsertRowid));
    return { prospect };
  }

  async researchProspect(
    prospectId: number
  ): Promise<{ prospect: Prospect; research: ResearchNote }> {
    const prospect = this.getProspectOrThrow(prospectId);
    const result = await researchWebsite(
      prospect.website,
      {
        name: prospect.name,
        company: prospect.company,
        role: prospect.role,
        notes: prospect.notes,
      },
      this.researchDeps
    );

    const insertResult = this.db
      .prepare(
        `INSERT INTO research_notes (
           prospect_id,
           summary,
           pain_points,
           talking_points,
           source,
           source_urls,
           observed_facts,
           inferred_signals,
           evidence_status,
           researched_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        prospect.id,
        result.summary,
        JSON.stringify(result.pain_points),
        JSON.stringify(result.talking_points),
        result.source,
        JSON.stringify(result.source_urls),
        JSON.stringify(result.observed_facts),
        JSON.stringify(result.inferred_signals),
        result.evidence_status,
        result.researched_at
      );

    this.db
      .prepare(
        `UPDATE prospects
         SET status = 'researched', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(prospect.id);

    const updatedProspect = this.getProspectOrThrow(prospect.id);
    const rawResearch = this.db
      .prepare('SELECT * FROM research_notes WHERE id = ?')
      .get(Number(insertResult.lastInsertRowid)) as RawResearchRow;

    return {
      prospect: updatedProspect,
      research: mapResearchRow(rawResearch),
    };
  }

  async draftEmail(
    prospectId: number
  ): Promise<{ prospect: Prospect; draft: EmailDraft }> {
    let prospect = this.getProspectOrThrow(prospectId);
    let research = this.getLatestResearch(prospect.id);

    if (!research) {
      const researched = await this.researchProspect(prospect.id);
      prospect = researched.prospect;
      research = researched.research;
    }

    const effectiveAiDeps: AIDeps = this.aiDeps
      ? this.aiDeps
      : this.openaiDeps
        ? { provider: 'openai', ...this.openaiDeps }
        : {};

    const generated = await generateEmailWithAI(
      {
        prospect: {
          name: prospect.name,
          email: prospect.email,
          company: prospect.company,
          role: prospect.role,
          website: prospect.website,
          notes: prospect.notes,
        },
        research: {
          observed_facts: research.observed_facts ?? [],
          inferred_signals: research.inferred_signals ?? [],
          source_urls: research.source_urls ?? [],
          evidence_status: research.evidence_status ?? 'sufficient',
        },
      },
      effectiveAiDeps
    );

    const claimEvidenceMap =
      generated.claim_evidence_map && generated.claim_evidence_map.length > 0
        ? generated.claim_evidence_map
        : buildClaimEvidenceMap({
            prospect,
            research,
            subject: generated.subject,
            body: generated.body,
          });

    const insertResult = this.db
      .prepare(
        `INSERT INTO email_drafts (
           prospect_id,
           subject,
           body,
           personalization_rationale,
           claim_evidence_map,
           status,
           model,
           generated_at
         )
         VALUES (?, ?, ?, ?, ?, 'pending_review', ?, ?)`
      )
      .run(
        prospect.id,
        generated.subject,
        generated.body,
        generated.personalization_rationale,
        JSON.stringify(claimEvidenceMap),
        generated.model,
        generated.generated_at
      );

    this.db
      .prepare(
        `UPDATE prospects
         SET status = 'drafted', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(prospect.id);

    const updatedProspect = this.getProspectOrThrow(prospect.id);
    const draft = this.getDraftOrThrow(Number(insertResult.lastInsertRowid));

    return {
      prospect: updatedProspect,
      draft,
    };
  }

  validateDraft(
    draftId: number,
    input: { subject?: unknown; body?: unknown } = {}
  ): DraftQualityValidationResult {
    const existingDraft = this.getDraftOrThrow(draftId);
    const prospect = this.getProspectOrThrow(existingDraft.prospect_id);
    const research = this.getLatestResearch(existingDraft.prospect_id);
    const subject =
      typeof input.subject === 'string' && input.subject.trim().length > 0
        ? input.subject.trim()
        : existingDraft.subject;
    const body =
      typeof input.body === 'string' && input.body.trim().length > 0
        ? input.body.trim()
        : existingDraft.body;

    const hasEdits = subject !== existingDraft.subject || body !== existingDraft.body;

    return validateDraftQuality({
      prospect,
      research,
      subject,
      body,
      claim_evidence_map: hasEdits ? undefined : existingDraft.claim_evidence_map,
    });
  }

  approveDraft(
    draftId: number,
    input: ApproveDraftInput = {}
  ): { prospect: Prospect; draft: EmailDraft; event: ApprovalEvent } {
    const existingDraft = this.getDraftOrThrow(draftId);
    const subject =
      typeof input.subject === 'string' && input.subject.trim().length > 0
        ? input.subject.trim()
        : existingDraft.subject;
    const body =
      typeof input.body === 'string' && input.body.trim().length > 0
        ? input.body.trim()
        : existingDraft.body;
    const reviewer =
      typeof input.reviewer === 'string' && input.reviewer.trim().length > 0
        ? input.reviewer.trim()
        : 'human_reviewer';

    const existingProspect = this.getProspectOrThrow(existingDraft.prospect_id);
    const latestResearch = this.getLatestResearch(existingDraft.prospect_id);
    const hasEdits = subject !== existingDraft.subject || body !== existingDraft.body;
    const validation = validateDraftQuality({
      prospect: existingProspect,
      research: latestResearch,
      subject,
      body,
      claim_evidence_map: hasEdits ? undefined : existingDraft.claim_evidence_map,
    });
    if (!validation.valid) {
      throw new ValidationError(
        validation.errors[0] ?? 'Draft failed pre-send quality validation.',
        { validation }
      );
    }

    const comment = hasEdits ? 'Approved with inline edits' : 'Approved for dispatch';

    this.db
      .prepare(
        `UPDATE email_drafts
         SET subject = ?, body = ?, claim_evidence_map = ?, status = 'approved', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(
        subject,
        body,
        JSON.stringify(validation.claim_evidence_map),
        existingDraft.id
      );

    this.db
      .prepare(
        `UPDATE prospects
         SET status = 'approved', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(existingDraft.prospect_id);

    const eventResult = this.db
      .prepare(
        `INSERT INTO approval_events (draft_id, prospect_id, decision, reviewer, comment)
         VALUES (?, ?, 'approved', ?, ?)`
      )
      .run(existingDraft.id, existingDraft.prospect_id, reviewer, comment);

    const prospect = this.getProspectOrThrow(existingDraft.prospect_id);
    const draft = this.getDraftOrThrow(existingDraft.id);
    const event = this.db
      .prepare('SELECT * FROM approval_events WHERE id = ?')
      .get(Number(eventResult.lastInsertRowid)) as unknown as ApprovalEvent;

    return { prospect, draft, event };
  }

  rejectDraft(
    draftId: number,
    input: RejectDraftInput = {}
  ): { prospect: Prospect; draft: EmailDraft; event: ApprovalEvent } {
    const existingDraft = this.getDraftOrThrow(draftId);
    const reviewer =
      typeof input.reviewer === 'string' && input.reviewer.trim().length > 0
        ? input.reviewer.trim()
        : 'human_reviewer';
    const reason =
      typeof input.reason === 'string' && input.reason.trim().length > 0
        ? input.reason.trim()
        : 'Rejected during human review';

    this.db
      .prepare(
        `UPDATE email_drafts
         SET status = 'rejected', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(existingDraft.id);

    this.db
      .prepare(
        `UPDATE prospects
         SET status = 'rejected', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(existingDraft.prospect_id);

    const eventResult = this.db
      .prepare(
        `INSERT INTO approval_events (draft_id, prospect_id, decision, reviewer, comment)
         VALUES (?, ?, 'rejected', ?, ?)`
      )
      .run(existingDraft.id, existingDraft.prospect_id, reviewer, reason);

    const prospect = this.getProspectOrThrow(existingDraft.prospect_id);
    const draft = this.getDraftOrThrow(existingDraft.id);
    const event = this.db
      .prepare('SELECT * FROM approval_events WHERE id = ?')
      .get(Number(eventResult.lastInsertRowid)) as unknown as ApprovalEvent;

    return { prospect, draft, event };
  }

  async sendDraft(
    draftId: number
  ): Promise<{ prospect: Prospect; draft: EmailDraft; run: WorkflowRun }> {
    const existingDraft = this.getDraftOrThrow(draftId);
    if (existingDraft.status === 'sent' || existingDraft.status === 'sending') {
      throw new ConflictError(
        `Draft ${draftId} cannot be sent because its status is "${existingDraft.status}". Duplicate send blocked.`
      );
    }
    if (existingDraft.status !== 'approved' && existingDraft.status !== 'failed') {
      throw new ConflictError(
        `Draft ${draftId} cannot be sent because its status is "${existingDraft.status}". Human approval is required.`
      );
    }

    const existingProspect = this.getProspectOrThrow(existingDraft.prospect_id);

    const suppressed = this.db
      .prepare('SELECT * FROM suppression_list WHERE LOWER(email) = LOWER(?) LIMIT 1')
      .get(existingProspect.email) as unknown as SuppressionEntry | undefined;
    if (suppressed) {
      throw new ConflictError(
        `Recipient "${existingProspect.email}" is on the suppression list (${suppressed.reason}).`
      );
    }

    const webhookUrl = process.env.N8N_WEBHOOK_URL?.trim();
    const gmailConfigured = isGmailConfigured(this.gmailDeps);

    if (!webhookUrl && !gmailConfigured) {
      throw new ServiceUnavailableError(
        'No delivery provider configured. Configure Gmail OAuth2 credentials or N8N_WEBHOOK_URL.'
      );
    }

    // Transition: approved/failed -> queued -> sending
    this.db
      .prepare(
        `UPDATE email_drafts
         SET status = 'queued', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(existingDraft.id);
    this.db
      .prepare(
        `UPDATE prospects
         SET status = 'queued', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(existingDraft.prospect_id);

    this.db
      .prepare(
        `UPDATE email_drafts
         SET status = 'sending', delivery_status = 'sending', last_error = '', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(existingDraft.id);
    this.db
      .prepare(
        `UPDATE prospects
         SET status = 'sending', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(existingDraft.prospect_id);

    const idempotencyKey =
      existingDraft.idempotency_key || `draft-${existingDraft.id}-${Date.now()}`;

    let mode: 'n8n_webhook' | 'gmail_api' = 'gmail_api';
    let succeeded = false;
    let runStatus = 'dispatched';
    let detail = '';
    let providerMessageId = '';
    let providerThreadId = '';
    let sentAt = new Date().toISOString();

    if (webhookUrl) {
      mode = 'n8n_webhook';
      try {
        const response = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prospect: existingProspect,
            draft: existingDraft,
            idempotency_key: idempotencyKey,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) {
          succeeded = true;
          runStatus = 'dispatched';
          detail = `Dispatched via n8n webhook (${response.status})`;
        } else {
          succeeded = false;
          runStatus = 'failed';
          detail = `n8n webhook returned HTTP ${response.status}`;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        succeeded = false;
        runStatus = 'failed';
        detail = `n8n webhook request failed: ${message}`;
      }
    } else {
      mode = 'gmail_api';
      try {
        const gmailResult = await sendViaGmail(
          {
            to: existingProspect.email,
            subject: existingDraft.subject,
            body: existingDraft.body,
          },
          this.gmailDeps
        );
        succeeded = true;
        runStatus = 'dispatched';
        providerMessageId = gmailResult.providerMessageId;
        providerThreadId = gmailResult.threadId;
        sentAt = gmailResult.acceptedAt;
        detail = `Accepted by Gmail API (${gmailResult.providerMessageId}) from ${gmailResult.senderEmail}`;
      } catch (err) {
        if (err instanceof ConflictError || err instanceof ServiceUnavailableError) {
          this.db
            .prepare(
              `UPDATE email_drafts
               SET status = ?, delivery_status = ?, updated_at = datetime('now')
               WHERE id = ?`
            )
            .run(existingDraft.status, existingDraft.delivery_status ?? '', existingDraft.id);
          this.db
            .prepare(
              `UPDATE prospects
               SET status = ?, updated_at = datetime('now')
               WHERE id = ?`
            )
            .run(existingProspect.status, existingProspect.id);
          throw err;
        }
        const message = err instanceof Error ? err.message : String(err);
        succeeded = false;
        runStatus = 'failed';
        detail = `Gmail delivery failed: ${message}`;
      }
    }

    if (!succeeded) {
      this.db
        .prepare(
          `UPDATE email_drafts
           SET status = 'failed', delivery_status = 'failed', last_error = ?, idempotency_key = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(detail, idempotencyKey, existingDraft.id);

      this.db
        .prepare(
          `UPDATE prospects
           SET status = 'failed', updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(existingDraft.prospect_id);

      const runResult = this.db
        .prepare(
          `INSERT INTO workflow_runs (prospect_id, draft_id, mode, status, detail)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(existingDraft.prospect_id, existingDraft.id, mode, runStatus, detail);

      this.db
        .prepare(
          `INSERT INTO delivery_events (draft_id, prospect_id, event_type, source, detail)
           VALUES (?, ?, 'failed', ?, ?)`
        )
        .run(existingDraft.id, existingDraft.prospect_id, mode, detail);

      const prospect = this.getProspectOrThrow(existingDraft.prospect_id);
      const draft = this.getDraftOrThrow(existingDraft.id);
      const run = this.db
        .prepare('SELECT * FROM workflow_runs WHERE id = ?')
        .get(Number(runResult.lastInsertRowid)) as unknown as WorkflowRun;

      throw new BadGatewayError(detail, { prospect, draft, run });
    }

    this.db
      .prepare(
        `UPDATE email_drafts
         SET status = 'sent',
             provider_message_id = ?,
             provider_thread_id = ?,
             delivery_status = 'accepted_by_provider',
             sent_at = ?,
             idempotency_key = ?,
             last_error = '',
             updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(
        providerMessageId,
        providerThreadId,
        sentAt,
        idempotencyKey,
        existingDraft.id
      );

    this.db
      .prepare(
        `UPDATE prospects
         SET status = 'sent', updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(existingDraft.prospect_id);

    const runResult = this.db
      .prepare(
        `INSERT INTO workflow_runs (prospect_id, draft_id, mode, status, detail)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(existingDraft.prospect_id, existingDraft.id, mode, runStatus, detail);

    this.db
      .prepare(
        `INSERT INTO delivery_events (draft_id, prospect_id, event_type, provider_message_id, source, detail)
         VALUES (?, ?, 'accepted_by_provider', ?, ?, ?)`
      )
      .run(existingDraft.id, existingDraft.prospect_id, providerMessageId, mode, detail);

    const prospect = this.getProspectOrThrow(existingDraft.prospect_id);
    const draft = this.getDraftOrThrow(existingDraft.id);
    const run = this.db
      .prepare('SELECT * FROM workflow_runs WHERE id = ?')
      .get(Number(runResult.lastInsertRowid)) as unknown as WorkflowRun;

    return { prospect, draft, run };
  }

  async syncProspectToHubSpot(prospectId: number): Promise<{
    prospect: Prospect;
    contactId: string;
    action: 'created' | 'updated';
    syncedAt: string;
  }> {
    const existingProspect = this.getProspectOrThrow(prospectId);
    try {
      const result = await syncContactToHubSpot(
        {
          name: existingProspect.name,
          email: existingProspect.email,
          company: existingProspect.company,
          role: existingProspect.role,
          website: existingProspect.website,
        },
        undefined,
        this.hubspotDeps
      );

      this.db
        .prepare(
          `UPDATE prospects
           SET hubspot_contact_id = ?,
               hubspot_sync_status = 'synced',
               hubspot_sync_error = '',
               hubspot_synced_at = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(result.contactId, result.syncedAt, existingProspect.id);

      const prospect = this.getProspectOrThrow(existingProspect.id);
      return {
        prospect,
        contactId: result.contactId,
        action: result.action,
        syncedAt: result.syncedAt,
      };
    } catch (err) {
      if (err instanceof ServiceUnavailableError) {
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      this.db
        .prepare(
          `UPDATE prospects
           SET hubspot_sync_status = 'failed',
               hubspot_sync_error = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(message, existingProspect.id);

      const prospect = this.getProspectOrThrow(existingProspect.id);
      throw new BadGatewayError(message, { prospect });
    }
  }

  listSuppressionList(): { entries: SuppressionEntry[] } {
    const entries = this.db
      .prepare('SELECT * FROM suppression_list ORDER BY created_at DESC, id DESC')
      .all() as unknown as SuppressionEntry[];
    return { entries };
  }

  addSuppression(
    emailInput: unknown,
    reasonInput: unknown,
    sourceInput: unknown = 'manual'
  ): { entry: SuppressionEntry } {
    const email = requireNonEmptyString(emailInput, 'email').toLowerCase();
    if (!EMAIL_REGEX.test(email)) {
      throw new ValidationError('Field "email" must be a valid email address.');
    }
    const reason = requireNonEmptyString(reasonInput, 'reason');
    const source = optionalString(sourceInput) || 'manual';

    this.db
      .prepare(
        `INSERT INTO suppression_list (email, reason, source)
         VALUES (?, ?, ?)
         ON CONFLICT(email) DO UPDATE SET
           reason = excluded.reason,
           source = excluded.source`
      )
      .run(email, reason, source);

    const entry = this.db
      .prepare('SELECT * FROM suppression_list WHERE email = ?')
      .get(email) as unknown as SuppressionEntry;

    return { entry };
  }

  recordProviderEvent(input: RecordProviderEventInput): {
    prospect: Prospect;
    draft: EmailDraft;
    event: DeliveryEvent;
  } {
    const rawEventType = requireNonEmptyString(input.event_type, 'event_type');
    const allowedEvents: ProviderEventType[] = [
      'delivered',
      'bounced',
      'replied',
      'opt_out',
      'failed',
    ];
    if (!allowedEvents.includes(rawEventType as ProviderEventType)) {
      throw new ValidationError(
        `Field "event_type" must be one of: ${allowedEvents.join(', ')}.`
      );
    }
    const eventType = rawEventType as ProviderEventType;
    const source = optionalString(input.source) || 'provider_callback';
    const detail = optionalString(input.detail);
    const providerMessageIdInput = optionalString(input.provider_message_id);

    let draft: EmailDraft | null = null;
    if (input.draft_id !== undefined && input.draft_id !== null) {
      const draftId = Number(input.draft_id);
      if (!Number.isInteger(draftId) || draftId <= 0) {
        throw new ValidationError('Field "draft_id" must be a positive integer.');
      }
      draft = this.getDraftOrThrow(draftId);
    } else if (providerMessageIdInput) {
      const row = this.db
        .prepare('SELECT * FROM email_drafts WHERE provider_message_id = ? LIMIT 1')
        .get(providerMessageIdInput) as RawDraftRow | undefined;
      if (!row) {
        throw new NotFoundError(
          `No draft found for provider_message_id "${providerMessageIdInput}".`
        );
      }
      draft = mapDraftRow(row);
    } else if (input.prospect_id !== undefined && input.prospect_id !== null) {
      const prospectId = Number(input.prospect_id);
      if (!Number.isInteger(prospectId) || prospectId <= 0) {
        throw new ValidationError('Field "prospect_id" must be a positive integer.');
      }
      this.getProspectOrThrow(prospectId);
      draft = this.getLatestDraft(prospectId);
      if (!draft) {
        throw new NotFoundError(`Prospect ${prospectId} has no draft.`);
      }
    } else {
      throw new ValidationError(
        'One of "draft_id", "provider_message_id", or "prospect_id" is required.'
      );
    }

    const prospect = this.getProspectOrThrow(draft.prospect_id);
    const providerMessageId = providerMessageIdInput || draft.provider_message_id || '';

    if (eventType === 'delivered') {
      this.db
        .prepare(
          `UPDATE email_drafts
           SET delivery_status = 'delivered', updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(draft.id);
    } else if (eventType === 'bounced') {
      this.db
        .prepare(
          `UPDATE email_drafts
           SET status = 'bounced', delivery_status = 'bounced', updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(draft.id);
      this.db
        .prepare(
          `UPDATE prospects
           SET status = 'bounced', updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(prospect.id);
      this.addSuppression(prospect.email, 'bounced', source);
    } else if (eventType === 'replied') {
      this.db
        .prepare(
          `UPDATE email_drafts
           SET status = 'replied', delivery_status = 'replied', updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(draft.id);
      this.db
        .prepare(
          `UPDATE prospects
           SET status = 'replied', updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(prospect.id);
    } else if (eventType === 'opt_out') {
      this.db
        .prepare(
          `UPDATE email_drafts
           SET delivery_status = 'opt_out', updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(draft.id);
      this.addSuppression(prospect.email, 'opt_out', source);
    } else if (eventType === 'failed') {
      this.db
        .prepare(
          `UPDATE email_drafts
           SET status = 'failed', delivery_status = 'failed', last_error = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(detail || 'Provider delivery failed', draft.id);
      this.db
        .prepare(
          `UPDATE prospects
           SET status = 'failed', updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(prospect.id);
    }

    const eventResult = this.db
      .prepare(
        `INSERT INTO delivery_events (draft_id, prospect_id, event_type, provider_message_id, source, detail)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(draft.id, prospect.id, eventType, providerMessageId, source, detail);

    const updatedProspect = this.getProspectOrThrow(prospect.id);
    const updatedDraft = this.getDraftOrThrow(draft.id);
    const event = this.db
      .prepare('SELECT * FROM delivery_events WHERE id = ?')
      .get(Number(eventResult.lastInsertRowid)) as unknown as DeliveryEvent;

    return { prospect: updatedProspect, draft: updatedDraft, event };
  }

  async checkProspectReplies(prospectId: number): Promise<{
    prospect: Prospect;
    draft: EmailDraft;
    reply: GmailThreadReplyCheckResult;
  }> {
    if (!isGmailConfigured(this.gmailDeps)) {
      throw new ServiceUnavailableError(
        'Gmail OAuth2 credentials are not configured.'
      );
    }

    const prospect = this.getProspectOrThrow(prospectId);
    const draft = this.getLatestDraft(prospect.id);
    if (!draft || !draft.provider_thread_id) {
      throw new ConflictError(
        `Prospect ${prospectId} has no sent Gmail thread ID to check for replies.`
      );
    }

    const senderEmail =
      this.gmailDeps?.senderEmail ?? getGmailConfig().senderEmail;
    const reply = await checkGmailThreadReplies(
      draft.provider_thread_id,
      senderEmail,
      this.gmailDeps
    );

    if (reply.hasReply) {
      const recorded = this.recordProviderEvent({
        draft_id: draft.id,
        prospect_id: prospect.id,
        provider_message_id: draft.provider_message_id,
        event_type: 'replied',
        source: 'gmail_thread_check',
        detail: `Reply detected from ${reply.latestReplyFrom ?? 'recipient'}`,
      });
      return {
        prospect: recorded.prospect,
        draft: recorded.draft,
        reply,
      };
    }

    return { prospect, draft, reply };
  }

  getIntegrationStatus(): IntegrationStatus {
    const aiConfig = getAIConfig();
    const openaiConfig = getOpenAIConfig();
    const gmailConfig = getGmailConfig();
    const hubspotConfig = getHubSpotConfig();

    const openaiConfigured = Boolean(
      (this.openaiDeps?.apiKey ?? openaiConfig.apiKey).trim()
    );
    const openaiModel = (this.openaiDeps?.model ?? openaiConfig.model).trim();

    const activeProvider: AIProvider =
      this.aiDeps?.provider ??
      (this.openaiDeps && !this.aiDeps ? 'openai' : aiConfig.provider);

    const aiConfigured =
      activeProvider === 'nvidia'
        ? Boolean(
            (this.aiDeps?.apiKey ?? aiConfig.nvidia.apiKey).trim() &&
              (this.aiDeps?.model ?? aiConfig.nvidia.model).trim()
          )
        : Boolean(
            (
              this.aiDeps?.apiKey ??
              this.openaiDeps?.apiKey ??
              openaiConfig.apiKey
            ).trim()
          );

    const aiModel =
      activeProvider === 'nvidia'
        ? (this.aiDeps?.model ?? aiConfig.nvidia.model).trim()
        : (this.aiDeps?.model ?? openaiModel).trim();

    const aiBaseUrl =
      activeProvider === 'nvidia'
        ? (this.aiDeps?.baseUrl ?? aiConfig.nvidia.baseUrl).trim()
        : 'https://api.openai.com/v1';

    const gmailConfigured = isGmailConfigured(this.gmailDeps);
    const senderEmail =
      (this.gmailDeps?.senderEmail ?? gmailConfig.senderEmail).trim() || null;
    const allowedCount =
      this.gmailDeps?.allowedTestRecipients !== undefined
        ? this.gmailDeps.allowedTestRecipients.filter((e) => e.trim().length > 0).length
        : gmailConfig.allowedTestRecipients.length;
    const n8nConfigured = Boolean(process.env.N8N_WEBHOOK_URL?.trim());
    const hubspotConfigured = isHubSpotConfigured(this.hubspotDeps);

    return {
      ai: {
        provider: activeProvider,
        configured: aiConfigured,
        model: aiModel,
        baseUrl: aiBaseUrl,
      },
      openai: {
        configured: openaiConfigured,
        model: openaiModel,
      },
      gmail: {
        configured: gmailConfigured,
        senderEmail,
        allowedTestRecipientsCount: allowedCount,
      },
      n8n: {
        configured: n8nConfigured,
      },
      hubspot: {
        configured: hubspotConfigured || Boolean(hubspotConfig.accessToken),
      },
    };
  }

  getActivity(): {
    approval_events: ApprovalEvent[];
    workflow_runs: WorkflowRun[];
    delivery_events: DeliveryEvent[];
  } {
    const approval_events = this.db
      .prepare('SELECT * FROM approval_events ORDER BY created_at DESC, id DESC LIMIT 50')
      .all() as unknown as ApprovalEvent[];
    const workflow_runs = this.db
      .prepare('SELECT * FROM workflow_runs ORDER BY created_at DESC, id DESC LIMIT 50')
      .all() as unknown as WorkflowRun[];
    const delivery_events = this.db
      .prepare('SELECT * FROM delivery_events ORDER BY created_at DESC, id DESC LIMIT 50')
      .all() as unknown as DeliveryEvent[];

    return { approval_events, workflow_runs, delivery_events };
  }
}
