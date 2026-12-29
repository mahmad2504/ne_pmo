import { splitReportHtml } from './reportHtml.js';
import { groupBySection, rankByPosition, sectionOptionsForKind } from './viewSectionName.js';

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
    p.heading-note {
      margin: 0 0 14px 17px;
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
    td:has(> .tag) {
      text-align: left;
      vertical-align: middle;
    }
    .tag {
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      width: fit-content;
      max-width: 100%;
      padding: 5px 12px;
      border-radius: 8px;
      background: var(--badge);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.3;
      color: #0F172A;
      white-space: nowrap;
      cursor: pointer;
      vertical-align: middle;
      transition: background-color 0.15s ease;
    }
    .tag.sw { --badge: #ccfbf1; }
    .tag.dv { --badge: #e0e7ff; }
    .tag.ai { --badge: #e0f2fe; }
    .tag.na { --badge: #dcfce7; }
    .tag:hover { background: color-mix(in srgb, var(--badge) 86%, #0F172A); }
    .tag a {
      position: relative;
      color: #0F172A;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
    }
    .tag a::after {
      content: "";
      position: absolute;
      inset: -5px -12px;
    }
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
    .status-stack { display: flex; flex-direction: column; background: inherit; }
    .status-lead {
      line-height: 1.45;
      max-height: calc(1.45em * 4);
      overflow: hidden;
      background: inherit;
    }
    .status-lead.is-open { max-height: none; overflow: visible; }
    .status-copy { display: inline; font-weight: 400; white-space: pre-wrap; }
    .status-copy--blocks { display: block; white-space: normal; }
    .status-rest { display: none; font-weight: 400; white-space: normal; }
    .status-copy p,
    .status-copy div,
    .status-rest p,
    .status-rest div,
    .status-dialog-lead p,
    .status-dialog-lead div,
    .status-dialog-rest p,
    .status-dialog-rest div { margin: 0; }
    .status-copy ul,
    .status-copy ol,
    .status-rest ul,
    .status-rest ol,
    .status-dialog-lead ul,
    .status-dialog-lead ol,
    .status-dialog-rest ul,
    .status-dialog-rest ol { margin: 0.35em 0; padding-inline-start: 1.25em; }
    .status-copy ul,
    .status-rest ul,
    .status-dialog-lead ul,
    .status-dialog-rest ul { list-style: disc; }
    .status-copy ol,
    .status-rest ol,
    .status-dialog-lead ol,
    .status-dialog-rest ol { list-style: decimal; }
    .status-copy li,
    .status-rest li,
    .status-dialog-lead li,
    .status-dialog-rest li { display: list-item; }
    .status-copy strong,
    .status-copy b,
    .status-rest strong,
    .status-rest b,
    .status-dialog-lead strong,
    .status-dialog-lead b,
    .status-dialog-rest strong,
    .status-dialog-rest b { font-weight: 700; }
    .status-copy em,
    .status-copy i,
    .status-rest em,
    .status-rest i,
    .status-dialog-lead em,
    .status-dialog-lead i,
    .status-dialog-rest em,
    .status-dialog-rest i { font-style: italic; }
    .status-more-wrap,
    .desc-more-wrap { display: none; }
    .status-lead.is-linked .status-more-wrap,
    .desc-lead.is-linked .desc-more-wrap,
    .desc-lead.is-overflow .desc-more-wrap { display: inline; }
    .more-tail { white-space: nowrap; }
    .report-clip { display: none !important; }
    button.status-more,
    button.desc-more {
      border: 0;
      padding: 0;
      background: none;
      color: #1d4ed8;
      font: inherit;
      font-style: normal;
      font-weight: 600;
      line-height: inherit;
      vertical-align: baseline;
      cursor: pointer;
      text-decoration: underline;
    }
    .desc-lead {
      line-height: 1.45;
      max-height: calc(1.45em * 4);
      overflow: hidden;
    }
    .desc-lead.is-open { max-height: none; overflow: visible; }
    .desc-copy { white-space: pre-wrap; }
    .status-week-note { margin: 8px 0 0; font-size: 12px; font-weight: 400; }
    .status-files { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 8px; }
    .status-files a { color: #1d4ed8; }
    .work-risk-mark { margin: 0 0 4px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
    .view-section > h2 {
      margin: 28px 0 12px;
      padding: 0;
      border-left: 5px solid var(--navy-2);
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.01em;
      color: var(--navy-2);
    }
    button.section-toggle {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      margin: 0;
      padding: 8px 0 8px 12px;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 600;
      letter-spacing: -0.01em;
      text-align: left;
      cursor: pointer;
    }
    button.section-toggle .chevron { font-size: 12px; line-height: 1; }
    .view-section:not(.is-open) > table { display: none; }
    tbody tr:nth-child(even) { background: var(--wash); }
    tbody tr:not(.sub) td:first-child { font-weight: 600; }
    tr.sub { display: none; }
    tr.sub.is-open { display: table-row; }
    button.expand, button.expand-sections, button.collapse-sections {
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
    .status-dialog {
      padding: 22px 24px 28px;
      color: var(--ink);
      font-size: 15px;
      font-weight: 400;
      line-height: 1.55;
    }
    .status-dialog-lead,
    .status-dialog-rest { white-space: pre-wrap; }
    .status-dialog-rest { margin-top: 14px; }
    button.status-details {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-top: 16px;
      padding: 7px 12px 7px 10px;
      border: 1px solid #222;
      background: #fff;
      color: var(--navy);
      font: inherit;
      font-weight: 700;
      line-height: 1.2;
      cursor: pointer;
    }
    button.status-details .play {
      width: 0;
      height: 0;
      border-style: solid;
      border-width: 5px 0 5px 9px;
      border-color: transparent transparent transparent #1d4ed8;
    }
    button.status-details[aria-expanded="true"] .play {
      border-width: 9px 5px 0 5px;
      border-color: #1d4ed8 transparent transparent transparent;
    }
    .sub-toggle { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 18px; }
    button.expand-sections, button.collapse-sections { border: 1px solid var(--navy-2); padding: 6px 12px; color: var(--navy); font-size: 13px; }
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
      button.print, .sub-toggle, button.expand, .shared-backdrop, .status-more-wrap, .desc-more-wrap { display: none !important; }
      .status-copy .report-clip { display: revert !important; }
      tr.sub { display: table-row; }
      .status-lead, .status-lead.is-open, .status-lead.is-overflow { max-height: none; overflow: visible; }
      .desc-lead, .desc-lead.is-open, .desc-lead.is-overflow {
        max-height: calc(1.45em * 4);
        overflow: hidden;
      }
      .status-rest { display: block; margin-top: 0.8em; }
      .view-section:not(.is-open) > table { display: table; }
      button.section-toggle .chevron { display: none; }
      button.section-toggle { cursor: default; }
      .page > header, .view-section > h2, th, .kpi, td.st { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    }
`;

const REPORT_SCRIPT = `
    function statusRowVisible(el) {
      const row = el.closest('tr');
      if (row && row.classList.contains('sub') && !row.classList.contains('is-open')) return false;
      const section = el.closest('.view-section');
      if (section && !section.classList.contains('is-open')) return false;
      return true;
    }
    function markClipNode(node) {
      if (!node) return;
      if (node.nodeType === 1) {
        node.classList.add('report-clip');
        return;
      }
      if (node.nodeType !== 3 || !node.textContent) return;
      const span = document.createElement('span');
      span.className = 'report-clip';
      node.replaceWith(span);
      span.append(node);
    }
    function hideAfterNode(node, root) {
      let current = node;
      while (current && current !== root) {
        let sib = current.nextSibling;
        while (sib) {
          const next = sib.nextSibling;
          markClipNode(sib);
          sib = next;
        }
        current = current.parentNode;
      }
    }
    function clipAfter(root, keep) {
      if (keep <= 0) {
        [...root.childNodes].forEach(markClipNode);
        return;
      }
      const nodes = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) nodes.push(node);
      let remaining = keep;
      let previous = null;
      for (const textNode of nodes) {
        const len = textNode.textContent.length;
        if (remaining >= len) {
          remaining -= len;
          if (len) previous = textNode;
          continue;
        }
        if (remaining === 0) {
          if (previous) hideAfterNode(previous, root);
          else {
            markClipNode(textNode);
            hideAfterNode(textNode, root);
          }
          return;
        }
        textNode.splitText(remaining);
        hideAfterNode(textNode, root);
        return;
      }
    }
    function visibleTextNodes(root) {
      const nodes = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.parentElement && node.parentElement.closest('.report-clip')) continue;
        nodes.push(node);
      }
      return nodes;
    }
    function glueTail(copy, more) {
      const tail = document.createElement('span');
      tail.className = 'more-tail';
      const nodes = visibleTextNodes(copy);
      let last = null;
      for (const textNode of nodes) {
        if (textNode.textContent.trim()) last = textNode;
      }
      if (!last) {
        tail.append(more);
        copy.append(tail);
        return;
      }
      const original = last.textContent;
      let end = original.length;
      while (end > 0 && original[end - 1].trim() === '') end -= 1;
      let splitAt = end;
      while (splitAt > 0 && original[splitAt - 1].trim() !== '') splitAt -= 1;
      const prefix = original.slice(0, splitAt);
      const word = original.slice(splitAt, end);
      last.textContent = prefix;
      tail.append(document.createTextNode(word), document.createTextNode(' '), more);
      if (prefix) last.after(tail);
      else {
        last.before(tail);
        last.remove();
      }
      let extra = tail.nextSibling;
      while (extra && extra.nodeType === 1 && extra.tagName === 'BR') {
        extra.classList.add('report-clip');
        extra = extra.nextSibling;
      }
    }
    function fitStatusLead(el) {
      if (!statusRowVisible(el)) return;
      const copy = el.querySelector('.status-copy, .desc-copy');
      const more = el.querySelector('.status-more-wrap, .desc-more-wrap');
      if (!copy || !more) return;
      const line = parseFloat(getComputedStyle(el).lineHeight);
      if (!line) return;
      if (copy.dataset.sourceHtml == null) {
        if (copy.contains(more)) more.remove();
        copy.dataset.sourceHtml = copy.innerHTML;
      }
      const hasRest = el.dataset.hasRest === 'true';
      function restore() {
        if (more.parentNode) more.remove();
        copy.innerHTML = copy.dataset.sourceHtml;
      }
      function lineTops(root) {
        const tops = new Set();
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (!node.textContent.trim()) continue;
          if (node.parentElement && node.parentElement.closest('.report-clip')) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) {
            if (rect.width > 0 && rect.height > 0) tops.add(Math.round(rect.top));
          }
        }
        return tops;
      }
      function placedOk() {
        const tail = copy.querySelector('.more-tail');
        const button = tail && tail.querySelector('button');
        if (button && tail) {
          const word = [...tail.childNodes].find((item) => item.nodeType === 3 && item.textContent.trim());
          if (word) {
            const end = word.textContent.trimEnd().length;
            if (end) {
              const wordTop = () => {
                const range = document.createRange();
                range.setStart(word, end - 1);
                range.setEnd(word, end);
                return range.getBoundingClientRect().top;
              };
              if (Math.abs(wordTop() - button.getBoundingClientRect().top) > 2) return false;
            }
          }
        }
        return lineTops(copy).size <= 4;
      }
      restore();
      const overflow = lineTops(copy).size > 4;
      const linked = overflow || hasRest;
      el.classList.add('is-open');
      el.classList.toggle('is-overflow', overflow);
      el.classList.toggle('is-linked', linked);
      if (!linked) {
        el.append(more);
        return;
      }
      const full = (() => {
        let text = '';
        const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) text += node.textContent;
        return text;
      })();
      const total = full.length;
      function snap(length) {
        if (length >= total) return total;
        let end = length;
        const spaceAt = (index) => {
          const ch = full[index];
          return !ch || ch.trim() === '';
        };
        if (end > 0 && !spaceAt(end - 1) && !spaceAt(end)) {
          while (end > 0 && !spaceAt(end - 1)) end -= 1;
        }
        while (end > 0 && spaceAt(end - 1)) end -= 1;
        return end;
      }
      function apply(length) {
        restore();
        const keep = snap(length);
        if (keep < total) clipAfter(copy, keep);
        glueTail(copy, more);
        return placedOk();
      }
      if (apply(total)) {
        el.classList.toggle('is-overflow', false);
        return;
      }
      el.classList.add('is-overflow', 'is-linked');
      let lo = 0;
      let hi = Math.max(0, total - 1);
      let best = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (apply(mid)) {
          best = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      apply(best);
      el.classList.add('is-open', 'is-overflow', 'is-linked');
    }
    function fitStatusLeads(root) {
      const scope = root && root.querySelectorAll ? root : document;
      scope.querySelectorAll('.status-lead, .desc-lead').forEach(fitStatusLead);
    }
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
      if (open && row) fitStatusLeads(row.parentElement);
    }
    document.querySelectorAll('button.expand').forEach((button) => {
      button.addEventListener('click', () => setOpen(button, button.getAttribute('aria-expanded') !== 'true'));
    });
    function setSectionOpen(section, open) {
      section.classList.toggle('is-open', open);
      const button = section.querySelector('.section-toggle');
      if (!button) return;
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      const chevron = button.querySelector('.chevron');
      if (chevron) chevron.textContent = open ? '▼' : '▶';
    }
    document.querySelectorAll('button.section-toggle').forEach((button) => {
      button.addEventListener('click', () => {
        const section = button.closest('.view-section');
        if (!section) return;
        setSectionOpen(section, !section.classList.contains('is-open'));
        if (section.classList.contains('is-open')) fitStatusLeads(section);
      });
    });
    document.querySelector('.expand-sections')?.addEventListener('click', () => {
      document.querySelectorAll('.view-section').forEach((section) => setSectionOpen(section, true));
      fitStatusLeads(document);
    });
    document.querySelector('.collapse-sections')?.addEventListener('click', () => {
      document.querySelectorAll('.view-section').forEach((section) => setSectionOpen(section, false));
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
      dialogBody.className = '';
      dialogBody.replaceChildren();
      const table = document.createElement('table');
      table.className = 'project-people';
      table.innerHTML = '<thead><tr><th>Name</th><th>Job title</th><th class="num">Utilization</th></tr></thead>';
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
        const titleCell = document.createElement('td');
        titleCell.textContent = person.job_title || '';
        const utilizationCell = document.createElement('td');
        utilizationCell.className = 'num';
        utilizationCell.textContent = person.utilization_percent + '%';
        row.append(nameCell, titleCell, utilizationCell);
        tbody.append(row);
      }
      if (!people.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 3;
        cell.textContent = 'No resources.';
        row.append(cell);
        tbody.append(row);
      }
      table.append(tbody);
      dialogBody.append(table);
      dialog.hidden = false;
    }
    function openStatus(key) {
      if (!dialog || !dialogTitle || !dialogBody) return;
      const item = (listData.statuses && listData.statuses[key]) || null;
      if (!item) return;
      dialogTitle.textContent = 'Status — ' + (item.name || '');
      dialogBody.className = 'status-dialog';
      dialogBody.replaceChildren();
      const lead = document.createElement('div');
      lead.className = 'status-dialog-lead';
      lead.innerHTML = item.lead || '';
      dialogBody.append(lead);
      const restHtml = item.rest || '';
      if (restHtml.trim()) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'status-details';
        toggle.setAttribute('aria-expanded', 'false');
        const icon = document.createElement('span');
        icon.className = 'play';
        icon.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.textContent = 'Show details';
        toggle.append(icon, label);
        const rest = document.createElement('div');
        rest.className = 'status-dialog-rest';
        rest.hidden = true;
        rest.innerHTML = restHtml;
        toggle.addEventListener('click', () => {
          const open = rest.hidden;
          rest.hidden = !open;
          toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
          label.textContent = open ? 'Hide details' : 'Show details';
        });
        dialogBody.append(toggle, rest);
      }
      const files = Array.isArray(item.files) ? item.files : [];
      if (files.length) {
        const list = document.createElement('div');
        list.className = 'status-files';
        for (const file of files) {
          const link = document.createElement('a');
          link.href = file.href || '';
          link.target = '_blank';
          link.textContent = file.filename || 'Attachment';
          list.append(link);
        }
        dialogBody.append(list);
      }
      dialog.hidden = false;
    }
    function openDescription(key) {
      if (!dialog || !dialogTitle || !dialogBody) return;
      const item = (listData.descriptions && listData.descriptions[key]) || null;
      if (!item) return;
      dialogTitle.textContent = 'Description — ' + (item.name || '');
      dialogBody.className = 'status-dialog';
      dialogBody.replaceChildren();
      const body = document.createElement('div');
      body.className = 'status-dialog-lead';
      body.textContent = item.text || '';
      dialogBody.append(body);
      dialog.hidden = false;
    }
    document.body.addEventListener('click', (event) => {
      const button = event.target.closest && event.target.closest('.count-btn');
      if (button) {
        event.preventDefault();
        openResources(button.dataset.key, button.dataset.label || '');
        return;
      }
      const statusButton = event.target.closest && event.target.closest('.status-more-wrap');
      if (statusButton) {
        event.preventDefault();
        const statusKey = statusButton.querySelector('.status-more')?.dataset.statusKey;
        if (statusKey) openStatus(statusKey);
        return;
      }
      const descButton = event.target.closest && event.target.closest('.desc-more-wrap');
      if (descButton) {
        event.preventDefault();
        const descKey = descButton.querySelector('.desc-more')?.dataset.descKey;
        if (descKey) openDescription(descKey);
        return;
      }
      if (!dialog || dialog.hidden) return;
      if (event.target.closest('.status-details')) return;
      if (event.target.closest('.shared-close') || event.target === dialog) dialog.hidden = true;
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && dialog && !dialog.hidden) dialog.hidden = true;
    });
    function restoreReportText() {
      document.querySelectorAll('.status-copy').forEach((copy) => {
        if (copy.dataset.sourceHtml == null) return;
        const lead = copy.closest('.status-lead');
        const more = lead && lead.querySelector('.status-more-wrap');
        if (more) more.remove();
        copy.innerHTML = copy.dataset.sourceHtml;
        if (more && lead) lead.append(more);
      });
    }
    fitStatusLeads(document);
    window.addEventListener('resize', () => fitStatusLeads(document));
    window.addEventListener('beforeprint', restoreReportText);
    window.addEventListener('afterprint', () => fitStatusLeads(document));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitStatusLeads(document));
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

export function reportingDate(day, now = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!match) return new Date(now.getTime());
  const when = new Date(now.getTime());
  when.setFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return when;
}

export async function ensureExportFolderFree(parent, name) {
  try {
    await parent.getDirectoryHandle(name);
  } catch (err) {
    if (err?.name === 'NotFoundError') return;
    if (err?.name === 'TypeMismatchError') {
      throw new Error(`A file named ${name} already exists in ${parent.name}.`);
    }
    throw err;
  }
  throw new Error(`A folder named ${name} already exists in ${parent.name}.`);
}

export async function createExportFolder(parent, name) {
  await ensureExportFolderFree(parent, name);
  return parent.getDirectoryHandle(name, { create: true });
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

function viewsByWorkforceReach(views) {
  return [...(views || [])].sort(
    (a, b) => (b.engineers || []).length - (a.engineers || []).length,
  );
}

function groupLabel(group) {
  const description = group?.description && String(group.description).trim();
  if (description) return description;
  const name = group?.name || 'Group';
  return name === 'No group' ? 'Workstreams' : name;
}

function isWorkstreamHeading(label) {
  return /^workstreams?$/i.test(String(label || '').trim());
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

const WORKSTREAMS_NOTE = 'Note: Only key workstreams of potential interest are highlighted here. For a complete overview of all workstreams, please refer to the individual team reports.';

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
    const sectionViews = distribution ? viewsByWorkforceReach(group.views) : (group.views || []);
    const rows = sectionViews.map((view) => {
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
    const headingNote = isWorkstreamHeading(label)
      ? `<p class="heading-note">${escapeHtml(WORKSTREAMS_NOTE)}</p>\n      `
      : '';
    return `<h2>${escapeHtml(label)}</h2>
      ${headingNote}<table>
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

function statusKey(id) {
  return `status-${id}`;
}

function splitStatus(text) {
  const normalized = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const splitAt = lines.findIndex((line) => line.trim() === '');
  if (splitAt === -1) return { lead: normalized.trim(), rest: '' };
  const lead = lines.slice(0, splitAt).join('\n').trim();
  const rest = lines.slice(splitAt + 1).join('\n').replace(/^\n+/, '').trim();
  return { lead, rest };
}

function resourceRecords(people) {
  return (people || []).map((person) => {
    const row = {
      id: person.id,
      name: person.name,
      utilization_percent: Number(person.utilization_percent) || 0,
    };
    if (person.department_name) row.department = person.department_name;
    if (person.designation_name) row.job_title = person.designation_name;
    return row;
  });
}

function resourceCell(people, key, label) {
  const rows = people || [];
  if (!rows.length) return '0';
  return `<button type="button" class="count-btn" data-kind="resources" data-key="${escapeHtml(key)}" data-label="${escapeHtml(label)}">${rows.length}</button>`;
}

function safeAttachmentName(filename, kind) {
  const fallback = kind === 'pdf' ? 'file.pdf' : 'image';
  return String(filename || '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || fallback;
}

function attachmentFileName(item) {
  return `${item.report_id}-${item.kind}-${item.id}-${safeAttachmentName(item.filename, item.kind)}`;
}

function attachmentEntries(project) {
  return (project?.attachments || []).map((item) => ({
    href: `attachments/${encodeURIComponent(attachmentFileName(item))}`,
    filename: item.filename || safeAttachmentName('', item.kind),
    name: attachmentFileName(item),
    projectId: item.project_id,
    reportId: item.report_id,
    id: item.id,
    kind: item.kind,
  }));
}

const PDF_LINK_LABEL_LIMIT = 20;

function pdfLinkLabel(filename) {
  const name = filename || 'Attachment';
  if (name.length <= PDF_LINK_LABEL_LIMIT) return { text: name, title: '' };
  return { text: `${name.slice(0, PDF_LINK_LABEL_LIMIT - 3)}...`, title: name };
}

function attachmentLinksHtml(files) {
  if (!files.length) return '';
  const links = files.map((file) => {
    const label = file.kind === 'pdf' ? pdfLinkLabel(file.filename) : { text: file.filename, title: '' };
    const title = label.title ? ` title="${escapeHtml(label.title)}"` : '';
    return `<a href="${escapeHtml(file.href)}"${title} target="_blank">${escapeHtml(label.text)}</a>`;
  }).join('');
  return `<div class="status-files">${links}</div>`;
}

function statusMarkup(value) {
  const formatted = splitReportHtml(value);
  if (formatted && formatted.lead !== undefined) {
    return {
      lead: formatted.lead,
      rest: formatted.rest,
      blocks: /<(?:p|div|ul|ol|li)\b/i.test(formatted.lead),
    };
  }
  const plain = formatted && formatted.plain !== undefined ? formatted.plain : value;
  const { lead, rest } = splitStatus(plain);
  return { lead: textBlock(lead), rest: rest ? textBlock(rest) : '', blocks: false };
}

function weekNote(project) {
  return project.stale && project.status_at
    ? '<p class="status-week-note">No update for this week</p>'
    : '';
}

function statusCell(project, statuses) {
  if (!project.reports_with_pmo) {
    return {
      className: 'st st-not-pmo',
      html: escapeHtml(project.status_text || 'Status not available. Reporting is not with PMO.'),
    };
  }
  const note = weekNote(project);
  if (!project.status_text) {
    if (!note) return { className: 'st', html: '' };
    return { className: 'st st-stale', html: `<div class="status-stack">${note}</div>` };
  }
  const parts = statusMarkup(project.status_text);
  if (!parts.lead && !parts.rest) return { className: 'st', html: '' };
  const flag = project.flag_label ? `<p class="work-risk-mark">${escapeHtml(project.flag_label)}</p>` : '';
  const className = project.stale ? 'st st-stale' : 'st st-reported';
  const key = statusKey(project.id);
  const files = attachmentEntries(project);
  if (statuses) {
    statuses[key] = {
      name: project.name || '',
      lead: parts.lead,
      rest: parts.rest,
      files: files.map((file) => ({ href: file.href, filename: file.filename })),
    };
  }
  const restHtml = parts.rest ? `<div class="status-rest">${parts.rest}</div>` : '';
  const more = `<span class="status-more-wrap"><button type="button" class="status-more" data-status-key="${escapeHtml(key)}" title="View complete status" aria-label="View complete status">...</button></span>`;
  const copyClass = parts.blocks ? 'status-copy status-copy--blocks' : 'status-copy';
  return {
    className,
    html: `<div class="status-stack">${flag}<div class="status-lead" data-has-rest="${parts.rest ? 'true' : 'false'}"><div class="${copyClass}">${parts.lead}</div>${more}</div>${restHtml}${note}${attachmentLinksHtml(files)}</div>`,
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
          : [{ id: view.id, name: view.name, kind: view.kind }];
        for (const item of incoming) {
          const existing = list.find((row) => row.id === item.id);
          if (!existing) {
            list.push({
              id: item.id,
              name: item.name,
              kind: item.kind,
              position: item.position,
            });
          } else if (existing.position == null && item.position != null) {
            existing.position = item.position;
          }
        }
      }
    }
  }
  return byProject;
}

function associatedViews(project, knownViews) {
  return knownViews?.get(project.id) || project.views || [];
}

function reportGroups(projects, knownViews, options) {
  const viewsOf = (project) => associatedViews(project, knownViews);
  const views = [];
  for (const project of projects) views.push(...viewsOf(project));
  return groupBySection(projects, viewsOf, rankByPosition(views), options);
}

const FAMILY_HEAD = `<thead>
          <tr>
            <th>Project</th>
            <th>Description</th>
            <th>Engineering resources</th>
            <th>State</th>
            <th>Status</th>
          </tr>
        </thead>`;

function familyTable(rows) {
  return `<table class="family">
        ${FAMILY_HEAD}
        <tbody>
          ${rows}
        </tbody>
      </table>`;
}

function descriptionKey(kind, id) {
  return `description-${kind}-${id}`;
}

function descriptionCell(text, key, name, descriptions) {
  const value = text && String(text).trim();
  if (!value) return 'Not available.';
  if (descriptions) descriptions[key] = { name: name || '', text: value };
  const { lead, rest } = splitStatus(value);
  const preview = lead || value;
  const more = `<span class="desc-more-wrap"><button type="button" class="desc-more" data-desc-key="${escapeHtml(key)}" title="See complete description" aria-label="See complete description">...</button></span>`;
  return `<div class="desc-lead" data-has-rest="${rest ? 'true' : 'false'}"><span class="desc-copy">${textBlock(preview)}</span>${more}</div>`;
}

function projectRows(project, resources, statuses, descriptions) {
  const subs = project.sub_projects || [];
  const expand = subs.length
    ? `<button type="button" class="expand" aria-expanded="false" aria-label="Show ${subs.length} sub-projects"><span class="chevron" aria-hidden="true">▶</span> ${subs.length === 1 ? '1 sub-project' : `${subs.length} sub-projects`}</button>`
    : '';
  const parentStatus = statusCell(project, statuses);
  const parentKey = resourceKey(project.id);
  resources[parentKey] = resourceRecords(project.resources);
  const parent = `<tr data-project="${project.id}">
        <td>${escapeHtml(project.name)}${expand}</td>
        <td>${descriptionCell(project.description, descriptionKey('project', project.id), project.name, descriptions)}</td>
        <td class="res">${resourceCell(project.resources, parentKey, project.name)}</td>
        <td class="state">${escapeHtml(project.status_label || project.status || '')}</td>
        <td class="${parentStatus.className}">${parentStatus.html}</td>
      </tr>`;
  const children = subs.map((sub) => {
    const subStatus = statusCell(sub, statuses);
    return `<tr class="sub" data-parent="${project.id}">
        <td class="sub-name">${escapeHtml(sub.name)}</td>
        <td>${descriptionCell(sub.description, descriptionKey('sub', sub.id), sub.name, descriptions)}</td>
        <td class="res"></td>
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
  const statuses = {};
  const descriptions = {};
  const grouped = reportGroups(
    projects,
    knownViews,
    sectionOptionsForKind(view.kind),
  );
  const labeled = grouped.sections.length > 0;
  const blocks = [];
  if (grouped.unheaded.length) {
    const rows = grouped.unheaded.map((project) => projectRows(project, resources, statuses, descriptions)).join('');
    blocks.push(familyTable(rows));
  }
  for (const section of grouped.sections) {
    const rows = section.rows.map((project) => projectRows(project, resources, statuses, descriptions)).join('');
    blocks.push(`<section class="view-section is-open">
        <h2><button type="button" class="section-toggle" aria-expanded="true"><span class="chevron" aria-hidden="true">▼</span> ${escapeHtml(section.name)}</button></h2>
        ${familyTable(rows)}
      </section>`);
  }
  const tables = projects.length
    ? blocks.join('\n      ')
    : familyTable('<tr><td colspan="5">No projects match this view.</td></tr>');
  const resourceData = JSON.stringify({ resources, statuses, descriptions }).replace(/</g, '\\u003c');
  const sectionToggle = labeled
    ? '<button type="button" class="expand-sections">Expand all sections</button><button type="button" class="collapse-sections">Collapse all sections</button>'
    : '';
  const toggle = sectionToggle ? `<div class="sub-toggle">${sectionToggle}</div>` : '';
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
      ${tables}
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

function collectAttachments(portfolio) {
  const seen = new Map();
  const visit = (project) => {
    for (const file of attachmentEntries(project)) {
      if (!seen.has(file.name)) {
        seen.set(file.name, {
          projectId: file.projectId,
          reportId: file.reportId,
          id: file.id,
          kind: file.kind,
          name: file.name,
        });
      }
    }
    for (const sub of project.sub_projects || []) visit(sub);
  };
  for (const group of portfolio?.groups || []) {
    for (const view of group.views || []) {
      for (const project of view.projects || []) visit(project);
    }
  }
  return [...seen.values()];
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
  return { files, attachments: collectAttachments(portfolio) };
}
