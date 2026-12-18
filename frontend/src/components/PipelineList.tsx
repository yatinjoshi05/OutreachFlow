import { Building2, Search } from 'lucide-react';
import type { Prospect, StageFilter } from '../types';
import { StageBadge } from './StageBadge';

interface PipelineListProps {
  prospects: Prospect[];
  selectedId: number | null;
  stageFilter: StageFilter;
  searchQuery: string;
  onSelectProspect: (id: number) => void;
  onChangeStageFilter: (stage: StageFilter) => void;
  onChangeSearchQuery: (query: string) => void;
}

const STAGE_FILTERS: Array<{ value: StageFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'new', label: 'New' },
  { value: 'researched', label: 'Researched' },
  { value: 'drafted', label: 'Drafted' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'sent', label: 'Sent' },
];

export function PipelineList({
  prospects,
  selectedId,
  stageFilter,
  searchQuery,
  onSelectProspect,
  onChangeStageFilter,
  onChangeSearchQuery,
}: PipelineListProps) {
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filtered = prospects.filter((p) => {
    if (stageFilter !== 'all' && p.status !== stageFilter) return false;
    if (!normalizedQuery) return true;
    return (
      p.name.toLowerCase().includes(normalizedQuery) ||
      p.company.toLowerCase().includes(normalizedQuery) ||
      p.email.toLowerCase().includes(normalizedQuery) ||
      p.role.toLowerCase().includes(normalizedQuery)
    );
  });

  const stageCounts = prospects.reduce<Record<string, number>>((acc, p) => {
    acc[p.status] = (acc[p.status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <aside className="panel pipeline-panel" aria-label="Prospect Pipeline">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Pipeline</h2>
          <p className="panel-subtitle">
            {filtered.length} of {prospects.length} prospects
          </p>
        </div>
      </div>

      <div className="pipeline-controls">
        <div className="search-box">
          <Search size={15} className="search-icon" />
          <input
            id="pipeline-search"
            name="search"
            type="search"
            className="search-input"
            placeholder="Search name, company, email..."
            value={searchQuery}
            onChange={(e) => onChangeSearchQuery(e.target.value)}
            aria-label="Search prospects"
          />
        </div>

        <div className="filter-pills" role="tablist" aria-label="Stage Filter">
          {STAGE_FILTERS.map((stage) => {
            const count =
              stage.value === 'all'
                ? prospects.length
                : stageCounts[stage.value] ?? 0;
            const active = stageFilter === stage.value;
            return (
              <button
                key={stage.value}
                type="button"
                role="tab"
                aria-selected={active}
                className={`filter-pill ${active ? 'filter-pill-active' : ''}`}
                onClick={() => onChangeStageFilter(stage.value)}
              >
                <span>{stage.label}</span>
                <span className="filter-count">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="prospect-list">
        {filtered.length === 0 ? (
          <div className="empty-state-compact">
            <p className="empty-title">No prospects match</p>
            <p className="empty-desc">
              Try clearing your search or switching stage filters.
            </p>
          </div>
        ) : (
          filtered.map((prospect) => {
            const selected = prospect.id === selectedId;
            const isDemo =
              prospect.name.includes('[DEMO]') ||
              prospect.notes.includes('[DEMO');
            return (
              <button
                key={prospect.id}
                type="button"
                onClick={() => onSelectProspect(prospect.id)}
                className={`prospect-row ${selected ? 'prospect-row-selected' : ''}`}
              >
                <div className="prospect-row-top">
                  <span className="prospect-name-group">
                    <span className="prospect-name">{prospect.name}</span>
                    {isDemo && <span className="demo-badge">DEMO</span>}
                  </span>
                  <StageBadge status={prospect.status} />
                </div>
                <div className="prospect-row-meta">
                  <span className="prospect-company">
                    <Building2 size={13} />
                    {prospect.company}
                  </span>
                  {prospect.role && (
                    <span className="prospect-role">· {prospect.role}</span>
                  )}
                </div>
                <div className="prospect-email">{prospect.email}</div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
