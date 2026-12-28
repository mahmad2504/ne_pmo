import { useEffect, useRef, useState } from 'react';
import { backupProgress, downloadBackup, importBackup, importRemoteBackup, listRemoteBackups } from '../api.js';

const CONFIRM = 'This deletes all current data and replaces it with this backup. Projects, people, reports, images, and sign-in accounts will be removed. Continue?';

function uploadPercent(upload) {
  if ((upload?.phase !== 'uploading' && upload?.phase !== 'downloading') || !upload.total) return null;
  return Math.min(100, Math.round((100 * upload.transferred) / upload.total));
}

function progressCopy(upload) {
  const percent = uploadPercent(upload);
  if (upload?.phase === 'downloading') {
    return {
      label: percent == null ? 'Downloading backup…' : `Downloading ${percent}%`,
      aria: percent == null ? 'Downloading backup' : 'Downloading backup',
    };
  }
  if (upload?.phase === 'importing') {
    return { label: 'Importing…', aria: 'Importing backup' };
  }
  return {
    label: percent == null ? 'Preparing backup…' : `Uploading ${percent}%`,
    aria: percent == null ? 'Preparing backup' : 'Uploading backup',
  };
}

function formatPakistan(value) {
  if (!value) return '';
  const bare = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})$/.exec(value);
  const date = new Date(bare ? `${bare[1]}Z` : value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function backupSentence(item) {
  const when = formatPakistan(item.created_at) || formatPakistan(item.modified);
  const who = item.created_by ? `${item.created_by} created this backup.` : 'This backup was created.';
  return when ? `${who} ${when}` : who;
}

function placedBackups(current) {
  return Array.isArray(current) ? current.filter((item) => item?.name) : [];
}

function compareBackupField(left, right) {
  const leftValue = left || '';
  const rightValue = right || '';
  if (leftValue === rightValue) return 0;
  if (!leftValue) return 1;
  if (!rightValue) return -1;
  return rightValue.localeCompare(leftValue);
}

function sortBackupsNewestFirst(items) {
  return [...items].sort((left, right) => (
    compareBackupField(left?.created_at, right?.created_at)
    || compareBackupField(left?.modified, right?.modified)
    || String(right?.name || '').localeCompare(String(left?.name || ''))
  ));
}

function RemoteList({ backups, current, busy, failed, onChoose }) {
  if (backups == null) {
    return <p className="backup-list__empty">Loading backups…</p>;
  }
  const placed = placedBackups(current);
  const listed = [...backups];
  placed.forEach((item) => {
    if (!listed.some((row) => row.name === item.name)) listed.push(item);
  });
  const sorted = sortBackupsNewestFirst(listed);
  if (!sorted.length) {
    if (failed) return null;
    return <p className="backup-list__empty">No backups in the upload folder.</p>;
  }
  return (
    <div className="backup-list" role="list">
      {sorted.map((item, index) => {
        const match = placed.find((row) => row.name === item.name);
        const inPlace = Boolean(match);
        const imported = inPlace ? formatPakistan(match.imported_at) : '';
        const latest = index === 0;
        return (
          <button
            key={item.name}
            type="button"
            className={inPlace ? 'backup-list__item backup-list__item--current' : 'backup-list__item'}
            role="listitem"
            disabled={busy || inPlace}
            onClick={() => onChoose(item.name)}
          >
            <span className="backup-list__title">
              <span className="backup-list__name">{backupSentence(item)}</span>
              {latest ? <span className="backup-list__latest">Latest</span> : null}
            </span>
            <span className="backup-list__meta">
              {inPlace ? `Already in place${imported ? `. Imported ${imported}` : ''}` : 'Press to import'}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function UploadProgress({ upload }) {
  const percent = uploadPercent(upload);
  const copy = progressCopy(upload);
  return (
    <div
      className="backup-progress"
      role="progressbar"
      aria-label={copy.aria}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
    >
      <p className="backup-progress__label">
        {copy.label}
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
  const [backups, setBackups] = useState(null);
  const [current, setCurrent] = useState([]);
  const inputRef = useRef(null);
  const pollRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void listRemoteBackups()
      .then((result) => {
        if (cancelled) return;
        setBackups(Array.isArray(result?.backups) ? result.backups : []);
        setCurrent(placedBackups(result?.current));
      })
      .catch((err) => {
        if (cancelled) return;
        setBackups([]);
        setError(err instanceof Error ? err.message : 'Could not list backups');
      });
    return () => {
      cancelled = true;
      window.clearInterval(pollRef.current);
    };
  }, []);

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
      try {
        const listed = await listRemoteBackups();
        setBackups(Array.isArray(listed?.backups) ? listed.backups : []);
        setCurrent(placedBackups(listed?.current));
      } catch {
        // The export already finished. The next time Backup opens, the list shows what is in place.
      }
      if (remoteError) {
        setNotice('Backup saved on this computer.');
        setError(remoteError);
      } else if (remotePath) setNotice('Backup uploaded.');
      else setNotice('Backup saved on this computer.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export the backup');
    } finally {
      window.clearInterval(pollRef.current);
      setUpload(null);
      setBusy('');
    }
  }

  function watchProgress(initial) {
    setUpload(initial);
    window.clearInterval(pollRef.current);
    pollRef.current = window.setInterval(() => {
      void backupProgress()
        .then((status) => {
          if (status?.phase && status.phase !== 'idle') setUpload(status);
        })
        .catch(() => {});
    }, 250);
  }

  async function onRemote(name) {
    if (!window.confirm(CONFIRM)) return;
    setBusy('import');
    setError('');
    setNotice('');
    watchProgress({ phase: 'downloading', transferred: 0, total: 0 });
    try {
      const result = await importRemoteBackup(name);
      setCurrent(placedBackups(result?.current));
      setNotice(result?.detail || 'Backup imported. Restart Keycloak, then sign in again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import the backup');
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
    if (placedBackups(current).some((item) => item.name === file.name)) {
      setError('This backup is already in place.');
      setNotice('');
      return;
    }
    if (!window.confirm(CONFIRM)) return;
    setBusy('import');
    setError('');
    setNotice('');
    try {
      const result = await importBackup(file);
      setCurrent(placedBackups(result?.current));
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
              Export uploads a backup to the server and saves a copy on this computer. Choose a backup below, or a .tar.gz on this computer, to replace all current data.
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
            {busy === 'import' && !upload ? 'Importing…' : 'Import a file'}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".tar.gz,application/gzip"
            hidden
            onChange={(event) => { void onFile(event); }}
          />
        </div>
        <RemoteList
          backups={backups}
          current={current}
          busy={Boolean(busy)}
          failed={Boolean(error)}
          onChoose={(name) => { void onRemote(name); }}
        />
        {upload ? <UploadProgress upload={upload} /> : null}
        {notice ? <p className="modal__notice" role="status">{notice}</p> : null}
        {error ? <p className="modal__error" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
