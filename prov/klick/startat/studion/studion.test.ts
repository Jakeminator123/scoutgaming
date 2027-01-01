// Studion i Chrome, genom den startade webben: de fem stegen, personerna, dealern, kartan, tagningsplanen, och webben när studion
// saknas: node verktyg/prov.ts prov/klick/startat/studion/studion.test.ts
// Ett nytt fall för studion läggs här, men ett för den grå studion i gra-studion.test.ts. Handen med film på steg 4 står här, för
// jobbet med den andra filen har inte plats för den. Chefen och bolaget står i start.test.ts och spelaren i spelaren.test.ts, i ../sidan.
// Varje fil startar sitt eget. Lösenorden finns bara i minnet, och inget fel får visa dem.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { oppnaWebben } from '../../start.ts';
import { laggInFilmdealern } from '../../startprogram/filmdealern.ts';
import { STUDION } from '../../startprogram/matris.ts';
import { extra, fyllOchSkicka, kaknamn, riktiga, sidrubrik, startaProvet } from '../sidan/allt.ts';
import { provaFilmhanden } from './film-hand.ts';
import { provaFilmdealern } from './filmdealern.ts';
import { GRA_STUDION } from '../sidan/gra-studio.ts';
import { KARTSTEGET, provaKartan, provaKartansGrans } from './kartan.ts';
import { provaJustera } from './justera.ts';
import { INPUTSTEGET, provaPersonerna } from './personerna.ts';
import { provaTagningsplanen } from './planen.ts';
import { provaRaderingen } from './raderingen.ts';
import { provaSpelaPaKartan } from './spela-pa-kartan.ts';
import { provaStrecken, utanNekadRadering } from './strecken.ts';
import { provaHandstorlek } from './ta-emot.ts';
import { provaTagningen, provaTagningensGrans } from './tagningen.ts';

/** Egna portar, så att de andra filerna som startar allt kan köra samtidigt. Fem arbetskopior får plats. */
const PORTAR = [4540, 4545, 4550, 4555, 4560];
const { igang, adress, scout, bolagets, kakaFor, oppna, nyttFonster, fonster, framme, loggaUt, pool } = await startaProvet({ port: PORTAR });
const { databas } = igang;

test('studions svar har en enda säkerhetsregel, sparas aldrig, och en adress som inte finns ger 404', async () => {
  const cookie = await kakaFor(scout.namn, scout.losenord);
  const svaret = await fetch(`${adress}${STUDION}`, { headers: { cookie } });
  assert.equal(svaret.status, 200);
  assert.match(svaret.headers.get('cache-control') ?? '', /no-store/);
  // Två regler på samma svar läses som en lista med komma emellan, och då stoppas studions skript.
  assert.match(svaret.headers.get('content-security-policy') ?? '', /^[^,]*'nonce-[^,]*$/);
  await svaret.body?.cancel();
  for (const vag of [`${STUDION}/finns-inte`, '/studion']) assert.equal((await oppna(vag, cookie)).utfall, '404', vag);
});

const STEGEN = ['1-input', '2-docka', '3-rorelser', '4-gra-studio', '5-lagg-ut'] as const;

test('från rollvalet genom studions fem steg, till chefens sidor och tillbaka, och ut, i dator- och telefonbredd', async () => {
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
    await sida.setViewportSize({ width, height });
    const innehall = sida.getByRole('main');
    /** Sidan får plats på bredden, och allt som går att klicka i innehållet leder någonstans. */
    const provaSidan = async (vag: string): Promise<void> => {
      await framme(sida, vag);
      const bredd = await sida.evaluate<number>('document.documentElement.scrollWidth');
      assert.ok(bredd <= width, `${vag} är ${bredd} bred på en skärm som är ${width}`);
      const knappar = await innehall.locator('button:enabled, input, select, textarea').count();
      // Kartan och den grå studion är byggda, och har egna prov av sina knappar.
      if (vag === KARTSTEGET || vag === GRA_STUDION) assert.ok(knappar > 0, `${vag} har inget att välja`);
      // Steg 1 har också egna prov. Innan den första personen finns går bara de tre att trycka på, och de är låsta tills sidans kod är igång.
      else if (vag === INPUTSTEGET) {
        for (const name of ['Ny person', 'Ta emot en docka', 'Ny filmdealer']) await innehall.getByRole('button', { name }).and(sida.locator(':enabled')).waitFor();
        assert.equal(await innehall.locator('button:enabled, input, select, textarea').count(), 3, `${vag} har mer än Ny person, Ta emot en docka och Ny filmdealer att trycka på`);
      } else assert.equal(knappar, 0, `${vag} har en knapp eller ett fält som inget gör`);
      // En rad med ram runt om ser ut som ett val. Då ska den också leda någonstans.
      const utanLank = await innehall.locator('li').evaluateAll((rader) => rader.filter((rad) =>
        rad.ownerDocument.defaultView!.getComputedStyle(rad).borderLeftWidth !== '0px' && rad.querySelector('a') === null).map((rad) => rad.textContent));
      assert.deepEqual(utanLank, [], `${vag} har rader som ser ut att gå att trycka på`);
    };
    await fyllOchSkicka(sida, scout.namn, scout.losenord);
    await framme(sida, '/logga-in/roll');
    await innehall.getByRole('link', { name: /Utvecklare/ }).click();

    await provaSidan(STUDION);
    const forsta = await innehall.innerText();
    assert.match(forsta, /Skapa dealer[^]*Input[^]*Docka[^]*Studion[^]*Rörelser[^]*Grå studio[^]*Lägg ut/);
    await innehall.getByRole('link', { name: 'Skapa dealer', exact: true }).click();
    const rubriker: string[] = [];
    for (const [plats, steg] of STEGEN.entries()) {
      await provaSidan(`${STUDION}/${steg}`);
      rubriker.push(await sidrubrik(sida));
      // Steg 1 och 3 har ingen bild, och steg 4 visar scenen. Steg 2 har en ritad bild innan den första dockan finns, och steg 5 innan det är byggt.
      const byggt = `${STUDION}/${steg}` === GRA_STUDION;
      assert.equal(await innehall.getByRole('img').count(), plats === 0 || plats === 2 || byggt ? 0 : 1, steg);
      assert.equal(await innehall.getByRole('figure', { name: /^Bordet .+ med bakgrunden / }).count(), byggt ? 1 : 0, steg);
      const vidare = innehall.getByRole('link', { name: /^Nästa/ });
      if (plats < STEGEN.length - 1) await vidare.click();
      else assert.equal(await vidare.count(), 0);
    }
    assert.deepEqual(rubriker, ['Input', 'Docka', 'Rörelser', 'Grå studio', 'Lägg ut']);

    await sida.getByRole('link', { name: 'Till chefens sidor' }).filter({ visible: true }).click();
    await framme(sida, '/chef');
    assert.equal(await sidrubrik(sida), 'Översikt');
    const tillStudion = sida.getByRole('link', { name: 'Till studion' }).filter({ visible: true });
    const [knappen, rubriken] = [await tillStudion.boundingBox(), await sida.getByRole('heading', { level: 1 }).boundingBox()];
    const luft = rubriken!.y - knappen!.y - knappen!.height;
    assert.ok(luft >= 24, `${luft} punkter mellan knappen och rubriken i bredden ${width}`);
    await tillStudion.click();
    await framme(sida, STUDION);
    await loggaUt(sida);
    assert.deepEqual(await kaknamn(sida), []);
    assert.deepEqual(riktiga(fel), []);
    await stangFonster();
  }
});

test('studion ryms med dubbel textstorlek på en telefon, och knapparna syns med tvingade färger', async () => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  for (const vag of [STUDION, ...STEGEN.map((steg) => `${STUDION}/${steg}`), '/chef']) {
    // Då försvinner alla fyllningar, och ramen är det enda som visar att det är en knapp.
    await sida.emulateMedia({ forcedColors: 'active' });
    await sida.goto(`${adress}${vag}`);
    const ramar = await sida.locator('a.select-none, button').evaluateAll((knappar) =>
      knappar.map((knapp) => ({ namn: knapp.textContent, ram: knapp.ownerDocument.defaultView!.getComputedStyle(knapp).borderLeftWidth })));
    assert.ok(ramar.length >= 2, `${vag}: ${ramar.length} knappar`);
    assert.deepEqual(ramar.filter(({ ram }) => ram === '0px'), [], vag);
    await sida.emulateMedia({ forcedColors: 'none' });

    await sida.evaluate("document.documentElement.style.fontSize = '200%'");
    for (const width of [320, 390]) {
      await sida.setViewportSize({ width, height: 844 });
      const bredd = await sida.evaluate<number>('document.documentElement.scrollWidth');
      assert.ok(bredd <= width, `${vag} är ${bredd} bred på en skärm som är ${width}`);
      // Namnet får inte klämmas bort av knappen bredvid.
      const namnet = await sida.getByText('Scout prov', { exact: true }).filter({ visible: true }).boundingBox();
      assert.ok(namnet && namnet.width > 100, `${vag}: namnet är ${namnet?.width ?? 0} brett`);
    }
  }
  assert.deepEqual(riktiga(fel), []);
  await stangFonster();
});

test('utloggad på ett av studions steg: ett vidareskick till inloggningen, och ett tillbaka till steget', async () => {
  const steg4 = `${STUDION}/4-gra-studio`;
  const inloggningen = `/logga-in?till=${encodeURIComponent(steg4)}`;
  const { sida, fel, stang: stangFonster } = await fonster('/');
  /** Varje adress som fönstret hämtar som sida, också de som bara skickar vidare. */
  let besokta: string[] = [];
  sida.on('request', (fraga) => {
    if (fraga.isNavigationRequest()) besokta.push(fraga.url().replace(adress, ''));
  });
  await sida.goto(`${adress}${steg4}`);
  assert.deepEqual(besokta, [steg4, inloggningen]);
  besokta = [];
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, steg4);
  assert.equal(await sidrubrik(sida), 'Grå studio');
  assert.deepEqual(besokta, [steg4]);

  // En kaka som inte gäller längre finns kvar hos den som har kopierat den. Den får formuläret, och skickas inte runt.
  const gammal = (await sida.context().cookies()).map(({ name, value }) => `${name}=${value}`).join('; ');
  await loggaUt(sida);
  assert.equal((await oppna(steg4, gammal)).utfall, `307 ${inloggningen}`);
  assert.equal((await oppna(inloggningen, gammal)).utfall, '200');
  await sida.goBack();
  await framme(sida, inloggningen);
  assert.equal(await sida.getByRole('heading', { name: 'Grå studio' }).count(), 0);
  assert.deepEqual(riktiga(fel), []);
  await stangFonster();
});

test('steg 1: Ny person med dubbelklick ger ett kort, texten går att läsa och säga ja till, och namnet står aldrig i en adress', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaPersonerna(sida, adress);
  assert.deepEqual(riktiga(fel), []);
});

test('steg 1: rutan säger vad som försvinner, fel namn låser knappen, och efter Radera för gott blir kortet Raderad', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  t.diagnostic(`raderingen tog ${Math.round(await provaRaderingen(sida, adress))} ms`);
  assert.deepEqual(riktiga(fel), []);
});

test('steg 1: Ny filmdealer med bara tangentbordet ger en dealer, som går att välja under Film i steg 4', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaFilmdealern(sida, adress);
  assert.deepEqual(riktiga(fel), []);
});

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

test('steg 1 och 2: känns händerna inte igen är den närmaste handstorleken vald, och valet når servern', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaHandstorlek(sida, adress, databas);
  assert.deepEqual(riktiga(fel), []);
});

test('steg 4: en hel hand med en filmdealer går klart fast filmen inte går att spela, och bordet blir tomt när man byter dealer mitt i den', async (t) => {
  const { sida, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaFilmhanden(sida, igang);
});

test('utan studions adress säger Utvecklare Kommer och är ingen länk, och /studio ger 404', async () => {
  const attStanga: (() => Promise<void>)[] = [];
  try {
    // Samma bygge och samma databas, som webben i produktionen innan studion finns där.
    const { adress: utan, ytor: bara } = await oppnaWebben({ webb: databas.webb, ca: databas.ca }, attStanga);
    assert.equal(bara.length, 1);
    const { sida, fel, stang: stangFonster } = await nyttFonster(`${utan}/logga-in?${new URLSearchParams({ till: STUDION })}`, { sprak: 'sv-SE' });
    await fyllOchSkicka(sida, scout.namn, scout.losenord);
    await framme(sida, '/logga-in/roll', utan);
    const innehall = sida.getByRole('main');
    assert.match(await innehall.innerText(), /Utvecklare[^]*Kommer/);
    assert.deepEqual(await innehall.getByRole('link').evaluateAll((lankar) => lankar.map((lank) => lank.getAttribute('href'))), ['/chef']);
    await innehall.getByRole('link', { name: /Chef/ }).click();
    await framme(sida, '/chef', utan);
    assert.equal(await sida.getByRole('link', { name: 'Till studion' }).count(), 0);
    assert.deepEqual(riktiga(fel), []);
    await stangFonster();

    // Den som bara har studion stannar i rollvalet, och skickas inte till en sida som inte finns.
    const cookie = await kakaFor(extra('developer'), scout.losenord);
    assert.equal((await oppna('/logga-in', cookie, utan)).utfall, '307 /logga-in/roll');
    const rollvalet = await oppna('/logga-in/roll', cookie, utan);
    assert.equal(rollvalet.utfall, '200');
    assert.doesNotMatch(rollvalet.html, /href="\/studio/);
    for (const vag of [STUDION, `${STUDION}/1-input`]) assert.equal((await oppna(vag, cookie, utan)).utfall, '404', vag);
    // Till dess går alla fem stegen att klicka igenom i visningen, utan konto.
    for (const vag of ['', ...STEGEN.map((steg) => `/${steg}`)]) assert.equal((await oppna(`/visning/studio${vag}`, '', utan)).utfall, '200', vag);
  } finally {
    for (const ett of attStanga.toReversed()) await ett();
  }
});

test('når studion inte sin databas kan den som bara har studion logga ut på felsidan', async () => {
  const attStanga: (() => Promise<void>)[] = [];
  try {
    // Webben fungerar, och skickar till en studio som saknar sin inställning.
    const { adress: trasig } = await oppnaWebben({ webb: databas.webb, studio: '', ca: databas.ca }, attStanga);
    // Både inloggningen och rollvalet leder tillbaka till felsidan, så knappen måste finnas där.
    const cookie = await kakaFor(extra('developer'), scout.losenord);
    for (const vag of ['/logga-in', '/logga-in/roll']) assert.equal((await oppna(vag, cookie, trasig)).utfall, `307 ${STUDION}`, vag);
    assert.equal((await oppna(STUDION, cookie, trasig)).utfall, '500');

    const { sida, stang: stangFonster } = await nyttFonster(`${trasig}/logga-in`, { sprak: 'sv-SE' });
    await fyllOchSkicka(sida, extra('developer'), scout.losenord);
    await framme(sida, STUDION, trasig);
    assert.match(await sidrubrik(sida), /Något\s+gick fel/);
    await loggaUt(sida, '/', trasig);
    assert.deepEqual(await kaknamn(sida), []);
    await stangFonster();
  } finally {
    for (const ett of attStanga.toReversed()) await ett();
  }
});
