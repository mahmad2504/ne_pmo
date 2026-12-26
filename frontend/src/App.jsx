import { useCallback, useEffect, useRef, useState } from 'react';
import { listProjectGroups, listViewSets } from './api.js';
import { initKeycloak, sessionFromToken } from './keycloak.js';
import AppShell from './pages/AppShell.jsx';
import ArchivePage from './pages/ArchivePage.jsx';
import CompaniesPage from './pages/CompaniesPage.jsx';
import DepartmentsPage from './pages/DepartmentsPage.jsx';
import JobTitlesPage from './pages/JobTitlesPage.jsx';
import LabelsPage from './pages/LabelsPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NoAccessPage from './pages/NoAccessPage.jsx';
import EditViewPage from './pages/EditViewPage.jsx';
import ProjectPage from './pages/ProjectPage.jsx';
import ProjectsPage from './pages/ProjectsPage.jsx';
import ResourcesPage from './pages/ResourcesPage.jsx';
import UpcomingTimeOffPage from './pages/UpcomingTimeOffPage.jsx';

function projectsPath(group, setId) {
  const params = new URLSearchParams();
  if (setId) params.set('set', String(setId));
  if (group) params.set('group', String(group));
  const text = params.toString();
  return text ? `/?${text}` : '/';
}

function firstViewInSet(groups, setId) {
  if (!setId || setId === 'all') return null;
  const match = groups.find((item) => String(item.view_set_id) === String(setId));
  return match ? String(match.id) : null;
}

function projectsSearch(group, setId) {
  const path = projectsPath(group, setId);
  return path === '/' ? '' : path.slice(1);
}

function parseSet(params) {
  const raw = params.get('set');
  if (raw === 'all' || raw === 'none') return 'all';
  if (raw && /^\d+$/.test(raw)) return raw;
  return null;
}

function resourceQuery(resourceId) {
  if (!resourceId) return '';
  return `?resource=${resourceId}`;
}

function parseResource(params) {
  const raw = params.get('resource');
  if (!raw || !/^\d+$/.test(raw)) return null;
  return Number(raw);
}

function parseRoute(path = window.location.pathname, search = window.location.search) {
  const params = new URLSearchParams(search);
  const raw = params.get('group');
  const group = raw && raw.trim() ? raw : null;
  const setId = parseSet(params);
  const from = params.get('from') === 'archive' ? 'archive' : null;
  const resourceId = from ? null : parseResource(params);
  const blank = { projectId: null, group: null, setId: null, from: null, resourceId: null, viewId: null };
  if (path === '/resources') return { view: 'resources', ...blank };
  if (path === '/resigned') return { view: 'resigned', ...blank };
  if (path === '/holidays') return { view: 'holidays', ...blank };
  if (path === '/departments') return { view: 'departments', ...blank };
  if (path === '/job-titles') return { view: 'job-titles', ...blank };
  if (path === '/companies') return { view: 'companies', ...blank };
  if (path === '/labels') return { view: 'labels', ...blank };
  if (path === '/archive') return { view: 'archive', ...blank };
  const viewMatch = /^\/views\/(\d+)$/.exec(path);
  if (viewMatch) return { view: 'view-edit', ...blank, viewId: Number(viewMatch[1]) };
  const match = /^\/projects\/(\d+)$/.exec(path);
  if (match) {
    return {
      view: from ? 'archive' : 'projects',
      projectId: Number(match[1]),
      group: resourceId ? null : group,
      setId: resourceId ? null : setId,
      from,
      resourceId,
    };
  }
  return { view: 'projects', projectId: null, group: resourceId ? null : group, setId: resourceId ? null : setId, from: null, resourceId };
}

function pathFor(route) {
  if (route.view === 'resources') return '/resources';
  if (route.view === 'resigned') return '/resigned';
  if (route.view === 'holidays') return '/holidays';
  if (route.view === 'departments') return '/departments';
  if (route.view === 'job-titles') return '/job-titles';
  if (route.view === 'companies') return '/companies';
  if (route.view === 'labels') return '/labels';
  if (route.view === 'view-edit') return `/views/${route.viewId}`;
  if (route.projectId) {
    const query = route.from === 'archive' ? '?from=archive' : (resourceQuery(route.resourceId) || projectsSearch(route.group, route.setId));
    return `/projects/${route.projectId}${query}`;
  }
  if (route.view === 'archive') return '/archive';
  if (route.resourceId) return `/${resourceQuery(route.resourceId)}`;
  return projectsPath(route.group, route.setId);
}

function currentLocation() {
  return window.location.pathname + window.location.search;
}

function canView(session) {
  return session.roles.includes('user') || session.roles.includes('admin');
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState(null);
  const [session, setSession] = useState(null);
  const [route, setRoute] = useState(() => parseRoute());
  const [groups, setGroups] = useState([]);
  const [viewSets, setViewSets] = useState([]);
  const [catalogReady, setCatalogReady] = useState(false);
  const routeRef = useRef(route);
  const leaveGuardRef = useRef(null);
  routeRef.current = route;

  const registerLeaveGuard = useCallback((guard) => {
    leaveGuardRef.current = guard;
    return () => {
      if (leaveGuardRef.current === guard) leaveGuardRef.current = null;
    };
  }, []);

  function allowLeave() {
    const guard = leaveGuardRef.current;
    if (!guard?.isDirty?.()) return Promise.resolve(true);
    return Promise.resolve(guard.confirm());
  }

  const reloadGroups = useCallback(async () => {
    const [viewRows, setRows] = await Promise.all([listProjectGroups(), listViewSets()]);
    setGroups(viewRows);
    setViewSets(setRows);
  }, []);

  useEffect(() => {
    let active = true;
    initKeycloak()
      .then(() => {
        if (!active) return;
        const next = sessionFromToken();
        setSession(next);
        const path = next ? pathFor(parseRoute()) : '/';
        if (currentLocation() !== path) window.history.replaceState({}, '', path);
        setRoute(parseRoute());
        setReady(true);
      })
      .catch((error) => {
        if (!active) return;
        setInitError(error?.message || 'Could not reach Keycloak.');
        if (window.location.pathname !== '/') window.history.replaceState({}, '', '/');
        setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    function onPop() {
      const destination = parseRoute();
      const guard = leaveGuardRef.current;
      if (!guard?.isDirty?.()) {
        setRoute(destination);
        return;
      }
      window.history.pushState(null, '', pathFor(routeRef.current));
      Promise.resolve(guard.confirm()).then((ok) => {
        if (!ok) return;
        window.history.pushState(null, '', pathFor(destination));
        setRoute(destination);
      });
    }
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (!session || route.view !== 'view-edit' || session.roles.includes('admin')) return;
    const path = route.viewId ? projectsPath(route.viewId, null) : '/';
    if (currentLocation() === path) return;
    window.history.replaceState(null, '', path);
    setRoute(parseRoute());
  }, [session, route.view, route.viewId]);

  useEffect(() => {
    if (!session || !canView(session)) return;
    let active = true;
    setCatalogReady(false);
    Promise.all([listProjectGroups(), listViewSets()])
      .then(([viewRows, setRows]) => {
        if (!active) return;
        setGroups(viewRows);
        setViewSets(setRows);
      })
      .catch(() => {
        if (!active) return;
        setGroups([]);
        setViewSets([]);
      })
      .finally(() => {
        if (active) setCatalogReady(true);
      });
    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (!catalogReady || !session || route.view !== 'projects' || route.projectId || route.resourceId) return;
    if (viewSets.length === 0) {
      if (!route.setId || route.setId === 'all') return;
      const path = projectsPath(route.group, null);
      if (currentLocation() === path) return;
      window.history.replaceState(null, '', path);
      setRoute(parseRoute());
      return;
    }
    const known = route.setId === 'all' || viewSets.some((item) => String(item.id) === route.setId);
    const selectedView = route.group && /^\d+$/.test(route.group)
      ? groups.find((item) => String(item.id) === route.group)
      : null;
    let nextSet = route.setId;
    if (!known) {
      if (selectedView && selectedView.view_set_id != null) nextSet = String(selectedView.view_set_id);
      else nextSet = 'all';
    }
    let nextGroup = route.group;
    if (selectedView && nextSet !== 'all') {
      const owner = selectedView.view_set_id == null ? 'all' : String(selectedView.view_set_id);
      if (owner !== nextSet) nextGroup = null;
    }
    if (nextSet && nextSet !== 'all') {
      const inSet = nextGroup && groups.some((item) => (
        String(item.id) === String(nextGroup) && String(item.view_set_id) === String(nextSet)
      ));
      if (!inSet) nextGroup = firstViewInSet(groups, nextSet);
    }
    const path = projectsPath(nextGroup, nextSet);
    if (currentLocation() === path) return;
    window.history.replaceState(null, '', path);
    setRoute(parseRoute());
  }, [catalogReady, session, route, groups, viewSets]);

  async function go(path) {
    if (currentLocation() === path) {
      setRoute(parseRoute());
      return;
    }
    if (!(await allowLeave())) return;
    window.history.pushState(null, '', path);
    setRoute(parseRoute());
  }

  function navigate(view) {
    if (view === 'resources') go('/resources');
    else if (view === 'resigned') go('/resigned');
    else if (view === 'holidays') go('/holidays');
    else if (view === 'departments') go('/departments');
    else if (view === 'job-titles') go('/job-titles');
    else if (view === 'companies') go('/companies');
    else if (view === 'labels') go('/labels');
    else if (view === 'archive') go('/archive');
    else go('/');
  }

  if (!ready) {
    return (
      <main className="login-screen">
        <p className="muted">Checking your session…</p>
      </main>
    );
  }

  if (!session) return <LoginPage initError={initError} />;
  if (!canView(session)) return <NoAccessPage session={session} />;

  const canEdit = session.roles.includes('admin');
  return (
    <AppShell
      session={session}
      view={route.from === 'archive' ? 'archive' : (route.projectId || route.view === 'view-edit' ? 'projects' : route.view)}
      onNavigate={navigate}
      canEdit={canEdit}
      viewSets={viewSets}
      groups={groups}
      setId={route.setId}
      onSelectSet={(value) => go(projectsPath(firstViewInSet(groups, value), value))}
      onGroupsChanged={reloadGroups}
    >
      {route.view === 'resources' ? (
        <ResourcesPage key="resources" canEdit={canEdit} onOpenProjects={(id) => go(`/?resource=${id}`)} />
      ) : route.view === 'resigned' ? (
        <ResourcesPage key="resigned" resignedOnly canEdit={canEdit} onOpenProjects={(id) => go(`/?resource=${id}`)} />
      ) : route.view === 'holidays' ? (
        <UpcomingTimeOffPage canEdit={canEdit} />
      ) : route.view === 'departments' ? (
        <DepartmentsPage canEdit={canEdit} />
      ) : route.view === 'job-titles' ? (
        <JobTitlesPage canEdit={canEdit} />
      ) : route.view === 'companies' ? (
        <CompaniesPage canEdit={canEdit} />
      ) : route.view === 'labels' ? (
        <LabelsPage canEdit={canEdit} />
      ) : route.projectId ? (
        <ProjectPage
          key={route.projectId}
          projectId={route.projectId}
          canEdit={canEdit}
          registerLeaveGuard={registerLeaveGuard}
          backLabel={route.from === 'archive' ? 'Archive' : 'Projects'}
          onClose={() => go(route.from === 'archive' ? '/archive' : (route.resourceId ? `/?resource=${route.resourceId}` : projectsPath(route.group, route.setId)))}
          onOpenProject={(id) => {
            const query = route.from === 'archive'
              ? '?from=archive'
              : (route.resourceId ? resourceQuery(route.resourceId) : projectsSearch(route.group, route.setId));
            go(`/projects/${id}${query}`);
          }}
          onOpenProjects={(id) => go(`/?resource=${id}`)}
        />
      ) : route.view === 'archive' ? (
        <ArchivePage canEdit={canEdit} onOpenProject={(id) => go(`/projects/${id}?from=archive`)} />
      ) : route.view === 'view-edit' ? (
        canEdit ? (
          <EditViewPage
            key={route.viewId}
            viewId={route.viewId}
            onGroupsChanged={reloadGroups}
            onClose={(viewSetId) => go(projectsPath(route.viewId, viewSetId == null ? 'all' : viewSetId))}
            onDeleted={(viewSetId) => go(projectsPath(null, viewSetId == null ? 'all' : viewSetId))}
          />
        ) : (
          <p className="muted">Loading…</p>
        )
      ) : (
        <ProjectsPage
          canEdit={canEdit}
          group={route.group}
          groups={groups}
          setId={route.setId}
          viewSets={viewSets}
          onGroupsChanged={reloadGroups}
          onSelectGroup={(value, viewSetId) => {
            const nextSet = viewSetId === undefined
              ? route.setId
              : (viewSetId == null ? 'all' : viewSetId);
            go(projectsPath(value, nextSet));
          }}
          onEditView={(id) => go(`/views/${id}`)}
          resourceId={route.resourceId}
          onClearResource={() => go('/')}
          onOpenProject={(id) => go(`/projects/${id}${route.resourceId ? resourceQuery(route.resourceId) : projectsSearch(route.group, route.setId)}`)}
        />
      )}
    </AppShell>
  );
}
