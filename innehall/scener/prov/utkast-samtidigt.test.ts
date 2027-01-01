// sparaUtkast med två anslutningar, mot en riktig PostgreSQL.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { borjaRadera, raderingsfoljd } from '@scout/innehall-personer/lagring';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import type { Scenutkast, Sparsvar } from '../format.ts';
import { frysStillbild, lasScenposter, skapaUtkast, sparaUtkast } from '../lagring.ts';
import { laggIn, laggInDelar, nyttId, raden } from './hjalp.ts';
import { iKo, osparad, utfor } from './samtidigt.ts';

const [SCEN, PERSON, DEALER] = [nyttId(1951), nyttId(1952), nyttId(1953)];
const kontoId = ID.konton.scout;
const VALEN: Scenutkast = { dealer: 'docka', bakgrund: 'gron', bord: 'grafit', sko: 'sko-svart', slask: 'slask-svart' };

async function medUtkast(t: TestContext) {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const studio = db.som('studio', { max: 4 });
  await transaktion(studio, (tx) => skapaUtkast(tx, { sceneId: SCEN, namn: 'Provscen', utkast: VALEN, skapadAv: kontoId, nu: NU }));
  const sparad = async () => (await lasScenposter(studio, [SCEN]))[0];
  return { admin: db.admin, studio, sparad };
}
const spara = (andrat: Partial<Scenutkast>, namn = 'Provscen') => (tx: Tx): Promise<Sparsvar> =>
  sparaUtkast(tx, { sceneId: SCEN, namn, utkast: { ...VALEN, ...andrat }, expectedRevision: 1, nu: NU });

test('sparar två flikar på samma revision sparas en, och den andra får krocken med det sparade', async (t) => {
  const { admin, studio, sparad } = await medUtkast(t);
  const forst = await osparad(studio, spara({ bord: 'vinrod' }));
  const sedan = utfor(studio, spara({ bord: 'nattbla' }));
  await Promise.race([iKo(admin, 1), sedan]);
  forst.slapp();
  await forst.klar;
  const scen = { id: SCEN, namn: 'Provscen', utkast: { ...VALEN, bord: 'vinrod' }, revision: 2 };
  assert.deepEqual(await sedan, { utfall: 'krock', scen });
  assert.partialDeepStrictEqual(await sparad(), scen);
});

test('låses scenen medan ett nytt namn sparas väntar sparningen, och namnet stannar i utkastet', async (t) => {
  const { admin, studio } = await medUtkast(t);
  const delar = await laggInDelar(admin);
  const lasning = await osparad(studio, (tx) => frysStillbild(tx, { sceneId: SCEN, version: 1, ...delar, stol: null, stillbild: null, skapadAv: kontoId }));
  const sparning = utfor(studio, spara({}, 'Nytt namn'));
  await Promise.race([iKo(admin, 1), sparning]);
  lasning.slapp();
  await lasning.klar;
  assert.equal((await sparning).scen.namn, 'Nytt namn');
  const { label, draft } = await raden(admin, 'studio.scenes', `id = '${SCEN}'`);
  assert.deepEqual([label, draft], ['Provscen', { ...VALEN, namn: 'Nytt namn' }]);
});

test('en sparning som väntar på raderingen av dealerns person nekas, och utkastet är orört', async (t) => {
  const { admin, studio, sparad } = await medUtkast(t);
  await laggIn(admin, 'studio.persons', { id: PERSON, slug: 'provperson-a', label: 'Provperson A', created_by: kontoId });
  await laggIn(admin, 'studio.dealers', { id: DEALER, kind: 'film', slug: 'filmdealer-prov', label: 'Filmdealer prov', person_id: PERSON });
  const fore = await sparad();
  const { kvitto } = await raderingsfoljd(studio, PERSON);
  const radering = await osparad(studio, (tx) => borjaRadera(tx, { personId: PERSON, namn: 'Provperson A', kvitto, kontoId, nu: NU }));
  const nekas = assert.rejects(utfor(studio, spara({ dealer: DEALER })), (fel) => fel instanceof SakertFel && fel.kod === 'ogiltigt' && fel.status === 422);
  await Promise.race([iKo(admin, 1), nekas]);
  radering.slapp();
  await radering.klar;
  await nekas;
  assert.deepEqual(await sparad(), fore);
});
