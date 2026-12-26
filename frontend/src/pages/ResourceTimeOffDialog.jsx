import { useEffect, useRef, useState } from 'react';
import { createTimeOff, deleteTimeOff, listTimeOff, updateTimeOff } from '../api.js';

const emptyForm = {
  start_date: '',
  end_date: '',
  note: '',
};

function rangeLabel(row) {
  return row.start_date === row.end_date ? row.start_date : `${row.start_date} – ${row.end_date}`;
}

export default function ResourceTimeOffDialog({ person, canEdit, onClose }) {
  const dialogRef = useRef(null);
  const activeRef = useRef(true);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    activeRef.current = true;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      activeRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    listTimeOff(person.id)
      .then((items) => {
        if (active) setRows(items);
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
  }, [person.id]);

  function close() {
    activeRef.current = false;
    onClose();
  }

  function onDialogCancel(event) {
    event.preventDefault();
  }

  function beginEdit(row) {
    setEditingId(row.id);
    setForm({
      start_date: row.start_date,
      end_date: row.end_date,
      note: row.note || '',
    });
    setError('');
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm);
    setError('');
  }

  async function refresh() {
    const items = await listTimeOff(person.id);
    if (activeRef.current) setRows(items);
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setError('');
    const body = {
      start_date: form.start_date,
      end_date: form.end_date,
      note: form.note.trim() ? form.note.trim() : null,
    };
    try {
      if (editingId) await updateTimeOff(person.id, editingId, body);
      else await createTimeOff(person.id, body);
      await refresh();
      if (activeRef.current) {
        setEditingId(null);
        setForm(emptyForm);
      }
    } catch (err) {
      if (activeRef.current) setError(err.message);
    } finally {
      if (activeRef.current) setSaving(false);
    }
  }

  async function onDelete(row) {
    if (!window.confirm('Delete this holiday or leave?')) return;
    setError('');
    try {
      await deleteTimeOff(person.id, row.id);
      if (editingId === row.id) cancelEdit();
      await refresh();
    } catch (err) {
      if (activeRef.current) setError(err.message);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog dialog--time-off"
      aria-labelledby="time-off-dialog-title"
      onCancel={onDialogCancel}
    >
      <div className="time-off-dialog">
        <h2 id="time-off-dialog-title" className="dialog-heading">Holidays and leaves</h2>
        <p className="muted">{person.name}</p>
        {error ? <p className="banner" role="alert">{error}</p> : null}
        {canEdit ? (
          <form className="form-grid time-off-form" onSubmit={onSubmit}>
            <label>
              Start
              <input
                type="date"
                value={form.start_date}
                required
                disabled={saving}
                onChange={(event) => setForm((current) => ({ ...current, start_date: event.target.value }))}
              />
            </label>
            <label>
              End
              <input
                type="date"
                value={form.end_date}
                required
                disabled={saving}
                onChange={(event) => setForm((current) => ({ ...current, end_date: event.target.value }))}
              />
            </label>
            <label className="field-wide">
              Note
              <input
                value={form.note}
                disabled={saving}
                maxLength={500}
                placeholder="Optional"
                onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
              />
            </label>
            <div className="form-actions">
              <button type="submit" className="btn btn--primary" disabled={saving}>
                {editingId ? 'Save' : 'Add'}
              </button>
              {editingId ? (
                <button type="button" className="btn btn--ghost" onClick={cancelEdit} disabled={saving}>
                  Cancel edit
                </button>
              ) : null}
            </div>
          </form>
        ) : null}
        {loading ? <p className="muted">Loading…</p> : rows.length === 0 ? (
          <p className="empty">No holidays or leaves yet.</p>
        ) : (
          <table className="data time-off-table">
            <thead>
              <tr>
                <th>Dates</th>
                <th>Note</th>
                {canEdit ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{rangeLabel(row)}</td>
                  <td className="clip-cell">{row.note
                    ? <span className="clip" title={row.note}>{row.note}</span>
                    : <span className="muted">—</span>}</td>
                  {canEdit ? (
                    <td className="row-actions">
                      <button
                        type="button"
                        className="btn btn--ghost btn--icon"
                        title="Edit"
                        aria-label="Edit holiday or leave"
                        onClick={() => beginEdit(row)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                          <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
                          <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="m13.5 6.5 3 3" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="btn btn--danger btn--icon"
                        title="Delete"
                        aria-label="Delete holiday or leave"
                        onClick={() => onDelete(row)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                          <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7M7 7l.8 12.2A1.5 1.5 0 0 0 9.3 20.5h5.4a1.5 1.5 0 0 0 1.5-1.3L17 7" />
                        </svg>
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn--ghost" onClick={close}>Close</button>
        </div>
      </div>
    </dialog>
  );
}
