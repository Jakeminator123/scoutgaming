import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BLACKJACK_SEATS, LEGACY_MOBILE_BOXES, defaultBlackjackTableGeometry } from '../packages/presentation/contracts/composition-settings.mjs';

// A reading check of the UI rules in docs/design/README.md (Johns rules R1-R10 and the game view's
// G1-G9). It warns with file:line and never fails: the rules are design guidance, not locks
// (AGENTS.md forbids plans that lock menu counts or layout). Exit 0 with or without warnings;
// exit 1 only when the check itself cannot run (no Git file list, an unreadable file, bad arguments).
// `--json` prints {schemaVersion, rules, counts, scanned, warnings:[{file,line,category,detail}]},
// the json-warnings shape of the circulation report (tools/check-all.mjs, branch
// jakob/claude-kretslopp-1103; the orchestrator registers this check in tools/kretslopp-policy.json).
// Until then it runs by hand. Everything is a heuristic over source text (TSX/JSX, CSS, HTML), except
// G1 and R4, which run the real modules on synthetic input.
//
// Register of the rules this check reads (docs/design/README.md#regler); R5-R10 and G2-G5, G7-G9
// need rendering or judgement and are not read here. R7 (old words) belongs to
// tools/check-terminology.mjs, which ships in PR #918 and applies after merge; until then R7 is
// reviewed by hand against docs/TERMINOLOGI.md.
export const UI_RULES = Object.freeze([
  { id: 'R1', rule: 'En primär lime-knapp per vy; dialoger och sidopaneler räknas som egna vyer.',
    reads: 'variant:\'primary\', variant="primary", "btn primary" och sg-btn-primary per vy: en komponent, dess tab===\'…\'-grenar och varje Dialog, Sheet, Drawer och <dialog> för sig; alternativ i samma villkor räknas en gång. Råa lime-klasser (bg-lime) och knappar utan variant läses inte.' },
  { id: 'R2', rule: 'Nivåväxlare, chips och flikar är 40 px höga.',
    reads: 'chip-, flik- och växlarklasser i Admins kit (kit.tsx), partnerportalens CSS (portal.css, form.css) och portalradens nivåväxlare i verktygsytans admin.css: h-10/min-h-10 eller height/min-height ≥ 40 px.' },
  { id: 'R3', rule: 'Visa inget som inte fungerar: ingen "kommer snart"-text.',
    reads: '"kommer snart", "kommer senare" och "inte ansluten ännu" i text utanför kommentarer.' },
  { id: 'R4', rule: 'Sidomeny i högst fem grupper.',
    reads: 'adminMenu i apps/admin/components/admin/admin-menu.mjs, grupperad som sidomenyn (intilliggande poster med samma group): fler än fem grupper eller ett menyval utan adress.' },
  { id: 'G1', rule: 'Stående telefon visar alla sju platser, var och en med minst 44 px tryckyta.',
    reads: 'layoutGameOverlay i packages/presentation/runtime/game-overlay-layout.mjs, körd på stående telefonbredder med ett bord på sju och ett sparat på tre mobilplatser.' },
  { id: 'G6', rule: 'En spelare som lämnar får inga Hit/Stand- eller försäkringsknappar.',
    reads: 'raderna i available() (services/game/public/shared-room-controller.mjs) som sätter result.act och result.insurance: villkor på leaving.' },
]);

const R1_ROOTS = ['apps/admin/client/', 'apps/admin/components/', 'apps/web/app/', 'apps/web/components/'];
const R3_ROOTS = [...R1_ROOTS, 'services/game/public/'];
const R3_PHRASES = ['kommer snart', 'kommer senare', 'inte ansluten ännu'];
export const R2_TARGETS = Object.freeze([
  { file: 'apps/admin/components/admin/kit/kit.tsx' },
  { file: 'apps/admin/components/portal/portal.css' },
  { file: 'apps/admin/components/portal/form.css' },
  // Only the portal row's level switch (1 Admin · 2 Partnerportalen · 3 Lobbyn) is read in the tool surface's admin.css.
  { file: 'apps/admin/components/admin/tool-css/admin.css', selectors: ['.studio-portal-bar nav a'] },
]);
const NAVIGATION = 'apps/admin/components/admin/admin-menu.mjs';
const LAYOUT = 'packages/presentation/runtime/game-overlay-layout.mjs';
const CONTROLLER = 'services/game/public/shared-room-controller.mjs';
const MIN_TARGET_PX = 40;

const testFile = path => /(?:^|\/)(?:test|tests|__tests__|fixtures)\//.test(path) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path) || /\.d\.[cm]?ts$/.test(path);
const lineAt = (text, offset) => { let line = 1; for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) line++; return line; };
const blank = text => text.replace(/[^\n]/g, ' ');

// Comments become spaces, offsets and line numbers stay. Strings and template literals are kept
// (they carry visible text); a ' or " string ends at its line, so a stray apostrophe in JSX text
// cannot swallow the rest of the file.
export function stripComments(source, kind = 'js') {
  if (kind === 'html') return source.replace(/<!--[\s\S]*?(?:-->|$)/g, blank);
  if (kind === 'css') return source.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, blank);
  let out = '', i = 0, quote = null;
  while (i < source.length) {
    const c = source[i], next = source[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += next ?? ''; i += 2; continue; }
      if (c === quote || (c === '\n' && quote !== '`')) quote = null;
      i++; continue;
    }
    if (c === '/' && next === '/' && source[i - 1] !== ':') { const end = source.indexOf('\n', i); const stop = end < 0 ? source.length : end; out += blank(source.slice(i, stop)); i = stop; continue; }
    if (c === '/' && next === '*') { const end = source.indexOf('*/', i + 2); const stop = end < 0 ? source.length : end + 2; out += blank(source.slice(i, stop)); i = stop; continue; }
    if (c === '\'' || c === '"' || c === '`') quote = c;
    out += c; i++;
  }
  return out;
}

// Blank the inside of one-line ' and " strings, and template text except its ${…} braces, so
// brackets, ? and : inside them do not count.
const maskStrings = text => text.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, match => match[0] + ' '.repeat(match.length - 2) + match.at(-1))
  .replace(/`(?:[^`\\]|\\.)*`/g, match => match.replace(/[^{}\n`]/g, ' '));

// Blank JSX text (between > and <, outside {…}) so `<h2>Vill du spela?</h2>` or `<p>Obs: text</p>`
// do not read as ternary separators. JSX comments {/* … */} are already blank after stripComments.
// A < starts a tag only after an operator, a bracket or `return` (not after a name: useState<T>).
// Each open element remembers the brace depth of its children; text counts only at that depth, so
// `{busy ? <A>x</A> : null}` keeps its ? and :.
const TAG_START = /[A-Za-z_$>]/;
export function maskJsxText(masked) {
  const out = masked.split('');
  const stack = [];
  let depth = 0;
  const tagContext = i => {
    let j = i - 1;
    while (j >= 0 && /\s/.test(masked[j])) j--;
    if (j < 0 || '(,=?:&|{}[>;!'.includes(masked[j])) return true;
    return /\breturn$/.test(masked.slice(Math.max(0, j - 5), j + 1));
  };
  for (let i = 0; i < masked.length;) {
    const c = masked[i], children = stack.length > 0 && stack.at(-1) === depth;
    if (c === '<' && (masked[i + 1] === '/' ? children : TAG_START.test(masked[i + 1] ?? '') && (children || tagContext(i)))) {
      const { end, selfClosing } = openingTagEnd(masked, i);
      if (masked[i + 1] === '/') stack.pop();
      else if (!selfClosing) stack.push(depth);
      i = end; continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (children && c !== '\n') out[i] = ' ';
    i++;
  }
  return out.join('');
}

// Top-level ternary separators (? and :) of the block [start, end); ?. ?? and ?: are not ternaries.
// A block without a top-level ? is an object or a call, and its colons are not alternatives.
function ternarySeparators(masked, [start, end]) {
  const marks = [];
  let depth = 0, question = false;
  for (let i = start + 1; i < end - 1; i++) {
    const c = masked[i];
    if ('({['.includes(c)) depth++;
    else if (')}]'.includes(c)) depth--;
    else if (depth === 0 && c === '?') {
      const next = masked[i + 1];
      if (next === '?') { i++; continue; }
      if ((next === '.' && !/\d/.test(masked[i + 2] ?? '')) || next === ':') continue;
      question = true; marks.push(i);
    } else if (depth === 0 && c === ':') marks.push(i);
  }
  return question ? marks : [];
}
// Two offsets are alternatives when a ternary in their smallest common block separates them.
function alternatives(masked, a, b) {
  const [first, second] = a < b ? [a, b] : [b, a];
  let block = enclosingBlock(masked, first);
  while (block[1] <= second && block[0] > 0) block = enclosingBlock(masked, block[0]);
  // Separate statements in a function body are not one expression.
  let depth = 0;
  for (let i = block[0] + 1; i < block[1] - 1; i++) {
    const c = masked[i];
    if ('({['.includes(c)) depth++;
    else if (')}]'.includes(c)) depth--;
    else if (c === ';' && depth === 0 && first < i && i < second) return false;
  }
  return ternarySeparators(masked, block).some(mark => first < mark && mark < second);
}
// The largest set of primaries that can show at the same time. Each pair is compared once; above
// twelve primaries a greedy set in source order is a lower bound.
function coexisting(items, alternative) {
  const apart = items.map((a, i) => items.map((b, j) => i !== j && alternative(a, b)));
  const compatible = set => set.every((i, k) => set.slice(k + 1).every(j => !apart[i][j]));
  let best = items.length ? [0] : [];
  if (items.length > 12) {
    best = [];
    for (let i = 0; i < items.length; i++) if (compatible([...best, i])) best.push(i);
  } else for (let mask = 1; mask < 1 << items.length; mask++) {
    const set = items.map((_, index) => index).filter(index => mask & (1 << index));
    if (set.length > best.length && compatible(set)) best = set;
  }
  return best.map(index => items[index]);
}

// The innermost {…} or (…) around an offset, as [start, end).
function enclosingBlock(masked, offset) {
  const close = { '{': '}', '(': ')' };
  let depth = 0, start = -1;
  for (let i = offset - 1; i >= 0; i--) {
    const c = masked[i];
    if (c === '}' || c === ')') depth++;
    else if (c === '{' || c === '(') { if (depth === 0) { start = i; break; } depth--; }
  }
  if (start < 0) return [0, masked.length];
  const open = masked[start], shut = close[open];
  depth = 0;
  for (let i = start; i < masked.length; i++) {
    if (masked[i] === open) depth++;
    else if (masked[i] === shut && --depth === 0) return [start, i + 1];
  }
  return [start, masked.length];
}

// End of a JSX opening tag that starts at `offset` ('<'), skipping {…} expressions and quoted values.
function openingTagEnd(masked, offset) {
  let depth = 0;
  for (let i = offset + 1; i < masked.length; i++) {
    const c = masked[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return { end: i + 1, selfClosing: masked[i - 1] === '/' };
  }
  return { end: masked.length, selfClosing: true };
}

// Dialogs and side panels are their own views (R1). Names with a dot are Radix parts (Dialog.Content).
const DIALOG_TAGS = ['Dialog', 'Dialog.Root', 'Dialog.Content', 'DialogContent', 'DialogPrimitive.Content', 'AlertDialog', 'AlertDialog.Root',
  'AlertDialog.Content', 'AlertDialogContent', 'Sheet', 'SheetContent', 'Drawer', 'DrawerContent', 'Modal', 'dialog'];
function dialogRegions(masked) {
  const regions = [];
  for (const name of DIALOG_TAGS) {
    const escaped = name.replace(/\./g, '\\.');
    const tags = [...masked.matchAll(new RegExp(`<(/?)${escaped}(?=[\\s>/])`, 'g'))];
    for (let index = 0; index < tags.length; index++) {
      const tag = tags[index];
      if (tag[1]) continue;
      const { end, selfClosing } = openingTagEnd(masked, tag.index);
      if (selfClosing) continue;
      let depth = 1, stop = masked.length;
      for (const later of tags.slice(index + 1)) {
        if (later.index < end) continue;
        if (later[1]) { if (--depth === 0) { stop = later.index; break; } }
        else if (!openingTagEnd(masked, later.index).selfClosing) depth++;
      }
      regions.push({ start: tag.index, end: stop, name, line: lineAt(masked, tag.index) });
    }
  }
  return regions;
}

// Conditional rendering on a value: `tab==='x' &&`, `phase === 'form' ?`. A branch runs to the next
// branch in the same {…} or (…) block, or to the end of that block. Two primaries in branches of the
// same variable with different values never show together.
function branchRegions(masked, text) {
  const pattern = /([A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*)\s*===?\s*(['"])([^'"\n]+)\2(?=\s*(?:&&|\?(?![.?])))/g;
  const matches = [...text.matchAll(pattern)].map(match => ({ index: match.index, variable: match[1].replace(/\?\./g, '.'), value: match[3], block: enclosingBlock(masked, match.index) }));
  return matches.map((match, index) => {
    const following = matches.slice(index + 1).find(other => other.block[0] === match.block[0] && other.index > match.index);
    return { start: match.index, end: following ? following.index : match.block[1], variable: match.variable, value: match.value };
  });
}

// A return statement runs to its first top-level ; or to the end of its block. Two primaries in
// separate returns (if(page==='x') return …; return …) never show together.
function returnRegions(masked) {
  const regions = [];
  for (const match of masked.matchAll(/\breturn\b/g)) {
    let depth = 0, end = masked.length;
    for (let i = match.index + 6; i < masked.length; i++) {
      const c = masked[i];
      if ('({['.includes(c)) depth++;
      else if (')}]'.includes(c)) { if (depth === 0) { end = i; break; } depth--; }
      else if (c === ';' && depth === 0) { end = i; break; }
    }
    regions.push({ start: match.index, end });
  }
  return regions;
}

// The condition and side of the innermost ternary an offset sits in: `c ? ' sg-btn-primary' : ''` and
// `c ? '' : ' sg-btn-primary'` are the same condition on opposite sides.
function ternaryPosition(masked, text, offset) {
  let block = enclosingBlock(masked, offset);
  for (let guard = 0; guard < 64; guard++) {
    // In a statement list (a function body) only the offset's own statement counts.
    const semicolons = [];
    for (let i = block[0] + 1, depth = 0; i < block[1] - 1; i++) {
      const c = masked[i];
      if ('({['.includes(c)) depth++;
      else if (')}]'.includes(c)) depth--;
      else if (c === ';' && depth === 0) semicolons.push(i);
    }
    const from = semicolons.filter(i => i < offset).at(-1) ?? block[0], to = semicolons.find(i => i > offset) ?? block[1];
    const marks = ternarySeparators(masked, block).filter(i => from < i && i < to), question = marks.filter(i => i < offset && masked[i] === '?').at(-1);
    if (question !== undefined) {
      const before = marks.filter(i => i < question && masked[i] === ':').at(-1) ?? from;
      const colon = marks.find(i => i > question && masked[i] === ':');
      return { condition: text.slice(before + 1, question).replace(/\s+/g, ' ').replace(/^(?:const|let|var)\s+[\w$]+\s*=\s*|^return\s+/, '').trim(), side: colon !== undefined && colon < offset ? 'else' : 'then' };
    }
    if (semicolons.length || block[0] <= 0) return null;
    block = enclosingBlock(masked, block[0]);
  }
  return null;
}

const COMPONENT = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)\s*[:=])/gm;
const PRIMARY = /variant\s*[:=]\s*\{?\s*(['"`])primary\1|\bbtn\s+primary\b|\bsg-btn-primary\b/g;
const innermost = (regions, offset) => regions.filter(region => region.start <= offset && offset < region.end).sort((a, b) => b.start - a.start)[0] ?? null;
const contains = (outer, inner) => outer.start <= inner.start && inner.end <= outer.end;

export function primaryButtonWarnings(file, source) {
  const text = stripComments(source), masked = maskJsxText(maskStrings(text));
  const offsets = [...text.matchAll(PRIMARY)].map(match => match.index);
  if (offsets.length < 2) return [];
  const components = [...text.matchAll(COMPONENT)].map(match => ({ index: match.index, name: match[1] ?? match[2] }));
  const dialogs = dialogRegions(masked), branches = branchRegions(masked, text), returns = returnRegions(masked);
  const views = new Map();
  for (const offset of offsets) {
    const component = components.filter(row => row.index <= offset).at(-1)?.name ?? '(filen)', dialog = innermost(dialogs, offset);
    const key = dialog ? `dialog:${dialog.start}` : `component:${component}`;
    const view = views.get(key) ?? { label: dialog ? `${dialog.name} på rad ${dialog.line} i ${component}` : component, primaries: [] };
    view.primaries.push({ offset, branches: branches.filter(region => region.start <= offset && offset < region.end), ret: innermost(returns, offset), ternary: ternaryPosition(masked, text, offset) });
    views.set(key, view);
  }
  // Alternatives never show together: two sides of one ternary, two values of one variable, two return
  // statements, or the same condition on opposite sides.
  const alternative = (a, b) => alternatives(masked, a.offset, b.offset)
    || a.branches.some(x => b.branches.some(y => x.variable === y.variable && x.value !== y.value))
    || Boolean(a.ret && b.ret && a.ret !== b.ret && !contains(a.ret, b.ret) && !contains(b.ret, a.ret))
    || Boolean(a.ternary && b.ternary && a.ternary.condition === b.ternary.condition && a.ternary.side !== b.ternary.side);
  const warnings = [];
  for (const view of views.values()) {
    const shown = coexisting(view.primaries, alternative);
    if (shown.length < 2) continue;
    const shared = shown[0].branches.find(branch => shown.every(other => other.branches.some(row => row.variable === branch.variable && row.value === branch.value)));
    const where = shared ? `${view.label}, ${/tab|flik/i.test(shared.variable) ? 'fliken' : shared.variable} '${shared.value}'` : view.label;
    const lines = [...new Set(shown.map(row => lineAt(text, row.offset)))];
    warnings.push({ file, line: lineAt(text, shown[1].offset), category: 'R1',
      detail: `${shown.length} primära knappar kan synas samtidigt (${where}; rad ${lines.join(', ')}). En primär per vy; resten sekundära eller ghost.` });
  }
  return warnings.sort((a, b) => a.line - b.line);
}

// Largest fixed height a Tailwind class list gives (h-*, min-h-*, size-*), without variant prefixes.
export function tailwindHeightPx(classes) {
  let best = 0;
  for (const match of classes.matchAll(/(?<![\w:-])(?:min-h|h|size)-(?:(\d+(?:\.\d+)?)|\[(\d+(?:\.\d+)?)(px|rem)\])(?![\w-])/g)) {
    const value = match[1] !== undefined ? Number(match[1]) * 4 : Number(match[2]) * (match[3] === 'rem' ? 16 : 1);
    best = Math.max(best, value);
  }
  return best;
}
const cssLengthPx = value => { const match = /^\s*(\d+(?:\.\d+)?)(px|rem)\s*(?:!important)?\s*$/.exec(value); return match ? Number(match[1]) * (match[2] === 'rem' ? 16 : 1) : 0; };

const CONTROL_EXPORT = /^export\s+const\s+((?:chip|\w*trigger|\w*toggle|\w*switch|\w*segment)\w*)\s*=/gim;
export function kitHeightWarnings(file, source) {
  const text = stripComments(source), warnings = [];
  for (const match of text.matchAll(CONTROL_EXPORT)) {
    const rest = text.slice(match.index), end = rest.search(/;\s*(?:\n|$)/);
    const statement = end < 0 ? rest : rest.slice(0, end);
    // cva(base, {variants}): the base string is the first argument; a plain constant is one string.
    const base = /^[^=]*=\s*cva\(\s*(['"`])([\s\S]*?)\1/.exec(statement)?.[2] ?? statement;
    const px = tailwindHeightPx(base);
    if (px < MIN_TARGET_PX) warnings.push({ file, line: lineAt(text, match.index), category: 'R2',
      detail: `${match[1]} är ${px ? px + ' px' : 'utan fast höjd'}; chips, flikar och nivåväxlare ska vara minst ${MIN_TARGET_PX} px (h-10 eller min-h-10).` });
  }
  return warnings;
}

// Style rules with their selectors and declarations; `nested` marks a rule inside an at-rule
// (@media, @supports), which does not hold at every width.
function cssRules(text) {
  const rules = [], stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '{') {
      const prelude = text.slice(start, i), trimmed = prelude.trim();
      if (trimmed.startsWith('@')) stack.push(null);
      else {
        const close = text.indexOf('}', i), body = text.slice(i + 1, close < 0 ? text.length : close);
        const declarations = Object.fromEntries(body.split(';').map(part => part.split(':')).filter(part => part.length > 1).map(([name, ...value]) => [name.trim().toLowerCase(), value.join(':').trim()]));
        const offset = start + prelude.length - prelude.trimStart().length, nested = stack.length > 0;
        for (const selector of trimmed.split(',').map(part => part.trim().replace(/\s+/g, ' ')).filter(Boolean)) rules.push({ selector, offset, declarations, nested });
        stack.push('rule');
      }
      start = i + 1;
    } else if (c === '}') { stack.pop(); start = i + 1; }
    else if (c === ';' && stack.at(-1) !== 'rule') start = i + 1;
  }
  return rules;
}
// A base control selector: its last compound is one control class (.chip, .tab, .segment, .switch,
// .toggle) or a button/link inside a tab, chip, segment, switch, toggle or level container. Variants
// (.chip.ok, :hover, [data-state]) and containers (.tabs, .room-card-chips) are not controls.
export function isControlSelector(selector) {
  const parts = selector.split(/\s*[\s>+~]\s*/).filter(Boolean), last = parts.at(-1) ?? '';
  if (/^\.[\w-]*(?:chip|tab|segment|switch|toggle)$/.test(last)) return true;
  return /^(?:button|a)$/.test(last) && parts.slice(0, -1).some(part => /tab|chip|segment|switch|toggle|level/i.test(part));
}
export function cssHeightWarnings(file, source, selectors = null) {
  const text = stripComments(source, 'css'), rules = cssRules(text), seen = new Map();
  for (const rule of rules) {
    if (selectors ? !selectors.includes(rule.selector) : !isControlSelector(rule.selector)) continue;
    const entry = seen.get(rule.selector) ?? { offset: rule.offset, px: 0 };
    // Only a height outside media queries holds at every width.
    if (!rule.nested) for (const name of ['height', 'min-height', 'block-size', 'min-block-size']) if (rule.declarations[name]) entry.px = Math.max(entry.px, cssLengthPx(rule.declarations[name]));
    seen.set(rule.selector, entry);
  }
  return [...seen].filter(([, entry]) => entry.px < MIN_TARGET_PX).map(([selector, entry]) => ({ file, line: lineAt(text, entry.offset), category: 'R2',
    detail: `${selector} har ${entry.px ? entry.px + ' px' : 'ingen fast höjd utanför mediafrågor'}; chips, flikar och nivåväxlare ska vara minst ${MIN_TARGET_PX} px (height eller min-height). Ett chip som bara visar status kan undantas.` }));
}

export function placeholderTextWarnings(file, source) {
  const kind = file.endsWith('.html') ? 'html' : 'js';
  const text = stripComments(source, kind).toLowerCase(), warnings = [];
  for (const phrase of R3_PHRASES) {
    let index = text.indexOf(phrase);
    while (index >= 0) {
      warnings.push({ file, line: lineAt(text, index), category: 'R3', detail: `"${phrase}" i synlig text. Visa inget som inte fungerar; ett ärligt tomt tillstånd säger vad som saknas och vad som gör att det kommer.` });
      index = text.indexOf(phrase, index + phrase.length);
    }
  }
  return warnings;
}

/** Admins meny (adminMenu) som grupper, som sidomenyn ritar dem (navSections i components/portal/portal-shell.tsx):
 *  intilliggande poster med samma group bildar en grupp, en post utan group är en egen. */
export function menuGroups(menu) {
  if (!Array.isArray(menu)) return undefined;
  const groups = [];
  for (const item of menu) {
    const last = groups.at(-1);
    if (item?.group && last?.group === item.group) last.links.push(item);
    else groups.push({ id: item?.group ?? item?.id, group: item?.group, label: item?.group ?? item?.label ?? item?.id, links: [item] });
  }
  return groups;
}

export function navigationWarnings(file, source, groups) {
  const declared = Math.max(1, source.split('\n').findIndex(line => /\b(?:adminMenu|adminNavigationGroups)\s*=/.test(line)) + 1);
  if (!Array.isArray(groups)) return [{ file, line: declared, category: 'R4', detail: 'adminMenu är ingen lista; menyns grupper kan inte läsas.' }];
  const warnings = [];
  if (groups.length > 5) warnings.push({ file, line: declared, category: 'R4', detail: `Sidomenyn har ${groups.length} grupper; högst fem.` });
  for (const link of groups.flatMap(group => Array.isArray(group?.links) ? group.links : [])) {
    if (typeof link?.href === 'string' && link.href) continue;
    const line = source.split('\n').findIndex(text => typeof link?.id === 'string' && text.includes(`'${link.id}'`)) + 1;
    warnings.push({ file, line: line || declared, category: 'R4', detail: `Menyvalet ${link?.label ?? link?.id ?? '(utan namn)'} saknar adress.` });
  }
  return warnings;
}

// G1 (Bordsstandarden, Jakob 2026-11-07): run the real overlay layout on standing phones. A table with seven phone
// seats and one saved with three (the old window, derived to seven) must both give all seven boxes in order, each touch
// target at least 44 px from the next and inside the screen.
export const G1_PHONE_WIDTHS = Object.freeze([360, 375, 390, 412, 430]);
export function seatRowWarnings(file, source, layoutGameOverlay, minTouch = 44) {
  const line = Math.max(1, source.split('\n').findIndex(text => /\bfunction\s+layoutGameOverlay\b|\blayoutGameOverlay\s*=/.test(text)) + 1);
  if (typeof layoutGameOverlay !== 'function') return [{ file, line, category: 'G1', detail: 'layoutGameOverlay saknas; mobilens sju platser kan inte provas.' }];
  const seven = defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000001');
  const legacy = structuredClone(seven);
  legacy.mobile.seats = LEGACY_MOBILE_BOXES.map(box => structuredClone(seven.mobile.seats[box]));
  const boxes = Array.from({ length: BLACKJACK_SEATS }, (_, box) => box);
  for (const [name, tableGeometry] of [['sju mobilplatser', seven], ['tre sparade mobilplatser', legacy]]) for (const width of G1_PHONE_WIDTHS) {
    const label = `${name}, stående telefon ${width} px`, height = Math.round(width * 16 / 9);
    let seats;
    try {
      seats = layoutGameOverlay({ tableGeometry, tableLayout: 'mobile', rect: { x: 0, y: height * .3, width, height: width * .6 } }, boxes,
        { left: 12, right: width - 12, top: 80, bottom: height - 12 }, { compact: true })?.seats;
    } catch (error) { return [{ file, line, category: 'G1', detail: `layoutGameOverlay kastar för ${label}: ${error.message}` }]; }
    const ok = Array.isArray(seats) && seats.length === BLACKJACK_SEATS && seats.every((seat, index) => seat.box === index && Number.isFinite(seat.x)
      && seat.x - minTouch / 2 >= 12 - 1e-6 && seat.x + minTouch / 2 <= width - 12 + 1e-6 && (index === 0 || seat.x - seats[index - 1].x >= minTouch - 1e-6));
    if (!ok) return [{ file, line, category: 'G1', detail: `layoutGameOverlay ger ${JSON.stringify(seats?.map(seat => [seat.box, Math.round(seat.x)]))} för ${label}; stående telefon ska visa alla sju platser med minst ${minTouch} px tryckyta.` }];
  }
  return [];
}

// G6: every line in available() that sets result.act or result.insurance needs a condition on
// leaving, in the statement itself, the if before it, or an earlier early return.
// An `if (…leaving…) return` among available()'s own statements before `offset`, not in a callback.
function earlyLeavingReturn(body, offset) {
  const masked = maskStrings(body);
  for (const match of masked.slice(0, offset).matchAll(/\bif\s*\(/g)) {
    let depth = 0;
    for (let i = 1; i < match.index; i++) { const c = masked[i]; if ('({['.includes(c)) depth++; else if (')}]'.includes(c)) depth--; }
    if (depth !== 0) continue;
    const open = match.index + match[0].length - 1;
    let close = open;
    for (let level = 0; close < masked.length; close++) { if (masked[close] === '(') level++; else if (masked[close] === ')' && --level === 0) break; }
    if (/leaving/i.test(body.slice(open, close)) && /^\s*\{?\s*return\b/.test(masked.slice(close + 1))) return true;
  }
  return false;
}
export function leavingGuardWarnings(file, source) {
  const text = stripComments(source), start = text.search(/\bfunction\s+available\s*\(/);
  if (start < 0) return [{ file, line: 1, category: 'G6', detail: 'available() saknas; knapparnas villkor kan inte läsas.' }];
  const open = text.indexOf('{', start), [, end] = enclosingBlock(maskStrings(text), open + 1);
  const body = text.slice(open, end), warnings = [];
  for (const match of body.matchAll(/\bresult\.(act|insurance)\s*=(?!=)/g)) {
    const before = body.slice(0, match.index), statementEnd = body.indexOf(';', match.index);
    const statement = body.slice(match.index, statementEnd < 0 ? body.length : statementEnd);
    const lines = before.split('\n'), previous = lines.slice(0, -1).reverse(), guard = [lines.at(-1)];
    for (const line of previous) { if (/[;{}]\s*$/.test(line.trim()) || !line.trim()) break; guard.push(line); }
    const earlyReturn = earlyLeavingReturn(body, match.index);
    if (!/leaving/i.test(statement + guard.join('\n')) && !earlyReturn) warnings.push({ file, line: lineAt(text, open + match.index), category: 'G6',
      detail: `result.${match[1]} sätts utan villkor på leaving; en spelare som lämnar ska inte få ${match[1] === 'act' ? 'Hit/Stand' : 'försäkring'}.` });
  }
  return warnings;
}

const gitFiles = root => execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true }).split('\0').filter(Boolean);

export async function checkUiRules({ root = resolve(fileURLToPath(new URL('..', import.meta.url))), files, read, load } = {}) {
  files ??= gitFiles(root);
  read ??= path => readFileSync(resolve(root, path), 'utf8');
  load ??= path => import(pathToFileURL(resolve(root, path)).href);
  const tracked = new Set(files), warnings = [], scanned = { r1: 0, r2: 0, r3: 0 };
  for (const file of files) {
    if (testFile(file)) continue;
    const r1 = R1_ROOTS.some(root => file.startsWith(root)) && /\.[jt]sx$/.test(file), r3 = R3_ROOTS.some(root => file.startsWith(root)) && /\.(?:[cm]?[jt]sx?|html)$/.test(file);
    if (!r1 && !r3) continue;
    const source = read(file);
    if (r1) { scanned.r1++; warnings.push(...primaryButtonWarnings(file, source)); }
    if (r3) { scanned.r3++; warnings.push(...placeholderTextWarnings(file, source)); }
  }
  for (const target of R2_TARGETS) {
    if (!tracked.has(target.file)) { warnings.push({ file: target.file, line: 1, category: 'R2', detail: 'Filen finns inte längre; uppdatera kontrollens lista (tools/check-ui-rules.mjs).' }); continue; }
    scanned.r2++;
    const source = read(target.file);
    warnings.push(...(target.file.endsWith('.css') ? cssHeightWarnings(target.file, source, target.selectors ?? null) : kitHeightWarnings(target.file, source)));
  }
  const modules = [[NAVIGATION, 'R4', (source, module) => navigationWarnings(NAVIGATION, source, menuGroups(module.adminMenu))],
    [LAYOUT, 'G1', (source, module) => seatRowWarnings(LAYOUT, source, module.layoutGameOverlay, module.MIN_TOUCH_PX)]];
  for (const [file, category, inspect] of modules) {
    if (!tracked.has(file)) { warnings.push({ file, line: 1, category, detail: 'Filen finns inte längre; uppdatera kontrollens lista (tools/check-ui-rules.mjs).' }); continue; }
    let module;
    try { module = await load(file); }
    catch (error) { warnings.push({ file, line: 1, category, detail: `Modulen kunde inte laddas, regeln provades inte: ${error.message}` }); continue; }
    warnings.push(...inspect(read(file), module));
  }
  if (tracked.has(CONTROLLER)) warnings.push(...leavingGuardWarnings(CONTROLLER, read(CONTROLLER)));
  else warnings.push({ file: CONTROLLER, line: 1, category: 'G6', detail: 'Filen finns inte längre; uppdatera kontrollens lista (tools/check-ui-rules.mjs).' });
  warnings.sort((a, b) => a.category.localeCompare(b.category) || a.file.localeCompare(b.file) || a.line - b.line);
  const counts = Object.fromEntries(UI_RULES.map(rule => [rule.id, warnings.filter(warning => warning.category === rule.id).length]));
  return { schemaVersion: 1, rules: UI_RULES, counts, scanned, warnings };
}

export async function main(args = process.argv.slice(2)) {
  if (args.some(arg => arg !== '--json')) throw Error('Usage: node tools/check-ui-rules.mjs [--json]');
  const result = await checkUiRules();
  if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else {
    for (const warning of result.warnings) console.log(`${warning.file}:${warning.line}: [${warning.category}] ${warning.detail}`);
    console.log(`UI-regler (docs/design/README.md): ${result.warnings.length} varningar (${Object.entries(result.counts).map(([id, count]) => `${id} ${count}`).join(', ')}). Varningar fäller inget.`);
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 1; });
}
