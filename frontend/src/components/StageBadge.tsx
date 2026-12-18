import type { ProspectStatus } from '../types';

const STAGE_META: Record<
  ProspectStatus,
  { label: string; className: string; dotClass: string }
> = {
  new: {
    label: 'New',
    className: 'badge badge-new',
    dotClass: 'dot-new',
  },
  researched: {
    label: 'Researched',
    className: 'badge badge-researched',
    dotClass: 'dot-researched',
  },
  drafted: {
    label: 'Pending Approval',
    className: 'badge badge-drafted',
    dotClass: 'dot-drafted',
  },
  approved: {
    label: 'Approved',
    className: 'badge badge-approved',
    dotClass: 'dot-approved',
  },
  queued: {
    label: 'Queued',
    className: 'badge badge-approved',
    dotClass: 'dot-approved',
  },
  sending: {
    label: 'Sending',
    className: 'badge badge-approved',
    dotClass: 'dot-approved',
  },
  rejected: {
    label: 'Rejected',
    className: 'badge badge-rejected',
    dotClass: 'dot-rejected',
  },
  failed: {
    label: 'Failed',
    className: 'badge badge-rejected',
    dotClass: 'dot-rejected',
  },
  bounced: {
    label: 'Bounced',
    className: 'badge badge-rejected',
    dotClass: 'dot-rejected',
  },
  sent: {
    label: 'Sent',
    className: 'badge badge-sent',
    dotClass: 'dot-sent',
  },
  replied: {
    label: 'Replied',
    className: 'badge badge-sent',
    dotClass: 'dot-sent',
  },
};

export function StageBadge({ status }: { status: ProspectStatus }) {
  const meta = STAGE_META[status] ?? STAGE_META.new;
  return (
    <span className={meta.className}>
      <span className={`badge-dot ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}
