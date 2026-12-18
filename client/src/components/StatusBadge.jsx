import { ENVIRONMENT_LABELS, STATUS_LABELS } from '../constants/release.js';

export function StatusBadge({ status }) {
  const label = STATUS_LABELS[status] || status || 'Unknown';
  return (
    <span className={`badge badge--status badge--status-${status}`}>
      <span className="badge__dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function EnvironmentBadge({ environment }) {
  const label = ENVIRONMENT_LABELS[environment] || environment || 'Unknown';
  return (
    <span className={`badge badge--env badge--env-${environment}`}>
      {label}
    </span>
  );
}
