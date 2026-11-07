import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { transformSync } from 'esbuild';
import { createPartnerJournalClient, readPartnerJournal } from '../../components/partner-journal-loader.mjs';
const entry = { id: 'event-1', atMs: 1700000000000, actor: '42', accessClass: 'internal-admin', action: 'team.role', resourceType: 'membership', resourceId: '44', beforeRevision: 1, afterRevision: 2, requestId: 'request-1' };
const page = { operatorId: 'north', entries: [entry], nextCursor: null };
const require = createRequire(import.meta.url);
const journalCode = transformSync(readFileSync(new URL('../../components/partner-journal-loader.mjs', import.meta.url), 'utf8'), { format: 'cjs' }).code;
function journalHarness(fetcher) {
  const slots = [], effects = []; let cursor = 0;
  const changed = (previous, deps) => !previous || deps.some((value, i) => !Object.is(value, previous.deps[i]));
  const hooks = { ...React,
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }]; },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useMemo(fn, deps) { const i = cursor++; if (changed(slots[i], deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useCallback(fn, deps) { return hooks.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const i = cursor++; if (changed(slots[i], deps)) { const old = slots[i]; slots[i] = { deps, cleanup: old?.cleanup }; effects.push(() => { slots[i].cleanup?.(); slots[i].cleanup = fn(); }); } },
  };
  const module = { exports: {} };
  runInNewContext(journalCode, { module, exports: module.exports, URLSearchParams, fetch: fetcher, require: name => name === 'react' ? hooks : require(name) });
  const render = () => { cursor = 0; return module.exports.PartnerJournal({ base: '/api/partner', operatorSlug: 'north', operatorId: 'north' }); };
  const walk = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...React.Children.toArray(tree.props?.children).flatMap(walk)];
  const nodes = () => walk(render());
  const text = tree => typeof tree === 'string' ? tree : React.Children.toArray(tree?.props?.children).map(text).join(' ');
  return { nodes, button: label => nodes().find(node => node.type === 'button' && text(node) === label),
    rows: () => nodes().find(node => node.type === 'tbody')?.props.children ?? [],
    async settle() { render(); while (effects.length) effects.shift()(); await new Promise(setImmediate); return render(); },
    cleanup() { for (const slot of slots) slot?.cleanup?.(); },
  };
}
test('journal rejects other operators, malformed pages and unsafe revision metadata', () => {
  assert.deepEqual(readPartnerJournal(page, 'north'), page);
  assert.equal(readPartnerJournal(page, 'south'), null);
  for (const bad of [{ ...page, nextCursor: 12 }, { ...page, entries: [{ ...entry, afterRevision: -1 }] }, { ...page, entries: [{ ...entry, actor: {} }] }, { ...page, entries: Array(101).fill(entry) }]) assert.equal(readPartnerJournal(bad, 'north'), null);
  assert.equal(readPartnerJournal({ ...page, entries: [{ ...entry, privateToken: 'not-for-the-view' }] }, 'north').entries[0].privateToken, undefined);
});
test('journal pagination is encoded, uncached and scoped; failed or mismatched responses expose no entries', async () => {
  const calls = [];
  let response = new Response(JSON.stringify(page));
  const client = createPartnerJournalClient({ base: '/admin-app/api/partner', operatorSlug: 'north', operatorId: 'north', fetcher: async (url, init) => { calls.push({ url, init }); return response; } });
  assert.deepEqual((await client.read('cursor+value')).journal, page);
  assert.equal(calls[0].url, '/admin-app/api/partner/journal?operator=north&limit=25&cursor=cursor%2Bvalue');
  assert.equal(calls[0].init.credentials, 'same-origin'); assert.equal(calls[0].init.cache, 'no-store');
  response = new Response(JSON.stringify(page), { status: 403 }); assert.equal((await client.read()).journal, null);
  response = new Response(JSON.stringify({ ...page, operatorId: 'south' })); assert.equal((await client.read()).journal, null);
});
// Spelbordets Historik: GET /journal?kind=publications (reports.read) bär bara id, tid och revisioner.
test('publication history reads the narrow form with kind=publications and keeps only id, time and revisions', async () => {
  const publication = { id: 'event-2', atMs: 1700000000000, beforeRevision: 6, afterRevision: 7 };
  const narrow = { operatorId: 'north', entries: [publication], nextCursor: null };
  assert.deepEqual(readPartnerJournal(narrow, 'north', 'publications'), narrow);
  assert.equal(readPartnerJournal(narrow, 'north'), null, 'the full journal form still requires actor and action');
  assert.equal(readPartnerJournal(narrow, 'south', 'publications'), null);
  assert.equal(readPartnerJournal(narrow, 'north', 'team'), null);
  for (const bad of [{ ...publication, id: 7 }, { ...publication, atMs: -1 }, { ...publication, afterRevision: 0 }]) assert.equal(readPartnerJournal({ ...narrow, entries: [bad] }, 'north', 'publications'), null);
  assert.deepEqual(Object.keys(readPartnerJournal({ ...narrow, entries: [{ ...publication, actor: '42', changes: {} }] }, 'north', 'publications').entries[0]).sort(), ['afterRevision', 'atMs', 'beforeRevision', 'id']);
  const calls = [];
  const client = createPartnerJournalClient({ base: '/admin-app/api/partner', operatorSlug: 'north', operatorId: 'north', kind: 'publications', fetcher: async url => { calls.push(url); return new Response(JSON.stringify(narrow)); } });
  assert.deepEqual((await client.read('next')).journal, narrow);
  assert.equal(calls[0], '/admin-app/api/partner/journal?operator=north&limit=25&kind=publications&cursor=next');
});

for (const failure of ['network', 503]) test(`older journal ${failure} failure retains rows and retries the same cursor`, async () => {
  const calls = [];
  const h = journalHarness(async url => {
    calls.push(url);
    if (calls.length === 1) return Response.json({ ...page, nextCursor: 'older' });
    if (calls.length === 2) { if (failure === 'network') throw Error('offline'); return Response.json({}, { status: failure }); }
    return Response.json({ ...page, entries: [entry, { ...entry, id: 'event-older' }] });
  });
  try {
    h.button('Visa journal').props.onClick(); await h.settle();
    h.button('Hämta äldre ändringar').props.onClick(); await h.settle();
    assert.equal(h.rows().length, 1);
    assert.equal(h.nodes().filter(node => node.props.role === 'alert').length, 1);
    assert.equal(h.button('Hämta äldre ändringar').props.disabled, false);
    h.button('Hämta äldre ändringar').props.onClick(); await h.settle();
    assert.equal(calls[1], calls[2]); assert.match(calls[2], /cursor=older/);
    assert.equal(h.rows().length, 2, 'a successful retry deduplicates overlapping pages');
    assert.equal(h.button('Hämta äldre ändringar'), undefined);
    assert.equal(h.nodes().filter(node => node.props.role === 'alert').length, 0);
  } finally { h.cleanup(); }
});

for (const status of [401, 403, 200]) test(`older journal ${status} authorization or invalid-scope failure hides earlier rows`, async () => {
  let calls = 0;
  const h = journalHarness(async () => ++calls === 1 ? Response.json({ ...page, nextCursor: 'older' })
    : Response.json({ ...page, operatorId: 'south' }, { status }));
  try {
    h.button('Visa journal').props.onClick(); await h.settle();
    assert.equal(h.rows().length, 1);
    h.button('Hämta äldre ändringar').props.onClick(); await h.settle();
    assert.equal(h.rows().length, 0); assert.equal(h.button('Hämta äldre ändringar'), undefined);
    assert.equal(h.nodes().filter(node => node.props.role === 'alert').length, 1);
  } finally { h.cleanup(); }
});
