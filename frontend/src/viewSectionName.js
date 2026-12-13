const TYPE_ORDER = ['company', 'workstream', 'department'];

function catalogRank(view, rank) {
  const id = Number(view?.id);
  if (rank && rank.has(id)) return rank.get(id);
  return Number.MAX_SAFE_INTEGER;
}

export function sectionFromViews(views, rank) {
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
