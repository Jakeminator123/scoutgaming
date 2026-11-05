import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDocumentationSource } from './documentation-paths.mjs';
import { repositoryRootOf, trackedFiles, trackedReader, unsafePath } from './repository-files.mjs';

// Old words come from one place: the glossary's column "Gamla ord som inte längre
// används". Names the glossary lists under "Drift- och infrastrukturnamn" stay
// deliberately and are never reported. Findings are warnings with file:line; the
// hook only blocks with --strict.
export const GLOSSARY_CANDIDATES = Object.freeze(['docs/TERMINOLOGI.md', 'apps/studio/docs/TERMINOLOGI.md']);
const OLD_WORDS_HEADER = /^gam(?:la|malt) ord/i;
const UI_WORD_HEADER = /^ord i ui|^(?:nytt|rätt) ord/i;
const RETAINED_HEADER = /^namn i kod eller drift/i;
// Definite, plural and genitive forms of a listed word count as the same word
// (rum, rummet, rummen, rooms, paketets). Endings that build other words (rumor) are left out.
const INFLECTIONS = '(?:en|et|er|ar|n|t|s|na|ens|ets|ers|ars|erna|arna|ernas|arnas)?';
const BOUNDARY_BEFORE = '(?<![\\p{L}\\p{N}_\\-/])';
const BOUNDARY_AFTER = '(?![\\p{L}\\p{N}_\\-/])';
const unsafe = unsafePath;
const blank = text => text.replace(/[^\n]/g, ' ');
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function splitCells(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
}

function* tables(source) {
  const lines = source.split('\n');
  let heading = '';
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (match) heading = match[1].replace(/^\d+\.\s*/, '').trim();
    if (!/^\s*\|/.test(lines[i]) || !/^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')) continue;
    const header = splitCells(lines[i]);
    const rows = [];
    for (let j = i + 2; j < lines.length && /^\s*\|/.test(lines[j]); j++) rows.push({ line: j + 1, cells: splitCells(lines[j]) });
    yield { heading, header, rows, line: i + 1 };
    i += rows.length + 1;
  }
}

// "live (för öppet)" lists the word live with a note; code spans and empty cells list nothing.
function listedWords(cell) {
  return cell.split(/[,;]/).map(part => part.trim()).filter(Boolean).map(part => {
    const match = part.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
    return { word: (match ? match[1] : part).replace(/`/g, '').trim(), note: match ? match[2].trim() : '' };
  }).filter(entry => entry.word && !/^[-–—]$/.test(entry.word));
}

export function parseGlossary(source) {
  const words = [];
  const retained = new Set();
  let hasColumn = false;
  for (const table of tables(source)) {
    const oldIndex = table.header.findIndex(cell => OLD_WORDS_HEADER.test(cell));
    const uiIndex = table.header.findIndex(cell => UI_WORD_HEADER.test(cell));
    if (oldIndex >= 0) {
      hasColumn = true;
      for (const row of table.rows) {
        const replacement = uiIndex >= 0 ? (row.cells[uiIndex] ?? '').replace(/`/g, '').trim() : '';
        for (const { word, note } of listedWords(row.cells[oldIndex] ?? '')) {
          if (words.some(entry => entry.word.toLowerCase() === word.toLowerCase())) continue;
          words.push({ word, replacement, concept: table.heading, note, line: row.line });
        }
      }
    }
    if (table.header.some(cell => RETAINED_HEADER.test(cell))) {
      for (const row of table.rows) {
        for (const span of (row.cells[0] ?? '').matchAll(/`([^`]+)`/g)) retained.add(span[1].toLowerCase());
        for (const plain of (row.cells[0] ?? '').replace(/`[^`]*`/g, ' ').split(/[,;]/)) {
          const word = plain.replace(/\([^)]*\)/g, '').trim();
          if (word && !/\s/.test(word)) retained.add(word.toLowerCase());
        }
      }
    }
  }
  // A word the glossary qualifies, "bord (för bilden)", is old only in that sense;
  // the lint cannot read the sense, so such words are checked only on request.
  const active = words.filter(entry => !retained.has(entry.word.toLowerCase()));
  for (const entry of active) {
    entry.ambiguous = Boolean(entry.note);
    entry.pattern = wordPattern(entry.word);
  }
  return { words: active, retained: [...retained].sort(), suppressed: words.length - active.length, hasColumn };
}

export function wordPattern(word) {
  const trimmed = word.trim();
  const literal = trimmed.split(/\s+/).map(escapeRegExp).join('\\s+');
  // rum → rummet: a final consonant doubles before a Swedish ending.
  const doubled = /[bdfgklmnprstv]$/i.test(trimmed) ? `${escapeRegExp(trimmed.at(-1))}?` : '';
  return new RegExp(`${BOUNDARY_BEFORE}(${literal}${doubled}${INFLECTIONS})${BOUNDARY_AFTER}`, 'giu');
}

// Columns of leading whitespace, with tab stops every four columns as in CommonMark.
function indentOf(line) {
  let column = 0;
  for (const char of line) {
    if (char === ' ') column++;
    else if (char === '\t') column += 4 - (column % 4);
    else break;
  }
  return column;
}
const LIST_ITEM = /^[ \t]*([-*+]|\d{1,9}[.)])([ \t]+|$)/;
const BLOCK_START = /^[ \t]*(?:#{1,6}(?:[ \t]|$)|`{3,}|~{3,}|>)/;

// Prose only: fenced and indented code, inline code, HTML comments, link
// destinations and bare URLs are blanked while line numbers are kept.
// Indented code is CommonMark's: four columns past the open list item's content
// (or the margin outside lists) and not directly after paragraph text, so the
// continuation lines of a list item or a wrapped paragraph stay prose.
export function proseOf(source) {
  let fence;
  const items = []; // content columns of the open list items, innermost last
  let paragraph = false;
  const text = source.replace(/<!--[\s\S]*?(?:-->|$)/g, blank).split('\n').map(line => {
    const indent = indentOf(line);
    if (fence) {
      const close = line.match(/^[ \t]*(`{3,}|~{3,})/);
      if (close && indent - fence.base <= 3 && close[1][0] === fence.marker[0] && close[1].length >= fence.marker.length) fence = undefined;
      return blank(line);
    }
    if (!line.trim()) { paragraph = false; return line; }
    if (!paragraph && indent >= (items.at(-1) ?? 0) + 4) return blank(line);
    const item = indent < (items.at(-1) ?? 0) + 4 && line.match(LIST_ITEM);
    // A line left of an item's content closes the item, unless it lazily continues the item's paragraph.
    if (item || !paragraph || BLOCK_START.test(line)) while (items.length && indent < items.at(-1)) items.pop();
    if (item) {
      // Content starts after the marker and one to four spaces; more spaces start indented code inside the item.
      const gap = item[2].replace(/\t/g, '    ').length;
      items.push(indent + item[1].length + (gap >= 1 && gap <= 4 ? gap : 1));
      paragraph = true;
      return line;
    }
    const open = indent - (items.at(-1) ?? 0) <= 3 && line.match(/^[ \t]*(`{3,}|~{3,})/);
    if (open) {
      fence = { marker: open[1], base: items.at(-1) ?? 0 };
      paragraph = false;
      return blank(line);
    }
    paragraph = !/^[ \t]*#{1,6}(?:[ \t]|$)/.test(line);
    return line;
  }).join('\n');
  // Inline code closes on the same line; a stray backtick must not swallow the paragraphs after it.
  return text.replace(/(`+)[^`\n]*?\1/g, blank).replace(/\]\([^)\n]*\)/g, blank).replace(/^ {0,3}\[[^\]\n]+\]:[^\n]*$/gm, blank)
    .replace(/https?:\/\/[^\s)>]+/g, blank);
}

// Text a person can read in a TSX/TS/JS file: string literals (without
// placeholders) and JSX text. Identifiers, paths, selectors and class names are
// code; a lone word is text only when it starts with a capital letter.
const CODE_LIKE = value => !/\s/.test(value) && (/^[^\p{Lu}]/u.test(value) || /[^\p{L}]/u.test(value));
const CODE_TOKEN = /\S*[\p{L}\d][_./][\p{L}\d]\S*|\b[\p{Ll}\d]+(?:-[\p{Ll}\d]+)+\b/gu;
const SCRIPT_TOKEN = /\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\.|[^`\\])*`/;
// In a JSX file also tag starts (<name, </name, <>, </>), tag ends (>, />) and braces.
const JSX_TOKEN = new RegExp(`${SCRIPT_TOKEN.source}|<\\/?[\\p{L}_$][\\p{L}\\p{N}_$.:-]*(?=[\\s/>])|<\\/?(?=>)|\\/?>|[{}]`, 'u');
const JSX_TEXT = /[^<>{}]*(?=[<{])/y;

// A '<' outside JSX children starts an element only where an expression can start
// (after ( [ { , = : ? & | > or return). After a name or a bracket it is a
// comparison or type arguments: a<b, useState<Tab>(…), new Set<string>().
function opensElement(source, index) {
  let i = index - 1;
  while (i >= 0 && /\s/.test(source[i])) i--;
  return i < 0 || '([{,=:?&|>'.includes(source[i]) || (/return$/.test(source.slice(Math.max(0, i - 5), i + 1)) && !/[\p{L}\p{N}_$]/u.test(source[i - 6] ?? ''));
}

// JSX text is read only in the children of an open element: between its tags and
// after its braced expressions. Code inside an expression ({…}) or an attribute is
// script again, and elements inside it (action={<Link>…</Link>}) open their own children.
export function* visibleTexts(source, { jsx = true } = {}) {
  // Tokens arrive in source order, so the line is counted forward from the last token.
  let cursor = 0, line = 1;
  const lineOf = index => {
    for (; cursor < index; cursor++) if (source.charCodeAt(cursor) === 10) line++;
    return line;
  };
  const tokens = new RegExp(jsx ? JSX_TOKEN.source : SCRIPT_TOKEN.source, 'gu');
  // Innermost last: 'element' (its children), 'open' or 'close' (inside a tag) and
  // the brace depth of an expression (a number).
  const frames = [];
  // Children up to the element's next tag or expression; the scan resumes there.
  const children = from => {
    JSX_TEXT.lastIndex = from;
    const run = frames.at(-1) === 'element' && JSX_TEXT.exec(source);
    if (!run) return null;
    tokens.lastIndex = from + run[0].length;
    const value = run[0].replace(/\s+/g, ' ').trim();
    // A lone word between tags is mostly a label next to code; sentences are text.
    return value && /\s/.test(value) && /\p{L}{2}/u.test(value) ? { line: lineOf(from + run[0].search(/\S/)), text: value } : null;
  };
  for (let token; (token = tokens.exec(source));) {
    const { 0: text, index } = token;
    const top = frames.at(-1);
    let item = null;
    if (text === '{') {
      if (typeof top === 'number') frames[frames.length - 1]++;
      else if (top) frames.push(1);
    } else if (text === '}') {
      if (typeof top !== 'number' || --frames[frames.length - 1]) continue;
      frames.pop();
      item = children(index + 1);
    } else if (text.at(-1) === '>' && text[0] !== '<') {
      if (top !== 'open' && top !== 'close') continue;
      frames.pop();
      if (top === 'close') { if (frames.at(-1) === 'element') frames.pop(); }
      else if (text !== '/>') frames.push('element');
      item = children(index + text.length);
    } else if (text[0] === '<') {
      const closing = text[1] === '/';
      if (top === 'open' || top === 'close' || (top !== 'element' && !closing && !opensElement(source, index))) continue;
      frames.push(closing ? 'close' : 'open');
    } else if (text[0] !== '/' && !(text[0] === '`' && text.includes('${'))) {
      const value = text.slice(1, -1).replace(/\s+/g, ' ').trim();
      if (value && !CODE_LIKE(value) && !TECHNICAL_TEXT.test(value)) item = { line: lineOf(index), text: value };
    }
    if (item) yield item;
  }
}

// Visible text that mostly names code (paths, keys, placeholders) is a technical
// listing, not a sentence an old word would be hiding in.
const TECHNICAL_TEXT = /\/[a-z_]|\[\]|[{}=<>]|\b\w+_\w+\b/;

export function findOldWords(text, glossary, { file, kind, lineOffset = 0, includeAmbiguous = false }) {
  const found = [];
  // Code tokens inside UI text are masked once per line, before any word is tried.
  const lines = text.split('\n').map(line => kind === 'ui' ? line.replace(CODE_TOKEN, match => ' '.repeat(match.length)) : line);
  for (const entry of glossary.words) {
    if (entry.ambiguous && !includeAmbiguous) continue;
    const pattern = entry.pattern ?? wordPattern(entry.word);
    lines.forEach((candidate, index) => {
      for (const match of candidate.matchAll(pattern)) {
        found.push({ file, line: lineOffset + index + 1, kind, word: entry.word, matched: match[1], replacement: entry.replacement, concept: entry.concept, note: entry.note });
      }
    });
  }
  return found;
}

export function isDocumentTarget(path, glossaryPath) {
  return isDocumentationSource(path) && path !== glossaryPath && !GLOSSARY_CANDIDATES.includes(path) && !path.startsWith('docs/incidents/') && !unsafe(path);
}

export function isUiTarget(path) {
  return /^apps\/studio\/.+\.(?:tsx|jsx|ts|mjs|js)$/.test(path) && !/\.(?:test|spec|d)\.[^.]+$/.test(path)
    && !/^apps\/studio\/(?:test|docs|public|preview-build|design-preview-build)\//.test(path)
    && !path.split('/').some(part => part === 'node_modules' || part === 'test' || part === 'tests');
}

export function checkTerminology({ files, read, glossaryPath, glossarySource, scope = 'all', includeAmbiguous = false }) {
  const glossary = glossarySource === null ? null : parseGlossary(glossarySource);
  const warnings = [];
  const scanned = { documents: 0, ui: 0 };
  const options = { includeAmbiguous };
  if (!glossary) warnings.push({ file: glossaryPath ?? GLOSSARY_CANDIDATES[0], line: 1, kind: 'glossary', word: '', matched: '', replacement: '', concept: '', note: 'Ordlistan saknas; ingen kontroll av gamla ord.' });
  else if (!glossary.hasColumn) warnings.push({ file: glossaryPath, line: 1, kind: 'glossary', word: '', matched: '', replacement: '', concept: '', note: 'Ordlistan saknar kolumnen "Gamla ord som inte längre används"; ingen kontroll av gamla ord.' });
  else {
    for (const file of files) {
      const document = (scope === 'all' || scope === 'docs') && isDocumentTarget(file, glossaryPath);
      const ui = (scope === 'all' || scope === 'ui') && isUiTarget(file);
      if (!document && !ui) continue;
      const source = read(file);
      if (source === null) continue;
      if (document) { scanned.documents++; warnings.push(...findOldWords(proseOf(source), glossary, { file, kind: 'document', ...options })); }
      if (ui) {
        scanned.ui++;
        // JSX exists only in .tsx and .jsx; in other scripts a '>' is a comparison or an arrow.
        for (const text of visibleTexts(source, { jsx: /\.[jt]sx$/.test(file) })) warnings.push(...findOldWords(text.text, glossary, { file, kind: 'ui', lineOffset: text.line - 1, ...options }));
      }
    }
  }
  warnings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.word.localeCompare(b.word));
  const counts = { document: 0, ui: 0, glossary: 0, byWord: {} };
  for (const warning of warnings) {
    counts[warning.kind]++;
    if (warning.word) counts.byWord[warning.word] = (counts.byWord[warning.word] ?? 0) + 1;
  }
  const ambiguous = glossary?.words.filter(entry => entry.ambiguous).map(entry => `${entry.word} (${entry.note})`) ?? [];
  return { schemaVersion: 1, glossary: { path: glossaryPath, words: glossary?.words.length ?? 0, ambiguous, includeAmbiguous, retained: glossary?.retained.length ?? 0,
    suppressed: glossary?.suppressed ?? 0, hasColumn: glossary?.hasColumn ?? false }, scanned, warnings, counts };
}

export function parseArgs(args) {
  const options = { json: false, strict: false, scope: 'all', glossary: null, includeAmbiguous: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--include-ambiguous') options.includeAmbiguous = true;
    else if (arg === '--scope' && ['all', 'docs', 'ui'].includes(args[i + 1])) options.scope = args[++i];
    else if (arg === '--glossary' && args[i + 1]) options.glossary = args[++i];
    else throw Error('Usage: node tools/check-terminology.mjs [--json] [--strict] [--include-ambiguous] [--scope all|docs|ui] [--glossary <path>]');
  }
  return options;
}

export function main(args = process.argv.slice(2)) {
  const options = parseArgs(args);
  const root = repositoryRootOf();
  const files = trackedFiles(root);
  const read = trackedReader(root, files);
  let glossaryPath = options.glossary;
  let glossarySource = null;
  // An explicit --glossary is the operator's own file (for example another branch's copy).
  if (glossaryPath) glossarySource = readFileSync(resolve(root, glossaryPath), 'utf8');
  else {
    glossaryPath = GLOSSARY_CANDIDATES.find(candidate => files.includes(candidate)) ?? null;
    glossarySource = glossaryPath ? read(glossaryPath) : null;
  }
  const result = checkTerminology({ files, read, glossaryPath, glossarySource, scope: options.scope, includeAmbiguous: options.includeAmbiguous });
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else {
    for (const warning of result.warnings) {
      console.log(warning.kind === 'glossary' ? `${warning.file}:${warning.line}: ${warning.note}`
        : `${warning.file}:${warning.line}: "${warning.matched}" är ett gammalt ord för ${warning.replacement || warning.concept}${warning.note ? ` (${warning.note})` : ''} [${warning.kind}]`);
    }
    const skipped = result.glossary.ambiguous.length && !options.includeAmbiguous ? ` ${result.glossary.ambiguous.length} ord med förbehåll kontrolleras bara med --include-ambiguous: ${result.glossary.ambiguous.join(', ')}.` : '';
    console.log(`Ordlista: ${result.glossary.path ?? 'saknas'} (${result.glossary.words} gamla ord, ${result.glossary.retained} bevarade driftnamn).${skipped} `
      + `Granskade ${result.scanned.documents} dokument och ${result.scanned.ui} UI-filer: ${result.counts.document} varningar i dokument, ${result.counts.ui} i UI.`);
  }
  return options.strict && result.warnings.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
