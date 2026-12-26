const TYPE_ORDER = ['company', 'workstream', 'department'];

function catalogRank(view, rank) {
  const id = Number(view?.id);
  if (rank && rank.has(id)) return rank.get(id);
  return Number.MAX_SAFE_INTEGER;
}

function namedViews(views, rank, kind) {
  const typed = (views || []).filter((view) => view?.kind === kind);
  const sorted = [...typed].sort((left, right) => {
    const rankDiff = catalogRank(left, rank) - catalogRank(right, rank);
    if (rankDiff) return rankDiff;
    return Number(left.id) - Number(right.id);
  });
  const items = [];
  const seen = new Set();
  for (const view of sorted) {
    const name = String(view.name ?? '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    items.push({ id: Number(view.id), name });
  }
  return items;
}

function kindSectionFromViews(views, rank, kind) {
  const items = namedViews(views, rank, kind);
  return { name: items.map((item) => item.name).join('-'), ids: items.map((item) => item.id) };
}

export function sectionOptionsForKind(kind) {
  if (kind === 'company' || kind === 'workstream') return { by: 'department' };
  if (kind === 'department') return { by: 'company' };
  return undefined;
}

export function sectionFromViews(views, rank, options) {
  if (options?.by === 'department' || options?.by === 'company') {
    return kindSectionFromViews(views, rank, options.by);
  }
  const typed = (views || []).filter((view) => TYPE_ORDER.includes(view?.kind));
  const sorted = [...typed].sort((left, right) => {
    const typeDiff = TYPE_ORDER.indexOf(left.kind) - TYPE_ORDER.indexOf(right.kind);
    if (typeDiff) return typeDiff;
    const rankDiff = catalogRank(left, rank) - catalogRank(right, rank);
    if (rankDiff) return rankDiff;
    return Number(left.id) - Number(right.id);
  });

  const buckets = { company: [], workstream: [], department: [] };
  const seen = { company: new Set(), workstream: new Set(), department: new Set() };
  let workstreamExists = false;
  for (const view of sorted) {
    if (view.kind === 'workstream') workstreamExists = true;
    const name = String(view.name ?? '').trim();
    if (!name || seen[view.kind].has(name)) continue;
    seen[view.kind].add(name);
    buckets[view.kind].push({ id: Number(view.id), name });
  }

  const head = buckets.company;
  const tail = workstreamExists ? buckets.workstream : buckets.department;
  const headName = head.map((item) => item.name).join('-');
  const tailName = tail.map((item) => item.name).join('-');
  const name = headName && tailName ? `${headName}/${tailName}` : (headName || tailName);
  return { name, ids: [...head, ...tail].map((item) => item.id) };
}

function positionOf(view) {
  const raw = view?.position;
  if (raw == null || raw === '') return Number.MAX_SAFE_INTEGER;
  const value = Number(raw);
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}

function compareSections(left, right, rank) {
  const length = Math.min(left.ids.length, right.ids.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (rank.get(left.ids[index]) ?? 0) - (rank.get(right.ids[index]) ?? 0);
    if (diff) return diff;
  }
  return left.ids.length - right.ids.length;
}

export function rankByPosition(views) {
  const byId = new Map();
  for (const view of views || []) {
    const id = Number(view?.id);
    if (!Number.isFinite(id)) continue;
    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, view);
      continue;
    }
    if (positionOf(existing) === Number.MAX_SAFE_INTEGER && positionOf(view) !== Number.MAX_SAFE_INTEGER) {
      byId.set(id, { ...existing, position: view.position });
    }
  }
  const ordered = [...byId.entries()].sort((left, right) => {
    const diff = positionOf(left[1]) - positionOf(right[1]);
    if (diff) return diff;
    return left[0] - right[0];
  });
  const rank = new Map();
  ordered.forEach(([id], index) => rank.set(id, index));
  return rank;
}

export function groupBySection(items, viewsOf, rank, options) {
  const buckets = new Map();
  const unheaded = [];
  for (const item of items || []) {
    const section = sectionFromViews(viewsOf(item), rank, options);
    if (!section.name) {
      unheaded.push(item);
      continue;
    }
    let bucket = buckets.get(section.name);
    if (!bucket) {
      bucket = { id: section.name, name: section.name, ids: section.ids, rows: [] };
      buckets.set(section.name, bucket);
    }
    bucket.rows.push(item);
  }
  return {
    unheaded,
    sections: [...buckets.values()].sort((left, right) => compareSections(left, right, rank)),
  };
}
