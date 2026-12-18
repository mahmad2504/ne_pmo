function reportDay(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

function localToday() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function calendarDaysBetween(earlierDay, laterDay) {
  const earlier = Date.parse(`${earlierDay}T00:00:00Z`);
  const later = Date.parse(`${laterDay}T00:00:00Z`);
  return Math.round((later - earlier) / 86400000);
}

export function reportToneClass(project) {
  if (project?.archived || project?.status === 'assessment' || project?.report_cadence_days == null) return '';
  const reportDate = reportDay(project.latest_report_at);
  if (!reportDate) return 'report-tone report-tone--delay';
  const today = localToday();
  if (reportDate === today) return 'report-tone report-tone--today';
  if (calendarDaysBetween(reportDate, today) >= project.report_cadence_days) {
    return 'report-tone report-tone--delay';
  }
  return 'report-tone report-tone--current';
}

export function pmoReportStatus(project) {
  if (project?.archived || project?.status === 'assessment' || !project?.reports_with_pmo || project.report_cadence_days == null) return '';
  const reportDate = reportDay(project.latest_report_at);
  if (!reportDate) return 'late';
  const today = localToday();
  if (reportDate === today) return 'today';
  const days = calendarDaysBetween(reportDate, today);
  if (days >= project.report_cadence_days + 3) return 'overdue';
  if (days >= project.report_cadence_days) return 'late';
  return 'current';
}

export function currentReportLink(project) {
  const status = pmoReportStatus(project);
  if (status !== 'current' && status !== 'today') return null;
  return {
    status,
    title: status === 'today' ? 'Status reported today' : 'Status report is current',
  };
}

function isNewerReport(candidate, current) {
  const candidateAt = String(candidate?.created_at || '');
  const currentAt = String(current?.created_at || '');
  if (candidateAt !== currentAt) return candidateAt > currentAt;
  return (candidate?.id || 0) > (current?.id || 0);
}

export function currentScopeReports(project, items) {
  const newest = new Map();
  for (const item of items || []) {
    if (!item) continue;
    const key = item.sub_project_id == null ? 'whole' : String(item.sub_project_id);
    const previous = newest.get(key);
    if (!previous || isNewerReport(item, previous)) newest.set(key, item);
  }
  const current = [];
  for (const report of newest.values()) {
    const status = pmoReportStatus({ ...project, latest_report_at: report.created_at });
    if (status === 'current' || status === 'today') current.push(report);
  }
  current.sort((left, right) => {
    const leftWhole = left.sub_project_id == null ? 0 : 1;
    const rightWhole = right.sub_project_id == null ? 0 : 1;
    if (leftWhole !== rightWhole) return leftWhole - rightWhole;
    const name = String(left.sub_project_name || '').localeCompare(
      String(right.sub_project_name || ''),
      undefined,
      { sensitivity: 'base' },
    );
    if (name) return name;
    return (left.id || 0) - (right.id || 0);
  });
  return current;
}

export function isDelayedReport(project) {
  const status = pmoReportStatus(project);
  return status === 'late' || status === 'overdue';
}

export function reportDelayLabel(project) {
  const status = pmoReportStatus(project);
  if (status !== 'late' && status !== 'overdue') return null;
  const reportDate = reportDay(project.latest_report_at);
  if (!reportDate) return { status, text: 'Late', title: 'No status report yet' };
  const days = calendarDaysBetween(reportDate, localToday());
  const ago = days === 1 ? 'Last report 1 day ago' : `Last report ${days} days ago`;
  return { status, text: status === 'overdue' ? 'Overdue' : 'Late', title: ago };
}
