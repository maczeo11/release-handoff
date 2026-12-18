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

  const pendingChecksRef = useRef(new Set());
  const statusSubmittingRef = useRef(false);

  useEffect(() => {
    setChecklistError(null);
    setStatusError(null);
    setTransitionNote('');
    setRollbackOpen(false);
    setRollbackReason('');
    setRollbackValidationError('');
  }, [release?.id]);

  if (isLoading && !release) {
    return (
      <section className="panel detail-panel" aria-busy="true">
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
      <section className="panel detail-panel">
        {onBack && (
          <div className="detail-mobile-nav">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={onBack}
            >
              ← Back to releases
            </button>
          </div>
        )}
        <div className="state-box state-box--error" role="alert">
          <h3 className="state-box__title">Unable to load release details</h3>
          <p className="state-box__text">{error.message}</p>
          {error.code && <p className="state-box__code">Code: {error.code}</p>}
          <button type="button" className="btn btn--secondary" onClick={onRetry}>
            Try again
          </button>
        </div>
      </section>
    );
  }

  if (!release) {
    return (
      <section className="panel detail-panel detail-panel--empty">
        <div className="state-box">
          <h3 className="state-box__title">Select a release</h3>
          <p className="state-box__text">
            Choose a release from the list to inspect its handoff notes,
            verification checklist, status actions, and timeline.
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
    <section className="panel detail-panel" aria-label="Release details">
      {onBack && (
        <div className="detail-mobile-nav">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onBack}
          >
            ← Back to releases
          </button>
        </div>
      )}

      {error && (
        <div className="alert alert--error alert--compact" role="alert">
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

      <header className="detail-header">
        <div className="detail-header__top">
          <div className="detail-header__title-wrap">
            <h2 className="detail-header__service">{release.service}</h2>
            <span className="detail-header__version">{release.version}</span>
          </div>
          <div className="detail-header__badges">
            <EnvironmentBadge environment={release.environment} />
            <StatusBadge status={release.status} />
          </div>
        </div>

        <div className="detail-header__meta">
          <div className="meta-item">
            <span className="meta-item__label">Owner</span>
            <span className="meta-item__value">{release.owner}</span>
          </div>
          <div className="meta-item">
            <span className="meta-item__label">Created</span>
            <span
              className="meta-item__value"
              title={formatDateTime(release.createdAt)}
            >
              {formatDateTime(release.createdAt)}
            </span>
          </div>
          <div className="meta-item">
            <span className="meta-item__label">Updated</span>
            <span
              className="meta-item__value"
              title={formatDateTime(release.updatedAt)}
            >
              {formatRelativeTime(release.updatedAt) ||
                formatDateTime(release.updatedAt)}
            </span>
          </div>
          <div className="meta-item">
            <span className="meta-item__label">Release ID</span>
            <span className="meta-item__value meta-item__value--mono">
              {release.id}
            </span>
          </div>
        </div>

        <div className="detail-header__actions">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => onRefreshRelease(release.id)}
            disabled={isSyncing}
          >
            {isSyncing ? 'Syncing…' : 'Sync latest'}
          </button>
        </div>
      </header>

      <div className="detail-section">
        <h3 className="detail-section__title">Handoff Context</h3>
        <div className="handoff-box">
          <div className="handoff-box__row">
            <span className="handoff-box__label">Pull Request</span>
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
              <span className="handoff-box__empty">
                {release.prUrl ? release.prUrl : 'No PR link provided'}
              </span>
            )}
          </div>
          <div className="handoff-box__row handoff-box__row--notes">
            <span className="handoff-box__label">Notes</span>
            {release.notes && release.notes.trim() ? (
              <p className="handoff-notes">{release.notes}</p>
            ) : (
              <span className="handoff-box__empty">
                No handoff notes provided.
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="detail-section">
        <div className="detail-section__header">
          <h3 className="detail-section__title">Verification Checklist</h3>
          <span className="checklist-summary">
            {checklistStats.completed}/{checklistStats.total} completed (
            {checklistStats.requiredCompleted}/{checklistStats.requiredTotal}{' '}
            required)
          </span>
        </div>

        {!editableChecklist && (
          <p className="section-hint">
            Checklist is locked while status is{' '}
            <strong>{STATUS_LABELS[release.status]}</strong>. Checks are only
            editable in Planned or Deployed states.
          </p>
        )}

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
                  className={`checklist__item ${
                    item.completed ? 'checklist__item--done' : ''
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
                        item.required ? 'req-tag--required' : 'req-tag--optional'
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

      <div className="detail-section">
        <h3 className="detail-section__title">Status &amp; Rollback</h3>

        {statusError && (
          <div className="alert alert--error" role="alert">
            <div className="alert__content">
              <strong>Status transition rejected:</strong>{' '}
              <span>{statusError.message}</span>
              {statusError.code && (
                <span className="alert__code">{statusError.code}</span>
              )}
            </div>
          </div>
        )}

        {isTerminal ? (
          <div className="terminal-notice">
            <strong>Rolled back (terminal state)</strong>
            <p>
              This release has been rolled back. Terminal releases cannot
              transition to another status.
            </p>
          </div>
        ) : (
          <div className="status-actions-box">
            {(canDeploy || canVerify) && !rollbackOpen && (
              <div className="transition-note-field">
                <label htmlFor="transition-note" className="form-label">
                  Transition note{' '}
                  <span className="form-label__optional">(optional)</span>
                </label>
                <input
                  id="transition-note"
                  type="text"
                  className="input"
                  placeholder={
                    canDeploy
                      ? 'e.g. Deployed to staging cluster us-east-1'
                      : 'e.g. Dashboards nominal for 15m post-deploy'
                  }
                  value={transitionNote}
                  onChange={(e) => setTransitionNote(e.target.value)}
                  disabled={isUpdatingStatus}
                />
              </div>
            )}

            {canVerify && missingRequired.length > 0 && (
              <div className="verify-blocker" role="status">
                <strong>Verification blocked:</strong> Complete required{' '}
                {missingRequired.length === 1 ? 'check' : 'checks'} first (
                {missingRequired.map((c) => c.label).join(', ')}).
              </div>
            )}

            {!rollbackOpen ? (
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
                    Roll Back Release
                  </button>
                )}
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
                    Rolling back is terminal and locks this release. Provide a
                    clear reason for the handoff log.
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
                    rows={3}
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
                    className="btn btn--ghost"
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
                    className="btn btn--danger"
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

      <div className="detail-section">
        <h3 className="detail-section__title">Status Timeline</h3>
        {timeline.length === 0 ? (
          <p className="section-hint">No status events recorded yet.</p>
        ) : (
          <ol className="timeline" aria-label="Release status history">
            {timeline.map((event, index) => {
              const isLatest = index === timeline.length - 1;
              return (
                <li
                  key={
                    event.id || `${event.status}-${event.createdAt}-${index}`
                  }
                  className={`timeline__item ${
                    isLatest ? 'timeline__item--latest' : ''
                  }`}
                >
                  <span
                    className={`timeline__marker timeline__marker--${event.status}`}
                    aria-hidden="true"
                  />
                  <div className="timeline__body">
                    <div className="timeline__top">
                      <StatusBadge status={event.status} />
                      <time
                        className="timeline__time"
                        dateTime={event.createdAt}
                        title={formatDateTime(event.createdAt)}
                      >
                        {formatDateTime(event.createdAt)}
                      </time>
                    </div>
                    {event.reason && event.reason.trim() ? (
                      <p className="timeline__reason">{event.reason}</p>
                    ) : (
                      <p className="timeline__reason timeline__reason--muted">
                        {event.status === 'planned'
                          ? 'Release planned and handoff created'
                          : `Transitioned to ${
                              STATUS_LABELS[event.status] || event.status
                            }`}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
