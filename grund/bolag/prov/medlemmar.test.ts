// Medlemsraderna: revisionen, den sista administratören och bolagen som en person är med i. Som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@scout/grund-databas';
import { type BolagsAktor, lasOmAktor, skapaInbjudet } from '@scout/grund-konton';
import { ID } from '@scout/prov-fixtur';
import { valjLosenord } from '../aktivering.ts';
import { lasBolagDelat, lasBolagEnsam } from '../bolag.ts';
import { aktiveraMedlemskap, andraMedlem, laggTillMedlem, lasMedlem, lasMedlemmar, minaBolag } from '../medlemmar.ts';
import { bjudIn } from '../team.ts';
import type { BolagsFelKod } from '../typer.ts';
import { avtryck, laser, skriver, URSPRUNG, type Varld, varld } from './hjalp.ts';

const { a: A, b: B, avstangt: AVSTANGT, scout: HUS } = ID.bolag;
const { aAdmin, aLasare, bAdmin, bLasare, avstangtMedlemskap, scout: SCOUT } = ID.konton;
type Till = Parameters<typeof andraMedlem>[2];

/** Läser raden och ändrar den under bolagets lås, som teamet gör. */
const andra = (v: Varld, operatorId: string, kontoId: string, till: Till) =>
  skriver(v, async (tx) => {
    await lasBolagEnsam(tx, operatorId);
    return andraMedlem(tx, { ...(await lasMedlem(tx, operatorId, kontoId))!, operatorId }, till);
  });
const nekas = async (arbete: Promise<unknown>, kod: BolagsFelKod, vad?: string): Promise<void> =>
  assert.rejects(arbete, { name: 'BolagsFel', kod }, vad);

// partner-access-policy:240
test('den sista administratören går inte att sänka eller stänga av, och bara en aktiv administratör räknas', async (t) => {
  const v = await varld(t);
  // En läsare, en avstängd och en inbjuden administratör i samma bolag, och en aktiv i ett annat.
  await v.admin.query("UPDATE identity.operator_memberships SET role = 'admin' WHERE account_id = $1", [avstangtMedlemskap]);
  await v.admin.query("INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'admin', 'invited')", [A, bLasare]);
  const fore = await avtryck(v);
  for (const till of [{ roll: 'member' }, { lage: 'suspended' }] as const) {
    await nekas(andra(v, A, aAdmin, till), 'sista_admin', JSON.stringify(till));
  }
  assert.deepEqual(await avtryck(v), fore);

  // Med en aktiv till går den första att sänka. Då är den nya den sista.
  assert.deepEqual(await andra(v, A, aLasare, { roll: 'admin' }), { kontoId: aLasare, roll: 'admin', lage: 'active', revision: 2 });
  assert.deepEqual(await andra(v, A, aAdmin, { roll: 'member' }), { kontoId: aAdmin, roll: 'member', lage: 'active', revision: 2 });
  for (const till of [{ roll: 'member' }, { lage: 'suspended' }] as const) await nekas(andra(v, A, aLasare, till), 'sista_admin');
  // Den avstängda räknas igen när hon är insläppt.
  assert.equal((await andra(v, A, avstangtMedlemskap, { lage: 'active' })).lage, 'active');
  assert.equal((await andra(v, A, aLasare, { lage: 'suspended' })).lage, 'suspended');
});

test('ett bolag utan administratör går att ändra i, och en läsare får stängas av', async (t) => {
  const v = await varld(t);
  await v.admin.query("INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'member', 'active')", [HUS, bLasare]);
  assert.equal((await andra(v, HUS, bLasare, { lage: 'suspended' })).lage, 'suspended');
  assert.equal((await andra(v, HUS, bLasare, { lage: 'active' })).revision, 3);
  assert.equal((await andra(v, HUS, bLasare, { roll: 'admin' })).roll, 'admin');
});

test('ändringen kräver det ensamma låset och den revision som raden har nu', async (t) => {
  const v = await varld(t);
  const rad = { operatorId: A, kontoId: aLasare, roll: 'member', lage: 'active', revision: 1 } as const;
  const nyRad = { operatorId: A, kontoId: bLasare, roll: 'member', lage: 'active' } as const;
  const fore = await avtryck(v);
  const forsok: readonly [string, BolagsFelKod, (tx: Tx) => Promise<unknown>][] = [
    ['utan lås', 'lagring', async () => {}],
    ['delat lås', 'lagring', (tx) => lasBolagDelat(tx, [A])],
    ['fel bolags lås', 'lagring', (tx) => lasBolagEnsam(tx, B)],
  ];
  for (const [vad, kod, las] of forsok) {
    await nekas(skriver(v, async (tx) => { await las(tx); return andraMedlem(tx, rad, { lage: 'suspended' }); }), kod, vad);
    await nekas(skriver(v, async (tx) => { await las(tx); return laggTillMedlem(tx, nyRad); }), kod, vad);
  }
  const under = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => skriver(v, async (tx) => { await lasBolagEnsam(tx, A); return arbete(tx); });
  // Revisionen går före den sista administratören: den som har en gammal bild ska läsa om först.
  for (const gammal of [{ ...rad, revision: 2 }, { ...rad, kontoId: bLasare }, { ...rad, kontoId: aAdmin, roll: 'admin', revision: 9 }] as const) {
    await nekas(under((tx) => andraMedlem(tx, gammal, { lage: 'suspended' })), 'inaktuell');
  }
  // Rollen och läget tas ur raden i databasen, aldrig ur det som anroparen skickade.
  await nekas(under((tx) => andraMedlem(tx, { ...rad, kontoId: aAdmin }, { lage: 'suspended' })), 'sista_admin');
  await nekas(under((tx) => laggTillMedlem(tx, { ...nyRad, kontoId: aLasare })), 'finns');
  assert.deepEqual(await avtryck(v), fore);

  assert.deepEqual(await under((tx) => laggTillMedlem(tx, nyRad)), { kontoId: bLasare, roll: 'member', lage: 'active', revision: 1 });
  // I den ordning de kom med. Fixturens klocka är 2030, så den nya raden är äldst.
  assert.deepEqual((await lasMedlemmar(v.webb, A)).map(({ kontoId, roll, lage }) => [kontoId, roll, lage]), [
    [bLasare, 'member', 'active'], [aAdmin, 'admin', 'active'], [aLasare, 'member', 'active'], [avstangtMedlemskap, 'member', 'suspended'],
  ]);
  for (const [bolag, konto] of [[B, aAdmin], ['bolag-a', aAdmin], [A, 'a-admin'], ['', '']] as const) {
    assert.equal(await lasMedlem(v.webb, bolag, konto), null);
  }
  assert.deepEqual(await lasMedlemmar(v.webb, 'bolag-a'), []);
});

test('aktiveringen tar kontots alla inbjudningar, i id-ordning, och inget annat', async (t) => {
  const v = await varld(t);
  await v.admin.query(
    `INSERT INTO identity.operator_memberships (operator_id, account_id, role, status, revision) VALUES
       ($1, $4, 'member', 'invited', 3), ($2, $4, 'admin', 'invited', 1), ($3, $5, 'member', 'invited', 1)`,
    [AVSTANGT, B, HUS, avstangtMedlemskap, aLasare],
  );
  assert.deepEqual(await skriver(v, (tx) => aktiveraMedlemskap(tx, avstangtMedlemskap)), [
    { operatorId: B, fore: 1, efter: 2 }, { operatorId: AVSTANGT, fore: 3, efter: 4 },
  ]);
  // Den avstängda raden i bolag A och den andra personens inbjudan är orörda.
  assert.equal((await lasMedlem(v.webb, A, avstangtMedlemskap))?.lage, 'suspended');
  assert.equal((await lasMedlem(v.webb, HUS, aLasare))?.lage, 'invited');
  assert.deepEqual(await skriver(v, (tx) => aktiveraMedlemskap(tx, avstangtMedlemskap)), []);
});

/** En inbjuden rad som är så gammal som tiden säger. Ingen får ändra created_at i efterhand. */
const inbjudenFor = (v: Varld, operatorId: string, kontoId: string, tid: string, roll = 'member'): Promise<unknown> => v.admin.query(
  `INSERT INTO identity.operator_memberships (operator_id, account_id, role, status, created_at)
   VALUES ($1, $2, $3, 'invited', now() - $4::interval)`, [operatorId, kontoId, roll, tid]);

test('aktiveringen hoppar över en inbjudan som har gått ut, om inte samma bolag har skickat en ny länk', async (t) => {
  const v = await varld(t);
  const lankad = (operatorId: string | null, kontoId: string, tid: string, handling = 'account.link_sent'): Promise<unknown> => v.admin.query(
    `INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id, at)
     VALUES ($1, $2, $3, 'account', $4, now() - $5::interval)`, [operatorId, SCOUT, handling, kontoId, tid]);
  // Två gränsfall utan ny länk, och två gamla rader med en ny länk som gäller och en som har gått ut.
  await inbjudenFor(v, A, bLasare, '73 hours 1 minute', 'admin');
  await inbjudenFor(v, AVSTANGT, bLasare, '72 hours 59 minutes');
  await inbjudenFor(v, HUS, bLasare, '90 days');
  await lankad(HUS, bLasare, '80 days');
  await lankad(HUS, bLasare, '1 hour');
  await inbjudenFor(v, B, aLasare, '90 days');
  await lankad(B, aLasare, '74 hours');
  // Ett annat bolags länk, Scouts egen, en annan persons och en annan handling räknas inte.
  for (const [operatorId, kontoId] of [[B, bLasare], [null, bLasare], [A, aLasare], [A, aAdmin]] as const) await lankad(operatorId, kontoId, '0');
  await lankad(A, bLasare, '0', 'account.invited');

  assert.deepEqual((await skriver(v, (tx) => aktiveraMedlemskap(tx, bLasare))).map(({ operatorId }) => operatorId).sort(), [AVSTANGT, HUS].sort());
  assert.deepEqual(await lasMedlem(v.webb, A, bLasare), { kontoId: bLasare, roll: 'admin', lage: 'invited', revision: 1 });
  assert.deepEqual(await skriver(v, (tx) => aktiveraMedlemskap(tx, aLasare)), []);
});

test('ett annat bolags länk väcker inte en gammal inbjudan, och tiden räcker så länge länken gäller', async (t) => {
  const v = await varld(t);
  const epost = 'ny@bolag.example';
  const { konto, lank } = await skriver(v, (tx) => skapaInbjudet(tx, {
    epost, roll: 'operator', skapadAv: SCOUT, nu: new Date(Date.now() - 90 * 86_400_000),
  }));
  await inbjudenFor(v, A, konto.id, '90 days', 'admin');
  const valj = (nyckel: string): Promise<unknown> => valjLosenord(v.app, {
    nyckel, losenord: 'personens eget provord', begaran: new Request(`${URSPRUNG}/api/prov`, { method: 'POST' }),
  });
  await assert.rejects(valj(lank), { kod: 'saknas' });

  const { aktor } = await v.aktor('bAdmin');
  const requestId = aktor.begaran;
  const brev = await skriver(v, (tx) => bjudIn(tx, aktor, { operatorId: B, epost, roll: 'member', requestId }));
  // Höjs länkens tid i konton faller den här raden, och då ska tiden i aktiveraMedlemskap höjas lika mycket.
  const { rows } = await v.admin.query(
    `SELECT t.expires_at - m.created_at BETWEEN interval '71 hours' AND interval '73 hours' AS ryms
     FROM identity.account_tokens t JOIN identity.operator_memberships m USING (account_id) WHERE m.operator_id = $1`, [B]);
  assert.deepEqual(rows, [{ ryms: true }]);

  await valj(brev!.lank);
  const rad = { kontoId: konto.id, revision: 1 };
  assert.deepEqual(await lasMedlem(v.webb, A, konto.id), { ...rad, roll: 'admin', lage: 'invited' });
  assert.deepEqual(await lasMedlem(v.webb, B, konto.id), { ...rad, roll: 'member', lage: 'active', revision: 2 });
});

test('mina bolag: bara aktiva medlemskap i aktiva bolag, i namnordning och med rollen', async (t) => {
  const v = await varld(t);
  await v.admin.query(
    `INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES
       ($1, $4, 'member', 'active'), ($2, $4, 'admin', 'active'), ($3, $4, 'admin', 'invited')`,
    [A, AVSTANGT, HUS, bAdmin],
  );
  const { aktor } = await v.aktor('bAdmin');
  const mina = (vem: typeof aktor) => laser(v, async (tx) => { await lasOmAktor(tx, vem); return minaBolag(tx, vem as BolagsAktor); });
  assert.deepEqual((await mina(aktor)).map(({ id, slug, roll, revision }) => [id, slug, roll, revision]), [
    [A, 'bolag-a', 'member', 1], [B, 'bolag-b', 'admin', 1],
  ]);
  await v.admin.query("UPDATE identity.operator_memberships SET status = 'suspended' WHERE operator_id = $1", [B]);
  assert.deepEqual((await mina(aktor)).map(({ id }) => id), [A]);
  // Aktören ska vara läst i samma transaktion, och Scout är aldrig medlem.
  await assert.rejects(laser(v, (tx) => minaBolag(tx, aktor as BolagsAktor)), { kod: 'lagring' });
  await assert.rejects(minaBolag(v.webb, aktor as BolagsAktor), { kod: 'lagring' });
  await nekas(mina((await v.aktor('scout')).aktor), 'nekad');
});
