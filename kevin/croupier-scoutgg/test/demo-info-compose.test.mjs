import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* SV2-836 (Oleh, 12 Nov, desktop): Demo information opened in the side panel hid the chat log but left the chat's
   input bar (nickname / message / Send) under it. demo-info-panel.js now hides the form with the log and shows it
   again on Back to chat / Escape; style.css keeps the bar gone in every layout while the panel is open. */
function dom() {
  const listeners = new Map();
  const el = (extra = {}) => ({ hidden: false, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, append(...c) { this.children.push(...c); }, before() {}, focus() {}, replaceChildren() {}, querySelectorAll: () => [], addEventListener(n, fn) { listeners.set(`${this.id ?? this.tag}:${n}`, fn); }, ...extra });
  const link = el({ id: 'link', href: '/demo-information.html', attrs: { href: '/demo-information.html' } });
  const log = el({ id: 'log' }); const form = el({ id: 'form' });
  const settings = el({ id: 'settings', open: false });
  const document = {
    querySelector: sel => ({ 'a[href="/demo-information.html"]': link, '#log': log, '#form': form, 'details.audio-settings': settings })[sel] ?? null,
    createElement: tag => el({ tag }),
    addEventListener(n, fn) { listeners.set(`document:${n}`, fn); },
  };
  return { document, link, log, form, fire: (k, ev = { preventDefault() {} }) => listeners.get(k)?.(ev) };
}

test('SV2-836: opening Demo information hides the chat input bar with the log, closing shows both again', async () => {
  const saved = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), fetch: globalThis.fetch, DOMParser: globalThis.DOMParser };
  const { document, log, form, fire } = dom();
  globalThis.document = document;
  globalThis.fetch = async () => ({ text: async () => '<html><body><main><h1>Demo information</h1></main></body></html>' });
  globalThis.DOMParser = class { parseFromString() { return { querySelector: () => ({ childNodes: [], querySelectorAll: () => [] }) }; } };
  try {
    await import('../public/demo-info-panel.js');
    assert.equal(form.hidden, false); assert.equal(log.hidden, false);
    fire('link:click'); await new Promise(r => setTimeout(r, 20));
    assert.equal(log.hidden, true, 'log hidden while the panel is open');
    assert.equal(form.hidden, true, 'the chat input bar is hidden too (the bug)');
    fire('document:keydown', { key: 'Escape' }); await new Promise(r => setTimeout(r, 20));
    assert.equal(log.hidden, false, 'Escape: log back'); assert.equal(form.hidden, false, 'Escape: input bar back');
  } finally {
    if (saved.document) Object.defineProperty(globalThis, 'document', saved.document); else delete globalThis.document;
    globalThis.fetch = saved.fetch; globalThis.DOMParser = saved.DOMParser;
  }
});

test('SV2-836: the stylesheet keeps the bar gone in every layout while the panel is open', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.compose\[hidden\], \.side:has\(#demoInfo:not\(\[hidden\]\)\) \.compose \{ display: none; \}/);
  assert.match(css, /aside\.side\.chat-open:has\(#demoInfo:not\(\[hidden\]\)\) \.compose \{ display: none; \}/, 'the phone rule from SV2-769 stays');
});
