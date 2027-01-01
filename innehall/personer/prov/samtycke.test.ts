// Personen, samtycket och beviset, i en riktig PostgreSQL som rollen studio.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { transaktion, type Tx } from '@scout/grund-databas';
import { type Jobb, koa, type Personbevis } from '@scout/grund-jobb';
import { PersonFel } from '../fel.ts';
import { arSatt, arTextversion, renatNamn } from '../kontroll.ts';
import { borjaRadera, dealerbevis, draTillbaka, knytPerson, korRadering, kravPerson, lamnaSamtycke, skapaPerson, taPersonlas } from '../lagring.ts';
import {
  A, B, databasNej, efter, felkod, gor, iKo, JA, KONTO, medan, medPersoner, NU, nyFil, nyttId, type Person, personFel, radera, rader, sagJa, skapa, vantar,
} from './hjalp.ts';

const krav = (tx: Tx, p: Person, andamal: 'bygga' | 'leverantor' = 'bygga', nu = NU): Promise<Personbevis> => kravPerson(tx, { personId: p.id, andamal, nu });
/** Ett jobb på en dealer, med beviset som kön kräver. Så syns det vem beviset gäller. */
const koaMed = (tx: Tx, person: Personbevis, nr: number): Promise<{ jobb: Jobb }> =>
  koa(tx, { typ: 'baka-rorelser', payload: {}, bestallning: null, mal: `dealer/${nyttId(nr)}/1`, person, efter: null, skapadAv: KONTO, nu: NU });

test('dubbelt tryck ger en person, och slug görs av id:t', async (t) => {
  const { admin, studio } = await medPersoner(t);
  const ny = { id: nyttId(303), namn: '  Provfigur   Cé ' };
  const svar = await Promise.all([skapa(studio, ny), skapa(studio, { ...ny, id: ny.id.toUpperCase() })]);
  assert.deepEqual(svar.map((ett) => ett.ny).sort(), [false, true]);
  assert.deepEqual(svar.map((ett) => ett.id), [ny.id, ny.id]);
  const { rows } = await admin.query('SELECT slug, label, status, created_by FROM studio.persons WHERE id = $1', [ny.id]);
  assert.deepEqual(rows, [{ slug: `person-${ny.id}`, label: 'Provfigur Cé', status: 'active', created_by: KONTO }]);
  await assert.rejects(skapa(studio, { ...ny, namn: B.namn }), personFel('annan_person'));
});

test('tre samtidiga tryck på en ny person ger alltid en person och aldrig ett fel, varv efter varv', async (t) => {
  const { admin, studio } = await medPersoner(t);
  for (let varv = 0; varv < 40; varv += 1) {
    const ny = { id: nyttId(400 + varv), namn: 'Provfigur Varv' };
    const svar = await Promise.all([skapa(studio, ny), skapa(studio, ny), skapa(studio, ny)]);
    assert.deepEqual(svar.map((ett) => ett.ny).sort(), [false, false, true], `varv ${varv}`);
  }
  const { rows } = await admin.query("SELECT count(*)::int AS antal FROM studio.persons WHERE label = 'Provfigur Varv'");
  assert.deepEqual(rows, [{ antal: 40 }]);
});

test('namnet rensas, och ett namn eller en kod med fel form nekas utan att värdet syns', async (t) => {
  // Samma bokstav skriven på två sätt blir samma namn.
  assert.equal(renatNamn('Provfigur A\u030alfa\n'), A.namn);
  assert.equal(renatNamn('å'.repeat(120))?.length, 120);
  for (const fel of ['', ' \t', 'å'.repeat(121), 'Prov\u200bfigur', 'Prov\u0000figur', '\ud800', null, 7]) assert.equal(renatNamn(fel), null, inspect(fel));
  for (const kod of ['text-1', '2030.01_b']) assert.ok(arTextversion(kod), kod);
  for (const fel of ['', 'Text-1', 'text 1', `t${'a'.repeat(40)}`, null]) assert.ok(!arTextversion(fel), String(fel));
  for (const fel of ['', '1-papper', 'på papper', 'papper.', `p${'a'.repeat(40)}`, null]) assert.ok(!arSatt(fel), String(fel));

  const { admin, studio } = await medPersoner(t);
  const fore = await rader(admin);
  const hemligt = 'Prov\u200bfigur';
  const fall: readonly (readonly [string, () => Promise<unknown>])[] = [
    ['namn', () => skapa(studio, { id: nyttId(303), namn: hemligt })],
    ['id', () => skapa(studio, { id: hemligt, namn: A.namn })],
    ['textversion', () => sagJa(studio, A, { textversion: hemligt })],
    ['satt', () => sagJa(studio, A, { satt: hemligt })],
    ['samtycke', () => sagJa(studio, A, { samtycke: hemligt as 'leverantor' })],
    ['bevisFilId', () => sagJa(studio, A, { bevisFilId: hemligt })],
    ['personId', () => sagJa(studio, A, { personId: hemligt })],
    ['kontoId', () => sagJa(studio, A, { kontoId: hemligt })],
  ];
  for (const [falt, svar] of fall) {
    await assert.rejects(svar(), (fel: unknown) => personFel('felformad', falt)(fel) && !inspect(fel, { showHidden: true }).includes(hemligt), falt);
  }
  assert.deepEqual(await rader(admin), fore);
});

test('utan samtycke, utan bevisfil eller med en bevisfil på väg bort ges inget bevis', async (t) => {
  const { admin, studio } = await medPersoner(t);
  const nej = (vad: string): Promise<void> => assert.rejects(gor(studio, (tx) => krav(tx, A)), personFel('samtycke_saknas'), vad);
  await sagJa(studio, B);
  await nej('bara grannen har sagt ja');
  await sagJa(studio, A, { bevisFilId: null });
  await nej('utan bevisfil');
  await sagJa(studio, A, { nu: efter(60) });
  await nej('ett ja som lämnas senare');
  await gor(studio, (tx) => krav(tx, A, 'bygga', efter(60)));
  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [A.bevis]);
  await assert.rejects(gor(studio, (tx) => krav(tx, A, 'bygga', efter(60))), personFel('samtycke_saknas'), 'filen är på väg bort');
  await assert.rejects(gor(studio, (tx) => krav(tx, { ...A, id: nyttId(309) })), personFel('saknas'));
});

test('leverantören kräver båda, och bara det ja:et går att dra tillbaka för sig', async (t) => {
  const { admin, studio } = await medPersoner(t);
  const leverantor = { samtycke: 'leverantor' } as const;
  await assert.rejects(sagJa(studio, A, leverantor), personFel('samtycke_saknas'), 'det första saknas');
  await sagJa(studio, A, { bevisFilId: null });
  await assert.rejects(sagJa(studio, A, leverantor), personFel('samtycke_saknas'), 'det första gäller inte');
  await sagJa(studio, A);
  await assert.rejects(gor(studio, (tx) => krav(tx, A, 'leverantor')), personFel('samtycke_saknas'), 'bara det första');
  await sagJa(studio, A, { ...leverantor, bevisFilId: null });
  await assert.rejects(gor(studio, (tx) => krav(tx, A, 'leverantor')), personFel('samtycke_saknas'), 'det andra utan bevisfil');
  await sagJa(studio, A, leverantor);
  await gor(studio, (tx) => krav(tx, A, 'leverantor'));
  // Det första borta, förbi koden. Då räcker inte det andra.
  await assert.rejects(transaktion(admin, async (tx) => {
    await tx.query("UPDATE studio.person_consents SET withdrawn_at = $1 WHERE scope = 'bygga-och-visa'", [NU]);
    await krav(tx, A, 'leverantor');
  }), personFel('samtycke_saknas'));

  await sagJa(studio, B);
  await sagJa(studio, B, leverantor);
  for (let tryck = 0; tryck < 2; tryck += 1) await gor(studio, (tx) => draTillbaka(tx, { personId: A.id, nu: efter(tryck) }));
  await assert.rejects(gor(studio, (tx) => krav(tx, A, 'leverantor')), personFel('samtycke_saknas'));
  await gor(studio, (tx) => krav(tx, A));
  await gor(studio, (tx) => krav(tx, B, 'leverantor'));
  const { rows } = await admin.query(
    'SELECT person_id, scope, count(*)::int AS antal FROM studio.person_consents WHERE withdrawn_at = $1 GROUP BY 1, 2', [NU]);
  assert.deepEqual(rows, [{ person_id: A.id, scope: 'leverantor', antal: 2 }]);
  // Samma ja efteråt är ett nytt ja. Den återkallade raden får aldrig svara för det.
  await sagJa(studio, A, leverantor);
  await gor(studio, (tx) => krav(tx, A, 'leverantor'));
});

test('en bevisfil som är någon annans, av fel slag eller borta sparar inget', async (t) => {
  const { admin, studio } = await medPersoner(t);
  const borta = await nyFil(admin, nyttId(351), 'personer', A.id);
  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [borta]);
  const docka = await nyFil(admin, nyttId(352), 'dockor', A.id);
  const fore = await rader(admin);
  await assert.rejects(sagJa(studio, A, { bevisFilId: B.bevis }), personFel('annan_person', 'bevisFilId'));
  for (const bevisFilId of [borta, docka, nyttId(359)]) await assert.rejects(sagJa(studio, A, { bevisFilId }), felkod('saknas'));
  assert.deepEqual(await rader(admin), fore);
});

test('dubbelt tryck på samma ja ger en rad, och en ny text ger en till', async (t) => {
  const { admin, studio } = await medPersoner(t);
  let forsta: Awaited<ReturnType<typeof sagJa>> | undefined;
  let andra: ReturnType<typeof sagJa> | undefined;
  await medan(studio, async (tx) => {
    forsta = await lamnaSamtycke(tx, { ...JA, personId: A.id, bevisFilId: A.bevis });
  }, async (slapp) => {
    andra = sagJa(studio, A, { nu: efter(1) });
    await iKo(admin);
    slapp();
  });
  assert.equal(forsta?.ny, true);
  assert.deepEqual(await andra, { ...forsta, ny: false });
  const alla = new Set([forsta?.samtyckeId]);
  for (const andrat of [{ textversion: 'text-2' }, { satt: 'film' }, { bevisFilId: null }, { samtycke: 'leverantor' as const }]) {
    const { samtyckeId, ny } = await sagJa(studio, A, andrat);
    assert.equal(ny, true);
    alla.add(samtyckeId);
  }
  assert.equal(alla.size, 5);
  const { rows } = await admin.query('SELECT scope, text_version, how, document_asset_id, given_at, withdrawn_at, recorded_by FROM studio.person_consents WHERE id = $1', [forsta?.samtyckeId]);
  assert.deepEqual(rows, [{
    scope: 'bygga-och-visa', text_version: 'text-1', how: 'papper', document_asset_id: A.bevis, given_at: NU, withdrawn_at: null, recorded_by: KONTO,
  }]);
});

test('en person som raderas får inget bevis och inget nytt ja, och en raderad inte heller', async (t) => {
  const { admin, studio } = await medPersoner(t);
  await sagJa(studio, A);
  await sagJa(studio, B);
  await radera(studio, A);
  const alla: readonly (() => Promise<unknown>)[] = [
    () => gor(studio, (tx) => krav(tx, A)), () => sagJa(studio, A), () => skapa(studio, A),
    () => gor(studio, (tx) => draTillbaka(tx, { personId: A.id, nu: NU })),
  ];
  for (const svar of alla) await assert.rejects(svar(), personFel('person_raderas'));
  // Raderingens sista steg, förbi koden.
  await admin.query("UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1", [A.id]);
  for (const svar of alla) await assert.rejects(svar(), personFel('raderad'));
  await gor(studio, (tx) => krav(tx, B));
});

test('beviset gäller personen, ändamålet och transaktionen, och raderingens bevis går inte att be om', async (t) => {
  const { studio } = await medPersoner(t);
  await sagJa(studio, A);
  let gammalt: Personbevis | undefined;
  await gor(studio, async (tx) => {
    gammalt = await krav(tx, { ...A, id: A.id.toUpperCase() });
    assert.equal((await koaMed(tx, gammalt, 321)).jobb.personId, A.id);
  });
  await assert.rejects(gor(studio, (tx) => koaMed(tx, gammalt!, 322)), felkod('fel_person'));
  await sagJa(studio, A, { samtycke: 'leverantor' });
  await assert.rejects(gor(studio, async (tx) => koaMed(tx, await krav(tx, A, 'leverantor'), 322)), felkod('fel_person'));
  for (const andamal of ['radera', 'toString', '']) {
    await assert.rejects(gor(studio, (tx) => krav(tx, A, andamal as 'bygga')), personFel('felformad', 'andamal'), andamal);
  }
});

test('flera får bevis samtidigt, och den som drar tillbaka eller raderar väntar på dem', async (t) => {
  const { studio } = await medPersoner(t);
  await sagJa(studio, A);
  await medan(studio, (tx) => krav(tx, A), async () => {
    await gor(studio, (tx) => krav(tx, A));
    await vantar(studio, (tx) => draTillbaka(tx, { personId: A.id, nu: NU }), 'tillbaka');
    await vantar(studio, (tx) => borjaRadera(tx, { personId: A.id, namn: A.namn, kvitto: '', kontoId: KONTO, nu: NU }), 'radera');
    await gor(studio, (tx) => taPersonlas(tx, B.id, 'ensamt'));
  });
});

test('en läsande transaktion nekas av allt som skriver, innan databasen får en fråga', async (t) => {
  const { studio } = await medPersoner(t);
  const val = { personId: A.id, kontoId: KONTO, nu: NU };
  const alla: Record<string, (tx: Tx) => Promise<unknown>> = {
    skapaPerson: (tx) => skapaPerson(tx, { ...val, id: A.id, namn: A.namn }),
    lamnaSamtycke: (tx) => lamnaSamtycke(tx, { ...JA, ...val, bevisFilId: null }),
    draTillbaka: (tx) => draTillbaka(tx, val),
    kravPerson: (tx) => krav(tx, A),
    dealerbevis: (tx) => dealerbevis(tx, { dealerId: A.dealer, andamal: 'bygga', nu: NU }),
    borjaRadera: (tx) => borjaRadera(tx, { ...val, namn: A.namn, kvitto: '' }),
    korRadering: (tx) => korRadering(tx, { ...val, jobbId: nyttId(391) }),
    knytPerson: (tx) => knytPerson(tx, { ...val, dealerIds: [A.dealer] }, async () => {}),
  };
  await transaktion(studio, async (tx) => {
    for (const [namn, arbete] of Object.entries(alla)) await assert.rejects(arbete(tx), felkod('ogiltig_transaktion'), namn);
    assert.equal((await tx.query('SELECT 1 AS ett')).rows.length, 1);
  }, { lage: 'las' });
});

test('databasens nej om en person bär aldrig raden', async (t) => {
  const { admin, studio } = await medPersoner(t);
  // En spärr som bara provet har. Drivrutinens eget fel skriver ut hela raden.
  await admin.query('ALTER TABLE studio.persons ADD CONSTRAINT provets_nej CHECK (created_at > now()) NOT VALID');
  const namn = 'Provfigur Dölta';
  const rad = "INSERT INTO studio.persons (slug, label, created_by, created_at) VALUES ('prov', $1, $2, '2020-01-01')";
  await assert.rejects(admin.query(rad, [namn, KONTO]), (fel: unknown) => inspect(fel).includes(namn));
  await assert.rejects(gor(studio, (tx) => skapaPerson(tx, { id: nyttId(303), namn, kontoId: KONTO, nu: new Date(0) })), (fel: unknown) => {
    assert.ok(!(fel instanceof PersonFel) && databasNej('23514', 'provets_nej')(fel));
    return !inspect(fel, { showHidden: true, depth: 9 }).includes(namn);
  });
});
