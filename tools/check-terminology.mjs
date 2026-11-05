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
// "revision (i UI)" is old in UI text only; documents explain the code name and are not checked for it.
const UI_ONLY_NOTE = /^(?:i\s+)?ui$/i;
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
  // Plain names are retained in any case; code names keep their case: `croupier` retains the
  // code name, not the product name Croupier.
  const retainedPlain = new Set();
  const retainedCode = new Set();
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
        for (const span of (row.cells[0] ?? '').matchAll(/`([^`]+)`/g)) { retained.add(span[1].toLowerCase()); retainedCode.add(span[1]); }
        for (const plain of (row.cells[0] ?? '').replace(/`[^`]*`/g, ' ').split(/[,;]/)) {
          const word = plain.replace(/\([^)]*\)/g, '').trim();
          if (word && !/\s/.test(word)) { retained.add(word.toLowerCase()); retainedPlain.add(word.toLowerCase()); }
        }
      }
    }
  }
  const active = words.filter(entry => !retainedPlain.has(entry.word.toLowerCase()) && !retainedCode.has(entry.word));
  // An old word that differs from a retained code name only in case is checked in its own case only.
  const caseOnly = entry => [...retainedCode].some(code => code.toLowerCase() === entry.word.toLowerCase());
  for (const entry of active) {
    // A word the glossary qualifies, "bord (för bilden)", is old only in that sense;
    // the lint cannot read the sense, so such words are checked only on request.
    entry.uiOnly = UI_ONLY_NOTE.test(entry.note);
    entry.ambiguous = Boolean(entry.note) && !entry.uiOnly;
    entry.caseSensitive = caseOnly(entry);
    entry.pattern = wordPattern(entry.word, { caseSensitive: entry.caseSensitive });
  }
  return { words: active, retained: [...retained].sort(), suppressed: words.length - active.length, hasColumn };
}

export function wordPattern(word, { caseSensitive = false } = {}) {
  const trimmed = word.trim();
  const literal = trimmed.split(/\s+/).map(escapeRegExp).join('\\s+');
  // rum → rummet: a final consonant doubles before a Swedish ending.
  const doubled = /[bdfgklmnprstv]$/i.test(trimmed) ? `${escapeRegExp(trimmed.at(-1))}?` : '';
  return new RegExp(`${BOUNDARY_BEFORE}(${literal}${doubled}${INFLECTIONS})${BOUNDARY_AFTER}`, caseSensitive ? 'gu' : 'giu');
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

// Text a person can read in a TSX/TS/JS file: string literals, template literals
// (each placeholder masked, the text around it read) and JSX text. Identifiers,
// paths, selectors and class names are code; a lone word in a string is text only
// when it starts with a capital letter, a lone word between tags always is.
const CODE_LIKE = value => !/\s/.test(value) && (/^[^\p{Lu}]/u.test(value) || /[^\p{L}]/u.test(value));
const CODE_TOKEN = /\S*[\p{L}\d][_./][\p{L}\d]\S*|\b[\p{Ll}\d]+(?:-[\p{Ll}\d]+)+\b/gu;
// A template literal starts at its backtick and a regular expression at its slash;
// literalEnd and regexEnd find their ends.
const SCRIPT_TOKEN = /\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`/;
// A placeholder stands for a value, so "${n} rum" is still a phrase and not a lone word.
const PLACEHOLDER = '…';
const LONE_WORD = /^\p{L}[\p{L}-]*\p{L}[.,:;!?…]?$/u;
// A class list kept in a constant ('rounded-lg border px-3'): lower-case ASCII tokens, at
// least half of them utilities (px-3, hover:bg-x, w-[13px]); "rum: 3 kvar" is a phrase.
const CLASS_TOKEN = /^[a-z0-9!:\-[\]#%()./_,=&>*@]+$/;
const UTILITY = /[a-z0-9\]][-:][a-z0-9[]|\[/;
const CLASS_LIKE = value => {
  const tokens = value.split(/\s+/).filter(token => token !== PLACEHOLDER);
  const utilities = tokens.filter(token => UTILITY.test(token)).length;
  return utilities > 0 && utilities * 2 >= tokens.length && tokens.every(token => CLASS_TOKEN.test(token));
};

// A '/' starts a regular expression where an expression can start; after a name, a
// number or a closing bracket it divides.
function startsRegex(source, index) {
  let i = index - 1;
  while (i >= 0 && /\s/.test(source[i])) i--;
  return i < 0 || '(,=:[!&|?{};+-*%<>~^'.includes(source[i])
    || (/(?:^|[^\p{L}\p{N}_$])(?:return|typeof|case|in|of|void|yield|await|delete|throw|new|else|do)$/u.test(source.slice(Math.max(0, i - 10), i + 1)));
}

// One past the regular expression starting at `index` (with its flags), or -1 when it does not close on its line.
function regexEnd(source, index) {
  let inClass = false;
  for (let i = index + 1; i < source.length; i++) {
    const char = source[i];
    if (char === '\\') i++;
    else if (char === '\n' || char === '\r') return -1;
    else if (inClass) inClass = char !== ']';
    else if (char === '[') inClass = true;
    else if (char === '/') {
      let end = i + 1;
      while (/[a-z]/i.test(source[end] ?? '')) end++;
      return end;
    }
  }
  return -1;
}

// One past the quote that closes the string or template starting at `index`. A plain
// string also ends at its line end; a template skips the code in its placeholders.
// An unclosed template ends at the end of the source.
function literalEnd(source, index) {
  const quote = source[index];
  for (let i = index + 1; i < source.length;) {
    const char = source[i];
    if (char === '\\') i += 2;
    else if (char === quote) return i + 1;
    else if (quote !== '`' && (char === '\n' || char === '\r')) return i;
    else if (quote === '`' && char === '$' && source[i + 1] === '{') i = balancedEnd(source, i + 1);
    else i++;
  }
  return source.length;
}
const closedTemplate = (source, index, end) => end - 1 > index && source[end - 1] === '`';

// One past the bracket that closes the one at `index`; strings, templates, regular
// expressions and comments inside are skipped.
function balancedEnd(source, index) {
  const open = source[index], close = { '{': '}', '(': ')', '[': ']' }[open];
  let depth = 0;
  for (let i = index; i < source.length;) {
    const char = source[i];
    if (char === '"' || char === "'" || char === '`') { i = literalEnd(source, i); continue; }
    if (char === '/' && (source[i + 1] === '/' || source[i + 1] === '*')) {
      const end = source[i + 1] === '/' ? source.indexOf('\n', i) : source.indexOf('*/', i + 2) + 1;
      i = end <= 0 ? source.length : end + 1;
      continue;
    }
    if (char === '/' && startsRegex(source, i)) {
      const end = regexEnd(source, i);
      if (end > 0) { i = end; continue; }
    }
    if (char === open) depth++;
    else if (char === close && --depth === 0) return i + 1;
    i++;
  }
  return source.length;
}

// The template's text with every ${…} replaced by one placeholder (and the line breaks
// inside it, so that later lines keep their numbers), and the code ranges of the
// placeholders, whose own strings are read separately.
function templateParts(source, index, end) {
  let text = '';
  const code = [];
  const last = end - 1;
  for (let i = index + 1; i < last;) {
    if (source[i] === '\\') { text += source.slice(i, i + 2); i += 2; }
    else if (source[i] === '$' && source[i + 1] === '{') {
      const close = Math.min(balancedEnd(source, i + 1), last);
      text += PLACEHOLDER + '\n'.repeat(source.slice(i, close).split('\n').length - 1);
      code.push([i + 2, close - 1]);
      i = close;
    } else text += source[i++];
  }
  return { text, code };
}

// Class lists are code: the strings in className=/className:/class= values and in
// cn(), cva(), clsx() and twMerge() arguments are blanked, keeping offsets and line
// breaks, so that `border` never reads as the word bord.
const CLASS_LIST = /\bclassName\s*[=:]\s*(?=["'`{])|\bclass\s*=\s*(?=["'`{])|\b(?:cn|cva|clsx|twMerge)\s*(?=\()/g;
function blankLiterals(span) {
  let out = '';
  for (let i = 0; i < span.length;) {
    const char = span[i];
    if (char === '"' || char === "'" || char === '`') {
      const end = literalEnd(span, i), closed = end - 1 > i && span[end - 1] === char;
      out += char + blank(span.slice(i + 1, closed ? end - 1 : end)) + (closed ? char : '');
      i = end;
    } else if (char === '/' && (span[i + 1] === '/' || span[i + 1] === '*')) {
      const end = span[i + 1] === '/' ? span.indexOf('\n', i) : span.indexOf('*/', i + 2) + 2;
      const stop = end <= 1 ? span.length : end;
      out += span.slice(i, stop);
      i = stop;
    } else { out += char; i++; }
  }
  return out;
}
function maskClassLists(source) {
  let out = '', last = 0;
  for (const match of source.matchAll(CLASS_LIST)) {
    const start = match.index + match[0].length;
    if (match.index < last) continue;
    const end = source[start] === '{' || source[start] === '(' ? balancedEnd(source, start) : literalEnd(source, start);
    out += source.slice(last, start) + blankLiterals(source.slice(start, end));
    last = end;
  }
  return out + source.slice(last);
}
// In a JSX file also tag starts (<name, </name, <>, </>), tag ends (>, />) and braces.
// A lone '/' comes last, after '/>', and is a regular expression or a division.
const JSX_TOKEN = new RegExp(`${SCRIPT_TOKEN.source}|<\\/?[\\p{L}_$][\\p{L}\\p{N}_$.:-]*(?=[\\s/>])|<\\/?(?=>)|\\/?>|[{}]|\\/`, 'u');
const SCRIPT_TOKENS = new RegExp(`${SCRIPT_TOKEN.source}|\\/`, 'u');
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
export function* visibleTexts(input, { jsx = true } = {}) {
  const source = maskClassLists(input);
  // Tokens arrive in source order, so the line is counted forward from the last token.
  let cursor = 0, line = 1;
  const lineOf = index => {
    for (; cursor < index; cursor++) if (source.charCodeAt(cursor) === 10) line++;
    return line;
  };
  const tokens = new RegExp(jsx ? JSX_TOKEN.source : SCRIPT_TOKENS.source, 'gu');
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
    // Between tags both a sentence and a lone word (<dt>Rummen</dt>) are text.
    return value && /\p{L}{2}/u.test(value) && (/\s/.test(value) || LONE_WORD.test(value)) ? { line: lineOf(from + run[0].search(/\S/)), text: value } : null;
  };
  for (let token; (token = tokens.exec(source));) {
    const { 0: text, index } = token;
    const top = frames.at(-1);
    let item = null, placeholders = [];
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
    } else if (text === '/') {
      // A regular expression is skipped whole, so a quote or backtick in it starts no string.
      const end = startsRegex(source, index) ? regexEnd(source, index) : -1;
      if (end > 0) tokens.lastIndex = end;
    } else if (text[0] !== '/') {
      let raw = text.slice(1, -1);
      if (text === '`') {
        const end = literalEnd(source, index);
        // An unclosed backtick starts no template; the scan goes on after it.
        if (!closedTemplate(source, index, end)) continue;
        ({ text: raw, code: placeholders } = templateParts(source, index, end));
        tokens.lastIndex = end;
      }
      // Line breaks stay, so a word in a multi-line template is reported on its own line.
      const lines = raw.split('\n').map(part => part.replace(/\s+/g, ' ').trim());
      const first = lines.findIndex(Boolean);
      const value = first < 0 ? '' : lines.slice(first).join('\n').trimEnd();
      if (value && !CODE_LIKE(value) && !CLASS_LIKE(value) && !TECHNICAL_TEXT.test(value)) item = { line: lineOf(index) + first, text: value };
    }
    if (item) yield item;
    // A placeholder is code, but the strings in it (`${open ? 'Öppet' : 'Pausat'}`) are text of their own.
    for (const [from, to] of placeholders) {
      const offset = lineOf(from) - 1;
      for (const nested of visibleTexts(source.slice(from, to), { jsx })) yield { line: offset + nested.line, text: nested.text };
    }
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
    if ((entry.ambiguous && !includeAmbiguous) || (entry.uiOnly && kind !== 'ui')) continue;
    const pattern = entry.pattern ?? wordPattern(entry.word, entry);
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
  const uiOnly = glossary?.words.filter(entry => entry.uiOnly).map(entry => entry.word) ?? [];
  return { schemaVersion: 1, glossary: { path: glossaryPath, words: glossary?.words.length ?? 0, ambiguous, uiOnly, includeAmbiguous, retained: glossary?.retained.length ?? 0,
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
    const uiOnly = result.glossary.uiOnly.length ? ` ${result.glossary.uiOnly.length} ord kontrolleras bara i UI: ${result.glossary.uiOnly.join(', ')}.` : '';
    console.log(`Ordlista: ${result.glossary.path ?? 'saknas'} (${result.glossary.words} gamla ord, ${result.glossary.retained} bevarade driftnamn).${skipped}${uiOnly} `
      + `Granskade ${result.scanned.documents} dokument och ${result.scanned.ui} UI-filer: ${result.counts.document} varningar i dokument, ${result.counts.ui} i UI.`);
  }
  return options.strict && result.warnings.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
