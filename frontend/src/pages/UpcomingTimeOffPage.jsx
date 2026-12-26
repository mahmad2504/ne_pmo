import { useEffect, useRef, useState } from 'react';
import { deleteTimeOff, listUpcomingTimeOff, updateTimeOff } from '../api.js';

function rangeLabel(row) {
  return row.start_date === row.end_date ? row.start_date : `${row.start_date} – ${row.end_date}`;
}

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

function daysUntil(isoDate) {
  const today = Date.parse(`${utcToday()}T00:00:00Z`);
  const start = Date.parse(`${isoDate}T00:00:00Z`);
  return Math.round((start - today) / 86400000);
}

function leaveCountdown(row) {
  const untilStart = daysUntil(row.start_date);
  if (untilStart > 1) return `${untilStart} days left`;
  if (untilStart === 1) return '1 day left';
  const moreDays = daysUntil(row.end_date);
  if (moreDays <= 0) return 'On leave · last day';
  if (moreDays === 1) return 'On leave · 1 more day';
  return `On leave · ${moreDays} more days`;
}

function noteLabel(row) {
  const countdown = leaveCountdown(row);
  return row.note ? `${countdown} · ${row.note}` : countdown;
}

function TimeOffEditDialog({ row, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const [form, setForm] = useState({
    start_date: row.start_date,
    end_date: row.end_date,
    note: row.note || '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function onDialogCancel(event) {
    event.preventDefault();
  }

  async function onSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await updateTimeOff(row.resource_id, row.id, {
        start_date: form.start_date,
        end_date: form.end_date,
        note: form.note.trim() ? form.note.trim() : null,
      });
      onSaved();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog dialog--time-off"
      aria-labelledby="time-off-edit-title"
      onCancel={onDialogCancel}
    >
      <div className="time-off-dialog">
        <h2 id="time-off-edit-title" className="dialog-heading">Edit holiday or leave</h2>
        <p className="muted">{row.name}</p>
        {error ? <p className="banner" role="alert">{error}</p> : null}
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
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

export default function UpcomingTimeOffPage({ canEdit = false }) {
  const [rows, setRows] = useState([]);
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);

  async function load(all = showAll) {
    setLoading(true);
    setError('');
    try {
      setRows(await listUpcomingTimeOff({ all }));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    listUpcomingTimeOff({ all: showAll })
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
  }, [showAll]);

  async function onDelete(row) {
    if (!window.confirm('Delete this holiday or leave?')) return;
    setError('');
    try {
      await deleteTimeOff(row.resource_id, row.id);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <header className="main-header">
        <div>
          <h1>Holidays and leaves</h1>
          <p className="subtitle">{showAll
            ? 'People currently away, or with an upcoming holiday or leave.'
            : 'People currently away, or whose holiday or leave starts in the next 30 days.'}</p>
        </div>
      </header>
      <div className="toolbar">
        <label className="check-inline">
          <input
            type="checkbox"
            checked={showAll}
            onChange={(event) => setShowAll(event.target.checked)}
          />
          Show all
        </label>
      </div>
      {error ? <p className="banner" role="alert">{error}</p> : null}
      {loading ? <p className="muted">Loading…</p> : rows.length === 0 ? (
        <p className="empty">{showAll
          ? 'No one is away or has an upcoming holiday or leave.'
          : 'No one is away or starting a holiday or leave in the next 30 days.'}</p>
      ) : (
        <table className="data">
          <thead>
            <tr>
              <th>Name</th>
              <th>Department</th>
              <th>Dates</th>
              <th>Note</th>
              {canEdit ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="clip-cell">
                  <span className="clip" title={row.name}>{row.name}</span>
                </td>
                <td>{row.department.name}</td>
                <td>{rangeLabel(row)}</td>
                <td className="clip-cell">
                  <span className="clip" title={noteLabel(row)}>{noteLabel(row)}</span>
                </td>
                {canEdit ? (
                  <td className="row-actions">
                    <button
                      type="button"
                      className="btn btn--ghost btn--icon"
                      title="Edit"
                      aria-label={`Edit holiday or leave for ${row.name}`}
                      onClick={() => setEditing(row)}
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
                      aria-label={`Delete holiday or leave for ${row.name}`}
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
      {editing ? (
        <TimeOffEditDialog
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </>
  );
}
