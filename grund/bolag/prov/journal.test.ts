// Journalen: vad som får skrivas, vem som får läsa och att en sida aldrig visar ett annat bolags rader.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { type Aktor, type Journalrad, lasOmAktor, type ScoutAktor } from '@scout/grund-konton';
import { ID } from '@scout/prov-fixtur';
import { andraBolag, lasBolagEnsam } from '../bolag.ts';
import { JOURNALHANDLINGAR, skrivJournal } from '../journal.ts';
import { lasJournal } from '../journallasning.ts';
import { bjudIn, bytMedlemsroll, sattMedlemslage } from '../team.ts';
import type { Handling, Journalpost } from '../typer.ts';
import { journalen, laser, skriver, type Varld, varld } from './hjalp.ts';

const { a: A, b: B } = ID.bolag;
const { aAdmin, aLasare, scout: SCOUT } = ID.konton;
type Urval = Parameters<typeof lasJournal>[2];
type Mer = Partial<Omit<Journalrad, 'aktor'>>;

const rad = (aktor: Journalrad['aktor'], mer: Mer = {}): Journalrad => ({
  operatorId: A, aktor, handling: 'game.paused', slag: 'game', id: ID.spel.oppet, fore: 1, efter: 2, detalj: {},
  requestId: randomUUID(), ...mer,
});
/** Skriver raderna i en transaktion där aktören är omläst. */
const skriv = (pool: Databaspool, aktor: Aktor, rader: readonly Mer[]): Promise<void> =>
  transaktion(pool, async (tx) => {
    await lasOmAktor(tx, aktor);
    for (const mer of rader) await skrivJournal(tx, rad(aktor, mer));
  });
const las = (v: Varld, aktor: Aktor, u: Partial<Urval> = {}) =>
  laser(v, (tx) => lasJournal(tx, aktor, { operatorId: A, urval: 'allt', ...u }));
const AVTRYCK = '0f'.repeat(32);
/** Orden med ett krav: person.erased och de från etapp 6. Radens slag och alla deras fält, skrivna för hand: ett ord eller ett fält som ändras i listan fäller provet. */
const NYA: readonly (readonly [Handling, string, Readonly<Record<string, unknown>>])[] = [
  ['person.erased', 'person', { jobbId: ID.spel.pausat }],
  ['scene.released', 'scene', { dealerId: ID.spel.pausat, version: 3, antal: 2 }],
  ['game.followed', 'game', { sceneId: ID.spel.pausat, sceneVersion: 3, version: 4 }],
  ['clip.withdrawn', 'clip', { dealerId: ID.spel.pausat, version: 1 }],
  ['clip.removed', 'clip', { dealerId: [ID.spel.pausat, ID.spel.bOppet], version: [1, 2] }],
  ['person.created', 'person', {}],
  ['person.consented', 'person', { samtyckeId: ID.spel.pausat }],
  ['person.withdrawn', 'person', { samtyckeId: ID.spel.pausat }],
  ['person.erasure_started', 'person', { jobbId: ID.spel.pausat }],
  ['dealer.received', 'dealer', { personId: null, jobbId: null, filId: ID.spel.pausat, avtryck: AVTRYCK, filslag: 'docka', version: 1 }],
  ['dealer.approved', 'dealer', { avtryck: AVTRYCK, version: 1 }],
  ['purchase.approved', 'purchase', { dealerId: ID.spel.pausat, personId: ID.spel.bOppet, jobbId: ID.spel.pausat, krediter: 12.5 }],
  ['dealer.person_denied', 'dealer', { filId: ID.spel.pausat, avtryck: AVTRYCK, filslag: ['film', 'bild'] }],
  ['dealer.person_linked', 'dealer', { personId: ID.spel.pausat }],
  ['dealer.retired', 'dealer', {}],
  ['dealer.removed', 'dealer', { antal: 0 }],
  ['take.removed', 'take', { dealerId: ID.spel.pausat, version: 2 }],
  ['dealer.created', 'dealer', {}],
  ['purchase.resolution_started', 'purchase', { dealerId: ID.spel.pausat, personId: ID.spel.bOppet, jobbId: ID.spel.pausat }],
];
/** En rad som går in: bara game.followed bär ett bolag. */
const ny = ([handling, slag, detalj]: (typeof NYA)[number], mer: Mer = {}): Mer =>
  ({ handling, slag, detalj, operatorId: handling === 'game.followed' ? A : null, ...mer });
const giltig = (handling: Handling): Mer => {
  const en = NYA.find(([namn]) => namn === handling);
  return en ? ny(en) : { handling };
};
const nr = (rader: readonly Journalpost[]): number[] => rader.map((post) => post.nr);

/** Läser sida efter sida tills sidmärket tar slut. */
async function allaSidor(v: Varld, aktor: Aktor, u: Partial<Urval>): Promise<Journalpost[]> {
  const alla: Journalpost[] = [];
  let fore: number | undefined;
  do {
    const { rader, nasta } = await las(v, aktor, { ...u, ...(fore === undefined ? {} : { fore }) });
    alla.push(...rader);
    fore = nasta ?? undefined;
    assert.ok(alla.length <= 100, 'sidmärket tar aldrig slut');
  } while (fore !== undefined);
  return alla;
}

// Skrivningen ----------------------------------------------------------------------------------------------------

test('listan är sluten: databasen tar emot varje handling i den, och en okänd kastar', async (t) => {
  const v = await varld(t);
  const { aktor } = await v.aktor('scout');
  assert.equal(new Set(JOURNALHANDLINGAR).size, 49);
  assert.equal(Object.isFrozen(JOURNALHANDLINGAR), true);
  await skriv(v.webb, aktor, JOURNALHANDLINGAR.map(giltig));
  assert.deepEqual((await journalen(v)).map(({ action }) => action), [...JOURNALHANDLINGAR]);
  for (const handling of ['', 'member', 'member.Added', 'package.publish', 'toString', '__proto__', 'wallet.credit']) {
    await assert.rejects(skriv(v.webb, aktor, [{ handling }]), { name: 'BolagsFel', kod: 'lagring' }, handling);
  }
  assert.equal((await journalen(v)).length, JOURNALHANDLINGAR.length);
});

// operator-audit:65
test('aktören kommer ur sessionen: id:t är kontots, av går inte att skriva över och begärans-id följer med', async (t) => {
  const v = await varld(t);
  const requestId = randomUUID();
  const falskt = { av: { slag: 'scout', roll: 'admin' }, slag: 'invite' };
  for (const [vem, vy] of [['scout', 'utvecklare'], ['aAdmin', undefined]] as const) {
    await skriv(v.webb, (await v.aktor(vem, vy)).aktor, [{ detalj: falskt, requestId }, { requestId }]);
  }
  const lank = { slag: 'lank', kontoId: aLasare, begaran: requestId } as const;
  await skriver(v, (tx) => skrivJournal(tx, rad(lank, { handling: 'member.activated', detalj: falskt, requestId })));

  const iScout = { slag: 'scout', roll: 'admin', vy: 'utvecklare' };
  const rader = await journalen(v);
  assert.deepEqual(rader.map(({ actor_id, detail }) => [actor_id, detail]), [
    [SCOUT, { slag: 'invite', av: iScout }], [SCOUT, { av: iScout }],
    [aAdmin, { slag: 'invite', av: { slag: 'operator' } }], [aAdmin, { av: { slag: 'operator' } }],
    [aLasare, { slag: 'invite', av: { slag: 'lank' } }],
  ]);
  assert.ok(rader.every((post) => post.request_id === requestId));
  assert.doesNotMatch(JSON.stringify(rader), /scout-admin|a-admin|Administratör|digest|session/);
});

test('en aktör som inte är omläst, en länk med en annan handling och ett trasigt begärans-id kastar', async (t) => {
  const v = await varld(t);
  const { aktor } = await v.aktor('scout');
  const lagring = { kod: 'lagring' };
  await assert.rejects(skriver(v, (tx) => skrivJournal(tx, rad(aktor))), lagring, 'aldrig omläst här');
  await skriv(v.webb, aktor, []);
  await assert.rejects(skriver(v, (tx) => skrivJournal(tx, rad(aktor))), lagring, 'omläst i en annan transaktion');
  await assert.rejects(
    skriver(v, async (tx) => { await lasOmAktor(tx, aktor); await skrivJournal(tx, rad({ ...aktor } as Aktor)); }), lagring, 'en kopia',
  );
  for (const handling of JOURNALHANDLINGAR.filter((en) => en !== 'member.activated')) {
    const lank = { slag: 'lank', kontoId: aLasare, begaran: randomUUID() } as const;
    await assert.rejects(skriver(v, (tx) => skrivJournal(tx, rad(lank, giltig(handling)))), lagring, handling);
  }
  for (const requestId of ['', 'kaka', `${randomUUID()}x`]) await assert.rejects(skriv(v.webb, aktor, [{ requestId }]), lagring, requestId);
  // Detaljerna är ren JSON. En funktion hade annars kunnat byta ut allt, också av.
  await assert.rejects(skriv(v.webb, aktor, [{ detalj: { toJSON: () => ({}) } }]), { kod: 'ogiltig_data' });
  assert.deepEqual(await journalen(v), []);
});

test('de nya orden tar sina fält med id:n, avtryck, tal och kända koder, oförändrade', async (t) => {
  const v = await varld(t);
  const { aktor } = await v.aktor('scout');
  assert.deepEqual(JOURNALHANDLINGAR.slice(30), NYA.map(([handling]) => handling));
  await skriv(v.webb, aktor, NYA.flatMap((en) => [ny(en), ny(en, { id: AVTRYCK, detalj: {} })]));
  const av = { slag: 'scout', roll: 'admin', vy: 'chef' };
  assert.deepEqual(
    (await journalen(v)).map(({ action, subject_id, detail }) => [action, subject_id, detail]),
    NYA.flatMap(([handling, , detalj]) => [[handling, ID.spel.oppet, { ...detalj, av }], [handling, AVTRYCK, { av }]]),
  );
});

test('ett namn eller annan text i en rad med de nya orden kastar, var det än står, och inget skrivs', async (t) => {
  const v = await varld(t);
  const { aktor } = await v.aktor('scout');
  const lagring = { name: 'BolagsFel', kod: 'lagring' };
  // Ett namn kan se ut som en kod eller en slug. Därför räcker det inte att pröva tecknen.
  const text = ['person', 'person-ett', 'person.mellan.ett', 'person_ett', 'Person Ett', 'person@bolag.example', '', 'docka ', 'toString', `${AVTRYCK}0`, `${ID.spel.oppet}x`];
  const varden: unknown[] = [
    ...text, ...text.map((en) => [null, en]), ['person', 'ett'], {}, { namn: 'person' }, [{ namn: 'person' }], [[null]], new Date(0),
    true, Number.NaN, Number.POSITIVE_INFINITY, undefined, 1n, () => 'person',
  ];
  const mottagen = NYA.find(([handling]) => handling === 'dealer.received')!;
  const fel: Mer[] = ['filId', 'version', 'filslag'].flatMap((falt) => varden.map((varde) => ({ detalj: { [falt]: varde } })));
  // Rätt slags värde i fel sorts fält: ett tal är inget id, och ett id är inget tal.
  fel.push({ detalj: { filId: 1 } }, { detalj: { version: AVTRYCK } }, { detalj: { filslag: 1 } });
  for (const [plats, mer] of fel.entries()) {
    await assert.rejects(skriv(v.webb, aktor, [ny(mottagen, mer)]), lagring, `rad ${plats}`);
  }
  for (const en of NYA) {
    // Fältets namn är också text. antal, krediter och sceneId finns, men aldrig alla tre för samma ord.
    const detaljer: object[] = [
      { personEtt: 1 }, { slug: 'person-ett' }, { kod: 'person.ett' }, { namn: ['person', 'ett'] }, { toString: 1 }, { av: 'person' }, ['person'],
      { antal: 1, krediter: 1, sceneId: AVTRYCK },
    ];
    for (const detalj of detaljer) await assert.rejects(skriv(v.webb, aktor, [ny(en, { detalj })]), lagring, `${en[0]} ${JSON.stringify(detalj)}`);
    for (const id of ['person', 'person-ett', 'Person Ett', '', AVTRYCK.slice(1), `${ID.spel.oppet} `]) {
      await assert.rejects(skriv(v.webb, aktor, [ny(en, { id })]), lagring, `${en[0]} ${id}`);
    }
    for (const slag of ['person-ett', 'Person Ett', '', 'member', en[0]]) {
      await assert.rejects(skriv(v.webb, aktor, [ny(en, { slag })]), lagring, `${en[0]} ${slag}`);
    }
  }
  assert.deepEqual(await journalen(v), []);

  // Samma ord går in utan texten. De gamla orden är som förut: ett nytt namn på ett spel ska stå där.
  const namnbyte = { namn: 'Spel Ett', fran: { namn: 'Spelet' } };
  await skriv(v.webb, aktor, [giltig('person.created'), { handling: 'game.renamed', id: 'spel-ett', detalj: namnbyte }]);
  const av = { slag: 'scout', roll: 'admin', vy: 'chef' };
  assert.deepEqual(
    (await journalen(v)).map(({ subject_id, detail }) => [subject_id, detail]), [[ID.spel.oppet, { av }], ['spel-ett', { ...namnbyte, av }]],
  );
});

test('av de nya orden bär bara game.followed ett bolag: de andra kastar med ett bolags id, och den kastar utan', async (t) => {
  const v = await varld(t);
  const { aktor } = await v.aktor('scout');
  const lagring = { name: 'BolagsFel', kod: 'lagring' };
  for (const en of NYA) {
    const fel = en[0] === 'game.followed' ? [null] : [A, B, ID.bolag.scout];
    for (const operatorId of fel) await assert.rejects(skriv(v.webb, aktor, [ny(en, { operatorId })]), lagring, `${en[0]} ${operatorId}`);
  }
  assert.deepEqual(await journalen(v), []);
  await skriv(v.webb, aktor, NYA.map((en) => ny(en)));
  assert.deepEqual((await journalen(v)).filter((post) => post.operator_id !== null).map(({ action }) => action), ['game.followed']);
});

test('studio får skriva men inte läsa, och ingen får ändra eller ta bort en rad', async (t) => {
  const v = await varld(t);
  const { aktor } = await v.aktor('scout', 'utvecklare');
  const studio = v.som('studio');
  await skriv(studio, aktor, [{ handling: 'game.published' }, giltig('dealer.received')]);
  assert.deepEqual(
    (await journalen(v)).map(({ action, actor_id }) => [action, actor_id]), [['game.published', SCOUT], ['dealer.received', SCOUT]],
  );
  await assert.rejects(studio.query('SELECT id FROM identity.journal'), { code: '42501' });
  await assert.rejects(studio.query("SELECT detail FROM identity.journal WHERE action = 'dealer.received'"), { code: '42501' });
  for (const roll of ['webb', 'studio', 'spelserver'] as const) {
    for (const sql of ["UPDATE identity.journal SET action = 'game.paused'", 'DELETE FROM identity.journal', 'TRUNCATE identity.journal']) {
      await assert.rejects(v.som(roll).query(sql), { code: '42501' }, `${roll}: ${sql}`);
    }
  }
  // Inte ens den som äger tabellen.
  await assert.rejects(v.admin.query('DELETE FROM identity.journal'), { constraint: 'append_only' });
});

// operator-audit:15
test('varje ändring ger exakt en rad, med sina revisioner och utan hela e-postadressen', async (t) => {
  const v = await varld(t);
  const aktor = (await v.aktor('scout')).aktor as ScoutAktor;
  const epost = 'ny.person@bolag.example';
  const medlem = { operatorId: A, kontoId: aLasare };
  const steg: readonly [Handling, number | null, number | null, (tx: Tx, requestId: string) => Promise<unknown>][] = [
    ['operator.updated', 1, 2, (tx, requestId) => andraBolag(tx, aktor, { operatorId: A, namn: 'Nytt namn', expectedRevision: 1, requestId })],
    ['member.invited', null, 1, (tx, requestId) => bjudIn(tx, aktor, { operatorId: A, epost, roll: 'member', requestId })],
    ['member.role', 1, 2, (tx, requestId) => bytMedlemsroll(tx, aktor, { ...medlem, roll: 'admin', expectedRevision: 1, requestId })],
    ['member.suspended', 2, 3, (tx, requestId) => sattMedlemslage(tx, aktor, { ...medlem, lage: 'suspended', expectedRevision: 2, requestId })],
    ['member.reactivated', 3, 4, (tx, requestId) => sattMedlemslage(tx, aktor, { ...medlem, lage: 'active', expectedRevision: 3, requestId })],
  ];
  const ids: string[] = [];
  for (const [handling, fore, efter, gor] of steg) {
    const requestId = randomUUID();
    ids.push(requestId);
    await skriver(v, (tx) => gor(tx, requestId));
    const rader = await journalen(v);
    assert.equal(rader.length, ids.length, handling);
    const sist = rader.at(-1)!;
    assert.deepEqual([sist.action, sist.revision_before, sist.revision_after], [handling, fore, efter]);
    assert.deepEqual([sist.actor_id, sist.operator_id, sist.request_id], [SCOUT, A, requestId]);
  }
  const text = JSON.stringify(await journalen(v));
  assert.ok(text.includes('n***@bolag.example'));
  for (const hemligt of [epost, 'ny.person', 'digest', 'password', 'cookie']) assert.equal(text.includes(hemligt), false, hemligt);
});

// Läsningen ------------------------------------------------------------------------------------------------------

/** Rader i tur och ordning för bolag A, bolag B och Scout själv, två varv, med en publicering per bolag och varv. */
async function blandat(v: Varld, scout: Aktor): Promise<void> {
  const varv = [A, B, null].flatMap((operatorId): Mer[] => [
    { operatorId, handling: 'game.published', slag: 'game', detalj: { version: 2, scen: 'hemlig scen' } },
    { operatorId, handling: 'game.paused', detalj: { spel: `spel i ${operatorId}` } },
  ]);
  await skriv(v.webb, scout, [...varv, ...varv]);
}

test('bolag A ser aldrig en rad från bolag B eller Scout, inte heller med ett annat sidmärke', async (t) => {
  const v = await varld(t);
  const { aktor: scout } = await v.aktor('scout');
  const personer = { [A]: (await v.aktor('aAdmin')).aktor, [B]: (await v.aktor('bAdmin')).aktor };
  await blandat(v, scout);
  const alla = await journalen(v);
  for (const [operatorId, aktor] of Object.entries(personer)) {
    const egna = alla.filter((post) => post.operator_id === operatorId).map(({ id }) => id as number).reverse();
    assert.equal(egna.length, 4);
    assert.deepEqual(nr(await allaSidor(v, aktor, { operatorId, antal: 1 })), egna);
    // Varje möjligt sidmärke, också de som är en annans rad.
    for (let fore = 1; fore <= alla.length + 1; fore += 1) {
      const { rader, nasta } = await las(v, aktor, { operatorId, fore });
      assert.deepEqual(nr(rader), egna.filter((en) => en < fore), String(fore));
      assert.ok(rader.every((post) => post.operatorId === operatorId));
      assert.equal(nasta, null);
    }
  }
  // Scout ser allt med null, och ett bolag i taget annars.
  assert.deepEqual(nr(await allaSidor(v, scout, { operatorId: null, antal: 5 })), alla.map(({ id }) => id as number).reverse());
  assert.equal((await las(v, scout, { operatorId: B })).rader.length, 4);
  for (const operatorId of [B, '00000000-0000-4000-8000-0000000000ff', 'bolag-b']) {
    for (const urval of ['allt', 'publiceringar'] as const) {
      await assert.rejects(las(v, personer[A]!, { operatorId, urval }), { name: 'BolagsFel', kod: 'saknas' }, operatorId);
    }
  }
  await assert.rejects(las(v, personer[A]!, { operatorId: null }), { kod: 'nekad' });
});

test('de nya orden följer bolagsgränsen: bolag A ser bara sitt eget game.followed, och publiceringarna visar inget av dem', async (t) => {
  const v = await varld(t);
  const { aktor: scout } = await v.aktor('scout');
  const { aktor: admin } = await v.aktor('aAdmin');
  const { aktor: lasare } = await v.aktor('aLasare');
  const { aktor: utvecklare } = await v.aktor('scout', 'utvecklare');
  const foljde = NYA.find(([handling]) => handling === 'game.followed')!;
  // Bolag B:s rad har en egen version, så att en läcka syns i svaret.
  await skriv(v.webb, scout, [
    ...NYA.map((en) => ny(en)), ny(foljde, { operatorId: B, id: ID.spel.bOppet, detalj: { version: 99 } }), { handling: 'game.published' },
  ]);
  const { rader } = await las(v, admin, { antal: 100 });
  assert.deepEqual(rader.map(({ handling }) => handling), ['game.published', 'game.followed']);
  const av = { slag: 'scout', roll: 'admin', vy: 'chef' };
  assert.deepEqual([rader[1]!.operatorId, rader[1]!.id, rader[1]!.detalj], [A, ID.spel.oppet, { ...foljde[2], av }]);
  for (const urval of ['allt', 'publiceringar'] as const) {
    await assert.rejects(las(v, admin, { operatorId: B, urval }), { name: 'BolagsFel', kod: 'saknas' }, urval);
    await assert.rejects(las(v, admin, { operatorId: null, urval }), { name: 'BolagsFel', kod: 'nekad' }, urval);
  }
  for (const aktor of [lasare, utvecklare]) {
    await assert.rejects(las(v, aktor), { name: 'BolagsFel', kod: 'nekad' });
    const synliga = (await las(v, aktor, { urval: 'publiceringar', antal: 100 })).rader;
    assert.deepEqual(synliga.map(({ handling }) => handling), ['game.published']);
  }
  // Scout ser alla, också raderna utan bolag.
  assert.equal((await las(v, scout, { operatorId: null, antal: 100 })).rader.length, NYA.length + 2);
});

// partner-team-api:420, det som gäller läsningen
test('publiceringarna säger varken vem eller vad, och sidorna räknar bara dem', async (t) => {
  const v = await varld(t);
  const { aktor: scout } = await v.aktor('scout');
  const { aktor: utvecklare } = await v.aktor('scout', 'utvecklare');
  const { aktor: lasare } = await v.aktor('aLasare');
  await blandat(v, scout);
  await assert.rejects(las(v, lasare), { name: 'BolagsFel', kod: 'nekad' });
  await assert.rejects(las(v, utvecklare), { name: 'BolagsFel', kod: 'nekad' });
  // Hela raden jämförs. Läsaren ser teamets namn och id:n, så ett id på den som publicerade hade pekat ut personen.
  const post = { operatorId: A, aktorId: null, handling: 'game.published', slag: 'game', id: ID.spel.oppet, fore: 1, efter: 2, detalj: {} };
  for (const aktor of [lasare, utvecklare, (await v.aktor('aAdmin')).aktor]) {
    const rader = await allaSidor(v, aktor, { urval: 'publiceringar', antal: 1 });
    assert.deepEqual(rader.map(({ vid: _vid, ...resten }) => resten), [{ nr: 7, ...post }, { nr: 1, ...post }]);
    assert.ok(rader.every(({ vid }) => vid instanceof Date));
  }
});

// partner-team-api:399 och operator-audit:47
test('en sida har 1 till 100 rader, 50 om inget sägs, och ett trasigt sidmärke är ogiltigt', async (t) => {
  const v = await varld(t);
  const { aktor } = await v.aktor('scout');
  // Alla rader har samma tid, eftersom de skrivs i en transaktion. Ordningen är radens nummer.
  await skriv(v.webb, aktor, Array.from({ length: 101 }, () => ({})));
  const forsta = await las(v, aktor);
  assert.deepEqual([forsta.rader.length, forsta.rader[0]!.nr, forsta.nasta], [50, 101, 52]);
  const andra = await las(v, aktor, { fore: forsta.nasta! });
  assert.deepEqual([andra.rader.length, andra.rader[0]!.nr, andra.nasta], [50, 51, 2]);
  const sista = await las(v, aktor, { fore: andra.nasta! });
  assert.deepEqual([nr(sista.rader), sista.nasta], [[1], null]);
  assert.equal((await las(v, aktor, { antal: 100 })).nasta, 2);
  // En sida som är precis full har ingen fler.
  assert.equal((await las(v, aktor, { antal: 100, fore: 101 })).nasta, null);
  assert.deepEqual(await las(v, aktor, { fore: 1 }), { rader: [], nasta: null });

  for (const antal of [0, -1, 101, 1.5, Number.NaN, '25' as unknown as number]) {
    await assert.rejects(las(v, aktor, { antal }), { name: 'BolagsFel', kod: 'ogiltigt' }, String(antal));
  }
  for (const fore of [0, -1, 1.5, Number.NaN, 2 ** 53, '5' as unknown as number]) {
    await assert.rejects(las(v, aktor, { fore }), { name: 'BolagsFel', kod: 'ogiltigt' }, String(fore));
  }
  for (const urval of ['', 'team', 'toString']) {
    await assert.rejects(las(v, aktor, { urval: urval as 'allt' }), { name: 'BolagsFel', kod: 'ogiltigt' }, urval);
  }
});

// partner-team-api:374 och partner-admin-workspace:353
test('raden visar den som verkligen handlade, och rätten prövas vid varje läsning', async (t) => {
  const v = await varld(t);
  const { aktor: admin } = await v.aktor('aAdmin');
  const { aktor: scout } = await v.aktor('scout');
  const sattLage = (aktor: Aktor, lage: 'active' | 'suspended', expectedRevision: number): Promise<unknown> =>
    skriver(v, (tx) => sattMedlemslage(tx, aktor, { operatorId: A, kontoId: aLasare, lage, expectedRevision, requestId: randomUUID() }));
  await sattLage(admin, 'suspended', 1);
  await sattLage(scout, 'active', 2);
  for (const aktor of [admin, scout]) {
    const { rader } = await las(v, aktor);
    assert.deepEqual(rader.map(({ vid: _vid, ...post }) => post), [
      { nr: 2, operatorId: A, aktorId: SCOUT, handling: 'member.reactivated', slag: 'member', id: aLasare, fore: 2, efter: 3,
        detalj: { roll: 'member', av: { slag: 'scout', roll: 'admin', vy: 'chef' } } },
      { nr: 1, operatorId: A, aktorId: aAdmin, handling: 'member.suspended', slag: 'member', id: aLasare, fore: 1, efter: 2,
        detalj: { roll: 'member', av: { slag: 'operator' } } },
    ]);
    assert.ok(rader.every(({ vid }) => vid instanceof Date));
  }
  // Ett avstängt medlemskap gäller från nästa läsning, utan ny inloggning. Detsamma för Scouts roll.
  await v.admin.query("UPDATE identity.operator_memberships SET status = 'suspended' WHERE account_id = $1", [aAdmin]);
  await assert.rejects(las(v, admin), { name: 'BolagsFel', kod: 'saknas' });
  await v.admin.query("UPDATE identity.accounts SET role = 'developer' WHERE id = $1", [SCOUT]);
  await assert.rejects(las(v, scout), { name: 'KontoFel', kod: 'ej_inloggad' });
});

// partner-team-postgres: journalens sidor
test('sidorna håller över nya anslutningar, fast nya rader skrivs mellan dem', async (t) => {
  const v = await varld(t, { riktig: true });
  const { aktor } = await v.aktor('aAdmin');
  const { aktor: scout } = await v.aktor('scout');
  await blandat(v, scout);
  const sida = (fore?: number) => transaktion(
    v.som('webb'), (tx) => lasJournal(tx, aktor, { operatorId: A, urval: 'allt', antal: 2, ...(fore ? { fore } : {}) }), { lage: 'las' },
  );
  const forsta = await sida();
  await blandat(v, scout);
  const andra = await sida(forsta.nasta!);
  assert.deepEqual([nr(forsta.rader), nr(andra.rader), andra.nasta], [[8, 7], [2, 1], null]);
  // En läsning i en skrivande transaktion kräver bolagets lås, som allt annat.
  const skrivande = (medLas: boolean) => skriver(v, async (tx) => {
    if (medLas) await lasBolagEnsam(tx, A);
    return lasJournal(tx, aktor, { operatorId: A, urval: 'allt' });
  });
  await assert.rejects(skrivande(false), { kod: 'lagring' });
  assert.equal((await skrivande(true)).rader.length, 8);
});
