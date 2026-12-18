import assert from 'node:assert/strict';
import test from 'node:test';

import { isDelayedReport, pmoReportStatus, reportDelayLabel, reportToneClass } from './reportTone.js';

function project(overrides) {
  return {
    reports_with_pmo: true,
    report_cadence_days: 7,
    latest_report_at: null,
    archived: false,
    ...overrides,
  };
}

test('an archived project with no report has no reporting status', () => {
  const archived = project({ archived: true });
  assert.equal(reportToneClass(archived), '');
  assert.equal(pmoReportStatus(archived), '');
  assert.equal(isDelayedReport(archived), false);
  assert.equal(reportDelayLabel(archived), null);
});

test('an archived project past its cadence is not late or overdue', () => {
  const archived = project({ archived: true, latest_report_at: '2020-01-01T00:00:00Z' });
  assert.equal(reportToneClass(archived), '');
  assert.equal(pmoReportStatus(archived), '');
  assert.equal(isDelayedReport(archived), false);
  assert.equal(reportDelayLabel(archived), null);
});

test('an assessment project with no report is not late', () => {
  const draft = project({ status: 'assessment' });
  assert.equal(reportToneClass(draft), '');
  assert.equal(pmoReportStatus(draft), '');
  assert.equal(isDelayedReport(draft), false);
  assert.equal(reportDelayLabel(draft), null);
});

test('an assessment project past its cadence is not late or overdue', () => {
  const draft = project({ status: 'assessment', latest_report_at: '2020-01-01T00:00:00Z' });
  assert.equal(reportToneClass(draft), '');
  assert.equal(pmoReportStatus(draft), '');
  assert.equal(isDelayedReport(draft), false);
  assert.equal(reportDelayLabel(draft), null);
});

test('a live project with no report is late', () => {
  const live = project({});
  assert.equal(reportToneClass(live), 'report-tone report-tone--delay');
  assert.equal(pmoReportStatus(live), 'late');
  assert.equal(isDelayedReport(live), true);
  assert.deepEqual(reportDelayLabel(live), {
    status: 'late',
    text: 'Late',
    title: 'No status report yet',
  });
});

test('a live project past its cadence is overdue', () => {
  const live = project({ latest_report_at: '2020-01-01T00:00:00Z' });
  assert.equal(reportToneClass(live), 'report-tone report-tone--delay');
  assert.equal(pmoReportStatus(live), 'overdue');
  assert.equal(isDelayedReport(live), true);
  const label = reportDelayLabel(live);
  assert.equal(label.status, 'overdue');
  assert.equal(label.text, 'Overdue');
  assert.match(label.title, /^Last report \d+ days ago$/);
});
