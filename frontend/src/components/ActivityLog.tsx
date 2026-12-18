import { useState } from 'react';
import { Activity, CheckCircle2, MailCheck, Workflow, XCircle } from 'lucide-react';
import type {
  ActivityFeed,
  ApprovalEvent,
  DeliveryEvent,
  WorkflowRun,
} from '../types';

interface ActivityLogProps {
  activity: ActivityFeed;
  loading: boolean;
  onSelectProspect?: (prospectId: number) => void;
}

type ActivityTab = 'all' | 'approvals' | 'workflows' | 'delivery';

type CombinedItem =
  | {
      kind: 'approval';
      sortTime: number;
      data: ApprovalEvent;
    }
  | {
      kind: 'workflow';
      sortTime: number;
      data: WorkflowRun;
    }
  | {
      kind: 'delivery';
      sortTime: number;
      data: DeliveryEvent;
    };

function parseTimestamp(ts?: string): number {
  if (!ts) return 0;
  const ms = new Date(ts).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function formatTime(ts?: string): string {
  if (!ts) return '—';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return ts;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ActivityLog({
  activity,
  loading,
  onSelectProspect,
}: ActivityLogProps) {
  const [tab, setTab] = useState<ActivityTab>('all');

  const combined: CombinedItem[] = [
    ...activity.approval_events.map((ev) => ({
      kind: 'approval' as const,
      sortTime: parseTimestamp(ev.created_at),
      data: ev,
    })),
    ...activity.workflow_runs.map((run) => ({
      kind: 'workflow' as const,
      sortTime: parseTimestamp(run.created_at),
      data: run,
    })),
    ...(activity.delivery_events ?? []).map((ev) => ({
      kind: 'delivery' as const,
      sortTime: parseTimestamp(ev.created_at),
      data: ev,
    })),
  ].sort((a, b) => b.sortTime - a.sortTime);

  const visibleItems = combined.filter((item) => {
    if (tab === 'approvals') return item.kind === 'approval';
    if (tab === 'workflows') return item.kind === 'workflow';
    if (tab === 'delivery') return item.kind === 'delivery';
    return true;
  });

  return (
    <section className="panel activity-panel" aria-label="Activity and Audit Log">
      <div className="panel-header activity-header">
        <div className="activity-title-group">
          <Activity size={17} className="activity-title-icon" />
          <div>
            <h2 className="panel-title">Activity &amp; Audit Log</h2>
            <p className="panel-subtitle">
              Human approval decisions and workflow execution runs
            </p>
          </div>
        </div>

        <div className="tab-group" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={`tab-btn ${tab === 'all' ? 'tab-btn-active' : ''}`}
            onClick={() => setTab('all')}
          >
            All ({combined.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'approvals'}
            className={`tab-btn ${tab === 'approvals' ? 'tab-btn-active' : ''}`}
            onClick={() => setTab('approvals')}
          >
            Approvals ({activity.approval_events.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'workflows'}
            className={`tab-btn ${tab === 'workflows' ? 'tab-btn-active' : ''}`}
            onClick={() => setTab('workflows')}
          >
            Workflows ({activity.workflow_runs.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'delivery'}
            className={`tab-btn ${tab === 'delivery' ? 'tab-btn-active' : ''}`}
            onClick={() => setTab('delivery')}
          >
            Delivery ({activity.delivery_events.length})
          </button>
        </div>
      </div>

      {loading && combined.length === 0 ? (
        <div className="activity-empty">Loading activity log...</div>
      ) : visibleItems.length === 0 ? (
        <div className="activity-empty">
          No activity recorded yet. Run research or approve a draft to see audit
          events.
        </div>
      ) : (
        <div className="activity-list">
          {visibleItems.slice(0, 25).map((item) => {
            if (item.kind === 'approval') {
              const ev = item.data;
              const approved = ev.decision === 'approved';
              return (
                <div key={`approval-${ev.id}`} className="activity-item">
                  <span
                    className={`activity-icon ${
                      approved ? 'activity-icon-approved' : 'activity-icon-rejected'
                    }`}
                  >
                    {approved ? (
                      <CheckCircle2 size={15} />
                    ) : (
                      <XCircle size={15} />
                    )}
                  </span>
                  <div className="activity-body">
                    <div className="activity-row-top">
                      <span className="activity-headline">
                        Draft #{ev.draft_id}{' '}
                        <strong>{approved ? 'approved' : 'rejected'}</strong> by{' '}
                        {ev.reviewer || 'Human Reviewer'}
                      </span>
                      <span className="activity-time">
                        {formatTime(ev.created_at)}
                      </span>
                    </div>
                    <div className="activity-meta">
                      {onSelectProspect ? (
                        <button
                          type="button"
                          className="link-inline"
                          onClick={() => onSelectProspect(ev.prospect_id)}
                        >
                          Prospect #{ev.prospect_id}
                        </button>
                      ) : (
                        <span>Prospect #{ev.prospect_id}</span>
                      )}
                      {ev.comment && (
                        <span className="activity-comment">
                          — “{ev.comment}”
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            if (item.kind === 'delivery') {
              const ev = item.data;
              const isErrorEvent =
                ev.event_type === 'failed' || ev.event_type === 'bounced';
              return (
                <div key={`delivery-${ev.id}`} className="activity-item">
                  <span
                    className={`activity-icon ${
                      isErrorEvent
                        ? 'activity-icon-rejected'
                        : 'activity-icon-delivery'
                    }`}
                  >
                    <MailCheck size={15} />
                  </span>
                  <div className="activity-body">
                    <div className="activity-row-top">
                      <span className="activity-headline">
                        Delivery <code>{ev.event_type}</code> ·{' '}
                        <span className="status-chip">{ev.source}</span>
                      </span>
                      <span className="activity-time">
                        {formatTime(ev.created_at)}
                      </span>
                    </div>
                    <div className="activity-meta">
                      {onSelectProspect ? (
                        <button
                          type="button"
                          className="link-inline"
                          onClick={() => onSelectProspect(ev.prospect_id)}
                        >
                          Prospect #{ev.prospect_id}
                        </button>
                      ) : (
                        <span>Prospect #{ev.prospect_id}</span>
                      )}
                      {ev.provider_message_id && (
                        <span>· Msg ID: {ev.provider_message_id}</span>
                      )}
                      {ev.detail && (
                        <span className="activity-comment">— {ev.detail}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            const run = item.data;
            return (
              <div key={`workflow-${run.id}`} className="activity-item">
                <span className="activity-icon activity-icon-workflow">
                  <Workflow size={15} />
                </span>
                <div className="activity-body">
                  <div className="activity-row-top">
                    <span className="activity-headline">
                      Workflow <code>{run.mode}</code> ·{' '}
                      <span className="status-chip">{run.status}</span>
                    </span>
                    <span className="activity-time">
                      {formatTime(run.created_at)}
                    </span>
                  </div>
                  <div className="activity-meta">
                    {onSelectProspect ? (
                      <button
                        type="button"
                        className="link-inline"
                        onClick={() => onSelectProspect(run.prospect_id)}
                      >
                        Prospect #{run.prospect_id}
                      </button>
                    ) : (
                      <span>Prospect #{run.prospect_id}</span>
                    )}
                    {run.detail && (
                      <span className="activity-comment">— {run.detail}</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
