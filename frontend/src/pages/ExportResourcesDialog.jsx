import { useEffect, useState } from 'react';
import { resourceReport } from '../api.js';
import { resourceFiles, selectedResourceReport } from '../resourceReportHtml.js';

async function writeExportFile(directory, filename, contents) {
  const handle = await directory.getFileHandle(filename, { create: true });
  const writable = await handle.createWritable();
  await writable.write(contents);
  await writable.close();
}

export default function ExportResourcesDialog({ resigned = false, onClose }) {
  const [report, setReport] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [directory, setDirectory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    resourceReport({ resigned })
      .then((data) => {
        if (!active) return;
        setReport(data);
        setSelected(new Set((data.departments || []).map((department) => department.id)));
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
  }, [resigned]);

  const departments = report?.departments || [];
  const busy = loading || exporting;

  function setMany(ids, on) {
    setSelected((current) => {
      const next = new Set(current);
      ids.forEach((id) => {
        if (on) next.add(id);
        else next.delete(id);
      });
      return next;
    });
  }

  async function chooseFolder() {
    if (!window.showDirectoryPicker) {
      setError('This browser cannot choose a folder. Use Chrome or Edge.');
      return;
    }
    try {
      const picked = await window.showDirectoryPicker({ mode: 'readwrite' });
      setDirectory(picked);
      setError('');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Could not choose a folder');
    }
  }

  async function onExport(event) {
    event.preventDefault();
    if (!directory || selected.size === 0) return;
    setExporting(true);
    setError('');
    try {
      const chosen = selectedResourceReport(report, selected);
      const files = resourceFiles(chosen, new Date());
      for (const file of files) {
        await writeExportFile(directory, file.name, file.html);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export the reports');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!exporting) onClose();
      }}
      role="presentation"
    >
      <div
        className="modal modal--report"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-resources-title"
      >
        <header className="modal__header">
          <h2 id="export-resources-title">Export reports</h2>
          <button type="button" className="icon-btn" aria-label="Close" disabled={exporting} onClick={onClose}>
            ×
          </button>
        </header>
        <p className="subtitle">
          Saves index.html and one HTML briefing for each selected department into a folder you choose.
          The index is the dashboard. Each department file lists the people in that department.
        </p>
        <form onSubmit={(event) => { void onExport(event); }}>
          <div className="export-picker__folder">
            <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => { void chooseFolder(); }}>
              Choose folder
            </button>
            <p>{directory ? directory.name : 'No folder chosen'}</p>
          </div>
          {loading ? <p className="muted">Loading…</p> : null}
          {!loading && departments.length === 0 ? <p className="muted">No departments to export.</p> : null}
          {departments.length > 0 ? (
            <div className="export-picker">
              <div className="export-picker__head">
                <span>Departments</span>
                <span>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={busy}
                    onClick={() => setMany(departments.map((department) => department.id), true)}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={busy || selected.size === 0}
                    onClick={() => setMany(departments.map((department) => department.id), false)}
                  >
                    None
                  </button>
                </span>
              </div>
              <div className="export-picker__group">
                {departments.map((department) => (
                  <label className="check-row" key={department.id}>
                    <input
                      type="checkbox"
                      checked={selected.has(department.id)}
                      disabled={busy}
                      onChange={() => setMany([department.id], !selected.has(department.id))}
                    />
                    {department.name}
                    <span className="muted">({department.people?.length || 0})</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}
          {error ? <p className="modal__error" role="alert">{error}</p> : null}
          <footer className="modal__footer">
            <button type="button" className="btn btn--ghost" disabled={exporting} onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={busy || !directory || selected.size === 0}
            >
              {exporting ? 'Exporting…' : 'Export'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
