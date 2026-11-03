"""Tracked metadata and bounded Markdown references, never a local disk crawler."""
from collections import Counter
from pathlib import PurePosixPath
import posixpath
import re
from urllib.parse import unquote, urlsplit

MARKDOWN = {".md", ".mdx", ".markdown"}
LINK = re.compile(r"!?\[[^\]\n]*\]\((<[^>\n]+>|[^\s)]+)(?:\s+[\"'][^\n]*?[\"'])?\)")
DEFINITION = re.compile(r"^\s{0,3}\[[^\]\n]+\]:\s*(<[^>\n]+>|\S+)")
THEMATIC = re.compile(r"^ {0,3}(?:(?:\* *){3,}|(?:- *){3,}|(?:_ *){3,})$")
HTML_TAG = re.compile(r'''</?[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*/?>''')
HTML_MARKER = re.compile(r"<!--|<\?|<!\[CDATA\[|<![A-Za-z]|</?[A-Za-z][A-Za-z0-9-]*(?=[\s/>]|$)")
HTML_BLOCK_TAGS = ("address article aside base basefont blockquote body caption center col colgroup dd details dialog dir div dl dt "
                  "fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link "
                  "main menu menuitem nav noframes ol optgroup option p param search section summary table tbody td tfoot th thead title tr track ul").split()
RAW_HTML_END = r"</(?:pre|script|style|textarea)>"


def html_block_end(line, paragraph):
    """Recognize raw blocks, not HTML content or a rendered Markdown document."""
    if line.startswith("    "):
        return None
    line = line.lstrip(" ")
    if re.match(r"<(?:pre|script|style|textarea)(?=[\s>]|$)", line, re.I):
        return RAW_HTML_END
    for prefix, end in (("<!--", "-->"), ("<?", r"\?>"), ("<![CDATA[", r"\]\]>")):
        if line.startswith(prefix):
            return end
    if re.match(r"<![A-Za-z]", line):
        return ">"
    if re.match(r"</?(?:" + "|".join(HTML_BLOCK_TAGS) + r")(?=[\s>]|/?>|$)", line, re.I):
        return ""  # CommonMark block tags remain raw until a blank line.
    if not paragraph and (HTML_TAG.fullmatch(line.rstrip()) or (HTML_MARKER.match(line) and ">" not in line)):
        return ""  # Incomplete/custom block tags are conservatively excluded.
    return None


def without_inline_html(line, state=None):
    """Mask comments/markup, preserving prose on either side and line numbers."""
    parts, cursor = [], 0
    while cursor < len(line):
        if state:
            kind, value = state
            if kind == "tag":
                while cursor < len(line):
                    char = line[cursor]
                    cursor += 1
                    if value:
                        if char == value:
                            value = ""
                    elif char in "\"'":
                        value = char
                    elif char == ">":
                        state = None
                        break
                if state:
                    return "".join(parts), ("tag", value)
            else:
                end = re.search(value, line[cursor:], re.I)
                if not end:
                    return "".join(parts), state
                cursor += end.end()
                state = None
            continue
        marker = HTML_MARKER.search(line, cursor)
        code = re.search(r"(`+).*?\1", line[cursor:])
        if code and (not marker or cursor + code.start() < marker.start()):
            parts.extend((line[cursor:cursor + code.start()], " "))
            cursor += code.end()
            continue
        if not marker:
            parts.append(line[cursor:])
            break
        prefix = line[:marker.start()]
        escaped = (len(prefix) - len(prefix.rstrip("\\"))) % 2
        destination = prefix.endswith("](") or re.fullmatch(r" {0,3}\[[^\]\n]+\]:\s*", prefix)
        if escaped or destination:
            parts.append(line[cursor:marker.end()])
            cursor = marker.end()
            continue
        parts.extend((line[cursor:marker.start()], " "))
        token, cursor = marker[0], marker.end()
        end = {"<!--": "-->", "<?": r"\?>", "<![CDATA[": r"\]\]>"}.get(token)
        if re.fullmatch(r"<(?:pre|script|style|textarea)", token, re.I):
            end = RAW_HTML_END
        if token.startswith("<!") and end is None:
            end = ">"
        state = ("until", end) if end is not None else ("tag", "")
    return "".join(parts), state


def markdown_links(text):
    fence, paragraph, containers, html, inline_html = None, False, [], None, None
    for number, raw in enumerate(text.splitlines(), 1):
        # CommonMark indentation uses four-column tab stops. Keep the original
        # source line number while removing list/quote container indentation.
        line = raw.expandtabs(4)
        if inline_html:
            line, inline_html = without_inline_html(line, inline_html)
            line = re.sub(r"(`+).*?\1", "", line)
            for match in LINK.finditer(line):
                yield number, match[1].removeprefix("<").removesuffix(">")
            continue
        if not line.strip():
            for index, (kind, _) in enumerate(containers):
                if kind == "quote":
                    containers, fence, html = containers[:index], None, None
                    break
            if html == "":
                html = None
            paragraph = False
            continue
        continued = []
        for kind, width in containers:
            prefix = re.match(r"^ {0,3}> ?", line) if kind == "quote" else None
            if prefix:
                line = line[prefix.end():]
            elif kind == "list" and line.startswith(" " * width):
                line = line[width:]
            else:
                break
            continued.append((kind, width))
        interrupt = THEMATIC.fullmatch(line) or re.match(r"^ {0,3}(?:>|#{1,6}(?: |$)|[-+*](?: +|$)|1[.)](?: +|$)|`{3,}|~{3,})", line)
        if len(continued) != len(containers) and paragraph and not interrupt:
            # A lazily continued list/quote paragraph keeps its containers for
            # the following properly indented lines.
            continued = containers
        if len(continued) != len(containers):
            fence, html = None, None
        containers = continued
        if html is not None:
            if html and re.search(html, line, re.I):
                html = None
            elif not line.strip():
                if html == "":
                    html = None
            continue
        if fence is not None:
            if re.fullmatch(r" {0,3}" + re.escape(fence[0]) + "{" + str(len(fence)) + r",} *", line):
                fence = None
            continue
        while not THEMATIC.fullmatch(line):
            quote = re.match(r"^ {0,3}> ?", line)
            item = re.match(r"^( {0,3})([-+*]|[0-9]{1,9}[.)])( +|$)", line)
            if item and paragraph and item[2][0].isdigit() and item[2][:-1] != "1":
                item = None
            if quote:
                containers.append(("quote", 0))
                line = line[quote.end():]
            elif item:
                # Five spaces after a marker start code within the item; only
                # one belongs to the list marker in that case.
                padding = len(item[3]) if 0 < len(item[3]) <= 4 else 1
                width = len(item[1]) + len(item[2]) + padding
                containers.append(("list", width))
                line = line[width:]
            else:
                break
            paragraph = False
        if not line.strip():
            paragraph = False
            continue
        # Indented chunks may continue across blank lines, but cannot interrupt
        # a prose paragraph. Dedentation ends code without requiring a blank.
        if line.startswith("    ") and not paragraph:
            continue
        marker = re.match(r"^ {0,3}(`{3,}|~{3,})(.*)$", line)
        if marker and (marker[1][0] != "`" or "`" not in marker[2]):
            fence, paragraph = marker[1], False
            continue
        html = html_block_end(line, paragraph)
        if html is not None:
            if html and re.search(html, line, re.I):
                html = None
            paragraph = False
            continue
        block_end = THEMATIC.fullmatch(line) or re.match(r"^ {0,3}(?:#{1,6}(?: |$)|[=-]+ *$)", line)
        line = re.sub(r"(`+).*?\1", "", line)
        line, inline_html = without_inline_html(line)
        definition = DEFINITION.match(line)
        paragraph = not (block_end or definition)
        targets = [definition[1]] if definition else [match[1] for match in LINK.finditer(line)]
        for target in targets:
            yield number, target.removeprefix("<").removesuffix(">")


def build_catalogue(root, allowed, excluded, sources, control_texts, bounded_text, proof, dirty):
    documents, unknown, edges, texts = [], [], [], {}
    reasons = dict(excluded)
    # A link to a directory (or the repository root) resolves when it holds inventoried tracked
    # files, as the START-HERE table check accepts. Derived from `allowed`: a directory whose paths
    # are already listed (even with unread content) can resolve; private, unlisted ones never do.
    tracked_directories = {str(parent) for path in allowed for parent in PurePosixPath(path).parents}
    for path in sorted(allowed):
        if PurePosixPath(path).suffix.lower() not in MARKDOWN or path in excluded:
            continue
        text = control_texts.get(path)
        if text is None:
            text = bounded_text(root, path)
        if text is None:
            reasons[path] = "dokument saknas, är större än 1 MB, binärt eller ej UTF-8"
            continue
        texts[path] = text
        documents.append(path)
        seen = set()
        for line, target in markdown_links(text):
            try:
                url = urlsplit(target)
            except ValueError:
                unknown.append({"source": path, "line": line, "reason": "ogiltig dokumentreferens"})
                continue
            if url.scheme or url.netloc or not url.path or url.path.startswith("/"):
                continue
            destination = posixpath.normpath(posixpath.join(posixpath.dirname(path), unquote(url.path)))
            if destination not in allowed and destination in tracked_directories:
                continue  # A folder, not a file: resolved, but no file edge.
            if destination not in allowed:
                # Never export the unknown target: it could name private material.
                unknown.append({"source": path, "line": line, "reason": "mål utanför tillåten spårad filinventering"})
                continue
            key = (line, destination)
            if key in seen:
                continue
            seen.add(key)
            edges.append({"id": f"document-{len(edges)}", "source": path, "target": destination,
                          "line": line, "type": "document", "level": "document", "kind": "Dokumentlänk",
                          "label": "Dokumentlänk", "hasFragment": bool(url.fragment),
                          "evidence": [proof(path, line)]})
    files, directories = [], {}
    for path in sorted(allowed):
        analysis = ("javascript" if path in sources else "document" if path in texts else
                    "control" if path in control_texts else "metadata")
        status = reasons.get(path) or ("saknas lokalt" if not (root / path).is_file() else {
            "javascript": "JS/TS-referenser analyserade", "document": "Markdownlänkar analyserade",
            "control": "kontrollreferenser analyserade", "metadata": "enbart spårad sökväg; innehåll ej analyserat",
        }[analysis])
        files.append({"id": path, "extension": PurePosixPath(path).suffix or "utan filändelse",
                      "analysis": analysis, "status": status, "dirty": path in dirty})
        for parent in PurePosixPath(path).parents:
            directory = str(parent)
            counts = directories.setdefault(directory, Counter())
            counts[analysis] += 1
    return {"files": files, "documents": documents, "edges": edges, "unknown": unknown,
            "directories": [{"path": path, "total": sum(counts.values()), "counts": dict(counts)}
                            for path, counts in sorted(directories.items())],
            "counts": dict(Counter(file["analysis"] for file in files)),
            "limits": "Alla tillåtna Git-spårade sökvägar inventeras rekursivt, oavsett filtyp. Begränsad Markdown-skanner: relativa inline-länkar och referensdefinitioner utanför kod, HTML-kommentarer och råa HTML-block. HTML-taggar/attribut ger inga kanter; ofullständiga taggrader utesluts konservativt till blankrad. Ingen full Markdown-/HTML-/MDX-renderare; rubrikankare, autolänkar och dynamiska vägar analyseras inte. Dokumentreferenser är läsanvisningar, inte runtimekonsumenter."}, texts
