import { useEffect, useState } from 'react';
import { getProject, listProjects, unarchiveProject } from '../api.js';
import ProjectUsersDialog, { UsersButton } from './ProjectUsersDialog.jsx';
import { reportToneClass } from './reportTone.js';

export default function ArchivePage({ canEdit, onOpenProject }) {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [usersProject, setUsersProject] = useState(null);

  async function refresh(query = q) {
    setLoading(true);
    setError('');
    try {
      setRows(await listProjects(query.trim(), { archived: true }));
    } catch (err) {
      setError(err.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh('');
  }, []);

  async function restore(project) {
    setError('');
    try {
      await unarchiveProject(project.id);
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openUsers(row) {
    setError('');
    try {
      setUsersProject(await getProject(row.id));
    } catch (err) {
      setError(err.message);
    }
  }

  const projects = rows.filter((row) => !row.parent_id);

  return (
    <>
      <header className="main-header">
        <div>
          <h1>Archive</h1>
          <p className="subtitle">Completed projects moved off the projects list.</p>
        </div>
      </header>
      {error ? <p className="banner" role="alert">{error}</p> : null}
      <div className="toolbar">
        <label className="search-field">
          <span className="sr-only">Search archived projects</span>
          <input
            value={q}
            placeholder="Search by name or description"
            onChange={(event) => {
              const value = event.target.value;
              setQ(value);
              refresh(value);
            }}
          />
        </label>
      </div>
      {loading ? <p className="muted">Loading…</p> : projects.length === 0 ? (
        <p className="empty">{q.trim() ? 'No archived projects match.' : 'Archive a completed project and it will show up here.'}</p>
      ) : (
        <table className="data">
          <thead>
            <tr>
              <th>Name</th>
              <th>Sub-activities</th>
              <th>People</th>
              {canEdit ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {projects.map((row) => (
              <tr key={row.id}>
                <td>
                  <button type="button" className={`link ${reportToneClass(row)}`} onClick={() => onOpenProject(row.id)}>
                    {row.name}
                  </button>
                </td>
                <td>
                  {row.sub_activity_count > 0 ? (
                    row.sub_activity_count === 1 ? '1 sub-activity' : `${row.sub_activity_count} sub-activities`
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td>
                  <UsersButton count={row.resource_count} onClick={() => openUsers(row)} />
                </td>
                {canEdit ? (
                  <td className="row-actions">
                    {row.parent_id ? null : (
                      <button type="button" className="btn btn--secondary btn--sm" onClick={() => restore(row)}>Restore</button>
                    )}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {usersProject ? (
        <ProjectUsersDialog
          project={usersProject}
          canEdit={false}
          onClose={() => setUsersProject(null)}
        />
      ) : null}
    </>
  );
}
