// Emil 6 Nov ("Too many" lagged behind her answers on a slow worker): the mouths of Astrid's recorded calls are kept and sent
// again at once. The warm-up must lay a call exactly as the table does, or the table never finds it in the cache.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createSharedTable } from '../server/shared-table.mjs';
import { kartaFor, RorligLipsync } from '../server/rorlig-lipsync.mjs';
import { callPlans, TEMPOS } from '../server/lapp-forvarm.mjs';
import { createLappLager } from '../server/lapp-lager.mjs';
import { CALLS_LATE } from '../server/blackjack-bordchatt.mjs';

const take = { '-': 26, '-i': 53, '-u': 53, '-iu': 80, '-v': 40, '-iv': 66 };
const ready = { frames: Object.fromEntries(['1', '2', '3', '4', '5', '6', '7', 'dealer', 'hole', 'flip'].map((k) => [k, take])),
  variants: { bust: 7, blackjack: 7, twentyone: 3, win: 1, dealerbust: 3 }, durs: {}, restEnd: [], idle: [] };
const line = (url, lang) => ({ url: `/media/dealers/astrid2/repliker/${lang}/${url.split('/').pop()}`, lang, dur: 1.4 });
const manifest = { deal: [1, 2, 3, 4, 5, 6, 7, 'dealer'].map((i) => ({ id: `deal_pos${i}`, url: `/media/deal/pos${i}.mp4`, dur: .1 })).concat(['hole', 'flip'].map((i) => ({ id: `deal_${i}`, url: `/media/deal/${i}.mp4`, dur: .1 }))), repliker: [], idle: [] };

test('a call after a hit is laid by the table exactly as the warm-up lays it: the same map, so the cache finds it', () => {
  for (const tempo of [1, 2]) {
    const plans = callPlans(ready, { line, langs: ['en'], tempos: [tempo] });
    let seen = 0;
    for (let n = 0; n < 60 && !seen; n++) {
      const dir = mkdtempSync(join(tmpdir(), 'lager-')), maps = [];
      let time = 100_000;
      const s = createSharedTable(join(dir, 't.sqlite'), { manifest, now: () => time, readyFor: () => ready, tempoFor: () => tempo, callsLate: () => CALLS_LATE,
        talk: () => ({ line: (clip, lang) => line(clip.url, lang), idle: [] }),
        onPlan: (room, plan, rd, { nya, steg }) => { for (const t of nya) maps.push({ t, karta: kartaFor(steg, t.kartaStart, Math.ceil((t.endAt - t.kartaStart) * 24 / 1000) + 20, { restEnd: [], idle: t.idle ?? [] }) }); } });
      try {
        const st = () => s.run('kevin', { session: 't', op: 'state' });
        const send = (op, extra = {}) => s.run('kevin', { session: 't', op, version: st().version, requestId: crypto.randomUUID(), ...extra });
        send('join', { name: 'Kevin', seats: [3, 5] }); send('bet', { seat: 3, field: 'main', chip: 5 }); send('bet', { seat: 5, field: 'main', chip: 5 }); send('ready');   // two hands: a bust on the first leaves the round going
        for (let i = 0; i < 6; i++) {
          const v = st();
          if (v.round?.phase !== 'decisions') break;
          maps.length = 0; time = (v.plan?.endAt ?? time) + 1000;
          try { send('act', { action: 'hit' }); } catch { break; }
          const bust = maps.find((m) => m.t.event === 'bust' || m.t.event === 'twentyone');
          if (!bust || maps.length > 1 || st().plan.steps.filter((x) => x.clip).length > 1) continue;   // a hit that also ended the round: other takes follow
          const plan = plans.find((p) => p.talk.line === bust.t.line && p.talk.id.startsWith(`forvarm-${tempo}-`));
          const same = plans.filter((p) => p.talk.line === bust.t.line && p.talk.id.startsWith(`forvarm-${tempo}-`)).find((p) => JSON.stringify(p.karta) === JSON.stringify(bust.karta));
          assert.ok(plan, 'the warm-up has this call');
          assert.ok(same, `the warm-up's map is the table's (${tempo}x): ${JSON.stringify(bust.karta)}`);
          assert.equal(bust.t.idle, undefined, 'no idle chain under a kept call: he rests on his still');
          seen++; break;
        }
      } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
    }
    assert.ok(seen, `a hit with a call came up at ${tempo}x`);
  }
});

for (const [name, idle, announced, body] of [
  ['the wait clips (a worker that knows them)', [{ take: 'vanta', frames: 25, calm: true, vikt: 1 }, { take: 'vantab', frames: 24, calm: true, vikt: 2 }], ['vanta', 'vantab'], /^vanta/],
  ['her calm idles, the wait after them (a worker without her wait pieces: staging)', [{ take: 'vanta', frames: 25, calm: true, fas: 'decide', vikt: 1 }, { take: 'vantab', frames: 24, calm: true, fas: 'decide', vikt: 2 }, { take: 'andas', frames: 73, calm: true, vikt: 1 }, { take: 'andasb', frames: 73, calm: true, vikt: 1 }], ['andas', 'andasb'], /^andas/],
]) test(`Emil 7 Nov: a call said into the wait for the next hand runs over ${name}, laid as the warm-up lays it`, () => {
  const calm = { ...ready, calmTalk: true, idle };
  for (const tempo of [1.5, 2]) {
    const plans = callPlans(calm, { line, langs: ['en'], tempos: [tempo], announced });
    let seen = 0;
    for (let n = 0; n < 60 && !seen; n++) {
      const dir = mkdtempSync(join(tmpdir(), 'lager-')), maps = [];
      let time = 100_000;
      const s = createSharedTable(join(dir, 't.sqlite'), { manifest, now: () => time, readyFor: () => calm, tempoFor: () => tempo, callsLate: () => CALLS_LATE,
        talk: () => ({ line: (clip, lang) => line(clip.url, lang), idle: announced }),
        onPlan: (room, plan, rd, { nya, steg }) => { for (const t of nya) maps.push({ t, karta: kartaFor(steg, t.kartaStart, Math.ceil((t.endAt - t.kartaStart) * 24 / 1000) + 20, { restEnd: [], idle: t.idle ?? [] }) }); } });
      try {
        const st = () => s.run('kevin', { session: 't', op: 'state' });
        const send = (op, extra = {}) => s.run('kevin', { session: 't', op, version: st().version, requestId: crypto.randomUUID(), ...extra });
        send('join', { name: 'Kevin', seats: [3, 5] }); send('bet', { seat: 3, field: 'main', chip: 5 }); send('bet', { seat: 5, field: 'main', chip: 5 }); send('ready');
        for (let i = 0; i < 6; i++) {
          const v = st();
          if (v.round?.phase !== 'decisions') break;
          maps.length = 0; time = (v.plan?.endAt ?? time) + 1000;
          try { send('act', { action: 'hit' }); } catch { break; }
          const bust = maps.find((m) => m.t.event === 'bust' || m.t.event === 'twentyone'), after = st();
          if (!bust || maps.length > 1 || after.plan.steps.filter((x) => x.clip).length > 1 || after.round?.phase !== 'decisions') continue;
          assert.ok(bust.t.idle?.length, 'the call runs over the wait clips, not on her still');
          assert.ok(bust.t.idle.every((c) => body.test(c.take)), JSON.stringify(bust.t.idle));
          assert.ok(Math.abs(bust.t.idle[0].startAt - after.plan.endAt) < .1, 'her body moves from the end of the card');
          const wait = after.waits.find((w) => !w.until);
          assert.equal(wait.from, body.source === '^vanta' ? after.plan.endAt : bust.t.idle.at(-1).endAt, 'the wait: from the card, or after her calm idles');
          const same = plans.find((p) => p.talk.id.endsWith('-vanta') && JSON.stringify(p.karta) === JSON.stringify(bust.karta));
          assert.ok(same, `the warm-up has the table's map (${tempo}x): ${JSON.stringify(bust.karta)}`);
          assert.ok(bust.karta.some(([take]) => body.test(take)), 'its map names the clips under her');
          seen++; break;
        }
      } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
    }
    assert.ok(seen, `a hit with a call into the wait came up at ${tempo}x`);
  }
});

test('Emil 7 Nov: an answer while a player decides runs over her calm idles from the next wait boundary when the worker lacks the wait pieces', () => {
  const calm = { ...ready, calmTalk: true, idle: [{ take: 'vanta', frames: 25, calm: true, fas: 'decide', vikt: 1 }, { take: 'andas', frames: 73, calm: true, vikt: 1 }, { take: 'andasb', frames: 73, calm: true, vikt: 1 }] };
  const dir = mkdtempSync(join(tmpdir(), 'lager-'));
  let time = 100_000;
  const s = createSharedTable(join(dir, 't.sqlite'), { manifest, now: () => time, readyFor: () => calm, tempoFor: () => 1.5, callsLate: () => CALLS_LATE,
    talk: () => ({ line: (clip, lang) => line(clip.url, lang), idle: ['andas', 'andasb'] }) });
  try {
    const st = () => s.run('kevin', { session: 't', op: 'state' });
    const send = (op, extra = {}) => s.run('kevin', { session: 't', op, version: st().version, requestId: crypto.randomUUID(), ...extra });
    send('join', { name: 'Kevin', seats: [3, 5] }); send('bet', { seat: 3, field: 'main', chip: 5 }); send('bet', { seat: 5, field: 'main', chip: 5 }); send('ready');
    const v = st();
    if (v.round?.phase !== 'decisions') return;   // a dealt blackjack ended it: nothing to wait for
    time = v.plan.endAt + 1500;
    const { talk } = s.addTalk('t', { text: 'hej', dur: 3, lead: 0 });
    assert.ok(talk.idle?.length && talk.idle.every((c) => /^andas/.test(c.take)), 'over her calm idles, not on her still');
    const w = st().waits, old = w.find((x) => x.until), next = w.find((x) => !x.until);
    assert.ok(old && Math.abs(old.until - talk.idle[0].startAt) < .1, 'the wait ends where her chain starts');
    assert.ok(next && next.rest && Math.abs(next.from - talk.idle.at(-1).endAt) < .1, 'and goes on after it, from its first clip');
  } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('the warm-up covers every hit call: seven seats, bust and twentyone, every language and tempo', () => {
  const plans = callPlans(ready, { line, langs: ['en', 'pt', 'ko'] });
  assert.equal(plans.length, 7 * (7 + 3) * 3 * TEMPOS.length);
  assert.equal(new Set(plans.map((p) => JSON.stringify([p.talk.line, p.karta]))).size, plans.length, 'every one its own');
  assert.ok(plans.every((p) => p.karta.at(-1)[0] === 'vila'), 'after the hit he rests on his still');
});

test('the cache keeps the pieces on disk, and a kept call is sent at once without a worker', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lager-'));
  try {
    const lager = createLappLager(dir, { wants: () => true });
    const pieces = [{ meta: { del: 0, fran: 0, till: 11, rutor: [], ver: 3 }, bytes: Buffer.from([1, 2, 3]) }, { meta: { del: 1, fran: 12, till: 23, rutor: [] }, bytes: Buffer.from([4, 5]) }];
    lager.put('k1', pieces);
    const again = createLappLager(dir, { wants: () => true }).get('k1');
    assert.deepEqual(again.map((p) => [p.meta.del, [...p.bytes]]), [[0, [1, 2, 3]], [1, [4, 5]]]);
    assert.ok(lager.has('k1') && !lager.has('k2'));

    const sent = [];
    const rorlig = new RorligLipsync({ endpointId: 'x', apiKey: 'x', publicBase: () => '', publicDir: '.', dealers: ['astrid2'], cache: lager, log: () => {},
      onPiece: (room, talk, meta, bytes) => sent.push([room, talk, meta.del, meta.ver, bytes.length]) });
    rorlig.cacheKey = () => 'k1';
    await rorlig.speak('astrid2', 'bord', { id: 'call-1', kind: 'line', event: 'bust', line: '/x.mp4', kartaStart: Date.now() + 1000 }, [['pos3-iv', 0, 30]]);
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(sent, [['bord', 'call-1', 0, 1, 3], ['bord', 'call-1', 1, 1, 2]], 'both pieces at once, as version 1 of this call');
    assert.equal(rorlig.index('call-1').klar, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the cache key has the mouth bank when the worker names it (info.bank), and is the same as before when it does not', () => {
  const rorlig = new RorligLipsync({ endpointId: 'x', apiKey: 'x', publicBase: () => '', publicDir: '.', dealers: ['skorpionlive'], cache: { wants: () => true }, log: () => {} });
  const talk = { id: 'call-1', kind: 'line', event: 'bust', line: '/x.mp4' }, karta = [['pos3-iv', 0, 30]];
  const workers = rorlig.s.get('skorpionlive').workers;
  assert.equal(rorlig.cacheKey('skorpionlive', talk, karta), null, 'no worker: nothing names the engine');

  workers.push({ info: { motor: 'm1' } });
  const old = createHash('sha1').update(JSON.stringify(['skorpionlive', 'm1', '/x.mp4', karta])).digest('hex');
  assert.equal(rorlig.cacheKey('skorpionlive', talk, karta), old, 'without info.bank: the key of before, so kept mouths stay found');

  workers[0].info.bank = 'aaaa1111';
  const a = rorlig.cacheKey('skorpionlive', talk, karta);
  assert.notEqual(a, old, 'with info.bank: a mouth kept without the bank is not used');
  workers[0].info.bank = 'bbbb2222';
  const b = rorlig.cacheKey('skorpionlive', talk, karta);
  assert.notEqual(b, a, 'a rebuilt bank: a mouth kept from the old bank is not used');
  workers[0].info.bank = 'aaaa1111';
  assert.equal(rorlig.cacheKey('skorpionlive', talk, karta), a, 'the same bank: the same key');
  workers[0].info.bank = '';
  assert.equal(rorlig.cacheKey('skorpionlive', talk, karta), old, 'an empty bank counts as none');

  delete workers[0].info.bank; workers[0].info.sourceSetSha256 = 'aaaa1111';
  assert.equal(rorlig.cacheKey('skorpionlive', talk, karta), a, 'the bank digest under its own name (sourceSetSha256) counts the same');
  workers[0].info.sourceSetSha256 = 'cccc3333';
  assert.notEqual(rorlig.cacheKey('skorpionlive', talk, karta), a, 'and a rebuilt bank gets a new key there too');
});
