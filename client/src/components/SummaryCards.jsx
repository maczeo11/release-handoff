import { STATUSES, STATUS_LABELS } from '../constants/release.js';

export function SummaryCards({
  releases,
  activeStatus,
  onSelectStatus,
  isLoading,
}) {
  const counts = {
    total: releases.length,
    planned: 0,
    deployed: 0,
    verified: 0,
    rolled_back: 0,
  };

  for (const release of releases) {
    if (release.status in counts) {
      counts[release.status] += 1;
    }
  }

  return (
    <nav className="status-tabs" aria-label="Filter releases by status">
      <button
        type="button"
        className={`status-tab ${activeStatus === '' ? 'status-tab--active' : ''}`}
        aria-pressed={activeStatus === ''}
        onClick={() => onSelectStatus('')}
      >
        <span className="status-tab__label">All</span>
        <span className="status-tab__count">
          {isLoading ? '—' : counts.total}
        </span>
      </button>

      {STATUSES.map((status) => {
        const isActive = activeStatus === status;
        return (
          <button
            key={status}
            type="button"
            className={`status-tab status-tab--${status} ${
              isActive ? 'status-tab--active' : ''
            }`}
            aria-pressed={isActive}
            onClick={() => onSelectStatus(isActive ? '' : status)}
          >
            <span className="status-tab__dot" aria-hidden="true" />
            <span className="status-tab__label">{STATUS_LABELS[status]}</span>
            <span className="status-tab__count">
              {isLoading ? '—' : counts[status]}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
