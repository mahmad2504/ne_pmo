import { useEffect, useRef } from 'react';
import { REPORT_FONT_COLORS, pasteReportHtml, sanitizeReportHtml } from '../reportHtml.js';

function inside(root, node) {
  return Boolean(node) && (node === root || root.contains(node));
}

function isList(node) {
  return Boolean(node) && (node.tagName === 'UL' || node.tagName === 'OL');
}

function deepestLi(node, root) {
  let current = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  while (current && current !== root) {
    if (current.tagName === 'LI') return current;
    current = current.parentElement;
  }
  return null;
}

function previousLi(li) {
  let sibling = li.previousElementSibling;
  while (sibling && sibling.tagName !== 'LI') sibling = sibling.previousElementSibling;
  return sibling;
}

function nextLi(li) {
  let sibling = li.nextElementSibling;
  while (sibling && sibling.tagName !== 'LI') sibling = sibling.nextElementSibling;
  return sibling;
}

function rangeCovers(range, node) {
  const bounds = document.createRange();
  bounds.selectNode(node);
  return (
    range.compareBoundaryPoints(Range.START_TO_START, bounds) <= 0 &&
    range.compareBoundaryPoints(Range.END_TO_END, bounds) >= 0
  );
}

function listItemsInSelection(root) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return [];
  const range = selection.getRangeAt(0);
  if (!inside(root, range.startContainer) || !inside(root, range.endContainer)) return [];
  if (range.collapsed) {
    const item = deepestLi(range.startContainer, root);
    return item ? [item] : [];
  }
  const startItem = deepestLi(range.startContainer, root);
  const endItem = deepestLi(range.endContainer, root);
  return [...root.querySelectorAll('li')].filter(
    (item) => item === startItem || item === endItem || rangeCovers(range, item),
  );
}

function trailingList(item, kind) {
  let child = item.lastElementChild;
  while (child && (child.tagName === 'BR' || child.dataset.caret)) child = child.previousElementSibling;
  return child && child.tagName === kind ? child : null;
}

function nestUnderPrevious(item) {
  const previous = previousLi(item);
  const kind = item.parentElement?.tagName;
  if (!previous || (kind !== 'UL' && kind !== 'OL')) return false;
  const nested = trailingList(previous, kind) || document.createElement(kind.toLowerCase());
  if (!nested.parentElement) previous.appendChild(nested);
  nested.appendChild(item);
  return true;
}

function ancestorLi(node, root) {
  let current = node;
  while (current && current !== root) {
    if (current.tagName === 'LI') return current;
    current = current.parentElement;
  }
  return null;
}

function cleanupList(list) {
  if (!list?.parentElement || list.querySelector('li')) return;
  const parent = list.parentElement;
  list.remove();
  if (
    parent.tagName === 'DIV' &&
    parent.parentElement &&
    !parent.textContent.replace(/\u00a0/g, ' ').trim() &&
    !parent.querySelector('ul, ol, br')
  ) {
    parent.remove();
  }
}

function blockFromItem(item) {
  const marker = item.querySelector('[data-caret]');
  const elements = [...item.children].filter((child) => child !== marker);
  const looseText = [...item.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent.replace(/\u00a0/g, ' ').trim(),
  );
  const single =
    !looseText &&
    elements.length === 1 &&
    (elements[0].tagName === 'DIV' || elements[0].tagName === 'P') &&
    !elements[0].querySelector('ul, ol');
  if (single) {
    const block = elements[0];
    if (marker?.parentElement === item) {
      const before = marker.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING;
      if (before) block.insertBefore(marker, block.firstChild);
      else block.appendChild(marker);
    }
    block.remove();
    return block;
  }
  const block = document.createElement('div');
  while (item.firstChild) block.appendChild(item.firstChild);
  return block;
}

function liftOutOfList(item) {
  const list = item.parentElement;
  const parent = list?.parentElement;
  if (!isList(list) || !parent) return false;
  const hadBefore = Boolean(previousLi(item));
  const hadAfter = Boolean(nextLi(item));
  const splitFrom = item.nextSibling;
  const block = blockFromItem(item);
  item.remove();
  if (!list.querySelector('li')) {
    parent.insertBefore(block, list);
    list.remove();
    return true;
  }
  if (!hadBefore) {
    parent.insertBefore(block, list);
    return true;
  }
  if (!hadAfter) {
    parent.insertBefore(block, list.nextSibling);
    return true;
  }
  const rest = document.createElement(list.tagName.toLowerCase());
  let node = splitFrom;
  while (node) {
    const next = node.nextSibling;
    rest.appendChild(node);
    node = next;
  }
  parent.insertBefore(block, list.nextSibling);
  parent.insertBefore(rest, block.nextSibling);
  return true;
}

function outdentItem(item, root) {
  const list = item.parentElement;
  if (!isList(list) || !inside(root, item)) return false;
  const parentItem = ancestorLi(list.parentElement, root);
  if (!parentItem?.parentElement) return liftOutOfList(item);
  parentItem.parentElement.insertBefore(item, parentItem.nextSibling);
  cleanupList(list);
  return true;
}

function insertCaretMarker(root) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!inside(root, range.startContainer)) return null;
  const marker = document.createElement('span');
  marker.dataset.caret = '1';
  const point = range.cloneRange();
  point.collapse(true);
  point.insertNode(marker);
  return marker;
}

function restoreCaret(marker, root) {
  const container = marker.parentNode;
  if (!container) {
    marker.remove();
    root.focus({ preventScroll: true });
    return;
  }
  const next = marker.nextSibling;
  const previous = marker.previousSibling;
  const range = document.createRange();
  if (next?.nodeType === Node.TEXT_NODE) range.setStart(next, 0);
  else if (previous?.nodeType === Node.TEXT_NODE) range.setStart(previous, previous.textContent.length);
  else if (next) range.setStartBefore(next);
  else if (previous) range.setStartAfter(previous);
  else range.setStart(container, 0);
  range.collapse(true);
  marker.remove();
  container.normalize();
  if (document.activeElement !== root) root.focus({ preventScroll: true });
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function changeListLevel(root, direction) {
  const items = listItemsInSelection(root);
  if (!items.length) return false;
  if (direction === 'indent' && !items.some((item) => previousLi(item))) return false;
  const marker = insertCaretMarker(root);
  let changed = false;
  try {
    [...items].reverse().forEach((item) => {
      if (!root.contains(item)) return;
      const did = direction === 'indent' ? nestUnderPrevious(item) : outdentItem(item, root);
      if (did) changed = true;
    });
  } finally {
    if (marker) restoreCaret(marker, root);
  }
  return changed;
}

export default function RichTextEditor({ initialValue, onChange, disabled, label = 'Report' }) {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current) ref.current.innerHTML = sanitizeReportHtml(initialValue);
  }, []);

  function emit() {
    onChange(ref.current?.innerHTML ?? '');
  }

  function onPaste(event) {
    if (disabled) return;
    const data = event.clipboardData;
    if (!data) return;
    const html = data.getData('text/html');
    const text = data.getData('text/plain');
    if (!html && !text) return;
    const clean = pasteReportHtml(html, text);
    if (!clean) return;
    event.preventDefault();
    const inserted = /<[a-z]/i.test(clean)
      ? document.execCommand('insertHTML', false, clean)
      : document.execCommand('insertText', false, clean);
    if (!inserted && ref.current) ref.current.insertAdjacentHTML('beforeend', clean);
    emit();
  }

  function onKeyDown(event) {
    if (disabled || event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const root = ref.current;
    if (!root) return;
    const changed = changeListLevel(root, event.shiftKey ? 'outdent' : 'indent');
    if (changed) emit();
  }

  function run(command) {
    const node = ref.current;
    if (!node || disabled) return;
    node.focus();
    document.execCommand(command);
    emit();
  }

  function runColor(color) {
    const node = ref.current;
    if (!node || disabled) return;
    node.focus();
    const selection = window.getSelection();
    const range = selection && selection.rangeCount ? selection.getRangeAt(0) : null;
    const inEditor = range && inside(node, range.startContainer) && inside(node, range.endContainer);
    if (inEditor && range.collapsed) {
      const span = document.createElement('span');
      span.style.color = color;
      const marker = document.createTextNode('\u200b');
      span.appendChild(marker);
      range.insertNode(span);
      const caret = document.createRange();
      caret.setStart(marker, marker.textContent.length);
      caret.collapse(true);
      selection.removeAllRanges();
      selection.addRange(caret);
      emit();
      return;
    }
    document.execCommand('styleWithCSS', false, true);
    document.execCommand('foreColor', false, color);
    document.execCommand('styleWithCSS', false, false);
    emit();
  }

  return (
    <div className="rich-text">
      <div className="rich-text__toolbar" role="toolbar" aria-label="Formatting">
        <button type="button" aria-label="Bold" disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => run('bold')}>
          <strong>B</strong>
        </button>
        <button type="button" aria-label="Italic" disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => run('italic')}>
          <em>I</em>
        </button>
        <button type="button" aria-label="Bullet list" disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => run('insertUnorderedList')}>
          •
        </button>
        <button type="button" aria-label="Numbered list" disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => run('insertOrderedList')}>
          1.
        </button>
        <div className="rich-text__colors" role="group" aria-label="Font color">
          {REPORT_FONT_COLORS.map((color) => (
            <button
              key={color.value}
              type="button"
              className="rich-text__swatch"
              aria-label={`Font color ${color.name.toLowerCase()}`}
              title={color.name}
              disabled={disabled}
              style={{ backgroundColor: color.value }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runColor(color.value)}
            />
          ))}
        </div>
      </div>
      <div
        ref={ref}
        className="rich-text__box"
        contentEditable={disabled ? 'false' : 'true'}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        onInput={emit}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        suppressContentEditableWarning
      />
    </div>
  );
}
