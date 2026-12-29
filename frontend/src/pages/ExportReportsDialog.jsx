import { useEffect, useState } from 'react';
import { fetchStatusReportImage, fetchStatusReportPdf, portfolioReport } from '../api.js';
import {
  createExportFolder,
  ensureExportFolderFree,
  portfolioFiles,
  reportingDate,
  selectedPortfolio,
} from '../portfolioReportHtml.js';

function localToday() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function GroupCheck({ checked, indeterminate, disabled, label, onChange }) {
  const [node, setNode] = useState(null);

  useEffect(() => {
    if (node) node.indeterminate = indeterminate;
  }, [node, indeterminate]);

  return (
    <label className="check-row">
      <input
        ref={setNode}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

async function writeExportFile(directory, filename, contents) {
  const handle = await directory.getFileHandle(filename, { create: true });
  const writable = await handle.createWritable();
  await writable.write(contents);
  await writable.close();
}

export default function ExportReportsDialog({ onClose }) {
  const [portfolio, setPortfolio] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [directory, setDirectory] = useState(null);
  const [asOf, setAsOf] = useState(localToday);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    portfolioReport()
      .then((data) => {
        if (!active) return;
        setPortfolio(data);
        const ids = (data.groups || []).flatMap((group) => (group.views || []).map((view) => view.id));
        setSelected(new Set(ids));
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
  }, []);

  const groups = portfolio?.groups || [];
  const viewIds = groups.flatMap((group) => (group.views || []).map((view) => view.id));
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
    if (!directory || !asOf || selected.size === 0) return;
    setExporting(true);
    setError('');
    try {
      await ensureExportFolderFree(directory, asOf);
      const chosen = selectedPortfolio(await portfolioReport(asOf), selected);
      const { files, attachments } = portfolioFiles(chosen, reportingDate(asOf));
      const target = await createExportFolder(directory, asOf);
      try {
        for (const file of files) {
          await writeExportFile(target, file.name, file.html);
        }
        if (attachments.length) {
          const folder = await target.getDirectoryHandle('attachments', { create: true });
          for (const item of attachments) {
            const blob = item.kind === 'pdf'
              ? await fetchStatusReportPdf(item.projectId, item.reportId, item.id)
              : await fetchStatusReportImage(item.projectId, item.reportId, item.id);
            await writeExportFile(folder, item.name, blob);
          }
        }
      } catch (err) {
        await directory.removeEntry(asOf, { recursive: true }).catch(() => {});
        throw err;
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
        aria-labelledby="export-reports-title"
      >
        <header className="modal__header">
          <h2 id="export-reports-title">Export reports</h2>
          <button type="button" className="icon-btn" aria-label="Close" disabled={exporting} onClick={onClose}>
            ×
          </button>
        </header>
        <p className="subtitle">
          Saves index.html and one HTML briefing for each selected view into a new folder named after
          the reporting date (yyyy-mm-dd) inside the folder you choose.
          A company group is a section in the index. Its views are the families in that section.
          Each project shows its latest status report up to the reporting date.
        </p>
        <form onSubmit={(event) => { void onExport(event); }}>
          <label className="export-picker__date">
            Reporting date
            <input
              type="date"
              value={asOf}
              required
              disabled={exporting}
              onChange={(event) => setAsOf(event.target.value)}
            />
          </label>
          <div className="export-picker__folder">
            <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => { void chooseFolder(); }}>
              Choose folder
            </button>
            <p>{directory ? directory.name : 'No folder chosen'}</p>
          </div>
          {loading ? <p className="muted">Loading…</p> : null}
          {!loading && viewIds.length === 0 ? <p className="muted">No views to export.</p> : null}
          {viewIds.length > 0 ? (
            <div className="export-picker">
              <div className="export-picker__head">
                <span>Groups and views</span>
                <span>
                  <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setMany(viewIds, true)}>
                    All
                  </button>
                  <button type="button" className="btn btn--ghost btn--sm" disabled={busy || selected.size === 0} onClick={() => setMany(viewIds, false)}>
                    None
                  </button>
                </span>
              </div>
              {groups.map((group) => {
                const ids = (group.views || []).map((view) => view.id);
                const checkedCount = ids.filter((id) => selected.has(id)).length;
                return (
                  <div className="export-picker__group" key={group.id ?? 'none'}>
                    <GroupCheck
                      checked={checkedCount === ids.length && ids.length > 0}
                      indeterminate={checkedCount > 0 && checkedCount < ids.length}
                      disabled={busy}
                      label={group.name}
                      onChange={(on) => setMany(ids, on)}
                    />
                    <div className="export-picker__views">
                      {(group.views || []).map((view) => (
                        <label className="check-row" key={view.id}>
                          <input
                            type="checkbox"
                            checked={selected.has(view.id)}
                            disabled={busy}
                            onChange={() => setMany([view.id], !selected.has(view.id))}
                          />
                          {view.name}
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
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
              disabled={busy || !directory || !asOf || selected.size === 0}
            >
              {exporting ? 'Exporting…' : 'Export'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
