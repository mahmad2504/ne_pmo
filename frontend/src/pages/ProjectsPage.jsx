import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  archiveProject,
  createProject,
  createProjectGroup,
  createAllSection,
  createProjectSection,
  deleteAllSection,
  deleteProjectSection,
  createStatusReport,
  deleteStatusReport,
  deleteStatusReportImage,
  deleteStatusReportPdf,
  getProject,
  getResource,
  listAllSections,
  listLifecycle,
  listProjects,
  listStatusReports,
  listTags,
  updateStatusReport,
  uploadStatusReportImage,
  uploadStatusReportPdf,
  moveAllSection,
  moveProjectSection,
  setAllSection,
  setProjectSection,
  updateProjectSection,
} from '../api.js';
import ChoiceCombobox from '../components/ViewCombobox.jsx';
import ExportReportsDialog from './ExportReportsDialog.jsx';
import { StatusReportDialog } from './ProjectReports.jsx';
import ProjectUsersDialog, { UsersButton } from './ProjectUsersDialog.jsx';
import SubActivityDialog from './SubActivityDialog.jsx';
import { currentReportLink, currentScopeReports, isDelayedReport, pmoReportStatus, reportDelayLabel } from './reportTone.js';
import { groupBySection, rankByPosition, sectionOptionsForKind } from '../viewSectionName.js';

const emptyForm = {
  name: '',
  description: '',
  status: 'assessment',
  group_ids: [],
  cadence: '7',
  reports_with_pmo: true,
  externalUrl: '',
  tags: [],
};
const emptyView = { name: '', description: '', kind: '' };
const emptySection = { name: '', id: null };
const VIEW_KINDS = [
  { value: 'company', label: 'Company' },
  { value: 'department', label: 'Department' },
  { value: 'workstream', label: 'Workstream' },
];
const VIEW_KIND_ORDER = new Map(VIEW_KINDS.map((item, index) => [item.value, index]));

function viewsByType(items) {
  return [...items].sort((left, right) => {
    const leftRank = VIEW_KIND_ORDER.get(left.kind) ?? VIEW_KIND_ORDER.size;
    const rightRank = VIEW_KIND_ORDER.get(right.kind) ?? VIEW_KIND_ORDER.size;
    return leftRank - rightRank;
  });
}

function sectionViews(projects, catalog) {
  return [
    ...(catalog || []),
    ...projects.flatMap((row) => row.groups || []),
  ];
}

function sectionIdOf(row, viewId, knownIds) {
  const membership = (row.groups || []).find((item) => item.id === viewId);
  const sectionId = membership?.section_id ?? null;
  if (sectionId == null || (knownIds && !knownIds.has(sectionId))) return null;
  return sectionId;
}

function withSection(row, viewId, section) {
  return {
    ...row,
    groups: (row.groups || []).map((item) => (
      item.id === viewId
        ? { ...item, section_id: section ? section.id : null, section_name: section ? section.name : null }
        : item
    )),
  };
}

function placedSectionId(row, viewId, knownIds) {
  if (viewId) return sectionIdOf(row, viewId, knownIds);
  const sectionId = row.section_id ?? null;
  if (sectionId == null || (knownIds && !knownIds.has(sectionId))) return null;
  return sectionId;
}

function withPlacement(row, viewId, section) {
  if (viewId) return withSection(row, viewId, section);
  return {
    ...row,
    section_id: section ? section.id : null,
    section_name: section ? section.name : null,
  };
}

function DragHandle({ name, onDragStart, onDragEnd }) {
  return (
    <div
      className="drag-handle"
      role="button"
      tabIndex={0}
      draggable
      aria-label={`Move ${name}`}
      title="Drag to a section"
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="9" cy="6" r="1.4" fill="currentColor" />
        <circle cx="15" cy="6" r="1.4" fill="currentColor" />
        <circle cx="9" cy="12" r="1.4" fill="currentColor" />
        <circle cx="15" cy="12" r="1.4" fill="currentColor" />
        <circle cx="9" cy="18" r="1.4" fill="currentColor" />
        <circle cx="15" cy="18" r="1.4" fill="currentColor" />
      </svg>
    </div>
  );
}

function ReportIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" d="M7 3.5h7l5 5V20.5H7z" />
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" d="M14 3.5V9h5" />
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="M9.5 13h5M9.5 16.5h5" />
    </svg>
  );
}

function ViewsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" d="M12 3.5 20 8 12 12.5 4 8Z" />
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M4 12 12 16.5 20 12" />
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M4 16 12 20.5 20 16" />
    </svg>
  );
}

function ActivitiesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="4.5" cy="6" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="M9 6h11" />
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M4.5 8.2V18M4.5 12H8.5M4.5 18H8.5" />
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="M10.5 12H20M10.5 18H20" />
    </svg>
  );
}

function SectionArrow({ direction }) {
  const up = direction === 'up';
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d={up ? 'M6 14.5 12 8.5l6 6' : 'M6 9.5 12 15.5l6-6'}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SectionGroup({
  section,
  title,
  rows,
  columnCount,
  canEdit,
  dropOver,
  onDragOver,
  onDrop,
  onRename,
  onDelete,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  renderProject,
}) {
  return (
    <>
      <SectionBand
        title={title || section.name}
        columnCount={columnCount}
        dropOver={dropOver}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onRename={canEdit && section ? onRename : null}
        onDelete={canEdit && section ? onDelete : null}
        canMoveUp={canMoveUp}
        canMoveDown={canMoveDown}
        onMoveUp={canEdit && section ? onMoveUp : null}
        onMoveDown={canEdit && section ? onMoveDown : null}
      />
      {rows.map((row) => renderProject(row))}
    </>
  );
}

function SectionBand({
  title,
  columnCount,
  dropOver,
  onDragOver,
  onDrop,
  onRename,
  onDelete,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
}) {
  const showActions = onRename || onDelete || onMoveUp || onMoveDown;
  return (
    <tr
      className={dropOver ? 'section-band section-band--over' : 'section-band'}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <th className="section-band" colSpan={columnCount} scope="rowgroup">
        <div className="section-band__bar">
          <span className="section-band__name">{title}</span>
          {showActions ? (
            <span className="section-band__actions">
              {onMoveUp ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--icon"
                  aria-label={`Move ${title} up`}
                  title="Move up"
                  disabled={!canMoveUp}
                  onClick={onMoveUp}
                >
                  <SectionArrow direction="up" />
                </button>
              ) : null}
              {onMoveDown ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--icon"
                  aria-label={`Move ${title} down`}
                  title="Move down"
                  disabled={!canMoveDown}
                  onClick={onMoveDown}
                >
                  <SectionArrow direction="down" />
                </button>
              ) : null}
              {onRename ? (
                <button type="button" className="btn btn--ghost btn--sm" onClick={onRename}>Rename</button>
              ) : null}
              {onDelete ? (
                <button type="button" className="btn btn--ghost btn--sm" onClick={onDelete}>Delete</button>
              ) : null}
            </span>
          ) : null}
        </div>
      </th>
    </tr>
  );
}

function parseCadence(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { value: null };
  if (!/^\d+$/.test(trimmed) || Number(trimmed) > 365) {
    return { error: 'Report cadence must be a whole number from 0 to 365, or blank for none.' };
  }
  return { value: Number(trimmed) };
}

function parseExternalUrl(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { value: null };
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:/i.test(trimmed)) {
    return { error: 'External link must be an http or https address.' };
  }
  return { value: trimmed };
}

function ViewPicker({ groups, selectedIds, onToggle }) {
  const selected = new Set(selectedIds);
  const chosen = groups.filter((item) => selected.has(item.id));
  const available = groups.filter((item) => !selected.has(item.id));

  return (
    <div className="project-details__choice">
      <span className="project-details__caption">Views</span>
      {groups.length === 0 ? <p className="muted">No views yet. Create one from the projects list.</p> : (
        <>
          {available.length > 0 ? (
            <ChoiceCombobox items={available} onPick={onToggle} />
          ) : <p className="project-details__note">Every view already includes this project.</p>}
          {chosen.length > 0 ? (
            <ul className="label-list">
              {chosen.map((group) => (
                <li key={group.id} className="label-chip">
                  {group.name}
                  <button
                    type="button"
                    className="label-chip__remove"
                    aria-label={`Remove ${group.name}`}
                    onClick={() => onToggle(group.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : available.length === 0 ? <p className="muted">Not in a view</p> : null}
        </>
      )}
    </div>
  );
}

function LabelPicker({ labels, selectedNames, onToggle }) {
  const selected = new Set(selectedNames.map((name) => name.toLowerCase()));
  const chosen = labels.filter((item) => selected.has(item.name.toLowerCase()));
  const available = labels.filter((item) => !selected.has(item.name.toLowerCase()));

  return (
    <div className="project-details__choice">
      <span className="project-details__caption">Labels</span>
      {labels.length === 0 ? <p className="muted">No labels yet. Add them on the Labels page.</p> : (
        <>
          {available.length > 0 ? (
            <ChoiceCombobox
              items={available}
              label="Labels"
              placeholder="Choose a label"
              emptyText="No labels match"
              detail="title"
              onPick={(id) => {
                const item = available.find((label) => String(label.id) === String(id));
                if (item) onToggle(item.name);
              }}
            />
          ) : <p className="project-details__note">Every label is already on this project.</p>}
          {chosen.length > 0 ? (
            <ul className="label-list">
              {chosen.map((tag) => (
                <li key={tag.id} className="label-chip" title={tag.title}>
                  {tag.name}
                  <button
                    type="button"
                    className="label-chip__remove"
                    aria-label={`Remove ${tag.name}`}
                    onClick={() => onToggle(tag.name)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : available.length === 0 ? <p className="muted">No labels</p> : null}
        </>
      )}
    </div>
  );
}

function SectionMenu({ menu, sections, onPick, onClose }) {
  const panelRef = useRef(null);
  const [pos, setPos] = useState({ x: menu.x, y: menu.y });

  useEffect(() => {
    const node = panelRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const pad = 8;
    const x = menu.x + rect.width > window.innerWidth - pad
      ? Math.max(pad, window.innerWidth - rect.width - pad)
      : menu.x;
    const y = menu.y + rect.height > window.innerHeight - pad
      ? Math.max(pad, window.innerHeight - rect.height - pad)
      : menu.y;
    setPos({ x, y });
  }, [menu.x, menu.y, sections]);

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    function onPointer(event) {
      if (panelRef.current && !panelRef.current.contains(event.target)) onClose();
    }
    function onScroll() {
      onClose();
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  function item(sectionId, label) {
    const current = (menu.sectionId ?? null) === sectionId;
    return (
      <button
        key={sectionId ?? 'none'}
        type="button"
        role="menuitemradio"
        aria-checked={current}
        className={current ? 'section-menu__item section-menu__item--current' : 'section-menu__item'}
        onClick={() => onPick(sectionId)}
      >
        <span className="section-menu__mark" aria-hidden="true">{current ? '✓' : ''}</span>
        {label}
      </button>
    );
  }

  return (
    <div
      ref={panelRef}
      className="section-menu"
      role="menu"
      aria-label={`Section for ${menu.name}`}
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {item(null, 'Not in a section')}
      {sections.map((section) => item(section.id, section.name))}
    </div>
  );
}

const REPORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function scopeReportLabel(report) {
  const day = String(report?.created_at || '').slice(0, 10);
  let date = day;
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const [year, month, dateNum] = day.split('-').map(Number);
    date = `${dateNum} ${REPORT_MONTHS[month - 1]} ${year}`;
  }
  const scope = report?.sub_project_id == null
    ? 'Whole project'
    : (report.sub_project_name || 'Sub-activity');
  return date ? `${date} · ${scope}` : scope;
}

function ReportMenu({ menu, onPick, onClose }) {
  const panelRef = useRef(null);
  const [pos, setPos] = useState({ x: menu.x, y: menu.y });
  const reports = menu.reports || [];

  useEffect(() => {
    const node = panelRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const pad = 8;
    const x = menu.x + rect.width > window.innerWidth - pad
      ? Math.max(pad, window.innerWidth - rect.width - pad)
      : menu.x;
    const y = menu.y + rect.height > window.innerHeight - pad
      ? Math.max(pad, window.innerHeight - rect.height - pad)
      : menu.y;
    setPos({ x, y });
  }, [menu.x, menu.y, reports]);

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    function onPointer(event) {
      if (event.target instanceof Element && event.target.closest('[data-report-toggle]')) return;
      if (panelRef.current && !panelRef.current.contains(event.target)) onClose();
    }
    function onScroll() {
      onClose();
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      className="section-menu section-menu--reports"
      role="menu"
      aria-label={`Status reports for ${menu.name}`}
      style={{ left: pos.x, top: pos.y }}
    >
      {reports.map((report) => (
        <button
          key={report.id}
          type="button"
          role="menuitem"
          className="section-menu__item"
          onClick={() => onPick(report)}
        >
          {scopeReportLabel(report)}
        </button>
      ))}
    </div>
  );
}

function ViewsMenu({ menu, currentViewId, onPick, onClose }) {
  const panelRef = useRef(null);
  const [pos, setPos] = useState({ x: menu.x, y: menu.y });
  const groups = menu.groups || [];

  useEffect(() => {
    const node = panelRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const pad = 8;
    const x = menu.x + rect.width > window.innerWidth - pad
      ? Math.max(pad, window.innerWidth - rect.width - pad)
      : menu.x;
    const y = menu.y + rect.height > window.innerHeight - pad
      ? Math.max(pad, window.innerHeight - rect.height - pad)
      : menu.y;
    setPos({ x, y });
  }, [menu.x, menu.y, groups]);

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    function onPointer(event) {
      if (event.target instanceof Element && event.target.closest('[data-views-toggle]')) return;
      if (panelRef.current && !panelRef.current.contains(event.target)) onClose();
    }
    function onScroll() {
      onClose();
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      className="section-menu"
      role="menu"
      aria-label={`Views for ${menu.name}`}
      style={{ left: pos.x, top: pos.y }}
    >
      {groups.length === 0 ? <p className="section-menu__empty muted">Not in a view</p> : groups.map((group) => {
        const current = String(group.id) === String(currentViewId ?? '');
        return (
          <button
            key={group.id}
            type="button"
            role="menuitem"
            className={current ? 'section-menu__item section-menu__item--current' : 'section-menu__item'}
            onClick={() => onPick(group.id)}
          >
            {group.name}
          </button>
        );
      })}
    </div>
  );
}

function SubsPopover({ menu, onEnter, onLeave, onClose }) {
  const panelRef = useRef(null);
  const [pos, setPos] = useState({ x: menu.x, y: menu.y });

  useLayoutEffect(() => {
    const node = panelRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const pad = 8;
    let x = menu.x;
    let y = menu.y;
    if (x + rect.width > window.innerWidth - pad) {
      x = Math.max(pad, window.innerWidth - rect.width - pad);
    }
    if (y + rect.height > window.innerHeight - pad) {
      const above = menu.anchorTop - rect.height - 4;
      y = above >= pad ? above : Math.max(pad, window.innerHeight - rect.height - pad);
    }
    setPos({ x, y });
  }, [menu]);

  useEffect(() => {
    function onScroll(event) {
      if (panelRef.current && panelRef.current.contains(event.target)) return;
      onClose();
    }
    window.addEventListener('scroll', onScroll, true);
    return () => window.removeEventListener('scroll', onScroll, true);
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      id="subs-popover"
      className="subs-popover"
      role="tooltip"
      aria-label={`Sub-activities for ${menu.name}`}
      style={{ left: pos.x, top: pos.y }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      <ul>
        {menu.activities.map((item) => (
          <li key={item.id}>{item.name}</li>
        ))}
      </ul>
    </div>
  );
}

function ProjectRow({
  row,
  canEdit,
  canArrange,
  canPickSection,
  sectionId,
  onOpenMenu,
  labelFor,
  onOpen,
  onOpenReport,
  onAddReport,
  reportOpen,
  reportBusy,
  onOpenUsers,
  onOpenViews,
  viewsOpen,
  subsOpen,
  onShowSubs,
  onHideSubs,
  onArchive,
  onDragStart,
  onDragEnd,
}) {
  const noPmo = !row.reports_with_pmo;
  const reportStatus = noPmo ? '' : pmoReportStatus(row);
  const delay = reportDelayLabel(row);
  const reportLink = currentReportLink(row);
  const isSub = Boolean(row.parent_id);
  const subActivities = row.sub_activities || [];
  const subLabel = row.sub_activity_count === 1
    ? '1 sub-activity'
    : `${row.sub_activity_count} sub-activities`;
  const rowClass = [
    noPmo ? 'project-row--no-pmo' : (reportStatus ? `project-row--report-${reportStatus}` : ''),
    isSub ? 'project-row--sub' : '',
  ].filter(Boolean).join(' ') || undefined;

  function onContextMenu(event) {
    if (!canPickSection || row.archived) return;
    event.preventDefault();
    onOpenMenu({
      projectId: row.id,
      name: row.name,
      sectionId,
      x: event.clientX,
      y: event.clientY,
    });
  }

  return (
    <tr className={rowClass} onContextMenu={onContextMenu}>
      {canArrange ? (
        <td className="drag-col">
          {isSub || row.archived ? null : (
            <DragHandle
              name={row.name}
              onDragStart={(event) => onDragStart(event, row.id)}
              onDragEnd={onDragEnd}
            />
          )}
        </td>
      ) : null}
      <td className="name-col">
        <span className="name-cell">
          <button type="button" className="link project-name" onClick={() => onOpen(row.id)}>{row.name}</button>
          {row.status === 'blocked' ? <span className="flag flag--blocked">Blocked</span> : null}
        </span>
      </td>
      <td className="subs-col">
        {row.sub_activity_count > 0 ? (
          subActivities.length > 0 ? (
            <span
              className={subsOpen ? 'subs-count subs-count--open' : 'subs-count'}
              title={subLabel}
              aria-label={subLabel}
              aria-describedby={subsOpen ? 'subs-popover' : undefined}
              onMouseEnter={(event) => onShowSubs(row, event.currentTarget)}
              onMouseLeave={onHideSubs}
            >
              <ActivitiesIcon />
              <span>{row.sub_activity_count}</span>
            </span>
          ) : (
            <span className="subs-count subs-count--static" title={subLabel} aria-label={subLabel}>
              <ActivitiesIcon />
              <span>{row.sub_activity_count}</span>
            </span>
          )
        ) : null}
      </td>
      <td className="desc-cell" title={row.description || undefined}>
        {row.description ? <div className="desc-clamp">{row.description}</div> : <span className="muted">No description</span>}
      </td>
      <td className="people-col">
        <UsersButton count={row.resource_count ?? row.assignment_count} onClick={() => onOpenUsers(row)} />
      </td>
      <td className="status-col">
        <span className="status-label">
          <span className={`status-text status-text--${row.status}${noPmo ? ' status-text--report-none' : (reportStatus ? ` status-text--report-${reportStatus}` : '')}`}>{labelFor(row.status)}</span>
          {row.archived ? <span className="flag">Archived</span> : null}
        </span>
      </td>
      <td className="views-col">
        <button
          type="button"
          className="btn btn--ghost btn--icon"
          title="Views"
          aria-label={`Views for ${row.name}`}
          aria-haspopup="menu"
          aria-expanded={viewsOpen}
          data-views-toggle=""
          onClick={(event) => onOpenViews(row, event.currentTarget)}
        >
          <ViewsIcon />
        </button>
      </td>
      <td className="report-col">
        {reportLink ? (
          <button
            type="button"
            className={`report-link status-text--report-${reportLink.status}`}
            title={reportLink.title}
            aria-label={`${canEdit && !row.archived ? 'Edit' : 'View'} status report for ${row.name}`}
            aria-haspopup="menu"
            aria-expanded={reportOpen}
            data-report-project={row.id}
            data-report-toggle=""
            disabled={reportBusy}
            onClick={(event) => onOpenReport(row, event.currentTarget)}
          >
            <ReportIcon />
          </button>
        ) : noPmo ? (
          <span className="flag flag--no-pmo" title="Not reporting with PMO">No PMO</span>
        ) : delay && canEdit && !row.archived ? (
          <button
            type="button"
            className={`flag flag--report-${delay.status} flag--report-action`}
            title={`${delay.title}. Add status`}
            aria-label={`Add status for ${row.name}`}
            disabled={reportBusy}
            onClick={() => onAddReport(row)}
          >
            {delay.text}
          </button>
        ) : delay ? (
          <span className={`flag flag--report-${delay.status}`} title={delay.title}>{delay.text}</span>
        ) : null}
      </td>
      {canEdit ? (
        <td className="archive-col">
          {!isSub && row.status === 'completed' && !row.archived ? (
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              title="Archive"
              aria-label={`Archive ${row.name}`}
              onClick={() => onArchive(row)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" d="M3 7h18v3H3z" />
                <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" d="M5 10v9h14v-9" />
                <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="M10 14h4" />
              </svg>
            </button>
          ) : null}
        </td>
      ) : null}
    </tr>
  );
}

export default function ProjectsPage({
  canEdit,
  group,
  groups,
  setId,
  viewSets = [],
  resourceId,
  onSelectGroup,
  onEditView,
  onOpenProject,
  onClearResource,
  onGroupsChanged,
}) {
  const [rows, setRows] = useState([]);
  const [lifecycle, setLifecycle] = useState([]);
  const [labels, setLabels] = useState([]);
  const [q, setQ] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [viewForm, setViewForm] = useState(emptyView);
  const [showForm, setShowForm] = useState(false);
  const [showViewForm, setShowViewForm] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [viewFormError, setViewFormError] = useState('');
  const [sections, setSections] = useState([]);
  const [sectionForm, setSectionForm] = useState(emptySection);
  const [showSectionForm, setShowSectionForm] = useState(false);
  const [sectionFormError, setSectionFormError] = useState('');
  const [draggingId, setDraggingId] = useState(null);
  const [dropKey, setDropKey] = useState(null);
  const [sectionMenu, setSectionMenu] = useState(null);
  const [viewsMenu, setViewsMenu] = useState(null);
  const [subsMenu, setSubsMenu] = useState(null);
  const [loading, setLoading] = useState(true);
  const [usersProject, setUsersProject] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [delayedOnly, setDelayedOnly] = useState(false);
  const [editingSub, setEditingSub] = useState(null);
  const [reportView, setReportView] = useState(null);
  const [reportMenu, setReportMenu] = useState(null);
  const [reportBusyId, setReportBusyId] = useState(null);
  const [person, setPerson] = useState(null);
  const requestId = useRef(0);
  const reportRequest = useRef(0);
  const reportScrollY = useRef(null);
  const reportTriggerRef = useRef(null);
  const reportTriggerId = useRef(null);
  const subsHideTimer = useRef(null);
  const dialogRef = useRef(null);
  const closingRef = useRef(false);
  const viewDialogRef = useRef(null);
  const viewClosingRef = useRef(false);
  const sectionDialogRef = useRef(null);
  const sectionClosingRef = useRef(false);
  const sectionMoveRef = useRef(false);
  const seenFilters = useRef({ q: '', group: undefined, resourceId: undefined, setId: undefined });
  const openGroupId = group && /^\d+$/.test(group) ? Number(group) : null;
  const openGroup = groups.find((item) => item.id === openGroupId) || null;
  const namedSet = Boolean(!resourceId && setId && setId !== 'all');
  const selectedSet = namedSet
    ? viewSets.find((item) => String(item.id) === String(setId)) || null
    : null;
  const allMode = !resourceId && !group && !namedSet;

  useEffect(() => {
    setSectionMenu(null);
    setViewsMenu(null);
    setSubsMenu(null);
  }, [openGroupId, allMode]);
  useEffect(() => () => {
    if (subsHideTimer.current != null) window.clearTimeout(subsHideTimer.current);
  }, []);
  const showSets = viewSets.length > 0 && !resourceId;
  const listedGroups = !showSets || setId === 'all'
    ? groups
    : groups.filter((item) => String(item.view_set_id) === setId);
  const visibleGroups = namedSet ? listedGroups : viewsByType(listedGroups);

  function selectListedView(viewId) {
    if (!viewId) {
      onSelectGroup(null);
      return;
    }
    if (setId === 'all') {
      onSelectGroup(String(viewId));
      return;
    }
    const match = groups.find((item) => String(item.id) === String(viewId));
    onSelectGroup(String(viewId), match ? match.view_set_id ?? null : undefined);
  }

  function labelFor(code) {
    return lifecycle.find((item) => item.code === code)?.label || code;
  }

  function listParams() {
    if (resourceId) return { resourceId };
    if (group === 'none') return { ungrouped: true };
    if (openGroupId) return { groupId: openGroupId };
    if (namedSet) return { viewSetId: Number(setId) };
    return {};
  }

  async function refresh(query = q) {
    const id = ++requestId.current;
    const text = query.trim();
    setLoading(true);
    setError('');
    try {
      const next = await listProjects(text, listParams());
      if (id !== requestId.current) return;
      setRows(next);
      setAppliedQ(text);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err.message);
      setRows([]);
      setAppliedQ(text);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    listLifecycle().then(setLifecycle).catch((err) => setError(err.message));
    listTags().then(setLabels).catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    const previous = seenFilters.current;
    const first = previous.group === undefined && previous.resourceId === undefined && previous.setId === undefined;
    const groupChanged = previous.group !== group;
    const resourceChanged = previous.resourceId !== resourceId;
    const setChanged = previous.setId !== setId;
    seenFilters.current = { q, group, resourceId, setId };
    const delay = first || groupChanged || resourceChanged || setChanged ? 0 : 300;
    const timer = window.setTimeout(() => {
      refresh(q);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [q, group, resourceId, setId]);

  useEffect(() => {
    if (!resourceId) {
      setPerson(null);
      return undefined;
    }
    let active = true;
    getResource(resourceId)
      .then((row) => {
        if (active) setPerson(row);
      })
      .catch((err) => {
        if (active) {
          setPerson(null);
          setError(err.message);
        }
      });
    return () => {
      active = false;
    };
  }, [resourceId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (showForm && !dialog.open) {
      dialog.showModal();
    } else if (!showForm && dialog.open) {
      closingRef.current = true;
      dialog.close();
      closingRef.current = false;
    }
  }, [showForm]);

  useEffect(() => {
    const dialog = viewDialogRef.current;
    if (!dialog) return;
    if (showViewForm && !dialog.open) {
      dialog.showModal();
    } else if (!showViewForm && dialog.open) {
      viewClosingRef.current = true;
      dialog.close();
      viewClosingRef.current = false;
    }
  }, [showViewForm]);

  useEffect(() => {
    if (!allMode) {
      setSections([]);
      return undefined;
    }
    let active = true;
    setSections([]);
    const request = listAllSections();
    request
      .then((next) => {
        if (active) setSections(next);
      })
      .catch((err) => {
        if (!active) return;
        setSections([]);
        setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [allMode]);

  useEffect(() => {
    const dialog = sectionDialogRef.current;
    if (!dialog) return;
    if (showSectionForm && !dialog.open) {
      dialog.showModal();
    } else if (!showSectionForm && dialog.open) {
      sectionClosingRef.current = true;
      dialog.close();
      sectionClosingRef.current = false;
    }
  }, [showSectionForm]);

  function closeProjectForm() {
    setShowForm(false);
    setForm(emptyForm);
    setFormError('');
  }

  function openProjectForm() {
    setForm(emptyForm);
    setFormError('');
    setShowForm(true);
  }

  function onDialogCancel(event) {
    event.preventDefault();
  }

  function onDialogClose() {
    if (closingRef.current) return;
    closeProjectForm();
  }

  function closeViewForm() {
    setShowViewForm(false);
    setViewForm(emptyView);
    setViewFormError('');
  }

  function openViewForm() {
    setViewForm(emptyView);
    setViewFormError('');
    setShowViewForm(true);
  }

  function openEditView() {
    if (!openGroup) return;
    onEditView(openGroup.id);
  }

  function closeSectionForm() {
    setShowSectionForm(false);
    setSectionForm(emptySection);
    setSectionFormError('');
  }

  function openSectionForm(section = null) {
    setSectionForm({ name: section?.name || '', id: section?.id || null });
    setSectionFormError('');
    setShowSectionForm(true);
  }

  function onSectionDialogCancel(event) {
    event.preventDefault();
    closeSectionForm();
  }

  function onSectionDialogClose() {
    if (sectionClosingRef.current) return;
    closeSectionForm();
  }

  async function onSaveSection(event) {
    event.preventDefault();
    if (!openGroupId && !allMode) return;
    setSectionFormError('');
    try {
      if (sectionForm.id) {
        const updated = openGroupId
          ? await updateProjectSection(openGroupId, sectionForm.id, { name: sectionForm.name })
          : await updateAllSection(sectionForm.id, { name: sectionForm.name });
        setSections((current) => current.map((item) => (item.id === updated.id ? updated : item)));
        setRows((current) => current.map((row) => (
          placedSectionId(row, openGroupId) === updated.id ? withPlacement(row, openGroupId, updated) : row
        )));
      } else {
        const created = openGroupId
          ? await createProjectSection(openGroupId, { name: sectionForm.name })
          : await createAllSection({ name: sectionForm.name });
        setSections((current) => [...current, created]);
      }
      closeSectionForm();
    } catch (err) {
      setSectionFormError(err.message);
    }
  }

  async function onMoveSection(section, direction) {
    if (sectionMoveRef.current || (!openGroupId && !allMode)) return;
    const index = sections.findIndex((item) => item.id === section.id);
    const target = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= sections.length) return;
    const previous = sections;
    const next = sections.slice();
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    sectionMoveRef.current = true;
    setError('');
    setSections(next.map((item, position) => ({ ...item, position })));
    try {
      const saved = openGroupId
        ? await moveProjectSection(openGroupId, section.id, direction)
        : await moveAllSection(section.id, direction);
      setSections(saved);
    } catch (err) {
      setSections(previous);
      setError(err.message);
    } finally {
      sectionMoveRef.current = false;
    }
  }

  async function onDeleteSection(section) {
    if (!openGroupId && !allMode) return;
    const kept = openGroupId ? 'this view' : 'this list';
    if (!window.confirm(`Delete the ${section.name} section? Projects in it stay in ${kept}.`)) return;
    setError('');
    try {
      if (openGroupId) await deleteProjectSection(openGroupId, section.id);
      else await deleteAllSection(section.id);
      setSections((current) => current.filter((item) => item.id !== section.id));
      setRows((current) => current.map((row) => (
        placedSectionId(row, openGroupId) === section.id ? withPlacement(row, openGroupId, null) : row
      )));
    } catch (err) {
      setError(err.message);
    }
  }

  function onDragStartProject(event, projectId) {
    event.dataTransfer.setData('text/plain', String(projectId));
    event.dataTransfer.effectAllowed = 'move';
    setDraggingId(projectId);
  }

  function onDragEndProject() {
    setDraggingId(null);
    setDropKey(null);
  }

  function onDragOverSection(event, key) {
    if (draggingId == null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropKey((current) => (current === key ? current : key));
  }

  async function moveProjectToSection(projectId, sectionId) {
    if ((!openGroupId && !allMode) || projectId == null) return;
    const row = rows.find((item) => item.id === projectId);
    if (!row || row.archived) return;
    const knownIds = new Set(sections.map((item) => item.id));
    const currentId = placedSectionId(row, openGroupId, knownIds);
    if (currentId === sectionId) return;
    const section = sectionId == null ? null : sections.find((item) => item.id === sectionId) || null;
    if (sectionId != null && !section) return;
    const previous = rows;
    setRows((current) => current.map((item) => (
      item.id === projectId || item.parent_id === projectId
        ? withPlacement(item, openGroupId, section)
        : item
    )));
    try {
      if (openGroupId) await setProjectSection(projectId, openGroupId, sectionId);
      else await setAllSection(projectId, sectionId);
    } catch (err) {
      setRows(previous);
      setError(err.message);
    }
  }

  async function onDropProject(event, sectionId) {
    event.preventDefault();
    const projectId = draggingId;
    setDropKey(null);
    setDraggingId(null);
    await moveProjectToSection(projectId, sectionId);
  }

  function onPickSection(sectionId) {
    const menu = sectionMenu;
    setSectionMenu(null);
    if (!menu || (menu.sectionId ?? null) === sectionId) return;
    moveProjectToSection(menu.projectId, sectionId);
  }

  function onViewDialogCancel(event) {
    event.preventDefault();
    closeViewForm();
  }

  function onViewDialogClose() {
    if (viewClosingRef.current) return;
    closeViewForm();
  }

  function onToggleFormGroup(groupId) {
    setForm((current) => {
      const selected = current.group_ids.includes(groupId);
      return {
        ...current,
        group_ids: selected
          ? current.group_ids.filter((id) => id !== groupId)
          : [...current.group_ids, groupId],
      };
    });
  }

  function onToggleLabel(name) {
    setForm((current) => {
      const selected = current.tags.some((item) => item.toLowerCase() === name.toLowerCase());
      return {
        ...current,
        tags: selected
          ? current.tags.filter((item) => item.toLowerCase() !== name.toLowerCase())
          : [...current.tags, name],
      };
    });
  }

  async function onSubmit(event) {
    event.preventDefault();
    setFormError('');
    const parsed = parseCadence(form.cadence);
    if (parsed.error) {
      setFormError(parsed.error);
      return;
    }
    const external = parseExternalUrl(form.externalUrl);
    if (external.error) {
      setFormError(external.error);
      return;
    }
    let groupIds = form.group_ids;
    if (openGroup && !resourceId && !groupIds.includes(openGroup.id)) {
      const projectName = form.name.trim() || 'this project';
      if (window.confirm(`Add "${projectName}" to the "${openGroup.name}" view?`)) {
        groupIds = [...groupIds, openGroup.id];
      }
    }
    try {
      const created = await createProject({
        name: form.name,
        description: form.description,
        status: form.status,
        group_ids: groupIds,
        report_cadence_days: parsed.value,
        reports_with_pmo: form.reports_with_pmo,
        external_url: external.value,
        tags: form.tags,
      });
      setShowForm(false);
      setForm(emptyForm);
      setFormError('');
      onOpenProject(created.id);
    } catch (err) {
      setFormError(err.message);
    }
  }

  async function onSaveView(event) {
    event.preventDefault();
    setViewFormError('');
    try {
      const created = await createProjectGroup({
        name: viewForm.name,
        description: viewForm.description,
        kind: viewForm.kind,
      });
      setShowViewForm(false);
      setViewForm(emptyView);
      setViewFormError('');
      await onGroupsChanged();
      onSelectGroup(String(created.id), created.view_set_id ?? null);
    } catch (err) {
      setViewFormError(err.message);
    }
  }

  async function onArchive(project) {
    setError('');
    try {
      await archiveProject(project.id);
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openAddReport(row) {
    if (!canEdit || row.archived) return;
    reportScrollY.current = window.scrollY;
    reportTriggerRef.current = null;
    reportTriggerId.current = row.id;
    const request = reportRequest.current + 1;
    reportRequest.current = request;
    setReportMenu(null);
    setReportView(null);
    setReportBusyId(row.id);
    try {
      const detailId = row.parent_id || row.id;
      const subProjects = await getProject(detailId).then((detail) => detail.sub_projects || []).catch(() => []);
      if (reportRequest.current !== request) return;
      setReportView({
        projectId: row.id,
        report: null,
        creating: true,
        subProjects,
        defaultSubProjectId: row.parent_id ? row.id : null,
        archived: false,
        error: '',
        busy: false,
      });
    } catch (err) {
      if (reportRequest.current !== request) return;
      setReportView({
        projectId: row.id,
        report: null,
        creating: true,
        subProjects: [],
        defaultSubProjectId: row.parent_id ? row.id : null,
        archived: false,
        error: err.message || 'Could not start a status report.',
        busy: false,
      });
    } finally {
      if (reportRequest.current === request) setReportBusyId(null);
    }
  }

  async function openOwnReport(row, trigger) {
    if (reportMenu?.projectId === row.id) {
      setReportMenu(null);
      return;
    }
    reportScrollY.current = window.scrollY;
    reportTriggerRef.current = trigger ?? null;
    reportTriggerId.current = row.id;
    const request = reportRequest.current + 1;
    reportRequest.current = request;
    setReportMenu(null);
    setReportView(null);
    setReportBusyId(row.id);
    try {
      const reportsPromise = listStatusReports(row.id);
      const detailPromise = canEdit
        ? getProject(row.id).then((detail) => detail.sub_projects || []).catch(() => [])
        : Promise.resolve([]);
      const [data, subProjects] = await Promise.all([reportsPromise, detailPromise]);
      if (reportRequest.current !== request) return;
      const reports = currentScopeReports(row, data.items || []);
      if (reports.length === 0) {
        setReportView({
          projectId: row.id,
          report: null,
          subProjects: [],
          error: 'Status report not found.',
          busy: false,
        });
        return;
      }
      if (reports.length === 1) {
        setReportView({
          projectId: row.id,
          report: reports[0],
          subProjects,
          archived: Boolean(row.archived),
          error: '',
          busy: false,
        });
        return;
      }
      reportScrollY.current = null;
      const button = document.querySelector(`[data-report-project="${row.id}"]`);
      const anchor = button instanceof HTMLElement ? button : trigger;
      const rect = anchor?.getBoundingClientRect?.();
      setReportMenu({
        projectId: row.id,
        name: row.name,
        reports,
        subProjects,
        archived: Boolean(row.archived),
        x: rect ? rect.left : 0,
        y: rect ? rect.bottom + 4 : 0,
      });
    } catch (err) {
      if (reportRequest.current !== request) return;
      setReportView({
        projectId: row.id,
        report: null,
        subProjects: [],
        archived: Boolean(row.archived),
        error: err.message || 'Could not load the status report.',
        busy: false,
      });
    } finally {
      if (reportRequest.current === request) setReportBusyId(null);
    }
  }

  function openMenuReport(report) {
    const menu = reportMenu;
    if (!menu) return;
    reportScrollY.current = window.scrollY;
    setReportMenu(null);
    setReportView({
      projectId: menu.projectId,
      report,
      subProjects: menu.subProjects || [],
      archived: Boolean(menu.archived),
      error: '',
      busy: false,
    });
  }

  async function saveOwnReport(draft) {
    const projectId = reportView?.projectId;
    if (!projectId) return null;
    setReportView((current) => (current ? { ...current, busy: true, error: '' } : current));
    const body = {
      body: draft.body,
      created_at: draft.created_at,
      flag: draft.flag,
      sub_project_id: draft.sub_project_id ?? null,
    };
    try {
      const saved = draft.id
        ? await updateStatusReport(projectId, draft.id, body)
        : await createStatusReport(projectId, body);
      const removeImageIds = [...(draft.removeImageIds || [])];
      const addImages = [...(draft.addImages || [])];
      const removePdfIds = [...(draft.removePdfIds || [])];
      const addPdfs = [...(draft.addPdfs || [])];
      const uploaded = [];
      const uploadedPdfs = [];
      try {
        while (removeImageIds.length) {
          await deleteStatusReportImage(projectId, saved.id, removeImageIds[0]);
          removeImageIds.shift();
        }
        while (addImages.length) {
          uploaded.push(await uploadStatusReportImage(projectId, saved.id, addImages[0]));
          addImages.shift();
        }
        while (removePdfIds.length) {
          await deleteStatusReportPdf(projectId, saved.id, removePdfIds[0]);
          removePdfIds.shift();
        }
        while (addPdfs.length) {
          uploadedPdfs.push(await uploadStatusReportPdf(projectId, saved.id, addPdfs[0]));
          addPdfs.shift();
        }
      } catch (err) {
        await refresh();
        setReportView((current) => (current ? { ...current, busy: false, error: err.message } : current));
        const failure = new Error(err.message);
        failure.savedId = saved.id;
        failure.remainingRemoveIds = removeImageIds;
        failure.remainingFiles = addImages;
        failure.uploaded = uploaded;
        failure.remainingPdfRemoveIds = removePdfIds;
        failure.remainingPdfFiles = addPdfs;
        failure.uploadedPdfs = uploadedPdfs;
        throw failure;
      }
      await refresh();
      return saved;
    } catch (err) {
      if (!err.savedId) {
        setReportView((current) => (current ? { ...current, busy: false, error: err.message } : current));
      }
      throw err;
    } finally {
      setReportView((current) => (current ? { ...current, busy: false } : current));
    }
  }

  async function deleteOwnReport(reportId) {
    const projectId = reportView?.projectId;
    if (!projectId) return;
    setReportView((current) => (current ? { ...current, busy: true, error: '' } : current));
    try {
      await deleteStatusReport(projectId, reportId);
      await refresh();
    } catch (err) {
      setReportView((current) => (current ? { ...current, busy: false, error: err.message } : current));
      throw err;
    }
  }

  function closeOwnReport() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) active.blur();
    reportRequest.current += 1;
    setReportView(null);
  }

  useLayoutEffect(() => {
    if (loading || reportMenu != null || reportBusyId != null) return undefined;
    const y = reportScrollY.current;
    if (reportView != null) {
      if (y != null) window.scrollTo(0, y);
      return undefined;
    }
    const trigger = reportTriggerRef.current;
    const triggerId = reportTriggerId.current;
    if (!trigger && triggerId == null) return undefined;
    const focusTrigger = () => {
      const fallback = document.querySelector(`[data-report-project="${triggerId}"]`);
      const target = trigger?.isConnected ? trigger : fallback;
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    };
    if (y != null) window.scrollTo(0, y);
    focusTrigger();
    reportScrollY.current = null;
    reportTriggerRef.current = null;
    reportTriggerId.current = null;
    const frame = window.requestAnimationFrame(() => {
      if (y != null) window.scrollTo(0, y);
      focusTrigger();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [reportView, reportMenu, reportBusyId, loading]);

  async function openUsers(row) {
    setError('');
    try {
      setUsersProject(await getProject(row.id));
    } catch (err) {
      setError(err.message);
    }
  }

  const roots = rows.filter((row) => !row.parent_id);
  const delayedCount = roots.filter((row) => isDelayedReport(row)).length;
  const projects = delayedOnly ? roots.filter((row) => isDelayedReport(row)) : roots;
  const listFiltered = Boolean(appliedQ) || delayedOnly;
  const emptyLabel = appliedQ && roots.length === 0
    ? 'No projects match.'
    : delayedOnly
      ? 'No projects with delayed reporting.'
      : resourceId
        ? 'No projects for this person.'
        : openGroup
          ? 'No projects in this view.'
          : group === 'none'
            ? 'Every project is in a view.'
            : namedSet
              ? 'No projects in this group.'
              : 'No projects yet.';

  const auto = (openGroupId || allMode)
    ? groupBySection(
      projects,
      (row) => row.groups || [],
      rankByPosition(sectionViews(projects, groups)),
      sectionOptionsForKind(openGroup?.kind),
    )
    : null;
  const autoSections = auto ? auto.sections.filter((section) => section.rows.length > 0) : [];
  const autoGrouped = autoSections.length > 0;
  const grouped = Boolean(allMode && sections.length > 0 && !autoGrouped);
  const canArrange = Boolean(canEdit && grouped && !listFiltered);
  const canReorderSections = Boolean(canEdit && grouped && !listFiltered && sections.length > 1);
  const canPickSection = Boolean(canEdit && grouped);
  const knownSectionIds = new Set(sections.map((item) => item.id));
  const looseRows = grouped
    ? projects.filter((row) => placedSectionId(row, openGroupId, knownSectionIds) == null)
    : [];
  const visibleSections = grouped
    ? sections.filter((section) => (
      !listFiltered || projects.some((row) => placedSectionId(row, openGroupId, knownSectionIds) === section.id)
    ))
    : [];
  const showLoose = grouped && (!listFiltered || looseRows.length > 0);
  const columnCount = 7 + (canEdit ? 1 : 0) + (canArrange ? 1 : 0);

  function toggleViewsMenu(row, button) {
    setViewsMenu((current) => {
      if (current?.projectId === row.id) return null;
      const rect = button.getBoundingClientRect();
      return {
        projectId: row.id,
        name: row.name,
        groups: row.groups || [],
        x: rect.left,
        y: rect.bottom + 4,
      };
    });
  }

  function onPickView(viewId) {
    setViewsMenu(null);
    selectListedView(viewId);
  }

  function cancelSubsHide() {
    if (subsHideTimer.current != null) {
      window.clearTimeout(subsHideTimer.current);
      subsHideTimer.current = null;
    }
  }

  function showSubs(row, target) {
    const activities = row.sub_activities || [];
    if (activities.length === 0) return;
    cancelSubsHide();
    const rect = target.getBoundingClientRect();
    setSubsMenu({
      projectId: row.id,
      name: row.name,
      activities,
      x: rect.left,
      y: rect.bottom + 4,
      anchorTop: rect.top,
    });
  }

  function hideSubs() {
    cancelSubsHide();
    subsHideTimer.current = window.setTimeout(() => {
      subsHideTimer.current = null;
      setSubsMenu(null);
    }, 150);
  }

  function closeSubs() {
    cancelSubsHide();
    setSubsMenu(null);
  }

  const showEmpty = !loading && projects.length === 0 && (!grouped || listFiltered);

  function renderProject(row) {
    return (
      <ProjectRow
        key={row.id}
        row={row}
        canEdit={canEdit}
        canArrange={canArrange}
        canPickSection={canPickSection && !row.parent_id}
        sectionId={placedSectionId(row, openGroupId, knownSectionIds)}
        onOpenMenu={setSectionMenu}
        labelFor={labelFor}
        onOpen={row.parent_id ? () => setEditingSub(row) : onOpenProject}
        onOpenReport={openOwnReport}
        onAddReport={openAddReport}
        reportOpen={reportMenu?.projectId === row.id}
        reportBusy={reportBusyId === row.id}
        onOpenUsers={openUsers}
        onOpenViews={toggleViewsMenu}
        viewsOpen={viewsMenu?.projectId === row.id}
        subsOpen={subsMenu?.projectId === row.id}
        onShowSubs={showSubs}
        onHideSubs={hideSubs}
        onArchive={onArchive}
        onDragStart={onDragStartProject}
        onDragEnd={onDragEndProject}
      />
    );
  }

  return (
    <>
      <header className="main-header">
        <div>
          {resourceId ? (
            <button type="button" className="link link--back" onClick={onClearResource}>All projects</button>
          ) : null}
          <h1>{resourceId && person ? person.name : 'Projects'}</h1>
          <p className="subtitle">{resourceId
            ? 'Projects this person is assigned to.'
            : 'Views filter this list. A project can sit in more than one view.'}</p>
        </div>
        <div className="header-actions">
          <button type="button" className="btn btn--secondary" onClick={() => setExportOpen(true)}>
            Export reports
          </button>
        {canEdit ? (
          <>
            {openGroup ? (
              <button type="button" className="btn btn--secondary" onClick={openEditView}>
                Edit view
              </button>
            ) : null}
            <button type="button" className="btn btn--secondary" onClick={openViewForm}>
              New view
            </button>
            <button type="button" className="btn btn--primary" onClick={openProjectForm}>
              New project
            </button>
          </>
        ) : null}
        </div>
      </header>
      <nav className="view-bar" aria-label="Views">
        {namedSet ? null : (
          <button
            type="button"
            className={!group ? 'view-bar__item view-bar__item--active' : 'view-bar__item'}
            onClick={() => selectListedView(null)}
          >
            All
          </button>
        )}
        {visibleGroups.map((item) => {
          const active = String(item.id) === group;
          const kind = namedSet ? null : VIEW_KINDS.find((entry) => entry.value === item.kind);
          const className = [
            'view-bar__item',
            active ? 'view-bar__item--active' : '',
            kind ? `view-bar__item--${kind.value}` : '',
          ].filter(Boolean).join(' ');
          return (
            <button
              key={item.id}
              type="button"
              className={className}
              title={kind ? kind.label : undefined}
              onClick={() => selectListedView(item.id)}
            >
              {item.name}
            </button>
          );
        })}
        {visibleGroups.length === 0 ? (
          <p className="view-bar__empty">{showSets ? 'No views in this group' : 'No views yet'}</p>
        ) : null}
      </nav>
      {error ? <p className="banner" role="alert">{error}</p> : null}
      {openGroup?.description || selectedSet?.description ? (
        <p className="view-tools muted">{openGroup?.description || selectedSet.description}</p>
      ) : null}
      <div className="toolbar">
        <label className="search-field">
          <span className="sr-only">Search projects</span>
          <input
            value={q}
            placeholder="Search name or description"
            onChange={(event) => setQ(event.target.value)}
          />
        </label>
        <button
          type="button"
          className={delayedOnly ? 'btn btn--primary' : 'btn btn--secondary'}
          aria-pressed={delayedOnly}
          onClick={() => setDelayedOnly((current) => !current)}
        >
          {delayedCount > 0 ? `Delayed (${delayedCount})` : 'Delayed'}
        </button>
      </div>
      {canEdit ? (
        <>
        <dialog
          ref={viewDialogRef}
          className="dialog"
          aria-labelledby="view-dialog-title"
          onCancel={onViewDialogCancel}
          onClose={onViewDialogClose}
        >
          <form className="form-grid dialog-fields" onSubmit={onSaveView}>
            <h2 id="view-dialog-title" className="dialog-heading">New view</h2>
            {viewFormError ? <p className="banner" role="alert">{viewFormError}</p> : null}
            <label>
              View name
              <input
                value={viewForm.name}
                onChange={(event) => setViewForm((current) => ({ ...current, name: event.target.value }))}
                required
              />
            </label>
            <label>
              Type
              <select
                value={viewForm.kind}
                onChange={(event) => setViewForm((current) => ({ ...current, kind: event.target.value }))}
                required
              >
                <option value="">Select type</option>
                {VIEW_KINDS.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </label>
            <label>
              Description
              <input
                value={viewForm.description}
                onChange={(event) => setViewForm((current) => ({ ...current, description: event.target.value }))}
              />
            </label>
            <div className="form-actions">
              <button type="submit" className="btn btn--primary">Create view</button>
              <button type="button" className="btn btn--ghost" onClick={closeViewForm}>Cancel</button>
            </div>
          </form>
        </dialog>
        <dialog
          ref={sectionDialogRef}
          className="dialog"
          aria-labelledby="section-dialog-title"
          onCancel={onSectionDialogCancel}
          onClose={onSectionDialogClose}
        >
          <form className="form-grid dialog-fields" onSubmit={onSaveSection}>
            <h2 id="section-dialog-title" className="dialog-heading">
              {sectionForm.id ? 'Rename section' : 'New section'}
            </h2>
            {sectionFormError ? <p className="banner" role="alert">{sectionFormError}</p> : null}
            <label className="field-wide">
              Section name
              <input
                value={sectionForm.name}
                onChange={(event) => setSectionForm((current) => ({ ...current, name: event.target.value }))}
                required
              />
            </label>
            <div className="form-actions">
              <button type="submit" className="btn btn--primary">{sectionForm.id ? 'Save' : 'Create section'}</button>
              <button type="button" className="btn btn--ghost" onClick={closeSectionForm}>Cancel</button>
            </div>
          </form>
        </dialog>
        <dialog
          ref={dialogRef}
          className="dialog dialog--project"
          aria-labelledby="project-dialog-title"
          onCancel={onDialogCancel}
          onClose={onDialogClose}
        >
          <form className="project-details" onSubmit={onSubmit}>
            <h2 id="project-dialog-title" className="dialog-heading">New project</h2>
            {formError ? <p className="banner" role="alert">{formError}</p> : null}
            <div className="project-details__meta">
              <label>
                Name
                <input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} required />
              </label>
              <label>
                Status
                <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
                  {lifecycle.map((item) => (
                    <option key={item.code} value={item.code}>{item.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Report cadence (days)
                <input
                  value={form.cadence}
                  inputMode="numeric"
                  placeholder="None"
                  onChange={(event) => setForm((current) => ({ ...current, cadence: event.target.value }))}
                />
              </label>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={form.reports_with_pmo}
                  onChange={(event) => setForm((current) => ({ ...current, reports_with_pmo: event.target.checked }))}
                />
                Reporting with PMO
              </label>
            </div>
            <div className="project-details__fields">
              <label>
                Description
                <textarea
                  rows={5}
                  placeholder="What this project covers"
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                />
              </label>
              <label>
                External link
                <input
                  value={form.externalUrl}
                  placeholder="https://example.com"
                  onChange={(event) => setForm((current) => ({ ...current, externalUrl: event.target.value }))}
                />
              </label>
            </div>
            <div className="split-panels">
              <ViewPicker groups={groups} selectedIds={form.group_ids} onToggle={onToggleFormGroup} />
              <LabelPicker labels={labels} selectedNames={form.tags} onToggle={onToggleLabel} />
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn--primary">Create</button>
              <button type="button" className="btn btn--ghost" onClick={closeProjectForm}>Cancel</button>
            </div>
          </form>
        </dialog>
        </>
      ) : null}
      {loading ? <p className="muted">Loading…</p> : showEmpty ? (
        <p className="empty">{emptyLabel}</p>
      ) : (
        <table className="data projects-table">
          <thead>
            <tr>
              {canArrange ? <th className="drag-col"><span className="sr-only">Move</span></th> : null}
              <th className="name-col">Name</th>
              <th className="subs-col">Sub-activities</th>
              <th className="desc-cell">Description</th>
              <th className="people-col">People</th>
              <th className="status-col">Status</th>
              <th className="views-col"><span className="sr-only">Views</span></th>
              <th className="report-col"><span className="sr-only">Report</span></th>
              {canEdit ? <th className="archive-col"><span className="sr-only">Archive</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {autoGrouped ? (
              <>
                {auto.unheaded.map((row) => renderProject(row))}
                {autoSections.map((section) => (
                  <SectionGroup
                    key={section.id}
                    section={section}
                    rows={section.rows}
                    columnCount={columnCount}
                    renderProject={renderProject}
                  />
                ))}
              </>
            ) : grouped ? (
              <>
                {visibleSections.map((section, index) => (
                  <SectionGroup
                    key={section.id}
                    section={section}
                    rows={projects.filter((row) => placedSectionId(row, openGroupId, knownSectionIds) === section.id)}
                    columnCount={columnCount}
                    canEdit={canEdit}
                    dropOver={dropKey === section.id}
                    onDragOver={(event) => onDragOverSection(event, section.id)}
                    onDrop={(event) => onDropProject(event, section.id)}
                    onRename={() => openSectionForm(section)}
                    onDelete={() => onDeleteSection(section)}
                    canMoveUp={canReorderSections && index > 0}
                    canMoveDown={canReorderSections && index < visibleSections.length - 1}
                    onMoveUp={canReorderSections ? () => onMoveSection(section, 'up') : null}
                    onMoveDown={canReorderSections ? () => onMoveSection(section, 'down') : null}
                    renderProject={renderProject}
                  />
                ))}
                {showLoose ? (
                  <SectionGroup
                    title="Not in a section"
                    rows={looseRows}
                    columnCount={columnCount}
                    dropOver={dropKey === 'none'}
                    onDragOver={(event) => onDragOverSection(event, 'none')}
                    onDrop={(event) => onDropProject(event, null)}
                    renderProject={renderProject}
                  />
                ) : null}
              </>
            ) : projects.map((row) => renderProject(row))}
          </tbody>
        </table>
      )}
      {editingSub ? (
        <SubActivityDialog
          key={editingSub.id}
          activity={editingSub}
          lifecycle={lifecycle}
          canEdit={canEdit && !editingSub.archived}
          onClose={() => setEditingSub(null)}
          onSaved={(saved) => {
            setRows((current) => current.map((row) => (
              row.id === saved.id
                ? { ...row, name: saved.name, description: saved.description, status: saved.status }
                : row
            )));
            setEditingSub(null);
          }}
        />
      ) : null}
      {usersProject ? (
        <ProjectUsersDialog
          project={usersProject}
          canEdit={canEdit && !usersProject.parent_id && !usersProject.archived}
          onClose={() => setUsersProject(null)}
          onUpdated={(next) => {
            setUsersProject(next);
            setRows((current) => current.map((row) => (
              row.id === next.id || row.parent_id === next.id
                ? { ...row, assignment_count: next.assignment_count, resource_count: next.resource_count }
                : row
            )));
          }}
        />
      ) : null}
      {exportOpen ? <ExportReportsDialog onClose={() => setExportOpen(false)} /> : null}
      {reportView ? (
        <StatusReportDialog
          projectId={reportView.projectId}
          report={reportView.report}
          creating={Boolean(reportView.creating)}
          defaultSubProjectId={reportView.defaultSubProjectId ?? null}
          subProjects={reportView.subProjects || []}
          error={reportView.error}
          busy={reportView.busy}
          canEdit={canEdit && !reportView.archived}
          onSave={canEdit && !reportView.archived ? saveOwnReport : undefined}
          onDelete={canEdit && !reportView.archived && !reportView.creating ? deleteOwnReport : undefined}
          onClose={closeOwnReport}
        />
      ) : null}
      {sectionMenu ? (
        <SectionMenu
          menu={sectionMenu}
          sections={sections}
          onPick={onPickSection}
          onClose={() => setSectionMenu(null)}
        />
      ) : null}
      {reportMenu ? (
        <ReportMenu
          menu={reportMenu}
          onPick={openMenuReport}
          onClose={() => setReportMenu(null)}
        />
      ) : null}
      {viewsMenu ? (
        <ViewsMenu
          menu={viewsMenu}
          currentViewId={openGroupId}
          onPick={onPickView}
          onClose={() => setViewsMenu(null)}
        />
      ) : null}
      {subsMenu ? (
        <SubsPopover
          menu={subsMenu}
          onEnter={cancelSubsHide}
          onLeave={hideSubs}
          onClose={closeSubs}
        />
      ) : null}
    </>
  );
}
