import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  Plus,
  RefreshCw,
  SendHorizontal,
} from 'lucide-react';
import {
  approveDraft,
  checkReplies,
  createProspect,
  fetchActivity,
  fetchIntegrationStatus,
  fetchProspectDetail,
  fetchProspects,
  generateDraft,
  rejectDraft,
  runResearch,
  sendDraft,
  suppressEmail,
  syncHubSpot,
} from './api/client';
import { ActivityLog } from './components/ActivityLog';
import { AddProspectModal } from './components/AddProspectModal';
import { KpiBar } from './components/KpiBar';
import { PipelineList } from './components/PipelineList';
import { ProspectWorkspace } from './components/ProspectWorkspace';
import type {
  ActivityFeed,
  CreateProspectInput,
  EmailDraft,
  IntegrationStatus,
  Prospect,
  ResearchNote,
  StageFilter,
} from './types';

export function App() {
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedProspect, setSelectedProspect] = useState<Prospect | null>(
    null
  );
  const [research, setResearch] = useState<ResearchNote | null>(null);
  const [draft, setDraft] = useState<EmailDraft | null>(null);

  const [activity, setActivity] = useState<ActivityFeed>({
    approval_events: [],
    workflow_runs: [],
    delivery_events: [],
  });
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(
    null
  );

  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [banner, setBanner] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const loadProspectList = useCallback(async (preferredId?: number | null) => {
    const list = await fetchProspects();
    setProspects(list);
    setSelectedId((prev) => {
      if (preferredId !== undefined && preferredId !== null) {
        return preferredId;
      }
      if (prev !== null && list.some((p) => p.id === prev)) {
        return prev;
      }
      return list[0]?.id ?? null;
    });
  }, []);

  const loadActivityFeed = useCallback(async () => {
    setLoadingActivity(true);
    try {
      const feed = await fetchActivity();
      setActivity(feed);
    } finally {
      setLoadingActivity(false);
    }
  }, []);

  const loadDetail = useCallback(async (id: number) => {
    setLoadingDetail(true);
    try {
      const detail = await fetchProspectDetail(id);
      setSelectedProspect(detail.prospect);
      setResearch(detail.research);
      setDraft(detail.draft);
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to load prospect details.',
      });
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  const loadIntegrationStatus = useCallback(async () => {
    try {
      const status = await fetchIntegrationStatus();
      setIntegrations(status);
    } catch {
      // Non-fatal: keep previous or null status
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setBanner(null);
    try {
      await Promise.all([
        loadProspectList(),
        loadActivityFeed(),
        loadIntegrationStatus(),
      ]);
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to reach OutreachFlow API on /api.',
      });
    } finally {
      setLoadingInitial(false);
    }
  }, [loadProspectList, loadActivityFeed, loadIntegrationStatus]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (selectedId === null) {
      setSelectedProspect(null);
      setResearch(null);
      setDraft(null);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  async function handleCreateProspect(input: CreateProspectInput) {
    const created = await createProspect(input);
    await Promise.all([loadProspectList(created.id), loadActivityFeed()]);
    setStageFilter('all');
    setBanner({
      type: 'success',
      text: `Added ${created.name} (${created.company}) to pipeline.`,
    });
  }

  async function handleRunResearch(prospectId: number) {
    setBusyAction('research');
    setBanner(null);
    try {
      await runResearch(prospectId);
      await Promise.all([
        loadDetail(prospectId),
        loadProspectList(prospectId),
        loadActivityFeed(),
      ]);
      setBanner({ type: 'success', text: 'Account research completed.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Research failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateDraft(prospectId: number) {
    setBusyAction('draft');
    setBanner(null);
    try {
      await generateDraft(prospectId);
      await Promise.all([
        loadDetail(prospectId),
        loadProspectList(prospectId),
        loadActivityFeed(),
      ]);
      setBanner({
        type: 'success',
        text: 'Personalized email draft generated.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Draft generation failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApproveDraft(
    draftId: number,
    subject: string,
    body: string
  ) {
    if (selectedId === null) return;
    setBusyAction('approve');
    setBanner(null);
    try {
      await approveDraft(draftId, { subject, body });
      await Promise.all([
        loadDetail(selectedId),
        loadProspectList(selectedId),
        loadActivityFeed(),
      ]);
      setBanner({
        type: 'success',
        text: 'Draft approved. Ready to send in Step 4.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Approval failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRejectDraft(draftId: number, reason: string) {
    if (selectedId === null) return;
    setBusyAction('reject');
    setBanner(null);
    try {
      await rejectDraft(draftId, { reason });
      await Promise.all([
        loadDetail(selectedId),
        loadProspectList(selectedId),
        loadActivityFeed(),
      ]);
      setBanner({ type: 'success', text: 'Draft rejected and logged.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Rejection failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendDraft(draftId: number) {
    if (selectedId === null) return;
    setBusyAction('send');
    setBanner(null);
    try {
      await sendDraft(draftId);
      await Promise.all([
        loadDetail(selectedId),
        loadProspectList(selectedId),
        loadActivityFeed(),
      ]);
      setBanner({
        type: 'success',
        text: 'Approved email sent successfully.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Sending email failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncHubSpot(prospectId: number) {
    setBusyAction('hubspot');
    setBanner(null);
    try {
      const res = await syncHubSpot(prospectId);
      await Promise.all([
        loadDetail(prospectId),
        loadProspectList(prospectId),
        loadActivityFeed(),
      ]);
      setBanner({
        type: 'success',
        text: `HubSpot contact ${res.action} (ID: ${res.contactId}).`,
      });
    } catch (err) {
      await Promise.all([
        loadDetail(prospectId),
        loadProspectList(prospectId),
      ]);
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'HubSpot sync failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCheckReplies(prospectId: number) {
    setBusyAction('replies');
    setBanner(null);
    try {
      const res = await checkReplies(prospectId);
      await Promise.all([
        loadDetail(prospectId),
        loadProspectList(prospectId),
        loadActivityFeed(),
      ]);
      setBanner({
        type: 'success',
        text: res.reply.hasReply
          ? `Reply detected (${res.reply.replyCount}) from ${res.reply.latestReplyFrom ?? 'recipient'}.`
          : 'No replies detected on this thread yet.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Reply check failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSuppressEmail(email: string, reason: string) {
    setBusyAction('suppress');
    setBanner(null);
    try {
      await suppressEmail(email, reason);
      if (selectedId !== null) {
        await Promise.all([loadDetail(selectedId), loadActivityFeed()]);
      }
      setBanner({
        type: 'success',
        text: `${email} added to suppression list (${reason}).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Suppression failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLoadDemoSample() {
    setBusyAction('demo');
    setBanner(null);
    try {
      const created = await createProspect({
        name: '[DEMO] Jordan Blake',
        email: 'demo-recipient@example.com',
        company: 'Example Domain',
        role: 'VP of Revenue Operations',
        website: 'https://example.com',
        notes:
          '[DEMO SAMPLE] Controlled prospect for live Research -> NVIDIA NIM -> Human Approval -> Gmail demo.',
      });
      await Promise.all([loadProspectList(created.id), loadActivityFeed()]);
      setStageFilter('all');
      setBanner({
        type: 'success',
        text: `Loaded [DEMO] sample prospect "${created.name}" (${created.company}) for end-to-end demo.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Failed to load demo sample.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  const activeProspect =
    selectedProspect ?? prospects.find((p) => p.id === selectedId) ?? null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <SendHorizontal size={18} />
            </div>
            <div>
              <h1 className="brand-title">OutreachFlow</h1>
              <p className="brand-subtitle">
                Human-in-the-Loop Outbound Workspace
              </p>
            </div>
          </div>

          <div className="integration-pills" aria-label="Integration Status">
            {(() => {
              const aiProvider = integrations?.ai?.provider ?? 'openai';
              const aiLabel = aiProvider === 'nvidia' ? 'NVIDIA NIM' : 'OpenAI';
              const aiConfigured =
                integrations?.ai?.configured ??
                integrations?.openai.configured ??
                false;
              const aiModel =
                integrations?.ai?.model || integrations?.openai.model || '';
              return [
                {
                  key: 'ai',
                  label: aiLabel,
                  configured: aiConfigured,
                  detail: aiModel
                    ? `Provider: ${aiLabel} | Model: ${aiModel}`
                    : undefined,
                },
                {
                  key: 'gmail',
                  label: 'Gmail',
                  configured: integrations?.gmail.configured ?? false,
                  detail: integrations?.gmail.senderEmail
                    ? `Sender: ${integrations.gmail.senderEmail}`
                    : undefined,
                },
                {
                  key: 'n8n',
                  label: 'n8n',
                  configured: integrations?.n8n.configured ?? false,
                },
                {
                  key: 'hubspot',
                  label: 'HubSpot',
                  configured: integrations?.hubspot.configured ?? false,
                },
              ];
            })().map((item) => (
              <span
                key={item.key}
                className={`integration-pill ${
                  item.configured
                    ? 'integration-pill-ok'
                    : 'integration-pill-off'
                }`}
                title={
                  item.detail ??
                  `${item.label}: ${
                    item.configured ? 'Configured' : 'Not Configured'
                  }`
                }
              >
                <span className="integration-dot" />
                <span className="integration-name">{item.label}</span>
                <span className="integration-state">
                  {item.configured ? 'Configured' : 'Not Configured'}
                </span>
              </span>
            ))}
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleLoadDemoSample()}
              disabled={busyAction !== null}
              title="Insert a controlled [DEMO] sample prospect"
            >
              <FlaskConical size={15} />
              {busyAction === 'demo' ? 'Loading Demo...' : 'Load Demo Sample'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void refreshAll()}
              disabled={loadingInitial}
            >
              <RefreshCw
                size={15}
                className={loadingInitial ? 'spin' : undefined}
              />
              Refresh
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setModalOpen(true)}
            >
              <Plus size={16} />
              Add Prospect
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {banner && (
          <div
            className={`alert ${
              banner.type === 'error' ? 'alert-error' : 'alert-success'
            }`}
            role="status"
          >
            {banner.type === 'error' ? (
              <AlertCircle size={16} />
            ) : (
              <CheckCircle2 size={16} />
            )}
            <span>{banner.text}</span>
            <button
              type="button"
              className="alert-dismiss"
              onClick={() => setBanner(null)}
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}

        <KpiBar
          prospects={prospects}
          activeFilter={stageFilter}
          onSelectFilter={setStageFilter}
        />

        <div className="workspace-grid">
          <PipelineList
            prospects={prospects}
            selectedId={selectedId}
            stageFilter={stageFilter}
            searchQuery={searchQuery}
            onSelectProspect={(id) => setSelectedId(id)}
            onChangeStageFilter={setStageFilter}
            onChangeSearchQuery={setSearchQuery}
          />

          <ProspectWorkspace
            prospect={activeProspect}
            research={research}
            draft={draft}
            loadingDetail={loadingDetail}
            busyAction={busyAction}
            onRunResearch={handleRunResearch}
            onGenerateDraft={handleGenerateDraft}
            onApproveDraft={handleApproveDraft}
            onRejectDraft={handleRejectDraft}
            onSendDraft={handleSendDraft}
            onSyncHubSpot={handleSyncHubSpot}
            onCheckReplies={handleCheckReplies}
            onSuppressEmail={handleSuppressEmail}
          />
        </div>

        <ActivityLog
          activity={activity}
          loading={loadingActivity}
          onSelectProspect={(id) => setSelectedId(id)}
        />
      </main>

      <AddProspectModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleCreateProspect}
      />
    </div>
  );
}

export default App;
