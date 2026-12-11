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
