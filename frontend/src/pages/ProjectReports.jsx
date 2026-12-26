import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { fetchStatusReportImage, fetchStatusReportPdf } from '../api.js';
import { reportHasText, sanitizeReportHtml } from '../reportHtml.js';
import RichTextEditor from './RichTextEditor.jsx';

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_IMAGES = 8;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_PDFS = 3;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

const FLAGS = [
  { value: '', label: 'None' },
  { value: 'risk', label: 'Risk' },
  { value: 'issue', label: 'Issue' },
  { value: 'blocker', label: 'Blocker' },
  { value: 'decision', label: 'Decision' },
];

const FLAG_LABELS = {
  risk: 'Risk',
  issue: 'Issue',
  blocker: 'Blocker',
  decision: 'Decision',
};

const COPY = {
  report: {
    section: 'Reports',
    add: 'Add report',
    empty: 'No reports yet.',
    save: 'Save report',
    newTitle: 'New report',
    editTitle: 'Edit report',
    viewTitle: 'Report',
    bodyRequired: 'Report body is required.',
    openFirst: 'Save or cancel the open report first.',
    pages: 'Report pages',
    last: 'Last report on',
    noun: 'report',
  },
  note: {
    section: 'Notes',
    add: 'Add note',
    empty: 'No notes yet.',
    save: 'Save note',
    newTitle: 'New note',
    editTitle: 'Edit note',
    viewTitle: 'Note',
    bodyRequired: 'Note body is required.',
    openFirst: 'Save or cancel the open note first.',
    pages: 'Note pages',
    last: 'Last note on',
    noun: 'note',
  },
};

function localToday() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function reportDateInput(value) {
  const day = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : localToday();
}

function formatReportDate(value) {
  const day = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date)).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

const REPORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatLastReportOn(value) {
  const day = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const [year, month, date] = day.split('-').map(Number);
  return `${date} ${REPORT_MONTHS[month - 1]} ${year}`;
}

function stopEnter(event) {
  if (event.key === 'Enter') event.preventDefault();
}

function reportDraftDirty(draft, body, baseline) {
  if (!draft || !baseline) return false;
  if ((draft.date || '') !== (baseline.date || '')) return true;
  if ((draft.flag || '') !== (baseline.flag || '')) return true;
  if (String(draft.subProjectId || '') !== String(baseline.subProjectId || '')) return true;
  return sanitizeReportHtml(body) !== sanitizeReportHtml(baseline.body);
}

function fieldsFromReport(report) {
  return {
    date: reportDateInput(report.created_at),
    flag: report.flag || '',
    subProjectId: report.sub_project_id ? String(report.sub_project_id) : '',
    body: report.body || '',
  };
}

function reportChipText(report, dateLabel) {
  if (report?.sub_project_name) return `${dateLabel} · ${report.sub_project_name}`;
  return dateLabel;
}

function imageCount(report) {
  return Array.isArray(report?.images) ? report.images.length : 0;
}

function pdfCount(report) {
  return Array.isArray(report?.pdfs) ? report.pdfs.length : 0;
}

function pdfBadge(count) {
  return count === 1 ? '1 PDF' : `${count} PDFs`;
}

function attachmentNote(report) {
  const images = imageCount(report);
  const pdfs = pdfCount(report);
  const parts = [];
  if (images) parts.push(images === 1 ? '1 image' : `${images} images`);
  if (pdfs) parts.push(pdfBadge(pdfs));
  return parts.length ? `, ${parts.join(', ')}` : '';
}

function formatFileSize(size) {
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

function isReportPdf(file) {
  if (file?.type === 'application/pdf') return true;
  return /\.pdf$/i.test(file?.name || '');
}

function openBlob(url) {
  window.open(url, '_blank');
}

function isReportImage(file) {
  if (IMAGE_TYPES.has(file?.type)) return true;
  return /\.(png|jpe?g|webp|gif)$/i.test(file?.name || '');
}

function releasePending(items) {
  items.forEach((item) => URL.revokeObjectURL(item.url));
}

function ReportImageGallery({
  projectId,
  reportId,
  images,
  pending,
  readOnly,
  disabled,
  onAdd,
  onRemoveSaved,
  onRemovePending,
}) {
  const inputRef = useRef(null);
  const [previews, setPreviews] = useState([]);
  const imageKey = images.map((image) => image.id).join(',');

  useEffect(() => {
    if (!projectId || reportId == null || !images.length) {
      setPreviews([]);
      return undefined;
    }
    let cancelled = false;
    const created = [];
    Promise.all(images.map(async (image) => {
      const blob = await fetchStatusReportImage(projectId, reportId, image.id);
      const url = URL.createObjectURL(blob);
      created.push(url);
      return { id: image.id, url, filename: image.filename };
    })).then((rows) => {
      if (cancelled) {
        rows.forEach((row) => URL.revokeObjectURL(row.url));
        return;
      }
      setPreviews(rows);
    }).catch(() => {
      if (!cancelled) setPreviews([]);
    });
    return () => {
      cancelled = true;
      created.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [projectId, reportId, imageKey, images]);

  const visible = images.length + pending.length;

  return (
    <div className="report-images">
      {readOnly ? null : (
        <>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            Add images
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={(event) => {
              onAdd(event.target.files);
              event.target.value = '';
            }}
          />
        </>
      )}
      {visible ? (
        <div className="report-images__row">
          {images.map((image) => {
            const preview = previews.find((row) => row.id === image.id);
            return (
              <figure key={image.id} className="report-images__item">
                {preview?.url ? (
                  <img src={preview.url} alt={image.filename || 'Report image'} />
                ) : (
                  <span className="report-images__placeholder" />
                )}
                {readOnly ? null : (
                  <button
                    type="button"
                    className="report-images__remove"
                    aria-label={`Remove ${image.filename || 'image'}`}
                    disabled={disabled}
                    onClick={() => onRemoveSaved(image.id)}
                  >
                    ×
                  </button>
                )}
              </figure>
            );
          })}
          {pending.map((item) => (
            <figure key={item.key} className="report-images__item">
              <img src={item.url} alt={item.file.name || 'Report image'} />
              <button
                type="button"
                className="report-images__remove"
                aria-label={`Remove ${item.file.name || 'image'}`}
                disabled={disabled}
                onClick={() => onRemovePending(item.key)}
              >
                ×
              </button>
            </figure>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ReportPdfList({
  projectId,
  reportId,
  pdfs,
  pending,
  readOnly,
  busy,
  onAdd,
  onRemoveSaved,
  onRemovePending,
}) {
  const inputRef = useRef(null);
  const [openError, setOpenError] = useState('');
  const visible = pdfs.length + pending.length;

  async function openSaved(pdf) {
    setOpenError('');
    try {
      const blob = await fetchStatusReportPdf(projectId, reportId, pdf.id);
      const url = URL.createObjectURL(blob);
      openBlob(url);
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setOpenError(err.message || 'Could not open the PDF.');
    }
  }

  if (readOnly && !visible) return null;

  return (
    <div className="report-pdfs">
      {readOnly ? null : (
        <>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            Add PDF
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            onChange={(event) => {
              onAdd(event.target.files);
              event.target.value = '';
            }}
          />
        </>
      )}
      {visible ? (
        <ul className="report-pdfs__list">
          {pdfs.map((pdf) => (
            <li key={pdf.id} className="report-pdfs__item">
              <span className="report-pdfs__name" title={pdf.filename || 'PDF'}>{pdf.filename || 'PDF'}</span>
              <span className="report-pdfs__size">{formatFileSize(pdf.size)}</span>
              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => openSaved(pdf)}>
                Open
              </button>
              {readOnly ? null : (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  aria-label={`Remove ${pdf.filename || 'PDF'}`}
                  disabled={busy}
                  onClick={() => onRemoveSaved(pdf.id)}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
          {pending.map((item) => (
            <li key={item.key} className="report-pdfs__item">
              <span className="report-pdfs__name" title={item.file.name || 'PDF'}>{item.file.name || 'PDF'}</span>
              <span className="report-pdfs__size">{formatFileSize(item.file.size)}</span>
              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => openBlob(item.url)}>
                Open
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                aria-label={`Remove ${item.file.name || 'PDF'}`}
                disabled={busy}
                onClick={() => onRemovePending(item.key)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {openError ? (
        <p className="modal__error" role="alert">
          {openError}
        </p>
      ) : null}
    </div>
  );
}

function ReportComposer({
  draft,
  busy,
  error,
  readOnly = false,
  confirmingDelete = false,
  projectId,
  subProjects = [],
  images,
  pending,
  pdfs,
  pendingPdfs,
  onAddImages,
  onRemoveSaved,
  onRemovePending,
  onAddPdfs,
  onRemoveSavedPdf,
  onRemovePendingPdf,
  onChange,
  onBodyChange,
  onCancel,
  onSave,
  onDelete,
  onConfirmDelete,
  onCancelDelete,
  copy,
  plain = false,
}) {
  const titleId = useId();
  const title = draft.id == null ? copy.newTitle : readOnly ? copy.viewTitle : copy.editTitle;
  const locked = busy || readOnly;

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key !== 'Escape' || busy) return;
      event.preventDefault();
      onCancel();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [busy, onCancel]);

  function handleBackdrop(event) {
    if (busy || event.target !== event.currentTarget) return;
    onCancel();
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!readOnly) onSave();
  }

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdrop}>
      <form
        className="modal modal--report"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={handleSubmit}
      >
        <div className="modal__header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onCancel} disabled={busy} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal__form">
          <div className={`report-draft__fields${plain ? ' report-draft__fields--plain' : ''}`}>
            <label>
              Date
              <input
                type="date"
                value={draft.date}
                disabled={locked}
                onKeyDown={stopEnter}
                onChange={(event) => onChange({ ...draft, date: event.target.value })}
              />
            </label>
            {plain ? null : (
            <label>
              Flag
              <select
                value={draft.flag}
                disabled={locked}
                onKeyDown={stopEnter}
                onChange={(event) => onChange({ ...draft, flag: event.target.value })}
              >
                {FLAGS.map((item) => (
                  <option key={item.value || 'none'} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            )}
            {!plain && subProjects.length > 0 ? (
              <label>
                Sub-activity
                <select
                  value={draft.subProjectId || ''}
                  disabled={locked}
                  onKeyDown={stopEnter}
                  onChange={(event) => onChange({ ...draft, subProjectId: event.target.value })}
                >
                  <option value="">Whole project</option>
                  {subProjects.map((item) => (
                    <option key={item.id} value={String(item.id)}>{item.name}</option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <RichTextEditor
            key={draft.key}
            initialValue={draft.body || ''}
            disabled={locked}
            label={copy.viewTitle}
            onChange={onBodyChange}
          />
          {plain ? null : (
          <>
          <ReportImageGallery
            projectId={projectId}
            reportId={draft.id}
            images={images}
            pending={pending}
            readOnly={readOnly}
            disabled={locked}
            onAdd={onAddImages}
            onRemoveSaved={onRemoveSaved}
            onRemovePending={onRemovePending}
          />
          <ReportPdfList
            projectId={projectId}
            reportId={draft.id}
            pdfs={pdfs}
            pending={pendingPdfs}
            readOnly={readOnly}
            busy={busy}
            onAdd={onAddPdfs}
            onRemoveSaved={onRemoveSavedPdf}
            onRemovePending={onRemovePendingPdf}
          />
          </>
          )}
          {error ? (
            <p className="modal__error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className={`modal__footer${onDelete ? ' modal__footer--split' : ''}`}>
          {onDelete ? (
            <div className="modal__footer-actions">
              {confirmingDelete ? (
                <>
                  <button type="button" className="btn btn--ghost" onClick={onCancelDelete} disabled={busy}>
                    Cancel
                  </button>
                  <button type="button" className="btn btn--danger" onClick={onConfirmDelete} disabled={busy}>
                    Confirm
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn--danger" onClick={onDelete} disabled={busy}>
                  Delete
                </button>
              )}
            </div>
          ) : null}
          <div className="modal__footer-actions">
            {readOnly ? (
              <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={busy}>
                Close
              </button>
            ) : (
              <>
                <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={busy}>
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={busy}>
                  {busy ? 'Saving…' : copy.save}
                </button>
              </>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

function ReportPendingDialog({ error = '', busy = false, onClose }) {
  const titleId = useId();

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function handleBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    onClose();
  }

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdrop}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal__header">
          <h2 id={titleId}>Report</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal__form">
          {busy ? <p className="muted">Loading…</p> : null}
          {error ? (
            <p className="modal__error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="modal__footer">
          <div className="modal__footer-actions">
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function StatusReportDialog({
  projectId,
  report,
  creating = false,
  defaultSubProjectId = null,
  error = '',
  busy = false,
  canEdit = false,
  subProjects = [],
  onClose,
  onSave,
  onDelete,
}) {
  if (!report) {
    if (creating && canEdit && onSave) {
      return (
        <ProjectReports
          projectId={projectId}
          reports={[]}
          latestReport={null}
          launchNew
          defaultSubProjectId={defaultSubProjectId}
          subProjects={subProjects}
          busy={busy}
          error={error}
          onSave={onSave}
          onDismiss={onClose}
        />
      );
    }
    return <ReportPendingDialog error={error} busy={busy} onClose={onClose} />;
  }
  if (canEdit && onSave) {
    return (
      <ProjectReports
        projectId={projectId}
        reports={[report]}
        latestReport={report}
        launchReport={report}
        subProjects={subProjects}
        busy={busy}
        error={error}
        onSave={onSave}
        onDelete={onDelete}
        onDismiss={onClose}
      />
    );
  }
  const draft = {
    id: report.id,
    ...fieldsFromReport(report),
    key: `view-${report.id}`,
  };
  const scopedSubs = report.sub_project_id
    ? [{ id: report.sub_project_id, name: report.sub_project_name || 'Sub-activity' }]
    : [];
  return (
    <ReportComposer
      draft={draft}
      busy={busy}
      error={error}
      readOnly
      projectId={projectId}
      subProjects={scopedSubs}
      images={report.images || []}
      pending={[]}
      pdfs={report.pdfs || []}
      pendingPdfs={[]}
      onAddImages={() => {}}
      onRemoveSaved={() => {}}
      onRemovePending={() => {}}
      onAddPdfs={() => {}}
      onRemoveSavedPdf={() => {}}
      onRemovePendingPdf={() => {}}
      onChange={() => {}}
      onBodyChange={() => {}}
      onCancel={onClose}
      onSave={() => {}}
      copy={COPY.report}
    />
  );
}

export default function ProjectReports({
  variant = 'report',
  projectId,
  reports = [],
  latestReport = null,
  total = 0,
  page = 1,
  pageSize = 5,
  busy = false,
  error = '',
  subProjects = [],
  defaultSubProjectId = null,
  onSave,
  onDelete,
  onPageChange,
  onDirtyChange,
  launchReport = null,
  launchNew = false,
  onDismiss,
}) {
  const copy = COPY[variant] || COPY.report;
  const plain = variant === 'note';
  const panelId = useId();
  const launchedNew = Boolean(launchNew) && !launchReport;
  const launched = launchReport
    ? fieldsFromReport(launchReport)
    : launchedNew
      ? {
          date: localToday(),
          flag: '',
          subProjectId: !plain && defaultSubProjectId ? String(defaultSubProjectId) : '',
          body: '',
        }
      : null;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => (
    launchReport
      ? { id: launchReport.id, ...launched, key: `edit-${launchReport.id}` }
      : launchedNew
        ? { id: null, date: launched.date, flag: '', subProjectId: launched.subProjectId, key: `new-${Date.now()}` }
        : null
  ));
  const [baseline, setBaseline] = useState(launched);
  const [body, setBody] = useState(launched?.body || '');
  const [localError, setLocalError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [savedImages, setSavedImages] = useState(launchReport?.images || []);
  const [pendingImages, setPendingImages] = useState([]);
  const [removedImageIds, setRemovedImageIds] = useState([]);
  const [savedPdfs, setSavedPdfs] = useState(launchReport?.pdfs || []);
  const [pendingPdfs, setPendingPdfs] = useState([]);
  const [removedPdfIds, setRemovedPdfIds] = useState([]);
  const canEdit = Boolean(onSave);
  const visibleImages = useMemo(
    () => savedImages.filter((image) => !removedImageIds.includes(image.id)),
    [savedImages, removedImageIds],
  );
  const visiblePdfs = useMemo(
    () => savedPdfs.filter((pdf) => !removedPdfIds.includes(pdf.id)),
    [savedPdfs, removedPdfIds],
  );
  const reportDirty = Boolean(draft) && (
    reportDraftDirty(draft, body, baseline)
    || pendingImages.length > 0
    || removedImageIds.length > 0
    || pendingPdfs.length > 0
    || removedPdfIds.length > 0
  );

  useEffect(() => {
    onDirtyChange?.(reportDirty);
  }, [onDirtyChange, reportDirty]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  function resetImages(images = []) {
    setPendingImages((current) => {
      releasePending(current);
      return [];
    });
    setRemovedImageIds([]);
    setSavedImages(images);
  }

  function resetPdfs(pdfs = []) {
    setPendingPdfs((current) => {
      releasePending(current);
      return [];
    });
    setRemovedPdfIds([]);
    setSavedPdfs(pdfs);
  }

  function closeDraft() {
    if (busy) return;
    resetImages([]);
    resetPdfs([]);
    setDraft(null);
    setBaseline(null);
    setBody('');
    setLocalError('');
    setConfirmingDelete(false);
    if (onDismiss) onDismiss();
  }

  function replaceDraft() {
    if (draft && reportDirty) {
      setLocalError(copy.openFirst);
      return false;
    }
    return true;
  }

  function startAdd() {
    if (draft?.id == null && draft != null) return;
    if (!replaceDraft()) return;
    const subProjectId = plain || !defaultSubProjectId ? '' : String(defaultSubProjectId);
    const next = { date: localToday(), flag: '', subProjectId, body: '' };
    setConfirmingDelete(false);
    setOpen(true);
    setLocalError('');
    setBody('');
    resetImages([]);
    resetPdfs([]);
    setBaseline(next);
    setDraft({ id: null, date: next.date, flag: '', subProjectId, key: `new-${Date.now()}` });
  }

  function startEdit(report) {
    if (draft?.id === report.id) return;
    if (!replaceDraft()) return;
    const next = {
      date: reportDateInput(report.created_at),
      flag: report.flag || '',
      subProjectId: report.sub_project_id ? String(report.sub_project_id) : '',
      body: report.body || '',
    };
    setConfirmingDelete(false);
    setLocalError('');
    setBody(next.body);
    resetImages(report.images || []);
    resetPdfs(report.pdfs || []);
    setBaseline(next);
    setDraft({
      id: report.id,
      date: next.date,
      flag: next.flag,
      subProjectId: next.subProjectId,
      body: next.body,
      key: `edit-${report.id}`,
    });
  }

  async function saveReport() {
    if (!draft || busy || !onSave) return;
    if (!draft.date) {
      setLocalError('Choose a date.');
      return;
    }
    const stored = sanitizeReportHtml(body);
    if (!reportHasText(stored)) {
      setLocalError(copy.bodyRequired);
      return;
    }
    setLocalError('');
    try {
      await onSave({
        id: draft.id,
        body: stored,
        created_at: `${draft.date}T00:00:00Z`,
        flag: draft.flag || null,
        sub_project_id: draft.subProjectId ? Number(draft.subProjectId) : null,
        removeImageIds: removedImageIds,
        addImages: pendingImages.map((item) => item.file),
        removePdfIds: removedPdfIds,
        addPdfs: pendingPdfs.map((item) => item.file),
      });
      closeDraft();
    } catch (err) {
      if (!err?.savedId) return;
      const remaining = new Set(err.remainingFiles || []);
      const removedLeft = new Set(err.remainingRemoveIds || []);
      const dropped = new Set(removedImageIds.filter((id) => !removedLeft.has(id)));
      const remainingPdfs = new Set(err.remainingPdfFiles || []);
      const removedPdfsLeft = new Set(err.remainingPdfRemoveIds || []);
      const droppedPdfs = new Set(removedPdfIds.filter((id) => !removedPdfsLeft.has(id)));
      setDraft((current) => (current ? { ...current, id: err.savedId } : current));
      setBaseline((current) => (
        current ? { ...current, date: draft.date, flag: draft.flag || '', subProjectId: draft.subProjectId || '', body: stored } : current
      ));
      setRemovedImageIds([...(err.remainingRemoveIds || [])]);
      setSavedImages((current) => [
        ...current.filter((image) => !dropped.has(image.id)),
        ...(err.uploaded || []),
      ]);
      setPendingImages((current) => {
        const next = [];
        current.forEach((item) => {
          if (remaining.has(item.file)) next.push(item);
          else URL.revokeObjectURL(item.url);
        });
        return next;
      });
      setRemovedPdfIds([...(err.remainingPdfRemoveIds || [])]);
      setSavedPdfs((current) => [
        ...current.filter((pdf) => !droppedPdfs.has(pdf.id)),
        ...(err.uploadedPdfs || []),
      ]);
      setPendingPdfs((current) => {
        const next = [];
        current.forEach((item) => {
          if (remainingPdfs.has(item.file)) next.push(item);
          else URL.revokeObjectURL(item.url);
        });
        return next;
      });
      setLocalError(err.message || 'Could not save the report attachments.');
    }
  }

  function addImages(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    const kept = savedImages.filter((image) => !removedImageIds.includes(image.id)).length + pendingImages.length;
    let room = MAX_IMAGES - kept;
    const accepted = [];
    let message = '';
    files.forEach((file) => {
      if (message) return;
      const name = file.name || 'Image';
      if (!isReportImage(file)) {
        message = `${name} must be a PNG, JPEG, WebP, or GIF.`;
        return;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        message = `${name} must be 4 MB or smaller.`;
        return;
      }
      if (room <= 0) {
        message = 'A report can have at most 8 images.';
        return;
      }
      room -= 1;
      accepted.push({
        key: `${name}-${file.size}-${Date.now()}-${accepted.length}`,
        file,
        url: URL.createObjectURL(file),
      });
    });
    if (accepted.length) setPendingImages((current) => [...current, ...accepted]);
    setLocalError(message);
  }

  function addPdfs(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    const kept = savedPdfs.filter((pdf) => !removedPdfIds.includes(pdf.id)).length + pendingPdfs.length;
    let room = MAX_PDFS - kept;
    const accepted = [];
    let message = '';
    files.forEach((file) => {
      if (message) return;
      const name = file.name || 'PDF';
      if (!isReportPdf(file)) {
        message = `${name} must be a PDF.`;
        return;
      }
      if (file.size > MAX_PDF_BYTES) {
        message = `${name} must be 20 MB or smaller.`;
        return;
      }
      if (room <= 0) {
        message = 'A report can have at most 3 PDFs.';
        return;
      }
      room -= 1;
      accepted.push({
        key: `${name}-${file.size}-${Date.now()}-${accepted.length}`,
        file,
        url: URL.createObjectURL(file),
      });
    });
    if (accepted.length) setPendingPdfs((current) => [...current, ...accepted]);
    setLocalError(message);
  }

  function removePendingImage(key) {
    setPendingImages((current) => {
      const item = current.find((row) => row.key === key);
      if (item) URL.revokeObjectURL(item.url);
      return current.filter((row) => row.key !== key);
    });
  }

  function removePendingPdf(key) {
    setPendingPdfs((current) => {
      const item = current.find((row) => row.key === key);
      if (item) URL.revokeObjectURL(item.url);
      return current.filter((row) => row.key !== key);
    });
  }

  async function removeReport(reportId) {
    if (busy) return;
    setLocalError('');
    try {
      await onDelete(reportId);
      setConfirmingDelete(false);
      if (draft?.id === reportId) closeDraft();
    } catch {
      // The parent surfaces the request error.
    }
  }

  const lastReportOn = formatLastReportOn(latestReport?.created_at);
  const count = Number.isFinite(total) ? total : reports.length;
  const pageCount = Math.max(1, Math.ceil(count / pageSize));
  const safePage = Math.min(Math.max(page, 1), pageCount);
  const rangeStart = count === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, count);
  const showPager = count > pageSize;

  const composer = draft ? (
    <ReportComposer
      draft={draft}
      busy={busy}
      readOnly={!canEdit}
      confirmingDelete={confirmingDelete}
      error={localError || error}
      projectId={projectId}
      subProjects={subProjects}
      images={visibleImages}
      pending={pendingImages}
      pdfs={visiblePdfs}
      pendingPdfs={pendingPdfs}
      onAddImages={addImages}
      onRemoveSaved={(imageId) => setRemovedImageIds((current) => (current.includes(imageId) ? current : [...current, imageId]))}
      onRemovePending={removePendingImage}
      onAddPdfs={addPdfs}
      onRemoveSavedPdf={(pdfId) => setRemovedPdfIds((current) => (current.includes(pdfId) ? current : [...current, pdfId]))}
      onRemovePendingPdf={removePendingPdf}
      onChange={setDraft}
      onBodyChange={setBody}
      onCancel={closeDraft}
      onSave={saveReport}
      onDelete={canEdit && draft.id != null && onDelete ? () => setConfirmingDelete(true) : undefined}
      onConfirmDelete={() => removeReport(draft.id)}
      onCancelDelete={() => setConfirmingDelete(false)}
      copy={copy}
      plain={plain}
    />
  ) : null;
  if (launchReport || launchNew) return composer;

  return (
    <>
    <div className="subprojects project-fold">
      <div className="subprojects__header">
        <div className="subprojects__heading">
          <button
            type="button"
            className="subprojects__toggle"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((current) => !current)}
            disabled={busy}
          >
            <span className={`subprojects__chevron${open ? ' subprojects__chevron--open' : ''}`} aria-hidden="true" />
            <span className="subprojects__label">{copy.section}</span>
            <span className="subprojects__count">{count}</span>
          </button>
          {!open && latestReport && lastReportOn ? (
            <button
              type="button"
              className={`report-label report-label--${plain ? 'none' : (latestReport.flag || 'none')}${draft?.id === latestReport.id ? ' report-label--current' : ''}`}
              aria-label={
                plain || !FLAG_LABELS[latestReport.flag]
                  ? `${canEdit ? 'Edit' : 'View'} ${copy.noun} from ${lastReportOn}${plain ? '' : attachmentNote(latestReport)}`
                  : `${canEdit ? 'Edit' : 'View'} ${copy.noun} from ${lastReportOn}, ${FLAG_LABELS[latestReport.flag]}${attachmentNote(latestReport)}`
              }
              aria-pressed={draft?.id === latestReport.id}
              title={plain ? lastReportOn : (FLAG_LABELS[latestReport.flag] || 'No flag')}
              disabled={busy}
              onClick={() => startEdit(latestReport)}
            >
              {copy.last} {lastReportOn}
              {!plain && imageCount(latestReport) ? <span className="report-label__count">{imageCount(latestReport)}</span> : null}
              {!plain && pdfCount(latestReport) ? <span className="report-label__count">{pdfBadge(pdfCount(latestReport))}</span> : null}
            </button>
          ) : null}
        </div>
        {onSave ? (
          <button type="button" className="btn btn--secondary btn--sm" onClick={startAdd} disabled={busy}>
            {copy.add}
          </button>
        ) : null}
      </div>
      <div id={panelId} hidden={!open}>
        {error && !draft ? (
          <p className="modal__error" role="alert">
            {error}
          </p>
        ) : null}
        {count === 0 ? (
          <p className="subprojects__empty">{copy.empty}</p>
        ) : (
          <ul className="report-labels">
            {reports.map((report) => {
              const dateLabel = plain
                ? formatReportDate(report.created_at)
                : reportChipText(report, formatReportDate(report.created_at));
              const flagLabel = plain ? '' : FLAG_LABELS[report.flag];
              const editingThis = draft?.id === report.id;
              const action = canEdit ? 'Edit' : 'View';
              const name = flagLabel
                ? `${action} ${copy.noun} from ${dateLabel}, ${flagLabel}${attachmentNote(report)}`
                : `${action} ${copy.noun} from ${dateLabel}${plain ? '' : attachmentNote(report)}`;
              return (
                <li key={report.id}>
                  <button
                    type="button"
                    className={`report-label report-label--${plain ? 'none' : (report.flag || 'none')}${editingThis ? ' report-label--current' : ''}`}
                    aria-label={name}
                    aria-pressed={editingThis}
                    title={plain ? dateLabel : (flagLabel || 'No flag')}
                    disabled={busy}
                    onClick={() => startEdit(report)}
                  >
                    {dateLabel}
                    {!plain && imageCount(report) ? <span className="report-label__count">{imageCount(report)}</span> : null}
                    {!plain && pdfCount(report) ? <span className="report-label__count">{pdfBadge(pdfCount(report))}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {showPager ? (
          <nav className="pager" aria-label={copy.pages}>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => onPageChange?.(safePage - 1)}
              disabled={busy || safePage <= 1}
            >
              Previous
            </button>
            <span className="pager__status">
              {rangeStart}–{rangeEnd} of {count}
              <span className="visually-hidden">, page {safePage} of {pageCount}</span>
            </span>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => onPageChange?.(safePage + 1)}
              disabled={busy || safePage >= pageCount}
            >
              Next
            </button>
          </nav>
        ) : null}
      </div>
    </div>
    {composer}
    </>
  );
}
