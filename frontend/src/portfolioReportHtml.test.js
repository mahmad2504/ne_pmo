import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildIndexHtml,
  buildViewReportHtml,
  createExportFolder,
  portfolioFiles,
  reportingDate,
} from './portfolioReportHtml.js';

function view(id, kind, name, position) {
  return { id, kind, name, position };
}

function project(id, name, views) {
  return {
    id,
    name,
    description: name,
    reports_with_pmo: true,
    resources: [],
    sub_projects: [],
    views,
  };
}

function headings(html) {
  return [...html.matchAll(/<span class="chevron" aria-hidden="true">▼<\/span> ([^<]+)<\/button>/g)]
    .map((match) => match[1]);
}

test('exported view sections match project view rules', () => {
  const altera = view(1, 'company', 'Altera', 2);
  const km = view(2, 'workstream', 'KM', 5);
  const dv = view(3, 'workstream', 'DV', 1);
  const labs = view(4, 'department', 'Labs', 0);
  const hardware = view(5, 'department', 'Hardware', 4);
  const ops = view(8, 'department', 'Ops', 3);
  const html = buildViewReportHtml({
    name: 'Badger',
    project_count: 4,
    engineers: [],
    projects: [
      project(11, 'Board', [hardware, altera, ops]),
      project(10, 'Chip', [km, labs, altera, dv]),
      project(13, 'Twin', [altera, dv, km, labs]),
      project(12, 'Loose', [view(9, 'workstream', '   ', 9)]),
    ],
  }, new Date('2026-12-13T12:00:00Z'));

  assert.deepEqual(headings(html), ['Altera/DV-KM', 'Altera/Ops-Hardware']);
  const body = html.slice(html.indexOf('<body>'));
  const looseAt = body.indexOf('>Loose<');
  const firstSection = body.indexOf('class="view-section is-open"');
  assert.ok(looseAt !== -1 && firstSection !== -1 && looseAt < firstSection);
  const chipSection = html.slice(html.indexOf('Altera/DV-KM'), html.indexOf('Altera/Ops-Hardware'));
  assert.match(chipSection, />Chip</);
  assert.match(chipSection, />Twin</);
  assert.equal(chipSection.includes('Labs'), false);
  assert.equal(html.includes('expand-sections'), true);
});

test('exported company view sections use department names', () => {
  const altera = view(1, 'company', 'Altera', 2);
  const km = view(2, 'workstream', 'KM', 5);
  const dv = view(3, 'workstream', 'DV', 1);
  const labs = view(4, 'department', 'Labs', 0);
  const hardware = view(5, 'department', 'Hardware', 4);
  const ops = view(8, 'department', 'Ops', 3);
  const html = buildViewReportHtml({
    name: 'Altera',
    kind: 'company',
    project_count: 4,
    engineers: [],
    projects: [
      project(11, 'Board', [hardware, altera, ops]),
      project(10, 'Chip', [km, labs, altera, dv]),
      project(13, 'Twin', [altera, dv, km, labs]),
      project(12, 'Loose', [altera, view(9, 'workstream', '   ', 9)]),
    ],
  }, new Date('2026-12-13T12:00:00Z'));

  assert.deepEqual(headings(html), ['Labs', 'Ops-Hardware']);
  const body = html.slice(html.indexOf('<body>'));
  const looseAt = body.indexOf('>Loose<');
  const firstSection = body.indexOf('class="view-section is-open"');
  assert.ok(looseAt !== -1 && firstSection !== -1 && looseAt < firstSection);
  const labsSection = html.slice(html.indexOf('Labs</button>'), html.indexOf('Ops-Hardware'));
  assert.match(labsSection, />Chip</);
  assert.match(labsSection, />Twin</);
  assert.equal(html.includes('Altera/DV-KM'), false);
  assert.equal(html.includes('expand-sections'), true);
});

test('exported department view sections use company names', () => {
  const altera = view(1, 'company', 'Altera', 2);
  const intel = view(6, 'company', 'Intel', 6);
  const km = view(2, 'workstream', 'KM', 5);
  const dv = view(3, 'workstream', 'DV', 1);
  const labs = view(4, 'department', 'Labs', 0);
  const hardware = view(5, 'department', 'Hardware', 4);
  const html = buildViewReportHtml({
    name: 'Labs',
    kind: 'department',
    project_count: 4,
    engineers: [],
    projects: [
      project(11, 'Board', [hardware, altera, intel]),
      project(10, 'Chip', [km, labs, altera, dv]),
      project(13, 'Twin', [altera, dv, km, labs]),
      project(12, 'Loose', [labs, view(9, 'workstream', '   ', 9)]),
    ],
  }, new Date('2026-12-13T12:00:00Z'));

  assert.deepEqual(headings(html), ['Altera', 'Altera-Intel']);
  const body = html.slice(html.indexOf('<body>'));
  const looseAt = body.indexOf('>Loose<');
  const firstSection = body.indexOf('class="view-section is-open"');
  assert.ok(looseAt !== -1 && firstSection !== -1 && looseAt < firstSection);
  const alteraSection = html.slice(html.indexOf('Altera</button>'), html.indexOf('Altera-Intel'));
  assert.match(alteraSection, />Chip</);
  assert.match(alteraSection, />Twin</);
  assert.equal(html.includes('Altera/DV-KM'), false);
  assert.equal(html.includes('expand-sections'), true);
});

test('exported workstream view sections use department names', () => {
  const altera = view(1, 'company', 'Altera', 2);
  const km = view(2, 'workstream', 'KM', 5);
  const dv = view(3, 'workstream', 'DV', 1);
  const labs = view(4, 'department', 'Labs', 0);
  const hardware = view(5, 'department', 'Hardware', 4);
  const ops = view(8, 'department', 'Ops', 3);
  const html = buildViewReportHtml({
    name: 'KM',
    kind: 'workstream',
    project_count: 4,
    engineers: [],
    projects: [
      project(11, 'Board', [hardware, altera, ops, km]),
      project(10, 'Chip', [km, labs, altera, dv]),
      project(13, 'Twin', [altera, dv, km, labs]),
      project(12, 'Loose', [km, view(9, 'workstream', '   ', 9)]),
    ],
  }, new Date('2026-12-13T12:00:00Z'));

  assert.deepEqual(headings(html), ['Labs', 'Ops-Hardware']);
  const body = html.slice(html.indexOf('<body>'));
  const looseAt = body.indexOf('>Loose<');
  const firstSection = body.indexOf('class="view-section is-open"');
  assert.ok(looseAt !== -1 && firstSection !== -1 && looseAt < firstSection);
  const labsSection = html.slice(html.indexOf('Labs</button>'), html.indexOf('Ops-Hardware'));
  assert.match(labsSection, />Chip</);
  assert.match(labsSection, />Twin</);
  assert.equal(html.includes('Altera/DV-KM'), false);
  assert.equal(html.includes('expand-sections'), true);
});

test('a project that has never reported shows the awaiting status', () => {
  const html = buildViewReportHtml({
    name: 'KM',
    project_count: 3,
    engineers: [],
    projects: [
      {
        id: 87,
        name: 'KM STA',
        description: '',
        reports_with_pmo: true,
        status_text: 'Awaiting the first status report.',
        status_at: null,
        stale: true,
        resources: [],
        sub_projects: [],
        views: [],
      },
      {
        id: 30,
        name: 'DFD DV',
        description: '',
        reports_with_pmo: true,
        status_text: 'Older update',
        status_at: '2020-01-01T00:00:00Z',
        stale: true,
        resources: [],
        sub_projects: [],
        views: [],
      },
      {
        id: 31,
        name: 'Blank',
        description: '',
        reports_with_pmo: true,
        status_text: null,
        status_at: '2020-01-01T00:00:00Z',
        stale: true,
        resources: [],
        sub_projects: [],
        views: [],
      },
    ],
  }, new Date('2026-12-14T12:00:00Z'));

  const sta = html.slice(html.indexOf('>KM STA<'), html.indexOf('>DFD DV<'));
  assert.match(sta, /class="st st-stale"/);
  assert.match(sta, /Awaiting the first status report\./);
  assert.equal(sta.includes('No update for this week'), false);
  const dfd = html.slice(html.indexOf('>DFD DV<'), html.indexOf('>Blank<'));
  assert.match(dfd, /class="st st-stale"/);
  assert.match(dfd, /No update for this week/);
  const blank = html.slice(html.indexOf('>Blank<'), html.indexOf('id="shared-data"'));
  assert.match(blank, /class="st st-stale"/);
  assert.match(blank, /No update for this week/);
  assert.equal(blank.includes('Awaiting the first status report.'), false);
});

test('pdf attachment links show at most 20 characters', () => {
  const longName = 'APEX_Weekly_Jira_Report_2026-12-07_2026-12-13.pdf';
  const shortName = 'short-notes-file.pdf';
  const html = buildViewReportHtml({
    name: 'PD',
    project_count: 1,
    engineers: [],
    projects: [{
      id: 85,
      name: 'Apex',
      description: 'Apex',
      reports_with_pmo: true,
      status_text: 'Report attached as pdf',
      resources: [],
      sub_projects: [],
      views: [],
      attachments: [
        { id: 1, filename: longName, kind: 'pdf', report_id: 91, project_id: 85 },
        { id: 2, filename: shortName, kind: 'pdf', report_id: 91, project_id: 85 },
      ],
    }],
  }, new Date('2026-12-13T12:00:00Z'));

  const label = `${longName.slice(0, 17)}...`;
  assert.equal(label.length, 20);
  assert.match(html, new RegExp(`title="${longName}"[^>]*>${label}</a>`));
  assert.match(html, /href="attachments\/91-pdf-1-APEX_Weekly_Jira_Report_2026-12-07_2026-12-13\.pdf"/);
  assert.match(html, new RegExp(`href="attachments/91-pdf-2-${shortName}" target="_blank">${shortName}</a>`));
  assert.equal(html.includes(`>${longName}</a>`), false);
});

test('companies are ordered by workforce reach descending', () => {
  const people = (count, start) => Array.from({ length: count }, (_, index) => ({ id: start + index }));
  const html = buildIndexHtml({
    groups: [
      {
        name: 'Companies',
        views: [
          { id: 1, name: 'Zero System', project_count: 1, engineers: people(2, 1), projects: [] },
          { id: 2, name: 'Altera', project_count: 47, engineers: people(10, 10), projects: [] },
          { id: 3, name: 'ARM', project_count: 3, engineers: people(5, 30), projects: [] },
          { id: 4, name: 'Silicon Box', project_count: 1, engineers: people(1, 90), projects: [] },
          { id: 5, name: 'Cogni Chip', project_count: 1, engineers: people(1, 91), projects: [] },
        ],
      },
      {
        name: 'No group',
        views: [
          { id: 6, name: 'KM', project_count: 1, engineers: people(1, 1), projects: [] },
          { id: 7, name: 'DV', project_count: 1, engineers: people(4, 2), projects: [] },
        ],
      },
    ],
  }, new Date('2026-12-13T12:00:00Z'));

  const companies = html.slice(html.indexOf('<h2>Companies</h2>'), html.indexOf('<h2>Workstreams</h2>'));
  const companyNames = [...companies.matchAll(/<a href="[^"]+">([^<]+)<\/a>/g)].map((match) => match[1]);
  assert.deepEqual(companyNames, ['Altera', 'ARM', 'Zero System', 'Silicon Box', 'Cogni Chip']);
  const reaches = [...companies.matchAll(/<span class="pct">([^<]+)<\/span>/g)].map((match) => match[1]);
  assert.deepEqual(reaches, ['52.6%', '26.3%', '10.5%', '5.3%', '5.3%']);
  const workstreams = html.slice(html.indexOf('<h2>Workstreams</h2>'));
  const workstreamNames = [...workstreams.matchAll(/<a class="view-link [^"]+" href="[^"]+">([^<]+)<\/a>/g)].map((match) => match[1]);
  assert.deepEqual(workstreamNames, ['KM', 'DV']);
});

test('index places a smaller note under the Workstream heading', () => {
  const note = 'Note: Only key workstreams of potential interest are highlighted here. For a complete overview of all workstreams, please refer to the individual team reports.';
  const html = buildIndexHtml({
    groups: [
      { name: 'Companies', views: [{ id: 1, name: 'Altera', project_count: 2, engineers: [], projects: [] }] },
      { name: 'Engineering Teams', views: [{ id: 3, name: 'Hardware', project_count: 1, engineers: [], projects: [] }] },
      { name: 'Workstream', views: [{ id: 2, name: 'KM', project_count: 1, engineers: [], projects: [] }] },
    ],
  }, new Date('2026-12-13T12:00:00Z'));

  const workstreams = html.slice(html.indexOf('<h2>Workstream</h2>'));
  assert.match(workstreams, new RegExp(`<h2>Workstream</h2>\\s*<p class="heading-note">${note}</p>`));
  assert.match(html, /p\.heading-note \{[^}]*font-size: 12px;/);
  const before = html.slice(html.indexOf('<h2>Companies</h2>'), html.indexOf('<h2>Workstream</h2>'));
  assert.equal(before.includes('heading-note'), false);
});

test('exported headers use the chosen reporting date', () => {
  const when = reportingDate('2026-12-14', new Date(2026, 11, 29, 9, 30));
  const { files } = portfolioFiles({
    groups: [
      { name: 'Companies', views: [{ id: 1, name: 'Altera', project_count: 0, engineers: [], projects: [] }] },
    ],
  }, when);

  assert.match(files[0].html, /Week 51 · 14 Dec 2026/);
  assert.match(files[1].html, /14 Dec 2026, 09:30\. Week 51\./);
});

test('export folder is created once per reporting date', async () => {
  const entries = new Map([['2026-12-13', 'file']]);
  const parent = {
    name: 'reports',
    async getDirectoryHandle(name, { create = false } = {}) {
      const kind = entries.get(name);
      if (kind === 'file') throw new DOMException('file', 'TypeMismatchError');
      if (!kind && !create) throw new DOMException('missing', 'NotFoundError');
      entries.set(name, 'directory');
      return { name };
    },
  };

  assert.deepEqual(await createExportFolder(parent, '2026-12-14'), { name: '2026-12-14' });
  await assert.rejects(createExportFolder(parent, '2026-12-14'), /A folder named 2026-12-14 already exists in reports\./);
  await assert.rejects(createExportFolder(parent, '2026-12-13'), /A file named 2026-12-13 already exists in reports\./);
});
