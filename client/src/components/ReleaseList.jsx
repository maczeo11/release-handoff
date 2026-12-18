import { useEffect, useRef } from 'react';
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
  const rowRefs = useRef(new Map());

  useEffect(() => {
    if (!selectedId) {
      return;
    }
    const rowEl = rowRefs.current.get(selectedId);
    if (rowEl && typeof rowEl.scrollIntoView === 'function') {
      rowEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedId]);

  if (isLoading && releases.length === 0) {
    return (
      <div className="pane release-list-pane" aria-busy="true">
        <div className="pane__header">
          <h2 className="pane__title">Releases</h2>
        </div>
        <div className="skeleton-list" aria-label="Loading releases">
          {[1, 2, 3, 4, 5].map((item) => (
            <div key={item} className="skeleton-row">
              <div className="skeleton-line skeleton-line--lg" />
              <div className="skeleton-line skeleton-line--md" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error && releases.length === 0) {
    return (
      <div className="pane release-list-pane">
        <div className="pane__header">
          <h2 className="pane__title">Releases</h2>
        </div>
        <div className="state-box state-box--error" role="alert">
          <h3 className="state-box__title">Unable to load releases</h3>
          <p className="state-box__text">{error.message}</p>
          {error.code && <p className="state-box__code">Code: {error.code}</p>}
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={onRetry}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pane release-list-pane">
      <div className="pane__header">
        <div className="pane__title-row">
          <h2 className="pane__title">Releases</h2>
          <span className="count-pill">{releases.length}</span>
        </div>
        <div className="pane__header-right">
          {isLoading ? (
            <span className="loading-inline" aria-live="polite">
              Syncing…
            </span>
          ) : (
            releases.length > 1 && (
              <span className="kbd-nav-hint" aria-hidden="true">
                <kbd className="kbd-mini">↑</kbd>
                <kbd className="kbd-mini">↓</kbd>
              </span>
            )
          )}
        </div>
      </div>

      {error && (
        <div
          className="alert alert--error alert--compact alert--flush"
          role="alert"
        >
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
              className="btn btn--secondary btn--sm"
              onClick={onClearFilters}
            >
              Clear filters
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={onOpenCreate}
            >
              + New Release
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
                  ref={(el) => {
                    if (el) {
                      rowRefs.current.set(release.id, el);
                    } else {
                      rowRefs.current.delete(release.id);
                    }
                  }}
                  type="button"
                  className={`release-row ${
                    isSelected ? 'release-row--selected' : ''
                  }`}
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => onSelect(release.id)}
                >
                  <div className="release-row__top">
                    <div className="release-row__identity">
                      <span className="release-row__service">
                        {release.service}
                      </span>
                      <span className="release-row__version">
                        {release.version}
                      </span>
                    </div>
                    <StatusBadge status={release.status} />
                  </div>

                  <div className="release-row__bottom">
                    <div className="release-row__meta">
                      <EnvironmentBadge environment={release.environment} />
                      <span className="release-row__owner">{release.owner}</span>
                    </div>

                    <div className="release-row__stats">
                      <span
                        className={`req-chip ${
                          stats.allRequiredDone ? 'req-chip--ready' : ''
                        }`}
                        title={`${stats.requiredCompleted} of ${stats.requiredTotal} required checks complete`}
                      >
                        {stats.allRequiredDone && (
                          <svg
                            width="10"
                            height="10"
                            viewBox="0 0 12 12"
                            fill="none"
                            aria-hidden="true"
                          >
                            <path
                              d="M2.5 6.25L4.75 8.5L9.5 3.5"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        )}
                        {stats.requiredCompleted}/{stats.requiredTotal} req
                      </span>
                      <span
                        className="release-row__time"
                        title={formatDateTime(release.createdAt)}
                      >
                        {formatRelativeTime(release.createdAt)}
                      </span>
                    </div>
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
