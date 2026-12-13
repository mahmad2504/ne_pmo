import assert from 'node:assert/strict';
import test from 'node:test';

import { sectionFromViews } from './viewSectionName.js';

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
