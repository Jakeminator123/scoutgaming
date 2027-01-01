// Dealern i studion, genom den startade webben: dockan från steg 1 till steg 2, rörelseprovet och Godkänn dealern, kartan, Justera och
// tagningarna på steg 3, tagningsplanen, och film i den grå studion på steg 4: node verktyg/prov.ts prov/klick/startat/studion/dealern.test.ts
// Filen går i jobbet klick-studion-3. Var ett nytt fall läggs står i prov/klick/LAS-MIG.md. Här finns ingen person, och ingen dealer
// före det första fallet som lägger in en. Filen startar sitt eget. Lösenorden finns bara i minnet, och inget fel får visa dem.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { LAGERVAG } from '../../startprogram/fillagret.ts';
import { laggInFilmdealern } from '../../startprogram/filmdealern.ts';
import { STUDION } from '../../startprogram/matris.ts';
import { extra, fyllOchSkicka, riktiga, startaProvet } from '../sidan/allt.ts';
import { GRA_STUDION, vantaPaScenen } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { FILMDEALERN, provaFilmhanden } from './film-hand.ts';
import { provaJustera } from './justera.ts';
import { provaKartan, provaKartansGrans } from './kartan.ts';
import { INPUTSTEGET } from './personerna.ts';
import { provaTagningsplanen } from './planen.ts';
import { provaRorelseprovet } from './rorelseprovet.ts';
import { provaRorelserna } from './rorelserna.ts';
import { provaSpelaPaKartan } from './spela-pa-kartan.ts';
import { provaStrecken, utanNekadRadering } from './strecken.ts';
import { DOCKSTEGET, gronDocka, provaHandstorlek, provaTaEmot } from './ta-emot.ts';
import { provaTagningen, provaTagningensGrans } from './tagningen.ts';
import { provaFilmklippet } from './valen-pa-kartan.ts';

/** Egna portar, så att de andra filerna som startar allt kan köra samtidigt. Fem arbetskopior får plats. */
const PORTAR = [4615, 4620, 4625, 4630, 4635];
const { igang, adress, scout, bolagets, skicka, kakaFor, oppna, fonster, framme, pool } = await startaProvet({ port: PORTAR });
const { databas } = igang;

test('steg 3: summan är stadiernas, en ruta väljs med bara tangentbordet, ett hål säger varför, och ett bolag ser inget', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaKartan(sida, adress);
  await provaKartansGrans(oppna, await kakaFor(bolagets.namn, bolagets.losenord));
  assert.deepEqual(riktiga(fel), []);
});

test('steg 3: det valda klippet och dess grannar spelas med dockan, inget hämtas före trycket, och en rörelse som saknas stör inte kartan', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaSpelaPaKartan(sida, adress, () => riktiga(fel));
});

test('steg 3: Justera med bara tangentbordet: handen flyttas, talet säger vad som blev, Ångra och Klar, och inget sparas', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaJustera(sida, adress);
  assert.deepEqual(riktiga(fel), []);
});

test('en egen docka laddas upp genom webben och studion, går att hämta i delar, och nekas utan rätten eller med en person', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await sida.goto(`${adress}${INPUTSTEGET}`);
  await sida.getByRole('button', { name: 'Ta emot en docka' }).click();
  const rutan = sida.getByRole('dialog');
  await rutan.getByLabel('Namn').fill('Provdocka B');
  const innehall = gronDocka();
  await rutan.locator('input[type="file"]').setInputFiles({ name: 'pahittad.glb', mimeType: '', buffer: innehall });
  await rutan.getByText('Filen klarade kontrollen.').waitFor();
  const taEmot = rutan.getByRole('button', { name: 'Ta emot', exact: true });
  // Ja är förvalt, och ingen person finns att välja.
  assert.ok(await taEmot.isDisabled());
  await rutan.getByRole('radio', { name: 'Nej', exact: true }).check();
  await taEmot.click();
  // Servern har sagt ja till filen och till dockan, och filens id står i adressen.
  await sida.waitForURL((nu) => nu.pathname === DOCKSTEGET);
  const fil = new URL(sida.url()).searchParams.get('fil');
  await sida.getByRole('heading', { name: 'Provdocka B' }).waitFor();
  assert.deepEqual(riktiga(fel), []);

  const filen = `${adress}${STUDION}/api/fil/${fil}`;
  const cookie = await kakaFor(extra('developer'), scout.losenord);
  const del = await fetch(filen, { headers: { cookie, range: 'bytes=0-3' } });
  assert.deepEqual([del.status, del.headers.get('content-range'), await del.text()], [206, `bytes 0-3/${innehall.length}`, 'glTF']);
  assert.match(del.headers.get('content-security-policy') ?? '', /^default-src 'none'[^,]*sandbox$/);
  assert.equal((await fetch(filen)).status, 401);
  assert.equal((await fetch(filen, { headers: { cookie: await kakaFor(extra('chief'), scout.losenord) } })).status, 403);

  // Värden skrivs om på vägen till studion, men aldrig ursprunget. Grinden för personer är stängd när ingen har öppnat den.
  const fraga = { slag: 'dockor', person: null, sha256: createHash('sha256').update(innehall).digest('hex'), bytes: innehall.length, typ: 'model/gltf-binary' };
  const begar = async (kropp: object, huvuden: Record<string, string> = {}): Promise<[number, Record<string, unknown>]> => {
    const svaret = await skicka(`${STUDION}/api/filer/tillstand`, kropp, { cookie, ...huvuden });
    return [svaret.status, (await svaret.json()) as Record<string, unknown>];
  };
  const [ja, tillstand] = await begar(fraga);
  assert.equal(ja, 200);
  assert.ok(String(tillstand.adress).startsWith(`${adress}${LAGERVAG}/dockor/`));
  for (const [kropp, huvuden] of [[{ ...fraga, person: randomUUID() }, {}], [fraga, { origin: 'https://annan.example' }]] as const) {
    const [nej, { kod }] = await begar(kropp, huvuden);
    assert.deepEqual([nej, kod], [403, 'nekad']);
  }
});

test('steg 1 och 2: en trasig docka får sin mening, en grön tas emot med bara tangentbordet, och hon står stilla bakom bordet också efter en omladdning', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaTaEmot(sida, adress);
  assert.deepEqual(riktiga(fel), []);
});

test('steg 1 och 2: känns händerna inte igen är den närmaste handstorleken vald, och valet når servern', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaHandstorlek(sida, adress, databas);
  assert.deepEqual(riktiga(fel), []);
});

test('steg 2: rörelserna görs klara med förlopp, Avbryt säger hur många som blev klara, och två tryck på Försök igen ger ett jobb', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaRorelserna(sida, adress, pool, scout.namn);
  assert.deepEqual(riktiga(fel), []);
});

// Dockan som den egna dockan ovan lämnade in. Den är kontrollerad sedan dess, så fallet väntar inte på dealerworkern.
test('steg 2: dockan får sina tre bockar med bara tangentbordet, två tryck på Godkänn dealern ger ett godkännande, och det står kvar efter en omladdning', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaRorelseprovet(sida, adress, 'Provdocka B');
  assert.deepEqual(riktiga(fel), []);
});

test('egna filmklipp i den grå studion: Film öppnar rutan, en fil av fel slag får en rad, och Docka tömmer den', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await sida.goto(`${adress}${GRA_STUDION}`);
  await vantaPaScenen(sida, FASTA[0].id);
  const rutan = sida.getByRole('heading', { name: 'Prova egna filmklipp' });
  assert.equal(await rutan.count(), 0);
  await sida.getByRole('radio', { name: 'Film', exact: true }).check();
  await rutan.waitFor();
  await sida.waitForURL((nu) => nu.searchParams.get('dealer') === 'film');

  await sida.locator('input[type="file"]').setInputFiles({ name: 'P4C1 anteckning.mp4', mimeType: 'video/mp4', buffer: Buffer.from('ingen film') });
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

test('tagningsplanen: från studions första sida, byte till filmdealern visar direktiven, och inget går att köpa, också i 390 punkter', async (t) => {
  await laggInFilmdealern(igang);
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaTagningsplanen(sida, adress);
  assert.deepEqual(riktiga(fel), []);
});

test('steg 3: Ladda upp en tagning med bara tangentbordet, en trasig film ger en mening, en som duger köas, och en tagning visar sina bilder och snitt', async (t) => {
  await laggInFilmdealern(igang);
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  const vag = await provaTagningen(sida, adress, pool, scout.namn);
  await provaTagningensGrans(oppna, await kakaFor(bolagets.namn, bolagets.losenord), vag);
  assert.deepEqual(riktiga(fel), []);
});

test('steg 3: ett streck flyttas, skarven spelas och flytten ligger kvar, och tagningen raderas först när inget klipp använder den', async (t) => {
  await laggInFilmdealern(igang);
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaStrecken(sida, adress, pool, scout.namn, () => riktiga(fel));
  assert.deepEqual(utanNekadRadering(riktiga(fel)), []);
});

test('steg 4: en hel hand med en filmdealer går klart fast filmen inte går att spela, och bordet blir tomt när man byter dealer mitt i den', async (t) => {
  const { sida, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaFilmhanden(sida, igang);
  await provaFilmklippet(sida, adress, FILMDEALERN);
});
