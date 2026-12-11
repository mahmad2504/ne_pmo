const DISCLAIMER = 'Disclaimer. This report was produced by AI-assisted software and may contain errors. Please report any discrepancy you find.';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TONES = ['sw', 'dv', 'ai', 'na'];

const INDEX_STYLE = `
    :root {
      --ink: #1c2430;
      --muted: #5c6570;
      --rule: #d8dde3;
      --paper: #ffffff;
      --wash: #f4f6f8;
      --navy: #16324f;
      --navy-2: #1e4a73;
      --gold: #c9a227;
      --sw: #0f766e;
      --dv: #4338ca;
      --ai: #0369a1;
      --na: #15803d;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: var(--ink);
      background: #e8ecef;
      font: 15px/1.55 "Calibri", "Segoe UI", Arial, sans-serif;
    }
    a { color: var(--navy-2); }
    .page {
      max-width: 1080px;
      margin: 28px auto 48px;
      background: var(--paper);
      border: 1px solid var(--rule);
    }
    header.mast {
      background: linear-gradient(120deg, #0f2740 0%, #1e4a73 58%, #0f766e 100%);
      color: #fff;
      padding: 32px 40px 28px;
      border-bottom: 5px solid var(--gold);
    }
    .eyebrow {
      margin: 0;
      font-size: 12px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      opacity: 0.78;
    }
    header.mast h1 {
      margin: 8px 0 8px;
      font-size: 32px;
      font-weight: 600;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    header.mast .sub { margin: 0; font-size: 15.5px; line-height: 1.45; opacity: 0.92; }
    .body { padding: 22px 40px 40px; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 12px;
      margin: 0 0 8px;
    }
    .kpi {
      border: 1px solid var(--rule);
      border-left: 6px solid var(--navy);
      padding: 6px 14px 7px;
      background: #eef4fb;
    }
    .kpi.teal { border-left-color: var(--sw); background: #f0fdfa; }
    .kpi b {
      display: block;
      font-size: 30px;
      font-weight: 700;
      color: var(--navy);
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .kpi.teal b { color: var(--sw); }
    .kpi span {
      display: block;
      margin-top: 2px;
      color: var(--muted);
      font-size: 16px;
      font-weight: 600;
      line-height: 1.2;
    }
    h2 {
      margin: 28px 0 12px;
      padding: 8px 0 8px 12px;
      border-left: 5px solid var(--navy-2);
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.01em;
      color: var(--navy-2);
    }
    table { width: 100%; border-collapse: collapse; font-size: 14.5px; }
    th, td {
      padding: 10px 12px;
      border-bottom: 1px solid var(--rule);
      text-align: left;
      vertical-align: top;
    }
    th {
      font-size: 12px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--muted);
      font-weight: 600;
      background: var(--wash);
    }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    tr.total td { font-weight: 700; background: #f7fafc; }
    .notes { color: var(--muted); font-size: 13.5px; }
    .dist-row { display: flex; align-items: center; gap: 12px; }
    .bar {
      flex: 1;
      min-width: 72px;
      height: 8px;
      background: var(--wash);
      border-radius: 99px;
      overflow: hidden;
    }
    .bar > span { display: block; height: 100%; background: var(--navy-2); }
    .pct {
      min-width: 3.4em;
      color: var(--muted);
      font-size: 13px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    p.section-note {
      margin: 8px 0 0;
      color: var(--muted);
      font-size: 12px;
      line-height: 1.45;
    }
    p.disclaimer {
      margin: 28px 0 0;
      padding-top: 14px;
      border-top: 1px solid var(--rule);
      color: var(--muted);
      font-size: 12px;
      line-height: 1.45;
    }
    .tag {
      display: inline-block;
      padding: 2px 8px;
      font-size: 12px;
      font-weight: 600;
      color: #fff;
    }
    .tag.sw { background: var(--sw); }
    .tag.dv { background: var(--dv); }
    .tag.ai { background: var(--ai); }
    .tag.na { background: var(--na); }
    .tag a { color: #fff; text-decoration: none; }
    @media (max-width: 860px) {
      .page { margin: 0; border: 0; }
      header.mast, .body { padding-left: 18px; padding-right: 18px; }
      header.mast h1 { font-size: 26px; }
      .kpis { grid-template-columns: 1fr 1fr; }
      th, td { padding: 8px 6px; }
      .bar { min-width: 40px; }
      .dist-row { gap: 8px; }
    }
    @media print {
      body { background: #fff; }
      .page { margin: 0; border: 0; max-width: none; }
      a { text-decoration: none; }
      header.mast, th, .kpi, .tag, .bar, .bar > span { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    }
`;

const BRIEF_STYLE = `
    :root {
      --ink: #1c2430;
      --muted: #5c6570;
      --rule: #d8dde3;
      --paper: #ffffff;
      --wash: #f4f6f8;
      --navy: #16324f;
      --navy-2: #1e4a73;
      --gold: #c9a227;
      --sw: #0f766e;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: var(--ink);
      background: #e8ecef;
      font: 15px/1.55 "Calibri", "Segoe UI", Arial, sans-serif;
    }
    a { color: var(--navy-2); }
    .page {
      max-width: 1080px;
      margin: 28px auto 48px;
      background: var(--paper);
      border: 1px solid var(--rule);
    }
    .page > header {
      position: relative;
      background: linear-gradient(120deg, #0f2740 0%, #1e4a73 58%, #0f766e 100%);
      color: #fff;
      padding: 28px 36px 24px;
      border-bottom: 5px solid var(--gold);
    }
    .page > header p {
      margin: 0;
      font-size: 12px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      opacity: 0.78;
    }
    .page > header h1 {
      margin: 8px 0 6px;
      font-size: 26px;
      font-weight: 600;
      letter-spacing: -0.02em;
    }
    .page > header .sub {
      margin: 0;
      font-size: 14.5px;
      line-height: 1.45;
      opacity: 0.9;
      text-transform: none;
      letter-spacing: 0;
    }
    button.print {
      position: absolute;
      top: 22px;
      right: 28px;
      background: transparent;
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.55);
      padding: 6px 12px;
      cursor: pointer;
      font: inherit;
    }
    .body { padding: 28px 36px 40px; }
    .kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 0 0 18px; }
    .kpi { border: 1px solid var(--rule); border-left: 6px solid var(--navy); padding: 14px 16px; background: #eef4fb; }
    .kpi.teal { border-left-color: var(--sw); background: #f0fdfa; }
    .kpi b { display: block; font-size: 28px; font-weight: 600; color: var(--navy); line-height: 1.1; font-variant-numeric: tabular-nums; }
    .kpi.teal b { color: var(--sw); }
    .kpi span { display: block; margin-top: 4px; color: var(--muted); font-size: 13px; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th, td { border-bottom: 1px solid var(--rule); padding: 9px 10px; text-align: left; vertical-align: top; }
    th {
      background: var(--navy);
      color: #fff;
      font-weight: 600;
      font-size: 12px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      border-bottom: 0;
    }
    table.roster { border-top: 4px solid var(--navy); }
    td.util, th.util { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    td.mail { word-break: break-all; }
    .role, .muted { color: var(--muted); }
    .projects { display: flex; flex-direction: column; gap: 2px; }
    p.section-note { margin: 8px 0 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
    p.disclaimer { margin: 18px 0 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
    @media (max-width: 860px) {
      .page { margin: 0; border: 0; }
      .page > header, .body { padding-left: 18px; padding-right: 18px; }
      .kpis { grid-template-columns: 1fr 1fr; }
      button.print { position: static; display: inline-block; margin-bottom: 12px; }
    }
    @media print {
      body { background: #fff; }
      .page { margin: 0; border: 0; max-width: none; }
      button.print { display: none; }
      .page > header, th, .kpi { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      a { text-decoration: none; }
    }
`;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isoWeek(date) {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const year = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { week, year };
}

function formatReportStamp(when = new Date()) {
  const hours = String(when.getHours()).padStart(2, '0');
  const minutes = String(when.getMinutes()).padStart(2, '0');
  const week = isoWeek(when);
  const weekLabel = week.year === when.getFullYear() ? `Week ${week.week}` : `Week ${week.week} of ${week.year}`;
  return `${when.getDate()} ${MONTHS[when.getMonth()]} ${when.getFullYear()}, ${hours}:${minutes}. ${weekLabel}`;
}

function formatIndexStamp(when = new Date()) {
  const week = isoWeek(when);
  const weekLabel = week.year === when.getFullYear() ? `Week ${week.week}` : `Week ${week.week} of ${week.year}`;
  return `${weekLabel} · ${when.getDate()} ${MONTHS[when.getMonth()]} ${when.getFullYear()}`;
}

function shareWidth(count, total) {
  const pct = total ? (Number(count) / total) * 100 : 0;
  return `${pct.toFixed(1)}%`;
}

function distributionCell(count, total) {
  const width = shareWidth(count, total);
  return `<td class="dist"><div class="dist-row"><span class="bar"><span style="width:${width}"></span></span><span class="pct">${width}</span></div></td>`;
}

function peopleOf(departments) {
  return (departments || []).flatMap((department) => department.people || []);
}

function projectIds(people) {
  const ids = new Set();
  for (const person of people || []) {
    for (const item of person.assignments || []) ids.add(item.project_id);
  }
  return ids;
}

function unassignedCount(people) {
  return (people || []).filter((person) => !(person.assignments || []).length).length;
}

function locationRows(people) {
  const counts = new Map();
  for (const person of people || []) {
    const key = person.location || '';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => ({ label: key || 'No location', count, blank: !key }))
    .sort((left, right) => {
      if (left.blank !== right.blank) return left.blank ? 1 : -1;
      return left.label.localeCompare(right.label);
    });
}

function companyRows(people) {
  const counts = new Map();
  for (const person of people || []) {
    const seen = new Set();
    for (const company of person.companies || []) {
      if (seen.has(company.id)) continue;
      seen.add(company.id);
      const current = counts.get(company.id) || { id: company.id, name: company.name, count: 0 };
      current.count += 1;
      counts.set(company.id, current);
    }
  }
  return [...counts.values()].sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id);
}

function dash(value) {
  const text = String(value ?? '').trim();
  if (!text) return '<span class="muted">—</span>';
  return escapeHtml(text);
}

function emailCell(email) {
  const text = String(email ?? '').trim();
  if (!text) return '<span class="muted">—</span>';
  const safe = escapeHtml(text);
  return `<a href="mailto:${safe}">${safe}</a>`;
}

function companyCell(companies) {
  const names = (companies || []).map((company) => company.name).filter(Boolean);
  if (!names.length) return '<span class="muted">—</span>';
  return escapeHtml(names.join(', '));
}

function assignmentCell(person) {
  const rows = person.assignments || [];
  if (!rows.length) return '<span class="muted">—</span>';
  return `<div class="projects">${rows.map((item) => {
    const role = item.project_role_label || item.project_role || '';
    const roleHtml = role ? ` <span class="role">(${escapeHtml(role)})</span>` : '';
    return `<div>${escapeHtml(item.project_name)}${roleHtml}</div>`;
  }).join('')}</div>`;
}

function assignedUtilization(person) {
  if (person.utilization_percent != null && person.utilization_percent !== '') {
    return Number(person.utilization_percent) || 0;
  }
  return (person.assignments || []).reduce((sum, item) => sum + (Number(item.utilization_percent) || 0), 0);
}

export function resourceReportFilename(label) {
  const safe = String(label || '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'department';
  return `resource-report ${safe}.html`;
}

export function departmentFilenames(departments) {
  const used = new Set();
  const names = new Map();
  for (const department of departments || []) {
    let filename = resourceReportFilename(department.name);
    if (used.has(filename)) filename = resourceReportFilename(`${department.name} ${department.id}`);
    used.add(filename);
    names.set(department.id, filename);
  }
  return names;
}

export function selectedResourceReport(report, selectedIds) {
  const chosen = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  return {
    resigned: Boolean(report?.resigned),
    departments: (report?.departments || []).filter((department) => chosen.has(department.id)),
  };
}

function countTable(title, rows, totalLabel, totalCount, totalPeople) {
  if (!rows.length) {
    return `<h2>${escapeHtml(title)}</h2><p class="notes">None in this export.</p>`;
  }
  const body = rows.map((row) => `<tr>
            <td>${escapeHtml(row.label)}</td>
            <td class="num">${row.count}</td>
            ${distributionCell(row.count, totalPeople)}
          </tr>`).join('');
  return `<h2>${escapeHtml(title)}</h2>
      <table>
        <thead>
          <tr>
            <th>${escapeHtml(title)}</th>
            <th class="num">People</th>
            <th>Share</th>
          </tr>
        </thead>
        <tbody>
          ${body}
          <tr class="total">
            <td>${escapeHtml(totalLabel)}</td>
            <td class="num">${totalCount}</td>
            <td class="num">${shareWidth(totalCount, totalPeople)}</td>
          </tr>
        </tbody>
      </table>`;
}

export function buildResourceIndexHtml(report, generatedAt = new Date(), filenames = departmentFilenames(report?.departments)) {
  const resigned = Boolean(report?.resigned);
  const title = resigned ? 'Resigned Resources Overview' : 'Engineering Resources Overview';
  const stamp = escapeHtml(formatIndexStamp(generatedAt));
  const departments = report?.departments || [];
  const people = peopleOf(departments);
  const locations = new Set(people.map((person) => person.location).filter(Boolean)).size;
  const unassigned = unassignedCount(people);
  const cards = `<div class="kpis">
        <div class="kpi"><b>${people.length}</b><span>People</span></div>
        <div class="kpi teal"><b>${departments.length}</b><span>Departments</span></div>
        <div class="kpi"><b>${locations}</b><span>Locations</span></div>
        <div class="kpi"><b>${unassigned}</b><span>No projects</span></div>
      </div>`;
  let tone = 0;
  const departmentRows = departments.map((department) => {
    const color = TONES[tone % TONES.length];
    tone += 1;
    const filename = filenames.get(department.id) || resourceReportFilename(department.name);
    const href = escapeHtml(encodeURIComponent(filename));
    const name = escapeHtml(department.name);
    const members = department.people || [];
    return `<tr>
            <td><span class="tag ${color}"><a href="${href}">${name}</a></span></td>
            <td class="num">${members.length}</td>
            <td class="num">${projectIds(members).size}</td>
            <td class="num">${unassignedCount(members)}</td>
            ${distributionCell(members.length, people.length)}
          </tr>`;
  }).join('');
  const departmentTable = departments.length
    ? `<h2>Departments</h2>
      <table>
        <thead>
          <tr>
            <th>Departments</th>
            <th class="num">People</th>
            <th class="num">Projects</th>
            <th class="num">No projects</th>
            <th>Workforce share</th>
          </tr>
        </thead>
        <tbody>
          ${departmentRows}
          <tr class="total">
            <td>Total</td>
            <td class="num">${people.length}</td>
            <td class="num">${projectIds(people).size}</td>
            <td class="num">${unassigned}</td>
            <td class="num">${people.length ? '100.0%' : '0.0%'}</td>
          </tr>
        </tbody>
      </table>
      <p class="section-note">Workforce share is each department’s portion of the people in this export.</p>`
    : '';
  const places = locationRows(people);
  const locationTable = people.length
    ? countTable('Locations', places, 'Total', people.length, people.length)
    : '';
  const companies = companyRows(people).map((company) => ({ label: company.name, count: company.count }));
  const onboarded = people.filter((person) => (person.companies || []).length).length;
  const companyNote = companies.length
    ? '\n      <p class="section-note">A person may be onboarded with more than one company. Share is the portion of people in this export.</p>'
    : '';
  const companyTable = people.length
    ? `${countTable('Companies', companies, 'Onboarded', onboarded, people.length)}${companyNote}`
    : '';
  const body = departments.length
    ? `${cards}
      ${departmentTable}
      ${locationTable}
      ${companyTable}`
    : '<p class="notes">No departments selected.</p>';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>${INDEX_STYLE}</style>
</head>
<body>
  <div class="page">
    <header class="mast">
      <p class="eyebrow">PM Tool</p>
      <h1>${escapeHtml(title)}</h1>
      <p class="sub">${stamp}</p>
    </header>
    <div class="body">
      ${body}
      <p class="disclaimer">${escapeHtml(DISCLAIMER)}</p>
    </div>
  </div>
</body>
</html>
`;
}

export function buildDepartmentReportHtml(department, generatedAt = new Date(), resigned = false) {
  const title = `${resigned ? 'Resigned resource report' : 'Resource report'} — ${department.name}`;
  const stamp = `Generated by the PM Tool AI reporting engine. ${escapeHtml(formatReportStamp(generatedAt))}.`;
  const people = department.people || [];
  const onProjects = people.length - unassignedCount(people);
  const locations = new Set(people.map((person) => person.location).filter(Boolean)).size;
  const rows = people.length
    ? people.map((person) => `<tr>
        <td>${escapeHtml(person.name)}</td>
        <td>${dash(person.designation_name)}</td>
        <td class="mail">${emailCell(person.email)}</td>
        <td>${dash(person.location)}</td>
        <td>${companyCell(person.companies)}</td>
        <td>${assignmentCell(person)}</td>
        <td class="util">${assignedUtilization(person)}%</td>
      </tr>`).join('')
    : '<tr><td colspan="7">No people in this department.</td></tr>';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>${BRIEF_STYLE}</style>
</head>
<body>
  <div class="page">
    <header>
      <button class="print" type="button" onclick="window.print()">Print</button>
      <p>PM Tool · Management briefing</p>
      <h1>${escapeHtml(title)}</h1>
      <p class="sub">${stamp}</p>
    </header>
    <div class="body">
      <div class="kpis">
        <div class="kpi"><b>${people.length}</b><span>People</span></div>
        <div class="kpi teal"><b>${onProjects}</b><span>On projects</span></div>
        <div class="kpi"><b>${unassignedCount(people)}</b><span>No projects</span></div>
        <div class="kpi"><b>${locations}</b><span>Locations</span></div>
      </div>
      <table class="roster">
        <thead>
          <tr>
            <th>Name</th>
            <th>Job title</th>
            <th>Email</th>
            <th>Location</th>
            <th>Companies</th>
            <th>Projects</th>
            <th class="util">Assigned utilization</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
      <p class="section-note">Assigned utilization is the sum of this person’s percentages on live projects.</p>
      <p class="disclaimer">${escapeHtml(DISCLAIMER)}</p>
    </div>
  </div>
</body>
</html>
`;
}

export function resourceFiles(report, generatedAt = new Date()) {
  const departments = report?.departments || [];
  const filenames = departmentFilenames(departments);
  const resigned = Boolean(report?.resigned);
  const files = [{ name: 'index.html', html: buildResourceIndexHtml(report, generatedAt, filenames) }];
  for (const department of departments) {
    files.push({
      name: filenames.get(department.id),
      html: buildDepartmentReportHtml(department, generatedAt, resigned),
    });
  }
  return files;
}
