// Studion i Chrome, genom den startade webben: de fem stegen, den grå studion, personerna, dealern, kartan och uppladdningen, och
// webben när studion saknas: node verktyg/prov.ts prov/klick/startat/sidan
// Ett nytt fall för studion läggs här. Chefen och bolaget står i start.test.ts och spelaren i spelaren.test.ts, som startar var
// sitt eget. Lösenorden finns bara i minnet, och inget fel får visa dem.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { oppnaWebben } from '../../start.ts';
import { LAGERVAG } from '../../startprogram/fillagret.ts';
import { laggInFilmdealern } from '../../startprogram/filmdealern.ts';
import { STUDION } from '../../startprogram/matris.ts';
import { extra, fyllOchSkicka, kaknamn, riktiga, sidrubrik, startaProvet } from './allt.ts';
import { provaFilmdealern } from './filmdealern.ts';
import { bilden, GRA_STUDION, nyBild, OKANT, sammaBild, sparaBilden, tabbaTill, valdI, valen, vantaPaScenen } from './gra-studio.ts';
import { KARTSTEGET, provaKartan, provaKartansGrans } from './kartan.ts';
import { provaKlickaKort } from './klicka-kort.ts';
import { brister } from './lobbyn.ts';
import { INPUTSTEGET, provaPersonerna } from './personerna.ts';
import { provaTagningsplanen } from './planen.ts';
import { provaRaderingen } from './raderingen.ts';
import { provaSpelaPaKartan } from './spela-pa-kartan.ts';
import { provaTagningen, provaTagningensGrans } from './tagningen.ts';

/** Egna portar, så att de två andra filerna som startar allt kan köra samtidigt. Fem arbetskopior får plats. */
const PORTAR = [4540, 4545, 4550, 4555, 4560];
const { igang, adress, scout, bolagets, skicka, kakaFor, oppna, nyttFonster, fonster, framme, loggaUt, pool } = await startaProvet({ port: PORTAR });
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
const DOCKSTEGET = `${STUDION}/2-docka`;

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
      // Uppladdningen av en egen docka har också ett eget prov. Innan en fil är vald finns bara en knapp.
      else if (vag === DOCKSTEGET) assert.equal(await innehall.getByRole('button', { name: 'Välj fil' }).count(), 1);
      // Steg 1 likaså. Innan den första personen finns går bara de två att trycka på, och de är låsta tills sidans kod är igång.
      else if (vag === INPUTSTEGET) {
        for (const name of ['Ny person', 'Ny filmdealer']) await innehall.getByRole('button', { name }).and(sida.locator(':enabled')).waitFor();
        assert.equal(await innehall.locator('button:enabled, input, select, textarea').count(), 2, `${vag} har mer än Ny person och Ny filmdealer att trycka på`);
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
    await innehall.getByRole('link', { name: /^Börja/ }).click();
    const rubriker: string[] = [];
    for (const [plats, steg] of STEGEN.entries()) {
      await provaSidan(`${STUDION}/${steg}`);
      rubriker.push(await sidrubrik(sida));
      // Steg 1 och 3 är byggda och har ingen bild, och steg 4 är byggt och visar scenen. De andra visar en bild av hur steget ska se ut.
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

test('den grå studion med bara tangentbordet: valen byter bild och adress, och länken ger ett annat konto samma scen', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await sparaBilden(sida);
  await sida.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: adress });
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');

  // Okända id:n ger det vanliga och raden om det. Resten av länken gäller.
  await sida.goto(`${adress}${GRA_STUDION}?bakgrund=finns-inte&sko=finns-inte&bord=${BORDEN[1]!.id}`);
  await vantaPaScenen(sida, FASTA[0].id);
  assert.ok(await sida.getByText(OKANT).isVisible());
  assert.equal(await valdI(sida, 'Välj bord').count(), 1);
  for (const namn of ['Bakgrund', 'Bord']) assert.ok(await sida.getByRole('heading', { name: namn, exact: true }).isVisible(), namn);
  let bild = await bilden(sida);

  const rummen = sida.getByRole('group', { name: 'Välj bakgrund' }).getByRole('radio');
  const forst = await rummen.count();
  await tabbaTill(sida, sida.getByRole('button', { name: 'Visa alla' }), 'Visa alla');
  await sida.keyboard.press('Enter');
  assert.deepEqual([forst, await rummen.count()], [FASTA.length + 8, FASTA.length + RUMMEN.length]);
  // Ett steg bakåt från det första är det sista, som bara syns under Visa alla.
  await tabbaTill(sida, valdI(sida, 'Välj bakgrund'), 'Bakgrunderna');
  await sida.keyboard.press('ArrowUp');
  const { bakgrund } = valen(sida);
  assert.ok(RUMMEN.some(({ id }) => id === bakgrund), `${bakgrund} är inget rum`);
  await vantaPaScenen(sida, bakgrund!);
  bild = await nyBild(sida, bild, 'Bakgrund');
  assert.equal(await sida.getByText(OKANT).count(), 0);

  await tabbaTill(sida, valdI(sida, 'Välj bord'), 'Borden');
  await sida.keyboard.press('ArrowDown');
  bild = await nyBild(sida, bild, 'Bord');
  await tabbaTill(sida, sida.getByRole('button', { name: 'Fler val' }), 'Fler val');
  await sida.keyboard.press('Enter');
  for (const [rubriken, grupp] of [['Sko', 'Skons utseende'], ['Slask', 'Slaskens utseende']] as const) {
    assert.ok(await sida.getByRole('heading', { name: rubriken, exact: true }).isVisible(), rubriken);
    await tabbaTill(sida, valdI(sida, grupp), rubriken);
    await sida.keyboard.press('ArrowRight');
    bild = await nyBild(sida, bild, rubriken);
  }
  const valda = { dealer: 'docka', bakgrund, bord: BORDEN[2]!.id, sko: SKOR[1]!.id, slask: SLASKAR[1]!.id };
  assert.deepEqual(valen(sida), valda);

  // Stegens egna knappar bär inga val, så fliken minns dem.
  for (const vagen of [['Nästa: Lägg ut', 'Tillbaka till Grå studio'], ['Grå studio']]) {
    for (const namn of vagen) await sida.getByRole('link', { name: namn }).click();
    await sida.waitForURL((nu) => nu.searchParams.size === 5);
    await vantaPaScenen(sida, bakgrund!);
    assert.deepEqual(valen(sida), valda, vagen.join(' och '));
  }
  sammaBild(await bilden(sida), bild, 'Tillbaka från nästa steg');

  await tabbaTill(sida, sida.getByRole('button', { name: 'Kopiera länken' }), 'Kopiera länken');
  await sida.keyboard.press('Enter');
  await sida.getByText('Länken är kopierad.').waitFor();
  const lank = await sida.evaluate<string>('navigator.clipboard.readText()');
  assert.equal(lank, sida.url());
  // Utan urklipp står länken i ett fält i stället. Omladdningen efteråt ger tillbaka urklippet.
  await sida.evaluate("Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })");
  await sida.keyboard.press('Enter');
  await sida.getByText('Det gick inte att kopiera länken.').waitFor();
  assert.equal(await sida.getByRole('textbox', { name: 'Kopiera länken härifrån' }).inputValue(), lank);

  await sida.reload();
  await vantaPaScenen(sida, bakgrund!);
  sammaBild(await bilden(sida), bild, 'Efter omladdningen');
  assert.deepEqual(valen(sida), valda);
  assert.deepEqual(riktiga(fel), []);
  await stangFonster();

  // Ett annat konto i ett eget fönster, som också är inloggat.
  const { sida: annan, fel: annanFel, stang: stangAnnan } = await fonster('/logga-in');
  t.after(stangAnnan);
  await fyllOchSkicka(annan, extra('developer'), scout.losenord);
  await framme(annan, STUDION);
  await sparaBilden(annan);
  // Ett program som skickar länken kan lägga till en egen fråga.
  await annan.goto(`${lank}&utm_source=chatt`);
  await vantaPaScenen(annan, bakgrund!);
  sammaBild(await bilden(annan), bild, 'Hos det andra kontot');
  assert.deepEqual(valen(annan), { ...valda, utm_source: 'chatt' });
  assert.equal(await annan.getByText(OKANT).count(), 0);
  // Skon och slasken är inte de vanliga, så de står framme från början.
  assert.ok(await valdI(annan, 'Skons utseende').isVisible());

  // En egen färg, och allt utfällt på en smal telefon.
  await annan.getByRole('button', { name: 'Lägg till' }).click();
  await annan.getByLabel('Egen färg', { exact: true }).and(annan.locator('[type="color"]')).fill('#c86432');
  await vantaPaScenen(annan, 'farg-c86432');
  await nyBild(annan, bild, 'Egen färg');
  await annan.waitForURL((nu) => nu.searchParams.get('bakgrund') === 'farg-c86432');
  await annan.getByRole('button', { name: 'Visa alla' }).click();
  await annan.setViewportSize({ width: 320, height: 700 });
  assert.deepEqual(await brister(annan), []);
  assert.deepEqual(riktiga(annanFel), []);

  // Ett rum som inte går att hämta: den förra bakgrunden ligger kvar, och samma rum går att hämta igen.
  const { id: rum, namn } = RUMMEN.find((ett) => ett.id === 'venedig')!;
  const vagen = `**/lokala-filer/rum/${rum}`;
  await annan.route(vagen, (hamtning) => hamtning.abort());
  await annan.getByRole('radio', { name: namn, exact: true }).check();
  const igen = annan.getByRole('button', { name: 'Försök igen' });
  await igen.waitFor();
  await vantaPaScenen(annan, 'farg-c86432');
  await annan.unroute(vagen);
  await igen.click();
  await vantaPaScenen(annan, rum);
  assert.equal(await igen.count(), 0);

  // På en telefon syns scenen medan man väljer, också långt ned i listan, och den täcker inte det man väljer.
  await annan.setViewportSize({ width: 390, height: 844 });
  await annan.getByRole('group', { name: 'Välj bord' }).getByRole('radio').last().focus();
  await annan.keyboard.press('ArrowUp');
  const [scenen, valt] = [(await annan.locator('canvas[data-scen]').boundingBox())!, (await valdI(annan, 'Välj bord').boundingBox())!];
  assert.ok(scenen.y >= 0 && scenen.height > 250, `Scenen börjar på ${scenen.y} och är ${scenen.height} hög`);
  assert.ok(valt.y >= scenen.y + scenen.height && valt.y + valt.height <= 844, `Valet är på ${valt.y}, och scenen slutar på ${scenen.y + scenen.height}`);
  // Visa som, Kopiera länken och resten står efter valen där, och Tab går dit i samma ordning.
  for (const namn of ['Fler val', 'Visa mer']) {
    await annan.keyboard.press('Tab');
    while (await annan.evaluate("document.activeElement.type === 'radio'")) await annan.keyboard.press('Tab');
    assert.equal(await annan.evaluate("document.activeElement.textContent"), namn);
  }
  await annan.keyboard.press('Tab');
  assert.ok(await valdI(annan, 'Visa som').evaluate((en) => en === en.ownerDocument.activeElement));
  await stangAnnan();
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

test('en egen docka laddas upp genom webben och studion, går att hämta i delar, och nekas utan rätten eller med en person', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await sida.goto(`${adress}${DOCKSTEGET}`);
  const innehall = Buffer.from('glTF en påhittad docka');
  await sida.locator('input[type="file"]').setInputFiles({ name: 'pahittad.glb', mimeType: '', buffer: innehall });
  const laddaUpp = sida.getByRole('button', { name: 'Ladda upp' });
  // Ja är förvalt, och ingen person finns att välja.
  assert.ok(await laddaUpp.isDisabled());
  await sida.getByRole('radio', { name: 'Nej', exact: true }).check();
  const slutet = sida.waitForResponse((svaret) => svaret.url().endsWith('/klar'));
  await laddaUpp.click();
  const { fil } = (await (await slutet).json()) as { fil: { id: string; bytes: number } };
  await sida.getByText('Filen är mottagen.').waitFor();
  assert.deepEqual(riktiga(fel), []);

  const filen = `${adress}${STUDION}/api/fil/${fil.id}`;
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

test('den grå studion nekar ett konto utan utvecklarens vy, också med val i adressen', async () => {
  const cookie = await kakaFor(extra('chief'), scout.losenord);
  for (const fraga of ['', `?bakgrund=${RUMMEN[0]!.id}`, '?bakgrund=finns-inte', '?bord=a&bord=b&utm_source=chatt']) {
    const { utfall, html } = await oppna(`${GRA_STUDION}${fraga}`, cookie);
    assert.equal(utfall, '403', fraga);
    assert.ok(!html.includes('/lokala-filer/') && !html.includes(RUMMEN[0]!.namn), `${fraga}: svaret bär valen`);
  }
  // Den som har vyn nekas aldrig för en fråga för mycket. Ett val som står två gånger ger förvalet och raden om det.
  const utvecklarens = await kakaFor(extra('developer'), scout.losenord);
  for (const [fraga, rad] of [['?bakgrund=venedig&utm_source=chatt', false], ['?bakgrund=venedig&bord=vinrod&bord=grafit', true]] as const) {
    const { utfall, html } = await oppna(`${GRA_STUDION}${fraga}`, utvecklarens);
    assert.deepEqual([utfall, html.includes(`>${OKANT}<`)], ['200', rad], fraga);
  }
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

test('steg 4: ett kort till plats 1, 4 och 7 med bara tangentbordet, inget hämtas före trycket, och en rörelse som saknas stör inte sidan', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaKlickaKort(sida, adress, () => riktiga(fel));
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
