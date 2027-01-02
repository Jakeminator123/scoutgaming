// Det som studion bygger en scen av: lasStudioval, som rollen studio.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { MATT } from '@scout/innehall-bord/matt';
import { lasStudioval } from '../lagring.ts';
import { adress, BAKGRUND, baraPublikt, bordet, laggIn, medScener, nyFil, nyttBord, nyttId, nyttRum, nyttTillbehor, raden, taBortFil } from './hjalp.ts';

const namnen = (lista: readonly { readonly namn: string }[]): string[] => lista.map(({ namn }) => namn);

test('alla rum, bord, skor och slaskar är med, i namnens ordning och sedan efter id', async (t) => {
  const { pool, studio } = await medScener(t);
  // Skrivs in i fel ordning. Rum 9 ska stå före Rum 10, och två med samma namn efter id.
  for (const [nr, label, kind, colour] of [[1410, 'Rum 10', 'studio', null], [1403, 'Rum 9', 'farg', GRONT], [1402, 'Rum 9', 'studio', null]] as const) {
    await laggIn(pool, 'studio.backgrounds', { id: nyttId(nr), label, kind, colour });
  }
  const bord2 = await nyttBord(pool, 1420, { label: 'Bord 2' });
  await nyFil(pool, nyttId(1422), 'bord', 'prov/bordet.glb', 'public');
  const bord3 = await nyttBord(pool, 1421, { label: 'Bord 3', asset_id: nyttId(1422) });
  const sko = await nyttTillbehor(pool, 1430, 'sko');
  await nyttTillbehor(pool, 1432, 'stol');

  const { bakgrunder, bord, skor, slaskar, ...mer } = await lasStudioval(studio, adress);
  assert.deepEqual(mer, {});
  const fixturens = async (nr: 1 | 2) => {
    const { id } = await raden(pool, 'studio.backgrounds', `label = 'Bakgrund ${nr}'`);
    return { id, namn: `Bakgrund ${nr}`, bild: `/blob/prov/bakgrund-${nr}.webp`, visning: BAKGRUND[nr] };
  };
  // Hela svaret jämförs, så att en källa, en licens eller en person som följer med fäller provet.
  assert.deepEqual(bakgrunder, [
    await fixturens(1), await fixturens(2),
    { id: nyttId(1402), namn: 'Rum 9', bild: null, visning: { slag: 'studio' } },
    { id: nyttId(1403), namn: 'Rum 9', bild: null, visning: { slag: 'farg', farg: GRONT } },
    { id: nyttId(1410), namn: 'Rum 10', bild: null, visning: { slag: 'studio' } },
  ]);
  const { id: bord1 } = await raden(pool, 'studio.table_designs', "label = 'Bord 1'");
  assert.deepEqual(bord, [
    { bord: bordet(bord1), fil: null },
    { bord: { ...bordet(bord2), namn: 'Bord 2' }, fil: null },
    { bord: { ...bordet(bord3), namn: 'Bord 3' }, fil: '/public/prov/bordet.glb' },
  ]);
  assert.deepEqual(namnen(skor), ['Sko 1', 'Tillbehör 1430']);
  assert.deepEqual(skor[1], { id: sko.id, namn: 'Tillbehör 1430', slag: 'sko', form: MATT.form });
  assert.deepEqual(namnen(slaskar), ['Slask 1']);
});

test('bilden är telefonens när den finns, annars den stora, och ett rum utan stor bild är inte med', async (t) => {
  const { pool, studio } = await medScener(t);
  await nyttRum(pool, 1500);
  const rummet = async () => {
    const rum = (await lasStudioval(studio, baraPublikt)).bakgrunder.find(({ namn }) => namn === 'Rum 1500');
    return rum && { bild: rum.bild, visning: 'bild' in rum.visning ? [rum.visning.bild, rum.visning.telefonbild] : null };
  };
  const [stor, telefon] = ['/public/prov/1500-dator.webp', '/public/prov/1500-telefon.webp'];
  assert.deepEqual(await rummet(), { bild: telefon, visning: [stor, telefon] });
  await taBortFil(pool, 'prov/1500-telefon.webp');
  assert.deepEqual(await rummet(), { bild: stor, visning: [stor, null] });
  await taBortFil(pool, 'prov/1500-dator.webp');
  assert.equal(await rummet(), undefined);
});

test('en privat fil och en fil på väg bort får ingen adress', async (t) => {
  const { pool, studio } = await medScener(t);
  // Fixturens egna bilder ligger i det privata lagret.
  await nyttRum(pool, 1500, 'blob');
  await nyttRum(pool, 1510);
  for (const [nr, store] of [[1520, 'blob'], [1530, 'public']] as const) {
    await nyFil(pool, nyttId(nr + 1), 'bord', `prov/${nr}.glb`, store);
    await nyttBord(pool, nr, { asset_id: nyttId(nr + 1) });
  }
  const lasta = async () => {
    const { bakgrunder, bord } = await lasStudioval(studio, baraPublikt);
    return { rum: namnen(bakgrunder), bord: bord.map(({ bord: { namn }, fil }) => [namn, fil]) };
  };
  assert.deepEqual(await lasta(), { rum: ['Rum 1510'], bord: [['Bord 1', null], ['Bord 1520', null], ['Bord 1530', '/public/prov/1530.glb']] });
  await taBortFil(pool, 'prov/1530.glb');
  assert.deepEqual((await lasta()).bord, [['Bord 1', null], ['Bord 1520', null], ['Bord 1530', null]]);
});

test('rollen webb nekas', async (t) => {
  const { webb } = await medScener(t);
  await assert.rejects(lasStudioval(webb, adress), { code: '42501' });
});
