// Skobeviset: en öppen sko visar bara sitt åtagande. En stängd prövas mot åtagandet, beviset och kedjan, och varje runda
// binds till spelversionen den spelades med. En kedja som saknar rader skiljs från en som säger emot beviset.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digest } from '@scout/grund-slump/kvitto';
import { chainRow, GENESIS, type Kedjerad, type Skorad, verifyChain } from '@scout/grund-spelbord/portar';
import { ID } from '@scout/prov-fixtur';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Skoredovisning } from '../kontrakt/skoredovisning.ts';
import { SHOE_RESERVE_POLICY, SHOE_RULES } from '../karna/sko.ts';
import { openProof, replayShuffle, type Skobevis, type Stangningsbevis, verifyShoe } from '../karna/skobevis.ts';
import { shoeClosingEvidence } from '../spelbord/skoavslut.ts';
import { provaSkobevis } from '../spelbord/skobevis.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, nyttBord, SPELARE } from './bordshjalp.ts';
import { capacityShoeFixture } from './full-sko.ts';

const ANNAT_BORD = ID.bord.bOppet;
const id = (nr: number): string => `00000000-0000-4000-b000-${nr.toString(16).padStart(12, '0')}`;
const [SKO, NASTA_SKO, NASTA_RUNDA] = [id(1), id(2), id(3)];
const ALLA = [0, 1, 2, 3, 4, 5, 6];

type Underlag = { vald: Omit<Skorad, 'proof'> & { proof: Skobevis }; kedja: Kedjerad[]; rader: number };
type Innehall = Record<string, any>;
const prova = ({ vald, kedja, rader }: Underlag): Skoredovisning => provaSkobevis({ skor: [vald], vald, kedja, rader }, BORD);
const lasRad = (rad: Kedjerad): Innehall => JSON.parse(rad.payload) as Innehall;
function andra(rad: Kedjerad, gor: (varde: Innehall) => void): void {
  const varde = lasRad(rad);
  gor(varde);
  rad.payload = JSON.stringify(varde);
}
function hitta(kedja: readonly Kedjerad[], passar: (rad: Kedjerad) => boolean): Kedjerad {
  const rad = kedja.find(passar);
  assert.ok(rad, 'raden finns inte i kedjan');
  return rad;
}
const forsta = (u: Underlag, type: string): Kedjerad => hitta(u.kedja, (rad) => rad.type === type);
/** Raderna med nya nummer från fran och nya hashar efter fore. */
function omraknad(kedja: readonly Kedjerad[], fran: number, fore: string): Kedjerad[] {
  let sista = fore;
  return kedja.map((rad, index) => {
    const ny = { ...rad, seq: fran + index, ...chainRow(sista, { ...rad, payload: lasRad(rad) }) };
    sista = ny.hash;
    return ny;
  });
}
/** Räknar om numren och hasharna efter en ändring, så att kedjan i sig håller. */
function kedjaOm(u: Underlag): void {
  u.kedja = omraknad(u.kedja, 1, GENESIS);
  u.rader = u.kedja.length;
  assert.equal(verifyChain(u.kedja).ok, true);
}

/** En stängd sko med minsta möjliga kedja. Bara en stängning med policy eller reserv har rader om stängningen. */
function sko({ policy = null, reserv = false }: { policy?: string | null; reserv?: boolean } = {}): Underlag {
  const samples = Array<number>(415).fill(0);
  const kort = replayShuffle(samples);
  const proof = openProof(SKO, SHOE_RULES, samples, 'a'.repeat(64), policy);
  const antal = reserv ? 198 : 313;
  proof.draws = kort.slice(0, antal).map((card, index) => ({ position: index + 1, kind: index ? 'deal' : 'burn', card }));
  Object.assign(proof, {
    remaining: kort.slice(antal), commandDraws: proof.draws.slice(1), closed: true, reason: reserv ? 'round-reserve' : 'cut-card',
    ...(reserv ? { reserve: { policy: SHOE_RESERVE_POLICY, boxes: 7, minimum: 219 } } : {}),
  });

  const kedja: Kedjerad[] = [];
  const skriv = (type: string, payload: unknown, parent: number | null = null, roundId: string | null = null): void => {
    const rad = { room: BORD, roundId, at: kedja.length + 1, parent, type };
    kedja.push({ seq: kedja.length + 1, ...rad, ...chainRow(kedja.at(-1)?.hash ?? GENESIS, { ...rad, payload }) });
  };
  skriv('engine.start', { shoeId: SKO, draws: proof.commandDraws });
  if (policy !== null || reserv) {
    const boxes = reserv ? 7 : 1;
    const bets = ALLA.map((box) => ({ main: box < boxes ? 500 : 0, pp: 0, tp: 0 }));
    skriv('player.ready', {});
    skriv('round.started', { triggerEvent: 2, configVersion: 1, bets, owners: bets.map((b) => (b.main ? SPELARE.ett : null)) });
    skriv('shoe.closed', {
      shoeId: SKO,
      closure: {
        proofDigest: digest(proof), reason: proof.reason, policy: SHOE_RESERVE_POLICY, boxes, nextShoeId: NASTA_SKO, nextRoundId: NASTA_RUNDA,
        triggerEvent: 2,
      },
    }, 2);
    skriv('shoe.opened', { shoeId: NASTA_SKO, policy: SHOE_RESERVE_POLICY });
    skriv('engine.start', { shoeId: NASTA_SKO, bets, draws: [], ledgerIds: ['1'] }, 2, NASTA_RUNDA);
  }
  return { vald: { shoeId: SKO, room: BORD, commitment: proof.commitment, openedAt: 1, closedAt: 2, proof }, kedja, rader: kedja.length };
}

type Referens = Extract<Skoredovisning['sparning'], { status: 'verified' }>['references'][number];
type Spelad = Underlag & { referenser: Referens[] };

/**
 * Den riktiga koordinatorn spelar tills den första skon stängs. full: 77 rundor med en box och sedan sju, så att reserven
 * stänger skon med 107 kort kvar. Annars spelas sju boxar varje gång. Klockan startar den andra rundan.
 */
async function spela(full: boolean): Promise<Spelad> {
  const bord = nyttBord({ random: full ? capacityShoeFixture().random() : deterministicRandom('j08-proof-references') });
  const { ett } = SPELARE;
  bord.kontroll.fund(ett, 100_000_000);
  await bord.anslut(ett, ALLA);
  const rad = async () => {
    const sparad = await bord.lager.read.room(BORD);
    assert.ok(sparad);
    const { shoe } = (sparad.tillstand as Bordstillstand).game;
    assert.ok(shoe);
    return { ...sparad, shoe };
  };
  const skoId = (await rad()).shoe.id;
  const referenser: Referens[] = [];
  for (let runda = 0; runda < (full ? 79 : 40) && !bord.kedjetyper().includes('shoe.closed'); runda++) {
    if (full && runda === 77) {
      const { shoe } = await rad();
      assert.deepEqual([shoe.dealt, shoe.cards.length, shoe.cutReached], [309, 107, false]);
      await bord.anslut(ett, ALLA);
    }
    for (const plats of full && runda < 77 ? [0] : ALLA) await bord.satsa(ett, plats, 500);
    if (runda === 1) {
      bord.tidigast((await bord.lage()).deadline);
      await bord.koordinator.seen(BORD, ett);
      await bord.tomKlockan();
    } else await bord.klar(ett);
    const { shoe, oppenRundaId, spelversion } = await rad();
    assert.ok(oppenRundaId, 'rundan har börjat');
    if (shoe.id === skoId) referenser.push({ roomId: BORD, shoeId: skoId, roundId: oppenRundaId, configVersion: spelversion });
    if (runda === 0) bord.kontroll.publish(BORD, { sprak: 'sv' });
    await bord.spelaKlart();
    await bord.nasta(ett);
  }
  // Den senaste versionen har ingen runda spelats med, och den får aldrig synas i beviset.
  bord.kontroll.publish(BORD);
  const vald = bord.kontroll.skor().find((s) => s.shoeId === skoId);
  assert.ok(vald && vald.closedAt !== null, 'den första skon är stängd');
  const kedja = [...bord.kontroll.audit()];
  return { vald: { ...vald, proof: vald.proof as Skobevis }, kedja, rader: kedja.length, referenser };
}
const spelade = new Map<boolean, Promise<Spelad>>();
/** Skon spelas en gång, och varje prov får en egen kopia att ändra i. */
async function speladSko(full = false): Promise<Spelad> {
  const spelad = spelade.get(full) ?? spela(full);
  spelade.set(full, spelad);
  return structuredClone(await spelad);
}

type Stycke = Spelad & { hela: Kedjerad[] };
/**
 * Den andra skon vid bordet, utskuren som läsningen gör: från tryckningen som bytte till den, till och med den betalda starten
 * ur nästa. hela är kedjan som stycket kommer ur.
 */
async function spelaAndra(): Promise<Stycke> {
  const bord = nyttBord({ random: deterministicRandom('den-andra-skon') });
  const { ett } = SPELARE;
  bord.kontroll.fund(ett, 100_000_000);
  await bord.anslut(ett, ALLA);
  const rundor: Referens[] = [];
  while (bord.kedjetyper().filter((type) => type === 'shoe.closed').length < 2) {
    assert.ok(rundor.length < 60, 'den andra skon tar aldrig slut');
    for (const plats of ALLA) await bord.satsa(ett, plats, 500);
    await bord.klar(ett);
    const sparad = await bord.lager.read.room(BORD);
    assert.ok(sparad?.oppenRundaId, 'rundan har börjat');
    const { shoe } = (sparad.tillstand as Bordstillstand).game;
    assert.ok(shoe);
    rundor.push({ roomId: BORD, shoeId: shoe.id, roundId: sparad.oppenRundaId, configVersion: sparad.spelversion });
    if (rundor.length === 1) bord.kontroll.publish(BORD, { sprak: 'sv' });
    await bord.spelaKlart();
    await bord.nasta(ett);
  }
  const [, skoId, nasta] = new Set(rundor.map((runda) => runda.shoeId));
  const vald = bord.kontroll.skor().find((s) => s.shoeId === skoId);
  assert.ok(vald && vald.closedAt !== null && nasta);
  const hela = [...bord.kontroll.audit()];
  const start = (sko: string | undefined) => hitta(hela, (rad) => rad.type === 'engine.start' && lasRad(rad).shoeId === sko);
  const kedja = hela.slice(start(skoId).parent! - 1, start(nasta).seq);
  assert.ok(kedja[0]!.seq > 1 && kedja.length < hela.length, 'stycket ligger mitt i kedjan');
  return {
    vald: { ...vald, proof: vald.proof as Skobevis }, kedja, rader: kedja.length, hela, referenser: rundor.filter((runda) => runda.shoeId === skoId),
  };
}
let andraSkon: Promise<Stycke> | undefined;
const stycket = async (): Promise<Stycke> => structuredClone(await (andraSkon ??= spelaAndra()));

test('en stängd sko stämmer med kedjan, och beviset lämnas ut som det sparades', () => {
  const u = sko();
  const svar = prova(u);
  assert.equal(svar.status, 'verified');
  assert.equal(JSON.stringify(svar.proof), JSON.stringify(u.vald.proof));
  assert.deepEqual(Object.keys(svar).sort(), ['commitment', 'oppnad', 'proof', 'skoId', 'sparning', 'stangd', 'status']);
  assert.deepEqual([svar.skoId, svar.commitment, svar.oppnad, svar.stangd], [SKO, u.vald.commitment, 1, 2]);
});

test('version 1 och 2 går att pröva med både skärkort och reserv, och en förfalskad orsak faller', () => {
  for (const policy of [null, SHOE_RESERVE_POLICY]) {
    for (const reserv of [false, true]) {
      const u = sko({ policy, reserv });
      const svar = prova(u);
      assert.equal(svar.status, 'verified');
      assert.equal(JSON.stringify(svar.proof), JSON.stringify(u.vald.proof));
      if (!reserv) continue;
      u.vald.proof.reason = 'cut-card';
      const falsk = prova(u);
      assert.equal(falsk.status, 'failed');
      assert.equal('proof' in falsk, false, 'beviset finns bara när det stämmer');
    }
  }
});

test('en öppen sko visar bara sitt åtagande, också om raden bär ett bevis', () => {
  const u = sko();
  u.vald.closedAt = null;
  assert.deepEqual(prova(u), {
    status: 'open', skoId: SKO, commitment: u.vald.commitment, oppnad: 1, stangd: null, sparning: { status: 'unavailable', reason: 'shoe_open' },
  });
});

test('en ändrad kedja eller ett ändrat bevis faller, och en avkortad kedja är ofullständig', () => {
  const fall: [Skoredovisning['status'], (u: Underlag) => void][] = [
    ['failed', (u) => { u.kedja[0]!.hash = 'b'.repeat(64); }],
    ['failed', (u) => { u.kedja[0]!.payload = '{'; }],
    ['incomplete', (u) => { u.rader = 10_001; }],
    ['failed', (u) => { u.kedja[0]!.seq = 2; }],
    ['failed', (u) => { u.vald.proof.commandDraws = []; }],
    // Beviset håller i sig självt, men kedjan delade ut ett kort färre.
    ['failed', (u) => { andra(u.kedja[0]!, (v) => { v.draws.pop(); }); kedjaOm(u); }],
    // Hela beviset hör till en annan sko, med den skons åtagande.
    ['failed', (u) => { u.vald.shoeId = id(9); andra(u.kedja[0]!, (v) => { v.shoeId = id(9); }); kedjaOm(u); }],
    ['failed', (u) => { u.rader = 10_001; u.vald.proof.shoeId = id(9); }],
    ['failed', (u) => { u.vald.commitment = 'b'.repeat(64); }],
  ];
  for (const [status, gor] of fall) {
    const u = sko();
    gor(u);
    const svar = prova(u);
    assert.equal(svar.status, status, gor.toString());
    assert.equal('proof' in svar, false);
  }
  const utanBorjan = sko();
  utanBorjan.kedja[0]!.seq = 2;
  assert.deepEqual(prova(utanBorjan).sparning, { status: 'failed', reason: 'audit_invalid' });
});

test('ett annat bords sko nekas, liksom ett underlag utan vald sko eller med fel antal', () => {
  const u = sko();
  const annan = { ...u.vald, room: ANNAT_BORD };
  const hel = { skor: [u.vald], vald: u.vald, kedja: u.kedja, rader: u.rader };
  for (const trasigt of [
    { ...hel, vald: annan }, { ...hel, skor: [u.vald, annan] }, { ...hel, vald: null }, { ...hel, rader: 0 },
    { ...hel, vald: { ...u.vald, commitment: 'kort' } },
  ]) assert.throws(() => provaSkobevis(trasigt, BORD), TypeError);
  assert.equal(provaSkobevis(hel, BORD).status, 'verified');
});

test('en reserv på 107 kort binds till den betalda starten med sju boxar, aldrig till det som beviset säger om sig självt', async () => {
  const original = await speladSko(true);
  const svar = prova(original);
  assert.equal(original.vald.proof.remaining?.length, 107);
  assert.deepEqual([svar.status, svar.sparning.status], ['verified', 'verified']);
  assert.equal(verifyShoe(original.vald.proof, original.vald.commitment).status, 'incomplete');

  for (const gor of [
    (p: Skobevis) => { p.reserve!.boxes = 6; p.reserve!.minimum = 202; },
    (p: Skobevis) => { p.reserve!.minimum = 202; },
    (p: Skobevis) => { p.reserve!.policy = 'unknown'; },
    (p: Skobevis) => { p.reason = 'cut-card'; },
  ]) {
    const u = await speladSko(true);
    gor(u.vald.proof);
    const falsk = prova(u);
    assert.deepEqual([falsk.status, falsk.sparning], ['failed', { status: 'failed', reason: 'proof_unverified' }]);
  }

  // Också när raden om stängningen ändras likadant säger engine.start och round.started att sju boxar betalades.
  const u = await speladSko(true);
  Object.assign(u.vald.proof.reserve!, { boxes: 6, minimum: 202 });
  andra(forsta(u, 'shoe.closed'), (v) => { v.closure.boxes = 6; v.closure.proofDigest = digest(u.vald.proof); });
  kedjaOm(u);
  assert.equal(prova(u).status, 'failed');
});

test('saknas en rad om stängningen är beviset ofullständigt, och en rad som säger emot fäller det', () => {
  const stangd = (u: Underlag) => forsta(u, 'shoe.closed');
  const start = (u: Underlag) => hitta(u.kedja, (rad) => rad.type === 'engine.start' && rad.roundId === NASTA_RUNDA);
  const fall: [Stangningsbevis['status'], (u: Underlag) => void][] = [
    ['incomplete', (u) => andra(stangd(u), (v) => { delete v.closure; })],
    ['incomplete', (u) => { start(u).type = 'historical.start'; }],
    ['failed', (u) => { start(u).type = 'engine.hit'; }],
    ['failed', (u) => { start(u).room = ANNAT_BORD; }],
    ['failed', (u) => andra(start(u), (v) => { v.shoeId = id(9); })],
    ['failed', (u) => { start(u).parent = 3; }],
    ['failed', (u) => andra(start(u), (v) => { v.ledgerIds = []; })],
    ['failed', (u) => andra(start(u), (v) => { v.bets[6].main = 0; })],
    ['failed', (u) => andra(start(u), (v) => { v.bets[0].main = 1000; })],
    ['failed', (u) => andra(stangd(u), (v) => { v.closure.policy = 'unknown'; })],
  ];
  for (const [status, gor] of fall) {
    const u = sko({ policy: SHOE_RESERVE_POLICY, reserv: true });
    gor(u);
    kedjaOm(u);
    const svar = prova(u);
    assert.equal(svar.status, status, gor.toString());
    assert.deepEqual(svar.sparning, status === 'incomplete'
      ? { status: 'unavailable', reason: 'closing_binding_missing' } : { status: 'failed', reason: 'proof_unverified' });
  }

  // En senare start ur den nya skon varken ersätter den bundna starten eller stör den.
  const senare = sko({ policy: SHOE_RESERVE_POLICY, reserv: true });
  senare.kedja.push({ ...start(senare), roundId: id(4) });
  kedjaOm(senare);
  assert.equal(prova(senare).status, 'verified');

  // Raden om stängningen går inte att förbigå genom att beviset görs om till version 1 med ett nytt åtagande.
  const nedgraderad = sko({ policy: SHOE_RESERVE_POLICY });
  const { proof } = nedgraderad.vald;
  proof.version = 1;
  delete proof.policy;
  proof.commitment = openProof(proof.shoeId, proof.rules, proof.samples, proof.nonce).commitment;
  nedgraderad.vald.commitment = proof.commitment;
  assert.equal(prova(nedgraderad).status, 'failed');
  start(nedgraderad).type = 'historical.start';
  kedjaOm(nedgraderad);
  assert.equal(prova(nedgraderad).status, 'incomplete');

  // Skon kan bara stängas en gång, också i en kedja från tiden före raden om stängningen.
  const dubbel = sko();
  for (let gang = 0; gang < 2; gang++) dubbel.kedja.push({ ...dubbel.kedja[0]!, type: 'shoe.closed', payload: JSON.stringify({ shoeId: SKO }) });
  kedjaOm(dubbel);
  assert.equal(prova(dubbel).status, 'failed');
});

test('stängningen läses ur kedjan: avtrycket, orsaken och antalet betalda boxar', () => {
  const u = sko({ policy: SHOE_RESERVE_POLICY, reserv: true });
  const las = (complete = true) => shoeClosingEvidence(u.kedja, BORD, SKO, { complete });
  assert.deepEqual(las(), {
    status: 'verified', proofDigest: digest(u.vald.proof), reason: 'round-reserve', policy: SHOE_RESERVE_POLICY, boxes: 7,
  });
  assert.deepEqual(las(false), { status: 'incomplete' });
  assert.deepEqual(shoeClosingEvidence(u.kedja, ANNAT_BORD, SKO, { complete: true }), { status: 'failed' });
  assert.deepEqual(shoeClosingEvidence(u.kedja, BORD, id(9), { complete: true }), { status: 'incomplete' });
  // En okänd regel godtas inte ens när hela kedjan är överens om den.
  andra(forsta(u, 'shoe.closed'), (v) => { v.closure.policy = 'unknown'; });
  andra(forsta(u, 'shoe.opened'), (v) => { v.policy = 'unknown'; });
  kedjaOm(u);
  assert.deepEqual(las(), { status: 'failed' });
});

test('varje runda ur skon binds till sin egen frysta version, aldrig till den aktuella', async () => {
  const { referenser, ...u } = await speladSko();
  const svar = prova(u);
  assert.equal(svar.status, 'verified');
  assert.deepEqual(svar.sparning, { status: 'verified', references: referenser });
  assert.deepEqual([...new Set(referenser.map((r) => r.configVersion))], [1, 2]);
  // round.started skrivs innan rundan har ett id, och den andra rundan startades av klockan.
  assert.ok(u.kedja.some((rad) => rad.type === 'round.started' && rad.roundId === null));
  assert.ok(u.kedja.some((rad) => rad.type === 'engine.start' && u.kedja[rad.parent! - 1]?.type === 'table.tick'));
});

test('ett bevis stämmer också när det inte går att säga vilken version rundorna spelades med', async () => {
  const gammal = prova(sko());
  assert.equal(gammal.status, 'verified');
  assert.deepEqual(gammal.sparning, { status: 'unavailable', reason: 'round_binding_missing' });

  const u = await speladSko();
  andra(forsta(u, 'round.started'), (v) => { delete v.configVersion; });
  kedjaOm(u);
  const svar = prova(u);
  assert.equal(svar.status, 'verified');
  assert.deepEqual(svar.sparning, { status: 'unavailable', reason: 'round_binding_missing' });
});

test('en hel kedja gör aldrig en runda från ett annat bord, en tvetydig eller en omöjlig bindning giltig', async () => {
  const start = (u: Underlag) => forsta(u, 'engine.start');
  const version = (varde: unknown) => (u: Underlag) => andra(forsta(u, 'round.started'), (v) => { v.configVersion = varde; });
  for (const gor of [
    (u: Underlag) => { u.kedja[start(u).parent! - 1]!.room = ANNAT_BORD; },
    (u: Underlag) => { u.kedja[start(u).parent! - 1]!.type = 'player.bet'; },
    // Versionen är ett positivt heltal.
    version('../forged'), version('1'), version(0), version(-1), version(1.5),
    (u: Underlag) => Object.assign(forsta(u, 'presentation.plan'), { type: 'round.started', roundId: null, payload: forsta(u, 'round.started').payload }),
    (u: Underlag) => { start(u).parent = start(u).seq + 1; },
    (u: Underlag) => {
      const { roundId } = start(u);
      hitta(u.kedja, (rad) => rad.type.startsWith('engine.') && rad.type !== 'engine.start' && rad.roundId !== roundId && lasRad(rad).draws?.length > 0).roundId = roundId;
    },
    (u: Underlag) => andra(start(u), (v) => { v.cause.eventId++; }),
    // Raden som utlöste ett senare kort i rundan ligger vid ett annat bord.
    (u: Underlag) => { u.kedja[hitta(u.kedja, (rad) => rad.type === 'engine.act' && lasRad(rad).draws?.length > 0).parent! - 1]!.room = ANNAT_BORD; },
  ]) {
    const u = await speladSko();
    gor(u);
    kedjaOm(u);
    const svar = prova(u);
    assert.equal(svar.status, 'verified');
    assert.deepEqual(svar.sparning, { status: 'failed', reason: 'round_binding_invalid' }, gor.toString());
  }
});

test('saknas rundans start lånas den aldrig från ett annat bord eller en senare rad', async () => {
  for (const gor of [
    (rad: Kedjerad) => { rad.type = 'historical.start'; },
    (rad: Kedjerad) => { rad.room = ANNAT_BORD; },
  ]) {
    const u = await speladSko();
    gor(forsta(u, 'round.started'));
    kedjaOm(u);
    assert.deepEqual(prova(u).sparning, { status: 'unavailable', reason: 'round_binding_missing' });
  }
});

test('ett ofullständigt eller fällt bevis lämnar aldrig ut rundorna, och en öppen sko nämner ingen runda', async () => {
  const fall: [Skoredovisning['sparning'], (u: Underlag) => void][] = [
    [{ status: 'unavailable', reason: 'audit_incomplete' }, (u) => { u.rader++; }],
    [{ status: 'failed', reason: 'audit_invalid' }, (u) => { u.kedja[0]!.hash = 'b'.repeat(64); }],
    [{ status: 'failed', reason: 'proof_unverified' }, (u) => { u.vald.proof.commandDraws = []; }],
  ];
  for (const [sparning, gor] of fall) {
    const u = await speladSko();
    gor(u);
    assert.deepEqual(prova(u).sparning, sparning);
  }
  const oppen = await speladSko();
  oppen.vald.closedAt = null;
  const text = JSON.stringify(prova(oppen));
  for (const ord of ['roundId', 'configVersion', 'nonce', 'samples', 'commandDraws', 'remaining']) assert.equal(text.includes(ord), false, ord);
});

test('andra bords rader i den gemensamma kedjan stör inte och följer aldrig med ut', async () => {
  const { referenser, ...u } = await speladSko();
  const egen = u.kedja.length;
  // Ett annat bord skriver sina rader efter de här. Samma sko och samma utlösare får ändå aldrig blandas ihop.
  for (const type of ['round.started', 'engine.start']) u.kedja.push({ ...forsta(u, type), room: ANNAT_BORD, roundId: id(7) });
  kedjaOm(u);
  assert.equal(u.kedja.length, egen + 2);
  const svar = prova(u);
  assert.equal(svar.status, 'verified');
  assert.deepEqual(svar.sparning, { status: 'verified', references: referenser });
  for (const hemligt of [ANNAT_BORD, id(7)]) assert.equal(JSON.stringify(svar).includes(hemligt), false);
});

// Stycket av kedjan där skon levde ---------------------------------------------------------------------------------

test('en senare sko stämmer mot bara sitt eget stycke av kedjan, med alla rundor och samma svar som mot hela', async () => {
  const { referenser, hela, ...u } = await stycket();
  const svar = prova(u);
  assert.equal(svar.status, 'verified');
  assert.ok(referenser.length > 2);
  assert.deepEqual(svar.sparning, { status: 'verified', references: referenser });
  assert.equal(JSON.stringify(svar.proof), JSON.stringify(u.vald.proof));
  assert.deepEqual(svar, prova({ ...u, kedja: hela, rader: hela.length }));
});

test('en rad som är ändrad, struken eller omkastad i stycket fäller skon, också när antalet säger att inget saknas', async () => {
  const mitten = (u: Underlag) => Math.floor(u.kedja.length / 2);
  for (const gor of [
    (u: Underlag) => andra(u.kedja[mitten(u)]!, (v) => { v.ny = 1; }),
    (u: Underlag) => { u.kedja[mitten(u)]!.parent = u.kedja[0]!.seq; },
    (u: Underlag) => { u.kedja[0]!.at++; },
    (u: Underlag) => { u.kedja[0]!.previousHash = 'b'.repeat(64); },
    (u: Underlag) => { u.kedja.at(-1)!.hash = 'b'.repeat(64); },
    (u: Underlag) => { u.kedja.splice(mitten(u), 1); },
    (u: Underlag) => { u.kedja.splice(mitten(u), 1); u.rader = u.kedja.length; },
    (u: Underlag) => { u.kedja.splice(mitten(u), 2, u.kedja[mitten(u) + 1]!, u.kedja[mitten(u)]!); },
  ]) {
    const u = await stycket();
    gor(u);
    const svar = prova(u);
    assert.deepEqual([svar.status, svar.sparning, 'proof' in svar], ['failed', { status: 'failed', reason: 'audit_invalid' }, false], gor.toString());
  }
});

test('ett stycke som inte bär skons hela liv är ofullständigt, aldrig verified, fast raderna i det är obrutna', async () => {
  const plats = (u: Underlag, type: string) => u.kedja.findIndex((rad) => rad.type === type && lasRad(rad).shoeId === u.vald.shoeId);
  const skar = (u: Underlag, fran: number, till?: number) => { u.kedja = u.kedja.slice(fran, till); u.rader = u.kedja.length; };
  const fall: [string, (u: Underlag) => void][] = [
    ['utan shoe.opened', (u) => {
      u.kedja[plats(u, 'shoe.opened')]!.type = 'historical.opened';
      u.kedja = omraknad(u.kedja, u.kedja[0]!.seq, u.kedja[0]!.previousHash);
    }],
    ['utan shoe.closed', (u) => skar(u, 0, plats(u, 'shoe.closed'))],
    ['med orsaken till första starten före stycket', (u) => skar(u, 1)],
    ['avkortat av taket', (u) => { u.kedja = u.kedja.slice(0, -1); }],
    ['med för få rader', (u) => { u.rader++; }],
    ['utan en enda rad', (u) => skar(u, 0, 0)],
  ];
  for (const [namn, gor] of fall) {
    const u = await stycket();
    gor(u);
    const svar = prova(u);
    assert.deepEqual([svar.status, svar.sparning, 'proof' in svar], ['incomplete', { status: 'unavailable', reason: 'audit_incomplete' }, false], namn);
  }
});

test('bara kedjans rad 1 börjar från genesis', async () => {
  const forst = sko();
  forst.kedja = omraknad(forst.kedja, 1, 'b'.repeat(64));
  assert.deepEqual([prova(forst).status, prova(forst).sparning], ['failed', { status: 'failed', reason: 'audit_invalid' }]);
  const senare = await stycket();
  senare.kedja = omraknad(senare.kedja, senare.kedja[0]!.seq, GENESIS);
  assert.deepEqual([prova(senare).status, prova(senare).sparning], ['failed', { status: 'failed', reason: 'audit_invalid' }]);
});
