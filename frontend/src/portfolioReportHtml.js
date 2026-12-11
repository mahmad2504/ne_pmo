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
    .tag a { color: #fff; }
    a.view-link {
      font-weight: 600;
      text-decoration: none;
      border-bottom: 2px solid currentColor;
      padding-bottom: 1px;
    }
    a.view-link.sw { color: var(--sw); }
    a.view-link.dv { color: var(--dv); }
    a.view-link.ai { color: var(--ai); }
    a.view-link.na { color: var(--na); }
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
      header.mast, th, .kpi, .tag, a.view-link, .bar, .bar > span { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    }
`;

const REPORT_STYLE = `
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
    .page {
      max-width: 920px;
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
    .kpi b { display: block; font-size: 28px; font-weight: 600; color: var(--navy); line-height: 1.1; }
    .kpi.teal b { color: var(--sw); }
    .kpi span { display: block; margin-top: 4px; color: var(--muted); font-size: 13px; }
    p.disclaimer { margin: 18px 0 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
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
    td.res { width: 1%; white-space: nowrap; }
    td.state { width: 1%; white-space: nowrap; }
    td.st { width: 28%; }
    table.family { border-top: 4px solid var(--navy); }
    table.family td.st.st-not-pmo { background: #fff4d6; color: #7a4e00; font-weight: 600; box-shadow: inset 4px 0 0 #b45309; }
    table.family td.st.st-reported { background: #f0fdf4; color: #3f6b4e; font-weight: 600; box-shadow: inset 4px 0 0 #86efac; }
    table.family td.st.st-stale { background: #fef2f2; color: #9f1239; font-weight: 600; box-shadow: inset 4px 0 0 #fca5a5; }
    .status-stack { display: flex; flex-direction: column; }
    .status-main { white-space: pre-wrap; }
    .status-week-note { margin: 8px 0 0; font-size: 12px; font-weight: 400; }
    .work-risk-mark { margin: 0 0 4px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
    tbody tr:nth-child(even) { background: var(--wash); }
    tbody tr:not(.sub) td:first-child { font-weight: 600; }
    .view-labels { display: inline-flex; flex-wrap: wrap; gap: 4px; margin-left: 8px; vertical-align: middle; }
    .tag {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .tag.sw { background: #ccfbf1; color: #115e59; }
    .tag.dv { background: #e0e7ff; color: #3730a3; }
    .tag.ai { background: #e0f2fe; color: #075985; }
    .tag.na { background: #dcfce7; color: #166534; }
    tr.sub { display: none; }
    tr.sub.is-open { display: table-row; }
    button.expand, button.expand-all, button.collapse-all {
      background: transparent;
      color: var(--navy-2);
      border: 0;
      padding: 0;
      cursor: pointer;
      font: inherit;
      font-weight: 600;
      text-align: left;
    }
    button.expand { display: block; margin: 2px 0 0; font-size: 12px; }
    button.count-btn {
      border: 0;
      padding: 0;
      background: none;
      color: var(--navy-2);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
      text-decoration: underline;
    }
    .shared-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 39, 64, 0.45);
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding: 48px 16px;
      z-index: 20;
    }
    .shared-backdrop[hidden] { display: none; }
    .sheet {
      width: min(720px, 100%);
      max-height: calc(100vh - 96px);
      overflow: auto;
      background: #fff;
      border: 1px solid var(--rule);
    }
    .sheet > header {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      align-items: center;
      background: var(--navy);
      color: #fff;
      padding: 16px 20px;
      border-bottom: 4px solid var(--gold);
    }
    .sheet h2 {
      margin: 0;
      padding: 0;
      border: 0;
      color: #fff;
      font-size: 18px;
      letter-spacing: 0;
      text-transform: none;
    }
    button.shared-close {
      background: transparent;
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.55);
      padding: 6px 12px;
      cursor: pointer;
      font: inherit;
    }
    table.project-people { margin: 0; }
    table.project-people th.num, table.project-people td.num {
      text-align: right;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    table.project-people tbody tr td:first-child { font-size: 15px; font-weight: 600; }
    table.project-people .shared-person-type { color: var(--muted); font-size: 12px; font-weight: 500; }
    .sub-toggle { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 18px; }
    button.expand-all, button.collapse-all { border: 1px solid var(--navy-2); padding: 6px 12px; color: var(--navy); font-size: 13px; }
    .sub-name { padding-left: 22px; color: var(--muted); font-weight: 400; }
    @media (max-width: 720px) {
      .page { margin: 0; border: 0; }
      .page > header, .body { padding: 20px; }
      .kpis { grid-template-columns: 1fr; }
      button.print { position: static; display: inline-block; margin-top: 12px; }
    }
    @media print {
      body { background: #fff; }
      .page { margin: 0; border: 0; max-width: none; }
      button.print, .sub-toggle, button.expand, .shared-backdrop { display: none; }
      tr.sub { display: table-row; }
      .page > header, th, .kpi, td.st, .tag { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    }
`;

const REPORT_SCRIPT = `
    function setOpen(button, open) {
      const row = button.closest('tr');
      const id = row && row.getAttribute('data-project');
      if (!id) return;
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      const chevron = button.querySelector('.chevron');
      if (chevron) chevron.textContent = open ? '▼' : '▶';
      document.querySelectorAll('tr.sub[data-parent="' + id + '"]').forEach((sub) => {
        sub.classList.toggle('is-open', open);
      });
    }
    document.querySelectorAll('button.expand').forEach((button) => {
      button.addEventListener('click', () => setOpen(button, button.getAttribute('aria-expanded') !== 'true'));
    });
    document.querySelector('.expand-all')?.addEventListener('click', () => {
      document.querySelectorAll('button.expand').forEach((button) => setOpen(button, true));
    });
    document.querySelector('.collapse-all')?.addEventListener('click', () => {
      document.querySelectorAll('button.expand').forEach((button) => setOpen(button, false));
    });
    const dialog = document.getElementById('shared-dialog');
    const dialogTitle = document.getElementById('shared-title');
    const dialogBody = document.getElementById('shared-body');
    const dataNode = document.getElementById('shared-data');
    const listData = dataNode ? JSON.parse(dataNode.textContent) : { resources: {} };
    function openResources(key, label) {
      if (!dialog || !dialogTitle || !dialogBody) return;
      const people = (listData.resources && listData.resources[key]) || [];
      dialogTitle.textContent = 'Resources — ' + label;
      dialogBody.replaceChildren();
      const table = document.createElement('table');
      table.className = 'project-people';
      table.innerHTML = '<thead><tr><th>Name</th><th class="num">Utilization</th></tr></thead>';
      const tbody = document.createElement('tbody');
      for (const person of people) {
        const row = document.createElement('tr');
        const nameCell = document.createElement('td');
        nameCell.textContent = person.name;
        if (person.department) {
          const type = document.createElement('span');
          type.className = 'shared-person-type';
          type.textContent = ' · ' + person.department;
          nameCell.append(type);
        }
        const utilizationCell = document.createElement('td');
        utilizationCell.className = 'num';
        utilizationCell.textContent = person.utilization_percent + '%';
        row.append(nameCell, utilizationCell);
        tbody.append(row);
      }
      if (!people.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 2;
        cell.textContent = 'No resources.';
        row.append(cell);
        tbody.append(row);
      }
      table.append(tbody);
      dialogBody.append(table);
      dialog.hidden = false;
    }
    document.body.addEventListener('click', (event) => {
      const button = event.target.closest && event.target.closest('.count-btn');
      if (button) {
        event.preventDefault();
        openResources(button.dataset.key, button.dataset.label || '');
        return;
      }
      if (!dialog || dialog.hidden) return;
      if (event.target.closest('.shared-close') || event.target === dialog) dialog.hidden = true;
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && dialog && !dialog.hidden) dialog.hidden = true;
    });
`;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function textBlock(value) {
  return escapeHtml(value).replace(/\n/g, '<br>');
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

export function formatReportStamp(when = new Date()) {
  const hours = String(when.getHours()).padStart(2, '0');
  const minutes = String(when.getMinutes()).padStart(2, '0');
  const week = isoWeek(when);
  const weekLabel = week.year === when.getFullYear() ? `Week ${week.week}` : `Week ${week.week} of ${week.year}`;
  return `${when.getDate()} ${MONTHS[when.getMonth()]} ${when.getFullYear()}, ${hours}:${minutes}. ${weekLabel}`;
}

export function portfolioReportFilename(label) {
  const safe = String(label || '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'view';
  return `portfolio-report ${safe}.html`;
}

export function selectedPortfolio(portfolio, selectedIds) {
  const chosen = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  return {
    groups: (portfolio?.groups || [])
      .map((group) => ({
        ...group,
        views: (group.views || []).filter((view) => chosen.has(view.id)),
      }))
      .filter((group) => group.views.length > 0),
  };
}

export function viewFilenames(groups) {
  const used = new Set();
  const names = new Map();
  for (const group of groups || []) {
    for (const view of group.views || []) {
      let filename = portfolioReportFilename(view.name);
      if (used.has(filename)) filename = portfolioReportFilename(`${view.name} ${group.name}`);
      if (used.has(filename)) filename = portfolioReportFilename(`${view.name} ${group.name} ${view.id}`);
      used.add(filename);
      names.set(view.id, filename);
    }
  }
  return names;
}

function orderedViews(groups) {
  return (groups || []).flatMap((group) => group.views || []);
}

function groupLabel(group) {
  const description = group?.description && String(group.description).trim();
  if (description) return description;
  const name = group?.name || 'Group';
  return name === 'No group' ? 'Workstreams' : name;
}

function formatIndexStamp(when = new Date()) {
  const week = isoWeek(when);
  const weekLabel = week.year === when.getFullYear() ? `Week ${week.week}` : `Week ${week.week} of ${week.year}`;
  return `${weekLabel} · ${when.getDate()} ${MONTHS[when.getMonth()]} ${when.getFullYear()}`;
}

function coverageNames(view, views) {
  const mine = new Set((view.projects || []).map((project) => project.id));
  const others = [];
  for (const other of views) {
    if (other.id === view.id) continue;
    if ((other.projects || []).some((project) => mine.has(project.id))) others.push(other.name);
  }
  if (!others.length) return view.name || '';
  return others.join(', ');
}

function shareWidth(count, total) {
  const pct = total ? (Number(count) / total) * 100 : 0;
  return `${pct.toFixed(1)}%`;
}

function distributionCell(count, total) {
  const width = shareWidth(count, total);
  return `<td class="dist"><div class="dist-row"><span class="bar"><span style="width:${width}"></span></span><span class="pct">${width}</span></div></td>`;
}

function uniqueEngineers(views) {
  const people = new Map();
  for (const view of views) {
    for (const person of view.engineers || []) people.set(person.id, person.name);
  }
  return people.size;
}

const INDEX_NOTES = [
  'Workforce reach indicates the percentage of the overall engineering workforce participating in each portfolio, not actual utilization.',
  'Engineers may contribute to multiple portfolios.',
];

export function buildIndexHtml(portfolio, generatedAt = new Date(), filenames = viewFilenames(portfolio?.groups)) {
  const stamp = escapeHtml(formatIndexStamp(generatedAt));
  const groups = portfolio?.groups || [];
  const views = orderedViews(groups);
  const first = groups[0];
  const headlineProjects = first
    ? (first.views || []).reduce((sum, view) => sum + Number(view.project_count || 0), 0)
    : 0;
  const headlineEngineers = first ? uniqueEngineers(first.views || []) : 0;
  const cards = groups.length
    ? `<div class="kpis">
        <div class="kpi"><b>${headlineProjects}</b><span>Projects</span></div>
        <div class="kpi teal"><b>${headlineEngineers}</b><span>Unique engineers</span></div>
        ${groups.map((group) => `<div class="kpi"><b>${(group.views || []).length}</b><span>${escapeHtml(groupLabel(group))}</span></div>`).join('\n        ')}
      </div>`
    : '';
  let tone = 0;
  const sections = groups.map((group, index) => {
    const label = groupLabel(group);
    const distribution = index === 0;
    const projectTotal = (group.views || []).reduce((sum, view) => sum + Number(view.project_count || 0), 0);
    const rows = (group.views || []).map((view) => {
      const color = TONES[tone % TONES.length];
      tone += 1;
      const filename = filenames.get(view.id) || portfolioReportFilename(view.name);
      const href = escapeHtml(encodeURIComponent(filename));
      const name = escapeHtml(view.name);
      const label = distribution
        ? `<span class="tag ${color}"><a href="${href}">${name}</a></span>`
        : `<a class="view-link ${color}" href="${href}">${name}</a>`;
      const detail = distribution
        ? distributionCell((view.engineers || []).length, headlineEngineers)
        : `<td class="notes">${escapeHtml(coverageNames(view, views))}</td>`;
      return `<tr>
            <td>${label}</td>
            <td class="num">${view.project_count}</td>
            <td class="num">${(view.engineers || []).length}</td>
            ${detail}
          </tr>`;
    }).join('');
    const totalDetail = distribution
      ? `<td class="num">${headlineEngineers ? '100%' : '0.0%'}</td>`
      : '<td></td>';
    return `<h2>${escapeHtml(label)}</h2>
      <table>
        <thead>
          <tr>
            <th>${escapeHtml(label)}</th>
            <th class="num">Projects</th>
            <th class="num">Engineers</th>
            <th>${distribution ? 'Workforce reach' : 'Customer / Program coverage'}</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
          <tr class="total">
            <td>${index === 0 ? 'Portfolio total' : 'Total'}</td>
            <td class="num">${projectTotal}</td>
            <td class="num">${uniqueEngineers(group.views || [])}</td>
            ${totalDetail}
          </tr>
        </tbody>
      </table>${distribution ? `<p class="section-note">${INDEX_NOTES.map((note) => escapeHtml(note)).join('<br>')}</p>` : ''}`;
  }).join('');
  const body = sections
    ? `${cards}
      ${sections}`
    : '<p class="notes">No views selected.</p>';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Engineering Portfolio Overview</title>
  <style>${INDEX_STYLE}</style>
</head>
<body>
  <div class="page">
    <header class="mast">
      <p class="eyebrow">PM Tool</p>
      <h1>Engineering Portfolio Overview</h1>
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

function resourceKey(id) {
  return `project-${id}`;
}

function resourceRecords(people) {
  return (people || []).map((person) => {
    const row = {
      id: person.id,
      name: person.name,
      utilization_percent: Number(person.utilization_percent) || 0,
    };
    if (person.department_name) row.department = person.department_name;
    return row;
  });
}

function resourceCell(people, key, label) {
  const rows = people || [];
  if (!rows.length) return '0';
  return `<button type="button" class="count-btn" data-kind="resources" data-key="${escapeHtml(key)}" data-label="${escapeHtml(label)}">${rows.length}</button>`;
}

function statusCell(project) {
  if (!project.reports_with_pmo) {
    return {
      className: 'st st-not-pmo',
      html: escapeHtml(project.status_text || 'Status not available. Reporting is not with PMO.'),
    };
  }
  if (!project.status_text) return { className: 'st', html: '' };
  const flag = project.flag_label ? `<p class="work-risk-mark">${escapeHtml(project.flag_label)}</p>` : '';
  const note = project.stale ? '<p class="status-week-note">No update for this week</p>' : '';
  const className = project.stale ? 'st st-stale' : 'st st-reported';
  return {
    className,
    html: `<div class="status-stack">${flag}<div class="status-main">${textBlock(project.status_text)}</div>${note}</div>`,
  };
}

export function projectViewIndex(groups) {
  const byProject = new Map();
  for (const group of groups || []) {
    for (const view of group.views || []) {
      for (const project of view.projects || []) {
        let list = byProject.get(project.id);
        if (!list) {
          list = [];
          byProject.set(project.id, list);
        }
        const incoming = Array.isArray(project.views) && project.views.length
          ? project.views
          : [{ id: view.id, name: view.name }];
        for (const item of incoming) {
          if (!list.some((row) => row.id === item.id)) list.push({ id: item.id, name: item.name });
        }
      }
    }
  }
  return byProject;
}

function viewLabels(project, currentViewId, knownViews) {
  const source = knownViews?.get(project.id) || project.views || [];
  const current = Number(currentViewId);
  const others = source.filter((item) => Number(item.id) !== current);
  if (!others.length) return '';
  const chips = others.map((item) => {
    const tone = TONES[Math.abs(Number(item.id) || 0) % TONES.length];
    return `<span class="tag ${tone}">${escapeHtml(item.name)}</span>`;
  }).join('');
  return `<span class="view-labels">${chips}</span>`;
}

function projectRows(project, resources, currentViewId, knownViews) {
  const subs = project.sub_projects || [];
  const expand = subs.length
    ? `<button type="button" class="expand" aria-expanded="false" aria-label="Show ${subs.length} sub-projects"><span class="chevron" aria-hidden="true">▶</span> ${subs.length === 1 ? '1 sub-project' : `${subs.length} sub-projects`}</button>`
    : '';
  const parentStatus = statusCell(project);
  const parentKey = resourceKey(project.id);
  resources[parentKey] = resourceRecords(project.resources);
  const parent = `<tr data-project="${project.id}">
        <td>${escapeHtml(project.name)}${viewLabels(project, currentViewId, knownViews)}${expand}</td>
        <td>${project.description && String(project.description).trim() ? textBlock(project.description) : 'Not available.'}</td>
        <td class="res">${resourceCell(project.resources, parentKey, project.name)}</td>
        <td class="state">${escapeHtml(project.status_label || project.status || '')}</td>
        <td class="${parentStatus.className}">${parentStatus.html}</td>
      </tr>`;
  const children = subs.map((sub) => {
    const subStatus = statusCell(sub);
    const subKey = resourceKey(sub.id);
    const subLabel = `${project.name} / ${sub.name}`;
    resources[subKey] = resourceRecords(sub.resources);
    return `<tr class="sub" data-parent="${project.id}">
        <td class="sub-name">${escapeHtml(sub.name)}</td>
        <td>${sub.description && String(sub.description).trim() ? textBlock(sub.description) : 'Not available.'}</td>
        <td class="res">${resourceCell(sub.resources, subKey, subLabel)}</td>
        <td class="state">${escapeHtml(sub.status_label || sub.status || '')}</td>
        <td class="${subStatus.className}">${subStatus.html}</td>
      </tr>`;
  }).join('');
  return parent + children;
}

export function buildViewReportHtml(view, generatedAt = new Date(), knownViews = null) {
  const title = `Project report — ${view.name}`;
  const stamp = `Generated by the PM Tool AI reporting engine. ${escapeHtml(formatReportStamp(generatedAt))}.`;
  const projects = view.projects || [];
  const resources = {};
  const rows = projects.map((project) => projectRows(project, resources, view.id, knownViews)).join('');
  const resourceData = JSON.stringify({ resources }).replace(/</g, '\\u003c');
  const hasSubs = projects.some((project) => (project.sub_projects || []).length > 0);
  const toggle = hasSubs
    ? `<div class="sub-toggle"><button type="button" class="expand-all">Expand all sub-projects</button><button type="button" class="collapse-all">Collapse all sub-projects</button></div>`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>${REPORT_STYLE}</style>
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
        <div class="kpi"><b>${Number(view.project_count || projects.length)}</b><span>Projects currently tracked</span></div>
        <div class="kpi teal"><b>${(view.engineers || []).length}</b><span>Engineering resources (de-duplicated)</span></div>
      </div>
      ${toggle}
      <table class="family">
        <thead>
          <tr>
            <th>Project</th>
            <th>Description</th>
            <th>Engineering resources</th>
            <th>State</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="5">No projects match this view.</td></tr>'}
        </tbody>
      </table>
      <p class="disclaimer">${escapeHtml(DISCLAIMER)}</p>
    </div>
  </div>
  <div id="shared-dialog" class="shared-backdrop" hidden>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="shared-title">
      <header>
        <h2 id="shared-title">Resources</h2>
        <button class="shared-close" type="button">Close</button>
      </header>
      <div id="shared-body"></div>
    </div>
  </div>
  <script id="shared-data" type="application/json">${resourceData}</script>
  <script>${REPORT_SCRIPT}</script>
</body>
</html>
`;
}

export function portfolioFiles(portfolio, generatedAt = new Date()) {
  const groups = portfolio?.groups || [];
  const filenames = viewFilenames(groups);
  const knownViews = projectViewIndex(groups);
  const files = [{ name: 'index.html', html: buildIndexHtml(portfolio, generatedAt, filenames) }];
  for (const group of groups) {
    for (const view of group.views || []) {
      files.push({
        name: filenames.get(view.id),
        html: buildViewReportHtml(view, generatedAt, knownViews),
      });
    }
  }
  return files;
}
