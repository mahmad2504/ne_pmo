import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Briefcase,
  Building2,
  CalendarDays,
  DatabaseBackup,
  FolderKanban,
  LogOut,
  Network,
  Tags,
  UserMinus,
  Users,
} from 'lucide-react';
import BackupDialog from './BackupDialog.jsx';
import { createViewSet, deleteViewSet, updateProjectGroup, updateViewSet } from '../api.js';
import { logout } from '../keycloak.js';
import ThemeToggle from '../components/ThemeToggle.jsx';
import { Badge } from '@/components/ui/badge.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Separator } from '@/components/ui/separator.jsx';

const NAV = [
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'resources', label: 'Resources', icon: Users },
  { id: 'resigned', label: 'Resigned', icon: UserMinus },
  { id: 'holidays', label: 'Holidays', icon: CalendarDays },
  { id: 'job-titles', label: 'Job titles', icon: Briefcase },
  { id: 'companies', label: 'Companies', icon: Building2 },
  { id: 'departments', label: 'Departments', icon: Network },
  { id: 'labels', label: 'Labels', icon: Tags },
  { id: 'archive', label: 'Archive', icon: Archive },
];

function initials(label) {
  const parts = String(label || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '·';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function displayName(session) {
  const full = String(session.name || session.username || '').trim();
  return full.split(/\s+/).filter(Boolean)[0] || full;
}

const emptyGroup = { name: '', description: '', id: null };
const VIEW_KINDS = [
  { value: 'company', label: 'Company' },
  { value: 'department', label: 'Department' },
  { value: 'workstream', label: 'Workstream' },
];

function typeOwner(viewSets, kind) {
  return viewSets.find((item) => (item.kinds || []).includes(kind)) || null;
}

function ViewGroups({ canEdit, viewSets, groups, setId, onSelectSet, onGroupsChanged }) {
  const [groupForm, setGroupForm] = useState(emptyGroup);
  const [dialogMode, setDialogMode] = useState(null);
  const [manageSetId, setManageSetId] = useState(null);
  const [savingViewId, setSavingViewId] = useState(null);
  const [groupFormError, setGroupFormError] = useState('');
  const [actionError, setActionError] = useState('');
  const dialogRef = useRef(null);
  const closingRef = useRef(false);
  const managedSet = viewSets.find((item) => String(item.id) === manageSetId) || null;
  const showBlock = canEdit || viewSets.length > 0 || groups.length > 0;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (dialogMode && !dialog.open) {
      dialog.showModal();
    } else if (!dialogMode && dialog.open) {
      closingRef.current = true;
      dialog.close();
      closingRef.current = false;
    }
  }, [dialogMode]);

  function closeDialog() {
    setDialogMode(null);
    setGroupForm(emptyGroup);
    setManageSetId(null);
    setSavingViewId(null);
    setGroupFormError('');
    setActionError('');
  }

  function openManage() {
    const match = viewSets.find((item) => String(item.id) === String(setId));
    setManageSetId(match ? String(match.id) : null);
    setActionError('');
    setDialogMode('manage');
  }

  function backToManage() {
    setGroupForm(emptyGroup);
    setGroupFormError('');
    setDialogMode('manage');
  }

  function openForm(group = null) {
    setGroupForm({
      name: group?.name || '',
      description: group?.description || '',
      id: group?.id || null,
    });
    setGroupFormError('');
    setDialogMode('form');
  }

  async function onSave(event) {
    event.preventDefault();
    setGroupFormError('');
    const body = { name: groupForm.name, description: groupForm.description };
    try {
      if (groupForm.id) {
        await updateViewSet(groupForm.id, body);
        await onGroupsChanged();
        backToManage();
      } else {
        const created = await createViewSet(body);
        await onGroupsChanged();
        setManageSetId(String(created.id));
        backToManage();
        onSelectSet(String(created.id));
      }
    } catch (err) {
      setGroupFormError(err.message);
    }
  }

  async function onDelete() {
    if (!managedSet) return;
    if (!window.confirm(`Delete the ${managedSet.name} group? Views in it stay, without a group.`)) return;
    setActionError('');
    const deletedId = String(managedSet.id);
    try {
      await deleteViewSet(managedSet.id);
      await onGroupsChanged();
      setManageSetId(null);
      if (deletedId === String(setId)) onSelectSet('all');
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function onToggleKind(kind, checked) {
    if (!managedSet || savingViewId != null) return;
    setActionError('');
    setSavingViewId(`kind:${kind}`);
    const current = managedSet.kinds || [];
    const kinds = checked ? [...current, kind] : current.filter((item) => item !== kind);
    try {
      await updateViewSet(managedSet.id, { kinds });
      await onGroupsChanged();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSavingViewId(null);
    }
  }

  async function onToggleView(view, checked) {
    if (!managedSet || savingViewId != null) return;
    if (typeOwner(viewSets, view.kind)) return;
    setActionError('');
    setSavingViewId(view.id);
    try {
      await updateProjectGroup(view.id, { view_set_id: checked ? managedSet.id : null });
      await onGroupsChanged();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSavingViewId(null);
    }
  }

  if (!showBlock) return null;

  return (
    <nav className="sidebar__groups" aria-label="Groups">
      <div className="sidebar__groups-head">
        <p className="sidebar__groups-label">Groups</p>
        {canEdit ? (
          <Button type="button" variant="outline" size="sm" className="sidebar__groups-manage" onClick={openManage}>
            Manage
          </Button>
        ) : null}
      </div>
      <Button
        type="button"
        variant="ghost"
        className={setId === 'all' ? 'nav-item nav-item--active' : 'nav-item'}
        aria-current={setId === 'all' ? 'true' : undefined}
        onClick={() => onSelectSet('all')}
      >
        All Views
      </Button>
      {viewSets.map((item) => (
        <Button
          key={item.id}
          type="button"
          variant="ghost"
          className={String(item.id) === setId ? 'nav-item nav-item--active' : 'nav-item'}
          aria-current={String(item.id) === setId ? 'true' : undefined}
          title={item.description || undefined}
          onClick={() => onSelectSet(String(item.id))}
        >
          {item.name}
        </Button>
      ))}
      <dialog
        ref={dialogRef}
        className="dialog"
        aria-labelledby={dialogMode === 'form' ? 'set-dialog-title' : 'manage-groups-title'}
        onCancel={(event) => {
          event.preventDefault();
          if (dialogMode === 'form') backToManage();
          else closeDialog();
        }}
        onClose={() => {
          if (closingRef.current) return;
          closeDialog();
        }}
      >
        {dialogMode === 'form' ? (
          <form className="form-grid dialog-fields" onSubmit={onSave}>
            <h2 id="set-dialog-title" className="dialog-heading">{groupForm.id ? 'Edit group' : 'New group'}</h2>
            {groupFormError ? <p className="banner" role="alert">{groupFormError}</p> : null}
            <label>
              Group name
              <input
                value={groupForm.name}
                onChange={(event) => setGroupForm((current) => ({ ...current, name: event.target.value }))}
                required
              />
            </label>
            <label>
              Description
              <input
                value={groupForm.description}
                maxLength={255}
                onChange={(event) => setGroupForm((current) => ({ ...current, description: event.target.value }))}
              />
            </label>
            <div className="form-actions">
              <button type="submit" className="btn btn--primary">{groupForm.id ? 'Save' : 'Create group'}</button>
              <button type="button" className="btn btn--ghost" onClick={backToManage}>Cancel</button>
            </div>
          </form>
        ) : (
          <div className="group-manage">
            <h2 id="manage-groups-title" className="dialog-heading">Manage groups</h2>
            {actionError ? <p className="banner" role="alert">{actionError}</p> : null}
            <button type="button" className="btn btn--primary" onClick={() => openForm()}>New group</button>
            {viewSets.length === 0 ? (
              <p className="muted">No groups yet.</p>
            ) : (
              <div className="group-manage__list" role="listbox" aria-label="Groups">
                {viewSets.map((item) => {
                  const active = String(item.id) === manageSetId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={active ? 'group-manage__row group-manage__row--active' : 'group-manage__row'}
                      title={item.description || undefined}
                      onClick={() => setManageSetId(String(item.id))}
                    >
                      <span className="group-manage__row-name">{item.name}</span>
                      {item.description ? <span className="group-manage__row-desc">{item.description}</span> : null}
                    </button>
                  );
                })}
              </div>
            )}
            {managedSet ? (
              <div className="group-manage__selected">
                <p className="group-manage__name">{managedSet.name}</p>
                {managedSet.description ? <p className="muted group-manage__desc">{managedSet.description}</p> : null}
                <div className="form-actions">
                  <button type="button" className="btn btn--secondary" onClick={() => openForm(managedSet)}>Edit</button>
                  <button type="button" className="btn btn--danger" onClick={onDelete}>Delete</button>
                </div>
                <p className="group-manage__views-label">Types</p>
                <p className="muted">Views of a selected type are assigned here automatically.</p>
                <div className="check-list check-list--stack group-manage__views" role="group" aria-label={`Types in ${managedSet.name}`}>
                  {VIEW_KINDS.map((item) => {
                    const owner = typeOwner(viewSets, item.value);
                    const checked = owner != null && String(owner.id) === String(managedSet.id);
                    const taken = owner != null && !checked;
                    return (
                      <label key={item.value}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={savingViewId != null || taken}
                          onChange={(event) => onToggleKind(item.value, event.target.checked)}
                        />
                        <span className="check-name">{item.label}</span>
                        {taken ? <span className="check-desc">In {owner.name}</span> : null}
                      </label>
                    );
                  })}
                </div>
                <p className="group-manage__views-label">Views</p>
                {groups.length === 0 ? (
                  <p className="muted">No views yet.</p>
                ) : (
                  <div className="check-list check-list--stack group-manage__views" role="group" aria-label={`Views in ${managedSet.name}`}>
                    {groups.map((view) => {
                      const claimedBy = typeOwner(viewSets, view.kind);
                      const claimedHere = claimedBy != null && String(claimedBy.id) === String(managedSet.id);
                      const manualOwner = view.view_set_id == null
                        ? null
                        : viewSets.find((item) => String(item.id) === String(view.view_set_id));
                      const checked = claimedHere || (
                        claimedBy == null && manualOwner != null && String(manualOwner.id) === String(managedSet.id)
                      );
                      const elsewhere = claimedHere
                        ? null
                        : claimedBy || (manualOwner != null && !checked ? manualOwner : null);
                      return (
                        <label key={view.id}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={savingViewId != null || claimedBy != null}
                            onChange={(event) => onToggleView(view, event.target.checked)}
                          />
                          <span className="check-name">{view.name}</span>
                          {elsewhere ? <span className="check-desc">In {elsewhere.name}</span> : null}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : viewSets.length > 0 ? (
              <p className="muted">Select a group to edit it or choose its views.</p>
            ) : null}
            <div className="form-actions">
              <button type="button" className="btn btn--ghost" onClick={closeDialog}>Close</button>
            </div>
          </div>
        )}
      </dialog>
    </nav>
  );
}

export default function AppShell({
  session,
  view,
  onNavigate,
  canEdit = false,
  viewSets = [],
  groups = [],
  setId = null,
  onSelectSet,
  onGroupsChanged,
  children,
}) {
  const label = displayName(session);
  const role = session.roles.includes('admin') ? 'admin' : 'user';
  const [backupOpen, setBackupOpen] = useState(false);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar__brand">
          <span className="sidebar__logo" aria-hidden="true">NE</span>
          <div>
            <strong>PM Tool</strong>
            <span className="sidebar__tag">Workspace</span>
          </div>
        </div>
        <nav className="sidebar__nav" aria-label="Workspace">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <Button
                key={item.id}
                type="button"
                variant="ghost"
                className={active ? 'nav-item nav-item--active' : 'nav-item'}
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
              >
                <Icon />
                {item.label}
              </Button>
            );
          })}
          <ViewGroups
            canEdit={canEdit}
            viewSets={viewSets}
            groups={groups}
            setId={setId}
            onSelectSet={onSelectSet}
            onGroupsChanged={onGroupsChanged}
          />
        </nav>
        <Separator />
        <div className="sidebar__foot">
          <div className="sidebar__who">
            <span className="sidebar__avatar" aria-hidden="true">{initials(label)}</span>
            <span className="sidebar__identity">
              <span className="sidebar__name">{label}</span>
              <Badge variant="secondary" className={`sidebar__role role role-${role}`}>{role}</Badge>
            </span>
          </div>
          {canEdit ? (
            <Button type="button" variant="outline" className="sidebar__logout" onClick={() => setBackupOpen(true)}>
              <DatabaseBackup />
              Backup
            </Button>
          ) : null}
          <ThemeToggle className="theme-toggle" />
          <Button type="button" variant="outline" className="sidebar__logout" onClick={() => logout()}>
            <LogOut />
            Log out
          </Button>
        </div>
      </aside>
      <div className="main">{children}</div>
      {backupOpen ? <BackupDialog onClose={() => setBackupOpen(false)} /> : null}
    </div>
  );
}
