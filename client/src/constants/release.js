export const ENVIRONMENTS = ['development', 'staging', 'production'];

export const STATUSES = ['planned', 'deployed', 'verified', 'rolled_back'];

export const ENVIRONMENT_LABELS = {
  development: 'Development',
  staging: 'Staging',
  production: 'Production',
};

export const STATUS_LABELS = {
  planned: 'Planned',
  deployed: 'Deployed',
  verified: 'Verified',
  rolled_back: 'Rolled back',
};

export const ALLOWED_TRANSITIONS = {
  planned: ['deployed'],
  deployed: ['verified', 'rolled_back'],
  verified: ['rolled_back'],
  rolled_back: [],
};

export function isChecklistEditable(status) {
  return status === 'planned' || status === 'deployed';
}

export function getMissingRequiredChecks(checklist = []) {
  return checklist.filter((item) => item.required && !item.completed);
}

export function getChecklistStats(checklist = []) {
  const total = checklist.length;
  const completed = checklist.filter((item) => item.completed).length;
  const requiredTotal = checklist.filter((item) => item.required).length;
  const requiredCompleted = checklist.filter(
    (item) => item.required && item.completed
  ).length;

  return {
    total,
    completed,
    requiredTotal,
    requiredCompleted,
    allRequiredDone: requiredCompleted === requiredTotal,
  };
}

export function isValidHttpsUrl(value) {
  if (!value || typeof value !== 'string') {
    return false;
  }
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function formatDateTime(isoString) {
  if (!isoString) {
    return 'Unknown time';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown time';
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeTime(isoString) {
  if (!isoString) {
    return '';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const absSeconds = Math.abs(diffSeconds);

  if (absSeconds < 45) {
    return 'just now';
  }

  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (absSeconds < 3600) {
    return rtf.format(Math.round(diffSeconds / 60), 'minute');
  }
  if (absSeconds < 86400) {
    return rtf.format(Math.round(diffSeconds / 3600), 'hour');
  }
  if (absSeconds < 2592000) {
    return rtf.format(Math.round(diffSeconds / 86400), 'day');
  }
  return formatDateTime(isoString);
}
