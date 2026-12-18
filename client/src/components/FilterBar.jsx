import {
  ENVIRONMENTS,
  ENVIRONMENT_LABELS,
  STATUSES,
  STATUS_LABELS,
} from '../constants/release.js';

export function FilterBar({
  filters,
  onChange,
  onReset,
  onRefresh,
  isRefreshing,
}) {
  const hasFilters = Boolean(
    filters.service.trim() || filters.environment || filters.status
  );

  return (
    <section className="filter-bar" aria-label="Filter releases">
      <div className="filter-bar__field filter-bar__field--search">
        <label htmlFor="filter-service" className="filter-bar__label">
          Service
        </label>
        <input
          id="filter-service"
          type="search"
          className="input"
          placeholder="Search by service name..."
          value={filters.service}
          onChange={(e) => onChange({ ...filters, service: e.target.value })}
        />
      </div>

      <div className="filter-bar__field">
        <label htmlFor="filter-environment" className="filter-bar__label">
          Environment
        </label>
        <select
          id="filter-environment"
          className="select"
          value={filters.environment}
          onChange={(e) =>
            onChange({ ...filters, environment: e.target.value })
          }
        >
          <option value="">All environments</option>
          {ENVIRONMENTS.map((env) => (
            <option key={env} value={env}>
              {ENVIRONMENT_LABELS[env]}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-bar__field">
        <label htmlFor="filter-status" className="filter-bar__label">
          Status
        </label>
        <select
          id="filter-status"
          className="select"
          value={filters.status}
          onChange={(e) => onChange({ ...filters, status: e.target.value })}
        >
          <option value="">All statuses</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-bar__actions">
        {hasFilters && (
          <button
            type="button"
            className="btn btn--ghost"
            onClick={onReset}
          >
            Clear filters
          </button>
        )}
        <button
          type="button"
          className="btn btn--secondary"
          onClick={onRefresh}
          disabled={isRefreshing}
        >
          {isRefreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
    </section>
  );
}
