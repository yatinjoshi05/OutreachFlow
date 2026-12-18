import {
  CheckCircle2,
  Clock,
  FileSearch,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import type { Prospect, StageFilter } from '../types';

interface KpiBarProps {
  prospects: Prospect[];
  activeFilter: StageFilter;
  onSelectFilter: (filter: StageFilter) => void;
}

export function KpiBar({
  prospects,
  activeFilter,
  onSelectFilter,
}: KpiBarProps) {
  const counts = prospects.reduce(
    (acc, p) => {
      acc.total += 1;
      if (p.status === 'new') acc.new += 1;
      else if (p.status === 'researched') acc.researched += 1;
      else if (p.status === 'drafted') acc.drafted += 1;
      else if (p.status === 'approved') acc.approved += 1;
      else if (p.status === 'sent') acc.sent += 1;
      return acc;
    },
    { total: 0, new: 0, researched: 0, drafted: 0, approved: 0, sent: 0 }
  );

  const items: Array<{
    key: StageFilter;
    label: string;
    value: number;
    icon: typeof Users;
    tone: string;
  }> = [
    {
      key: 'all',
      label: 'Total Prospects',
      value: counts.total,
      icon: Users,
      tone: 'kpi-tone-slate',
    },
    {
      key: 'new',
      label: 'New',
      value: counts.new,
      icon: Sparkles,
      tone: 'kpi-tone-slate',
    },
    {
      key: 'researched',
      label: 'Researched',
      value: counts.researched,
      icon: FileSearch,
      tone: 'kpi-tone-sky',
    },
    {
      key: 'drafted',
      label: 'Pending Approval',
      value: counts.drafted,
      icon: Clock,
      tone: 'kpi-tone-amber',
    },
    {
      key: 'approved',
      label: 'Approved',
      value: counts.approved,
      icon: CheckCircle2,
      tone: 'kpi-tone-emerald',
    },
    {
      key: 'sent',
      label: 'Sent',
      value: counts.sent,
      icon: Send,
      tone: 'kpi-tone-indigo',
    },
  ];

  return (
    <section className="kpi-grid" aria-label="Pipeline KPIs">
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = activeFilter === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onSelectFilter(item.key)}
            className={`kpi-card ${isActive ? 'kpi-card-active' : ''}`}
          >
            <div className="kpi-card-top">
              <span className="kpi-label">{item.label}</span>
              <span className={`kpi-icon ${item.tone}`}>
                <Icon size={15} />
              </span>
            </div>
            <div className="kpi-value">{item.value}</div>
          </button>
        );
      })}
    </section>
  );
}
