import { ENVIRONMENTS, ENVIRONMENT_LABELS } from '../constants/release.js';

export function FilterBar({
  filters,
  onChange,
  onReset,
  onRefresh,
  isRefreshing,
  searchInputRef,
}) {
  const hasFilters = Boolean(
    filters.service.trim() || filters.environment || filters.status
  );

  return (
    <section className="filter-bar" aria-label="Filter releases">
      <div className="filter-bar__search">
        <svg
          className="filter-bar__search-icon"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="7"
            cy="7"
            r="4.75"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M10.75 10.75L14 14"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
        <label htmlFor="filter-service" className="sr-only">
          Filter by service name
        </label>
        <input
          ref={searchInputRef}
          id="filter-service"
          type="text"
          className="filter-bar__input"
          placeholder="Filter by service…"
          value={filters.service}
          onChange={(e) => onChange({ ...filters, service: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              if (filters.service) {
                onChange({ ...filters, service: '' });
              } else {
                e.currentTarget.blur();
              }
            }
          }}
        />
        {filters.service ? (
          <button
            type="button"
            className="filter-bar__clear-input"
            onClick={() => {
              onChange({ ...filters, service: '' });
              searchInputRef?.current?.focus();
            }}
            aria-label="Clear service search"
          >
            ✕
          </button>
        ) : (
          <kbd className="kbd-hint" aria-hidden="true">
            Ctrl K
          </kbd>
        )}
      </div>

      <div className="filter-bar__controls">
        <label htmlFor="filter-environment" className="sr-only">
          Environment
        </label>
        <select
          id="filter-environment"
          className="select select--compact"
          value={filters.environment}
          onChange={(e) =>
            onChange({ ...filters, environment: e.target.value })
          }
          aria-label="Filter by environment"
        >
          <option value="">All environments</option>
          {ENVIRONMENTS.map((env) => (
            <option key={env} value={env}>
              {ENVIRONMENT_LABELS[env]}
            </option>
          ))}
        </select>

        {hasFilters && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onReset}
          >
            Clear
          </button>
        )}

        <button
          type="button"
          className="btn btn--secondary btn--sm"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="Refresh releases"
        >
          <svg
            className={`icon-refresh ${isRefreshing ? 'icon-spin' : ''}`}
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M13.5 8a5.5 5.5 0 1 1-1.35-3.6M13.5 2.5v2.75H10.75"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>{isRefreshing ? 'Syncing…' : 'Refresh'}</span>
        </button>
      </div>
    </section>
  );
}
