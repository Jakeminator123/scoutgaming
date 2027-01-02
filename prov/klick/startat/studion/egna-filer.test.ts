// Egna filer i den grå studion, steg 4 genom den startade webben: egna filmklipp, Prova egen docka och Prova eget bord. Filerna
// stannar på datorn och laddas aldrig upp. Sist ett klipp som beställs från kartan i steg 3, som inte ryms i studion.test.ts:
// node verktyg/prov.ts prov/klick/startat/studion/egna-filer.test.ts
// Filen går i jobbet klick-studion-4. Var ett nytt fall läggs står i prov/klick/LAS-MIG.md. Här finns ingen person, och ingen dealer är
// inlagd förrän i det sista fallet. Filen startar sitt eget. Lösenorden finns bara i minnet, och inget fel får visa dem.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { fyllOchSkicka, riktiga, startaProvet } from '../sidan/allt.ts';
import { GRA_STUDION, oppnaRaden, vantaPaScenen } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { provaBestallPaKartan } from './bestall-pa-kartan.ts';
import { provaEgenDocka } from './egen-docka.ts';
import { provaEgetBord } from './eget-bord.ts';
import { laggInProvdockan } from './lagg-ut.ts';

/** Egna portar, så att de andra filerna som startar allt kan köra samtidigt. Fem arbetskopior får plats. */
const PORTAR = [4640, 4645, 4650, 4655, 4660];
const { igang, adress, scout, fonster, framme, pool } = await startaProvet({ port: PORTAR });

test('egna filmklipp i den grå studion: Film öppnar rutan, en fil av fel slag får en rad, och Docka tömmer den', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await sida.goto(`${adress}${GRA_STUDION}`);
  await vantaPaScenen(sida, FASTA[0].id);
  const rutan = sida.getByRole('heading', { name: 'Prova egna filmklipp' });
  await oppnaRaden(sida, 'Dealer');
  assert.equal(await rutan.count(), 0);
  await sida.getByRole('radio', { name: 'Film', exact: true }).check();
  await rutan.waitFor();
  await sida.waitForURL((nu) => nu.searchParams.get('dealer') === 'film');

  await sida.locator('input[type="file"][accept*="mp4"]').setInputFiles({ name: 'P4C1 anteckning.mp4', mimeType: 'video/mp4', buffer: Buffer.from('ingen film') });
  const raden = sida.getByRole('list', { name: 'Dina klipp' }).getByRole('listitem');
  // Hela meningen: filnamnet syns redan medan filen läses, och då saknas knappen Spela också.
  await raden.filter({ hasText: 'Filen är inte en film i formatet MP4.' }).waitFor();
  assert.match(await raden.innerText(), /P4C1 anteckning\.mp4/);
  assert.equal(await raden.getByRole('button', { name: /^Spela/ }).count(), 0);
  await sida.setViewportSize({ width: 320, height: 700 });
  assert.deepEqual(await brister(sida), []);
  assert.ok(!sida.url().includes('anteckning'));

  await sida.getByRole('radio', { name: 'Docka', exact: true }).check();
  assert.equal(await rutan.count(), 0);
  await sida.getByRole('radio', { name: 'Film', exact: true }).check();
  await rutan.waitFor();
  assert.equal(await raden.count(), 0);
  assert.deepEqual(riktiga(fel), []);
});

test('steg 4: en egen docka provas med bara tangentbordet i 390 punkter: den delar en hel hand, en trasig fil får ett skäl, och inget laddas upp', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaEgenDocka(sida, adress, () => riktiga(fel));
});

test('steg 4: ett eget bord provas med bara tangentbordet i 390 punkter: fel höjd får sitt skäl, en hel hand delas på ett som passar, och inget laddas upp', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaEgetBord(sida, adress, () => riktiga(fel));
});

// Sist i filen: fallen ovan räknar med att ingen dealer är inlagd. Kartdockan får rörelserna ur startinnehållets lista, som läggs in
// under inloggningen.
test('steg 3: Gör klar från kartan med bara tangentbordet, två Enter ger ett jobb, och ett hål utan väg säger varför', async (t) => {
  const loggaIn = async () => {
    const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
    t.after(stangFonster);
    await fyllOchSkicka(sida, scout.namn, scout.losenord);
    await framme(sida, '/logga-in/roll');
    return { sida, fel };
  };
  const [{ sida, fel }] = await Promise.all([loggaIn(), laggInProvdockan(igang, pool)]);
  await provaBestallPaKartan(sida, adress, pool);
  assert.deepEqual(riktiga(fel), []);
});
