import { authHeader } from './keycloak.js';

function filenameFrom(response, fallback) {
  const header = response.headers.get('Content-Disposition') || '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      return fallback;
    }
  }
  const quoted = /filename="([^"]+)"/.exec(header);
  if (quoted) return quoted[1];
  return fallback;
}

function messageFrom(payload) {
  const detail = payload?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item.msg === 'string') {
          return item.msg.replace(/^Value error,\s*/i, '');
        }
        return '';
      })
      .filter(Boolean);
    if (parts.length) return parts.join(' ');
  }
  return '';
}

async function api(path, options = {}) {
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {
    ...(options.body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    ...(await authHeader()),
    ...options.headers,
  };
  const response = await fetch(path, { ...options, headers, cache: 'no-store' });
  if (options.responseType === 'blob' || options.responseType === 'file') {
    if (!response.ok) {
      const text = await response.text();
      let payload = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          payload = null;
        }
      }
      throw new Error(messageFrom(payload) || `Request failed (${response.status})`);
    }
    const blob = await response.blob();
    if (options.responseType === 'file') {
      return {
        blob,
        filename: filenameFrom(response, options.fallbackName || 'download'),
        remotePath: response.headers.get('X-Backup-Path') || '',
        remoteError: response.headers.get('X-Backup-Error') || '',
      };
    }
    return blob;
  }
  if (response.status === 204) return null;
  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    throw new Error(messageFrom(payload) || `Request failed (${response.status})`);
  }
  return payload;
}

export const listDepartments = () => api('/api/departments');
export const createDepartment = (body) => api('/api/departments', { method: 'POST', body: JSON.stringify(body) });
export const updateDepartment = (id, body) => api(`/api/departments/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteDepartment = (id) => api(`/api/departments/${id}`, { method: 'DELETE' });

export const listCompanies = () => api('/api/companies');
export const createCompany = (body) => api('/api/companies', { method: 'POST', body: JSON.stringify(body) });
export const updateCompany = (id, body) => api(`/api/companies/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteCompany = (id) => api(`/api/companies/${id}`, { method: 'DELETE' });

export const listDesignations = () => api('/api/designations');
export const createDesignation = (body) => api('/api/designations', { method: 'POST', body: JSON.stringify(body) });
export const updateDesignation = (id, body) => api(`/api/designations/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteDesignation = (id) => api(`/api/designations/${id}`, { method: 'DELETE' });

export const listResources = (params = {}) => {
  const query = new URLSearchParams();
  if (params.q) query.set('q', params.q);
  if (params.department_id) query.set('department_id', String(params.department_id));
  if (params.location) query.set('location', params.location);
  if (params.company_id) query.set('company_id', String(params.company_id));
  if (params.resigned_only) query.set('resigned_only', 'true');
  if (params.project_count) query.set('project_count', params.project_count);
  const suffix = query.toString();
  return api(`/api/resources${suffix ? `?${suffix}` : ''}`);
};
export const getResource = (id) => api(`/api/resources/${id}`);
export const createResource = (body) => api('/api/resources', { method: 'POST', body: JSON.stringify(body) });
export const updateResource = (id, body) => api(`/api/resources/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteResource = (id) => api(`/api/resources/${id}`, { method: 'DELETE' });
export const listTimeOff = (resourceId) => api(`/api/resources/${resourceId}/time-off`);
export const createTimeOff = (resourceId, body) => api(`/api/resources/${resourceId}/time-off`, { method: 'POST', body: JSON.stringify(body) });
export const updateTimeOff = (resourceId, entryId, body) => api(`/api/resources/${resourceId}/time-off/${entryId}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteTimeOff = (resourceId, entryId) => api(`/api/resources/${resourceId}/time-off/${entryId}`, { method: 'DELETE' });
export const listUpcomingTimeOff = ({ all = false } = {}) => api(`/api/time-off/upcoming${all ? '?all=true' : ''}`);

export const listProjects = (q, params = {}) => {
  const query = new URLSearchParams();
  if (q) query.set('q', q);
  if (params.groupId) query.set('group_id', String(params.groupId));
  if (params.ungrouped) query.set('ungrouped', 'true');
  if (params.archived) query.set('archived', 'true');
  if (params.tagId) query.set('tag_id', String(params.tagId));
  if (params.resourceId) query.set('resource_id', String(params.resourceId));
  if (params.viewSetId) query.set('view_set_id', String(params.viewSetId));
  const suffix = query.toString();
  return api(`/api/projects${suffix ? `?${suffix}` : ''}`);
};
export const getProject = (id) => api(`/api/projects/${id}`);
export const createProject = (body) => api('/api/projects', { method: 'POST', body: JSON.stringify(body) });
export const createSubProject = (projectId, body) => api(`/api/projects/${projectId}/sub-projects`, { method: 'POST', body: JSON.stringify(body) });
export const updateProject = (id, body) => api(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const archiveProject = (id) => api(`/api/projects/${id}/archive`, { method: 'POST' });
export const unarchiveProject = (id) => api(`/api/projects/${id}/unarchive`, { method: 'POST' });
export const deleteProject = (id) => api(`/api/projects/${id}`, { method: 'DELETE' });
export const setProjectGroups = (id, groupIds) => api(`/api/projects/${id}/groups`, { method: 'PUT', body: JSON.stringify({ group_ids: groupIds }) });
export const moveProjectGroup = (id, body) => api(`/api/projects/${id}/groups/move`, { method: 'POST', body: JSON.stringify(body) });
export const setProjectSection = (projectId, groupId, sectionId) => api(
  `/api/projects/${projectId}/groups/${groupId}`,
  { method: 'PATCH', body: JSON.stringify({ section_id: sectionId }) },
);

export const listViewSets = () => api('/api/view-sets');
export const createViewSet = (body) => api('/api/view-sets', { method: 'POST', body: JSON.stringify(body) });
export const updateViewSet = (id, body) => api(`/api/view-sets/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteViewSet = (id) => api(`/api/view-sets/${id}`, { method: 'DELETE' });
export const listProjectGroups = () => api('/api/project-groups');
export const createProjectGroup = (body) => api('/api/project-groups', { method: 'POST', body: JSON.stringify(body) });
export const updateProjectGroup = (id, body) => api(`/api/project-groups/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteProjectGroup = (id) => api(`/api/project-groups/${id}`, { method: 'DELETE' });
export const listProjectSections = (groupId) => api(`/api/project-groups/${groupId}/sections`);
export const createProjectSection = (groupId, body) => api(`/api/project-groups/${groupId}/sections`, { method: 'POST', body: JSON.stringify(body) });
export const updateProjectSection = (groupId, sectionId, body) => api(`/api/project-groups/${groupId}/sections/${sectionId}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteProjectSection = (groupId, sectionId) => api(`/api/project-groups/${groupId}/sections/${sectionId}`, { method: 'DELETE' });
export const moveProjectSection = (groupId, sectionId, direction) => api(
  `/api/project-groups/${groupId}/sections/${sectionId}/move`,
  { method: 'POST', body: JSON.stringify({ direction }) },
);
export const listAllSections = () => api('/api/project-sections');
export const createAllSection = (body) => api('/api/project-sections', { method: 'POST', body: JSON.stringify(body) });
export const updateAllSection = (id, body) => api(`/api/project-sections/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteAllSection = (id) => api(`/api/project-sections/${id}`, { method: 'DELETE' });
export const moveAllSection = (id, direction) => api(
  `/api/project-sections/${id}/move`,
  { method: 'POST', body: JSON.stringify({ direction }) },
);
export const setAllSection = (projectId, sectionId) => api(
  `/api/projects/${projectId}/section`,
  { method: 'PATCH', body: JSON.stringify({ section_id: sectionId }) },
);
export const assignResource = (projectId, body) => api(`/api/projects/${projectId}/resources`, { method: 'POST', body: JSON.stringify(body) });
export const updateAssignment = (projectId, resourceId, body) => api(`/api/projects/${projectId}/resources/${resourceId}`, { method: 'PATCH', body: JSON.stringify(body) });
export const removeAssignment = (projectId, resourceId) => api(`/api/projects/${projectId}/resources/${resourceId}`, { method: 'DELETE' });
export const moveAssignment = (projectId, resourceId, body) => api(`/api/projects/${projectId}/resources/${resourceId}/move`, { method: 'POST', body: JSON.stringify(body) });
export const updateContribution = (projectId, contributionId, body) => api(`/api/projects/${projectId}/contributions/${contributionId}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteContribution = (projectId, contributionId) => api(`/api/projects/${projectId}/contributions/${contributionId}`, { method: 'DELETE' });
export const listStatusReports = (projectId, { limit, offset } = {}) => {
  const query = new URLSearchParams();
  if (limit) query.set('limit', String(limit));
  if (offset) query.set('offset', String(offset));
  const suffix = query.toString();
  return api(`/api/projects/${projectId}/status-reports${suffix ? `?${suffix}` : ''}`);
};
export const createStatusReport = (projectId, body) => api(`/api/projects/${projectId}/status-reports`, { method: 'POST', body: JSON.stringify(body) });
export const updateStatusReport = (projectId, reportId, body) => api(`/api/projects/${projectId}/status-reports/${reportId}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteStatusReport = (projectId, reportId) => api(`/api/projects/${projectId}/status-reports/${reportId}`, { method: 'DELETE' });
export const uploadStatusReportImage = (projectId, reportId, file) => {
  const form = new FormData();
  form.append('file', file);
  return api(`/api/projects/${projectId}/status-reports/${reportId}/images`, { method: 'POST', body: form });
};
export const fetchStatusReportImage = (projectId, reportId, imageId) => api(
  `/api/projects/${projectId}/status-reports/${reportId}/images/${imageId}`,
  { responseType: 'blob' },
);
export const deleteStatusReportImage = (projectId, reportId, imageId) => api(
  `/api/projects/${projectId}/status-reports/${reportId}/images/${imageId}`,
  { method: 'DELETE' },
);
export const uploadStatusReportPdf = (projectId, reportId, file) => {
  const form = new FormData();
  form.append('file', file);
  return api(`/api/projects/${projectId}/status-reports/${reportId}/pdfs`, { method: 'POST', body: form });
};
export const fetchStatusReportPdf = (projectId, reportId, pdfId) => api(
  `/api/projects/${projectId}/status-reports/${reportId}/pdfs/${pdfId}`,
  { responseType: 'blob' },
);
export const deleteStatusReportPdf = (projectId, reportId, pdfId) => api(
  `/api/projects/${projectId}/status-reports/${reportId}/pdfs/${pdfId}`,
  { method: 'DELETE' },
);
export const listNotes = (projectId, { limit, offset } = {}) => {
  const query = new URLSearchParams();
  if (limit) query.set('limit', String(limit));
  if (offset) query.set('offset', String(offset));
  const suffix = query.toString();
  return api(`/api/projects/${projectId}/notes${suffix ? `?${suffix}` : ''}`);
};
export const createNote = (projectId, body) => api(`/api/projects/${projectId}/notes`, { method: 'POST', body: JSON.stringify(body) });
export const updateNote = (projectId, noteId, body) => api(`/api/projects/${projectId}/notes/${noteId}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteNote = (projectId, noteId) => api(`/api/projects/${projectId}/notes/${noteId}`, { method: 'DELETE' });
export const listMilestones = (projectId) => api(`/api/projects/${projectId}/milestones`);
export const createMilestone = (projectId, body) => api(`/api/projects/${projectId}/milestones`, { method: 'POST', body: JSON.stringify(body) });
export const updateMilestone = (projectId, milestoneId, body) => api(`/api/projects/${projectId}/milestones/${milestoneId}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteMilestone = (projectId, milestoneId) => api(`/api/projects/${projectId}/milestones/${milestoneId}`, { method: 'DELETE' });

export const listTags = () => api('/api/tags');
export const createTag = (body) => api('/api/tags', { method: 'POST', body: JSON.stringify(body) });
export const updateTag = (id, body) => api(`/api/tags/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const deleteTag = (id) => api(`/api/tags/${id}`, { method: 'DELETE' });

export const listProjectRoles = () => api('/api/project-roles');
export const listLocations = () => api('/api/locations');
export const listLifecycle = () => api('/api/lifecycle');
export const portfolioReport = (asOf) => api(
  asOf ? `/api/portfolio-report?as_of=${encodeURIComponent(asOf)}` : '/api/portfolio-report',
);
export const backupProgress = () => api('/api/backup/progress');

export async function downloadBackup() {
  const { blob, filename, remotePath, remoteError } = await api('/api/backup', {
    responseType: 'file',
    fallbackName: 'ne-pmo-data.tar.gz',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return { remotePath, remoteError };
}

export function importBackup(file) {
  const form = new FormData();
  form.append('file', file);
  return api('/api/backup', { method: 'POST', body: form });
}

export const listRemoteBackups = () => api('/api/backup/remote');

export function importRemoteBackup(name) {
  return api('/api/backup/remote', { method: 'POST', body: JSON.stringify({ name }) });
}

export const resourceReport = ({ resigned = false } = {}) => {
  const query = new URLSearchParams();
  if (resigned) query.set('resigned', 'true');
  const suffix = query.toString();
  return api(`/api/resource-report${suffix ? `?${suffix}` : ''}`);
};
