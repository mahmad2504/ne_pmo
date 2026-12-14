import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import CompanyLabel from '../components/CompanyLabel.jsx';
import ChoiceCombobox from '../components/ViewCombobox.jsx';
import {
  archiveProject,
  unarchiveProject,
  assignResource,
  createMilestone,
  createNote,
  createStatusReport,
  createSubProject,
  deleteContribution,
  deleteMilestone,
  deleteNote,
  deleteProject,
  deleteStatusReport,
  deleteStatusReportImage,
  deleteStatusReportPdf,
  getProject,
  getResource,
  listCompanies,
  listDepartments,
  listDesignations,
  listLifecycle,
  listLocations,
  listMilestones,
  listProjectGroups,
  listProjectRoles,
  listResources,
  listNotes,
  listStatusReports,
  listTags,
  moveAssignment,
  removeAssignment,
  setProjectGroups,
  updateAssignment,
  updateContribution,
  updateMilestone,
  updateProject,
  updateNote,
  updateStatusReport,
  uploadStatusReportImage,
  uploadStatusReportPdf,
} from '../api.js';
import AssignResourceForm from './AssignResourceForm.jsx';
import ProjectReports from './ProjectReports.jsx';
import RemoveResourceDialog from './RemoveResourceDialog.jsx';
import ResourceFormDialog from './ResourceFormDialog.jsx';
import SubActivityDialog from './SubActivityDialog.jsx';

const REPORT_PAGE_SIZE = 5;

function snapshot(project) {
  return {
    name: project.name,
    description: project.description || '',
    cadence: project.report_cadence_days == null ? '' : String(project.report_cadence_days),
    externalUrl: project.external_url || '',
  };
}

function parseExternalUrl(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { value: null };
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:/i.test(trimmed)) {
    return { error: 'External link must be an http or https address.' };
  }
  return { value: trimmed };
}

function parseCadence(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { value: null };
  if (!/^\d+$/.test(trimmed) || Number(trimmed) > 365) {
    return { error: 'Report cadence must be a whole number from 0 to 365, or blank for none.' };
  }
  return { value: Number(trimmed) };
}

function projectCountLabel(count) {
  return `${count} ${count === 1 ? 'project' : 'projects'}`;
}

function sortSubActivities(items) {
  return [...items].sort((left, right) => {
    const byName = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    if (byName !== 0) return byName;
    return left.id - right.id;
  });
}

function assignmentRank(row) {
  if (row.resigned) return 3;
  if (row.project_role === 'director') return 0;
  if (row.project_role === 'lead') return 1;
  return 2;
}

function utcDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function FoldSection({ title, count, summary, actionLabel, onAction, empty, isEmpty, defaultOpen = false, children }) {
  const panelId = useId();
  const [open, setOpen] = useState(defaultOpen);
  const showCount = count != null;
  const collapsed = isEmpty ?? (showCount && count === 0);

  function runAction() {
    setOpen(true);
    onAction?.();
  }

  return (
    <div className="subprojects project-fold">
      <div className="subprojects__header">
        <div className="subprojects__heading">
          <button
            type="button"
            className="subprojects__toggle"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((current) => !current)}
          >
            <span className={`subprojects__chevron${open ? ' subprojects__chevron--open' : ''}`} aria-hidden="true" />
            <span className="subprojects__label">{title}</span>
            {showCount ? <span className="subprojects__count">{count}</span> : null}
          </button>
          {summary ? <span className="subprojects__summary">{summary}</span> : null}
        </div>
        {actionLabel ? (
          <button type="button" className="btn btn--secondary btn--sm" onClick={runAction}>
            {actionLabel}
          </button>
        ) : null}
      </div>
      <div id={panelId} className="project-fold__panel" hidden={!open}>
        {collapsed ? <p className="empty">{empty}</p> : children}
      </div>
    </div>
  );
}

export default function ProjectPage({ projectId, canEdit, onClose, onOpenProject, onOpenProjects, backLabel, registerLeaveGuard }) {
  const [project, setProject] = useState(null);
  const [form, setForm] = useState(null);
  const [people, setPeople] = useState([]);
  const [roles, setRoles] = useState([]);
  const [lifecycle, setLifecycle] = useState([]);
  const [groups, setGroups] = useState([]);
  const [labels, setLabels] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState('');
  const [removing, setRemoving] = useState(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [catalogs, setCatalogs] = useState(null);
  const [editingPerson, setEditingPerson] = useState(null);
  const [editingContribution, setEditingContribution] = useState(null);
  const [contributionBusy, setContributionBusy] = useState(false);
  const [contributionError, setContributionError] = useState('');
  const [reports, setReports] = useState([]);
  const [latestReport, setLatestReport] = useState(null);
  const [reportTotal, setReportTotal] = useState(0);
  const [reportPage, setReportPage] = useState(1);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState('');
  const [notes, setNotes] = useState([]);
  const [latestNote, setLatestNote] = useState(null);
  const [noteTotal, setNoteTotal] = useState(0);
  const [notePage, setNotePage] = useState(1);
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [milestones, setMilestones] = useState([]);
  const [milestoneForm, setMilestoneForm] = useState(null);
  const [milestoneBusy, setMilestoneBusy] = useState(false);
  const [milestoneError, setMilestoneError] = useState('');
  const [subForm, setSubForm] = useState(null);
  const [subBusy, setSubBusy] = useState(false);
  const [subError, setSubError] = useState('');
  const [editingSub, setEditingSub] = useState(null);
  const [leavePrompt, setLeavePrompt] = useState(null);
  const savedRef = useRef(null);
  const draftRef = useRef(null);
  const reportDirtyRef = useRef(false);
  const noteDirtyRef = useRef(false);
  const personRequest = useRef(0);

  const isDirty = useCallback(() => {
    if (reportDirtyRef.current || noteDirtyRef.current) return true;
    if (!savedRef.current || !draftRef.current) return false;
    return JSON.stringify(savedRef.current) !== JSON.stringify(draftRef.current);
  }, []);

  useEffect(() => {
    if (!registerLeaveGuard) return undefined;
    const guard = {
      isDirty,
      confirm: () => new Promise((resolve) => setLeavePrompt({ resolve })),
    };
    return registerLeaveGuard(guard);
  }, [registerLeaveGuard, isDirty]);

  useEffect(() => {
    function onBeforeUnload(event) {
      if (!isDirty()) return;
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  function remember(next) {
    const snap = snapshot(next);
    savedRef.current = snap;
    draftRef.current = snap;
    setForm(snap);
    setProject(next);
  }

  async function refreshReports(page = reportPage, { manageBusy = true } = {}) {
    if (manageBusy) setReportBusy(true);
    setReportError('');
    try {
      const result = await listStatusReports(projectId, {
        limit: REPORT_PAGE_SIZE,
        offset: (page - 1) * REPORT_PAGE_SIZE,
      });
      setReports(result.items ?? []);
      setLatestReport(result.latest ?? null);
      setReportTotal(result.total ?? 0);
      setReportPage(page);
      const detail = await getProject(projectId);
      setProject(detail);
    } catch (err) {
      setReportError(err.message);
    } finally {
      if (manageBusy) setReportBusy(false);
    }
  }

  async function refreshNotes(page = notePage, { manageBusy = true } = {}) {
    if (manageBusy) setNoteBusy(true);
    setNoteError('');
    try {
      const result = await listNotes(projectId, {
        limit: REPORT_PAGE_SIZE,
        offset: (page - 1) * REPORT_PAGE_SIZE,
      });
      setNotes(result.items ?? []);
      setLatestNote(result.latest ?? null);
      setNoteTotal(result.total ?? 0);
      setNotePage(page);
    } catch (err) {
      setNoteError(err.message);
    } finally {
      if (manageBusy) setNoteBusy(false);
    }
  }

  async function refreshMilestones() {
    const result = await listMilestones(projectId);
    setMilestones(result.items ?? []);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setMilestoneForm(null);
    setMilestoneError('');
    Promise.all([
      getProject(projectId),
      listResources(),
      listProjectRoles(),
      listLifecycle(),
      listProjectGroups(),
      listTags(),
      listStatusReports(projectId, { limit: REPORT_PAGE_SIZE, offset: 0 }),
      listNotes(projectId, { limit: REPORT_PAGE_SIZE, offset: 0 }),
      listMilestones(projectId),
    ])
      .then(([next, directory, roleRows, lifecycleRows, groupRows, tagRows, reportPageResult, notePageResult, milestoneResult]) => {
        if (!active) return;
        const snap = snapshot(next);
        savedRef.current = snap;
        draftRef.current = snap;
        setProject(next);
        setForm(snap);
        setPeople(directory);
        setRoles(roleRows);
        setLifecycle(lifecycleRows);
        setGroups(groupRows);
        setLabels(tagRows);
        setReports(reportPageResult.items ?? []);
        setLatestReport(reportPageResult.latest ?? null);
        setReportTotal(reportPageResult.total ?? 0);
        setReportPage(1);
        setNotes(notePageResult.items ?? []);
        setLatestNote(notePageResult.latest ?? null);
        setNoteTotal(notePageResult.total ?? 0);
        setNotePage(1);
        setNoteError('');
        setMilestones(milestoneResult.items ?? []);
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
  }, [projectId]);

  function roleLabel(code) {
    return roles.find((item) => item.code === code)?.label || code;
  }

  function statusLabel(code) {
    return lifecycle.find((item) => item.code === code)?.label || code;
  }

  async function savePatch(body) {
    setError('');
    const next = await updateProject(projectId, body);
    remember(next);
    return next;
  }

  async function commitName(event) {
    const name = event.target.value;
    draftRef.current = { ...draftRef.current, name };
    if (name.trim() === savedRef.current?.name) return;
    if (!name.trim()) {
      setError('Name is required');
      return;
    }
    try {
      await savePatch({ name });
    } catch (err) {
      setError(err.message);
    }
  }

  async function commitDescription(event) {
    const description = event.target.value;
    draftRef.current = { ...draftRef.current, description };
    if (description === (savedRef.current?.description ?? '')) return;
    try {
      await savePatch({ description });
    } catch (err) {
      setError(err.message);
    }
  }

  async function commitExternalUrl(event) {
    const externalUrl = event.target.value;
    draftRef.current = { ...draftRef.current, externalUrl };
    const parsed = parseExternalUrl(externalUrl);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    if ((parsed.value ?? '') === (savedRef.current?.externalUrl ?? '')) {
      setError('');
      return;
    }
    try {
      await savePatch({ external_url: parsed.value });
    } catch (err) {
      setError(err.message);
    }
  }

  async function commitCadence(event) {
    const cadence = event.target.value;
    draftRef.current = { ...draftRef.current, cadence };
    const parsed = parseCadence(cadence);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    const saved = savedRef.current?.cadence ?? '';
    if ((parsed.value == null ? '' : String(parsed.value)) === saved) return;
    try {
      await savePatch({ report_cadence_days: parsed.value });
    } catch (err) {
      setError(err.message);
    }
  }

  async function onStatus(status) {
    setProject((current) => ({ ...current, status }));
    try {
      await savePatch({ status });
    } catch (err) {
      setError(err.message);
      setProject((current) => ({ ...current, status: project.status }));
    }
  }

  async function onPmo(checked) {
    setProject((current) => ({ ...current, reports_with_pmo: checked }));
    try {
      await savePatch({ reports_with_pmo: checked });
    } catch (err) {
      setError(err.message);
      setProject((current) => ({ ...current, reports_with_pmo: !checked }));
    }
  }

  async function onToggleGroup(groupId) {
    if (!project) return;
    setError('');
    const selected = project.groups.some((item) => item.id === groupId);
    const next = selected
      ? project.groups.filter((item) => item.id !== groupId).map((item) => item.id)
      : [...project.groups.map((item) => item.id), groupId];
    try {
      const updated = await setProjectGroups(projectId, next);
      setProject(updated);
    } catch (err) {
      setError(err.message);
    }
  }

  async function onToggleLabel(name) {
    if (!project) return false;
    setError('');
    const selected = project.tags.some((item) => item.name.toLowerCase() === name.toLowerCase());
    const next = selected
      ? project.tags.filter((item) => item.name.toLowerCase() !== name.toLowerCase()).map((item) => item.name)
      : [...project.tags.map((item) => item.name), name];
    try {
      remember(await updateProject(projectId, { tags: next }));
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  }

  async function onCreateSub(event) {
    event.preventDefault();
    if (!subForm?.name.trim()) {
      setSubError('Name is required');
      return;
    }
    setSubBusy(true);
    setSubError('');
    try {
      const created = await createSubProject(projectId, {
        name: subForm.name,
        description: subForm.description,
        status: subForm.status,
      });
      setSubForm(null);
      setProject((current) => ({
        ...current,
        sub_projects: sortSubActivities([
          ...(current.sub_projects || []),
          { id: created.id, name: created.name, status: created.status, description: created.description },
        ]),
      }));
    } catch (err) {
      setSubError(err.message);
    } finally {
      setSubBusy(false);
    }
  }

  async function onDeleteSub(item) {
    if (!window.confirm(`Delete sub-activity ${item.name}?`)) return;
    setError('');
    try {
      await deleteProject(item.id);
      setProject((current) => ({
        ...current,
        sub_projects: (current.sub_projects || []).filter((row) => row.id !== item.id),
      }));
      setEditingSub((current) => (current?.id === item.id ? null : current));
    } catch (err) {
      setError(err.message);
    }
  }

  function onSubSaved(saved) {
    setProject((current) => ({
      ...current,
      sub_projects: sortSubActivities((current.sub_projects || []).map((item) => (
        item.id === saved.id
          ? { ...item, name: saved.name, status: saved.status, description: saved.description }
          : item
      ))),
    }));
    setEditingSub(null);
  }

  async function onSubStatus(item, status) {
    if (status === item.status) return;
    const previous = item.status;
    setError('');
    setProject((current) => ({
      ...current,
      sub_projects: (current.sub_projects || []).map((row) => (
        row.id === item.id ? { ...row, status } : row
      )),
    }));
    try {
      await updateProject(item.id, { status });
    } catch (err) {
      setError(err.message);
      setProject((current) => ({
        ...current,
        sub_projects: (current.sub_projects || []).map((row) => (
          row.id === item.id ? { ...row, status: previous } : row
        )),
      }));
    }
  }

  async function onDelete() {
    const label = project.parent_id ? 'sub-activity' : 'project';
    if (!window.confirm(`Delete ${label} ${project.name}?`)) return;
    setError('');
    try {
      await deleteProject(projectId);
      savedRef.current = draftRef.current;
      onClose();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onArchive() {
    setError('');
    try {
      await archiveProject(projectId);
      savedRef.current = draftRef.current;
      onClose();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onRestore() {
    setError('');
    try {
      remember(await unarchiveProject(projectId));
    } catch (err) {
      setError(err.message);
    }
  }

  async function onAssign(body) {
    setAssignBusy(true);
    setAssignError('');
    try {
      remember(await assignResource(projectId, body));
      setAdding(false);
    } catch (err) {
      setAssignError(err.message);
    } finally {
      setAssignBusy(false);
    }
  }

  async function openPerson(row) {
    const request = ++personRequest.current;
    setError('');
    try {
      const cached = people.find((person) => person.id === row.resource_id) ?? null;
      const personPromise = cached ? Promise.resolve(cached) : getResource(row.resource_id);
      const catalogPromise = catalogs
        ? Promise.resolve(catalogs)
        : Promise.all([listDepartments(), listDesignations(), listCompanies(), listLocations()])
          .then(([departmentRows, titleRows, companyRows, locationRows]) => ({
            departments: departmentRows,
            titles: titleRows,
            companies: companyRows,
            locations: locationRows,
          }));
      const [person, catalog] = await Promise.all([personPromise, catalogPromise]);
      if (request !== personRequest.current) return;
      setCatalogs(catalog);
      setEditingPerson(person);
    } catch (err) {
      if (request !== personRequest.current) return;
      setError(err.message);
    }
  }

  async function onPersonSaved(saved) {
    const detail = await getProject(projectId);
    setProject(detail);
    setPeople((current) => {
      const index = current.findIndex((person) => person.id === saved.id);
      if (saved.resigned) {
        return index === -1 ? current : current.filter((person) => person.id !== saved.id);
      }
      if (index === -1) return [...current, saved];
      const next = current.slice();
      next[index] = saved;
      return next;
    });
  }

  async function onRoleChange(resourceId, role) {
    setError('');
    try {
      remember(await updateAssignment(projectId, resourceId, { project_role: role }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function onUtilization(row, text) {
    if (!/^\d+$/.test(text.trim()) || Number(text) > 100) {
      setError('Utilization must be a whole number from 0 to 100.');
      return;
    }
    const percent = Number(text);
    if (percent === row.utilization_percent) return;
    setError('');
    try {
      remember(await updateAssignment(projectId, row.resource_id, { utilization_percent: percent }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function onRemoveConfirm(choice) {
    setRemoveBusy(true);
    setRemoveError('');
    try {
      if (choice.record) {
        const body = { unassigned: true, ended_at: choice.endedAt };
        if (choice.startedAt) body.started_at = choice.startedAt;
        if (choice.highlights) body.highlights = choice.highlights;
        remember(await moveAssignment(projectId, choice.resourceId, body));
      } else {
        remember(await removeAssignment(projectId, choice.resourceId));
      }
      setRemoving(null);
    } catch (err) {
      setRemoveError(err.message);
    } finally {
      setRemoveBusy(false);
    }
  }

  async function onSaveContribution(event) {
    event.preventDefault();
    if (!editingContribution) return;
    const formData = new FormData(event.currentTarget);
    const fromDate = String(formData.get('from') || '');
    const toDate = String(formData.get('to') || '');
    const utilization = String(formData.get('utilization') || '');
    if (toDate < fromDate) {
      setContributionError('End date cannot be before the contribution started');
      return;
    }
    if (!/^\d+$/.test(utilization.trim()) || Number(utilization) > 100) {
      setContributionError('Utilization must be a whole number from 0 to 100.');
      return;
    }
    setContributionBusy(true);
    setContributionError('');
    try {
      remember(await updateContribution(projectId, editingContribution.id, {
        started_at: `${fromDate}T00:00:00Z`,
        ended_at: `${toDate}T00:00:00Z`,
        utilization_percent: Number(utilization),
        project_role: formData.get('role'),
        highlights: String(formData.get('highlights') || ''),
      }));
      setEditingContribution(null);
    } catch (err) {
      setContributionError(err.message);
    } finally {
      setContributionBusy(false);
    }
  }

  async function onDeleteContribution(contribution) {
    if (!window.confirm(`Delete ${contribution.name}'s saved contribution?`)) return;
    setError('');
    try {
      remember(await deleteContribution(projectId, contribution.id));
    } catch (err) {
      setError(err.message);
    }
  }

  async function onSaveReport(draft) {
    setReportBusy(true);
    setReportError('');
    const body = {
      body: draft.body,
      created_at: draft.created_at,
      flag: draft.flag,
      sub_project_id: draft.sub_project_id ?? null,
    };
    const page = draft.id ? reportPage : 1;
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
        await refreshReports(page, { manageBusy: false });
        setReportError(err.message);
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
      await refreshReports(page, { manageBusy: false });
      return saved;
    } catch (err) {
      if (!err.savedId) setReportError(err.message);
      throw err;
    } finally {
      setReportBusy(false);
    }
  }

  async function onDeleteReport(reportId) {
    setReportError('');
    try {
      await deleteStatusReport(projectId, reportId);
      const pageCount = Math.max(1, Math.ceil((reportTotal - 1) / REPORT_PAGE_SIZE));
      await refreshReports(Math.min(reportPage, pageCount));
    } catch (err) {
      setReportError(err.message);
      throw err;
    }
  }

  async function onSaveNote(draft) {
    setNoteBusy(true);
    setNoteError('');
    const body = {
      body: draft.body,
      created_at: draft.created_at,
    };
    const page = draft.id ? notePage : 1;
    try {
      const saved = draft.id
        ? await updateNote(projectId, draft.id, body)
        : await createNote(projectId, body);
      await refreshNotes(page, { manageBusy: false });
      return saved;
    } catch (err) {
      setNoteError(err.message);
      throw err;
    } finally {
      setNoteBusy(false);
    }
  }

  async function onDeleteNote(noteId) {
    setNoteError('');
    try {
      await deleteNote(projectId, noteId);
      const pageCount = Math.max(1, Math.ceil((noteTotal - 1) / REPORT_PAGE_SIZE));
      await refreshNotes(Math.min(notePage, pageCount));
    } catch (err) {
      setNoteError(err.message);
      throw err;
    }
  }

  async function onSaveMilestone(event) {
    event.preventDefault();
    if (!milestoneForm) return;
    setMilestoneBusy(true);
    setMilestoneError('');
    const body = {
      name: milestoneForm.name,
      target_date: milestoneForm.targetDate,
      completed: milestoneForm.id ? Boolean(milestoneForm.completed) : false,
    };
    try {
      if (milestoneForm.id) {
        await updateMilestone(projectId, milestoneForm.id, body);
      } else {
        await createMilestone(projectId, body);
      }
      setMilestoneForm(null);
      await refreshMilestones();
    } catch (err) {
      setMilestoneError(err.message);
    } finally {
      setMilestoneBusy(false);
    }
  }

  async function onToggleMilestone(item, completed) {
    const today = new Date().toISOString().slice(0, 10);
    setMilestoneError('');
    setMilestoneForm((current) => (
      current?.id === item.id ? { ...current, completed } : current
    ));
    setMilestones((current) => current.map((row) => (
      row.id === item.id
        ? { ...row, completed, overdue: !completed && row.target_date < today }
        : row
    )));
    try {
      await updateMilestone(projectId, item.id, { completed });
      await refreshMilestones();
    } catch (err) {
      setMilestoneError(err.message);
      setMilestoneForm((current) => (
        current?.id === item.id ? { ...current, completed: item.completed } : current
      ));
      setMilestones((current) => current.map((row) => (
        row.id === item.id ? item : row
      )));
    }
  }

  async function onDeleteMilestone(item) {
    setMilestoneError('');
    try {
      await deleteMilestone(projectId, item.id);
      setMilestoneForm((current) => (current?.id === item.id ? null : current));
      await refreshMilestones();
    } catch (err) {
      setMilestoneError(err.message);
    }
  }

  if (loading && !project) return <p className="muted">Loading…</p>;
  if (!project || !form) return <p className="banner" role="alert">{error || 'Project not found'}</p>;

  const isSub = Boolean(project.parent_id);
  const canChange = canEdit && !project.archived;
  const canEditShared = canChange && !isSub;
  const subProjects = project.sub_projects || [];
  const completedSubs = subProjects.filter((item) => item.status === 'completed').length;
  const openSubs = subProjects.length - completedSubs;
  const subSummary = subProjects.length ? `${completedSubs} completed, ${openSubs} not completed` : undefined;
  const overdueMilestones = milestones.filter((item) => item.overdue).length;
  const openMilestones = milestones.filter((item) => !item.completed).length;
  const milestoneSummary = milestones.length
    ? `${overdueMilestones} overdue, ${openMilestones} open`
    : undefined;
  const assignedIds = new Set(project.assignments.map((row) => row.resource_id));
  const assignedLabelIds = new Set(project.tags.map((tag) => tag.id));
  const availableLabels = labels.filter((item) => !assignedLabelIds.has(item.id));
  const assignedGroupIds = new Set(project.groups.map((group) => group.id));
  const availableGroups = groups.filter((item) => !assignedGroupIds.has(item.id));

  function addPickedLabel(id) {
    const item = availableLabels.find((label) => String(label.id) === String(id));
    if (item) onToggleLabel(item.name);
  }

  function addPickedView(id) {
    const item = availableGroups.find((group) => String(group.id) === String(id));
    if (item) onToggleGroup(item.id);
  }

  return (
    <>
      <header className="main-header">
        <div>
          <button type="button" className="link link--back" onClick={onClose}>
            {backLabel || (project.archived ? 'Archive' : 'Projects')}
          </button>
          <h1>{project.name}</h1>
          {isSub ? (
            <p className="subtitle">
              Sub-activity of{' '}
              <button type="button" className="link" onClick={() => onOpenProject?.(project.parent_id)}>
                {project.parent_name}
              </button>
            </p>
          ) : null}
        </div>
        {canEdit && (project.archived ? !isSub : true) ? (
          <div className="header-actions">
            {project.archived ? (
              <button type="button" className="btn btn--secondary" onClick={onRestore}>Restore</button>
            ) : (
              <>
                {!isSub && project.status === 'completed' ? (
                  <button type="button" className="btn btn--secondary" onClick={onArchive}>Archive</button>
                ) : null}
                <button type="button" className="btn btn--danger" onClick={onDelete}>
                  {isSub ? 'Delete sub-activity' : 'Delete project'}
                </button>
              </>
            )}
          </div>
        ) : null}
      </header>
      {project.archived ? (
        <p className="banner" role="status">This project is archived and read-only.</p>
      ) : null}
      {error ? <p className="banner" role="alert">{error}</p> : null}
      <FoldSection title="Project details" defaultOpen>
      <section className="panel project-details">
        {canChange ? <p className="muted">Changes save when you leave a field.</p> : null}
        {isSub ? <p className="muted">People, views, labels, and reporting settings come from {project.parent_name}.</p> : null}
        <div className="project-details__meta">
          <label>
            Name
            <input
              value={form.name}
              disabled={!canChange}
              onChange={(event) => {
                const name = event.target.value;
                draftRef.current = { ...draftRef.current, name };
                setForm((current) => ({ ...current, name }));
              }}
              onBlur={commitName}
            />
          </label>
          <label>
            Status
            <select className={`status-select status-select--${project.status}`} value={project.status} disabled={!canChange} onChange={(event) => onStatus(event.target.value)}>
              {lifecycle.map((item) => (
                <option key={item.code} value={item.code} disabled={!isSub && item.code === 'completed' && openSubs > 0}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Report cadence (days)
            <input
              value={form.cadence}
              disabled={!canEditShared}
              inputMode="numeric"
              placeholder="None"
              onChange={(event) => {
                const cadence = event.target.value;
                draftRef.current = { ...draftRef.current, cadence };
                setForm((current) => ({ ...current, cadence }));
              }}
              onBlur={commitCadence}
            />
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={project.reports_with_pmo}
              disabled={!canEditShared}
              onChange={(event) => onPmo(event.target.checked)}
            />
            Reporting with PMO
          </label>
        </div>
        {!isSub && openSubs > 0 ? (
          <p className="project-details__note">Complete every sub-activity before marking this project completed.</p>
        ) : null}
        <div className="project-details__fields">
          <label>
            Description
            <textarea
              rows={5}
              placeholder="What this project covers"
              value={form.description}
              disabled={!canChange}
              onChange={(event) => {
                const description = event.target.value;
                draftRef.current = { ...draftRef.current, description };
                setForm((current) => ({ ...current, description }));
              }}
              onBlur={commitDescription}
            />
          </label>
          <label>
            External link
            <span className="external-link">
              <input
                value={form.externalUrl}
                disabled={!canEditShared}
                placeholder="https://example.com"
                onChange={(event) => {
                  const externalUrl = event.target.value;
                  draftRef.current = { ...draftRef.current, externalUrl };
                  setForm((current) => ({ ...current, externalUrl }));
                }}
                onBlur={commitExternalUrl}
              />
              {project.external_url ? (
                <a
                  className="icon-btn external-link__open"
                  href={project.external_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open external link"
                >
                  <ExternalLink size={16} aria-hidden="true" />
                </a>
              ) : null}
            </span>
          </label>
        </div>
        <div className="split-panels">
          <div className="project-details__choice">
            <span className="project-details__caption">Views</span>
            {groups.length === 0 ? <p className="muted">No views yet. Create one from the projects list.</p> : (
              <>
                {canEditShared ? (
                  availableGroups.length > 0 ? (
                    <ChoiceCombobox items={availableGroups} onPick={addPickedView} />
                  ) : <p className="project-details__note">Every view already includes this project.</p>
                ) : project.groups.length === 0 ? <p className="muted">Not in a view</p> : null}
                {project.groups.length > 0 ? (
                  <ul className="label-list">
                    {project.groups.map((group) => (
                      <li key={group.id} className="label-chip">
                        {group.name}
                        {canEditShared ? (
                          <button
                            type="button"
                            className="label-chip__remove"
                            aria-label={`Remove ${group.name}`}
                            onClick={() => onToggleGroup(group.id)}
                          >
                            ×
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </div>
          <div className="project-details__choice">
            <span className="project-details__caption">Labels</span>
            {labels.length === 0 ? <p className="muted">No labels yet. Add them on the Labels page.</p> : (
              <>
                {canEditShared ? (
                  availableLabels.length > 0 ? (
                    <ChoiceCombobox
                      items={availableLabels}
                      label="Labels"
                      placeholder="Choose a label"
                      emptyText="No labels match"
                      detail="title"
                      onPick={addPickedLabel}
                    />
                  ) : <p className="project-details__note">Every label is already on this project.</p>
                ) : project.tags.length === 0 ? <p className="muted">No labels</p> : null}
                {project.tags.length > 0 ? (
                  <ul className="label-list">
                    {project.tags.map((tag) => (
                      <li key={tag.id} className="label-chip" title={tag.title}>
                        {tag.name}
                        {canEditShared ? (
                          <button
                            type="button"
                            className="label-chip__remove"
                            aria-label={`Remove ${tag.name}`}
                            onClick={() => onToggleLabel(tag.name)}
                          >
                            ×
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </div>
        </div>
      </section>
      </FoldSection>

      <FoldSection
        title="Milestones"
        count={milestones.length}
        summary={milestoneSummary}
        isEmpty={!milestoneForm && milestones.length === 0}
        empty="No milestones yet."
        actionLabel={canChange ? 'Add milestone' : undefined}
        onAction={() => {
          setMilestoneError('');
          setMilestoneForm({ name: '', targetDate: '', completed: false });
        }}
      >
        {milestoneError ? <p className="modal__error" role="alert">{milestoneError}</p> : null}
        {milestoneForm ? (
          <form className="sub-activity-form milestone-form" onSubmit={onSaveMilestone}>
            <label>
              Name
              <input
                value={milestoneForm.name}
                required
                onChange={(event) => setMilestoneForm((current) => ({ ...current, name: event.target.value }))}
              />
            </label>
            <label>
              Date
              <input
                type="date"
                value={milestoneForm.targetDate}
                required
                onChange={(event) => setMilestoneForm((current) => ({ ...current, targetDate: event.target.value }))}
              />
            </label>
            {milestoneForm.id ? (
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={milestoneForm.completed}
                  onChange={(event) => setMilestoneForm((current) => ({ ...current, completed: event.target.checked }))}
                />
                Done
              </label>
            ) : null}
            <div className="form-actions">
              <button type="submit" className="btn btn--primary btn--sm" disabled={milestoneBusy}>
                {milestoneBusy ? 'Saving…' : milestoneForm.id ? 'Save' : 'Add'}
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setMilestoneError(''); setMilestoneForm(null); }} disabled={milestoneBusy}>
                Cancel
              </button>
            </div>
          </form>
        ) : null}
        {milestones.length > 0 ? (
          <table className="data milestone-table">
            <thead>
              <tr>
                <th className="name-col">Name</th>
                <th className="date-col">Date</th>
                <th className="done-col">Done</th>
                {canChange ? <th className="actions-col" /> : null}
              </tr>
            </thead>
            <tbody>
              {milestones.map((item) => (
                <tr key={item.id}>
                  <td className="name-col">
                    <span className="name-cell">
                      {item.name}
                      {item.overdue ? <span className="flag flag--report-overdue">Overdue</span> : null}
                    </span>
                  </td>
                  <td className="date-col">{item.target_date}</td>
                  <td className="done-col">
                    <input
                      type="checkbox"
                      checked={item.completed}
                      disabled={!canChange || milestoneBusy}
                      aria-label={`Done for ${item.name}`}
                      onChange={(event) => onToggleMilestone(item, event.target.checked)}
                    />
                  </td>
                  {canChange ? (
                    <td className="actions-col">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => {
                            setMilestoneError('');
                            setMilestoneForm({
                              id: item.id,
                              name: item.name,
                              targetDate: item.target_date,
                              completed: item.completed,
                            });
                          }}
                        >
                          Edit
                        </button>
                        <button type="button" className="btn btn--danger btn--sm" onClick={() => onDeleteMilestone(item)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </FoldSection>

      {isSub ? null : (
        <FoldSection
          title="Sub-activities"
          count={subProjects.length}
          summary={subSummary}
          isEmpty={!subForm && subProjects.length === 0}
          empty="No sub-activities yet."
          actionLabel={canChange ? 'Add sub-activity' : undefined}
          onAction={() => {
            setSubError('');
            setSubForm({ name: '', description: '', status: 'assessment' });
          }}
        >
          {subForm ? (
            <form className="sub-activity-form" onSubmit={onCreateSub}>
              <label>
                Name
                <input
                  value={subForm.name}
                  required
                  onChange={(event) => setSubForm((current) => ({ ...current, name: event.target.value }))}
                />
              </label>
              <label>
                Description
                <input
                  value={subForm.description}
                  onChange={(event) => setSubForm((current) => ({ ...current, description: event.target.value }))}
                />
              </label>
              <label>
                Status
                <select
                  value={subForm.status}
                  onChange={(event) => setSubForm((current) => ({ ...current, status: event.target.value }))}
                >
                  {lifecycle.map((item) => (
                    <option key={item.code} value={item.code}>{item.label}</option>
                  ))}
                </select>
              </label>
              {subError ? <p className="modal__error" role="alert">{subError}</p> : null}
              <div className="form-actions">
                <button type="submit" className="btn btn--primary btn--sm" disabled={subBusy}>
                  {subBusy ? 'Adding…' : 'Add'}
                </button>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSubForm(null)} disabled={subBusy}>
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
          {subProjects.length > 0 ? (
            <table className="data sub-activity-table">
              <thead>
                <tr>
                  <th className="name-col">Name</th>
                  <th className="desc-cell">Description</th>
                  <th className="status-col">Status</th>
                  {canChange ? <th className="actions-col" /> : null}
                </tr>
              </thead>
              <tbody>
                {subProjects.map((item) => (
                  <tr key={item.id}>
                    <td className="name-col">
                      <button type="button" className="link" onClick={() => setEditingSub(item)}>{item.name}</button>
                    </td>
                    <td className="desc-cell" title={item.description || undefined}>
                      {item.description ? <div className="desc-clamp">{item.description}</div> : <span className="muted">—</span>}
                    </td>
                    <td className="status-col">
                      {canChange ? (
                        <select
                          className={`status-select status-select--${item.status}`}
                          aria-label={`Status for ${item.name}`}
                          value={item.status}
                          onChange={(event) => onSubStatus(item, event.target.value)}
                        >
                          {lifecycle.map((option) => (
                            <option key={option.code} value={option.code}>{option.label}</option>
                          ))}
                        </select>
                      ) : (
                        <span className={`status-text status-text--${item.status}`}>{statusLabel(item.status)}</span>
                      )}
                    </td>
                    {canChange ? (
                      <td className="actions-col">
                        <div className="row-actions">
                          <button type="button" className="btn btn--danger btn--sm" onClick={() => onDeleteSub(item)}>
                            Delete
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </FoldSection>
      )}

      <FoldSection
        title="People"
        count={project.assignments.filter((row) => !row.resigned).length}
        isEmpty={project.assignments.length === 0}
        actionLabel={canEditShared ? 'Add person' : undefined}
        onAction={() => { setAssignError(''); setAdding(true); }}
        empty="No one is assigned yet."
      >
        <table className="data people-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Department</th>
              <th>Onboarded</th>
              <th>Projects</th>
              <th>Utilization</th>
              <th>Project role</th>
              {canEditShared ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {[...project.assignments]
              .sort((a, b) => assignmentRank(a) - assignmentRank(b))
              .map((row) => (
              <tr key={row.resource_id} className={row.resigned ? 'data-row--resigned' : undefined}>
                <td>
                  <span className="name-cell">
                    {canEditShared ? (
                      <button type="button" className="link" onClick={() => openPerson(row)}>
                        {row.name}
                      </button>
                    ) : row.name}
                    {row.resigned ? <span className="flag">Resigned</span> : null}
                  </span>
                </td>
                <td>{row.department_name}</td>
                <td className="companies-cell">{row.companies.length ? row.companies.map((company) => (
                  <CompanyLabel key={company.name} name={company.name} icon={company.icon} email={company.email} iconOnly />
                )) : <span className="muted">—</span>}</td>
                <td>
                  {row.project_count === 0 ? <span className="muted">—</span> : (
                    <button
                      type="button"
                      className="project-count"
                      title={projectCountLabel(row.project_count)}
                      aria-label={projectCountLabel(row.project_count)}
                      onClick={() => onOpenProjects(row.resource_id)}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="currentColor"
                          fillRule="evenodd"
                          d="M9.75 3a2.25 2.25 0 0 0-2.25 2.25V6H3.75A2.25 2.25 0 0 0 1.5 8.25v9A2.25 2.25 0 0 0 3.75 19.5h16.5a2.25 2.25 0 0 0 2.25-2.25v-9A2.25 2.25 0 0 0 20.25 6h-3.75v-.75A2.25 2.25 0 0 0 14.25 3h-4.5Zm0 2.25a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 .75.75V6h-6v-.75Z"
                          clipRule="evenodd"
                        />
                      </svg>
                      <span>{row.project_count}</span>
                    </button>
                  )}
                </td>
                <td>
                  {canEditShared && !row.resigned ? (
                    <input
                      className="util-input"
                      key={`${row.resource_id}-${row.utilization_percent}`}
                      defaultValue={row.utilization_percent}
                      inputMode="numeric"
                      aria-label={`Utilization for ${row.name}`}
                      onBlur={(event) => onUtilization(row, event.target.value)}
                    />
                  ) : `${row.utilization_percent}%`}
                </td>
                <td>
                  {canEditShared && !row.resigned ? (
                    <select value={row.project_role} onChange={(event) => onRoleChange(row.resource_id, event.target.value)}>
                      {roles.map((role) => (
                        <option key={role.code} value={role.code}>{role.label}</option>
                      ))}
                    </select>
                  ) : roleLabel(row.project_role)}
                </td>
                {canEditShared ? (
                  <td className="row-actions">
                    <button type="button" className="btn btn--danger btn--sm" onClick={() => { setRemoveError(''); setRemoving(row); }}>
                      Remove
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </FoldSection>

      <ProjectReports
        projectId={projectId}
        reports={reports}
        latestReport={latestReport}
        total={reportTotal}
        page={reportPage}
        pageSize={REPORT_PAGE_SIZE}
        busy={reportBusy}
        error={reportError}
        subProjects={project.sub_projects || []}
        defaultSubProjectId={isSub ? project.id : null}
        onSave={canChange ? onSaveReport : undefined}
        onDelete={canChange ? onDeleteReport : undefined}
        onPageChange={(page) => refreshReports(page)}
        onDirtyChange={(dirty) => {
          reportDirtyRef.current = Boolean(dirty);
        }}
      />

      <ProjectReports
        variant="note"
        projectId={projectId}
        reports={notes}
        latestReport={latestNote}
        total={noteTotal}
        page={notePage}
        pageSize={REPORT_PAGE_SIZE}
        busy={noteBusy}
        error={noteError}
        onSave={canChange ? onSaveNote : undefined}
        onDelete={canChange ? onDeleteNote : undefined}
        onPageChange={(page) => refreshNotes(page)}
        onDirtyChange={(dirty) => {
          noteDirtyRef.current = Boolean(dirty);
        }}
      />

      <FoldSection
        title="Past contributions"
        count={project.contributions.length}
        empty="No past contributions."
      >
        <ul className="past-contributions">
          {project.contributions.map((item) => (
            <li key={item.id} className="past-contributions__item">
              <div>
                <strong>{item.name}</strong>
                <span className="muted">
                  {' '}
                  {utcDay(item.started_at)} – {utcDay(item.ended_at)}
                  {' · '}
                  {roleLabel(item.project_role)}
                  {' · '}
                  {item.utilization_percent}%
                </span>
                {item.highlights ? <p className="muted">{item.highlights}</p> : null}
              </div>
              {canEditShared ? (
                <div className="row-actions">
                  <button type="button" className="btn btn--secondary btn--sm" onClick={() => { setContributionError(''); setEditingContribution(item); }}>
                    Edit
                  </button>
                  <button type="button" className="btn btn--danger btn--sm" onClick={() => onDeleteContribution(item)}>
                    Delete
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </FoldSection>

      {editingPerson && catalogs ? (
        <ResourceFormDialog
          key={editingPerson.id}
          person={editingPerson}
          departments={catalogs.departments}
          titles={catalogs.titles}
          companies={catalogs.companies}
          locations={catalogs.locations}
          onClose={() => setEditingPerson(null)}
          onSaved={onPersonSaved}
        />
      ) : null}
      {adding ? (
        <AssignResourceForm
          projectName={project.name}
          people={people}
          roles={roles}
          assignedIds={assignedIds}
          busy={assignBusy}
          error={assignError}
          onCancel={() => { if (!assignBusy) setAdding(false); }}
          onSubmit={onAssign}
        />
      ) : null}
      {removing ? (
        <RemoveResourceDialog
          assignment={removing}
          projectName={project.name}
          busy={removeBusy}
          error={removeError}
          onCancel={() => { if (!removeBusy) setRemoving(null); }}
          onConfirm={onRemoveConfirm}
        />
      ) : null}
      {editingSub ? (
        <SubActivityDialog
          key={editingSub.id}
          activity={editingSub}
          lifecycle={lifecycle}
          canEdit={canChange}
          onClose={() => setEditingSub(null)}
          onSaved={onSubSaved}
        />
      ) : null}
      {editingContribution ? (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (!contributionBusy && event.target === event.currentTarget) setEditingContribution(null);
        }}>
          <form className="modal" onSubmit={onSaveContribution}>
            <div className="modal__header">
              <h2>Edit {editingContribution.name}</h2>
              <button type="button" className="icon-btn" onClick={() => setEditingContribution(null)} disabled={contributionBusy} aria-label="Close">×</button>
            </div>
            <div className="modal__form">
              <div className="remove-dates">
                <label>
                  From
                  <input name="from" type="date" defaultValue={utcDay(editingContribution.started_at)} required />
                </label>
                <label>
                  To
                  <input name="to" type="date" defaultValue={utcDay(editingContribution.ended_at)} required />
                </label>
              </div>
              <label>
                Utilization %
                <input name="utilization" defaultValue={editingContribution.utilization_percent} inputMode="numeric" />
              </label>
              <label>
                Project role
                <select name="role" defaultValue={editingContribution.project_role}>
                  {roles.map((role) => (
                    <option key={role.code} value={role.code}>{role.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Highlights
                <textarea name="highlights" rows={3} defaultValue={editingContribution.highlights || ''} />
              </label>
              {contributionError ? <p className="modal__error" role="alert">{contributionError}</p> : null}
            </div>
            <div className="modal__footer">
              <button type="button" className="btn btn--ghost" onClick={() => setEditingContribution(null)} disabled={contributionBusy}>Cancel</button>
              <button type="submit" className="btn btn--primary" disabled={contributionBusy}>{contributionBusy ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </div>
      ) : null}
      {leavePrompt ? (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="unsaved-changes-title">
            <div className="modal__header">
              <h2 id="unsaved-changes-title">Unsaved changes</h2>
            </div>
            <p className="modal__hint">Leave this project without saving the open edits?</p>
            <div className="modal__footer">
              <button type="button" className="btn btn--ghost" onClick={() => { leavePrompt.resolve(false); setLeavePrompt(null); }}>Stay</button>
              <button type="button" className="btn btn--primary" onClick={() => { leavePrompt.resolve(true); setLeavePrompt(null); }}>Leave</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
