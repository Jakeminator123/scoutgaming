// Dörren som känner igen beviset för en persons ja, i en riktig PostgreSQL. Ett falskt svar om ett bevis är det farliga felet: då
// kan ett papper med namn och underskrift tas för en vanlig bild. Därför är varje slags bevis ett eget fall, med en egen fil.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering } from '@scout/grund-filer';
import { arSamtyckesbevis, draTillbaka, sparaUnderlag } from '../lagring.ts';
import {
  A, B, databasNej, felkod, gor, KONTO, kor, laggIn, medDealrar, medPersoner, NU, nyDealer, nyFil, nyttId, personFel, radera, rader, sagJa, ta, taFilerna, type Varld,
} from './hjalp.ts';

/** Svaret, som dealerworkern och som studion. Det är samma vem som än frågar. */
async function arBevis({ arbetare, studio }: Varld, filId: string): Promise<boolean> {
  const svar = await gor(arbetare, (tx) => arSamtyckesbevis(tx, filId));
  assert.equal(await gor(studio, (tx) => arSamtyckesbevis(tx, filId)), svar, 'rollerna får olika svar');
  return svar;
}
const bildIUnderlaget = ({ arbetare }: Varld, filId: string): Promise<void> =>
  gor(arbetare, (tx) => sparaUnderlag(tx, { personId: A.id, filId, slag: 'image' }));

test('sant för varje bevis, också när ja:et inte gäller längre eller filen är på väg bort', async (t) => {
  const v = await medPersoner(t);
  const { admin, studio } = v;
  const fil = (nr: number): Promise<string> => nyFil(admin, nyttId(nr), 'personer', A.id);
  const [nyare, aterkallat, leverantor, utkast, iUnderlaget, paVagBort] = [
    await fil(351), await fil(352), await fil(353), await fil(354), await fil(355), await fil(356),
  ];
  await sagJa(studio, A);
  await sagJa(studio, B);
  await sagJa(studio, A, { textversion: 'text-2', bevisFilId: nyare });
  await sagJa(studio, A, { samtycke: 'leverantor', bevisFilId: aterkallat });
  await gor(studio, (tx) => draTillbaka(tx, { personId: A.id, nu: NU }));
  await sagJa(studio, A, { samtycke: 'leverantor', bevisFilId: leverantor });
  await sagJa(studio, A, { textversion: 'utkast-1', bevisFilId: utkast });
  await sagJa(studio, A, { textversion: 'text-3', bevisFilId: iUnderlaget });
  await bildIUnderlaget(v, iUnderlaget);
  await sagJa(studio, A, { textversion: 'text-4', bevisFilId: paVagBort });
  await gor(studio, (tx) => begarRadering(tx, { ids: [paVagBort] }));
  // Koden sparar aldrig en docka som bevis. Databasen hindrar det inte, och då är den ändå beviset.
  const docka = await nyFil(admin, nyttId(357), 'dockor', A.id);
  await laggIn(admin, 'studio.person_consents', {
    person_id: A.id, scope: 'bygga-och-visa', text_version: 'text-5', how: 'papper', document_asset_id: docka, given_at: NU, recorded_by: KONTO,
  });

  const fore = await rader(admin);
  const alla: readonly (readonly [string, string])[] = [
    ['ett ja som har ersatts av ett nytt', A.bevis], ['det nya ja:et', nyare], ['ett återkallat ja', aterkallat], ['ett ja till leverantören', leverantor],
    ['ett ja till ett utkast', utkast], ['ett bevis som också ligger i underlaget', iUnderlaget], ['ett bevis som är begärt bort', paVagBort],
    ['grannens', B.bevis], ['id:t i versaler', A.bevis.toUpperCase()], ['en docka, förbi koden', docka],
  ];
  for (const [vad, id] of alla) assert.equal(await arBevis(v, id), true, vad);
  assert.deepEqual(await rader(admin), fore, 'dörren ändrar inget');
});

test('falskt för allt annat, också personens egen bild med samma slag och märke', async (t) => {
  const v = await medPersoner(t);
  const { admin, studio } = v;
  await sagJa(studio, B);
  await nyDealer(admin, A, A.id);
  const bild = await nyFil(admin, nyttId(351), 'personer', A.id);
  const film = await nyFil(admin, nyttId(352), 'filmklipp', A.id);
  // Ja:et sparas utan sin fil. Då är filen en vanlig fil av slaget personer.
  await sagJa(studio, A, { bevisFilId: null });
  for (const [vad, id] of [
    ['personens bild', bild], ['filen som inget ja pekar på', A.bevis], ['en docka', A.docka], ['en publik fil', A.dator], ['en film', film], ['ett okänt id', nyttId(359)],
  ] as const) assert.equal(await arBevis(v, id), false, vad);
  await bildIUnderlaget(v, bild);
  assert.equal(await arBevis(v, bild), false, 'bilden i underlaget');
  // Samma fil blir beviset i samma stund som ett ja pekar på den, och bilden är fortfarande ingen.
  await sagJa(studio, A);
  assert.deepEqual([await arBevis(v, A.bevis), await arBevis(v, bild)], [true, false]);
});

test('raderingen av en person: sant tills filen är borta, och grannens bevis är sant hela vägen', async (t) => {
  const v = await medDealrar(t);
  const { admin, studio, arbetare } = v;
  const svaret = async (): Promise<unknown> => [await arBevis(v, A.bevis), await arBevis(v, B.bevis)];
  assert.deepEqual(await svaret(), [true, true], 'före trycket');
  const { jobbId } = await radera(studio, A);
  assert.deepEqual(await svaret(), [true, true], 'alla ja är återkallade');
  await ta(arbetare, 'radera-person');
  await kor(arbetare, A, jobbId);
  assert.deepEqual(await svaret(), [true, true], 'filen är begärd bort');
  await taFilerna(arbetare, A);
  const { rows } = await admin.query('SELECT FROM studio.person_consents WHERE document_asset_id = $1', [A.bevis]);
  assert.equal(rows.length, 1, 'raden om ja:et står kvar');
  assert.deepEqual(await svaret(), [false, true], 'filen är borta');
  assert.equal((await kor(arbetare, A, jobbId)).klar, true);
  assert.deepEqual(await svaret(), [false, true], 'personen är raderad');
});

test('ett fel blir aldrig falskt: den som inte får ett svar får ett fel', async (t) => {
  const { som, studio } = await medDealrar(t);
  const beviset = (tx: Tx): Promise<boolean> => arSamtyckesbevis(tx, A.bevis);
  for (const roll of ['webb', 'spelserver', 'lasning'] as const) await assert.rejects(gor(som(roll), beviset), databasNej('42501'), roll);

  const hemligt = 'Provfigur-fil';
  for (const fel of [hemligt, `${A.bevis} ${hemligt}`, null, undefined]) {
    await assert.rejects(gor(studio, (tx) => arSamtyckesbevis(tx, fel as string)), (orsak: unknown) =>
      personFel('felformad', 'filId')(orsak) && !inspect(orsak, { showHidden: true }).includes(hemligt), String(fel));
  }

  await assert.rejects(transaktion(studio, beviset, { lage: 'las' }), felkod('ogiltig_transaktion'), 'en läsande transaktion');
  let gammal: Tx | undefined;
  assert.equal(await gor(studio, (tx) => beviset(gammal = tx)), true);
  await assert.rejects(beviset(gammal!), felkod('ogiltig_transaktion'), 'en stängd transaktion');
  const utanRad = { lage: 'skriv', query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Tx;
  await assert.rejects(beviset(utanRad), felkod('otillganglig'), 'ett svar utan rad');
});
