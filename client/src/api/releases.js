const API_BASE = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'REQUEST_FAILED' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request(path, options = {}) {
  const { body, headers = {}, signal, method = 'GET' } = options;

  const requestHeaders = {
    Accept: 'application/json',
    ...headers,
  };

  let requestBody;
  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: requestHeaders,
      body: requestBody,
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw new ApiError(
      'Unable to reach the Release Handoff API. Check that the backend server is running.',
      { status: 0, code: 'NETWORK_ERROR' }
    );
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const serverError = payload?.error;
    const message =
      serverError?.message ||
      `Request failed with status ${response.status}`;
    const code = serverError?.code || `HTTP_${response.status}`;
    throw new ApiError(message, { status: response.status, code });
  }

  return payload;
}

export function getHealth({ signal } = {}) {
  return request('/api/health', { signal });
}

export function listReleases(filters = {}, { signal } = {}) {
  const params = new URLSearchParams();

  if (filters.service && filters.service.trim()) {
    params.set('service', filters.service.trim());
  }
  if (filters.environment) {
    params.set('environment', filters.environment);
  }
  if (filters.status) {
    params.set('status', filters.status);
  }

  const qs = params.toString();
  return request(`/api/releases${qs ? `?${qs}` : ''}`, { signal });
}

export function getRelease(id, { signal } = {}) {
  return request(`/api/releases/${encodeURIComponent(id)}`, { signal });
}

export function createRelease(data) {
  return request('/api/releases', {
    method: 'POST',
    body: data,
  });
}

export function toggleChecklistItem(releaseId, checkId, completed) {
  return request(
    `/api/releases/${encodeURIComponent(releaseId)}/checklist/${encodeURIComponent(checkId)}`,
    {
      method: 'PATCH',
      body: { completed },
    }
  );
}

export function updateReleaseStatus(releaseId, { status, reason }) {
  const body = { status };
  if (reason !== undefined && reason.trim() !== '') {
    body.reason = reason.trim();
  }
  return request(`/api/releases/${encodeURIComponent(releaseId)}/status`, {
    method: 'PATCH',
    body,
  });
}
