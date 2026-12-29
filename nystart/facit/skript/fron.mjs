// Prov med fasta frön. Skriver fron.json: { prov, fro, utfall }.
//   node .cache/facit/fron.mjs [--ut <fil>] [--karna <sökväg till core.mjs>] [--slump <sökväg till deterministic-random.mjs>] [--bara karna]
// --karna och --slump gör att samma frön kan köras mot den flyttade koden: karnprovet nedan läser bara
// newGame, step och deterministicRandom och räknar avtrycket på namngivna fält, inte på nyckelordning.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const har = dirname(fileURLToPath(import.meta.url)), repo = resolve(har, '../..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const sha = t => createHash('sha256').update(t).digest('hex');
const lada = p => import(pathToFileURL(resolve(p)).href);
const ut = [], t0 = Date.now();

// 1. Regelkärnan direkt: 300 rundor per frö. Valen (rutor, insatser, försäkring) kommer ur en egen ström av samma frö.
const { newGame, step } = await lada(arg('karna', join(repo, 'services/game/games/blackjack/core.mjs')));
const { deterministicRandom } = await lada(arg('slump', join(repo, 'test/fixtures/blackjack/deterministic-random.mjs')));
const RUNDOR = 300, INSATSER = [5, 10, 25, 50, 100];
const kort = c => c.r + c.s;
function varde(cards) { let n = 0, a = 0; for (const c of cards) { if (c.r === 'A') a++; n += c.r === 'A' ? 1 : ['J', 'Q', 'K'].includes(c.r) ? 10 : +c.r; } return a && n <= 11 ? n + 10 : n; }
function karna(fro) {
  let i = 0; const tal = n => parseInt(sha(`val:${fro}:${i++}`).slice(0, 8), 16) % n;
  const random = deterministicRandom(fro), spar = createHash('sha256');
  let { state, view } = newGame({ random }), saldo = 0, steg = 0, skor = 1, delningar = 0, dubblingar = 0, forsakringar = 0;
  const sand = (command, reserved = { stake: {}, insurance: {} }) => {
    const o = step(state, command, {}, { random, funding: { available: 1e9, reserved } }); state = o.state; view = o.view; steg++;
    let delta = 0; for (const e of o.effects) delta += e.direction === 'debit' ? -e.amount : e.amount;
    saldo += delta; if (view.shuffled) skor++;
    const r = view.round;
    spar.update(JSON.stringify([command.op, command.action ?? command.takeBoxes ?? null,
      o.effects.map(e => [e.kind, e.direction, e.source ?? null, e.box, e.hand ?? null, e.amount]), delta, view.shoe.dealt, view.shuffled === true,
      r && [r.phase, r.active ?? null, r.legalActions, r.dealer.map(kort), r.hands.map(h => [h.box, h.stake, h.cards.map(kort), h.result ?? null, h.sideReturn ?? null])]]) + '\n');
  };
  for (let n = 0; n < RUNDOR; n++) {
    const bets = Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 })), antal = 1 + tal(3);
    while (bets.filter(b => b.main).length < antal) { const b = bets[tal(7)]; if (!b.main) { b.main = INSATSER[tal(5)]; b.pp = tal(4) ? 0 : INSATSER[tal(5)]; b.tp = tal(4) ? 0 : INSATSER[tal(5)]; } }
    sand({ op: 'start', bets }, { stake: Object.fromEntries(bets.flatMap((b, box) => b.main ? [[box, b.main + b.pp + b.tp]] : [])), insurance: {} });
    while (view.round.phase !== 'settled') {
      const r = view.round;
      if (r.phase === 'insurance') { const takeBoxes = r.hands.filter(() => tal(2)).map(h => h.box); forsakringar += takeBoxes.length;
        sand({ op: 'insurance', takeBoxes, roundId: state.roundId }, { stake: {}, insurance: Object.fromEntries(r.hands.filter(h => takeBoxes.includes(h.box)).map(h => [h.box, h.stake / 2])) }); continue; }
      const h = r.hands[r.active], v = varde(h.cards), l = r.legalActions;
      const action = l.includes('split') ? 'split' : l.includes('double') && v >= 9 && v <= 11 ? 'double' : v < 17 ? 'hit' : 'stand';
      if (action === 'split') delningar++; if (action === 'double') dubblingar++;
      sand({ op: 'act', action, roundId: state.roundId, turnSeq: state.turnSeq, handIndex: r.active, box: h.box });
    }
    sand({ op: 'collect', roundId: state.roundId });
  }
  return { rundor: RUNDOR, steg, saldo, skor, delningar, dubblingar, forsakringar, spar: spar.digest('hex'), slutsko: sha(state.shoe.cards.map(kort).join(' ')) };
}
for (let n = 1; n <= 20; n++) ut.push({ prov: 'regelkärnan core.mjs (.cache/facit/fron.mjs)', fro: `facit-${n}`, utfall: karna(`facit-${n}`) });

if (arg('bara', '') !== 'karna') {
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(CROUPIER_|DATABASE_|PG|OPENAI|NODE_|FUZZ_)/i.test(k)) delete env[k];
  const kor = (args, extra = {}) => { const r = spawnSync(process.execPath, args, { cwd: repo, env: { ...env, ...extra }, encoding: 'utf8', maxBuffer: 1e8, windowsHide: true }); return { kod: r.status, text: r.stdout + r.stderr }; };
  const rad = (t, re) => re.exec(t)?.[0] ?? null;
  const ren = t => t.split(/\r?\n/).filter(Boolean).map(r => r.replace(/ seconds=[\d.]+/, '').trim());

  // 2. Fuzz-provet genom solobordet, orört, och samma prov med ett avtryck av varje kommando.
  const kalla = readFileSync(join(repo, 'test/blackjack/fuzz-blackjack.mjs'), 'utf8').replace(/\r\n/g, '\n');
  const krok = '  replay(table);\n  return view;\n';
  if (kalla.split(krok).length !== 2) throw Error('fuzz-provet har ändrats: kroken hittades inte');
  writeFileSync(join(har, 'fuzz-med-avtryck.mjs'), "import { createHash as facitHash } from 'node:crypto';\nconst facit = facitHash('sha256');\nlet facitKommandon = 0;\n"
    + kalla.replace(/'\.\.\/\.\.\//g, "'../../").replace(/'\.\.\/fixtures\//g, "'../../test/fixtures/").replace(krok,
      `  if (ctx.label === 'fuzz') { const k = c => c.r + c.s, r = view.round; facitKommandon++; facit.update(JSON.stringify([req.op, req.action ?? req.take ?? null, out.delta, view.shoe.dealt, view.shuffled, r && [r.phase, r.dealer.map(k), r.hands.map(h => [h.box, h.stake, h.cards.map(k), h.result ?? null, h.sideReturn ?? null])]]) + '\\n'); }\n` + krok)
    + "\ntest('avtryck', () => { console.log('AVTRYCK ' + JSON.stringify({ kommandon: facitKommandon, satsat: stats.wagered, tillbaka: stats.returned, spar: facit.digest('hex') })); });\n");
  for (const fro of [20260822, ...Array.from({ length: 20 }, (_, i) => i + 1)]) {
    const a = kor(['--test', '--test-reporter=spec', 'test/blackjack/fuzz-blackjack.mjs'], { FUZZ_SEED: String(fro), FUZZ_ROUNDS: '3000' });
    const b = kor(['--test', '--test-reporter=spec', '.cache/facit/fuzz-med-avtryck.mjs'], { FUZZ_SEED: String(fro), FUZZ_ROUNDS: '3000' });
    const m = /AVTRYCK (\{.*\})/.exec(b.text), rader = [rad(a.text, /rounds=\d+/), rad(a.text, /doubles=.*rejects=\d+/), rad(a.text, /RTP [\d.]+%/)];
    ut.push({ prov: 'test/blackjack/fuzz-blackjack.mjs', fro, utfall: { gront: a.kod === 0 && b.kod === 0, rader, ...(m ? JSON.parse(m[1]) : { fel: b.text.slice(-400) }) } });
  }
  // 3. Delade händer: 50 000 slumpade rundor per frö.
  for (const fro of [20260823, ...Array.from({ length: 20 }, (_, i) => i + 1)]) {
    const a = kor(['test/blackjack/split-rules.mjs', String(fro)]), rader = ren(a.text), fran = rader.findIndex(r => r.startsWith('rounds:'));
    ut.push({ prov: 'test/blackjack/split-rules.mjs', fro, utfall: { gront: a.kod === 0, rader: rader.slice(fran, fran + 7), resultat: rad(a.text, /\d+ passed, \d+ failed/) } });
  }
  // 4. Slumpgeneratorns självtest.
  for (let n = 1; n <= 20; n++) {
    const a = kor(['tools/rng-sample.mjs', '--self-test', '--seed', `facit-${n}`, '--scale', '0.25']);
    ut.push({ prov: 'tools/rng-sample.mjs --self-test', fro: `facit-${n}`, utfall: { gront: a.kod === 0, resultat: rad(a.text, /(All|\d+ of) \d+ tests.*/), spar: sha(ren(a.text).join('\n')) } });
  }
}
writeFileSync(arg('ut', join(har, 'fron.json')), JSON.stringify(ut, null, 1));
console.log(JSON.stringify({ rader: ut.length, roda: ut.filter(u => u.utfall.gront === false).map(u => u.prov + ' ' + u.fro), sekunder: Math.round((Date.now() - t0) / 1000) }));
