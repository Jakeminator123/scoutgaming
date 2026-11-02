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


def markdown_links(text):
    fence, paragraph, containers = None, False, []
    for number, raw in enumerate(text.splitlines(), 1):
        # CommonMark indentation uses four-column tab stops. Keep the original
        # source line number while removing list/quote container indentation.
        line = raw.expandtabs(4)
        if not line.strip():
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
            fence = None
        containers = continued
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
        block_end = THEMATIC.fullmatch(line) or re.match(r"^ {0,3}(?:#{1,6}(?: |$)|[=-]+ *$)", line)
        line = re.sub(r"(`+).*?\1", "", line)
        definition = DEFINITION.match(line)
        paragraph = not (block_end or definition)
        targets = [definition[1]] if definition else [match[1] for match in LINK.finditer(line)]
        for target in targets:
            yield number, target.removeprefix("<").removesuffix(">")


def build_catalogue(root, allowed, excluded, sources, control_texts, bounded_text, proof, dirty):
    documents, unknown, edges, texts = [], [], [], {}
    reasons = dict(excluded)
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
            "limits": "Alla tillåtna Git-spårade sökvägar inventeras rekursivt, oavsett filtyp. Markdown: relativa inline-länkar och referensdefinitioner utanför kodblock/inlinekod. Målfil kontrolleras; rubrikankare, MDX, HTML, autolänkar och dynamiska vägar analyseras inte. Dokumentreferenser är läsanvisningar, inte runtimekonsumenter."}, texts
