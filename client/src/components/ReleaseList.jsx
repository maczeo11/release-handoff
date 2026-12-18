import {
  formatDateTime,
  formatRelativeTime,
  getChecklistStats,
} from '../constants/release.js';
import { EnvironmentBadge, StatusBadge } from './StatusBadge.jsx';

export function ReleaseList({
  releases,
  selectedId,
  onSelect,
  isLoading,
  error,
  onRetry,
  hasActiveFilters,
  onClearFilters,
  onOpenCreate,
}) {
  if (isLoading && releases.length === 0) {
    return (
      <div className="panel release-list-panel" aria-busy="true">
        <div className="panel__header">
          <h2 className="panel__title">Releases</h2>
        </div>
        <div className="skeleton-list" aria-label="Loading releases">
          {[1, 2, 3, 4].map((item) => (
            <div key={item} className="skeleton-card">
              <div className="skeleton-line skeleton-line--lg" />
              <div className="skeleton-line skeleton-line--md" />
              <div className="skeleton-line skeleton-line--sm" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error && releases.length === 0) {
    return (
      <div className="panel release-list-panel">
        <div className="panel__header">
          <h2 className="panel__title">Releases</h2>
        </div>
        <div className="state-box state-box--error" role="alert">
          <h3 className="state-box__title">Unable to load releases</h3>
          <p className="state-box__text">{error.message}</p>
          {error.code && <p className="state-box__code">Code: {error.code}</p>}
          <button type="button" className="btn btn--secondary" onClick={onRetry}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="panel release-list-panel">
      <div className="panel__header">
        <div className="panel__title-row">
          <h2 className="panel__title">Releases</h2>
          <span className="count-pill">{releases.length}</span>
        </div>
        {isLoading && (
          <span className="loading-inline" aria-live="polite">
            Updating…
          </span>
        )}
      </div>

      {error && (
        <div className="alert alert--error alert--compact" role="alert">
          <div className="alert__content">
            <span>{error.message}</span>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onRetry}
          >
            Retry
          </button>
        </div>
      )}

      {releases.length === 0 ? (
        <div className="state-box">
          <h3 className="state-box__title">
            {hasActiveFilters
              ? 'No matching releases'
              : 'No releases recorded yet'}
          </h3>
          <p className="state-box__text">
            {hasActiveFilters
              ? 'Adjust or clear your active filters to see other release handoffs.'
              : 'Record a release to track deployment status, verification checks, and handoff context.'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={onClearFilters}
            >
              Clear filters
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--primary"
              onClick={onOpenCreate}
            >
              New Release
            </button>
          )}
        </div>
      ) : (
        <ul className="release-list" aria-label="Release handoffs">
          {releases.map((release) => {
            const isSelected = release.id === selectedId;
            const stats = getChecklistStats(release.checklist);

            return (
              <li key={release.id} className="release-list__item">
                <button
                  type="button"
                  className={`release-card ${
                    isSelected ? 'release-card--selected' : ''
                  }`}
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => onSelect(release.id)}
                >
                  <div className="release-card__top">
                    <div className="release-card__identity">
                      <span className="release-card__service">
                        {release.service}
                      </span>
                      <span className="release-card__version">
                        {release.version}
                      </span>
                    </div>
                    <StatusBadge status={release.status} />
                  </div>

                  <div className="release-card__meta">
                    <EnvironmentBadge environment={release.environment} />
                    <span className="release-card__owner">
                      Owner: {release.owner}
                    </span>
                  </div>

                  <div className="release-card__bottom">
                    <span
                      className={`checklist-pill ${
                        stats.allRequiredDone ? 'checklist-pill--ready' : ''
                      }`}
                    >
                      {stats.requiredCompleted}/{stats.requiredTotal} required
                      checks
                    </span>
                    <span
                      className="release-card__time"
                      title={formatDateTime(release.createdAt)}
                    >
                      {formatRelativeTime(release.createdAt)}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
