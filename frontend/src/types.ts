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

export type StageFilter = 'all' | ProspectStatus;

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
  hubspot_contact_id: string;
  hubspot_sync_status: string;
  hubspot_sync_error: string;
  hubspot_synced_at: string;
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
  source_urls: string[];
  observed_facts: string[];
  inferred_signals: string[];
  evidence_status: string;
  researched_at: string;
  created_at: string;
}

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

export interface EmailDraft {
  id: number;
  prospect_id: number;
  subject: string;
  body: string;
  personalization_rationale: string;
  claim_evidence_map: ClaimEvidenceItem[];
  status: DraftStatus;
  model: string;
  generated_at: string;
  provider_message_id: string;
  provider_thread_id: string;
  delivery_status: string;
  sent_at: string;
  last_error: string;
  idempotency_key?: string;
  created_at: string;
  updated_at: string;
}

export interface IntegrationStatus {
  ai?: {
    provider: string;
    configured: boolean;
    model: string;
    baseUrl?: string;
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

export interface SuppressionEntry {
  id: number;
  email: string;
  reason: string;
  source: string;
  created_at: string;
}

export interface ReplyCheckResult {
  hasReply: boolean;
  replyCount: number;
  latestReplyFrom?: string | null;
  latestReplySnippet?: string | null;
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
  draft_id: number | null;
  mode: 'local_dispatch' | 'n8n_webhook' | string;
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

export interface ProspectDetail {
  prospect: Prospect;
  research: ResearchNote | null;
  draft: EmailDraft | null;
  approval_events: ApprovalEvent[];
  workflow_runs: WorkflowRun[];
  delivery_events: DeliveryEvent[];
}

export interface ActivityFeed {
  approval_events: ApprovalEvent[];
  workflow_runs: WorkflowRun[];
  delivery_events: DeliveryEvent[];
}

export interface CreateProspectInput {
  name: string;
  email: string;
  company: string;
  role: string;
  website: string;
  notes: string;
}
