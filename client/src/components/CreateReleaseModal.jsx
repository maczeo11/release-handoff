import { useEffect, useRef, useState } from 'react';
import {
  ENVIRONMENTS,
  ENVIRONMENT_LABELS,
  isValidHttpsUrl,
} from '../constants/release.js';

const INITIAL_FORM = {
  service: '',
  version: '',
  environment: 'staging',
  owner: '',
  prUrl: '',
  notes: '',
};

export function CreateReleaseModal({ onClose, onCreate }) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const serviceInputRef = useRef(null);

  useEffect(() => {
    serviceInputRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submittingRef.current) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  function updateField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
    if (submitError) {
      setSubmitError(null);
    }
  }

  function validate() {
    const errors = {};
    if (!form.service.trim()) {
      errors.service = 'Service name is required.';
    }
    if (!form.version.trim()) {
      errors.version = 'Version is required.';
    }
    if (!ENVIRONMENTS.includes(form.environment)) {
      errors.environment = 'Choose a valid environment.';
    }
    if (!form.owner.trim()) {
      errors.owner = 'Release owner is required.';
    }
    const trimmedPrUrl = form.prUrl.trim();
    if (trimmedPrUrl && !isValidHttpsUrl(trimmedPrUrl)) {
      errors.prUrl = 'PR URL must be a valid https:// URL.';
    }
    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await onCreate({
        service: form.service.trim(),
        version: form.version.trim(),
        environment: form.environment,
        owner: form.owner.trim(),
        prUrl: form.prUrl.trim(),
        notes: form.notes.trim(),
      });
    } catch (err) {
      setSubmitError({
        message: err?.message || 'Failed to create release.',
        code: err?.code || '',
      });
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-release-title"
      >
        <div className="modal__header">
          <div>
            <h2 id="create-release-title" className="modal__title">
              New Release Handoff
            </h2>
            <p className="modal__subtitle">
              Starts in <strong>Planned</strong> state with default verification
              checks.
            </p>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--icon"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <form className="modal__form" onSubmit={handleSubmit} noValidate>
          {submitError && (
            <div className="alert alert--error alert--compact" role="alert">
              <div className="alert__content">
                <strong>Could not create release:</strong>{' '}
                <span>{submitError.message}</span>
                {submitError.code && (
                  <span className="alert__code">{submitError.code}</span>
                )}
              </div>
            </div>
          )}

          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="release-service" className="form-label">
                Service <span aria-hidden="true">*</span>
              </label>
              <input
                ref={serviceInputRef}
                id="release-service"
                type="text"
                className={`input ${
                  fieldErrors.service ? 'input--error' : ''
                }`}
                placeholder="e.g. billing-api"
                value={form.service}
                onChange={(e) => updateField('service', e.target.value)}
                disabled={isSubmitting}
                required
              />
              {fieldErrors.service && (
                <p className="field-error">{fieldErrors.service}</p>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="release-version" className="form-label">
                Version <span aria-hidden="true">*</span>
              </label>
              <input
                id="release-version"
                type="text"
                className={`input input--mono ${
                  fieldErrors.version ? 'input--error' : ''
                }`}
                placeholder="e.g. v2.14.0"
                value={form.version}
                onChange={(e) => updateField('version', e.target.value)}
                disabled={isSubmitting}
                required
              />
              {fieldErrors.version && (
                <p className="field-error">{fieldErrors.version}</p>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="release-environment" className="form-label">
                Environment <span aria-hidden="true">*</span>
              </label>
              <select
                id="release-environment"
                className={`select ${
                  fieldErrors.environment ? 'input--error' : ''
                }`}
                value={form.environment}
                onChange={(e) => updateField('environment', e.target.value)}
                disabled={isSubmitting}
                required
              >
                {ENVIRONMENTS.map((env) => (
                  <option key={env} value={env}>
                    {ENVIRONMENT_LABELS[env]}
                  </option>
                ))}
              </select>
              {fieldErrors.environment && (
                <p className="field-error">{fieldErrors.environment}</p>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="release-owner" className="form-label">
                Owner <span aria-hidden="true">*</span>
              </label>
              <input
                id="release-owner"
                type="text"
                className={`input ${fieldErrors.owner ? 'input--error' : ''}`}
                placeholder="e.g. maya@company.dev"
                value={form.owner}
                onChange={(e) => updateField('owner', e.target.value)}
                disabled={isSubmitting}
                required
              />
              {fieldErrors.owner && (
                <p className="field-error">{fieldErrors.owner}</p>
              )}
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="release-pr-url" className="form-label">
              Pull Request URL{' '}
              <span className="form-label__optional">(optional HTTPS)</span>
            </label>
            <input
              id="release-pr-url"
              type="url"
              className={`input ${fieldErrors.prUrl ? 'input--error' : ''}`}
              placeholder="https://github.com/org/repo/pull/123"
              value={form.prUrl}
              onChange={(e) => updateField('prUrl', e.target.value)}
              disabled={isSubmitting}
            />
            {fieldErrors.prUrl && (
              <p className="field-error">{fieldErrors.prUrl}</p>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="release-notes" className="form-label">
              Handoff Notes{' '}
              <span className="form-label__optional">(optional)</span>
            </label>
            <textarea
              id="release-notes"
              className="textarea"
              rows={3}
              placeholder="Context for on-call engineer, migration steps, feature flags, or watch-items..."
              value={form.notes}
              onChange={(e) => updateField('notes', e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <div className="modal__footer">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Creating release…' : 'Create Release'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
