// Den grå studion i Chrome, steg 4 genom den startade webben: valen med tangentbordet, ett nekat konto, ett kort som klickas, en hel
// hand med dockan, Prova egen docka, att spara en scen och lägga ut den, och Dina dealrar: node verktyg/prov.ts prov/klick/startat/studion/gra-studion.test.ts
// Här finns ingen person, och en filmdealer bara i det sista fallet: egna filmklipp, handen med film och en docka som tas emot står i dealern.test.ts. Resten av
// studion står i studion.test.ts. Var och en startar sitt eget. Var ett nytt fall läggs står i prov/klick/LAS-MIG.md. Lösenorden
// finns bara i minnet, och inget fel får visa dem.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { STUDION } from '../../startprogram/matris.ts';
import type { OppenSida } from '../../webblasare.ts';
import { extra, fyllOchSkicka, riktiga, startaProvet } from '../sidan/allt.ts';
import { bilden, GRA_STUDION, nyBild, OKANT, sammaBild, sparaBilden, tabbaTill, valdI, valen, vantaPaScenen } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { provaDealrarna } from './biblioteket.ts';
import { provaEgenDocka } from './egen-docka.ts';
import { laggInDealern } from './film-hand.ts';
import { provaHelHand } from './hel-hand.ts';
import { provaKlickaKort } from './klicka-kort.ts';
import { laggInProvdockan, provaLaggUt } from './lagg-ut.ts';
import { provaScenerna } from './scenerna.ts';

/** Egna portar, så att de andra filerna som startar allt kan köra samtidigt. Fem arbetskopior får plats. */
const PORTAR = [4565, 4570, 4575, 4580, 4585];
const { igang, adress, scout, kakaFor, oppna, fonster, framme, pool } = await startaProvet({ port: PORTAR });

/** Fönstret med valen som det första fallet gjorde. Fallet efter fortsätter i det, för fliken minns valen, och stänger det. */
let gjort: { fonstret: OppenSida; bakgrund: string; valda: Record<string, string>; bild: readonly number[] } | undefined;

test('den grå studion med bara tangentbordet: varje val byter bild och adress, och ett okänt id ger det vanliga', async (t) => {
  const fonstret = await fonster('/logga-in');
  const { sida } = fonstret;
  t.after(() => (gjort ? undefined : fonstret.stang()));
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
  const valda = { dealer: 'docka', bakgrund: bakgrund!, bord: BORDEN[2]!.id, sko: SKOR[1]!.id, slask: SLASKAR[1]!.id };
  assert.deepEqual(valen(sida), valda);
  gjort = { fonstret, bakgrund: bakgrund!, valda, bild };
});

test('valen i den grå studion ligger kvar efter nästa steg och en omladdning, och länken ger ett annat konto samma scen, också på en telefon', async (t) => {
  assert.ok(gjort, 'fallet ovan gjorde inte alla val');
  const { fonstret: { sida, fel, stang: stangFonster }, bakgrund, valda, bild } = gjort;
  t.after(stangFonster);

  // Stegens egna knappar bär inga val, så fliken minns dem.
  for (const vagen of [['Nästa: Lägg ut', 'Tillbaka till Grå studio'], ['Grå studio']]) {
    for (const namn of vagen) await sida.getByRole('link', { name: namn }).click();
    await sida.waitForURL((nu) => nu.searchParams.size === 5);
    await vantaPaScenen(sida, bakgrund);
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
  await vantaPaScenen(sida, bakgrund);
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
  await vantaPaScenen(annan, bakgrund);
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

test('steg 4: ett kort till plats 1, 4 och 7 med bara tangentbordet, inget hämtas före trycket, en rörelse som saknas stör inte sidan, och en hel hand går klart', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaKlickaKort(sida, adress, () => riktiga(fel));
  await provaHelHand(sida, () => riktiga(fel));
});

test('steg 4: en egen docka provas med bara tangentbordet i 390 punkter: den delar en hel hand, en trasig fil får ett skäl, och inget laddas upp', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaEgenDocka(sida, adress, () => riktiga(fel));
});

test('spara scenen: med bara tangentbordet till Dina scener och tillbaka, Ångra, och krocken i två flikar, också i 390 punkter', async (t) => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaScenerna(sida, adress);
  assert.deepEqual(riktiga(fel), []);
});

// Efter de andra, för fallet lägger in startinnehållet och lämnar ett öppet spel hos Scout. Dina dealrar nedanför kräver båda.
test('steg 5: med bara tangentbordet från steg 4 till Scouts lobby, ett bolag till, två tryck ger en utläggning, och scenens bild syns i lobbyn', async (t) => {
  const loggaIn = async () => {
    const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
    t.after(stangFonster);
    await fyllOchSkicka(sida, scout.namn, scout.losenord);
    await framme(sida, '/logga-in/roll');
    return { sida, fel };
  };
  // Provdockan görs i kod och kan ta längre tid än alla stegen, så den läggs in under inloggningen.
  const [{ sida, fel }] = await Promise.all([loggaIn(), laggInProvdockan(igang, pool)]);
  await provaLaggUt(sida, adress);
  assert.deepEqual(riktiga(fel), []);
});

// Sist, för spelet hos Scout ur fallet ovan har Standarddealern, som därför inte går att radera. Filmdealern är fallets egen, och raderas.
test('dina dealrar: med bara tangentbordet är den i ett spel låst, en annan tas ur listan, tillbaka och raderas, och två flikar ger samma läge', async (t) => {
  await laggInDealern(igang);
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  t.after(stangFonster);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/logga-in/roll');
  await provaDealrarna(sida, adress);
  assert.deepEqual(riktiga(fel), []);
});
