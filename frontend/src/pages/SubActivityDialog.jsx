import { useEffect, useState } from 'react';
import { getProject, updateProject } from '../api.js';

function hasDescription(activity) {
  return Object.prototype.hasOwnProperty.call(activity, 'description');
}

function formFrom(activity) {
  return {
    name: activity.name,
    description: activity.description || '',
    status: activity.status,
  };
}

export default function SubActivityDialog({ activity, lifecycle, canEdit, onClose, onSaved }) {
  const preset = hasDescription(activity);
  const [form, setForm] = useState(() => (preset ? formFrom(activity) : null));
  const [loading, setLoading] = useState(!preset);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (preset) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    getProject(activity.id)
      .then((detail) => {
        if (!active) return;
        setForm(formFrom(detail));
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activity.id, preset]);

  async function onSubmit(event) {
    event.preventDefault();
    if (!canEdit || !form) return;
    if (!form.name.trim()) {
      setError('Name is required');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const saved = await updateProject(activity.id, {
        name: form.name,
        description: form.description,
        status: form.status,
      });
      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const title = form?.name || activity.name;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (!busy && event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sub-activity-dialog-title"
        onSubmit={onSubmit}
      >
        <div className="modal__header">
          <h2 id="sub-activity-dialog-title">{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} disabled={busy} aria-label="Close">×</button>
        </div>
        {loading || !form ? (
          error ? <p className="modal__error" role="alert">{error}</p> : <p className="muted">Loading…</p>
        ) : (
          <div className="modal__form">
            <label>
              Name
              <input
                value={form.name}
                required
                disabled={!canEdit || busy}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              />
            </label>
            <label>
              Description
              <textarea
                rows={4}
                value={form.description}
                disabled={!canEdit || busy}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              />
            </label>
            <label>
              Status
              <select
                value={form.status}
                disabled={!canEdit || busy}
                onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}
              >
                {lifecycle.map((item) => (
                  <option key={item.code} value={item.code}>{item.label}</option>
                ))}
              </select>
            </label>
            {error ? <p className="modal__error" role="alert">{error}</p> : null}
          </div>
        )}
        <div className="modal__footer">
          {canEdit ? (
            <>
              <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>Cancel</button>
              <button type="submit" className="btn btn--primary" disabled={busy || loading || !form}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--ghost" onClick={onClose}>Close</button>
          )}
        </div>
      </form>
    </div>
  );
}
