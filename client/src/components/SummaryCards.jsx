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
    <section className="summary-grid" aria-label="Release summary counts">
      <button
        type="button"
        className={`summary-card summary-card--total ${
          activeStatus === '' ? 'summary-card--active' : ''
        }`}
        aria-pressed={activeStatus === ''}
        onClick={() => onSelectStatus('')}
      >
        <span className="summary-card__label">All releases</span>
        <span className="summary-card__value">
          {isLoading ? '—' : counts.total}
        </span>
      </button>

      {STATUSES.map((status) => {
        const isActive = activeStatus === status;
        return (
          <button
            key={status}
            type="button"
            className={`summary-card summary-card--${status} ${
              isActive ? 'summary-card--active' : ''
            }`}
            aria-pressed={isActive}
            onClick={() => onSelectStatus(isActive ? '' : status)}
          >
            <span className="summary-card__label">{STATUS_LABELS[status]}</span>
            <span className="summary-card__value">
              {isLoading ? '—' : counts[status]}
            </span>
          </button>
        );
      })}
    </section>
  );
}
