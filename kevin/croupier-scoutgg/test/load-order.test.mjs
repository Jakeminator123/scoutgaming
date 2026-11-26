import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Emil 12 Nov ("it must flow on a worse line too"): what the page fetches before the Deal button opens. A studio table:
// the server names every step's variant (readyTimeline), so the page knows which files can ever be named.
globalThis.location = { search: '?dealer=astrid2&table=prive-blackjack-1' };
const { clipTiers, dealerClipUrl, DEALERS, tableDealer } = await import('../public/dealers.js');
const { readyTimeline } = await import('../server/shared-table.mjs');
const pub = f => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const meta = id => JSON.parse(fs.readFileSync(new URL(`../public/media/dealers/${id}/v2/meta.json`, import.meta.url), 'utf8'));
const name = u => /\/([a-z0-9]+(?:-[iuv]+)?)\.mp4/.exec(u)[1];
const url = (d, take) => `${d.clips}${/^\d$|^dealer$/.test(take) ? 'pos' : ''}${take}.mp4?v=1`;

test('this is a table that times its deals on the dealer\'s takes', () => assert.equal(tableDealer, 'astrid2'));

test('the page\'s rest takes are the ones the server reads from each dealer\'s meta.json', () => {
  for (const id of ['astrid2', 'paow']) {
    const m = meta(id), r = DEALERS[id].ready;
    assert.deepEqual([...r.restStart].sort(), [...(m.restStart ?? [])].sort(), `${id} restStart`);
    assert.deepEqual([...r.restEnd].sort(), [...(m.restEnd ?? [])].sort(), `${id} restEnd`);
    // a take he has at rest ('1v' in land) has both its files on the server's list, and no other take has
    for (const take of Object.keys(m.frames)) assert.equal(r.land[`${take}v`] != null, Boolean(m.frames[take]['-v'] && m.frames[take]['-iv']), `${id} ${take}`);
  }
});

test('a seat\'s take: two files before the round, its two hit takes right after, -u and -iu never', () => {
  const t = clipTiers(dealerClipUrl('/media/deal/pos3.mp4'));
  assert.deepEqual(t.first.map(name), ['pos3', 'pos3-i']);
  assert.deepEqual(t.next.map(name), ['pos3-v', 'pos3-iv']);
  assert.deepEqual(t.rest.map(name), ['pos3-u', 'pos3-iu']);
  assert.ok(t.first[0].startsWith('/media/dealers/astrid2/v2/pos3.mp4?v='), 'the same address the game plays');
  const hole = clipTiers(dealerClipUrl('/media/deal/hole.mp4'));
  assert.deepEqual([hole.first.map(name), hole.next.map(name), hole.rest.map(name)], [['hole', 'hole-i'], [], ['hole-u', 'hole-iu']]);
  const flip = clipTiers(dealerClipUrl('/media/deal/flip.mp4'));
  assert.deepEqual([flip.first.map(name), flip.next.map(name), flip.rest.map(name)], [[], ['flip'], ['flip-i', 'flip-u', 'flip-iu']]);
});

test('her lines: goodluck before the round, the others after; a table the server does not time keeps everything first', () => {
  assert.deepEqual(clipTiers('/media/dealers/astrid2/repliker/en/goodluck_1.mp4?v=1'), { first: ['/media/dealers/astrid2/repliker/en/goodluck_1.mp4?v=1'], next: [], rest: [] });
  assert.deepEqual(clipTiers('/media/dealers/astrid2/repliker/en/bust_1.mp4?v=1'), { first: [], next: ['/media/dealers/astrid2/repliker/en/bust_1.mp4?v=1'], rest: [] });
  const open = clipTiers(dealerClipUrl('/media/deal/pos3.mp4'), false);
  assert.deepEqual(open.first.map(name), ['pos3', 'pos3-i', 'pos3-u', 'pos3-iu', 'pos3-v', 'pos3-iv']);
  assert.deepEqual([open.next, open.rest], [[], []]);
  assert.deepEqual(clipTiers('/media/dealers/astrid2/repliker/en/bust_1.mp4?v=1', false).first.length, 1);
});

// The server's own rule, over every order of cards a round can have: each file it names is one the page fetches.
const step = (take, at) => ({ kind: take === 'flip' ? 'reveal' : 'deal', track: take, seat: take, startAt: at, endAt: at + 1500, clip: { url: `/media/deal/${take}.mp4` } });
const named = (id, takes) => { const steps = takes.map((t, i) => step(t, 1000 + i * 1500)); readyTimeline(steps, meta(id), 1.5); return steps.map((s, i) => `${/^\d$|^dealer$/.test(takes[i]) ? 'pos' : ''}${takes[i]}${s.variant ? '-' + s.variant : ''}`); };

test('every variant the server can name is fetched, and a round\'s first cards only use the files waited for', () => {
  for (const id of ['astrid2', 'paow']) {
    const d = DEALERS[id], takes = ['1', '2', '3', '4', '5', '6', '7', 'dealer', 'hole', 'flip'];
    const tier = Object.fromEntries(takes.map(t => [t, clipTiers(url(d, t), true, d)]));
    const first = new Set(takes.flatMap(t => tier[t].first.map(name))), next = new Set(takes.flatMap(t => tier[t].next.map(name)));
    // the first cards of a round: every seat in play, his card, every seat again, his hole card
    for (const seats of [['4'], ['7', '1'], ['1', '2', '3', '4', '5', '6', '7'], ['3', '5']]) {
      for (const f of named(id, [...seats, 'dealer', ...seats, 'hole'])) assert.ok(first.has(f), `${id}: ${f} among a round's first cards must be waited for`);
    }
    // any run of cards: single hits, a hit after a card, his turn and his draws
    let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let k = 0; k < 400; k++) {
      const run = Array.from({ length: 1 + rnd(5) }, () => takes[rnd(takes.length)]);
      for (const f of named(id, run)) assert.ok(first.has(f) || next.has(f), `${id}: ${f} (in ${run.join(' ')}) is named by the server but never fetched`);
    }
    // and nothing fetched in vain: each of them is named by some run
    const seen = new Set();
    for (const a of takes) for (const b of takes) for (const c of takes) for (const f of named(id, [a, b, c])) seen.add(f);
    for (const t of takes) for (const f of named(id, [t])) seen.add(f);
    for (const f of [...first, ...next]) assert.ok(seen.has(f), `${id}: ${f} is fetched but the server never names it`);
  }
});

// Emil 26 Nov (4G, croupier-consult/natsim): what followed in the background filled a bad line's queue during the rounds.
test('the table opens only once every clip it can play is down: every seat, first and next takes, the idles and the voices', () => {
  const app = pub('app.js');
  assert.match(app, /const tiers=tableClipTiers\(ALL_SEATS,language\),clips=\[\.\.\.tiers\.flatMap\(t=>\[\.\.\.t\.first,\.\.\.t\.next\]\),\.\.\.manifest\.idle\.map\(c=>c\.url\)\];await Promise\.all\(\[prepareAll\(clips,onProgress\),warmVoices\(language\)\]\);tableMediaReady=true;/);
  assert.match(app, /const ALL_SEATS=\[0,1,2,3,4,5,6\];/);
  assert.match(app, /async function loadSure\(url\)\{for\(let n=0;n<8;n\+\+\)/, 'a dropped clip is asked for again, a missing one let go after 8 tries');
  assert.doesNotMatch(app, /videoBuffer\.load\(url,2\)/, 'nothing left to fetch in the background');
  assert.match(app, /const tableClipTiers=\(seats,language\)=>tableVideoSources\(m,seats,language\)\.filter\(url=>!unusedLine\(url\)\)\.map\(url=>dealerLineUrl\(url,language\)\?\?url\)\.map\(url=>clipTiers\(url\)\);/);
  assert.doesNotMatch(app, /dealerClipVariants/);
  // a plan that names a clip moves it to the front of the queue
  assert.match(app, /videoBuffer\.load\(dealerLineUrl\(step\.clip\.url,[^\n]*readyVariant\(plan,step\)\),0\)/);
});

test('the room and the rest plate are started once: the early loader and the game name the same files', () => {
  const pending = pub('stage-pending.js'), dealers = pub('dealers.js');
  const v = /^const V = '(\?v=[0-9a-z]+)';/m.exec(dealers)[1];
  assert.match(pending, new RegExp(`var V = '${v.replace('?', '\\?')}'`), 'the same version mark, or both are fetched twice');
  assert.match(pending, /im\.src = '\/media\/dealers\/rooms-v2\/' \+ room \+ '\.webp' \+ V;/);
  assert.match(pending, /new Image\(\)\.src = '\/media\/dealers\/' \+ d \+ '\/v2\/vila\.webp' \+ V;/);
  for (const room of ['darkhall', 'mahogany', 'golden', 'azure']) {
    assert.ok(dealers.includes(`still: '/media/dealers/rooms-v2/${room}.webp' + V`), room);
    const png = fs.statSync(new URL(`../public/media/dealers/rooms-v2/${room}.png`, import.meta.url)).size, webp = fs.statSync(new URL(`../public/media/dealers/rooms-v2/${room}.webp`, import.meta.url)).size;
    assert.ok(webp < png / 5, `${room}.webp is ${webp} bytes`);
  }
  for (const id of ['astrid2', 'paow']) {
    assert.equal(DEALERS[id].keyed.still, `/media/dealers/${id}/v2/vila.webp${v}`);
    assert.ok(fs.statSync(new URL(`../public/media/dealers/${id}/v2/vila.webp`, import.meta.url)).size < 150_000);
  }
  const server = fs.readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /"\.webp": "image\/webp"/);
  assert.match(server, /const immutable = \/\\\.\(mp4\|m4a\|png\|jpg\|webp\)\$\/\.test\(file\);/);
});
