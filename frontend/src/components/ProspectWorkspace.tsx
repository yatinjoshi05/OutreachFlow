import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Database,
  ExternalLink,
  FileSearch,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  User,
  XCircle,
} from 'lucide-react';
import type { EmailDraft, Prospect, ResearchNote } from '../types';
import { StageBadge } from './StageBadge';

interface ProspectWorkspaceProps {
  prospect: Prospect | null;
  research: ResearchNote | null;
  draft: EmailDraft | null;
  loadingDetail: boolean;
  busyAction: string | null;
  onRunResearch: (prospectId: number) => Promise<void>;
  onGenerateDraft: (prospectId: number) => Promise<void>;
  onApproveDraft: (
    draftId: number,
    subject: string,
    body: string
  ) => Promise<void>;
  onRejectDraft: (draftId: number, reason: string) => Promise<void>;
  onSendDraft: (draftId: number) => Promise<void>;
  onSyncHubSpot: (prospectId: number) => Promise<void>;
  onCheckReplies: (prospectId: number) => Promise<void>;
  onSuppressEmail: (email: string, reason: string) => Promise<void>;
}

function formatTimestamp(ts?: string): string {
  if (!ts) return '';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return ts;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function normalizeWebsiteUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function ProspectWorkspace({
  prospect,
  research,
  draft,
  loadingDetail,
  busyAction,
  onRunResearch,
  onGenerateDraft,
  onApproveDraft,
  onRejectDraft,
  onSendDraft,
  onSyncHubSpot,
  onCheckReplies,
  onSuppressEmail,
}: ProspectWorkspaceProps) {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [suppressOpen, setSuppressOpen] = useState(false);
  const [suppressReason, setSuppressReason] = useState('manual_opt_out');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setSubject(draft?.subject ?? '');
    setBody(draft?.body ?? '');
    setRejectOpen(false);
    setRejectReason('');
    setSuppressOpen(false);
    setSuppressReason('manual_opt_out');
    setLocalError(null);
  }, [prospect?.id, draft?.id, draft?.subject, draft?.body]);

  if (!prospect) {
    return (
      <section className="panel workspace-panel workspace-empty">
        <div className="empty-state">
          <div className="empty-icon-wrap">
            <User size={24} />
          </div>
          <h2 className="empty-heading">Select a prospect</h2>
          <p className="empty-copy">
            Choose a lead from the pipeline on the left or add a new prospect to
            run research, generate a personalized draft, and review before
            sending.
          </p>
        </div>
      </section>
    );
  }

  const isReplied =
    prospect.status === 'replied' || draft?.status === 'replied';
  const isSent =
    prospect.status === 'sent' || draft?.status === 'sent' || isReplied;
  const isFailed =
    !isSent && (draft?.status === 'failed' || prospect.status === 'failed');
  const isApproved =
    !isSent && (draft?.status === 'approved' || prospect.status === 'approved');
  const isRejected =
    !isSent && (draft?.status === 'rejected' || prospect.status === 'rejected');

  const canSend = Boolean(draft && (isApproved || isFailed) && !isSent);

  const step1Done = Boolean(research);
  const step2Done = Boolean(draft);
  const step3Done = isApproved || isSent;
  const step4Done = isSent;

  const websiteHref = normalizeWebsiteUrl(prospect.website);

  async function handleApprove() {
    if (!draft) return;
    if (!subject.trim() || !body.trim()) {
      setLocalError('Subject and email body cannot be empty.');
      return;
    }
    setLocalError(null);
    await onApproveDraft(draft.id, subject.trim(), body.trim());
  }

  async function handleRejectConfirm() {
    if (!draft) return;
    if (!rejectReason.trim()) {
      setLocalError('Please provide a rejection reason for the audit log.');
      return;
    }
    setLocalError(null);
    await onRejectDraft(draft.id, rejectReason.trim());
    setRejectOpen(false);
    setRejectReason('');
  }

  async function handleSuppressConfirm() {
    if (!prospect) return;
    const reason = suppressReason.trim() || 'manual_opt_out';
    setLocalError(null);
    await onSuppressEmail(prospect.email, reason);
    setSuppressOpen(false);
  }

  const hubspotStatus = prospect.hubspot_sync_status || 'not_synced';
  const hubspotFailed = hubspotStatus === 'failed';
  const hubspotSynced = hubspotStatus === 'synced';
  const isDemo =
    prospect.name.includes('[DEMO]') || prospect.notes.includes('[DEMO');

  return (
    <section className="panel workspace-panel" aria-label="Prospect Workspace">
      {/* Prospect Header */}
      <div className="workspace-header">
        <div className="workspace-identity">
          <div className="workspace-title-row">
            <h2 className="workspace-name">{prospect.name}</h2>
            {isDemo && <span className="demo-badge">DEMO</span>}
            <StageBadge status={prospect.status} />
          </div>
          <div className="workspace-meta">
            <span>
              {prospect.role ? `${prospect.role} at ` : ''}
              <strong>{prospect.company}</strong>
            </span>
            <span className="meta-sep">•</span>
            <a href={`mailto:${prospect.email}`} className="meta-link">
              <Mail size={13} />
              {prospect.email}
            </a>
            {websiteHref && (
              <>
                <span className="meta-sep">•</span>
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noreferrer"
                  className="meta-link"
                >
                  <ExternalLink size={13} />
                  {prospect.website}
                </a>
              </>
            )}
          </div>
          {prospect.notes && (
            <p className="workspace-notes">
              <span className="notes-label">Notes:</span> {prospect.notes}
            </p>
          )}
        </div>

        {/* 4-Step Pipeline Stepper */}
        <ol className="stepper" aria-label="Workflow Progress">
          <li className={`step ${step1Done ? 'step-done' : 'step-active'}`}>
            <span className="step-num">1</span>
            <span>Research</span>
          </li>
          <li
            className={`step ${
              step2Done ? 'step-done' : step1Done ? 'step-active' : ''
            }`}
          >
            <span className="step-num">2</span>
            <span>Personalize</span>
          </li>
          <li
            className={`step ${
              step3Done ? 'step-done' : step2Done ? 'step-active' : ''
            }`}
          >
            <span className="step-num">3</span>
            <span>Approve</span>
          </li>
          <li
            className={`step ${
              step4Done ? 'step-done' : isApproved ? 'step-active' : ''
            }`}
          >
            <span className="step-num">4</span>
            <span>Send</span>
          </li>
        </ol>

        {/* HubSpot CRM & Suppression Bar */}
        <div className="crm-bar">
          <div className="crm-bar-info">
            <span
              className={`crm-status-pill ${
                hubspotSynced
                  ? 'crm-status-synced'
                  : hubspotFailed
                    ? 'crm-status-failed'
                    : 'crm-status-idle'
              }`}
            >
              <Database size={13} />
              HubSpot:{' '}
              {hubspotSynced
                ? 'Synced'
                : hubspotFailed
                  ? 'Sync Failed'
                  : 'Not Synced'}
            </span>
            {prospect.hubspot_contact_id && (
              <span className="crm-meta">
                Contact ID: <code>{prospect.hubspot_contact_id}</code>
              </span>
            )}
            {prospect.hubspot_synced_at && (
              <span className="crm-meta">
                · {formatTimestamp(prospect.hubspot_synced_at)}
              </span>
            )}
            {prospect.hubspot_sync_error && (
              <span className="crm-error" title={prospect.hubspot_sync_error}>
                {prospect.hubspot_sync_error}
              </span>
            )}
          </div>

          <div className="crm-bar-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSyncHubSpot(prospect.id)}
              disabled={busyAction !== null}
            >
              {busyAction === 'hubspot' ? (
                <>
                  <Loader2 size={14} className="spin" />
                  Syncing...
                </>
              ) : (
                <>
                  <RefreshCw size={14} />
                  {hubspotFailed ? 'Retry Sync' : 'Sync to HubSpot'}
                </>
              )}
            </button>

            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              onClick={() => setSuppressOpen((prev) => !prev)}
              disabled={busyAction !== null}
            >
              <Ban size={14} />
              Suppress Email
            </button>
          </div>
        </div>

        {suppressOpen && (
          <div className="reject-box">
            <label className="field" htmlFor="suppress-reason">
              <span className="field-label">
                Suppression Reason for {prospect.email}
              </span>
              <input
                id="suppress-reason"
                name="suppress_reason"
                type="text"
                className="input"
                placeholder="e.g. manual_opt_out, unsubscribed, do_not_contact"
                value={suppressReason}
                onChange={(e) => setSuppressReason(e.target.value)}
              />
            </label>
            <div className="reject-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSuppressOpen(false)}
                disabled={busyAction !== null}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={handleSuppressConfirm}
                disabled={busyAction !== null}
              >
                {busyAction === 'suppress'
                  ? 'Suppressing...'
                  : 'Confirm Suppression'}
              </button>
            </div>
          </div>
        )}
      </div>

      {loadingDetail ? (
        <div className="workspace-loading">
          <Loader2 size={20} className="spin" />
          <span>Loading prospect workspace...</span>
        </div>
      ) : (
        <div className="workspace-steps">
          {localError && (
            <div className="alert alert-error">
              <AlertCircle size={16} />
              <span>{localError}</span>
            </div>
          )}

          {/* STEP 1: RESEARCH */}
          <div className="step-card">
            <div className="step-card-header">
              <div className="step-card-title-group">
                <span className="step-badge">Step 1</span>
                <div>
                  <h3 className="step-card-title">Account Research</h3>
                  <p className="step-card-desc">
                    Synthesize company context, pain points, and outbound
                    talking points.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onRunResearch(prospect.id)}
                disabled={busyAction !== null || isSent}
              >
                {busyAction === 'research' ? (
                  <>
                    <Loader2 size={15} className="spin" />
                    Researching...
                  </>
                ) : (
                  <>
                    <FileSearch size={15} />
                    {research ? 'Re-run Research' : 'Run Research'}
                  </>
                )}
              </button>
            </div>

            {research ? (
              <div className="research-content">
                <div className="research-status-row">
                  <span
                    className={`evidence-badge ${
                      research.evidence_status === 'sufficient'
                        ? 'evidence-sufficient'
                        : 'evidence-insufficient'
                    }`}
                  >
                    {research.evidence_status === 'sufficient'
                      ? 'Sufficient Evidence'
                      : 'Insufficient Evidence'}
                  </span>
                  {(research.researched_at || research.created_at) && (
                    <span className="card-footnote">
                      Researched{' '}
                      {formatTimestamp(
                        research.researched_at || research.created_at
                      )}
                    </span>
                  )}
                </div>

                <div className="research-summary">
                  <div className="sublabel">Executive Summary</div>
                  <p>{research.summary}</p>
                </div>

                <div className="research-columns">
                  <div className="research-box">
                    <div className="sublabel">Identified Pain Points</div>
                    {research.pain_points.length > 0 ? (
                      <ul className="bullet-list">
                        {research.pain_points.map((pt, idx) => (
                          <li key={idx}>{pt}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted-text">No pain points recorded.</p>
                    )}
                  </div>
                  <div className="research-box">
                    <div className="sublabel">Talking Points</div>
                    {research.talking_points.length > 0 ? (
                      <ul className="bullet-list">
                        {research.talking_points.map((tp, idx) => (
                          <li key={idx}>{tp}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted-text">No talking points recorded.</p>
                    )}
                  </div>
                </div>

                {(research.observed_facts.length > 0 ||
                  research.inferred_signals.length > 0) && (
                  <div className="research-columns">
                    <div className="research-box">
                      <div className="sublabel">Observed Facts</div>
                      {research.observed_facts.length > 0 ? (
                        <ul className="bullet-list">
                          {research.observed_facts.map((fact, idx) => (
                            <li key={idx}>{fact}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="muted-text">No observed facts.</p>
                      )}
                    </div>
                    <div className="research-box">
                      <div className="sublabel">Inferred Signals</div>
                      {research.inferred_signals.length > 0 ? (
                        <ul className="bullet-list">
                          {research.inferred_signals.map((sig, idx) => (
                            <li key={idx}>{sig}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="muted-text">No inferred signals.</p>
                      )}
                    </div>
                  </div>
                )}

                {research.source_urls.length > 0 && (
                  <div className="research-box">
                    <div className="sublabel">Source URLs</div>
                    <ul className="source-url-list">
                      {research.source_urls.map((url, idx) => {
                        const href = normalizeWebsiteUrl(url);
                        return (
                          <li key={idx}>
                            <a
                              href={href}
                              target="_blank"
                              rel="noreferrer"
                              className="meta-link"
                            >
                              <ExternalLink size={12} />
                              {url}
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                <div className="card-footnote">
                  Source: {research.source || 'AI Research'}
                  {(research.researched_at || research.created_at) &&
                    ` · ${formatTimestamp(research.researched_at || research.created_at)}`}
                </div>
              </div>
            ) : (
              <div className="step-placeholder">
                Click <strong>Run Research</strong> to analyze {prospect.company}{' '}
                before drafting outreach.
              </div>
            )}
          </div>

          {/* STEP 2: PERSONALIZE */}
          <div className="step-card">
            <div className="step-card-header">
              <div className="step-card-title-group">
                <span className="step-badge">Step 2</span>
                <div>
                  <h3 className="step-card-title">Personalize Outreach</h3>
                  <p className="step-card-desc">
                    Generate a tailored email draft grounded in research notes.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onGenerateDraft(prospect.id)}
                disabled={busyAction !== null || isSent}
              >
                {busyAction === 'draft' ? (
                  <>
                    <Loader2 size={15} className="spin" />
                    Generating...
                  </>
                ) : (
                  <>
                    <Sparkles size={15} />
                    {draft ? 'Regenerate Draft' : 'Generate Email Draft'}
                  </>
                )}
              </button>
            </div>

            {draft?.personalization_rationale ? (
              <div className="rationale-callout">
                <div className="sublabel">Personalization Rationale</div>
                <p>{draft.personalization_rationale}</p>
                {(draft.model || draft.generated_at) && (
                  <div className="rationale-meta">
                    {draft.model && <span>Model: <code>{draft.model}</code></span>}
                    {draft.generated_at && (
                      <span>
                        {draft.model ? ' · ' : ''}Generated{' '}
                        {formatTimestamp(draft.generated_at)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="step-placeholder">
                {research
                  ? 'Research is ready. Click Generate Email Draft to create a personalized message.'
                  : 'Run research first (or generate directly) to see personalization rationale.'}
              </div>
            )}
          </div>

          {/* STEP 3: HUMAN APPROVAL */}
          <div className="step-card">
            <div className="step-card-header">
              <div className="step-card-title-group">
                <span className="step-badge">Step 3</span>
                <div>
                  <h3 className="step-card-title">Human Approval</h3>
                  <p className="step-card-desc">
                    Review and edit the subject &amp; body before approving for
                    delivery.
                  </p>
                </div>
              </div>
              {draft && (
                <span
                  className={`approval-pill ${
                    isSent
                      ? 'approval-sent'
                      : isApproved
                        ? 'approval-approved'
                        : isRejected
                          ? 'approval-rejected'
                          : 'approval-pending'
                  }`}
                >
                  <ShieldCheck size={14} />
                  {isSent
                    ? 'Sent'
                    : isApproved
                      ? 'Approved'
                      : isRejected
                        ? 'Rejected'
                        : 'Pending Review'}
                </span>
              )}
            </div>

            {draft ? (
              <div className="approval-editor">
                <label className="field" htmlFor="draft-subject">
                  <span className="field-label">Subject</span>
                  <input
                    id="draft-subject"
                    name="subject"
                    type="text"
                    className="input"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    disabled={isSent || busyAction !== null}
                    placeholder="Email subject line"
                  />
                </label>

                <label className="field" htmlFor="draft-body">
                  <span className="field-label">Email Body</span>
                  <textarea
                    id="draft-body"
                    name="body"
                    className="textarea email-body-textarea"
                    rows={8}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    disabled={isSent || busyAction !== null}
                    placeholder="Personalized email content..."
                  />
                </label>

                <div className="email-preview-box">
                  <div className="sublabel">Message Preview</div>
                  <div className="preview-header-line">
                    <span className="preview-key">To:</span>{' '}
                    <span>
                      {prospect.name} &lt;{prospect.email}&gt;
                    </span>
                  </div>
                  <div className="preview-header-line">
                    <span className="preview-key">Subject:</span>{' '}
                    <strong>{subject || '(no subject)'}</strong>
                  </div>
                  <div className="preview-body">
                    {body || '(empty message body)'}
                  </div>
                </div>

                {draft.claim_evidence_map && draft.claim_evidence_map.length > 0 && (
                  <div className="claim-evidence-box">
                    <div className="sublabel">Claim-by-Claim Evidence Map</div>
                    <ul className="claim-evidence-list">
                      {draft.claim_evidence_map.map((item, idx) => {
                        const badgeClass =
                          item.evidence_type === 'verified_fact'
                            ? 'claim-badge claim-badge-verified'
                            : item.evidence_type === 'supplied_prospect_field'
                              ? 'claim-badge claim-badge-supplied'
                              : 'claim-badge claim-badge-hypothesis';
                        const badgeLabel =
                          item.evidence_type === 'verified_fact'
                            ? 'Verified Fact'
                            : item.evidence_type === 'supplied_prospect_field'
                              ? 'User-Supplied Field'
                              : 'Hypothesis';
                        const isHttpUrl = /^https?:\/\//i.test(item.source);

                        return (
                          <li
                            key={`${idx}-${item.evidence_type}`}
                            className={`claim-evidence-item ${
                              !item.supported ? 'claim-evidence-unsupported' : ''
                            }`}
                          >
                            <div className="claim-evidence-top">
                              <span className={badgeClass}>{badgeLabel}</span>
                              {item.source &&
                                (isHttpUrl ? (
                                  <a
                                    href={item.source}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="claim-source-link"
                                  >
                                    <ExternalLink size={11} />
                                    {item.source}
                                  </a>
                                ) : (
                                  <span className="claim-source-meta">
                                    Source: <code>{item.source}</code>
                                  </span>
                                ))}
                              {!item.supported && (
                                <span className="claim-unsupported-flag">
                                  Unsupported
                                </span>
                              )}
                            </div>
                            <p className="claim-evidence-text">{item.claim}</p>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {!isSent && (
                  <div className="approval-actions">
                    <button
                      type="button"
                      className="btn btn-success"
                      onClick={handleApprove}
                      disabled={busyAction !== null}
                    >
                      {busyAction === 'approve' ? (
                        <>
                          <Loader2 size={15} className="spin" />
                          Approving...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={15} />
                          Approve Draft
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      className="btn btn-danger-outline"
                      onClick={() => setRejectOpen((prev) => !prev)}
                      disabled={busyAction !== null}
                    >
                      <XCircle size={15} />
                      Reject
                    </button>
                  </div>
                )}

                {rejectOpen && !isSent && (
                  <div className="reject-box">
                    <label className="field" htmlFor="reject-reason">
                      <span className="field-label">
                        Rejection Reason <span className="required">*</span>
                      </span>
                      <input
                        id="reject-reason"
                        name="reject_reason"
                        type="text"
                        className="input"
                        placeholder="e.g. Tone too formal, wrong product angle..."
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                      />
                    </label>
                    <div className="reject-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setRejectOpen(false);
                          setRejectReason('');
                        }}
                        disabled={busyAction !== null}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={handleRejectConfirm}
                        disabled={busyAction !== null}
                      >
                        {busyAction === 'reject'
                          ? 'Rejecting...'
                          : 'Confirm Rejection'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="step-placeholder">
                No email draft yet. Complete Step 2 to review and approve.
              </div>
            )}
          </div>

          {/* STEP 4: SEND */}
          <div className="step-card step-card-send">
            <div className="step-card-header">
              <div className="step-card-title-group">
                <span className="step-badge">Step 4</span>
                <div>
                  <h3 className="step-card-title">Send Approved Email</h3>
                  <p className="step-card-desc">
                    Delivery is strictly gated until a human reviewer approves
                    the draft.
                  </p>
                </div>
              </div>

              {isSent ? (
                <div className="send-actions-group">
                  <div className="sent-confirmation-badge">
                    <CheckCircle2 size={16} />
                    <span>
                      {isReplied ? 'Reply Received' : 'Email Sent'}
                      {(draft?.sent_at || draft?.updated_at)
                        ? ` · ${formatTimestamp(draft.sent_at || draft.updated_at)}`
                        : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onCheckReplies(prospect.id)}
                    disabled={busyAction !== null}
                  >
                    {busyAction === 'replies' ? (
                      <>
                        <Loader2 size={14} className="spin" />
                        Checking...
                      </>
                    ) : (
                      <>
                        <RefreshCw size={14} />
                        Check Replies
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => draft && onSendDraft(draft.id)}
                  disabled={!canSend || busyAction !== null}
                  title={
                    canSend
                      ? isFailed
                        ? 'Retry sending approved email'
                        : 'Send approved email'
                      : 'Approve the draft in Step 3 before sending'
                  }
                >
                  {busyAction === 'send' ? (
                    <>
                      <Loader2 size={15} className="spin" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <Send size={15} />
                      {isFailed ? 'Retry Send' : 'Send Approved Email'}
                    </>
                  )}
                </button>
              )}
            </div>

            {draft &&
              (draft.delivery_status ||
                draft.provider_message_id ||
                draft.sent_at ||
                draft.last_error) && (
                <div className="delivery-meta-box">
                  <div className="delivery-meta-grid">
                    {draft.delivery_status && (
                      <div className="delivery-meta-item">
                        <span className="sublabel">Delivery Status</span>
                        <code>{draft.delivery_status}</code>
                      </div>
                    )}
                    {draft.provider_message_id && (
                      <div className="delivery-meta-item">
                        <span className="sublabel">Provider Message ID</span>
                        <code>{draft.provider_message_id}</code>
                      </div>
                    )}
                    {draft.sent_at && (
                      <div className="delivery-meta-item">
                        <span className="sublabel">Sent At</span>
                        <span>{formatTimestamp(draft.sent_at)}</span>
                      </div>
                    )}
                  </div>
                  {draft.last_error && (
                    <div className="alert alert-error">
                      <AlertCircle size={15} />
                      <span>Last Error: {draft.last_error}</span>
                    </div>
                  )}
                </div>
              )}

            {!isSent && !canSend && (
              <div className="send-guard-note">
                {isRejected
                  ? 'This draft was rejected. Edit and approve the draft or regenerate to unlock sending.'
                  : 'Waiting for human approval in Step 3.'}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
