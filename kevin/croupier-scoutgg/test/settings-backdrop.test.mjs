import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* SV2-829 (Oleh, 12 Nov): on desktop the open Table settings panel had no backdrop - it cut the chat column in half
   and the table behind stayed active. settings-dismiss.js now lays a .settings-backdrop under the panel while it is
   open (a click on it closes the panel) and removes it when the panel closes; scout-ui.css shows it fixed over the
   whole window, right under the panel. SV2-841 (Oleh, 13 Nov): phones too - the 245 px phone panel left the open chat
   beside and under it bright and active. */
function fakeDom() {
  const listeners = new Map();
  const on = (target, name, fn) => { listeners.set(`${target}:${name}`, fn); };
  const body = { children: [] };
  const pop = { prepended: [], scrollTop: 0, prepend(el) { this.prepended.push(el); }, addEventListener(n, fn) { on('pop', n, fn); } };
  const panel = { open: false, children: [], append(el) { this.children.push(el); }, contains: () => false, addEventListener(n, fn) { on('panel', n, fn); }, querySelector: sel => sel === '.settings-popover' ? pop : null };
  const document = {
    body,
    querySelector: sel => sel === 'details.audio-settings' ? panel : null,
    createElement: tag => ({ tag, attrs: {}, className: '', setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(n, fn) { this[`on${n}`] = fn; }, remove() { panel.children = panel.children.filter(c => c !== this); } }),
    addEventListener(n, fn) { on('document', n, fn); },
  };
  return { document, panel, body, fire: (target, name, ev) => listeners.get(`${target}:${name}`)?.(ev) };
}

test('SV2-829: the backdrop appears under the open panel, a click on it closes the panel, and it goes when the panel closes', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const { document, panel, body, fire } = fakeDom();
  globalThis.document = document;
  try {
    await import('../public/settings-dismiss.js');
    assert.equal(panel.children.filter(c => c.className === 'settings-backdrop').length, 0, 'closed: no backdrop');
    panel.open = true; fire('panel', 'toggle');
    const back = panel.children.filter(c => c.className === 'settings-backdrop');
    assert.equal(back.length, 1, 'open: one backdrop inside the details (the panel\'s own layer)');
    assert.equal(back[0].attrs['aria-hidden'], 'true');
    panel.open = true; fire('panel', 'toggle');
    assert.equal(panel.children.filter(c => c.className === 'settings-backdrop').length, 1, 'a second toggle event does not add a second backdrop');
    back[0].onclick();
    assert.equal(panel.open, false, 'a click on the backdrop closes the panel');
    fire('panel', 'toggle');
    assert.equal(panel.children.filter(c => c.className === 'settings-backdrop').length, 0, 'closed again: backdrop removed');
    panel.open = true; fire('panel', 'toggle'); fire('document', 'keydown', { key: 'Escape' }); fire('panel', 'toggle');
    assert.equal(panel.children.filter(c => c.className === 'settings-backdrop').length, 0, 'Escape closes and removes it too');
  } finally {
    if (saved) Object.defineProperty(globalThis, 'document', saved); else delete globalThis.document;
  }
});

test('SV2-829/841: the backdrop is a full-window layer under the panel, on desktop and on phones', () => {
  const css = readFileSync(new URL('../public/scout-ui.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /\.settings-backdrop \{ display: none; \}/, 'SV2-841: no longer hidden on phones');
  const all = /(?:^|\n)\.settings-backdrop \{([^}]*)\}/.exec(css);
  assert.ok(all, 'one rule outside any media query: every width');
  const rule = all[1];
  assert.match(rule, /display: block/);
  assert.match(rule, /position: fixed/); assert.match(rule, /inset: 0/); assert.match(rule, /z-index: 29\b/, 'right under the popover (30) in the same layer');
  assert.match(rule, /background: rgba\(4,5,7,\.6\)/);
  assert.match(css, /@media \(min-width: 821px\) \{\s*\.audio-settings \.settings-popover \{[^}]*z-index: 30;/, 'the desktop popover stays at 30');
  // SV2-841: on a phone the panel (absolute in the header) is lifted over the backdrop, and the header that holds both
  // (z 7 while Settings is open, style.css) sits above the chat drawer (z 6), so the backdrop covers the open chat
  assert.match(css, /@media \(max-width: 820px\) \{ \.audio-settings \.settings-popover \{ z-index: 30; \} \}/, 'phone panel over its backdrop');
  const style = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(style, /\n\s*body:has\(\.audio-settings\[open\]\) \.table-header \{ z-index: 7; \}/, 'header (panel + backdrop) at 7 while open');
  assert.match(style, /@media \(max-width: 820px\) \{[\s\S]*?\.side \{ position: fixed;[^}]*z-index: 6;/, 'phone chat drawer at 6, under the header');
  // the chat column and the dock (z 4 beside the scene, which holds the panel at z 1) drop under the scene while open
  assert.match(css, /body:has\(\.audio-settings\[open\]\) \.side, body:has\(\.audio-settings\[open\]\) \.game-dock, body:has\(\.audio-settings\[open\]\) \.sound-chip \{ z-index: 0; \}/);
  assert.match(readFileSync(new URL('../public/desk.css', import.meta.url), 'utf8'), /html\.desk \.side \{ position: fixed; z-index: 4;/);
});
