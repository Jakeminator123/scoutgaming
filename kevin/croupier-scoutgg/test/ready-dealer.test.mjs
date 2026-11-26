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

// Emil 11 Nov (idle-v3): every idle of Astrid and Paow is new (H3, rest to rest, chosen by Emil into three buckets):
// the 1 s wait pieces (vanta*, fas decide), the calm takes (lugn*) and the head takes (huvud*), in idle-v2/ with all
// three formats; the old ones are in the tag arkiv/idle-fore-v3-2026-11-11.
const V3_COUNT = { astrid2: { vanta: 15, lugn: 8, huvud: 6 }, paow: { vanta: 12, lugn: 8, huvud: 6 } };
test('Astrid and Paow idle on their idle-v3 takes: wait pieces, calm takes and head takes, every file in every format', () => {
  for (const [id, n] of Object.entries(V3_COUNT)) {
    const idles = DEALERS[id].idles, of = re => idles.filter(i => re.test(i.id));
    assert.equal(idles.length, n.vanta + n.lugn + n.huvud, id);
    assert.equal(of(/^vanta(stilla|blink|ror)\d$/).length, n.vanta, id);
    assert.equal(of(/^lugn\d$/).length, n.lugn, id);
    assert.equal(of(/^huvud\d$/).length, n.huvud, id);
    for (const i of idles) {
      assert.ok(i.url.startsWith(`/media/dealers/${id}/idle-v2/`), i.url);
      assert.ok(i.calm, `${id} ${i.id} calm`);
      assert.ok(i.dur > 0 && i.dur < 5, `${id} ${i.id} dur`);
      for (const dir of ['idle-v2', 'idle-v2-av1', 'idle-v2-hevc', 'idle-v2-h264', 'idle-v2-vp9'])
        assert.ok(existsSync(new URL(`../public/media/dealers/${id}/${dir}/${i.id}.mp4`, import.meta.url)), `${id} ${dir} ${i.id}`);
    }
    // the wait pieces: only while the player decides, 22 frames (the server plays takes of <= 26 frames there), never the head
    for (const i of of(/^vanta/)) { assert.equal(i.fas, 'decide', i.id); assert.equal(Math.round(i.dur * 24), 22, i.id); assert.ok(!i.head, i.id); }
    // the calm ones: no phase, head still; the head ones: no phase, marked head (rarer, never under her talk)
    for (const i of of(/^lugn/)) { assert.ok(!i.fas && !i.head, i.id); }
    for (const i of of(/^huvud/)) { assert.ok(!i.fas && i.head, i.id); }
    // the nearly still pieces weigh most in the wait (they are laid in a chain)
    const w = re => of(re).reduce((s, i) => s + i.vikt, 0);
    assert.ok(w(/^vantastilla/) > w(/^vantablink/) && w(/^vantastilla/) > w(/^vantaror/), id);
    assert.ok(DEALERS[id].calmTalk, `${id} talks over her calm takes only`);
  }
  const a = DEALERS.astrid2;
  assert.equal(a.name, 'Astrid');
  assert.equal(a.label, 'Astrid');   // Emil 14 Oct: shown as Astrid
  assert.deepEqual(a.lines, ['en']);   // Emil 10 Nov: Astrid speaks English only
  assert.ok(a.sharedChat && a.calmTalk);
  // Emil 11 Nov: Paow's calls as Astrid's: the shared chat's page rules (her voice never without her mouth) and calm talk
  assert.ok(DEALERS.paow.sharedChat && DEALERS.paow.calmTalk);
  for (const line of ['greeting_1', 'goodluck_1', 'win_1', 'greet_guest', 'greet_emil', 'banter_1', 'table_cash_1'])
    assert.ok(existsSync(new URL(`../public${a.linesDir}en/${line}.mp4`, import.meta.url)), line);
  for (const f of [a.keyed.still, a.face, '/studio/assets/astrid2.jpg', '/studio/assets/cut-astrid2.png', '/studio/assets/felt-mask-astrid2-v2.png'])
    assert.ok(existsSync(new URL(`../public${f.split('?')[0]}`, import.meta.url)), f);
});

// the takes without a phase: between rounds (and the calm ones under her talk)
const plainIdles = id => DEALERS[id].idles.filter(i => !i.fas);

test('the old idles are out of every rotation and out of the game (archived in the tag arkiv/idle-fore-v3-2026-11-11)', () => {
  const old = {
    astrid2: ['andas', 'andasb', 'blickhoger', 'blickhogerb', 'blickvanster', 'djupandetag', 'fingrar', 'huvud', 'huvudb', 'vantadjupandetag', 'vantahuvud', 'vantahuvudb'].map(k => `idle-v2/${k}`),
    paow: ['andas', 'andasb', 'axlar6101', 'blickvanster', 'djupandetag', 'fingrar', 'huvud', 'huvudb', 'knappin5101', 'knapput5101', 'plattandas5101', 'lutfram6103', 'nick6101', 'rakrygg6101', 'vikt6103', 'vridvanster6105'].map(k => `v2/${k}`)
      .concat(['idle-v2/breath', 'idle-v2/glance', 'idle-v2/smile']),
  };
  for (const [id, takes] of Object.entries(old)) {
    const played = new Set(DEALERS[id].idles.map(i => i.url.split('?')[0]));
    for (const take of takes) {
      const url = `/media/dealers/${id}/${take}.mp4`;
      assert.ok(!played.has(url), `${url} still in the rotation`);
      for (const f of ['', '-av1', '-hevc', '-h264', '-vp9'])
        assert.ok(!existsSync(new URL(`../public${url.replace(/\/(v2|idle-v2)\//, `/$1${f}/`)}`, import.meta.url)), `${url} (${f || 'source'}) archived`);
    }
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
  assert.equal(DEALERS.paow.idles.find(i => i.id === 'lugn1').vikt, 6, 'calm weights unchanged');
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
