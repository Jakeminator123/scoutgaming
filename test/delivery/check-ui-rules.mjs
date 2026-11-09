import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  checkUiRules, cssHeightWarnings, isControlSelector, kitHeightWarnings, leavingGuardWarnings, menuGroups, navigationWarnings,
  placeholderTextWarnings, primaryButtonWarnings, seatRowWarnings, stripComments, tailwindHeightPx, UI_RULES,
} from '../../tools/check-ui-rules.mjs';
import { layoutGameOverlay } from '../../packages/presentation/runtime/game-overlay-layout.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const lines = warnings => warnings.map(warning => [warning.category, warning.line]);

test('every rule the check reads has a register entry, and every warning has file, line, category and detail', async () => {
  assert.deepEqual(UI_RULES.map(rule => rule.id), ['R1', 'R2', 'R3', 'R4', 'G1', 'G6']);
  for (const rule of UI_RULES) assert.ok(rule.rule && rule.reads, rule.id);
  const files = { 'apps/admin/client/admin/x.tsx': 'export function X(){return <><Button variant="primary"/>\n<Button variant="primary"/></>;}' };
  const result = await checkUiRules({ files: Object.keys(files), read: path => files[path], load: async () => ({}) });
  assert.equal(result.schemaVersion, 1);
  assert.ok(result.warnings.length > 0);
  for (const warning of result.warnings) {
    assert.equal(typeof warning.file, 'string');
    assert.ok(Number.isInteger(warning.line) && warning.line >= 1, JSON.stringify(warning));
    assert.ok(UI_RULES.some(rule => rule.id === warning.category), warning.category);
    assert.ok(warning.detail.length > 10);
  }
  assert.equal(result.counts.R1, 1);
  assert.equal(Object.values(result.counts).reduce((sum, count) => sum + count, 0), result.warnings.length);
});

test('R1: two primaries that show together warn at the second; alternatives, dialogs and comments do not', () => {
  assert.deepEqual(lines(primaryButtonWarnings('a.tsx', 'export function Page(){\n  return <>\n    <Button variant="primary">Spara</Button>\n    <Link className={buttonVariants({variant:\'primary\'})}>Ny</Link>\n  </>;\n}')), [['R1', 4]]);
  // One ternary, two returns, and the same condition on opposite sides never show together.
  assert.deepEqual(primaryButtonWarnings('b.tsx', 'export function Page({busy}){\n  return busy?<Button variant="primary">Avbryt</Button>:<Button variant="primary">Skapa</Button>;\n}'), []);
  assert.deepEqual(primaryButtonWarnings('c.tsx', 'export function Page({page}){\n  if(page===\'list\'){\n    return <Button variant="primary">Ny</Button>;\n  }\n  return <Button variant="primary">Spara</Button>;\n}'), []);
  assert.deepEqual(primaryButtonWarnings('d.jsx', 'export function Bar({dirty}){\n  const save=<button className={\'sg-btn\'+(dirty?\' sg-btn-primary\':\'\')}/>;\n  const review=<button className={\'sg-btn\'+(dirty?\'\':\' sg-btn-primary\')}/>;\n  return <>{save}{review}</>;\n}'), []);
  // A dialog is its own view; two primaries inside one dialog still warn.
  assert.deepEqual(primaryButtonWarnings('e.tsx', 'export function Page(){\n  return <>\n    <Button variant="primary">Ny</Button>\n    <Dialog open>\n      <Button variant="primary">Skapa</Button>\n    </Dialog>\n  </>;\n}'), []);
  assert.deepEqual(lines(primaryButtonWarnings('f.tsx', 'export function Page(){\n  return <Dialog.Content>\n    <Button variant="primary">Skapa</Button>\n    <button className="sg-btn sg-btn-primary">Publicera</button>\n  </Dialog.Content>;\n}')), [['R1', 4]]);
  assert.deepEqual(primaryButtonWarnings('g.tsx', 'export function Page(){\n  // <Button variant="primary">Gammal</Button>\n  return <Button variant="primary">Spara</Button>;\n}'), []);
});

test('R1: ? and : in JSX text are not ternaries; a real ternary in the same block still is', () => {
  // A question heading before and a colon between two primaries: both show together.
  assert.deepEqual(lines(primaryButtonWarnings('k.tsx', 'export function Page(){\n  return <div>\n    <h2>Vill du spela?</h2>\n    <Button variant="primary">Ja</Button>\n    <p>Obs: text</p>\n    <Button variant="primary">Starta</Button>\n  </div>;\n}')), [['R1', 6]]);
  // One primary in each branch of a real ternary, beside the same JSX text, never shows together.
  assert.deepEqual(primaryButtonWarnings('l.tsx', 'export function Page({busy}){\n  return <div>\n    <h2>Vill du spela?</h2>\n    {busy ? <Button variant="primary">Avbryt</Button> : <Button variant="primary">Starta</Button>}\n    <p>Obs: text</p>\n  </div>;\n}'), []);
  assert.deepEqual(lines(primaryButtonWarnings('m.tsx', 'export function Page(){\n  return <div>\n    <Button variant="primary">Ja</Button>\n    <p>Klar att spela?</p>\n    <Button variant="primary">Starta</Button>\n  </div>;\n}')), [['R1', 5]]);
});

test('R1: a tab branch is a view, and a primary outside the branches counts in every tab', () => {
  const tabs = 'export function Hub({tab}){\n  return <>\n    {tab===\'a\'&&<Button variant="primary">A</Button>}\n    {tab===\'b\'&&<Button variant="primary">B</Button>}\n  </>;\n}';
  assert.deepEqual(primaryButtonWarnings('h.tsx', tabs), []);
  const shared = tabs.replace('  return <>\n', '  return <>\n    <Button variant="primary">Alltid</Button>\n');
  const warnings = primaryButtonWarnings('i.tsx', shared);
  assert.deepEqual(lines(warnings), [['R1', 4]]);
  assert.match(warnings[0].detail, /rad 3, 4/);
  // Two components in one file are separate views.
  assert.deepEqual(primaryButtonWarnings('j.tsx', 'export function A(){return <Button variant="primary"/>;}\nexport function B(){return <Button variant="primary"/>;}'), []);
});

test('R2: chip, tab and level-switch classes below 40 px warn; status variants and containers do not', () => {
  assert.equal(tailwindHeightPx('inline-flex h-7 px-3'), 28);
  assert.equal(tailwindHeightPx('min-h-10 sm:h-8'), 40);
  assert.equal(tailwindHeightPx('h-[44px]'), 44);
  assert.deepEqual(lines(kitHeightWarnings('kit.tsx', "export const buttonVariants=cva('h-8');\nexport const chipVariants=cva('inline-flex h-7 items-center',{variants:{}});\nexport const tabsTriggerClass='px-3 py-2.5';")), [['R2', 2], ['R2', 3]]);
  assert.deepEqual(kitHeightWarnings('kit.tsx', "export const chipVariants=cva('inline-flex h-10 items-center',{variants:{selected:{true:'h-7'}}});\nexport const tabsTriggerClass='min-h-10 px-3';"), []);
  for (const selector of ['.p .chip', '.p .tab', '.p .tabs button', '.bar .level-switch a']) assert.equal(isControlSelector(selector), true, selector);
  for (const selector of ['.p .chip.ok', '.p .chip .dot', '.p .tabs', '.p .room-card-chips', '.p .table', '.p nav a', '.p .tabs button:hover']) assert.equal(isControlSelector(selector), false, selector);
  // A height only inside a media query does not hold at every width.
  const css = '.p .chip{padding:2px 9px}\n.p .chip.ok{color:red}\n.p .tabs button{padding:10px}\n@media(max-width:600px){.p .tabs button{min-height:40px}}\n.p .tab{height:2.5rem}';
  assert.deepEqual(lines(cssHeightWarnings('portal.css', css)), [['R2', 1], ['R2', 3]]);
  assert.deepEqual(cssHeightWarnings('portal.css', '.p .tabs button{min-height:40px}\n@media(max-width:600px){.p .tabs button{padding:4px}}'), []);
  assert.deepEqual(lines(cssHeightWarnings('studio.css', '.bar{min-height:48px}\n.bar nav a{padding:5px 12px}', ['.bar nav a'])), [['R2', 2]]);
  assert.deepEqual(cssHeightWarnings('studio.css', '/* .bar nav a{} */\n.bar nav a{min-height:40px;padding:5px}', ['.bar nav a']), []);
});

test('R3: placeholder promises in visible text warn per line; comments do not', () => {
  const source = 'export const A=()=><p>Mobilvyn kommer senare.</p>;\n// kommer snart i en senare PR\nconst t={label:"Inte ansluten ännu"};\n/* kommer senare */';
  assert.deepEqual(lines(placeholderTextWarnings('a.tsx', source)), [['R3', 1], ['R3', 3]]);
  assert.deepEqual(lines(placeholderTextWarnings('index.html', '<!-- kommer snart -->\n<p>Kommer snart</p>')), [['R3', 2]]);
  assert.equal(stripComments('const url="https://x.invalid"; // kommer\n').includes('https://x.invalid'), true, 'strings keep their slashes');
});

test('R4: more than five menu groups, or a menu entry without an address, warns at its line', () => {
  const source = "export const adminMenu = [\n  {id:'a',href:'/admin'},\n  {id:'b',group:'S'},\n];";
  assert.deepEqual(lines(navigationWarnings('nav.mjs', source, menuGroups([{ id: 'a', href: '/admin' }, { id: 'b', group: 'S' }]))), [['R4', 3]]);
  const six = Array.from({ length: 6 }, (_, index) => ({ id: 'g' + index, links: [{ href: '/admin' }] }));
  assert.deepEqual(lines(navigationWarnings('nav.mjs', source, six)), [['R4', 1]]);
  assert.deepEqual(navigationWarnings('nav.mjs', source, six.slice(0, 5)), []);
  assert.deepEqual(lines(navigationWarnings('nav.mjs', source, undefined)), [['R4', 1]]);
  // Som sidomenyn: intilliggande poster med samma group är en grupp, en post utan group är en egen, och samma
  // group längre ned är en ny grupp.
  assert.deepEqual(menuGroups([{ id: 'overview' }, { id: 'a', group: 'S' }, { id: 'b', group: 'S' }, { id: 'c', group: 'A' }, { id: 'd', group: 'S' }])
    .map(group => [group.id, group.links.length]), [['overview', 1], ['S', 2], ['A', 1], ['S', 1]]);
  assert.equal(menuGroups(undefined), undefined);
});

test('G1: the real phone layout shows all seven seats with 44 px touch targets; three seats or a cramped row warns', () => {
  const source = '// layout\nexport function layoutGameOverlay(plane, boxes, bounds, options) {}';
  assert.deepEqual(seatRowWarnings('layout.mjs', source, layoutGameOverlay), []);
  const row = gap => () => ({ seats: Array.from({ length: 7 }, (_, box) => ({ box, x: 40 + box * gap, y: 500 })) });
  assert.deepEqual(seatRowWarnings('layout.mjs', source, row(46)), [], 'seven targets 46 px apart fit a 360 px phone');
  assert.deepEqual(lines(seatRowWarnings('layout.mjs', source, () => ({ seats: row(46)().seats.slice(2, 5) }))), [['G1', 2]], 'the old three-seat window');
  assert.deepEqual(lines(seatRowWarnings('layout.mjs', source, row(40))), [['G1', 2]], 'targets under 44 px');
  assert.match(seatRowWarnings('layout.mjs', source, () => { throw Error('trasig'); })[0].detail, /trasig/);
  assert.deepEqual(lines(seatRowWarnings('layout.mjs', source, undefined)), [['G1', 2]]);
});

test('G6: act and insurance need a condition on leaving in their own statement, the if before it or an early return', () => {
  const open = 'function c(){\n  function available() {\n    const result = { act:[], insurance:false };\n';
  const unguarded = open + "    result.insurance = s.round?.phase === 'insurance';\n    if (s.phase === 'round')\n      result.act = s.round.legalActions;\n    return result;\n  }\n}";
  assert.deepEqual(lines(leavingGuardWarnings('controller.mjs', unguarded)), [['G6', 4], ['G6', 6]]);
  const guarded = open + "    result.insurance = !player?.leaving && s.round?.phase === 'insurance';\n    if (s.phase === 'round' && !player?.leaving)\n      result.act = s.round.legalActions;\n    return result;\n  }\n}";
  assert.deepEqual(leavingGuardWarnings('controller.mjs', guarded), []);
  const early = open + "    if (player?.leaving) return result;\n    result.insurance = true;\n    result.act = ['stand'];\n    return result;\n  }\n}";
  assert.deepEqual(leavingGuardWarnings('controller.mjs', early), []);
  assert.deepEqual(leavingGuardWarnings('controller.mjs', early.replace('if (player?.leaving)', 'if (isLeaving(player))')), [], 'a condition with its own parentheses');
  // An early return inside a callback does not guard available() itself.
  const callback = early.replace('    if (player?.leaving) return result;\n', '    s.players.forEach(p => { if (p.leaving) return; });\n');
  assert.deepEqual(lines(leavingGuardWarnings('controller.mjs', callback)), [['G6', 5], ['G6', 6]]);
  assert.deepEqual(lines(leavingGuardWarnings('controller.mjs', 'export const x = 1;')), [['G6', 1]]);
});

test('a missing rule file or a module that cannot load is a warning, not a crash', async () => {
  const result = await checkUiRules({ files: ['apps/admin/components/admin/admin-menu.mjs'], read: () => 'export const adminMenu = [];',
    load: async () => { throw Error('saknar beroende'); } });
  assert.ok(result.warnings.some(warning => warning.category === 'R4' && /saknar beroende/.test(warning.detail)));
  assert.ok(result.warnings.some(warning => warning.category === 'G1' && /finns inte längre/.test(warning.detail)));
  assert.ok(result.warnings.some(warning => warning.category === 'G6' && /finns inte längre/.test(warning.detail)));
  assert.ok(result.warnings.some(warning => warning.category === 'R2' && warning.file.endsWith('kit.tsx')));
});

test('the command reads the repository, prints json-warnings and exits 0 with warnings; a bad argument exits 1', () => {
  const run = spawnSync(process.execPath, ['tools/check-ui-rules.mjs', '--json'], { cwd: repo, encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.ok(Array.isArray(result.warnings));
  assert.ok(result.scanned.r1 > 0 && result.scanned.r3 > 0 && result.scanned.r2 > 0);
  const text = spawnSync(process.execPath, ['tools/check-ui-rules.mjs'], { cwd: repo, encoding: 'utf8', windowsHide: true });
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /UI-regler \(docs\/design\/README\.md\): \d+ varningar/);
  const bad = spawnSync(process.execPath, ['tools/check-ui-rules.mjs', '--strict'], { cwd: repo, encoding: 'utf8', windowsHide: true });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Usage/);
});
