"""Reduce a status-report body to plain text or a small HTML subset."""

import re
from html import escape
from html.parser import HTMLParser

_ALLOWED = {"p", "div", "br", "strong", "b", "em", "i", "ul", "ol", "li"}
_COLOR_TAGS = {"p", "div", "li", "strong", "b", "em", "i"}
_DROP = {"script", "style"}
_FONT_COLORS = {"#dc2626", "#ea580c", "#16a34a", "#2563eb", "#7c3aed"}
_COLOR_DECL = re.compile(r"(?:^|;)\s*color\s*:\s*([^;]+)", re.IGNORECASE)
_UNSAFE_STYLE = re.compile(r"url\s*\(|expression\s*\(|javascript\s*:", re.IGNORECASE)
_RGB = re.compile(
    r"rgba?\(\s*(\d{1,3})\s*(?:,|\s)\s*(\d{1,3})\s*(?:,|\s)\s*(\d{1,3})\s*(?:(?:,|/)\s*[\d.]+%?\s*)?\)",
    re.IGNORECASE,
)


def _normalize_color(raw):
    if not raw:
        return None
    value = re.sub(r"\s*!important\s*", "", raw.strip().lower())
    value = re.sub(r"\s+", " ", value).strip()
    compact = value.replace(" ", "")
    if len(compact) == 4 and compact.startswith("#") and all(char in "0123456789abcdef" for char in compact[1:]):
        compact = "#" + "".join(char * 2 for char in compact[1:])
    if compact in _FONT_COLORS:
        return compact
    match = _RGB.fullmatch(value)
    if not match:
        return None
    parts = []
    for group in match.groups()[:3]:
        number = int(group)
        if number > 255:
            return None
        parts.append(f"{number:02x}")
    color = "#" + "".join(parts)
    return color if color in _FONT_COLORS else None


def _style_color(attrs):
    mapping = {key.lower(): value or "" for key, value in attrs}
    style = mapping.get("style") or ""
    if _UNSAFE_STYLE.search(style):
        return None
    declared = _COLOR_DECL.findall(style)
    if not declared:
        return None
    return _normalize_color(declared[-1])


def _font_color(tag, attrs):
    mapping = {key.lower(): value or "" for key, value in attrs}
    if tag == "font":
        return _normalize_color(mapping.get("color"))
    if tag == "span":
        return _style_color(attrs)
    return None


class _ReportHtml(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.text: list[str] = []
        self.used_tag = False
        self._drop = 0
        self._colors: list[bool] = []
        self._tag_colors: list[bool] = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if self._drop:
            if tag in _DROP:
                self._drop += 1
            return
        if tag in _DROP:
            self._drop = 1
            return
        if tag in ("span", "font"):
            color = _font_color(tag, attrs)
            self._colors.append(color is not None)
            if color:
                self.used_tag = True
                self.parts.append(f'<span style="color:{color}">')
            return
        if tag in _ALLOWED:
            self.used_tag = True
            self.parts.append(f"<{tag}>")
            if tag in _COLOR_TAGS:
                color = _style_color(attrs)
                self._tag_colors.append(color is not None)
                if color:
                    self.parts.append(f'<span style="color:{color}">')

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in _DROP and self._drop:
            self._drop -= 1
            return
        if self._drop:
            return
        if tag in ("span", "font"):
            if self._colors and self._colors.pop():
                self.parts.append("</span>")
            return
        if tag == "br" or tag not in _ALLOWED:
            return
        if tag in _COLOR_TAGS and self._tag_colors and self._tag_colors.pop():
            self.parts.append("</span>")
        self.parts.append(f"</{tag}>")

    def handle_data(self, data):
        if self._drop or not data:
            return
        data = data.replace("\u200b", "")
        if not data:
            return
        self.text.append(data)
        self.parts.append(escape(data, quote=False))

    def handle_comment(self, data):
        return


def clean_report_body(value):
    if not isinstance(value, str):
        raise ValueError("Report body is required")
    parser = _ReportHtml()
    parser.feed(value)
    parser.close()
    if not "".join(parser.text).strip():
        raise ValueError("Report body is required")
    if parser.used_tag:
        return "".join(parser.parts).strip()
    return "".join(parser.text).strip()


class _PlainText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._drop = 0

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in _DROP:
            self._drop += 1
            return
        if self._drop:
            return
        if tag == "br":
            self.parts.append("\n")
        elif tag == "li" and self.parts and not self.parts[-1].endswith("\n"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in _DROP and self._drop:
            self._drop -= 1
            return
        if self._drop:
            return
        if tag in {"p", "div", "li", "h1", "h2", "h3", "tr"}:
            self.parts.append("\n")

    def handle_data(self, data):
        if self._drop or not data:
            return
        data = data.replace("\u200b", "")
        if data:
            self.parts.append(data)


_SUMMARY_COLON = re.compile(r"summary\s*:\s*", re.IGNORECASE)
_SUMMARY_LINE = re.compile(r"summary\s*(?:\r?\n|$)", re.IGNORECASE)


def _norm_report_text(value: str) -> str:
    return value.replace("\u00a0", " ").replace("\u200b", "")


def _summary_label_kind(text: str) -> str | None:
    stripped = _norm_report_text(text).strip()
    if re.fullmatch(r"summary\s*:\s*", stripped, re.IGNORECASE):
        return "colon"
    if re.fullmatch(r"summary\s*", stripped, re.IGNORECASE):
        return "word"
    return None


class _SummaryTree(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.children: list = []
        self._stack: list[tuple[str, list]] = [("", self.children)]

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        node = {"tag": tag, "attrs": list(attrs), "children": []}
        self._stack[-1][1].append(node)
        if tag != "br":
            self._stack.append((tag, node["children"]))

    def handle_startendtag(self, tag, attrs):
        self._stack[-1][1].append({"tag": tag.lower(), "attrs": list(attrs), "children": []})

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag == "br":
            return
        for index in range(len(self._stack) - 1, 0, -1):
            if self._stack[index][0] == tag:
                del self._stack[index:]
                return

    def handle_data(self, data):
        if data:
            self._stack[-1][1].append({"text": data})


def _node_text(nodes) -> str:
    parts = []
    for node in nodes:
        if "text" in node:
            parts.append(node["text"])
        else:
            parts.append(_node_text(node.get("children") or []))
    return "".join(parts)


def _blank_node(node) -> bool:
    if "text" in node:
        return not _norm_report_text(node["text"]).strip()
    if node.get("tag") == "br":
        return True
    return not _norm_report_text(_node_text([node])).strip()


def _drop_leading_blanks(children):
    index = 0
    while index < len(children) and _blank_node(children[index]):
        index += 1
    return children[index:]


def _finish_after_label(children, *, had_colon: bool):
    children = _drop_leading_blanks(children)
    if not had_colon and children and "text" in children[0]:
        remainder = _norm_report_text(children[0]["text"]).lstrip()
        if remainder.startswith(":"):
            remainder = remainder[1:].lstrip()
            children = ([{"text": remainder}] if remainder else []) + list(children[1:])
            children = _drop_leading_blanks(children)
    if children and "text" in children[0]:
        remainder = _norm_report_text(children[0]["text"]).lstrip()
        if remainder != children[0]["text"]:
            children = ([{"text": remainder}] if remainder else _drop_leading_blanks(children[1:]))
    return children


def _strip_colon_prefix(text: str):
    normalized = _norm_report_text(text).lstrip()
    match = _SUMMARY_COLON.match(normalized)
    if not match:
        return text, False
    return normalized[match.end():], True


def _strip_summary_nodes(children):
    index = 0
    while index < len(children) and _blank_node(children[index]):
        index += 1
    if index >= len(children):
        return children, False
    node = children[index]
    if "text" in node:
        kind = _summary_label_kind(node["text"])
        if kind:
            return _finish_after_label(children[index + 1 :], had_colon=kind == "colon"), True
        remainder, changed = _strip_colon_prefix(node["text"])
        if not changed:
            return children, False
        rest = list(children[index + 1 :])
        if remainder:
            return [{"text": remainder}, *rest], True
        return _finish_after_label(rest, had_colon=True), True
    kind = _summary_label_kind(_node_text([node]))
    if kind:
        return _finish_after_label(children[index + 1 :], had_colon=kind == "colon"), True
    inner, changed = _strip_summary_nodes(node["children"])
    if not changed:
        return children, False
    updated = {**node, "children": inner}
    if not _norm_report_text(_node_text([updated])).strip():
        return _finish_after_label(children[index + 1 :], had_colon=False), True
    return [updated, *children[index + 1 :]], True


def _prune_summary_nodes(children):
    kept = []
    for node in children:
        if "text" in node:
            if node["text"]:
                kept.append(node)
            continue
        if node.get("tag") == "br":
            kept.append(node)
            continue
        pruned = {**node, "children": _prune_summary_nodes(node.get("children") or [])}
        if _norm_report_text(_node_text([pruned])).strip() or any(
            child.get("tag") == "br" for child in pruned["children"]
        ):
            kept.append(pruned)
    return kept


def _serialize_summary_nodes(children) -> str:
    parts = []
    for node in children:
        if "text" in node:
            parts.append(escape(node["text"], quote=False))
            continue
        tag = node["tag"]
        if tag == "br":
            parts.append("<br>")
            continue
        attrs = ""
        if tag == "span":
            for key, val in node.get("attrs") or []:
                if key.lower() == "style" and val:
                    attrs = f' style="{escape(val, quote=True)}"'
                    break
        parts.append(f"<{tag}{attrs}>{_serialize_summary_nodes(node.get('children') or [])}</{tag}>")
    return "".join(parts)


def _strip_plain_summary(value: str) -> str:
    normalized = _norm_report_text(value)
    match = re.match(r"\s*" + _SUMMARY_COLON.pattern, normalized, re.IGNORECASE)
    if match:
        return normalized[match.end():].lstrip()
    match = re.match(r"\s*" + _SUMMARY_LINE.pattern, normalized, re.IGNORECASE)
    if match:
        return normalized[match.end():].lstrip()
    return value


def strip_leading_summary(value: str) -> str:
    """Drop a leading Summary or Summary: label from an exported status report."""
    if not isinstance(value, str) or not value.strip():
        return "" if not isinstance(value, str) else value
    if not re.search(r"<[a-z]", value, re.IGNORECASE):
        return _strip_plain_summary(value)
    parser = _SummaryTree()
    parser.feed(value)
    parser.close()
    children = parser.children
    changed = False
    for _ in range(20):
        children, stripped = _strip_summary_nodes(children)
        if not stripped:
            break
        changed = True
        children = _prune_summary_nodes(children)
    if not changed:
        return value
    children = _drop_leading_blanks(_prune_summary_nodes(children))
    if not _norm_report_text(_node_text(children)).strip():
        return ""
    return _serialize_summary_nodes(children).strip()


def report_plain_text(value: str | None) -> str:
    if not isinstance(value, str) or not value.strip():
        return ""
    parser = _PlainText()
    parser.feed(value)
    parser.close()
    text = "".join(parser.parts).replace("\r\n", "\n").replace("\r", "\n")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    collapsed: list[str] = []
    blank = False
    for line in lines:
        if not line:
            if collapsed and not blank:
                collapsed.append("")
            blank = True
            continue
        blank = False
        collapsed.append(line)
    return "\n".join(collapsed).strip()
