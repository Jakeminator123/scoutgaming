import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDocumentationSource } from './documentation-paths.mjs';

// Old words come from one place: the glossary's column "Gamla ord som inte längre
// används". Names the glossary lists under "Drift- och infrastrukturnamn" stay
// deliberately and are never reported. Findings are warnings with file:line; the
// hook only blocks with --strict.
export const GLOSSARY_CANDIDATES = Object.freeze(['docs/TERMINOLOGI.md', 'apps/studio/docs/TERMINOLOGI.md']);
const OLD_WORDS_HEADER = /^gam(?:la|malt) ord/i;
const UI_WORD_HEADER = /^ord i ui|^(?:nytt|rätt) ord/i;
const RETAINED_HEADER = /^namn i kod eller drift/i;
// Swedish and English inflections of a listed word count as the same word.
const INFLECTIONS = '(?:en|et|er|ar|or|n|t|s|es|na|ens|ets|ers|ars|ors|erna|arna|orna|ernas|arnas|ornas)?';
const BOUNDARY_BEFORE = '(?<![\\p{L}\\p{N}_\\-/])';
const BOUNDARY_AFTER = '(?![\\p{L}\\p{N}_\\-/])';
const MAX_BYTES = 1024 * 1024;
const unsafe = path => path.split('/').some(part => /^(?:\.env(?:\..*)?|\.git|\.aws|\.ssh|\.codex|\.claude|node_modules|arkiv|random-stuff-jakob)$/i.test(part));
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
  for (const entry of active) entry.ambiguous = Boolean(entry.note);
  return { words: active, retained: [...retained].sort(), suppressed: words.length - active.length, hasColumn };
}

export function wordPattern(word) {
  const trimmed = word.trim();
  const literal = trimmed.split(/\s+/).map(escapeRegExp).join('\\s+');
  // rum → rummet: a final consonant doubles before a Swedish ending.
  const doubled = /[bdfgklmnprstv]$/i.test(trimmed) ? `${escapeRegExp(trimmed.at(-1))}?` : '';
  return new RegExp(`${BOUNDARY_BEFORE}(${literal}${doubled}${INFLECTIONS})${BOUNDARY_AFTER}`, 'giu');
}

// Prose only: fenced and indented code, inline code, HTML comments, link
// destinations and bare URLs are blanked while line numbers are kept.
export function proseOf(source) {
  let fence;
  const text = source.replace(/<!--[\s\S]*?(?:-->|$)/g, blank).split('\n').map(line => {
    const match = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (match && (!fence || (match[1][0] === fence[0] && match[1].length >= fence.length))) {
      fence = fence ? undefined : match[1];
      return blank(line);
    }
    return fence || /^(?: {4}|\t)/.test(line) ? blank(line) : line;
  }).join('\n');
  return text.replace(/(`+)[\s\S]*?\1/g, blank).replace(/\]\([^)\n]*\)/g, blank).replace(/^ {0,3}\[[^\]\n]+\]:[^\n]*$/gm, blank)
    .replace(/https?:\/\/[^\s)>]+/g, blank);
}

// Text a person can read in a TSX/TS/JS file: string literals (without
// placeholders) and JSX text. Identifiers, paths, selectors and class names are
// code; a lone word is text only when it starts with a capital letter.
const CODE_LIKE = value => !/\s/.test(value) && (/^[^\p{Lu}]/u.test(value) || /[^\p{L}]/u.test(value));
const CODE_TOKEN = /\S*[\p{L}\d][_./][\p{L}\d]\S*|\b[\p{Ll}\d]+(?:-[\p{Ll}\d]+)+\b/gu;
export function* visibleTexts(source) {
  const lineOf = index => source.slice(0, index).split('\n').length;
  const tokens = source.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\.|[^`\\])*`|(?<![=-])>([^<>{}`]*[\p{L}][^<>{}`]*)(?=[<{])/gu);
  for (const token of tokens) {
    const { 0: text, index } = token;
    if (text[0] === '/') continue;
    if (text[0] === '>') {
      const value = token[1].replace(/\s+/g, ' ').trim();
      // JSX text after a tag, up to the next tag or expression. Text that follows an
      // expression ({count} kvar) is not collected: a closing brace is mostly code.
      // Comparisons and generics never contain sentence spacing with letters on both sides.
      if (value && /\s/.test(value) && /\p{L}{2}/u.test(value)) yield { line: lineOf(index + 1), text: value };
      continue;
    }
    if (text[0] === '`' && text.includes('${')) continue;
    const value = text.slice(1, -1).replace(/\s+/g, ' ').trim();
    if (value && !CODE_LIKE(value) && !TECHNICAL_TEXT.test(value)) yield { line: lineOf(index), text: value };
  }
}

// Visible text that mostly names code (paths, keys, placeholders) is a technical
// listing, not a sentence an old word would be hiding in.
const TECHNICAL_TEXT = /\/[a-z_]|\[\]|[{}=<>]|\b\w+_\w+\b/;

export function findOldWords(text, glossary, { file, kind, lineOffset = 0, includeAmbiguous = false }) {
  const found = [];
  const lines = text.split('\n');
  for (const entry of glossary.words) {
    if (entry.ambiguous && !includeAmbiguous) continue;
    const pattern = wordPattern(entry.word);
    lines.forEach((line, index) => {
      const candidate = kind === 'ui' ? line.replace(CODE_TOKEN, match => ' '.repeat(match.length)) : line;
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
  return /^apps\/studio\/.+\.(?:tsx|ts|mjs|js)$/.test(path) && !/\.(?:test|spec|d)\.[^.]+$/.test(path)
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
        for (const text of visibleTexts(source)) warnings.push(...findOldWords(text.text, glossary, { file, kind: 'ui', lineOffset: text.line - 1, ...options }));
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
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
  const tracked = new Set(files);
  const read = file => {
    if (unsafe(file) || !tracked.has(file)) return null;
    try {
      const path = resolve(root, file);
      if (statSync(path).size > MAX_BYTES) return null;
      return readFileSync(path, 'utf8');
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  };
  let glossaryPath = options.glossary;
  let glossarySource = null;
  if (glossaryPath) glossarySource = readFileSync(resolve(root, glossaryPath), 'utf8');
  else {
    glossaryPath = GLOSSARY_CANDIDATES.find(candidate => tracked.has(candidate)) ?? null;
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
