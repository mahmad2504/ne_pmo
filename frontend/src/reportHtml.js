const ALLOWED = new Set(['p', 'div', 'br', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li']);
const DROP = new Set(['script', 'style']);

export const REPORT_FONT_COLORS = [
  { name: 'Red', value: '#dc2626' },
  { name: 'Orange', value: '#ea580c' },
  { name: 'Green', value: '#16a34a' },
  { name: 'Blue', value: '#2563eb' },
  { name: 'Purple', value: '#7c3aed' },
];

const FONT_COLOR_VALUES = new Set(REPORT_FONT_COLORS.map((color) => color.value));
const COLOR_TAGS = new Set(['p', 'div', 'li', 'strong', 'b', 'em', 'i']);

function normalizeFontColor(raw) {
  if (!raw) return null;
  const value = String(raw).trim().toLowerCase().replace(/!important/gi, '').replace(/\s+/g, ' ').trim();
  const compact = value.replace(/\s/g, '');
  if (FONT_COLOR_VALUES.has(compact)) return compact;
  if (/^#[0-9a-f]{3}$/.test(compact)) {
    const expanded = `#${compact[1]}${compact[1]}${compact[2]}${compact[2]}${compact[3]}${compact[3]}`;
    return FONT_COLOR_VALUES.has(expanded) ? expanded : null;
  }
  const rgb = value.match(
    /^rgba?\(\s*(\d{1,3})\s*(?:,|\s)\s*(\d{1,3})\s*(?:,|\s)\s*(\d{1,3})\s*(?:(?:,|\/)\s*[\d.]+%?\s*)?\)$/i,
  );
  if (!rgb) return null;
  const hex = [rgb[1], rgb[2], rgb[3]].map((part) => {
    const number = Number(part);
    if (number > 255) return '';
    return number.toString(16).padStart(2, '0');
  }).join('');
  const normalized = `#${hex}`;
  return FONT_COLOR_VALUES.has(normalized) ? normalized : null;
}

function declaredStyleColor(el) {
  const style = el.getAttribute('style') || '';
  if (/url\s*\(|expression\s*\(|javascript\s*:/i.test(style)) return null;
  const declared = [...style.matchAll(/(?:^|;)\s*color\s*:\s*([^;]+)/gi)];
  if (!declared.length) return null;
  return normalizeFontColor(declared[declared.length - 1][1]);
}

function fontColorOf(el) {
  const tag = el.tagName.toLowerCase();
  if (tag === 'font') return normalizeFontColor(el.getAttribute('color'));
  if (tag === 'span' || COLOR_TAGS.has(tag)) return declaredStyleColor(el);
  return null;
}

function escapeText(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serialize(node) {
  let html = '';
  let text = '';
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const value = (child.textContent || '').replace(/\u200b/g, '');
      html += escapeText(value);
      text += value;
      return;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return;
    const tag = child.tagName.toLowerCase();
    if (DROP.has(tag)) return;
    const inner = serialize(child);
    text += inner.text;
    const color = fontColorOf(child);
    const visible = inner.text.replace(/\u00a0/g, ' ').trim() || /<br>/i.test(inner.html);
    if (tag === 'span' || tag === 'font') {
      if (color) {
        if (visible) html += `<span style="color:${color}">${inner.html}</span>`;
        return;
      }
      html += inner.html;
      return;
    }
    if (!ALLOWED.has(tag)) {
      html += inner.html;
      return;
    }
    if (tag === 'br') {
      html += '<br>';
      return;
    }
    const innerHtml = color && visible ? `<span style="color:${color}">${inner.html}</span>` : inner.html;
    html += `<${tag}>${innerHtml}</${tag}>`;
  });
  return { html, text };
}

const NUMBERED = /^\d{1,3}[.)](?:[\u00a0\s])+/;
const LETTERED = /^(?:[A-Za-z]|[ivx]{1,4}|[IVX]{1,4})[.)](?:[\u00a0\s])+/;
const BULLET_GLYPH = /^(?:[•·●○▪▫◦‣⁃]|[\uE000-\uF8FF])(?:[\u00a0\s])*/;
const BULLET_ASCII = /^[-*–—](?:[\u00a0\s])+/;
const MARKERS = [
  { kind: 'ol', pattern: NUMBERED },
  { kind: 'ul', pattern: BULLET_GLYPH },
  { kind: 'ul', pattern: BULLET_ASCII },
];

function matchMarker(value, letters = false) {
  const text = String(value || '');
  const leading = text.match(/^(?:[\u00a0\s])+/)?.[0].length ?? 0;
  const body = text.slice(leading);
  const patterns = letters ? [{ kind: 'ol', pattern: LETTERED }, ...MARKERS] : MARKERS;
  for (const marker of patterns) {
    const found = body.match(marker.pattern);
    if (found) return { kind: marker.kind, prefix: leading + found[0].length };
  }
  return null;
}

function unwrapWordConditionals(html) {
  return String(html || '')
    .replace(/<!--\[if[\s\S]*?\]-->/gi, '')
    .replace(/<!\[if[\s\S]*?\]>/gi, '')
    .replace(/<!--\[endif\]-->/gi, '')
    .replace(/<!\[endif\]-->/gi, '');
}

function isMsoList(el) {
  const hint = `${el.getAttribute('class') || ''} ${el.getAttribute('style') || ''}`;
  return /MsoListParagraph/i.test(hint) || /mso-list\s*:/i.test(hint);
}

function isListBlock(el) {
  const tag = el.tagName.toLowerCase();
  if (!['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag)) return false;
  if (el.querySelector('p, div, ul, ol, h1, h2, h3, h4, h5, h6')) return false;
  return isMsoList(el) || matchMarker(el.textContent || '') != null;
}

function levelOf(el) {
  const style = el.getAttribute('style') || '';
  const match = style.match(/mso-list\s*:[^;"']*level\s*(\d+)/i);
  return match ? Number(match[1]) : 1;
}

function stripIgnoreSpans(el) {
  [...el.querySelectorAll('span')].forEach((span) => {
    if (/mso-list\s*:\s*Ignore/i.test(span.getAttribute('style') || '')) span.remove();
  });
}

function consumePrefix(node, count) {
  if (count <= 0) return 0;
  if (node.nodeType === Node.TEXT_NODE) {
    const value = node.textContent || '';
    const take = Math.min(count, value.length);
    node.textContent = value.slice(take);
    return count - take;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return count;
  [...node.childNodes].forEach((child) => {
    count = consumePrefix(child, count);
  });
  return count;
}

function pruneEmpty(el) {
  [...el.childNodes].forEach((child) => {
    if (child.nodeType === Node.ELEMENT_NODE) pruneEmpty(child);
  });
  [...el.childNodes].forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE && !(child.textContent || '').length) {
      child.remove();
      return;
    }
    if (child.nodeType !== Node.ELEMENT_NODE || child.tagName.toLowerCase() === 'br') return;
    const text = (child.textContent || '').replace(/\u00a0/g, ' ').trim();
    if (!text && !child.querySelector('br')) child.remove();
  });
}

function describeItem(el) {
  const letters = isMsoList(el);
  const kind = matchMarker(el.textContent || '', letters)?.kind || 'ul';
  const clone = el.cloneNode(true);
  stripIgnoreSpans(clone);
  const matched = matchMarker(clone.textContent || '', letters);
  if (matched) consumePrefix(clone, matched.prefix);
  pruneEmpty(clone);
  const serialized = serialize(clone);
  return { kind, level: levelOf(el), html: serialized.html, text: serialized.text };
}

function takeItems(items, level, start, kind) {
  const list = document.createElement(kind);
  let index = start;
  while (index < items.length) {
    const item = items[index];
    if (item.level < level) break;
    if (item.level > level) {
      const [nested, next] = takeItems(items, item.level, index, item.kind);
      const last = list.lastElementChild;
      if (last) last.appendChild(nested);
      else {
        const holder = document.createElement('li');
        holder.appendChild(nested);
        list.appendChild(holder);
      }
      index = next;
      continue;
    }
    if (item.kind !== kind) break;
    const li = document.createElement('li');
    li.innerHTML = item.html;
    list.appendChild(li);
    index += 1;
  }
  return [list, index];
}

function buildRun(elements) {
  const items = elements
    .map((el) => describeItem(el))
    .filter((item) => item.text.replace(/\u00a0/g, ' ').trim());
  if (!items.length) return document.createDocumentFragment();
  const min = Math.min(...items.map((item) => item.level));
  items.forEach((item) => {
    item.level -= min - 1;
  });
  const fragment = document.createDocumentFragment();
  let index = 0;
  while (index < items.length) {
    const [list, next] = takeItems(items, items[index].level, index, items[index].kind);
    if (list.children.length) fragment.appendChild(list);
    if (next <= index) break;
    index = next;
  }
  return fragment;
}

function isBlankText(node) {
  return node.nodeType === Node.TEXT_NODE && !(node.textContent || '').replace(/\u00a0/g, ' ').trim();
}

function convertLists(root) {
  const children = [...root.childNodes];
  const fragment = document.createDocumentFragment();
  let index = 0;
  while (index < children.length) {
    const child = children[index];
    if (isBlankText(child)) {
      fragment.appendChild(child);
      index += 1;
      continue;
    }
    if (child.nodeType === Node.ELEMENT_NODE && isListBlock(child)) {
      const run = [];
      while (index < children.length) {
        const current = children[index];
        if (isBlankText(current)) {
          index += 1;
          continue;
        }
        if (current.nodeType === Node.ELEMENT_NODE && isListBlock(current)) {
          run.push(current);
          index += 1;
          continue;
        }
        break;
      }
      fragment.appendChild(buildRun(run));
      continue;
    }
    if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = child.tagName.toLowerCase();
      if (tag !== 'ul' && tag !== 'ol') convertLists(child);
    }
    fragment.appendChild(child);
    index += 1;
  }
  root.replaceChildren(...fragment.childNodes);
}

function linesToHtml(plain) {
  const lines = String(plain || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const parts = [];
  let current = null;
  function flush() {
    if (!current) return;
    const items = current.items.map((item) => `<li>${escapeText(item)}</li>`).join('');
    parts.push(`<${current.kind}>${items}</${current.kind}>`);
    current = null;
  }
  lines.forEach((line) => {
    const matched = matchMarker(line);
    if (matched) {
      if (!current || current.kind !== matched.kind) {
        flush();
        current = { kind: matched.kind, items: [] };
      }
      current.items.push(line.slice(matched.prefix).trim());
      return;
    }
    flush();
    if (line.trim()) parts.push(`<p>${escapeText(line)}</p>`);
    else if (parts.length) parts.push('<br>');
  });
  flush();
  return parts.join('');
}

function plainLooksLikeList(plain) {
  return String(plain || '').split(/\r?\n/).some((line) => matchMarker(line));
}

export function pasteReportHtml(html, plain) {
  const source = unwrapWordConditionals(html);
  const text = String(plain || '');
  if (/<[a-z!/]/i.test(source)) {
    const doc = new DOMParser().parseFromString(source, 'text/html');
    convertLists(doc.body);
    if (doc.body.querySelector('ul, ol')) return sanitizeReportHtml(doc.body.innerHTML);
    if (plainLooksLikeList(text)) return sanitizeReportHtml(linesToHtml(text));
    return sanitizeReportHtml(doc.body.innerHTML);
  }
  if (!text) return '';
  if (plainLooksLikeList(text)) return sanitizeReportHtml(linesToHtml(text));
  return sanitizeReportHtml(text);
}

export function sanitizeReportHtml(value) {
  const source = String(value ?? '');
  if (!source.trim()) return '';
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const { html, text } = serialize(doc.body);
  if (!text.replace(/\u00a0/g, ' ').trim()) return '';
  if (!/<[a-z]/i.test(html)) return text.replace(/\u00a0/g, ' ').trim();
  return html.trim();
}

export function reportHasText(value) {
  return sanitizeReportHtml(value) !== '';
}

function visibleText(node) {
  return (node.textContent || '').replace(/\u200b/g, '').replace(/\u00a0/g, ' ').trim();
}

function isBlankBlock(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const tag = node.tagName.toLowerCase();
  if (tag === 'br') return true;
  return !visibleText(node);
}

function htmlOf(nodes) {
  const holder = document.createElement('div');
  nodes.forEach((node) => holder.appendChild(node));
  return serialize(holder).html.trim();
}

function firstVisibleIndex(nodes) {
  let index = 0;
  while (index < nodes.length && !visibleText(nodes[index])) index += 1;
  return index;
}

export function splitReportHtml(value) {
  const source = String(value ?? '');
  if (!/<[a-z]/i.test(source)) return null;
  const clean = sanitizeReportHtml(source);
  if (!clean || !/<[a-z]/i.test(clean)) return { plain: clean || '' };
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  const nodes = [...doc.body.childNodes];
  // Empty tags before the first words do not render a line, so they are not the preview break.
  const start = firstVisibleIndex(nodes);
  if (start >= nodes.length) return { plain: '' };
  const splitAt = nodes.findIndex((node, index) => index > start && isBlankBlock(node));
  if (splitAt === -1) {
    return { lead: start === 0 ? clean : htmlOf(nodes.slice(start)), rest: '' };
  }
  let restStart = splitAt + 1;
  while (restStart < nodes.length && (isBlankBlock(nodes[restStart]) || !visibleText(nodes[restStart]))) {
    restStart += 1;
  }
  return {
    lead: htmlOf(nodes.slice(start, splitAt)),
    rest: htmlOf(nodes.slice(restStart)),
  };
}
