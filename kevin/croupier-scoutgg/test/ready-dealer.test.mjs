import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

// The page picks the dealer from ?dealer=; choose Paow before dealers.js loads.
globalThis.location = { search: '?dealer=paow' };
const { dealer, readyVariant, variantOffset, dealerClipUrl, dealerClipVariants, DEALERS } = await import('../public/dealers.js');

const step = (kind, startAt, endAt, clip = { url: '/media/deal/pos4.mp4' }) => ({ kind, startAt, endAt, clip });

test('a ready dealer deals every card as the whole move, so no slot leaves him frozen at the shoe', () => {
  assert.equal(dealer.id, 'paow');
  const a = step('deal', 0, 3000), b = step('deal', 3080, 6000), c = step('deal', 6080, 9000);
  const plan = { steps: [a, b, c, { kind: 'turn', startAt: 9080, endAt: 9080 }] };
  assert.deepEqual([a, b, c].map(s => readyVariant(plan, s)), ['iu', 'iu', 'iu']);
  const lone = step('deal', 0, 3000);
  assert.equal(readyVariant({ steps: [lone] }, lone), 'iu');
  const s1 = step('deal', 0, 3000), talk = step('speech', 3080, 5000), s2 = step('deal', 5080, 8000);
  assert.deepEqual([s1, s2].map(s => readyVariant({ steps: [s1, talk, s2] }, s)), ['iu', 'iu']);
  assert.equal(readyVariant({ steps: [talk] }, talk), '');
});

test('variant URLs, offsets and files exist for every ready dealer', () => {
  assert.equal(dealerClipUrl('/media/deal/pos4.mp4', 'iu').split('?')[0], '/media/dealers/paow/v2/pos4-iu.mp4');
  assert.equal(variantOffset('iu'), dealer.ready.in / 24);
  assert.equal(variantOffset('u'), 0);
  // His turn of the hole card is filmed from rest: flip-iu.mp4 is the take itself, so its frames count from 0.
  assert.equal(variantOffset('iu', 'flip'), 0);
  assert.equal(variantOffset('iu', '4'), dealer.ready.in / 24);
  assert.equal(dealerClipVariants(dealerClipUrl('/media/deal/hole.mp4')).length, 4);
  for (const d of [DEALERS.paow, DEALERS.astrid2]) {
    for (const take of ['pos1', 'pos2', 'pos3', 'pos4', 'pos5', 'pos6', 'pos7', 'posdealer', 'hole', 'flip'])
      for (const v of ['', '-i', '-u', '-iu'])
        assert.ok(existsSync(new URL(`../public${d.clips}${take}${v}.mp4`, import.meta.url)), `${d.id} ${take}${v}`);
    // Emil's rest takes for a card that ends the run: -v (the take) and -iv (in + take), each with its own landing.
    for (const take of ['pos1', 'pos2', 'pos3', 'pos4', 'pos5', 'pos6', 'pos7', 'posdealer'])
      for (const v of ['-v', '-iv'])
        assert.ok(existsSync(new URL(`../public${d.clips}${take}${v}.mp4`, import.meta.url)), `${d.id} ${take}${v}`);
    assert.ok(d.ready.in > 0 && Object.keys(d.land).length === 18 && d.faceTracks['4v'] && d.land.dealerv > 0);
  }
});

test('every run variant ends inside the slot the shared table gives its take', async () => {
  const { readFileSync } = await import('node:fs');
  const manifest = JSON.parse(readFileSync(new URL('../public/media/manifest.json', import.meta.url), 'utf8'));
  const slot = Object.fromEntries(manifest.deal.map(d => [d.id.replace('deal_pos', '').replace('deal_', ''), d.dur * 24]));
  for (const d of [DEALERS.paow, DEALERS.astrid2]) {
    const meta = JSON.parse(readFileSync(new URL(`../public${d.clips}meta.json`, import.meta.url), 'utf8'));
    for (const [take, variants] of Object.entries(meta.frames))
      for (const [v, frames] of Object.entries(variants))
        // Studio and dealer tables time a take on its own frames; on Astrid's slots the player may run it up to 2x.
        assert.ok(frames <= slot[take] * 2, `${d.id} ${take}${v}: ${frames} frames > 2 x ${slot[take]}`);
    assert.deepEqual(d.ready.card, meta.card);
    assert.equal(d.ready.in, meta.in);
  }
});

test('on his own studio table the server names the variant, so the cards join REDO to REDO', () => {
  const a = { ...step('deal', 0, 2208), variant: 'i' }, b = { ...step('deal', 2208, 3291), variant: '' }, c = { ...step('deal', 3291, 5499), variant: 'u' };
  const plan = { steps: [a, b, c] };
  assert.deepEqual([a, b, c].map(s => readyVariant(plan, s)), ['i', '', 'u']);
  assert.equal(variantOffset(readyVariant(plan, b)), 0);
});

test('every card he deals or turns follows its planar track from face-up until it rests, then touches down before resting', async () => {
  const { faceAtTime } = await import('../public/card-face-projection.js');
  const { DEAL_CONTACT } = await import('../public/card-table-layout.js');
  assert.ok(dealer.faceTracks.flip, 'his turn of the hole card is tracked too');
  for (const [k, t] of Object.entries(dealer.faceTracks)) {
    assert.ok(t.firstFrame < dealer.land[k] && dealer.land[k] < t.firstFrame + t.frames.length, k);
    assert.equal(faceAtTime(k, t.firstFrame / 24), t.frames[0]);
    assert.equal(faceAtTime(k, (t.firstFrame - 1) / 24), null);
    assert.ok(DEAL_CONTACT[k].contactFrame >= t.firstFrame && DEAL_CONTACT[k].contactFrame <= DEAL_CONTACT[k].clearFrame, k);
    for (const f of t.frames) assert.ok(f.q.length === 4 && f.paper.length === 3);
  }
});

test('Astrid 2.0 plays like Paow: her own takes, rest-to-rest idles and recorded lines in English, under her own name', () => {
  const a = DEALERS.astrid2;
  assert.equal(a.name, 'Astrid');
  assert.equal(a.label, 'Astrid');   // Emil 14 Oct: shown as Astrid
  assert.deepEqual(a.lines, ['en']);   // Emil 10 Nov: Astrid speaks English only
  for (const idle of a.idles) assert.ok(existsSync(new URL(`../public${idle.url.split('?')[0]}`, import.meta.url)), idle.id);
  // Emil 6 Nov: all nine of her idles between rounds (Kevin had left six out on 23 Oct), all calm, the head ones rarer
  const plain = a.idles.filter(i => !i.fas);
  assert.deepEqual(plain.map(i => i.id).sort(), ['andas', 'andasb', 'blickhoger', 'blickhogerb', 'blickvanster', 'djupandetag', 'fingrar', 'huvud', 'huvudb']);
  assert.ok(plain.every(i => i.calm));
  const head = plain.filter(i => i.head).reduce((n, i) => n + i.vikt, 0), all = plain.reduce((n, i) => n + i.vikt, 0);
  assert.ok(Math.abs(head / all - .2) < .01, 'the head and the glances are a fifth of her picks');
  assert.ok(a.sharedChat && a.calmTalk);
  // Emil 6 Nov: her 1 s wait pieces play only while the player decides
  assert.deepEqual(a.idles.filter(i => i.fas).map(i => [i.id, i.fas, Math.round(i.dur * 24)]), [['vantahuvudb', 'decide', 25], ['vantadjupandetag', 'decide', 25], ['vantahuvud', 'decide', 25]]);
  for (const f of ['av1', 'hevc', 'h264']) for (const k of ['vantahuvudb', 'vantadjupandetag', 'vantahuvud'])
    assert.ok(existsSync(new URL(`../public/media/dealers/astrid2/idle-v2-${f}/${k}.mp4`, import.meta.url)), `${f} ${k}`);
  for (const line of ['greeting_1', 'goodluck_1', 'win_1', 'greet_guest', 'greet_emil', 'remark_hit17_1', 'banter_1', 'table_cash_1'])
    assert.ok(existsSync(new URL(`../public${a.linesDir}en/${line}.mp4`, import.meta.url)), line);
  for (const f of [a.keyed.still, a.face, '/studio/assets/astrid2.jpg', '/studio/assets/cut-astrid2.png', '/studio/assets/felt-mask-astrid2-v2.png'])
    assert.ok(existsSync(new URL(`../public${f.split('?')[0]}`, import.meta.url)), f);
});

// the takes without a phase (the H3 v2 ones of 23 Oct have fas bets/decide and their own test)
const plainIdles = id => DEALERS[id].idles.filter(i => !i.fas);
test('Paow idles on her seven H3 takes in v2/ (the two glances to the right derailed and are left out), weighted like the others', () => {
  const d = { ...DEALERS.paow, idles: plainIdles('paow') };
  assert.deepEqual(d.idles.slice(0, 7).map(i => i.id), ['andas', 'andasb', 'djupandetag', 'blickvanster', 'huvud', 'huvudb', 'fingrar']);
  assert.deepEqual(d.idles.slice(7).map(i => i.id), ['rakrygg6101', 'vikt6103', 'vikt6105', 'vridhoger6101', 'vridvanster6101', 'vridvanster6105'], 'the new takes she kept (Kevin 23 Oct)');
  //ridvanster6105'], 'plus the sixteen Kevin picked (21 Oct), axlar6105 included');
  for (const idle of d.idles.slice(7).filter(i => i.calm)) assert.equal(idle.vikt, 6, idle.id);
  for (const idle of d.idles) { assert.ok(idle.url.startsWith('/media/dealers/paow/v2/'), idle.id); assert.equal(idle.dur, 1.625); assert.ok(existsSync(new URL(`../public${idle.url.split('?')[0]}`, import.meta.url)), idle.id); }
  assert.equal(d.idles.find(i => i.id === 'andas').vikt, 20);
});

test('the calm takes are marked for the wait while the player decides (Kevin 21 Oct): breathing, shoulders, back, weight, fingers; not turns, glances, nods or leaning', () => {
  const calmOf = d => plainIdles(d).filter(i => i.calm).map(i => i.id), livelyOf = d => plainIdles(d).filter(i => !i.calm).map(i => i.id);
  assert.deepEqual(calmOf('paow'), ['andas', 'andasb', 'djupandetag', 'fingrar', 'rakrygg6101', 'vikt6103', 'vikt6105']);
  assert.deepEqual(livelyOf('paow'), ['blickvanster', 'huvud', 'huvudb', 'vridhoger6101', 'vridvanster6101', 'vridvanster6105']);
  // Emil 6 Nov: all nine of Astrid's play between rounds (calm); she waits for a decision on her 1 s pieces (fas decide)
  assert.deepEqual(calmOf('astrid2').sort(), ['andas', 'andasb', 'blickhoger', 'blickhogerb', 'blickvanster', 'djupandetag', 'fingrar', 'huvud', 'huvudb']);
});

// Kevin 23 Oct (clip studio on staging): 27 rejected idles are out of every rotation; their files stay on disk.
// Emil 6 Nov: Astrid's six are back in her rotation (her test above); Paow's ten stay out (Dragan's 13 went with him to the
// tag arkiv/blackjack-alla-dealers-2026-11-10, Emil 10 Nov)
test('the 10 idles Kevin rejected for Paow never play, and their files are kept', () => {
  const rejected = {
    paow: ['v2/axlar6101', 'v2/axlar6103', 'v2/axlar6104', 'v2/axlar6105', 'v2/lutfram6103', 'v2/nick6101', 'v2/nick6103', 'v2/nick6105', 'v2/rakrygg6105', 'v2/vikt6101'] };
  assert.equal(Object.values(rejected).flat().length, 10);
  for (const [dealer, takes] of Object.entries(rejected)) {
    const played = new Set(DEALERS[dealer].idles.map(i => i.url.split('?')[0]));
    for (const take of takes) {
      const url = `/media/dealers/${dealer}/${take}.mp4`;
      assert.ok(!played.has(url), `${url} still in the rotation`);
      assert.ok(existsSync(new URL(`../public${url}`, import.meta.url)), `${url} file kept`);
    }
    assert.ok(DEALERS[dealer].idles.length >= 3 && DEALERS[dealer].idles.some(i => i.calm), `${dealer} keeps idles and a calm one for the wait`);
  }
});

// Kevin 23 Oct: "his head is moving too much": head takes (turns, glances, nods) at most about every 4th-5th idle, never two
// in a row, the calm ones dominate; all four dealers. The head takes stay in the rotation.
test('head takes are a fifth of the weight, never two in a row and at least four apart, in chains and random idles alike', async () => {
  const { layChain, isHead, pickWeighted, restingPool } = await import('../public/idle-chain.js');
  for (const id of ['paow', 'astrid2']) {
    const idles = plainIdles(id), head = idles.filter(i => isHead(i.id)).reduce((n, i) => n + i.vikt, 0), all = idles.reduce((n, i) => n + i.vikt, 0);
    assert.ok(idles.some(i => isHead(i.id)), `${id} keeps head takes`);
    assert.ok(Math.abs(head / all - .2) < .005, `${id}: ${(head / all).toFixed(3)}`);
    const takes = idles.map(i => ({ take: i.id, frames: 39, vikt: i.vikt, head: i.head }));
    assert.ok(idles.filter(i => isHead(i.id)).every(i => i.head), `${id}: its head takes are marked`);
    for (let s = 0; s < 60; s++) {
      const chain = layChain(takes, 0, 30000, `${id}${s}`), at = chain.map((c, i) => isHead(c.take) ? i : -1).filter(i => i >= 0);
      for (let k = 1; k < at.length; k++) assert.ok(at[k] - at[k - 1] >= 4, `${id} chain ${s}: head takes at ${at[k - 1]} and ${at[k]}`);
    }
    let last = '', since = Infinity, prevHeadAt = -99;
    for (let k = 0; k < 600; k++) {
      const c = pickWeighted(restingPool(idles), last, Math.random, x => x.id, { sinceHead: since });
      if (isHead(c.id)) { assert.ok(k - prevHeadAt >= 4, `${id} random idles: head at ${prevHeadAt} and ${k}`); prevHeadAt = k; since = 0; } else since++;
      last = c.id;
    }
  }
  assert.equal(DEALERS.paow.idles.find(i => i.id === 'andas').vikt, 20, 'calm weights unchanged');
});

// Emil 10 Nov: the game has two dealers; Mårten (out of prod since Kevin 16 Oct), Dragan, Adebayor and the classic Astrid
// are in the tag arkiv/blackjack-alla-dealers-2026-11-10, and a link or saved choice of one of them opens Paow or Astrid
test('only Paow and Astrid 2.0 are dealers: no picker, studio table or saved choice can play another', async () => {
  assert.deepEqual(Object.keys(DEALERS), ['paow', 'astrid2']);
  for (const gone of ['marten', 'dragge', 'adebayor', 'astrid']) assert.equal(DEALERS[gone], undefined, gone);
  const { STUDIO_CHOICES, RETIRED_DEALERS, DEALER_LANGS } = await import('../server/studio-tables.mjs');
  assert.deepEqual(STUDIO_CHOICES.dealer, ['astrid2', 'paow']);
  assert.deepEqual(DEALER_LANGS, { astrid2: ['en'], paow: ['sv', 'en'] });
  assert.deepEqual(RETIRED_DEALERS, { marten: 'paow', dragge: 'paow', astrid: 'astrid2', adebayor: 'astrid2' });
  const { readFileSync } = await import('node:fs');
  for (const f of ['../public/desk-mode.js', '../public/stage-pending.js', '../public/dealers.js', '../public/studio/studio.js'])
    assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /marten: 'paow', dragge: 'paow', astrid: 'astrid2', adebayor: 'astrid2'|marten:'paow',dragge:'paow',astrid:'astrid2',adebayor:'astrid2'/, f);
  // Emil 10 Nov: RETIRED is a map now (old dealer -> new); access() after sign-in once called RETIRED.includes and every
  // sign-in ended in "Sign-in is unavailable". Look it up as a map everywhere.
  const studio = readFileSync(new URL('../public/studio/studio.js', import.meta.url), 'utf8');
  assert.doesNotMatch(studio, /RETIRED\.(includes|indexOf|some|filter)\(/, 'RETIRED is a map, not a list');
  assert.match(studio, /o\.hidden=Object\.hasOwn\(RETIRED,o\.dataset\.val\)/);
});
