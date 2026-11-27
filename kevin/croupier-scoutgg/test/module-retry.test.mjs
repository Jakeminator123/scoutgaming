// A page whose code did not all arrive is loaded again (QA 27 Nov 2026: on a lossy line one failed module request left the
// table at "Connecting to the table..." for good). The guard is a classic script that runs before every module of the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const here = path.dirname(new URL(import.meta.url).pathname);
const read = f => readFileSync(path.join(here, '..', f), 'utf8');

test('the guard is loaded as a classic script before the first module of the game page', () => {
  const page = read('public/index.html');
  const guard = page.indexOf('<script src="/module-retry.js"></script>'), firstModule = page.indexOf('<script type="module"');
  assert.ok(guard > 0, 'loaded'); assert.ok(firstModule > 0); assert.ok(guard < firstModule, 'before the modules, so it hears their errors');
});

function run({ stored = null, storage = true } = {}) {
  const listeners = {}, timers = [], appended = [], store = new Map(stored ? [['moduleRetry', stored]] : []);
  let reloads = 0;
  const el = (tag) => ({ tagName: tag.toUpperCase(), style: {}, children: [], setAttribute() {}, addEventListener(_, f) { this.click = f; }, append(...c) { this.children.push(...c); } });
  const ctx = {
    addEventListener: (t, f) => { (listeners[t] ??= []).push(f); },
    setTimeout: (f, ms) => { timers.push({ f, ms }); },
    location: { reload: () => { reloads++; } },
    sessionStorage: storage ? { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } : undefined,
    document: { readyState: 'complete', body: { append: n => appended.push(n) }, getElementById: () => null, createElement: el },
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(read('public/module-retry.js'), ctx);
  const fire = (target) => { for (const f of listeners.error ?? []) f({ target }); };
  return { fire, timers, appended, store, reloads: () => reloads };
}

test('a module that fails to load: the page is loaded again after a pause, once per failure, at most twice in two minutes', () => {
  const r = run();
  r.fire({ tagName: 'IMG', type: '' }); r.fire({ tagName: 'SCRIPT', type: '' });
  assert.equal(r.timers.length, 0, 'a picture or a classic script is not the game\'s code');
  r.fire({ tagName: 'SCRIPT', type: 'module', src: 'http://x/app.js' }); r.fire({ tagName: 'SCRIPT', type: 'module', src: 'http://x/desk-felt.js' });
  assert.equal(r.timers.length, 1, 'one reload for the page, not one per module'); assert.ok(r.timers[0].ms >= 1000);
  r.timers[0].f(); assert.equal(r.reloads(), 1);
  assert.equal(JSON.parse(r.store.get('moduleRetry')).length, 1);
  const third = run({ stored: JSON.stringify([Date.now() - 5000, Date.now() - 2000]) });
  third.fire({ tagName: 'SCRIPT', type: 'module', src: 'http://x/app.js' });
  assert.equal(third.timers.length, 0, 'no third reload'); assert.equal(third.appended.length, 1, 'the notice with Retry instead');
  const old = run({ stored: JSON.stringify([Date.now() - 200000, Date.now() - 150000]) });
  old.fire({ tagName: 'SCRIPT', type: 'module', src: 'http://x/app.js' });
  assert.equal(old.timers.length, 1, 'tries older than two minutes do not count');
  const none = run({ storage: false });
  none.fire({ tagName: 'SCRIPT', type: 'module', src: 'http://x/app.js' });
  assert.equal(none.timers.length, 0, 'without sessionStorage no reload loop can be ruled out: the notice'); assert.equal(none.appended.length, 1);
});
