import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tableChatTap, chatIconTap } from '../public/chat-tabs.js';

/* SV2-838 (Oleh, 12 Nov, layout=mobile on a wide screen): "Table chat" only toggled the phone drawer's class, which no
   rule reads above 820 px, so it merely lit up; with Demo information open neither it nor the header's chat icon brought
   the chat back. chat-tabs.js decides what the two buttons do; app.js applies it; demo-info-panel.js closes on request
   and announces its state so the buttons' lit state follows the chat's real visibility. */

test('SV2-838: Table chat shows the chat and closes Demo information, on a phone and on a wide window', () => {
  assert.deepEqual(tableChatTap({ phone: false, demoOpen: true, chatOpen: true }), { closeDemo: true, chatOpen: true });
  assert.deepEqual(tableChatTap({ phone: true, demoOpen: true, chatOpen: true }), { closeDemo: true, chatOpen: true }, 'the phone keeps the drawer open and swaps the sheet for the chat');
  assert.deepEqual(tableChatTap({ phone: true, demoOpen: true, chatOpen: false }), { closeDemo: true, chatOpen: true });
  assert.deepEqual(tableChatTap({ phone: false, demoOpen: false, chatOpen: false }), { closeDemo: false, chatOpen: true }, 'wide: the chat shows, nothing to fold');
  assert.deepEqual(tableChatTap({ phone: false, demoOpen: false, chatOpen: true }), { closeDemo: false, chatOpen: true }, 'wide: a second tap never hides the chat');
});

test('SV2-838: on a phone a second tap on the open drawer still folds it (unchanged)', () => {
  assert.deepEqual(tableChatTap({ phone: true, demoOpen: false, chatOpen: false }), { closeDemo: false, chatOpen: true });
  assert.deepEqual(tableChatTap({ phone: true, demoOpen: false, chatOpen: true }), { closeDemo: false, chatOpen: false });
});

test('SV2-838: the chat icon brings the chat back from Demo information instead of folding the drawer under it', () => {
  assert.deepEqual(chatIconTap({ phone: true, panelClosed: false, demoOpen: true, chatOpen: true }), { showPanel: false, closeDemo: true, chatOpen: true, focus: true });
  assert.deepEqual(chatIconTap({ phone: false, panelClosed: false, demoOpen: true, chatOpen: false }), { showPanel: false, closeDemo: true, chatOpen: true, focus: true });
  assert.deepEqual(chatIconTap({ phone: false, panelClosed: true, demoOpen: true, chatOpen: false }), { showPanel: true, closeDemo: true, chatOpen: true, focus: true }, 'a closed panel with the sheet inside: both undone');
});

test('SV2-838: the chat icon keeps its old behaviour otherwise (Kevin 20 Oct)', () => {
  assert.deepEqual(chatIconTap({ phone: true, panelClosed: false, demoOpen: false, chatOpen: true }), { showPanel: false, closeDemo: false, chatOpen: false, focus: false }, 'phone: second tap folds');
  assert.deepEqual(chatIconTap({ phone: true, panelClosed: false, demoOpen: false, chatOpen: false }), { showPanel: false, closeDemo: false, chatOpen: true, focus: true }, 'phone: opens the drawer');
  assert.deepEqual(chatIconTap({ phone: true, panelClosed: true, demoOpen: false, chatOpen: false }), { showPanel: true, closeDemo: false, chatOpen: true, focus: true }, 'phone: a closed panel comes back open');
  assert.deepEqual(chatIconTap({ phone: false, panelClosed: true, demoOpen: false, chatOpen: false }), { showPanel: true, closeDemo: false, chatOpen: false, focus: true }, 'wide: a closed panel comes back');
  assert.deepEqual(chatIconTap({ phone: false, panelClosed: false, demoOpen: false, chatOpen: false }), { showPanel: false, closeDemo: false, chatOpen: true, focus: true }, 'wide: focus the field');
});

test('SV2-838: demo-info-panel.js closes on demoinfo:close and announces its state', async () => {
  const saved = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), fetch: globalThis.fetch, DOMParser: globalThis.DOMParser };
  const listeners = new Map(), announced = [];
  const el = (extra = {}) => ({ hidden: false, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, append(...c) { this.children.push(...c); }, before() {}, focus() {}, addEventListener(n, fn) { listeners.set(`${this.id}:${n}`, fn); }, replaceChildren() {}, querySelectorAll: () => [], ...extra });
  const link = el({ id: 'link', attrs: { href: '/demo-information.html' } }), log = el({ id: 'log' }), form = el({ id: 'form' }), settings = el({ id: 'settings', open: false });
  globalThis.document = {
    querySelector: sel => ({ 'a[href="/demo-information.html"]': link, '#log': log, '#form': form, 'details.audio-settings': settings })[sel] ?? null,
    createElement: tag => el({ tag }),
    addEventListener(n, fn) { listeners.set(`document:${n}`, fn); },
    dispatchEvent(ev) { announced.push([ev.type, ev.detail?.open]); return true; },
  };
  globalThis.fetch = async () => ({ text: async () => '<html><body><main><p>Demo</p></main></body></html>' });
  globalThis.DOMParser = class { parseFromString() { return { querySelector: () => ({ childNodes: [], querySelectorAll: () => [] }) }; } };
  try {
    await import('../public/demo-info-panel.js');
    assert.ok(listeners.has('document:demoinfo:close'), 'listens for the request from app.js');
    listeners.get('link:click')({ preventDefault() {} }); await new Promise(r => setTimeout(r, 20));
    assert.equal(log.hidden, true); assert.deepEqual(announced.at(-1), ['demoinfo', true]);
    listeners.get('document:demoinfo:close')(); await new Promise(r => setTimeout(r, 20));
    assert.equal(log.hidden, false, 'the chat log is back'); assert.equal(form.hidden, false, 'and the input bar');
    assert.deepEqual(announced.at(-1), ['demoinfo', false]);
    listeners.get('document:demoinfo:close')();
    assert.equal(announced.length, 2, 'a close request while closed does nothing');
  } finally {
    if (saved.document) Object.defineProperty(globalThis, 'document', saved.document); else delete globalThis.document;
    globalThis.fetch = saved.fetch; globalThis.DOMParser = saved.DOMParser;
  }
});

test('SV2-838: app.js wires both buttons through chat-tabs.js and relights them on demoinfo', () => {
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(js, /import \{ tableChatTap, chatIconTap \} from '\.\/chat-tabs\.js';/);
  assert.match(js, /\$\("#toggleChat"\)\.addEventListener\("click", \(\) => \{\n  const side = document\.querySelector\('\.side'\);\n  const r = tableChatTap\(/);
  assert.match(js, /const r = chatIconTap\(\{ phone: phone\(\), panelClosed: app\.classList\.contains\('panel-closed'\), demoOpen: demoInfoOpen\(\)/);
  assert.match(js, /document\.addEventListener\('demoinfo', \(\) => syncChatIcon\(\)\);/);
  assert.match(js, /\$\("#toggleChat"\)\?\.setAttribute\('aria-expanded', String\(on\)\)/, 'Table chat lit = chat visible');
  assert.doesNotMatch(js, /classList\.toggle\('chat-open'\);/, 'no bare toggle left');
});
