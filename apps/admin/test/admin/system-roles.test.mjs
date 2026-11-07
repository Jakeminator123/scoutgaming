import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

const require = createRequire(import.meta.url);
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');

const hash = character => character.repeat(64);
const file = (name, content) => content === undefined ? { name, missing:true, hash:null, size:0, tooLarge:false, content:'' }
  : { name, missing:false, hash:hash(name[0].toLowerCase()), size:content.length, tooLarge:false, content };
const role = (id, extra = {}) => ({ id, model:{ primary:'a/ett', fallbacks:[] },
  files:[file('SOUL.md', 'Lugn och vänlig.'), file('IDENTITY.md'), file('USER.md', 'Jakob.'), file('MEMORY.md'), file('AGENTS.md', 'Driftens text.')],
  tools:{ choice:'none', profile:'minimal', allow:[], deny:['*'] }, skills:[], ...extra });
const data = (agents = [role('croupier-operator'), role('croupier-chat'), role('croupier-director'), role('croupier-speech')]) =>
  ({ version:2, baseHash:'rev-1', gateway:{ connected:true, version:'2026.9.5', applied:true }, agents, models:[{ id:'a/ett', provider:'a' }] });
const state = (extra = {}) => ({ data:data(), drafts:{}, busy:null, error:'', notice:'', needsRefresh:false, runtime:'active', dirty:false, dashboard:true,
  load() {}, save() {}, openDashboard() {}, setDraft() {}, dropDraft() {}, saveRole:async () => ({ ok:true }), setRoleDirty() {}, ...extra });

// A small hook renderer: function components are called with per-position state, so tests can type,
// click and see the next render without a DOM. Elements are walked, never mounted.
function mount(props) {
  const cells = new Map(), effects = []; let path = '', cursor = 0;
  const fakeReact = { ...React,
    useState(initial) { const key = `${path}#${cursor++}`; if (!cells.has(key)) cells.set(key, typeof initial === 'function' ? initial() : initial);
      return [cells.get(key), next => cells.set(key, typeof next === 'function' ? next(cells.get(key)) : next)]; },
    useEffect(fn, deps) { const key = `${path}#${cursor++}`, old = cells.get(key);
      if (!old || !deps || deps.some((value, index) => value !== old.deps[index])) effects.push(() => { old?.cleanup?.(); cells.set(key, { deps, cleanup:fn() }); }); },
  };
  const { RolesView } = jsxRequire(import.meta.url, { react:fakeReact })('../../components/admin/system-roles-view.tsx');
  const expand = (node, at) => {
    if (Array.isArray(node)) return node.map((child, index) => expand(child, `${at}.${child?.key ?? index}`));
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      const outer = [path, cursor]; path = `${at}<${node.type.name}:${node.key ?? ''}>`; cursor = 0;
      const output = node.type(node.props), here = path; [path, cursor] = outer;
      return expand(output, here);
    }
    return { type:node.type, props:{ ...node.props, children:expand(node.props?.children, `${at}/${String(node.type)}`) } };
  };
  let current = props;
  const render = () => { const tree = expand(React.createElement(RolesView, current), 'root'); while (effects.length) effects.shift()(); return tree; };
  return { render, update(next) { current = next; return render(); } };
}
const find = (node, test) => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(child => find(child, test))
  : [...(test(node) ? [node] : []), ...find(node.props?.children, test)];
const textOf = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(textOf).join('') : node?.props ? textOf(node.props.children) : '';
const button = (tree, label) => find(tree, node => node.type === 'button' && (node.props['aria-label'] === label || textOf(node) === label))[0];
const textarea = (tree, id) => find(tree, node => node.type === 'textarea' && node.props.id === id)[0];
const flush = () => new Promise(resolve => setImmediate(resolve));
const { RolesView } = jsxRequire(import.meta.url)('../../components/admin/system-roles-view.tsx');
const html = extra => renderToStaticMarkup(React.createElement(RolesView, { state:state(extra) }));

test('an older Director shows only the line about redeploying; version 2 shows the first role with its texts', () => {
  assert.match(html({ data:{ ...data(), version:1, agents:[{ id:'croupier-operator', model:{ primary:'a/ett', fallbacks:[] } }] } }), /Roller och personlighet kräver att Director deployas om/);
  const markup = html();
  for (const word of ['Hjälpen i dashboarden', 'Samtal om klippträdet', 'Klippval', 'Dealerns tal', 'Personlighet', 'Namn och stil', 'Vem du är', 'Minne',
    'Instruktioner från driften', 'Vem skriver till rollen', 'Får göra', 'Färdigheter', 'Lugn och vänlig.', 'Driftens text.']) assert.ok(markup.includes(word), word);
  assert.match(markup, /<textarea[^>]*readOnly=""[^>]*aria-label="Instruktioner från driften"|<textarea[^>]*aria-label="Instruktioner från driften"[^>]*readOnly=""/, 'AGENTS.md is read-only');
  assert.equal((markup.match(/<textarea/g) || []).length, 5, 'four editable texts and the read-only instructions');
  assert.match(markup, /<input type="radio"[^>]*checked=""[^>]*value="none"/, 'Inget is the stored choice');
  assert.match(markup, /Tom än så länge/, 'a missing file is shown as empty');
});

test('speech, director and chat tools are locked; speech skills are locked; custom settings say where they were changed', () => {
  const speech = html({ data:data([role('croupier-speech')]) });
  assert.equal((speech.match(/Produktroll, kan inte ändras här/g) || []).length, 2);
  assert.doesNotMatch(speech, /type="radio"/);
  const director = html({ data:data([role('croupier-director')]) });
  assert.equal((director.match(/Produktroll, kan inte ändras här/g) || []).length, 1, 'director skills stay editable, tools do not');
  const custom = html({ data:data([role('croupier-operator', { tools:{ choice:'custom', profile:'coding', allow:['exec'], deny:[] }, skills:'custom' })]) });
  assert.match(custom, /Verktygen är ändrade i OpenClaws egen dashboard/); assert.match(custom, /Ändrade i OpenClaws egen dashboard/);
  const large = html({ data:data([role('croupier-operator', { files:[{ ...file('SOUL.md', 'x'), tooLarge:true, content:null }, ...role('x').files.slice(1)] })]) });
  assert.match(large, /längre än 20(?:&nbsp;|\s| )000 tecken/);
});

test('a text edit saves exactly that file with the read hash; a missing file is created with no hash; drafts warn', async () => {
  const sent = [], dirty = [];
  const h = mount({ state:state({ saveRole:async change => { sent.push(change); return { ok:true }; }, setRoleDirty:value => dirty.push(value) }) });
  let tree = h.render();
  assert.equal(button(tree, 'Spara personlighet').props.disabled, true, 'nothing changed yet');
  textarea(tree, 'role-croupier-operator-soul').props.onChange({ target:{ value:'Varm och kort.' } });
  tree = h.render();
  assert.equal(button(tree, 'Spara personlighet').props.disabled, false);
  assert.equal(dirty.at(-1), true, 'the page knows there is an unsaved text');
  button(tree, 'Spara personlighet').props.onClick(); await flush();
  assert.deepEqual(sent[0], { version:2, kind:'file', agentId:'croupier-operator', name:'SOUL.md', content:'Varm och kort.', expectedHash:hash('s') });
  textarea(h.render(), 'role-croupier-operator-identity').props.onChange({ target:{ value:'Heter Hjälpen.' } });
  button(h.render(), 'Spara namn och stil').props.onClick(); await flush();
  assert.deepEqual(sent[1], { version:2, kind:'file', agentId:'croupier-operator', name:'IDENTITY.md', content:'Heter Hjälpen.', expectedHash:null });
  tree = h.render();
  assert.equal(button(tree, 'Spara personlighet').props.disabled, true, 'a saved draft is cleared');
});

test('too long text, a busy page and a stale page cannot save; a conflict keeps the draft', async () => {
  for (const extra of [{ busy:'load' }, { needsRefresh:true }]) {
    const h = mount({ state:state(extra) });
    textarea(h.render(), 'role-croupier-operator-soul').props.onChange({ target:{ value:'Ny.' } });
    assert.equal(button(h.render(), 'Spara personlighet').props.disabled, true, JSON.stringify(extra));
  }
  const h = mount({ state:state({ saveRole:async () => ({ ok:false, conflict:true }) }) });
  textarea(h.render(), 'role-croupier-operator-soul').props.onChange({ target:{ value:'x'.repeat(20001) } });
  let tree = h.render();
  assert.equal(button(tree, 'Spara personlighet').props.disabled, true);
  assert.match(textOf(tree), /För lång/);
  textarea(tree, 'role-croupier-operator-soul').props.onChange({ target:{ value:'Min text.' } });
  button(h.render(), 'Spara personlighet').props.onClick(); await flush();
  assert.equal(textarea(h.render(), 'role-croupier-operator-soul').props.value, 'Min text.', 'the draft survives a conflict');
});

test('the operator tool choice and skills are sent as whole values on the read revision', async () => {
  const sent = [];
  const h = mount({ state:state({ saveRole:async change => { sent.push(change); return { ok:true }; } }) });
  let tree = h.render();
  assert.equal(button(tree, 'Spara vad rollen får göra').props.disabled, true);
  find(tree, node => node.type === 'input' && node.props.type === 'radio' && node.props.value === 'read')[0].props.onChange();
  button(h.render(), 'Spara vad rollen får göra').props.onClick(); await flush();
  assert.deepEqual(sent[0], { version:2, kind:'tools', baseHash:'rev-1', agentId:'croupier-operator', choice:'read' });
  tree = h.render();
  const input = find(tree, node => node.type === 'input' && node.props.id === 'skill-croupier-operator')[0];
  input.props.onChange({ target:{ value:'bad name' } });
  assert.equal(button(h.render(), 'Lägg till').props.disabled, true, 'an invalid name is not added');
  find(h.render(), node => node.type === 'input' && node.props.id === 'skill-croupier-operator')[0].props.onChange({ target:{ value:'github' } });
  button(h.render(), 'Lägg till').props.onClick();
  button(h.render(), 'Spara färdigheter').props.onClick(); await flush();
  assert.deepEqual(sent[1], { version:2, kind:'skills', baseHash:'rev-1', agentId:'croupier-operator', skills:['github'] });
});

const roleButtons = tree => find(tree, node => node.type === 'button' && 'aria-pressed' in node.props);
const radio = (tree, value) => find(tree, node => node.type === 'input' && node.props.type === 'radio' && node.props.value === value)[0];

test('an unsaved tool choice and skill list survive a role switch and count as unsaved', async () => {
  const dirty = [];
  const h = mount({ state:state({ setRoleDirty:value => dirty.push(value) }) });
  let tree = h.render();
  radio(tree, 'read').props.onChange();
  tree = h.render();
  assert.equal(dirty.at(-1), true, 'a tool choice alone is unsaved');
  find(tree, node => node.type === 'input' && node.props.id === 'skill-croupier-operator')[0].props.onChange({ target:{ value:'github' } });
  button(h.render(), 'Lägg till').props.onClick();
  tree = h.render();
  const [first, other] = roleButtons(tree);
  assert.equal(first.props['aria-pressed'], 'true'); assert.match(textOf(first), /inte sparat/);
  other.props.onClick();
  tree = h.render();
  assert.equal(roleButtons(tree)[1].props['aria-pressed'], 'true');
  roleButtons(tree)[0].props.onClick();
  tree = h.render();
  assert.equal(radio(tree, 'read').props.checked, true, 'the choice is still there');
  assert.ok(button(tree, 'Ta bort github'), 'the skill is still there');
  assert.equal(button(tree, 'Spara vad rollen får göra').props.disabled, false);
  button(tree, 'Ångra').props.onClick();
  tree = h.render();
  assert.equal(radio(tree, 'none').props.checked, true);
  assert.equal(dirty.at(-1), true, 'the skill list is still unsaved');
  button(tree, 'Ångra').props.onClick(); h.render();
  assert.equal(dirty.at(-1), false);
});

test('text written while a save is running stays as a draft; only the sent text is cleared', async () => {
  let finish; const sent = [];
  const h = mount({ state:state({ saveRole:change => { sent.push(change); return new Promise(resolve => { finish = resolve; }); } }) });
  textarea(h.render(), 'role-croupier-operator-soul').props.onChange({ target:{ value:'Första.' } });
  button(h.render(), 'Spara personlighet').props.onClick();
  textarea(h.render(), 'role-croupier-operator-soul').props.onChange({ target:{ value:'Första. Och mer.' } });
  finish({ ok:true }); await flush();
  assert.equal(sent[0].content, 'Första.');
  assert.equal(textarea(h.render(), 'role-croupier-operator-soul').props.value, 'Första. Och mer.', 'the newer text is kept');
});

test('an unreadable file is shown as unreadable and cannot be saved; a version 1 fallback says the roles could not be read', () => {
  const files = role('x').files.map(item => item.name === 'MEMORY.md' ? { name:'MEMORY.md', missing:false, hash:null, size:0, tooLarge:false, content:null, unavailable:true } : item);
  const markup = html({ data:data([role('croupier-operator', { files })]) });
  assert.match(markup, /Texten kunde inte läsas just nu/);
  assert.equal((markup.match(/<textarea/g) || []).length, 4, 'three editable texts and the instructions');
  assert.match(html({ data:{ ...data(), version:1, rolesUnavailable:true, agents:[{ id:'croupier-operator', model:{ primary:'a/ett', fallbacks:[] } }] } }), /Rollerna kunde inte läsas just nu/);
});
