// Spelarens väg genom den startade webben: lobbyn, registreringen och bordet: node verktyg/prov.ts prov/klick/startat/sidan
// Resten av startprogrammet står i start.test.ts och i ../studion, i två filer. Var och en startar sitt eget. De två i den här
// mappen ligger bredvid varandra i bokstavsordning, så att de hamnar i var sitt jobb i CI. Lösenorden finns bara i minnet, och
// inget fel får visa dem.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { INLOGGNING, PROVLOSENORD } from '@scout/prov-fixtur';
import type { Locator, Page } from 'playwright-core';
import { nyMedspelare } from '../../medspelaren.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { adressFor, ANNAT_BOLAG, byggdaSidor, vantadSida } from '../../startprogram/matris.ts';
import { FIXTURBOLAG, laggUtSpelen, PROVSPEL } from '../../startprogram/spelen.ts';
import { type OppenSida, utanSidbytet } from '../../webblasare.ts';
import {
  ALLT_BORTA, ALLT_IGANG, BORDSSIDAN, enRad, extra, fyllHemligt, fyllOchSkicka, igangNu, kaknamn, kommandovag, riktiga, satta, sidrubrik, startaProvet,
} from './allt.ts';
import { provaAngra } from './angra.ts';
import { laggSko, matRutorna, noteraNar, sedda, syns } from './bordet.ts';
import { provaDealern } from './dealern.ts';
import {
  bokfort, enter, fokus, harLamnat, iMer, knappen, matKonsolen, noteraUtfall, peka, raden, rundansSlut, rutan, sammaPunkt, styrNatet, upptagna, utanNat,
  utfallen,
} from './handen.ts';
import { provaHelaSpelet } from './hela-spelet.ts';
import { brister, loggaInSpelaren } from './lobbyn.ts';
import { provaRapporten } from './rapporten.ts';
import {
  EN_STARTKREDIT, lasSparad, medEnTill, oppnaBolagetIgen, raknaAllt, sattBolagslage, STARTKREDIT,
} from './registreringen.ts';
import { menyn, provaHistoriken, provaProfilen } from './spelaren.ts';
import { ANNANS_BORD, anslut, bordetFor, handslag } from './spelet.ts';
import { provaUtseendet } from './utseendet.ts';

/** Egna portar, så att de andra filerna som startar allt och ett startprogram för hand kan köra samtidigt. Fem arbetskopior får plats. */
const PORTAR = [4490, 4495, 4500, 4505, 4510];
const {
  igang, adress, scout, bolagets, pool, stangPool, SLAG, skicka, loggaInMed, kakaFor, oppna, arKlar, nyttFonster, iChrome, framme, loggaUt,
} = await startaProvet({ port: PORTAR });

// Lobbyn ----------------------------------------------------------------------------------------------------------

test('utan utlagda spel är lobbyn tom på båda adresserna, och ett okänt bolag finns inte', async () => {
  const TOMT = 'Här finns inga öppna spelbord just nu';
  for (const [vag, status, ord] of [['/lobby', 200, TOMT], [`/${PROVBOLAG.slug}`, 200, TOMT], ['/finns-inte', 404, 'finns inte']] as const) {
    const svaret = await fetch(`${adress}${vag}`, { headers: { 'accept-language': 'sv' } });
    assert.equal(svaret.status, status, vag);
    const html = await svaret.text();
    assert.ok(html.includes(ord), `${vag}: ${ord}`);
    assert.equal(html.includes(TOMT), status === 200, vag);
  }
  const hosBolaget = await oppna(`/spelbolag/${PROVBOLAG.slug}`, await kakaFor(bolagets.namn, bolagets.losenord));
  assert.match(hosBolaget.html, /Inga spel än</);
});

test('Logga in beter sig likadant på startsidan och i båda lobbyerna', async () => {
  const lankar = async (vag: string): Promise<number> =>
    (await (await fetch(`${adress}${vag}`)).text()).match(/<a [^>]*href="\/logga-in(?!\/registrera)/g)?.length ?? 0;
  const startsidan = await lankar('/');
  for (const vag of ['/lobby', `/${PROVBOLAG.slug}`]) assert.equal(await lankar(vag), startsidan, vag);
});

test('lobbyn från startsidan till Ditt val, och bolagets egen lobby utan de andra bolagen', async (t) => {
  await laggUtSpelen(igang);
  const [kvall, natt] = PROVSPEL;
  const { sida, fel } = await iChrome(t);
  const lank = (namn: string) => sida.getByRole('main').getByRole('link', { name: namn });
  const felfri = async (): Promise<void> => {
    for (const [width, height] of [[1280, 800], [390, 844]] as const) {
      await sida.setViewportSize({ width, height });
      assert.deepEqual(await brister(sida), [], `${sida.url()} i ${width}`);
    }
    assert.deepEqual(utanSidbytet(fel), [], sida.url());
  };

  await sida.goto(adress);
  await sida.getByRole('link', { name: 'Spela', exact: true }).click();
  await sida.waitForURL(`${adress}/lobby`);
  for (const { namn } of [...FIXTURBOLAG, PROVBOLAG]) assert.ok(await lank(namn).isVisible(), namn);
  // Det låsta steget säger vad som ska göras först. Det är ingen länk, för spelbolagen är redan framme.
  const stegen = sida.getByRole('navigation', { name: 'Steg' });
  assert.match(await enRad(stegen), /Spelbord .*Välj spelbolag först/);
  assert.equal(await stegen.getByRole('link').count(), 0);
  const hojder = await stegen.getByRole('listitem').locator('> *').evaluateAll((alla) =>
    alla.map((en) => Math.round((en as unknown as { getBoundingClientRect(): { height: number } }).getBoundingClientRect().height)));
  assert.deepEqual([hojder.length, new Set(hojder).size], [2, 1], `${hojder}`);
  await felfri();

  await lank(PROVBOLAG.namn).click();
  await sida.waitForURL(`${adress}/lobby?bolag=${PROVBOLAG.slug}`);
  // Insatsen och språket står på sitt eget spelbord.
  for (const [namn, ...ord] of [[kvall.namn, '20,00 kr till 700,00 kr', 'Svenska'], [natt.namn, '50,00 kr till 3 000,00 kr', 'Engelska']] as const) {
    const kortet = await enRad(lank(namn));
    for (const ett of ord) assert.ok(kortet.includes(ett), `${ett}: ${kortet}`);
  }
  await felfri();

  await lank(kvall.namn).click();
  await sida.waitForURL(`${adress}/lobby?bolag=${PROVBOLAG.slug}&bord=${kvall.adress}`);
  const valet = sida.getByRole('region', { name: 'Ditt val' });
  await valet.getByText(kvall.namn).waitFor();
  assert.ok(await valet.getByText(PROVBOLAG.namn).isVisible());
  await felfri();

  await sida.goBack();
  await sida.waitForURL(`${adress}/lobby?bolag=${PROVBOLAG.slug}`);
  // Utan ett valt spelbord finns ingen ruta, och bara en väg till de andra spelbolagen.
  await valet.waitFor({ state: 'detached' });
  assert.ok(await lank(kvall.namn).isVisible());
  assert.equal(await sida.getByRole('main').locator('a[href="/lobby"]').count(), 1);

  await sida.goto(`${adress}/${PROVBOLAG.slug}`);
  for (const { namn } of PROVSPEL) assert.ok(await lank(namn).isVisible(), namn);
  // Hela sidan, också det som inte syns.
  const html = await sida.content();
  for (const ord of FIXTURBOLAG.flatMap(({ namn, spel }) => [namn, spel])) assert.ok(!html.includes(ord), `${ord} står i bolagets egen lobby`);
  await felfri();
});

test('en inloggad spelare når sitt eget bolags bord genom kanalen och webben, men inte ett annat bolags', async (t) => {
  const cookie = await kakaFor(extra('spelare'), scout.losenord);
  const bord = await bordetFor(pool, PROVBOLAG.slug, PROVSPEL[0].adress);
  assert.equal(await handslag(adress, bord, { origin: adress, cookie }), 101);
  const inne = anslut(adress, bord, cookie);
  t.after(inne.stang);
  const { type, roomId } = await inne.forsta;
  assert.deepEqual([type, roomId], ['shared-room-state', bord]);

  // Spelservern har släppt in spelaren och läst kroppen. Formen är fel med flit, så inget saldo ändras.
  const fel = await skicka(kommandovag(bord), { op: 'finns-inte', commandId: randomUUID() }, { cookie });
  assert.deepEqual([fel.status, ((await fel.json()) as { kod: unknown }).kod], [400, 'felformad']);

  // Skälet når bara fram efter 101.
  const annans = anslut(adress, ANNANS_BORD, cookie);
  t.after(annans.stang);
  assert.deepEqual(await annans.stangd, { kod: 1008, skal: 'nekad' });
  // Borden som laggUtSpelen lade in får inte fälla spelserverns klocka.
  assert.equal(await arKlar(), true);
});

test('en inloggad spelare ser sitt namn, sitt saldo och vägen till Profil och Historik i lobbyn, och kan logga ut', async (t) => {
  const { sida, fel } = await iChrome(t);
  await loggaInSpelaren(sida, igang);
  await sida.goto(`${adress}/lobby`);
  const huvudet = await enRad(sida.getByRole('banner'));
  assert.match(huvudet, /Spelare A1 .*1 000,00 kr/);
  assert.doesNotMatch(huvudet, /Logga in/);
  assert.deepEqual(await menyn(sida), ['Profil /profil', 'Historik /historik']);
  await loggaUt(sida);
  assert.deepEqual(await kaknamn(sida), []);
  assert.deepEqual(utanSidbytet(fel), []);
});

test('med bolagets konto inne loggar en spelare in från bolagets egen lobby, och är kvar där efter Logga ut', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/logga-in`);
  await fyllOchSkicka(sida, bolagets.namn, bolagets.losenord);
  await framme(sida, '/spelbolag');
  // Med ett valt spelbord är adressen en annan än den som utloggningen går till. Annars syns det inte att sidan byts.
  const vald = `/${PROVBOLAG.slug}?bord=${PROVSPEL[0].adress}`;
  await sida.goto(`${adress}${vald}`);
  const loggaIn = sida.getByRole('banner').getByRole('link', { name: 'Logga in' });
  await loggaIn.click();
  await fyllOchSkicka(sida, extra('spelare'), scout.losenord);
  await framme(sida, vald);
  await loggaUt(sida, `/${PROVBOLAG.slug}`);
  await loggaIn.waitFor();
  assert.deepEqual(await kaknamn(sida), ['__Host-bolag']);
  assert.deepEqual(utanSidbytet(fel), []);
});

// Registreringen --------------------------------------------------------------------------------------------------

const REGISTRERA = '/api/konto/registrera';
/** Statusen, kroppen utan begärans eget nummer, och namnen på kakorna. */
const svaretPa = async (svaret: Response) => {
  const { begaran: _, ...kropp } = (await svaret.json()) as Record<string, unknown>;
  return { status: svaret.status, kropp, kakor: satta(svaret) };
};
const registrera = async (namn: string, losenord: string, sok = '') => svaretPa(await skicka(`${REGISTRERA}${sok}`, { namn, losenord }));
const SKAPAT = { status: 200, kropp: { yta: 'player', vyer: [] }, kakor: ['__Host-spelare'] };
const UPPTAGET = { status: 409, kropp: { kod: 'upptaget' }, kakor: [] };
/** Lösenordet till de nya spelarna. Det finns bara i minnet, som de andra. */
const nyttLosenord = randomBytes(18).toString('base64url');

test('sex samtidiga anrop med samma namn ger ett konto och en startkredit', async () => {
  const fore = await raknaAllt(pool);
  const namnen = ['samtidig.prov', 'Samtidig.Prov', 'SAMTIDIG.PROV', 'samtidig.PROV', 'SAMTIDIG.prov', 'sAmTiDiG.pRoV'];
  const svaren = await Promise.all(namnen.map((namn) => registrera(namn, nyttLosenord, `?bolag=${PROVBOLAG.slug}`)));
  assert.deepEqual(svaren.toSorted((a, b) => a.status - b.status), [SKAPAT, ...Array.from({ length: 5 }, () => UPPTAGET)]);
  assert.deepEqual(await lasSparad(pool, 'samtidig.prov'), {
    konto: { roll: 'player', sprak: 'sv', bolag: PROVBOLAG.slug, valuta: PROVBOLAG.valuta, saldo: STARTKREDIT, status: 'active' }, rader: EN_STARTKREDIT,
  });
  assert.deepEqual(await raknaAllt(pool), medEnTill(fore));
});

test('samma begäran igen när svaret har tappats ger ingen startkredit till, och uppgifterna loggar in', async () => {
  const fore = await raknaAllt(pool);
  // Utan bolag i adressen är det Scouts spelare. Svaret läses aldrig: för spelaren är det borta.
  const tappat = await skicka(REGISTRERA, { namn: 'tappad.prov', losenord: nyttLosenord });
  await tappat.body?.cancel();
  const sparad = await lasSparad(pool, 'tappad.prov');
  assert.deepEqual([sparad?.konto.bolag, sparad?.konto.saldo, sparad?.rader], ['scout', STARTKREDIT, EN_STARTKREDIT]);

  // Också med ett annat bolag i adressen. Kontots bolag byts aldrig.
  for (const sok of ['', `?bolag=${PROVBOLAG.slug}`]) assert.deepEqual(await registrera('tappad.prov', nyttLosenord, sok), UPPTAGET, sok);
  assert.deepEqual(await lasSparad(pool, 'tappad.prov'), sparad);
  assert.deepEqual(await raknaAllt(pool), medEnTill(fore));
  assert.deepEqual(await svaretPa(await loggaInMed('tappad.prov', nyttLosenord)), SKAPAT);
});

test('ett namn som redan finns ger samma nej för en spelares och för Scouts, också med rätt lösenord, och inget sparas', async () => {
  const fore = await raknaAllt(pool);
  for (const namn of [extra('spelare'), extra('spelare').toUpperCase(), scout.namn, extra('bolag utan medlemskap')]) {
    for (const losenord of [scout.losenord, nyttLosenord]) assert.deepEqual(await registrera(namn, losenord), UPPTAGET, namn);
  }
  assert.deepEqual(await raknaAllt(pool), fore);
});

test('ett okänt, ett felskrivet, ett pausat och ett borttaget bolag ger samma nej utan bolagets namn, och inget sparas', async () => {
  const SAKNAS = { status: 404, kropp: { kod: 'saknas' }, kakor: [] };
  const fore = await raknaAllt(pool);
  const nekas = async (slug: string): Promise<void> => {
    const sok = `?bolag=${encodeURIComponent(slug)}`;
    // Ett ledigt och ett upptaget namn. Bolaget prövas först, så svaret säger inget om namnet.
    for (const namn of ['nekad.prov', extra('spelare')]) assert.deepEqual(await registrera(namn, nyttLosenord, sok), SAKNAS, slug);
    const { utfall, html } = await oppna(`/logga-in/registrera${sok}`);
    assert.equal(utfall, '200', slug);
    assert.match(html, /Det går inte(?:<[^>]*>|\s)+att skapa konto här/, slug);
    assert.doesNotMatch(html, /<form|<input|Annat bolag/, slug);
  };
  for (const slug of ['finns-inte', '', 'Fel Form', '../scout']) await nekas(slug);
  try {
    // Öppet svarar det på namnet i stället. Då är det läget som ger nejet, inte adressen.
    assert.deepEqual(await registrera(extra('spelare'), nyttLosenord, `?bolag=${ANNAT_BOLAG}`), UPPTAGET);
    for (const lage of ['suspended', 'removed'] as const) {
      await sattBolagslage(pool, ANNAT_BOLAG, lage);
      await nekas(ANNAT_BOLAG);
    }
  } finally {
    await oppnaBolagetIgen(pool, ANNAT_BOLAG);
  }
  assert.deepEqual(await registrera(extra('spelare'), nyttLosenord, `?bolag=${ANNAT_BOLAG}`), UPPTAGET);
  assert.deepEqual(await raknaAllt(pool), fore);
});

type Formularord = { skapa: string; namn: string; losenord: string; upprepat: string };
const SVENSKA: Formularord = { skapa: 'Skapa konto', namn: 'Användarnamn', losenord: 'Lösenord', upprepat: 'Upprepa lösenordet' };
const ENGELSKA: Formularord = { skapa: 'Create account', namn: 'Username', losenord: 'Password', upprepat: 'Repeat the password' };

/** Knappen i lobbyns huvud, sidan, och formuläret ifyllt. Provet trycker själv. */
async function tillFormularet(sida: Page, lobbyn: string, bolag: string | null, ord: Formularord): Promise<Locator> {
  await sida.goto(`${adress}${lobbyn}`);
  await sida.getByRole('banner').getByRole('link', { name: ord.skapa, exact: true }).click();
  await framme(sida, `/logga-in/registrera?${new URLSearchParams({ ...(bolag !== null && { bolag }), till: lobbyn })}`);
  return sida.getByRole('main').getByRole('button', { name: ord.skapa, exact: true });
}
async function fyllRegistreringen(sida: Page, namn: string, ord: Formularord): Promise<void> {
  await sida.getByLabel(ord.namn, { exact: true }).fill(namn);
  for (const falt of [ord.losenord, ord.upprepat]) await fyllHemligt(sida.getByLabel(falt, { exact: true }), nyttLosenord);
}
/** Bara fälten i varje anrop. Värdena är hemliga. */
function anropen(sida: Page): readonly string[] {
  const alla: string[] = [];
  sida.on('request', (fraga) => {
    if (fraga.url().startsWith(`${adress}${REGISTRERA}`)) alla.push(`${fraga.url().replace(adress, '')} ${Object.keys(fraga.postDataJSON() as object).sort().join()}`);
  });
  return alla;
}

test('från bolagets egen lobby med dubbelt tryck: ett anrop, tillbaka till samma val, med namn och startkredit', async (t) => {
  const { sida, fel } = await iChrome(t);
  const alla = anropen(sida);
  const vald = `/${PROVBOLAG.slug}?bord=${PROVSPEL[0].adress}`;
  const knappen = await tillFormularet(sida, vald, PROVBOLAG.slug, SVENSKA);
  assert.match(await enRad(sida.getByRole('main')), new RegExp(`hos ${PROVBOLAG.namn}`));
  await fyllRegistreringen(sida, 'Dubbel.Prov', SVENSKA);
  await knappen.dblclick();
  await framme(sida, vald);
  assert.match(await enRad(sida.getByRole('banner')), /dubbel\.prov .*1 000,00 kr/);
  assert.deepEqual(alla, [`${REGISTRERA}?bolag=${PROVBOLAG.slug} losenord,namn`]);
  const sparad = await lasSparad(pool, 'dubbel.prov');
  assert.deepEqual([sparad?.konto.bolag, sparad?.konto.sprak, sparad?.konto.saldo, sparad?.rader], [PROVBOLAG.slug, 'sv', STARTKREDIT, EN_STARTKREDIT]);
  assert.deepEqual(utanSidbytet(fel), []);
});

test('på engelska från Scouts lobby, med ett bolag valt där: kontot är Scouts, och språket sparas', async (t) => {
  const { sida, fel, stang: stangFonster } = await nyttFonster(adress, { sprak: 'en-GB' });
  t.after(stangFonster);
  sida.setDefaultTimeout(30_000);
  const lobbyn = `/lobby?bolag=${PROVBOLAG.slug}`;
  const knappen = await tillFormularet(sida, lobbyn, null, ENGELSKA);
  const texten = await enRad(sida.getByRole('main'));
  assert.match(texten, /at every casino/);
  assert.doesNotMatch(texten, /[åäö]|konto/i);
  assert.ok(!texten.includes(PROVBOLAG.namn));
  await fyllRegistreringen(sida, 'english.prov', ENGELSKA);
  await knappen.click();
  await framme(sida, lobbyn);
  assert.match(await enRad(sida.getByRole('banner')), /english\.prov/);
  const sparad = await lasSparad(pool, 'english.prov');
  assert.deepEqual([sparad?.konto.bolag, sparad?.konto.sprak, sparad?.rader], ['scout', 'en', EN_STARTKREDIT]);
  assert.deepEqual(utanSidbytet(fel), []);
});

test('bryts svaret efter att kontot skapats står det att det kan vara skapat, inget skickas igen, och inloggningen leder tillbaka', async (t) => {
  const { sida } = await iChrome(t);
  const alla = anropen(sida);
  const fore = await raknaAllt(pool);
  const lobbyn = `/${PROVBOLAG.slug}`;
  const knappen = await tillFormularet(sida, lobbyn, PROVBOLAG.slug, SVENSKA);
  await sida.route(`**${REGISTRERA}*`, async (fraga) => {
    await fraga.fetch();
    // Playwright sparar svarets kaka. En webbläsare som tappar svaret får den aldrig.
    await sida.context().clearCookies();
    await fraga.abort();
  });
  await fyllRegistreringen(sida, 'bruten.prov', SVENSKA);
  await knappen.click();
  const besked = sida.getByRole('main').getByRole('alert');
  assert.match(await enRad(besked), /Kontot kan redan vara skapat/);
  // Ett omförsök av sig självt hade kommit nu. Knappen är tillbaka, och båda lösenorden är tömda.
  await knappen.and(sida.locator(':enabled')).waitFor();
  await sida.waitForTimeout(1_000);
  assert.equal(alla.length, 1);
  for (const falt of [SVENSKA.losenord, SVENSKA.upprepat]) assert.equal((await sida.getByLabel(falt, { exact: true }).inputValue()).length, 0, falt);
  assert.deepEqual(await raknaAllt(pool), medEnTill(fore));
  assert.deepEqual((await lasSparad(pool, 'bruten.prov'))?.rader, EN_STARTKREDIT);

  // Trycker spelaren igen är namnet upptaget, av det egna kontot. Då får sidan inte be om ett annat namn.
  await sida.unroute(`**${REGISTRERA}*`);
  await fyllRegistreringen(sida, 'Bruten.Prov', SVENSKA);
  const andra = sida.waitForResponse((svaret) => svaret.url().startsWith(`${adress}${REGISTRERA}`));
  await knappen.click();
  assert.equal((await andra).status(), 409);
  await knappen.and(sida.locator(':enabled')).waitFor();
  assert.match(await enRad(besked), /Kontot kan redan vara skapat/);
  assert.equal(await sida.getByText('Namnet är upptaget').count(), 0);
  assert.equal(alla.length, 2);
  assert.deepEqual(await raknaAllt(pool), medEnTill(fore));

  // Efter en omladdning minns sidan inte försöket. Vägen till inloggningen står kvar, nu vid namnet.
  await sida.reload();
  await knappen.and(sida.locator(':enabled')).waitFor();
  await fyllRegistreringen(sida, 'bruten.prov', SVENSKA);
  await knappen.click();
  assert.match(await enRad(besked), /Namnet är upptaget\. .*Prova att logga in\./);
  assert.equal(await sida.getByText('Välj ett annat').count(), 0);
  assert.equal(alla.length, 3);
  assert.deepEqual(await raknaAllt(pool), medEnTill(fore));

  await besked.getByRole('link', { name: 'Logga in' }).click();
  await framme(sida, `/logga-in?${new URLSearchParams({ till: lobbyn })}`);
  // Den som ändå är ny kommer till samma registrering, hos samma bolag.
  assert.equal(await sida.getByRole('main').getByRole('link', { name: 'Skapa konto' }).getAttribute('href'),
    `/logga-in/registrera?${new URLSearchParams({ bolag: PROVBOLAG.slug, till: lobbyn })}`);
  await fyllOchSkicka(sida, 'bruten.prov', nyttLosenord);
  await framme(sida, lobbyn);
  assert.match(await enRad(sida.getByRole('banner')), /bruten\.prov .*1 000,00 kr/);
});

test('registreringen ryms på 320 och 390 punkter och med dubbel textstorlek, också med ett fel och med nejet', async (t) => {
  const { sida } = await iChrome(t);
  const ryms = async (vad: string): Promise<void> => {
    for (const storlek of ['100%', '200%']) {
      await sida.evaluate(`document.documentElement.style.fontSize = '${storlek}'`);
      for (const width of [320, 390]) {
        await sida.setViewportSize({ width, height: 844 });
        assert.deepEqual(await brister(sida), [], `${vad} i ${width} med ${storlek} text`);
        // Lobbyn klipper det som sticker ut, och då syns det inte på sidans bredd.
        for (const en of await sida.locator('a[href*="/logga-in"], main button, main input').filter({ visible: true }).all()) {
          const ruta = (await en.boundingBox())!;
          assert.ok(ruta.x >= 0 && ruta.x + ruta.width <= width, `${vad} i ${width} med ${storlek} text: ${ruta.x} till ${ruta.x + ruta.width}`);
        }
      }
    }
    await sida.evaluate("document.documentElement.style.fontSize = ''");
  };
  // Lobbyns huvud har fått en knapp till.
  for (const vag of ['/lobby', `/${PROVBOLAG.slug}`]) {
    await sida.goto(`${adress}${vag}`);
    await ryms(vag);
  }
  const knappen = await tillFormularet(sida, `/${PROVBOLAG.slug}`, PROVBOLAG.slug, SVENSKA);
  await ryms('formuläret');
  await fyllRegistreringen(sida, extra('spelare'), SVENSKA);
  await knappen.click();
  await sida.getByText('Namnet är upptaget. Är kontot redan ditt? Prova att logga in.').waitFor();
  // Den som använder skärmläsare hamnar i fältet som ska ändras.
  await sida.getByLabel(SVENSKA.namn, { exact: true }).and(sida.locator(':focus')).waitFor();
  await ryms('felet');
  await sida.goto(`${adress}/logga-in/registrera?bolag=finns-inte`);
  assert.match(await sidrubrik(sida), /Det går inte\s+att skapa konto här/);
  await ryms('nejet');
});

// Bordet ---------------------------------------------------------------------------------------------------------

const [KVALLSBORDET] = PROVSPEL;
const BORDSVAG = adressFor(BORDSSIDAN);
const TILL_INLOGGNINGEN = `/logga-in?${new URLSearchParams({ till: BORDSVAG })}`;

test('bordets sida mot sju konton, två andra bolags spelare, ett stängt konto och ett spel som inte är öppet', async () => {
  const sidor = await byggdaSidor();
  const rad = sidor.find(({ vag }) => vag === BORDSSIDAN);
  assert.ok(rad, 'bordets sida är byggd');
  const bord = await bordetFor(pool, PROVBOLAG.slug, KVALLSBORDET.adress);
  const kakor = new Map(await Promise.all(SLAG.map(async ({ slag, namn, losenord }) =>
    [slag, namn && losenord ? await kakaFor(namn, losenord) : ''] as const)));
  const [fick, vantat]: Record<string, string>[] = [{}, {}];
  for (const konto of SLAG) {
    const { utfall, html } = await oppna(BORDSVAG, kakor.get(konto.slag));
    fick![konto.slag] = utfall;
    vantat![konto.slag] = vantadSida(rad, konto, sidor);
    assert.equal(html.includes(bord), konto.slag === 'spelare', `${konto.slag}: bordets id i svaret`);
  }
  assert.deepEqual(fick, vantat);
  assert.deepEqual([fick!.spelare, fick!.ingen], ['200', `307 ${TILL_INLOGGNINGEN}`]);

  // Bolag A:s spelare är inloggad, men hos fel bolag. Scouts egna spelare får spela överallt.
  const annans = await oppna(BORDSVAG, await kakaFor(INLOGGNING.a1, PROVLOSENORD));
  assert.equal(annans.utfall, '200');
  assert.match(annans.html, /Ditt konto gäller inte(?:<[^>]*>|\s)+vid det här bordet/);
  assert.ok(!annans.html.includes(bord) && !annans.html.includes('data-bord'), 'nejet säger inget om bordet');
  assert.equal((await registrera('scouts.bordsprov', nyttLosenord)).status, 200);
  const scouts = await oppna(BORDSVAG, await kakaFor('scouts.bordsprov', nyttLosenord));
  assert.deepEqual([scouts.utfall, scouts.html.includes(`data-bord="${bord}"`)], ['200', true]);

  /** Samma 404 för den som är inloggad som för den som inte är det. */
  const finnsInte = async (vag: string): Promise<void> => {
    for (const slag of ['ingen', 'spelare']) {
      const { utfall, html } = await oppna(vag, kakor.get(slag));
      assert.equal(utfall, '404', `${slag} ${vag}`);
      assert.match(html, /Spelbordet finns inte(?:<[^>]*>|\s)+eller är stängt just nu/, `${slag} ${vag}`);
      assert.ok(!html.includes(bord) && !html.includes(KVALLSBORDET.namn), `${slag} ${vag}: svaret säger något om spelet`);
    }
  };
  const vagTill = (...delar: string[]): string => `/${delar.join('/')}`;
  await finnsInte(vagTill(PROVBOLAG.slug, 'blackjack', 'finns-inte'));
  await finnsInte(vagTill(ANNAT_BOLAG, 'blackjack', KVALLSBORDET.adress));
  await finnsInte(vagTill(PROVBOLAG.slug, 'finns-inte', KVALLSBORDET.adress));

  const spelet = '(SELECT game_id FROM play.tables WHERE id = $1)';
  const satt = async (sql: string, varden: unknown[]): Promise<void> => assert.equal((await pool.query(sql, varden)).rowCount, 1, sql);
  const status = 'UPDATE play.players SET status = $2 WHERE id = (SELECT account_id FROM identity.account_logins WHERE name_key = $1)';
  try {
    await satt(`UPDATE publish.games SET status = 'paused', paused_by = 'operator' WHERE id = ${spelet}`, [bord]);
    await finnsInte(BORDSVAG);
  } finally {
    await satt(`UPDATE publish.games SET status = 'live', paused_by = NULL WHERE id = ${spelet}`, [bord]);
  }
  try {
    await satt(
      `INSERT INTO publish.game_addresses (operator_id, address, game_id, state) SELECT operator_id, 'gamla-bordet', id, 'previous'
       FROM publish.games WHERE id = ${spelet}`, [bord],
    );
    for (const slag of ['ingen', 'spelare']) {
      assert.equal((await oppna(vagTill(PROVBOLAG.slug, 'blackjack', 'gamla-bordet'), kakor.get(slag))).utfall, `308 ${BORDSVAG}`, slag);
    }
  } finally {
    await pool.query(`DELETE FROM publish.game_addresses WHERE address = 'gamla-bordet' AND game_id = ${spelet}`, [bord]);
  }
  // Databasen avslutar kontots sessioner när det stängs, så den gamla kakan leder till inloggningen och släpps inte in där.
  const stangd = await kakaFor('scouts.bordsprov', nyttLosenord);
  try {
    await satt(status, ['scouts.bordsprov', 'blocked']);
    assert.equal((await oppna(BORDSVAG, stangd)).utfall, `307 ${TILL_INLOGGNINGEN}`);
    assert.equal((await loggaInMed('scouts.bordsprov', nyttLosenord)).status, 401);
  } finally {
    await satt(status, ['scouts.bordsprov', 'active']);
  }
  assert.equal((await oppna(BORDSVAG, kakor.get('spelare'))).utfall, '200', 'allt är återställt');
});

test('från lobbyn med ett nytt konto till bordet, och tillbaka till samma bord, med en startkredit', async (t) => {
  const { sida, fel } = await iChrome(t);
  const bord = await bordetFor(pool, PROVBOLAG.slug, KVALLSBORDET.adress);
  const spela = async (): Promise<void> => {
    await sida.getByRole('main').getByRole('link', { name: KVALLSBORDET.namn }).click();
    await sida.getByRole('region', { name: 'Ditt val' }).getByRole('link', { name: /^Spela/ }).click();
  };
  const vidBordet = async (): Promise<void> => {
    await framme(sida, BORDSVAG);
    await sida.getByRole('status').getByText('Tryck på en ruta').waitFor();
    assert.equal(await sida.locator('[data-bord]').getAttribute('data-bord'), bord);
    assert.equal(await sida.locator('[data-ruta]').filter({ visible: true }).count(), 7);
    assert.match(await enRad(sida.locator('body')), /1 000,00 kr/);
  };
  await sida.goto(`${adress}/${PROVBOLAG.slug}`);
  await spela();
  await framme(sida, TILL_INLOGGNINGEN);
  await sida.getByRole('main').getByRole('link', { name: SVENSKA.skapa }).click();
  await framme(sida, `/logga-in/registrera?${new URLSearchParams({ bolag: PROVBOLAG.slug, till: BORDSVAG })}`);
  await fyllRegistreringen(sida, 'bordet.prov', SVENSKA);
  await sida.getByRole('main').getByRole('button', { name: SVENSKA.skapa, exact: true }).click();
  await vidBordet();
  await sida.getByRole('link', { name: 'Till lobbyn' }).filter({ visible: true }).first().click();
  await framme(sida, `/${PROVBOLAG.slug}`);
  await spela();
  await vidBordet();
  const sparad = await lasSparad(pool, 'bordet.prov');
  assert.deepEqual([sparad?.konto.bolag, sparad?.konto.saldo, sparad?.rader], [PROVBOLAG.slug, STARTKREDIT, EN_STARTKREDIT]);
  assert.deepEqual(utanSidbytet(fel), []);
});

/**
 * Den tidigaste tiden för rundans kort nr i en plan med antal kort, som kontraktet säger: planens längd delas som rörelsernas
 * tider. 0 är vändningen, som kommer före dealerns extrakort. Skriven en gång till här, med talen ur kontrakt/tider.ts.
 */
const korttid = ({ startAt, endAt }: { startAt: number; endAt: number }, nr: number, antal: number): number =>
  startAt + Math.ceil(((4_700 + nr * 2_500) * (endAt - startAt)) / (4_700 + antal * 2_500));
/** Chromes klocka och Nodes är samma dators, men läses var för sig. Mellan två kort går det omkring hundra gånger så lång tid. */
const KLOCKORNA = 15;

test('en runda som en annan spelare spelar: varje kort och summa på sin tid, också för den som öppnar sidan mitt i given', async (t) => {
  const medspelaren = await nyMedspelare(`${adress}${BORDSVAG}`);
  assert.equal(medspelaren.bordId, await bordetFor(pool, PROVBOLAG.slug, KVALLSBORDET.adress));
  /** Ett eget fönster med en inloggad spelare. Inloggningen leder tillbaka till sidan. */
  const askadare = async (vag: string): Promise<OppenSida> => {
    const oppen = await iChrome(t);
    await noteraNar(oppen.sida);
    await oppen.sida.goto(`${adress}/logga-in?${new URLSearchParams({ till: vag })}`);
    await fyllOchSkicka(oppen.sida, extra('spelare'), scout.losenord);
    await framme(oppen.sida, vag);
    return oppen;
  };
  const [forsta, andra] = [await askadare(BORDSVAG), await askadare(`/${PROVBOLAG.slug}`)];
  await forsta.sida.getByRole('status').getByText('Tryck på en ruta').waitFor();

  await medspelaren.taPlats();
  await medspelaren.satsa();
  await forsta.sida.getByText(/^50,00\skr$/).filter({ visible: true }).first().waitFor();
  // Medspelaren får 17. Dealern har 7 och 9 och drar 2: 18.
  await laggSko(pool, medspelaren.bordId, ['10♠', '7♣', '7♦', '9♥', '2♣']);
  const given = await medspelaren.redo();
  const [ett, tva, tre, fyra] = [1, 2, 3, 4].map((nr) => korttid(given.plan!, nr, 4)) as [number, number, number, number];
  /** Allt som får stå på sidan under rundan, och den tidigaste tiden för det. */
  const tidigast: Record<string, number> = {
    'handen: kort Spader 10': ett, 'handen: summa 10': ett, 'dealern: kort Klöver 7': tva, 'dealern: summa 7': tva,
    'handen: kort Ruter 7': tre, 'handen: summa 17': tre, 'dealern: kort Vänt kort': fyra,
  };
  assert.equal(fyra, given.plan!.endAt);

  await forsta.sida.locator('[data-dealer] [data-kort]').first().waitFor();
  await andra.sida.goto(`${adress}${BORDSVAG}`);
  const vidTuren = { handen: ['17', 'Ruter 7', 'Spader 10'], dealern: ['7', 'Klöver 7', 'Vänt kort'] };
  for (const { sida } of [forsta, andra]) {
    await sida.locator('[data-dealer] [data-kort]').nth(1).waitFor();
    assert.deepEqual(await syns(sida), vidTuren);
  }
  for (const [bredd, rader] of [[320, [4, 3]], [390, [7]], [860, [7]], [1280, null]] as const) {
    await andra.sida.setViewportSize({ width: bredd, height: 844 });
    const matt = await matRutorna(andra.sida);
    assert.deepEqual([...matt.fel, ...(await brister(andra.sida))], [], `i ${bredd}`);
    if (rader) assert.deepEqual(matt.rader, rader, `rutornas rader i ${bredd}`);
  }
  // Den som tar plats mitt i rundan har fokus på en ruta som slutar vara en knapp. Det väntar i konsolen, inte på sidan.
  await enter(forsta.sida, rutan(forsta.sida, 5), 'en ledig ruta');
  await rutan(forsta.sida, 5).waitFor({ state: 'detached' });
  assert.equal(await fokus(forsta.sida), 'konsolen');

  const { plan } = await medspelaren.stanna(given);
  const vands = korttid(plan!, 0, 1);
  Object.assign(tidigast, {
    'dealern: kort Hjärter 9': vands, 'dealern: summa 16': vands,
    'dealern: kort Klöver 2': plan!.endAt, 'dealern: summa 18': plan!.endAt, 'rad Rundan är klar': plan!.endAt,
  });
  for (const [namn, { sida, fel }] of Object.entries({ forsta, andra })) {
    await sida.getByRole('status').getByText('Rundan är klar').waitFor();
    assert.deepEqual((await syns(sida)).dealern, ['18', 'Hjärter 9', 'Klöver 2', 'Klöver 7'], namn);
    const nar = Object.entries(await sedda(sida)).filter(([vad]) => vad in tidigast || !vad.startsWith('rad'));
    const forTidigt = nar.filter(([vad, tid]) => tid < (tidigast[vad] ?? Infinity) - KLOCKORNA)
      .map(([vad, tid]) => `${vad}: ${tidigast[vad] === undefined ? 'hör inte till rundan' : `${tidigast[vad] - tid} ms för tidigt`}`);
    t.diagnostic(`${namn}, efter den tidigaste tiden: ${nar.map(([vad, tid]) => `${vad} ${tid - (tidigast[vad] ?? tid)} ms`).join(', ')}`);
    assert.deepEqual(forTidigt, [], `${namn}: det som syntes för tidigt, eller aldrig skulle synas`);
    // Den som kommer mitt i given kan ha hoppat över en summa på vägen, men aldrig ett kort.
    const saknas = Object.keys(tidigast).filter((vad) => (namn === 'forsta' || !vad.includes('summa')) && !nar.some(([sett]) => sett === vad));
    assert.deepEqual(saknas, [], `${namn}: det som aldrig kom`);
    assert.deepEqual(riktiga(fel), [], namn);
  }
  await medspelaren.lamna();

  // Insatserna öppnar av sig själva, och fokus går från konsolen till den första marken.
  const { sida } = forsta;
  const [marken, mer] = [knappen(sida, 'Lägg 50,00 kr'), knappen(sida, 'Mer')];
  await marken.waitFor();
  assert.equal(await fokus(sida), 'mark-5000');
  const insatsen = (kronor: number) => () => sida.locator('[data-bord]').getByText(new RegExp(`^(?:Insats )?${kronor},00\\skr$`)).filter({ visible: true }).first().waitFor();
  const utan = (): Promise<void> => knappen(sida, 'Redo').waitFor({ state: 'detached' });
  const reserverat = async (): Promise<number> => (await bokfort(pool, medspelaren.bordId, extra('spelare'))).reserverat;
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    await sida.setViewportSize({ width, height });
    await mer.scrollIntoViewIfNeeded();
    const ligger = () => Promise.all([marken, mer].map((en) => en.boundingBox()));
    const fore = await ligger();
    await sammaPunkt(sida, marken, [insatsen(50), insatsen(100)]);
    assert.equal(await reserverat(), 10_000, `två lika insatser i ${width}`);
    assert.deepEqual(await ligger(), fore, `inget flyttar sig när Ångra och Redo kommer i ${width}`);
    // Ett tryck för mycket träffar ingenting.
    await sammaPunkt(sida, knappen(sida, 'Ångra'), [insatsen(50), utan, () => sida.waitForTimeout(500)]);
    assert.deepEqual([await reserverat(), await ligger()], [0, fore], `efter Ångra i ${width}`);
  }
  await peka(sida, mer);
  await peka(sida, iMer(sida, 'Lämna bordet'));
  await harLamnat(sida);
  assert.deepEqual(await upptagna(pool, medspelaren.bordId), []);
  assert.deepEqual(riktiga(forsta.fel), []);
});

/** Så länge är datorns spelare utan nät mitt i rundan. */
const UTAN_NAT_MS = 10_000;

test('två spelare och en hel hand: med tryck på en telefon, och med bara tangentbordet på en dator som tappar nätet', async (t) => {
  const borjade = performance.now();
  const bord = await bordetFor(pool, PROVBOLAG.slug, KVALLSBORDET.adress);
  const [lobbyn, FORE] = [`/${PROVBOLAG.slug}`, /1 000,00 kr/];
  /** Ett nytt konto som loggar in, ser sitt saldo i lobbyns huvud och öppnar bordet. */
  const vidBordet = async (namn: string, width: number, height: number) => {
    assert.equal((await registrera(namn, nyttLosenord, `?bolag=${PROVBOLAG.slug}`)).status, 200);
    const { sida, fel } = await iChrome(t);
    await sida.setViewportSize({ width, height });
    const nat = await styrNatet(sida);
    await noteraUtfall(sida);
    await sida.goto(`${adress}/logga-in?${new URLSearchParams({ till: lobbyn })}`);
    await fyllOchSkicka(sida, namn, nyttLosenord);
    await framme(sida, lobbyn);
    assert.match(await enRad(sida.getByRole('banner')), FORE);
    await sida.goto(`${adress}${BORDSVAG}`);
    await raden(sida).getByText('Tryck på en ruta').waitFor();
    assert.match(await enRad(sida.locator('[data-bord]')), FORE);
    assert.deepEqual(await bokfort(pool, bord, namn), { saldo: STARTKREDIT, kvitton: 0, reserverat: 0, rorelser: [] });
    return { namn, sida, fel, nat, knapp: (text: string) => knappen(sida, text) };
  };
  const [telefonen, datorn] = await Promise.all([vidBordet('hand.telefon', 390, 844), vidBordet('hand.dator', 1280, 800)]);
  const [TELEFONENS, DATORNS, FEMTIO] = [4, 2, 'Lägg 50,00 kr'];
  const sparat = (vem: { namn: string }) => bokfort(pool, bord, vem.namn);
  const mattPaTelefonen = async (nar: string, minst: readonly string[]): Promise<void> => {
    for (const width of [320, 860, 1280, 390]) {
      await telefonen.sida.setViewportSize({ width, height: 844 });
      assert.deepEqual(await matKonsolen(telefonen.sida, minst), [], `${nar} i ${width}`);
    }
  };

  // Var sin ruta. Telefonens spelare får kort först och spelar först.
  await peka(telefonen.sida, rutan(telefonen.sida, TELEFONENS));
  await telefonen.knapp(FEMTIO).waitFor();
  await enter(datorn.sida, rutan(datorn.sida, DATORNS), 'en ledig ruta');
  await datorn.knapp(FEMTIO).waitFor();
  // Telefonen får 10 och 2 och drar 7: 19. Datorn får 5 och 6 och drar 5: 16. Dealern har 7 och 9 och drar 2: 18.
  await laggSko(pool, bord, ['10♠', '5♥', '7♠', '2♦', '6♦', '9♥', '7♣', '5♣', '2♣']);

  // Insatserna. Fokus ligger kvar på marken när svaret kommer, och när den andras insats ritar om bordet.
  await enter(datorn.sida, datorn.knapp(FEMTIO), 'en mark');
  await datorn.knapp('Redo').waitFor();
  await peka(telefonen.sida, telefonen.knapp('Lägg 100,00 kr'));
  await datorn.sida.locator(`[data-ruta="${TELEFONENS}"]`).getByText(/^100,00\skr$/).filter({ visible: true }).waitFor();
  assert.equal(await fokus(datorn.sida), 'mark-5000');
  await peka(telefonen.sida, telefonen.knapp('Ångra'));
  await telefonen.knapp('Redo').waitFor({ state: 'detached' });
  await peka(telefonen.sida, telefonen.knapp(FEMTIO), true);
  await telefonen.knapp('Redo').waitFor();
  await mattPaTelefonen('insatsfönstret', ['Lägg 50,00 kr', 'Lägg 100,00 kr', 'Ångra', 'Redo', 'Fler val', 'Mer']);
  // Platsen, hundra kronor, Ångra och ett dubbeltryck på femtio.
  assert.deepEqual(await sparat(telefonen), { saldo: STARTKREDIT, kvitton: 4, reserverat: 5_000, rorelser: [] });
  await peka(telefonen.sida, telefonen.knapp('Redo'));
  await enter(datorn.sida, datorn.knapp('Redo'), 'Redo');
  await raden(datorn.sida).getByText('Korten delas ut').waitFor();

  // Datorn tappar nätet medan korten delas ut, och är borta när telefonen drar sitt kort.
  const fore = datorn.nat.forsok;
  await datorn.nat.bryt();
  const brots = performance.now();
  await raden(datorn.sida).getByText('Kontakten med bordet bröts').waitFor();
  assert.equal(await datorn.sida.locator('[data-konsol] button').count(), 0, 'utan nät finns inget att trycka på');

  await raden(telefonen.sida).getByText('Din tur').waitFor();
  await mattPaTelefonen('turen', ['Ta kort', 'Stanna']);
  const [korten, kvitton] = [await syns(telefonen.sida), await sparat(telefonen)];
  // Datorns 11 står vid dess ruta. Telefonens 12 står både vid rutan och vid den stora handen, som ensam visar korten.
  assert.deepEqual(korten, { handen: ['11', '12', '12', 'Ruter 2', 'Spader 10'], dealern: ['7', 'Spader 7', 'Vänt kort'] });
  const insatsen = telefonen.sida.locator('[data-bord]').getByText(/^Insats 50,00\skr$/).filter({ visible: true });
  await insatsen.waitFor();
  await telefonen.sida.reload();
  await telefonen.knapp('Ta kort').waitFor();
  await insatsen.waitFor();
  assert.deepEqual([await syns(telefonen.sida), await sparat(telefonen)], [korten, kvitton], 'omladdningen ändrar inget och skickar inget');
  await peka(telefonen.sida, telefonen.knapp('Ta kort'));
  await telefonen.sida.locator('[data-kort][aria-label="Klöver 7"]').filter({ visible: true }).waitFor();
  assert.equal(await datorn.sida.locator('[data-kort][aria-label="Klöver 7"]').count(), 0, 'datorn är fortfarande utan nät');

  await vila(Math.max(0, UTAN_NAT_MS - (performance.now() - brots)));
  assert.ok(datorn.nat.brutna === 1 && datorn.nat.forsok > fore, `${datorn.nat.brutna} bruten och ${datorn.nat.forsok - fore} nya försök`);
  await datorn.nat.tillbaka();
  await datorn.sida.locator('[data-kort][aria-label="Klöver 7"]').filter({ visible: true }).waitFor();
  await peka(telefonen.sida, telefonen.knapp('Stanna'));

  // Datorns tur. Fokus följer med till Ta kort, och ligger kvar där när kortet har kommit.
  await datorn.knapp('Ta kort').waitFor();
  assert.equal(await fokus(datorn.sida), 'hit');
  await datorn.sida.keyboard.press('Enter');
  await datorn.sida.locator('[data-kort][aria-label="Klöver 5"]').filter({ visible: true }).waitFor();
  await datorn.knapp('Ta kort').waitFor();
  assert.equal(await fokus(datorn.sida), 'hit');
  // Det skärmläsaren får höra om korten.
  assert.match(await datorn.sida.locator('[data-upplast]').innerText(), /^Du har 16\. Dealern har 7\.$/);
  await datorn.sida.keyboard.press('s');

  for (const [vem, utfall, rad, saldot, rorelser] of [
    [telefonen, 'vinst', /^Du vann 50,00 kr$/, 105_000, [['stake', -5_000], ['payout', 10_000]]],
    [datorn, 'forlust', /^Du förlorade 50,00 kr$/, 95_000, [['stake', -5_000]]],
  ] as const) {
    const { sida, namn } = vem;
    await sida.locator(`[data-utfall="${utfall}"]`).filter({ visible: true }).first().waitFor();
    assert.match(await enRad(raden(sida)), rad);
    const slut = await rundansSlut(pool, bord);
    const nar = await utfallen(sida);
    assert.deepEqual(Object.keys(nar).sort(), [`handen ${utfall}`, 'raden'], namn);
    for (const [vad, tid] of Object.entries(nar)) assert.ok(tid >= slut - KLOCKORNA, `${namn}, ${vad}: ${slut - tid} ms före rundans slut`);
    const kronor = new RegExp(saldot === 105_000 ? '1 050,00 kr' : '950,00 kr');
    assert.match(await enRad(sida.locator('[data-bord]')), kronor);
    const { kvitton: antal, ...pengar } = await sparat(vem);
    assert.deepEqual(pengar, { saldo: saldot, reserverat: 0, rorelser }, namn);
    // Telefonen: de fyra före rundan, Redo, Ta kort och Stanna. Datorn hade två före rundan.
    assert.equal(antal, vem === telefonen ? 7 : 5, `${namn}: ett kommando för varje tryck`);
  }

  // Båda lämnar bordet i nästa insatsfönster, och lobbyns huvud har samma saldo.
  for (const { knapp } of [telefonen, datorn]) await knapp(FEMTIO).waitFor();
  await peka(telefonen.sida, telefonen.knapp('Mer'));
  await peka(telefonen.sida, iMer(telefonen.sida, 'Lämna bordet'));
  await enter(datorn.sida, datorn.knapp('Mer'), 'Mer');
  await enter(datorn.sida, iMer(datorn.sida, 'Lämna bordet'), 'Lämna bordet');
  for (const { sida } of [telefonen, datorn]) await harLamnat(sida);
  assert.deepEqual(await upptagna(pool, bord), []);
  const tillLobbyn = (sida: Page): Locator => sida.locator('[data-bord]').getByRole('link', { name: 'Till lobbyn' });
  await tillLobbyn(telefonen.sida).click();
  await enter(datorn.sida, tillLobbyn(datorn.sida), 'Till lobbyn');
  for (const [{ sida }, saldot] of [[telefonen, /1 050,00 kr/], [datorn, / 950,00 kr/]] as const) {
    await framme(sida, lobbyn);
    assert.match(await enRad(sida.getByRole('banner')), saldot);
  }
  assert.deepEqual(riktiga(telefonen.fel), []);
  assert.deepEqual(riktiga(utanNat(datorn.fel)), []);
  t.diagnostic(`hela handen: ${Math.round(performance.now() - borjade)} ms, varav ${datorn.nat.forsok - fore} försök att ansluta utan nät`);
});

test('den som vann handen loggar in till sin historik, byter namn och språk i sin profil och loggar ut', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/historik`);
  await framme(sida, '/logga-in?till=%2Fhistorik');
  await fyllOchSkicka(sida, 'hand.telefon', nyttLosenord);
  await framme(sida, '/historik');
  await provaHistoriken(sida, adress);
  await provaProfilen(sida, adress);
  assert.deepEqual([await kaknamn(sida), riktiga(fel)], [[], []]);
});

test('sidoinsatsen, Mer och pausfrågan, och delade händer och försäkring i fyra bredder', async (t) => provaHelaSpelet(await iChrome(t), igang, pool));

test('händerna som är spelade ovan har samma tal i bolagets rapport och hos chefen', async (t) => provaRapporten(await iChrome(t), igang, pool));

test('en omladdning efter Rensa: Ångra finns kvar och lägger tillbaka insatsen', async (t) => provaAngra(await iChrome(t), igang, pool));

test('utan dealerns fil är bordet platt och går att spela vid, och med den har hon bordets egna kort mitt i en giv', async (t) => provaDealern(await iChrome(t), igang));

test('bakgrunden och bordet byts under Mer mitt i en giv och ligger kvar, och ett annat bolags val ger förvalet', async (t) => provaUtseendet(await iChrome(t), igang, pool));

test('efter stängningen är allt som spelarens prov startade borta, och mapparna', async () => {
  assert.deepEqual(await igangNu(igang), ALLT_IGANG);
  await stangPool();
  await igang.stang();
  assert.deepEqual(await igangNu(igang), ALLT_BORTA);
});
