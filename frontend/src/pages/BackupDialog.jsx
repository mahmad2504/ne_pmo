import { useEffect, useRef, useState } from 'react';
import { backupProgress, downloadBackup, importBackup } from '../api.js';

const CONFIRM = 'This replaces projects, people, reports, images, and sign-in accounts. Continue?';

function uploadPercent(upload) {
  if (upload?.phase !== 'uploading' || !upload.total) return null;
  return Math.min(100, Math.round((100 * upload.transferred) / upload.total));
}

function UploadProgress({ upload }) {
  const percent = uploadPercent(upload);
  return (
    <div
      className="backup-progress"
      role="progressbar"
      aria-label={percent == null ? 'Preparing backup' : 'Uploading backup'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
    >
      <p className="backup-progress__label">
        {percent == null ? 'Preparing backup…' : `Uploading ${percent}%`}
      </p>
      <div className="backup-progress__track">
        <div
          className={percent == null ? 'backup-progress__bar backup-progress__bar--indeterminate' : 'backup-progress__bar'}
          style={percent == null ? undefined : { width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

export default function BackupDialog({ onClose }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [upload, setUpload] = useState(null);
  const inputRef = useRef(null);
  const pollRef = useRef(0);

  useEffect(() => () => window.clearInterval(pollRef.current), []);

  async function onExport() {
    setBusy('export');
    setError('');
    setNotice('');
    setUpload({ phase: 'preparing', transferred: 0, total: 0 });
    window.clearInterval(pollRef.current);
    pollRef.current = window.setInterval(() => {
      void backupProgress()
        .then((status) => {
          if (status?.phase && status.phase !== 'idle') setUpload(status);
        })
        .catch(() => {});
    }, 250);
    try {
      const { remotePath, remoteError } = await downloadBackup();
      if (remoteError) setError(remoteError);
      else if (remotePath) setNotice('Backup uploaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export the backup');
    } finally {
      window.clearInterval(pollRef.current);
      setUpload(null);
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
            {busy === 'export' ? (upload?.phase === 'uploading' ? 'Uploading…' : 'Exporting…') : 'Export backup'}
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
        {upload ? <UploadProgress upload={upload} /> : null}
        {notice ? <p className="modal__notice" role="status">{notice}</p> : null}
        {error ? <p className="modal__error" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
