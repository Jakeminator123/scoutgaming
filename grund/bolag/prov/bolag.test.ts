// Bolagslåset och bolagen, som rollen webb. Låsen provas i PostgreSQL med flera anslutningar, resten i PGlite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { transaktion, type Tx } from '@scout/grund-databas';
import { type Aktor, lasOmAktor, type ScoutAktor } from '@scout/grund-konton';
import { ID } from '@scout/prov-fixtur';
import {
  andraBolag, hittaBolag, kravBolagslas, lasBolag, lasBolagDelat, lasBolagen, lasBolagEnsam, sattBolagslage, skapaBolag, tolkaId,
} from '../bolag.ts';
import { taBortBolag } from '../borttagning.ts';
import type { Bolag, BolagsFelKod } from '../typer.ts';
import { avtryck, journalen, laser, skriver, vantarPaLas, type Varld, varld } from './hjalp.ts';

const { a: A, b: B, avstangt: AVSTANGT, scout: HUS } = ID.bolag;
const OKANT = '00000000-0000-4000-8000-0000000000ff';
const VERSALT = A.toUpperCase();

const scout = async (v: Varld, vy: 'chef' | 'utvecklare' = 'chef'): Promise<ScoutAktor> => (await v.aktor('scout', vy)).aktor as ScoutAktor;
const las = (tx: Tx, aktor: Aktor): Promise<void> => lasOmAktor(tx, aktor);
const nytt = (mer: Partial<Parameters<typeof skapaBolag>[2]> = {}) =>
  ({ slug: 'bolag-ny', namn: 'Bolag Ny', valuta: 'SEK', requestId: randomUUID(), ...mer });
const val = <T extends object>(mer: T) => ({ operatorId: A, expectedRevision: 1, requestId: randomUUID(), ...mer });
type Nej = readonly [vad: string, kod: BolagsFelKod, gor: (tx: Tx) => Promise<unknown>];

/** Varje rad körs i en egen transaktion, och efteråt ska inget vara skrivet. */
async function provaNej(v: Varld, rader: readonly Nej[]): Promise<void> {
  const fore = await avtryck(v);
  for (const [vad, kod, gor] of rader) await assert.rejects(skriver(v, gor), { name: 'BolagsFel', kod }, vad);
  assert.deepEqual(await avtryck(v), fore);
}

// Låset ----------------------------------------------------------------------------------------------------------

/** Håller en transaktion öppen tills provet släpper den. */
async function hall(v: Varld, ta: (tx: Tx) => Promise<unknown>, sist: (tx: Tx) => Promise<unknown> = async () => {}): Promise<() => Promise<void>> {
  const [tagen, slapp] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const arbete = skriver(v, async (tx) => {
    await ta(tx);
    tagen.resolve();
    await slapp.promise;
    await sist(tx);
  });
  arbete.catch(tagen.reject);
  await tagen.promise;
  return async () => {
    slapp.resolve();
    await arbete;
  };
}

test('den som väntar på bolagets lås läser den nya raden, också med id:t i versaler', async (t) => {
  const v = await varld(t, { riktig: true });
  const aktor = await scout(v);
  assert.notEqual(VERSALT, A, 'id:t har en bokstav, så att versaler är en annan text');
  for (const [varv, id] of [A, VERSALT].entries()) {
    const slapp = await hall(v, (tx) => lasBolagEnsam(tx, A), (tx) =>
      andraBolag(tx, aktor, val({ namn: `Namn ${varv}`, expectedRevision: varv + 1 })));
    const andra = skriver(v, (tx) => lasBolagEnsam(tx, id));
    await vantarPaLas(v, 1).finally(slapp);
    const bolag = await andra;
    assert.deepEqual([bolag?.id, bolag?.namn, bolag?.revision], [A, `Namn ${varv}`, varv + 2]);
  }
});

test('det delade låset släpper in delat men inte ensamt, och två bolag stör inte varandra', async (t) => {
  const v = await varld(t, { riktig: true });
  const slapp = await hall(v, (tx) => lasBolagDelat(tx, [B, A]));
  assert.deepEqual((await skriver(v, (tx) => lasBolagDelat(tx, [A, B]))).map(({ id }) => id), [A, B]);
  assert.equal((await skriver(v, (tx) => lasBolagEnsam(tx, AVSTANGT)))?.lage, 'suspended');
  const ordning: string[] = [];
  const ensamt = skriver(v, (tx) => lasBolagEnsam(tx, A)).then(() => ordning.push('ensamt'));
  await vantarPaLas(v, 1).finally(async () => {
    ordning.push('delat klart');
    await slapp();
  });
  await ensamt;
  assert.deepEqual(ordning, ['delat klart', 'ensamt']);
  // Åt andra hållet: ett delat väntar på ett ensamt.
  const slappEnsamt = await hall(v, (tx) => lasBolagEnsam(tx, A));
  const delat = skriver(v, (tx) => lasBolagDelat(tx, [VERSALT]));
  await vantarPaLas(v, 1).finally(slappEnsamt);
  assert.equal((await delat).length, 1);
});

test('låsets regler: skrivande transaktion, aldrig ensamt efter delat, och märket följer transaktionen', async (t) => {
  const v = await varld(t);
  const lagring = { name: 'BolagsFel', kod: 'lagring' };
  await assert.rejects(laser(v, (tx) => lasBolagEnsam(tx, A)), lagring);
  await assert.rejects(laser(v, (tx) => lasBolagDelat(tx, [A])), lagring);
  await assert.rejects(skriver(v, async (tx) => { await lasBolagDelat(tx, [A]); await lasBolagEnsam(tx, VERSALT); }), lagring);

  await skriver(v, async (tx) => {
    assert.throws(() => kravBolagslas(tx, A), lagring);
    await lasBolagDelat(tx, [A]);
    kravBolagslas(tx, A);
    kravBolagslas(tx, VERSALT);
    assert.throws(() => kravBolagslas(tx, A, true), lagring);
    assert.throws(() => kravBolagslas(tx, B), lagring);
    // Ett annat bolag går att ta ensamt, och delat efter ensamt är redan täckt.
    await lasBolagEnsam(tx, B);
    kravBolagslas(tx, B, true);
    assert.deepEqual((await lasBolagDelat(tx, [B, A])).map(({ id }) => id), [A, B]);
    kravBolagslas(tx, B, true);
    // Okända id:n saknas i svaret. En text som inte är ett uuid når aldrig databasen, och transaktionen lever vidare.
    assert.equal(await lasBolagEnsam(tx, OKANT), null);
    for (const trasigt of ['', 'bolag-a', `${A} `, `{${A}}`, "'"]) {
      assert.equal(tolkaId(trasigt), null);
      assert.equal(await lasBolagEnsam(tx, trasigt), null, trasigt);
      assert.throws(() => kravBolagslas(tx, trasigt), lagring);
    }
    assert.deepEqual((await lasBolagDelat(tx, [VERSALT, 'bolag-a', A, OKANT])).map(({ id }) => id), [A]);
  });
  await skriver(v, async (tx) => assert.throws(() => kravBolagslas(tx, B), lagring));
});

// Bolagen --------------------------------------------------------------------------------------------------------

// operator-admin-api:73
test('Scout skapar ett bolag, byter namn på det, stänger av och öppnar det, med en journalrad per steg', async (t) => {
  const v = await varld(t);
  const aktor = await scout(v);
  const requestId = randomUUID();
  const skapat = await skriver(v, (tx) => skapaBolag(tx, aktor, nytt({ namn: ' Bolag Ny ', requestId })));
  const { id } = skapat;
  assert.deepEqual(skapat, { id, slug: 'bolag-ny', namn: 'Bolag Ny', lage: 'active', hus: false, valuta: 'SEK', revision: 1 });

  const steg = [
    [(tx: Tx) => andraBolag(tx, aktor, { operatorId: id, namn: 'Nytt namn', expectedRevision: 1, requestId }), { namn: 'Nytt namn', revision: 2 }],
    [(tx: Tx) => sattBolagslage(tx, aktor, { operatorId: id, lage: 'suspended', expectedRevision: 2, requestId }), { lage: 'suspended', revision: 3 }],
    [(tx: Tx) => sattBolagslage(tx, aktor, { operatorId: id, lage: 'active', expectedRevision: 3, requestId }), { lage: 'active', revision: 4 }],
  ] as const;
  let vantat: Bolag = skapat;
  for (const [gor, andrat] of steg) {
    vantat = { ...vantat, ...andrat };
    assert.deepEqual(await skriver(v, gor), vantat);
  }
  assert.deepEqual(await hittaBolag(v.webb, { slug: 'bolag-ny' }), vantat);
  // Samma läge och samma namn en gång till: inget ändras, och ingen journalrad.
  assert.deepEqual(await skriver(v, (tx) => sattBolagslage(tx, aktor, { operatorId: id, lage: 'active', expectedRevision: 4, requestId })), vantat);
  assert.deepEqual(await skriver(v, (tx) => andraBolag(tx, aktor, { operatorId: id, namn: 'Nytt namn ', expectedRevision: 4, requestId })), vantat);

  const av = { slag: 'scout', roll: 'admin', vy: 'chef' };
  const rader = await journalen(v);
  assert.deepEqual(rader.map((rad) => [rad.action, rad.revision_before, rad.revision_after, rad.detail]), [
    ['operator.created', null, 1, { slug: 'bolag-ny', namn: 'Bolag Ny', valuta: 'SEK', av }],
    ['operator.updated', 1, 2, { namn: { fran: 'Bolag Ny', till: 'Nytt namn' }, av }],
    ['operator.suspended', 2, 3, { av }],
    ['operator.activated', 3, 4, { av }],
  ]);
  for (const rad of rader) {
    assert.deepEqual([rad.operator_id, rad.actor_id, rad.subject_kind, rad.subject_id, rad.request_id], [id, ID.konton.scout, 'operator', id, requestId]);
  }
});

// operator-admin-api:120 och operator-audit:57
test('varje nej: rätt kod, och varken en rad eller journalen är skriven', async (t) => {
  const v = await varld(t);
  const aktor = await scout(v);
  const skapa = (mer: Parameters<typeof nytt>[0]) => (tx: Tx) => skapaBolag(tx, aktor, nytt(mer));
  const upptagna: Nej[] = ['bolag-a', 'bolag-c', 'scout'].map((slug) => [`upptagen ${slug}`, 'adress_upptagen', skapa({ slug })]);
  const trasiga: Nej[] = [
    ...['chef', 'lobby', '_next', 'Bolag', 'bolag_x', '-bolag', '', 'a'.repeat(64)].map((slug): Nej => [`adress ${slug}`, 'ogiltigt', skapa({ slug })]),
    ...['', '   ', 'x'.repeat(121), 'Ny\nrad', 'Ny\u0000', 'Ny\u0085', 'Ny\u2028rad', 'Ny\u202e', '\ud800', 7 as unknown as string]
      .flatMap((namn): Nej[] => [
        [`namn ${JSON.stringify(namn)}`, 'ogiltigt', skapa({ namn })],
        [`nytt namn ${JSON.stringify(namn)}`, 'ogiltigt', (tx) => andraBolag(tx, aktor, val({ namn }))],
      ]),
    ...['', 'sek', 'SE', 'SEKK', 'S1K', 'SEK\n'].map((valuta): Nej => [`valuta ${valuta}`, 'ogiltigt', skapa({ valuta })]),
    ['läget removed', 'ogiltigt', (tx) => sattBolagslage(tx, aktor, val({ lage: 'removed' as 'active' }))],
  ];
  const namn = 'Nytt namn';
  await provaNej(v, [
    ...upptagna, ...trasiga,
    ...[OKANT, 'bolag-a', ''].flatMap((operatorId): Nej[] => [
      ['okänt, namn', 'saknas', (tx) => andraBolag(tx, aktor, { ...val({ namn }), operatorId })],
      ['okänt, läge', 'saknas', (tx) => sattBolagslage(tx, aktor, { ...val({ lage: 'suspended' }), operatorId })],
      ['okänt, bort', 'saknas', (tx) => taBortBolag(tx, aktor, { ...val({ namn: 'Bolag A' }), operatorId })],
    ]),
    ...[0, 2, 1.5].flatMap((expectedRevision): Nej[] => [
      ['gammal, namn', 'inaktuell', (tx) => andraBolag(tx, aktor, { ...val({ namn }), expectedRevision })],
      ['gammal, samma läge', 'inaktuell', (tx) => sattBolagslage(tx, aktor, { ...val({ lage: 'active' }), expectedRevision })],
      ['gammal, bort', 'inaktuell', (tx) => taBortBolag(tx, aktor, { ...val({ namn: 'Bolag A' }), expectedRevision })],
    ]),
    ['Scouts eget stängs aldrig av', 'nekad', (tx) => sattBolagslage(tx, aktor, { ...val({ lage: 'suspended' }), operatorId: HUS })],
    ['Scouts eget tas aldrig bort', 'nekad', (tx) => taBortBolag(tx, aktor, { ...val({ namn: 'Scout' }), operatorId: HUS })],
    ...['bolag a', 'Bolag A ', 'Bolag B', 'bolag-a', ''].map((fel): Nej =>
      [`fel namn ${fel}`, 'ogiltigt', (tx) => taBortBolag(tx, aktor, val({ namn: fel }))]),
  ]);

  // Ett trasigt begärans-id är ett fel i koden, och bolaget rullas tillbaka med det.
  const fore = await avtryck(v);
  await assert.rejects(skriver(v, (tx) => skapaBolag(tx, aktor, nytt({ requestId: 'inget-uuid' }))), { kod: 'lagring' });
  assert.deepEqual(await avtryck(v), fore);
  // Gränserna som ska gå: 120 tecken, där en emoji är ett tecken, och en adress på 63.
  const langst = '😀'.repeat(120);
  const bolag = await skriver(v, (tx) => skapaBolag(tx, aktor, nytt({ namn: langst, slug: 'a'.repeat(63) })));
  assert.equal(bolag.namn, langst);
});

test('bara Scouts vy Chef ändrar ett bolag, och aktören läses om under låset', async (t) => {
  const v = await varld(t);
  const chef = await scout(v);
  const nekade = [await scout(v, 'utvecklare'), (await v.aktor('aAdmin')).aktor, (await v.aktor('a1')).aktor] as ScoutAktor[];
  const allt = (aktor: ScoutAktor): readonly ((tx: Tx) => Promise<unknown>)[] => [
    (tx) => skapaBolag(tx, aktor, nytt()),
    (tx) => andraBolag(tx, aktor, val({ namn: 'Nytt namn' })),
    (tx) => sattBolagslage(tx, aktor, val({ lage: 'suspended' })),
    (tx) => taBortBolag(tx, aktor, val({ namn: 'Bolag A' })),
    // Ett okänt bolag ger samma nej, så att ingen utan rätt får veta vilka som finns.
    (tx) => andraBolag(tx, aktor, { ...val({ namn: 'Nytt namn' }), operatorId: OKANT }),
  ];
  await provaNej(v, nekade.flatMap((aktor) => allt(aktor).map((gor, nr): Nej => [`${aktor.slag} ${nr}`, 'nekad', gor])));

  // Rollen byts efter inloggningen. Aktören säger fortfarande admin, men raden avgör.
  await v.admin.query("UPDATE identity.accounts SET role = 'developer' WHERE id = $1", [ID.konton.scout]);
  const fore = await avtryck(v);
  for (const gor of allt(chef)) await assert.rejects(skriver(v, gor), { name: 'KontoFel', kod: 'ej_inloggad' });
  assert.deepEqual(await avtryck(v), fore);
});

test('listan: Scouts eget först, sedan namnordning, och inga borttagna', async (t) => {
  const v = await varld(t);
  const [chef, utvecklare] = [await scout(v), await scout(v, 'utvecklare')];
  await skriver(v, (tx) => skapaBolag(tx, chef, nytt({ namn: 'andra bolaget' })));
  await skriver(v, (tx) => taBortBolag(tx, chef, { ...val({ namn: 'Bolag B' }), operatorId: B }));
  for (const aktor of [chef, utvecklare]) {
    const lista = await laser(v, async (tx) => { await las(tx, aktor); return lasBolagen(tx, aktor); });
    assert.deepEqual(lista.map(({ namn, lage }) => [namn, lage]), [
      ['Scout', 'active'], ['andra bolaget', 'active'], ['Bolag A', 'active'], ['Bolag C', 'suspended'],
    ]);
  }
  // Aktören ska vara läst i just den här transaktionen, och en pool är ingen transaktion.
  await assert.rejects(laser(v, (tx) => lasBolagen(tx, chef)), { kod: 'lagring' });
  await assert.rejects(lasBolagen(v.webb, chef), { kod: 'lagring' });
  const { aktor: medlem } = await v.aktor('aAdmin');
  await assert.rejects(laser(v, async (tx) => { await las(tx, medlem); return lasBolagen(tx, medlem as unknown as ScoutAktor); }), { kod: 'nekad' });
});

test('uppslagen ger också avstängda bolag, och går som webb, spelserver och studio', async (t) => {
  const v = await varld(t);
  const vantat = { id: A, slug: 'bolag-a', namn: 'Bolag A', lage: 'active', hus: false, valuta: 'SEK', revision: 1 };
  for (const roll of ['webb', 'spelserver', 'studio'] as const) {
    const pool = v.som(roll);
    assert.deepEqual(await hittaBolag(pool, { id: VERSALT }), vantat, roll);
    assert.deepEqual(await hittaBolag(pool, { slug: 'bolag-a' }), vantat, roll);
    assert.equal((await hittaBolag(pool, { hus: true }))?.id, HUS);
    assert.equal((await hittaBolag(pool, { slug: 'bolag-c' }))?.lage, 'suspended');
    // En trasig adress når aldrig databasen: där hade nolltecknet fällt transaktionen.
    for (const slug of ['bolag-x', 'Bolag-A', 'bolag-a\u0000', 'chef', '']) assert.equal(await hittaBolag(pool, { slug }), null, slug);
    for (const id of [OKANT, 'bolag-a', '']) assert.equal(await hittaBolag(pool, { id }), null, id);
    const flera = await lasBolag(pool, [B, VERSALT, A, OKANT, 'skrap']);
    assert.deepEqual([...flera.keys()].sort(), [A, B]);
    assert.deepEqual(flera.get(A), vantat);
    assert.equal((await lasBolag(pool, [])).size, 0);
    // Spelservern och studion tar också bolagets lås.
    assert.equal((await transaktion(pool, (tx) => lasBolagDelat(tx, [A]))).length, 1);
  }
});

test('spelservern läser medlemskapet men ändrar det aldrig, och studion når det inte', async (t) => {
  const v = await varld(t);
  const [spelserver, studio, nekat] = [v.som('spelserver'), v.som('studio'), { code: '42501' }];
  const medlemmen = [A, ID.konton.aAdmin];
  const { rows } = await spelserver.query(
    'SELECT operator_id, account_id, role, status, revision FROM identity.operator_memberships WHERE operator_id = $1 AND account_id = $2', medlemmen);
  assert.deepEqual(rows, [{ operator_id: A, account_id: ID.konton.aAdmin, role: 'admin', status: 'active', revision: 1 }]);
  for (const sql of [
    'SELECT created_at FROM identity.operator_memberships', 'SELECT * FROM identity.operator_memberships',
    `INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ('${B}', '${ID.konton.aAdmin}', 'admin', 'active')`,
    "UPDATE identity.operator_memberships SET role = 'admin'", "UPDATE identity.operator_memberships SET status = 'active'",
    'DELETE FROM identity.operator_memberships', 'SELECT role FROM identity.operator_memberships FOR SHARE',
  ]) await assert.rejects(spelserver.query(sql), nekat, sql);
  await assert.rejects(studio.query('SELECT role FROM identity.operator_memberships'), nekat);
});

test('ett borttaget bolag öppnas aldrig igen, och dess adress går inte att ta', async (t) => {
  const v = await varld(t);
  const aktor = await scout(v);
  const requestId = randomUUID();
  const { medlemmar, konton } = (await avtryck(v)) as Record<string, unknown>;
  const { rows: spel } = await v.admin.query('SELECT id, status FROM publish.games ORDER BY id');
  await skriver(v, (tx) => taBortBolag(tx, aktor, { operatorId: AVSTANGT, namn: 'Bolag C', expectedRevision: 1, requestId }));

  const borta = await hittaBolag(v.webb, { slug: 'bolag-c' });
  assert.deepEqual([borta?.lage, borta?.namn, borta?.revision], ['removed', 'Bolag C', 2]);
  const [rad, ...fler] = await journalen(v);
  assert.equal(fler.length, 0);
  assert.deepEqual([rad?.action, rad?.operator_id, rad?.revision_before, rad?.revision_after, rad?.detail], [
    'operator.removed', AVSTANGT, 1, 2, { slug: 'bolag-c', namn: 'Bolag C', av: { slag: 'scout', roll: 'admin', vy: 'chef' } },
  ]);
  // Bara bolagets rad: medlemmar, konton och spel är orörda. Spelen tas av taBortBolagMedSpel i publiceringen.
  const efter = (await avtryck(v)) as Record<string, unknown>;
  assert.deepEqual([efter.medlemmar, efter.konton], [medlemmar, konton]);
  assert.deepEqual((await v.admin.query('SELECT id, status FROM publish.games ORDER BY id')).rows, spel);

  const pa = <T extends object>(mer: T) => ({ operatorId: AVSTANGT, expectedRevision: 2, requestId, ...mer });
  await provaNej(v, [
    ['öppna', 'borttaget', (tx) => sattBolagslage(tx, aktor, pa({ lage: 'active' }))],
    ['namn', 'borttaget', (tx) => andraBolag(tx, aktor, pa({ namn: 'Nytt namn' }))],
    ['en gång till', 'borttaget', (tx) => taBortBolag(tx, aktor, pa({ namn: 'Bolag C' }))],
    ['adressen', 'adress_upptagen', (tx) => skapaBolag(tx, aktor, nytt({ slug: 'bolag-c' }))],
  ]);
  // Databasens egen spärr, om koden någon gång går förbi prövningen.
  await assert.rejects(v.webb.query("UPDATE identity.operators SET status = 'active' WHERE id = $1", [AVSTANGT]), { constraint: 'operator_removed_is_final' });
});
