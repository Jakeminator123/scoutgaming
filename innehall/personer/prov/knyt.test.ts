// En dealer som får sin person i efterhand, med sina filer, i en riktig PostgreSQL som rollen studio.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import type { Databaspool, Tx } from '@scout/grund-databas';
import { knytPerson, raderingsfoljd, type SkrivDealerperson, taDealerlas, taPersonlas } from '../lagring.ts';
import {
  A, B, databasNej, gor, iKo, kopiera, ledigt, medan, medDealrar, medPersoner, NU, nyBakning, nyDealer, nyFil, nyRorelse, nyttId, personFel, rader, sagJa, vantar,
} from './hjalp.ts';

/** Två dealrar utan person. */
const FRI = { dealer: nyttId(325), docka: nyttId(335), dator: nyttId(345) };
const ANNAN = { dealer: nyttId(326), docka: nyttId(336), dator: nyttId(346) };

/** Det som innehall/dockor kommer att göra. */
const skriv: SkrivDealerperson = async (tx, { dealerId, personId }) => {
  await tx.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [personId, dealerId]);
};
const knyt = (studio: Databaspool, dealerIds: readonly string[], skrivning = skriv): Promise<void> =>
  gor(studio, (tx) => knytPerson(tx, { dealerIds, personId: A.id, nu: NU }, skrivning));
const personFor = async (admin: Databaspool, tabell: 'dealers' | 'assets', ids: readonly string[]): Promise<unknown[]> =>
  (await admin.query(`SELECT person_id FROM studio.${tabell} WHERE id = ANY ($1::uuid[]) ORDER BY id`, [ids])).rows.map(({ person_id }) => person_id);

test('dealern och dess privata filer får personen i samma transaktion, och raderingen hittar dem', async (t) => {
  const { admin, studio } = await medDealrar(t);
  await nyDealer(admin, FRI, null);
  await nyDealer(admin, ANNAN, null);
  const fore = await rader(admin);
  for (let tryck = 0; tryck < 2; tryck += 1) {
    await knyt(studio, [FRI.dealer.toUpperCase(), FRI.dealer]);
    assert.deepEqual(await personFor(admin, 'dealers', [FRI.dealer]), [A.id]);
    assert.deepEqual(await personFor(admin, 'assets', [FRI.docka, FRI.dator]), [A.id, null], 'den publika filen kan inte bära en person');
  }
  const { filer, dealrar } = await raderingsfoljd(studio, A.id);
  assert.deepEqual([filer, dealrar], [5, 2]);
  const egna = (alla: readonly string[]): string[] => alla.filter((rad) => ![FRI.dealer, FRI.docka].some((id) => rad.includes(id)));
  assert.deepEqual(egna(await rader(admin)), egna(fore));
});

test('utan samtycke, med en okänd dealer eller utan dealer skrivs inget', async (t) => {
  const { admin, studio } = await medPersoner(t);
  await nyDealer(admin, FRI, null);
  const fore = await rader(admin);
  let skrivna = 0;
  const raknar: SkrivDealerperson = async () => void (skrivna += 1);
  await assert.rejects(knyt(studio, [FRI.dealer], raknar), personFel('samtycke_saknas'));
  await assert.rejects(knyt(studio, [], raknar), personFel('felformad', 'dealerIds'));
  await assert.rejects(knyt(studio, [FRI.dealer, 'x'], raknar), personFel('felformad', 'dealerIds'));
  assert.deepEqual(await rader(admin), fore);
  await sagJa(studio, A);
  await assert.rejects(knyt(studio, [FRI.dealer, nyttId(399)], raknar), personFel('saknas', 'dealerIds'));
  assert.equal(skrivna, 0);
});

test('en dealer som redan är någon annan nekas, också ihop med en fri', async (t) => {
  const { admin, studio } = await medDealrar(t);
  await nyDealer(admin, FRI, null);
  const fore = await rader(admin);
  for (const dealrar of [[B.dealer], [FRI.dealer, B.dealer]]) await assert.rejects(knyt(studio, dealrar), personFel('annan_person', 'dealerIds'));
  assert.deepEqual(await rader(admin), fore);
});

test('skrivs inte varje dealer sparas inget, och skrivningens fel bär aldrig raden', async (t) => {
  const { admin, studio } = await medDealrar(t);
  await nyDealer(admin, FRI, null);
  await nyDealer(admin, ANNAN, null);
  const fore = await rader(admin);
  const baraEn: SkrivDealerperson = async (tx, val) => (val.dealerId === FRI.dealer ? skriv(tx, val) : undefined);
  await assert.rejects(knyt(studio, [FRI.dealer], async () => {}), personFel('annan_person', 'dealerIds'));
  await assert.rejects(knyt(studio, [ANNAN.dealer, FRI.dealer], baraEn), personFel('annan_person', 'dealerIds'));
  const tomt: SkrivDealerperson = async (tx, { dealerId }) => void (await tx.query("UPDATE studio.dealers SET label = '' WHERE id = $1", [dealerId]));
  await assert.rejects(knyt(studio, [FRI.dealer], tomt), (fel: unknown) =>
    databasNej('23514', 'dealers_label_check')(fel) && !inspect(fel, { showHidden: true }).includes(FRI.dealer));
  assert.deepEqual(await rader(admin), fore);
});

test('delar två dealrar en rörelse eller en fil kommer nejet vid commit, och knyts båda samtidigt går det', async (t) => {
  for (const regel of ['motion_copy_follows_dealer', 'file_person_follows_dealer']) {
    const { admin, studio } = await medDealrar(t);
    await nyDealer(admin, FRI, null);
    await nyDealer(admin, ANNAN, null);
    const [rorelse, spar] = [nyttId(371), await nyFil(admin, nyttId(357), 'rorelser', null)];
    await nyRorelse(admin, rorelse, FRI.dealer, spar);
    // Den andra dealern har en bakning gjord ur rörelsen, eller en egen rörelse med samma fil.
    if (regel === 'motion_copy_follows_dealer') await nyBakning(admin, ANNAN.dealer, rorelse, await nyFil(admin, nyttId(358), 'rorelser', null, 'public'));
    else await nyRorelse(admin, nyttId(372), ANNAN.dealer, spar);
    const fore = await rader(admin);
    let framme = false;
    await assert.rejects(gor(studio, async (tx) => {
      await knytPerson(tx, { dealerIds: [FRI.dealer], personId: A.id, nu: NU }, skriv);
      framme = true;
    }), { code: '23514', constraint: regel });
    assert.ok(framme, 'nejet kom före commit');
    assert.deepEqual(await rader(admin), fore, regel);

    await knyt(studio, [ANNAN.dealer, FRI.dealer]);
    assert.deepEqual(await personFor(admin, 'dealers', [FRI.dealer, ANNAN.dealer]), [A.id, A.id]);
    assert.deepEqual(await personFor(admin, 'assets', [FRI.docka, ANNAN.docka, spar]), [A.id, A.id, A.id]);
  }
});

test('en dealer med en fil i paketets rörelser går inte att knyta, också när paketet får filen samtidigt', async (t) => {
  const { admin, studio } = await medDealrar(t);
  await nyDealer(admin, FRI, null);
  await nyDealer(admin, ANNAN, null);
  const [spar, annat] = [await nyFil(admin, nyttId(357), 'rorelser', null), await nyFil(admin, nyttId(358), 'rorelser', null)];
  await nyRorelse(admin, nyttId(371), FRI.dealer, spar);
  await nyRorelse(admin, nyttId(372), ANNAN.dealer, annat);
  const paketet = (tx: Pick<Tx, 'query'>, version: number, fil: string): Promise<unknown> =>
    kopiera(tx, 'studio.motion_versions', "r.version = 1 AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')", { version, asset_id: fil });
  const nej = databasNej('23514', 'file_has_one_person');

  // Dealerns eget spår blir också paketets, som en vanlig ny version.
  await paketet(studio, 2, spar);
  const fore = await rader(admin);
  await assert.rejects(knyt(studio, [FRI.dealer]), nej);
  await assert.rejects(knyt(studio, [ANNAN.dealer, FRI.dealer]), nej, 'ihop med en som går');
  assert.deepEqual(await rader(admin), fore);

  // Knytningen har börjat och väntar på filen när paketets version sparas.
  let svar: Promise<void> | undefined;
  await medan(studio, (tx) => paketet(tx, 3, annat), async () => {
    svar = knyt(studio, [ANNAN.dealer]);
    svar.catch(() => {});
    await iKo(admin);
  });
  await assert.rejects(svar!, nej);
  assert.deepEqual(await rader(admin), fore);
  // En dealer med person får inte heller paketets fil efteråt, eller medan paketet får den.
  const nekad = { code: '23514', constraint: 'file_has_one_person' };
  await assert.rejects(nyRorelse(admin, nyttId(373), A.dealer, spar), nekad);
  const tredje = await nyFil(admin, nyttId(359), 'rorelser', null);
  let raden: Promise<void> | undefined;
  await medan(studio, (tx) => paketet(tx, 4, tredje), async () => {
    raden = nyRorelse(admin, nyttId(374), A.dealer, tredje);
    raden.catch(() => {});
    await iKo(admin);
  });
  await assert.rejects(raden!, nekad);
});

test('knytningen väntar på den som sparar något om dealern, och tar personens lås först', async (t) => {
  const { admin, studio, arbetare } = await medDealrar(t);
  await nyDealer(admin, FRI, null);
  await nyDealer(admin, ANNAN, null);
  const trycket: Parameters<typeof vantar>[1] = (tx) => knytPerson(tx, { dealerIds: [FRI.dealer], personId: A.id, nu: NU }, skriv);
  await medan(arbetare, (tx) => taDealerlas(tx, FRI.dealer, 'delat'), () => vantar(studio, trycket, 'dealerns lås'));
  // Personen först och sedan dealrarna i id-ordning: den som väntar på ett lås håller inte nästa.
  for (const [forst, sedan] of [[(tx: Tx) => taPersonlas(tx, A.id, 'ensamt'), FRI.dealer], [(tx: Tx) => taDealerlas(tx, FRI.dealer, 'ensamt'), ANNAN.dealer]] as const) {
    let svar: Promise<void> | undefined;
    await medan(arbetare, forst, async () => {
      svar = knyt(studio, [ANNAN.dealer, FRI.dealer]);
      svar.catch(() => {});
      await iKo(admin);
      await ledigt(arbetare, (tx) => taDealerlas(tx, sedan, 'ensamt'));
    });
    await svar;
  }
  assert.deepEqual(await personFor(admin, 'dealers', [FRI.dealer, ANNAN.dealer]), [A.id, A.id]);
});
