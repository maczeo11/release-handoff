import { useEffect, useRef, useState } from 'react';
import {
  ALLOWED_TRANSITIONS,
  STATUS_LABELS,
  formatDateTime,
  formatRelativeTime,
  getChecklistStats,
  getMissingRequiredChecks,
  isChecklistEditable,
  isValidHttpsUrl,
} from '../constants/release.js';
import { EnvironmentBadge, StatusBadge } from './StatusBadge.jsx';

function getLifecycleSteps(status, timeline) {
  if (status === 'rolled_back') {
    return timeline.map(({ status: key }) => ({
      key,
      label: STATUS_LABELS[key],
      state: key === 'rolled_back' ? 'terminal' : 'done',
    }));
  }

  const order = ['planned', 'deployed', 'verified'];
  const activeIdx = order.indexOf(status);

  return [
    {
      key: 'planned',
      label: 'Planned',
      state:
        activeIdx > 0 ? 'done' : activeIdx === 0 ? 'current' : 'upcoming',
    },
    {
      key: 'deployed',
      label: 'Deployed',
      state:
        activeIdx > 1 ? 'done' : activeIdx === 1 ? 'current' : 'upcoming',
    },
    {
      key: 'verified',
      label: 'Verified',
      state: activeIdx === 2 ? 'verified' : 'upcoming',
    },
  ];
}

export function ReleaseDetail({
  release,
  isLoading,
  isSyncing,
  error,
  onRetry,
  onBack,
  onToggleCheck,
  onUpdateStatus,
  onRefreshRelease,
}) {
  const [pendingCheckIds, setPendingCheckIds] = useState(() => new Set());
  const [checklistError, setChecklistError] = useState(null);

  const [transitionNote, setTransitionNote] = useState('');
  const [rollbackOpen, setRollbackOpen] = useState(false);
  const [rollbackReason, setRollbackReason] = useState('');
  const [rollbackValidationError, setRollbackValidationError] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState(null);
  const [copiedId, setCopiedId] = useState(false);

  const pendingChecksRef = useRef(new Set());
  const statusSubmittingRef = useRef(false);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    setChecklistError(null);
    setStatusError(null);
    setTransitionNote('');
    setRollbackOpen(false);
    setRollbackReason('');
    setRollbackValidationError('');
    setCopiedId(false);
  }, [release?.id]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (isLoading && !release) {
    return (
      <section className="pane detail-pane" aria-busy="true">
        <div className="skeleton-detail">
          <div className="skeleton-line skeleton-line--lg" />
          <div className="skeleton-line skeleton-line--md" />
          <div className="skeleton-block" />
          <div className="skeleton-block" />
        </div>
      </section>
    );
  }

  if (error && !release) {
    return (
      <section className="pane detail-pane">
        {onBack && (
          <div className="detail-mobile-nav">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={onBack}
            >
              ← Releases
            </button>
          </div>
        )}
        <div className="state-box state-box--error" role="alert">
          <h3 className="state-box__title">Unable to load release details</h3>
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
      </section>
    );
  }

  if (!release) {
    return (
      <section className="pane detail-pane detail-pane--empty">
        <div className="state-box">
          <h3 className="state-box__title">Select a release</h3>
          <p className="state-box__text">
            Choose a release from the list to inspect its lifecycle stage,
            required verification checks, handoff notes, and activity log.
          </p>
        </div>
      </section>
    );
  }

  const checklist = Array.isArray(release.checklist) ? release.checklist : [];
  const timeline = Array.isArray(release.timeline) ? release.timeline : [];
  const editableChecklist = isChecklistEditable(release.status);
  const checklistStats = getChecklistStats(checklist);
  const missingRequired = getMissingRequiredChecks(checklist);
  const allowedNext = ALLOWED_TRANSITIONS[release.status] || [];
  const canDeploy = allowedNext.includes('deployed');
  const canVerify = allowedNext.includes('verified');
  const canRollback = allowedNext.includes('rolled_back');
  const isTerminal = release.status === 'rolled_back';
  const hasValidPrUrl = isValidHttpsUrl(release.prUrl);
  const lifecycleSteps = getLifecycleSteps(release.status, timeline);

  const requiredPct =
    checklistStats.requiredTotal > 0
      ? Math.round(
          (checklistStats.requiredCompleted / checklistStats.requiredTotal) * 100
        )
      : 100;

  async function handleCopyId() {
    const idText = String(release.id || '');
    if (!idText) {
      return;
    }

    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(idText);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      const textarea = document.createElement('textarea');
      textarea.value = idText;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      document.body.removeChild(textarea);
    }

    if (copied) {
      setCopiedId(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedId(false);
      }, 1800);
    }
  }

  async function handleCheckChange(check) {
    if (!editableChecklist || pendingChecksRef.current.has(check.id)) {
      return;
    }

    pendingChecksRef.current.add(check.id);
    setPendingCheckIds(new Set(pendingChecksRef.current));
    setChecklistError(null);

    try {
      await onToggleCheck(release.id, check.id, !check.completed);
    } catch (err) {
      setChecklistError({
        message: err?.message || 'Failed to update checklist item.',
        code: err?.code || '',
      });
      if (err?.status === 404 || err?.status === 409) {
        onRefreshRelease?.(release.id);
      }
    } finally {
      pendingChecksRef.current.delete(check.id);
      setPendingCheckIds(new Set(pendingChecksRef.current));
    }
  }

  async function handleStatusTransition(nextStatus, reason) {
    if (statusSubmittingRef.current) {
      return;
    }

    if (nextStatus === 'rolled_back' && (!reason || !reason.trim())) {
      setRollbackValidationError(
        'Please provide a reason for rolling back this release.'
      );
      return;
    }

    statusSubmittingRef.current = true;
    setIsUpdatingStatus(true);
    setStatusError(null);
    setRollbackValidationError('');

    try {
      await onUpdateStatus(release.id, {
        status: nextStatus,
        reason: reason?.trim() || undefined,
      });
      setTransitionNote('');
      setRollbackOpen(false);
      setRollbackReason('');
    } catch (err) {
      setStatusError({
        message: err?.message || 'Failed to update release status.',
        code: err?.code || '',
      });
      if (err?.status === 404 || err?.status === 409) {
        onRefreshRelease?.(release.id);
      }
    } finally {
      statusSubmittingRef.current = false;
      setIsUpdatingStatus(false);
    }
  }

  return (
    <section className="pane detail-pane" aria-label="Release inspector">
      {onBack && (
        <div className="detail-mobile-nav">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onBack}
          >
            ← All releases
          </button>
        </div>
      )}

      {error && (
        <div
          className="alert alert--error alert--compact alert--flush"
          role="alert"
        >
          <div className="alert__content">
            <strong>Sync error:</strong> <span>{error.message}</span>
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

      <header className="inspector-header">
        <div className="inspector-header__top">
          <div className="inspector-header__identity">
            <h2 className="inspector-header__service">{release.service}</h2>
            <span className="inspector-header__version">{release.version}</span>
            <EnvironmentBadge environment={release.environment} />
            <StatusBadge status={release.status} />
          </div>

          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => onRefreshRelease(release.id)}
            disabled={isSyncing}
          >
            {isSyncing ? 'Syncing…' : 'Sync'}
          </button>
        </div>

        <dl className="inspector-meta">
          <div className="inspector-meta__item">
            <dt>Owner</dt>
            <dd>{release.owner}</dd>
          </div>
          <div className="inspector-meta__item">
            <dt>Created</dt>
            <dd title={formatDateTime(release.createdAt)}>
              {formatDateTime(release.createdAt)}
            </dd>
          </div>
          <div className="inspector-meta__item">
            <dt>Updated</dt>
            <dd title={formatDateTime(release.updatedAt)}>
              {formatRelativeTime(release.updatedAt) ||
                formatDateTime(release.updatedAt)}
            </dd>
          </div>
          <div className="inspector-meta__item inspector-meta__item--id">
            <dt>Release ID</dt>
            <dd className="inspector-id-row">
              <code className="inspector-id-code" title={release.id}>
                {release.id}
              </code>
              <button
                type="button"
                className={`copy-btn ${copiedId ? 'copy-btn--copied' : ''}`}
                onClick={handleCopyId}
                aria-label={copiedId ? 'Release ID copied' : 'Copy release ID'}
                title="Copy release ID"
              >
                {copiedId ? (
                  <>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M3.5 8.5L6.5 11.5L12.5 4.5"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      fill="none"
                      aria-hidden="true"
                    >
                      <rect
                        x="5.5"
                        y="5.5"
                        width="8"
                        height="8"
                        rx="1.5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                      />
                      <path
                        d="M10.5 3.5V2.75A1.25 1.25 0 0 0 9.25 1.5H2.75A1.25 1.25 0 0 0 1.5 2.75v6.5A1.25 1.25 0 0 0 2.75 10.5H3.5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                      />
                    </svg>
                    <span>Copy</span>
                  </>
                )}
              </button>
            </dd>
          </div>
        </dl>
      </header>

      {/* Lifecycle Steps */}
      <div className="inspector-section inspector-section--lifecycle">
        <ol className="lifecycle-steps" aria-label="Release lifecycle">
          {lifecycleSteps.map((step, index) => (
            <li
              key={step.key}
              className={`lifecycle-step lifecycle-step--${step.state}`}
            >
              <span className="lifecycle-step__marker" aria-hidden="true">
                {step.state === 'done' || step.state === 'verified' ? (
                  <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                    <path
                      d="M2.5 6.25L4.75 8.5L9.5 3.5"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : step.state === 'terminal' ? (
                  <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                    <path
                      d="M3 3L9 9M9 3L3 9"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                ) : (
                  <span>{index + 1}</span>
                )}
              </span>
              <span className="lifecycle-step__label">{step.label}</span>
              {index < lifecycleSteps.length - 1 && (
                <span className="lifecycle-step__connector" aria-hidden="true" />
              )}
            </li>
          ))}
        </ol>
      </div>

      {/* Required Progress Checklist Hero */}
      <div className="inspector-section inspector-section--hero">
        <div className="checklist-hero">
          <div className="checklist-hero__top">
            <div>
              <h3 className="checklist-hero__title">Verification Checklist</h3>
              <p className="checklist-hero__subtitle">
                {isTerminal ? 'Checks recorded before rollback' : checklistStats.requiredTotal === 0
                  ? 'No required checks configured'
                  : checklistStats.allRequiredDone
                    ? 'All required checks passed'
                    : `${
                        checklistStats.requiredTotal -
                        checklistStats.requiredCompleted
                      } required ${
                        checklistStats.requiredTotal -
                          checklistStats.requiredCompleted ===
                        1
                          ? 'check'
                          : 'checks'
                      } remaining before verification`}
              </p>
            </div>
            <div className="checklist-hero__metrics">
              <span
                className={`checklist-hero__ratio ${
                  checklistStats.allRequiredDone
                    ? 'checklist-hero__ratio--ready'
                    : ''
                }`}
              >
                {checklistStats.requiredCompleted}/
                {checklistStats.requiredTotal} required
              </span>
              <span className="checklist-hero__total">
                {checklistStats.completed}/{checklistStats.total} total
              </span>
            </div>
          </div>

          <div
            className="progress-track"
            role="progressbar"
            aria-valuenow={requiredPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Required verification checklist progress"
          >
            <div
              className={`progress-fill ${
                checklistStats.allRequiredDone ? 'progress-fill--complete' : ''
              }`}
              style={{ width: `${requiredPct}%` }}
            />
          </div>

          {!editableChecklist && (
            <p className="checklist-hero__lock">
              Checklist is locked after {isTerminal ? 'rollback' : 'verification'}.
            </p>
          )}
        </div>

        {checklistError && (
          <div className="alert alert--error alert--compact" role="alert">
            <div className="alert__content">
              <strong>Checklist update failed:</strong>{' '}
              <span>{checklistError.message}</span>
              {checklistError.code && (
                <span className="alert__code">{checklistError.code}</span>
              )}
            </div>
          </div>
        )}

        {checklist.length === 0 ? (
          <p className="section-hint">No checklist items for this release.</p>
        ) : (
          <ul className="checklist">
            {checklist.map((item) => {
              const isPending = pendingCheckIds.has(item.id);
              const disabled = !editableChecklist || isPending;

              return (
                <li
                  key={item.id}
                  className={`checklist__row ${
                    item.completed ? 'checklist__row--done' : ''
                  }`}
                >
                  <label
                    className={`checklist__label ${
                      disabled ? 'checklist__label--disabled' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="checklist__checkbox"
                      checked={Boolean(item.completed)}
                      disabled={disabled}
                      onChange={() => handleCheckChange(item)}
                    />
                    <span className="checklist__text">{item.label}</span>
                  </label>
                  <div className="checklist__tags">
                    {isPending && (
                      <span className="saving-tag" aria-live="polite">
                        Saving…
                      </span>
                    )}
                    <span
                      className={`req-tag ${
                        item.required
                          ? 'req-tag--required'
                          : 'req-tag--optional'
                      }`}
                    >
                      {item.required ? 'Required' : 'Optional'}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Contextual Actions & Rollback */}
      <div className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">{isTerminal ? 'Rollback' : 'Release actions'}</h3>
        </div>

        {statusError && (
          <div className="alert alert--error alert--compact" role="alert">
            <div className="alert__content">
              <strong>Transition rejected:</strong>{' '}
              <span>{statusError.message}</span>
              {statusError.code && (
                <span className="alert__code">{statusError.code}</span>
              )}
            </div>
          </div>
        )}

        {isTerminal ? (
          <div className="terminal-notice">
            <strong>Release rolled back</strong>
            <span>
              {timeline.at(-1)?.reason || 'No further changes are possible.'}
            </span>
          </div>
        ) : (
          <div className="actions-strip">
            {canVerify && missingRequired.length > 0 && (
              <div className="verify-blocker" role="status">
                <strong>Verification blocked:</strong> Complete required{' '}
                {missingRequired.length === 1 ? 'check' : 'checks'} (
                {missingRequired.map((c) => c.label).join(', ')}).
              </div>
            )}

            {!rollbackOpen ? (
              <div className="actions-row">
                {(canDeploy || canVerify) && (
                  <div className="transition-note-wrap">
                    <label htmlFor="transition-note" className="sr-only">
                      Transition note (optional)
                    </label>
                    <input
                      id="transition-note"
                      type="text"
                      className="input input--compact"
                      placeholder={
                        canDeploy
                          ? 'Optional deploy note (e.g. cluster us-east-1)…'
                          : 'Optional verification note (e.g. metrics nominal)…'
                      }
                      value={transitionNote}
                      onChange={(e) => setTransitionNote(e.target.value)}
                      disabled={isUpdatingStatus}
                    />
                  </div>
                )}

                <div className="action-buttons">
                  {canDeploy && (
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={isUpdatingStatus}
                      onClick={() =>
                        handleStatusTransition('deployed', transitionNote)
                      }
                    >
                      {isUpdatingStatus ? 'Updating…' : 'Mark as Deployed'}
                    </button>
                  )}

                  {canVerify && (
                    <button
                      type="button"
                      className="btn btn--success"
                      disabled={isUpdatingStatus || missingRequired.length > 0}
                      onClick={() =>
                        handleStatusTransition('verified', transitionNote)
                      }
                    >
                      {isUpdatingStatus ? 'Verifying…' : 'Verify Release'}
                    </button>
                  )}

                  {canRollback && (
                    <button
                      type="button"
                      className="btn btn--danger-outline"
                      disabled={isUpdatingStatus}
                      onClick={() => {
                        setRollbackOpen(true);
                        setStatusError(null);
                        setRollbackValidationError('');
                      }}
                    >
                      Roll Back…
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <form
                className="rollback-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  handleStatusTransition('rolled_back', rollbackReason);
                }}
              >
                <div className="rollback-form__header">
                  <strong>Confirm Rollback</strong>
                  <p>
                    Rolling back is terminal and locks this release. Record a
                    reason for the handoff log.
                  </p>
                </div>

                <div className="form-field">
                  <label htmlFor="rollback-reason" className="form-label">
                    Rollback reason <span aria-hidden="true">*</span>
                  </label>
                  <textarea
                    id="rollback-reason"
                    className={`textarea ${
                      rollbackValidationError ? 'input--error' : ''
                    }`}
                    rows={2}
                    placeholder="e.g. Elevated 502 error rate on /checkout after canary rollout"
                    value={rollbackReason}
                    onChange={(e) => {
                      setRollbackReason(e.target.value);
                      if (rollbackValidationError) {
                        setRollbackValidationError('');
                      }
                    }}
                    disabled={isUpdatingStatus}
                    required
                  />
                  {rollbackValidationError && (
                    <p className="field-error">{rollbackValidationError}</p>
                  )}
                </div>

                <div className="action-buttons">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={isUpdatingStatus}
                    onClick={() => {
                      setRollbackOpen(false);
                      setRollbackValidationError('');
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn--danger btn--sm"
                    disabled={isUpdatingStatus || !rollbackReason.trim()}
                  >
                    {isUpdatingStatus ? 'Rolling back…' : 'Confirm Rollback'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Handoff Context */}
      <div className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">Handoff Context</h3>
        </div>
        <dl className="handoff-rows">
          <div className="handoff-row">
            <dt>Pull Request</dt>
            <dd>
              {hasValidPrUrl ? (
                <a
                  href={release.prUrl.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pr-link"
                >
                  {release.prUrl.trim()} ↗
                </a>
              ) : (
                <span className="muted-empty">
                  {release.prUrl ? release.prUrl : 'None provided'}
                </span>
              )}
            </dd>
          </div>
          <div className="handoff-row">
            <dt>Notes</dt>
            <dd>
              {release.notes && release.notes.trim() ? (
                <p className="handoff-notes">{release.notes}</p>
              ) : (
                <span className="muted-empty">No handoff notes provided.</span>
              )}
            </dd>
          </div>
        </dl>
      </div>

      {/* Concise Activity Log */}
      <div className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">Activity Log</h3>
          <span className="section-count">{timeline.length}</span>
        </div>
        {timeline.length === 0 ? (
          <p className="section-hint">No status events recorded yet.</p>
        ) : (
          <ol className="activity-log" aria-label="Release activity log">
            {timeline.map((event, index) => {
              const isLatest = index === timeline.length - 1;
              const reasonText =
                event.reason && event.reason.trim()
                  ? event.reason.trim()
                  : event.status === 'planned'
                    ? 'Release planned and handoff created'
                    : `Transitioned to ${
                        STATUS_LABELS[event.status] || event.status
                      }`;
              const isMutedReason = !(event.reason && event.reason.trim());

              return (
                <li
                  key={
                    event.id || `${event.status}-${event.createdAt}-${index}`
                  }
                  className={`activity-item ${
                    isLatest ? 'activity-item--latest' : ''
                  }`}
                >
                  <span
                    className={`activity-item__dot activity-item__dot--${event.status}`}
                    aria-hidden="true"
                  />
                  <div className="activity-item__main">
                    <span className="activity-item__status">
                      {STATUS_LABELS[event.status] || event.status}
                    </span>
                    <span
                      className={`activity-item__reason ${
                        isMutedReason ? 'activity-item__reason--muted' : ''
                      }`}
                    >
                      {reasonText}
                    </span>
                  </div>
                  <time
                    className="activity-item__time"
                    dateTime={event.createdAt}
                    title={formatDateTime(event.createdAt)}
                  >
                    {formatRelativeTime(event.createdAt) ||
                      formatDateTime(event.createdAt)}
                  </time>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
