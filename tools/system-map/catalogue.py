"""Tracked metadata and bounded Markdown references, never a local disk crawler."""
from collections import Counter
from pathlib import PurePosixPath
import posixpath
import re
from urllib.parse import unquote, urlsplit

MARKDOWN = {".md", ".mdx", ".markdown"}
LINK = re.compile(r"!?\[[^\]\n]*\]\((<[^>\n]+>|[^\s)]+)(?:\s+[\"'][^\n]*?[\"'])?\)")
DEFINITION = re.compile(r"^\s{0,3}\[[^\]\n]+\]:\s*(<[^>\n]+>|\S+)")


def markdown_links(text):
    fence = None
    for number, raw in enumerate(text.splitlines(), 1):
        marker = re.match(r"^\s{0,3}(`{3,}|~{3,})", raw)
        if marker:
            token = marker[1]
            if fence is None:
                fence = token
            elif token[0] == fence[0] and len(token) >= len(fence):
                fence = None
            continue
        if fence is not None:
            continue
        line = re.sub(r"(`+).*?\1", "", raw)
        definition = DEFINITION.match(line)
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
