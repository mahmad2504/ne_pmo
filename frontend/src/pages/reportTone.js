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
  if (project?.report_cadence_days == null) return '';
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
  if (!project?.reports_with_pmo || project.report_cadence_days == null) return '';
  const reportDate = reportDay(project.latest_report_at);
  if (!reportDate) return 'late';
  const today = localToday();
  if (reportDate === today) return 'today';
  const days = calendarDaysBetween(reportDate, today);
  if (days >= project.report_cadence_days + 3) return 'overdue';
  if (days >= project.report_cadence_days) return 'late';
  return 'current';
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
