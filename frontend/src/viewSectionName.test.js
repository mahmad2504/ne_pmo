import assert from 'node:assert/strict';
import test from 'node:test';

import { sectionFromViews, sectionOptionsForKind } from './viewSectionName.js';

function view(id, kind, name) {
  return { id, kind, name };
}

test('company and workstream use a slash and drop departments', () => {
  const section = sectionFromViews([
    view(4, 'department', 'Labs'),
    view(3, 'workstream', 'Radio'),
    view(1, 'company', 'Altera'),
    view(2, 'workstream', 'Chips'),
  ], new Map([[1, 0], [2, 1], [3, 2], [4, 3]]));
  assert.equal(section.name, 'Altera/Chips-Radio');
  assert.deepEqual(section.ids, [1, 2, 3]);
});

test('departments are used only when no workstream exists', () => {
  const section = sectionFromViews([
    view(3, 'department', 'Ops'),
    view(1, 'company', 'Altera'),
    view(2, 'department', 'Labs'),
  ], new Map([[1, 0], [2, 1], [3, 2]]));
  assert.equal(section.name, 'Altera/Labs-Ops');
  assert.deepEqual(section.ids, [1, 2, 3]);
});

test('multiple companies are hyphenated in catalog order', () => {
  const section = sectionFromViews([
    view(2, 'company', 'Intel'),
    view(1, 'company', 'Altera'),
    view(3, 'workstream', 'Chips'),
  ], new Map([[1, 0], [2, 1], [3, 2]]));
  assert.equal(section.name, 'Altera-Intel/Chips');
});

test('a company alone keeps its name', () => {
  assert.equal(sectionFromViews([view(1, 'company', 'Altera')]).name, 'Altera');
});

test('missing company has no leading slash', () => {
  assert.equal(
    sectionFromViews([
      view(2, 'department', 'Labs'),
      view(1, 'workstream', 'Chips'),
    ]).name,
    'Chips',
  );
  assert.equal(
    sectionFromViews([
      view(2, 'department', 'Ops'),
      view(1, 'department', 'Labs'),
    ], new Map([[1, 0], [2, 1]])).name,
    'Labs-Ops',
  );
});

test('an empty workstream still hides departments', () => {
  const section = sectionFromViews([
    view(1, 'company', 'Altera'),
    view(2, 'workstream', '  '),
    view(3, 'department', 'Labs'),
  ]);
  assert.equal(section.name, 'Altera');
  assert.deepEqual(section.ids, [1]);
});

test('empty names, duplicates, and unknown kinds are dropped', () => {
  const section = sectionFromViews([
    view(1, 'workstream', ' Chips '),
    view(2, 'workstream', 'Chips'),
    view(3, 'workstream', ''),
    view(4, 'workstream', 'chips'),
    view(5, 'team', 'Ignored'),
    view(6, 'department', 'Labs'),
  ], new Map([[1, 0], [4, 1]]));
  assert.equal(section.name, 'Chips-chips');
  assert.deepEqual(section.ids, [1, 4]);
});

test('no usable views produce an empty title', () => {
  assert.deepEqual(sectionFromViews([]), { name: '', ids: [] });
  assert.deepEqual(sectionFromViews([view(1, 'workstream', '   ')]), { name: '', ids: [] });
  assert.deepEqual(sectionFromViews(null), { name: '', ids: [] });
});

test('department mode uses department names and ignores other kinds', () => {
  const section = sectionFromViews([
    view(4, 'department', 'Labs'),
    view(3, 'workstream', 'Radio'),
    view(1, 'company', 'Altera'),
    view(2, 'workstream', 'Chips'),
  ], new Map([[1, 0], [2, 1], [3, 2], [4, 3]]), { by: 'department' });
  assert.equal(section.name, 'Labs');
  assert.deepEqual(section.ids, [4]);
});

test('department mode hyphenates departments in catalog order', () => {
  const section = sectionFromViews([
    view(3, 'department', 'Ops'),
    view(1, 'company', 'Altera'),
    view(2, 'department', 'Labs'),
  ], new Map([[1, 0], [2, 1], [3, 2]]), { by: 'department' });
  assert.equal(section.name, 'Labs-Ops');
  assert.deepEqual(section.ids, [2, 3]);
});

test('department mode drops empty names, duplicates, and projects with no department', () => {
  const section = sectionFromViews([
    view(1, 'department', ' Labs '),
    view(2, 'department', 'Labs'),
    view(3, 'department', ''),
    view(4, 'department', 'labs'),
    view(5, 'workstream', 'Chips'),
  ], new Map([[1, 0], [4, 1]]), { by: 'department' });
  assert.equal(section.name, 'Labs-labs');
  assert.deepEqual(section.ids, [1, 4]);
  assert.deepEqual(
    sectionFromViews([
      view(1, 'company', 'Altera'),
      view(2, 'workstream', 'Chips'),
    ], undefined, { by: 'department' }),
    { name: '', ids: [] },
  );
  assert.deepEqual(sectionFromViews([], undefined, { by: 'department' }), { name: '', ids: [] });
  assert.deepEqual(sectionFromViews(null, undefined, { by: 'department' }), { name: '', ids: [] });
});

test('section options follow the open view kind', () => {
  assert.deepEqual(sectionOptionsForKind('company'), { by: 'department' });
  assert.deepEqual(sectionOptionsForKind('workstream'), { by: 'department' });
  assert.deepEqual(sectionOptionsForKind('department'), { by: 'company' });
  assert.equal(sectionOptionsForKind(undefined), undefined);
});

test('company mode uses company names and ignores other kinds', () => {
  const section = sectionFromViews([
    view(4, 'department', 'Labs'),
    view(3, 'workstream', 'Radio'),
    view(1, 'company', 'Altera'),
    view(2, 'workstream', 'Chips'),
  ], new Map([[1, 0], [2, 1], [3, 2], [4, 3]]), { by: 'company' });
  assert.equal(section.name, 'Altera');
  assert.deepEqual(section.ids, [1]);
});

test('company mode hyphenates companies in catalog order', () => {
  const section = sectionFromViews([
    view(2, 'company', 'Intel'),
    view(1, 'company', 'Altera'),
    view(3, 'department', 'Labs'),
  ], new Map([[1, 0], [2, 1], [3, 2]]), { by: 'company' });
  assert.equal(section.name, 'Altera-Intel');
  assert.deepEqual(section.ids, [1, 2]);
});

test('company mode drops empty names, duplicates, and projects with no company', () => {
  const section = sectionFromViews([
    view(1, 'company', ' Altera '),
    view(2, 'company', 'Altera'),
    view(3, 'company', ''),
    view(4, 'company', 'altera'),
    view(5, 'department', 'Labs'),
  ], new Map([[1, 0], [4, 1]]), { by: 'company' });
  assert.equal(section.name, 'Altera-altera');
  assert.deepEqual(section.ids, [1, 4]);
  assert.deepEqual(
    sectionFromViews([
      view(1, 'department', 'Labs'),
      view(2, 'workstream', 'Chips'),
    ], undefined, { by: 'company' }),
    { name: '', ids: [] },
  );
  assert.deepEqual(sectionFromViews([], undefined, { by: 'company' }), { name: '', ids: [] });
  assert.deepEqual(sectionFromViews(null, undefined, { by: 'company' }), { name: '', ids: [] });
});
