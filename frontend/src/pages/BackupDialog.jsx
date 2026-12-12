import { useRef, useState } from 'react';
import { downloadBackup, importBackup } from '../api.js';

const CONFIRM = 'This replaces projects, people, reports, images, and sign-in accounts. Continue?';

export default function BackupDialog({ onClose }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const inputRef = useRef(null);

  async function onExport() {
    setBusy('export');
    setError('');
    setNotice('');
    try {
      await downloadBackup();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export the backup');
    } finally {
      setBusy('');
    }
  }

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.tar.gz')) {
      setError('Choose a .tar.gz backup.');
      setNotice('');
      return;
    }
    if (!window.confirm(CONFIRM)) return;
    setBusy('import');
    setError('');
    setNotice('');
    try {
      const result = await importBackup(file);
      setNotice(result?.detail || 'Backup imported. Restart Keycloak, then sign in again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import the backup');
    } finally {
      setBusy('');
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!busy) onClose();
      }}
      role="presentation"
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal__header">
          <div className="modal__heading">
            <h2 id="backup-title">Backup</h2>
            <p className="modal__hint">
              Download a .tar.gz of the workspace, report images, and sign-in accounts. Keep the file, then import it here to replace the current data.
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close" disabled={busy} onClick={onClose}>
            ×
          </button>
        </header>
        <div className="backup-actions">
          <button type="button" className="btn btn--primary" disabled={Boolean(busy)} onClick={() => { void onExport(); }}>
            {busy === 'export' ? 'Exporting…' : 'Export backup'}
          </button>
          <button type="button" className="btn btn--secondary" disabled={Boolean(busy)} onClick={() => inputRef.current?.click()}>
            {busy === 'import' ? 'Importing…' : 'Import backup'}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".tar.gz,application/gzip"
            hidden
            onChange={(event) => { void onFile(event); }}
          />
        </div>
        {notice ? <p className="modal__notice" role="status">{notice}</p> : null}
        {error ? <p className="modal__error" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
