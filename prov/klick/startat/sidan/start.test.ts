// Hela startprogrammet, inloggningen, studion, och bolagets och chefens sidor: node verktyg/prov.ts prov/klick/startat/sidan
// Spelarens väg står i spelaren.test.ts, som startar sitt eget. Startar en tredje fil allt: läs avsnittet Provet av hela
// webben i LAS-MIG.md. Lösenorden finns bara i minnet, och inget fel får visa dem.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { taPort } from '../../provsida.ts';
import { oppnaWebben } from '../../start.ts';
import { geEgnaScener } from '../../startprogram/egna-scener.ts';
import { LAGERVAG } from '../../startprogram/fillagret.ts';
import { ledigPort } from '../../startprogram/klar.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { adressFor, ANNAT_BOLAG, byggdaSidor, rutterna, sattMedlemskap, STUDION, vantadRutt, vantadSida } from '../../startprogram/matris.ts';
import { medEgenPlats, taPortenUnderStarten } from '../../startprogram/portkrock.ts';
import { laggUtSpelen } from '../../startprogram/spelen.ts';
import { startaSpelservern } from '../../startprogram/spelservern.ts';
import { utanSidbytet } from '../../webblasare.ts';
import {
  ALLT_BORTA, ALLT_IGANG, BORDSSIDAN, enRad, extra, fyllOchSkicka, igangNu, kaknamn, kommandovag, riktiga, satta, sidrubrik, startaProvet, svarar,
} from './allt.ts';
import { provaAndraSpelet } from './andra-spel.ts';
import { provaChefensBolag, provaEraSpel, provaErtTeam, provaNekade, provaNyttBolag, provaOkantBolag } from './bolagen.ts';
import { provaFilmdealern } from './filmdealern.ts';
import { bilden, GRA_STUDION, nyBild, OKANT, sammaBild, sparaBilden, tabbaTill, valdI, valen, vantaPaScenen } from './gra-studio.ts';
import { KARTSTEGET, provaKartan, provaKartansGrans } from './kartan.ts';
import { provaKonton } from './konton.ts';
import { provaKontrollen } from './kontrollen.ts';
import { brister } from './lobbyn.ts';
import { provaNyttSpel } from './nytt-spel.ts';
import { INPUTSTEGET, provaPersonerna } from './personerna.ts';
import { provaRaderingen } from './raderingen.ts';
import { handslag } from './spelet.ts';

const {
  igang, adress, scout, bolagets, pool, stangPool, SLAG, skicka, loggaInMed, kakaFor, oppna, arKlar, nyttFonster, fonster, iChrome, framme, loggaUt,
} = await startaProvet();
const { konton, databas, ytor, spelserver, slut, stang } = igang;

// Över nätet, genom fördelaren -----------------------------------------------------------------------------------

const rubrik = (html: string): string | undefined => /<h1[^>]*>([^<]*)</.exec(html)?.[1]?.trim();

test('hälsan säger klar: true genom fördelaren', async () => {
  const halsan = await fetch(`${adress}/api/halsa`);
  assert.equal(halsan.status, 200);
  assert.equal(((await halsan.json()) as { klar: unknown }).klar, true);
});

/** Ett bord som inte finns. Utan inloggning svarar spelservern aldrig om bordet. */
const INGET_BORD = '00000000-0000-4000-8000-0000000005ff';

test('spelservern och kanalen är igång bakom samma adress, och utan inloggning är varje svar ett nej', async () => {
  assert.equal(await arKlar(), true);
  const kanalens = await fetch(`${adress}/shared-room/halsa`);
  assert.deepEqual([kanalens.status, ((await kanalens.json()) as { lever: unknown }).lever], [200, true]);

  // Förbi webben finns ingen signatur.
  const osignerat = await fetch(`${spelserver.adress}${kommandovag(INGET_BORD)}`, {
    method: 'POST', headers: { origin: adress, 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(osignerat.status, 421);
  // ej_inloggad kommer från spelservern: webben har signerat och skickat vidare.
  const utan = await skicka(kommandovag(INGET_BORD), {});
  assert.deepEqual([utan.status, ((await utan.json()) as { kod: unknown }).kod], [401, 'ej_inloggad']);
  assert.equal((await skicka(kommandovag(INGET_BORD), {}, { origin: 'http://localhost:1' })).status, 403);

  const ogiltig = `__Host-spelare=${'a'.repeat(64)}`;
  assert.equal(await handslag(adress, INGET_BORD, { origin: adress }), 401, 'utan kaka');
  assert.equal(await handslag(adress, INGET_BORD, { origin: adress, cookie: ogiltig }), 401, 'med en ogiltig kaka');
  assert.equal(await handslag(adress, INGET_BORD, { origin: 'http://localhost:1', cookie: ogiltig }), 403, 'från fel ursprung');
});

test('varje sida och varje rutt mot sju slags konton: inloggningen, 403, vidare eller svaret', async (t) => {
  const [alla, rutter] = [await byggdaSidor(), await rutterna()];
  const sidor = alla.filter(({ vag }) => vag !== BORDSSIDAN);
  assert.equal(SLAG.length, 7);
  assert.ok(sidor.length >= 10 && rutter.length >= 3, `${sidor.length} sidor och ${rutter.length} rutter`);
  const ikoner = new Set<string>();

  const korda = await Promise.all(SLAG.map(async (konto) => {
    const cookie = konto.namn && konto.losenord ? await kakaFor(konto.namn, konto.losenord) : '';
    const fick: Record<string, string> = {};
    const vantat: Record<string, string> = {};
    for (const rad of sidor) {
      vantat[rad.vag] = vantadSida(rad, konto, sidor);
      const { utfall, html } = await oppna(adressFor(rad.vag), cookie);
      fick[rad.vag] = utfall;
      // En sida utan ikon syns inte i felen ur Chrome, se utanSidbytet.
      const ikon = /<link rel="icon" href="([^"]+)"/.exec(html)?.[1];
      assert.ok(ikon || utfall.startsWith('307'), `${rad.vag} har ingen ikon`);
      if (ikon) ikoner.add(ikon);
    }
    for (const rutt of rutter) {
      const namn = `${rutt.metod} ${rutt.vag}`;
      // Kroppen är tom: en skrivande rutt som släpper in kontot svarar 422 och ändrar ingenting.
      const { status } = await skicka(adressFor(rutt.vag), {}, { cookie }, rutt.metod);
      vantat[namn] = vantadRutt(rutt, konto);
      if (rutt.skydd === 'oppen') vantat[namn] += rutt.metod === 'GET' ? ' 200' : ' 422';
      const nekas = status === 401 || status === 403 || (rutt.skydd !== 'oppen' && status === 404);
      fick[namn] = `${nekas ? 'nej' : 'ja'}${rutt.skydd === 'oppen' ? ` ${status}` : ''}`;
    }
    return { slag: konto.slag, fick, vantat };
  }));
  assert.ok(ikoner.size > 0);
  for (const ikon of ikoner) assert.equal((await oppna(ikon)).utfall, '200', ikon);
  const tabell = (del: 'fick' | 'vantat') => Object.fromEntries(korda.map((rad) => [rad.slag, rad[del]]));
  assert.deepEqual(tabell('fick'), tabell('vantat'));
  t.diagnostic(`${sidor.length + rutter.length} adresser mot ${SLAG.length} konton`);

  // Raderna som aldrig får räknas fel, skrivna för hand.
  const fick = tabell('fick');
  const chefens = sidor.filter(({ vag }) => vag === '/chef' || vag.startsWith('/chef/'));
  assert.ok(chefens.length > 0);
  for (const { vag } of chefens) assert.equal(fick.developer?.[vag], '403', `en utvecklare når ${vag}`);
  const RADER = { '/chef': 'chef', '/spelbolag': 'spelbolag', '/spelbolag/[bolag]': `spelbolag/${PROVBOLAG.slug}` } as const;
  const inloggningen = (vag: keyof typeof RADER) => `307 /logga-in?till=%2F${RADER[vag].replace('/', '%2F')}`;
  for (const slag of ['ingen', 'spelare', 'bolag', 'bolag utan medlemskap']) assert.equal(fick[slag]?.['/chef'], inloggningen('/chef'), slag);
  for (const vag of ['/spelbolag', '/spelbolag/[bolag]'] as const) {
    assert.equal(fick['bolag utan medlemskap']?.[vag], '403', vag);
    assert.equal(fick.bolag?.[vag], '200', vag);
    for (const slag of ['ingen', 'spelare', 'admin']) assert.equal(fick[slag]?.[vag], inloggningen(vag), slag);
  }
  const studions = sidor.filter(({ vag }) => vag === STUDION || vag.startsWith(`${STUDION}/`)).map(({ vag }) => vag);
  assert.equal(studions.length, 6);
  for (const vag of studions) {
    for (const slag of ['admin', 'developer']) assert.equal(fick[slag]?.[vag], '200', `${slag} ${vag}`);
    assert.equal(fick.chief?.[vag], '403', `en chef når ${vag}`);
    for (const slag of ['ingen', 'spelare', 'bolag']) assert.equal(fick[slag]?.[vag], `307 /logga-in?till=${encodeURIComponent(vag)}`, `${slag} ${vag}`);
  }
});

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

test('Scouts konto kommer in på chefens sida, men inte på spelbolagets', async () => {
  const cookie = await kakaFor(scout.namn, scout.losenord);
  const chefens = await oppna('/chef', cookie);
  assert.deepEqual([chefens.utfall, rubrik(chefens.html)], ['200', 'Översikt']);
  // Annars kan bakåtknappen visa sidan ur webbläsarens minne efter utloggningen.
  assert.match(chefens.sparas ?? '', /no-store/);
  assert.equal((await oppna('/spelbolag', cookie)).utfall, '307 /logga-in?till=%2Fspelbolag');
});

test('bolagets konto ser Scout och provbolaget i sin lista, och kommer inte in någon annanstans', async () => {
  const cookie = await kakaFor(bolagets.namn, bolagets.losenord);
  const { utfall, html } = await oppna('/spelbolag', cookie);
  assert.equal(utfall, '200');
  assert.deepEqual([...html.matchAll(/href="\/spelbolag\/([^"/]+)"/g)].map(([, slug]) => slug), [PROVBOLAG.slug, 'scout']);
  assert.equal(html.split('Du är administratör</').length - 1, 2);
  assert.equal((await oppna('/chef', cookie)).utfall, '307 /logga-in?till=%2Fchef');

  for (const slug of [PROVBOLAG.slug, 'scout']) assert.equal((await oppna(`/spelbolag/${slug}`, cookie)).utfall, '200', slug);
  // Ett bolag som finns och ett som inte finns ger samma svar. Annars syns det vilka bolag Scout har.
  const [annat, inget] = [await oppna(`/spelbolag/${ANNAT_BOLAG}`, cookie), await oppna('/spelbolag/finns-inte', cookie)];
  assert.deepEqual([annat.utfall, inget.utfall], ['403', '403']);
  assert.ok(!annat.html.includes('Annat bolag'));
});

test('medlemskapet avgör, i samma inloggning: inget, ett och ett avstängt', async () => {
  const namn = extra('bolag utan medlemskap');
  const cookie = await kakaFor(namn, scout.losenord);
  const egen = `/spelbolag/${PROVBOLAG.slug}`;
  const bada = async (): Promise<string[]> => [(await oppna('/spelbolag', cookie)).utfall, (await oppna(egen, cookie)).utfall];
  assert.deepEqual(await bada(), ['403', '403']);
  try {
    await sattMedlemskap(pool, namn, 'active');
    // Med ett enda bolag finns inget att välja.
    assert.deepEqual(await bada(), [`307 ${egen}`, '200']);
    assert.equal((await oppna('/spelbolag/scout', cookie)).utfall, '403');
    await sattMedlemskap(pool, namn, 'suspended');
    assert.deepEqual(await bada(), ['403', '403']);
  } finally {
    await sattMedlemskap(pool, namn, null);
  }
});

test('fel lösenord och ett namn som inte finns ger samma 401 och ingen kaka, och en annan sajt nekas', async () => {
  const nej = async (svaret: Response) => {
    const { begaran, ...kropp } = (await svaret.json()) as { begaran?: unknown };
    assert.equal(typeof begaran, 'string');
    return { status: svaret.status, kropp, kakor: satta(svaret) };
  };
  for (const { namn, losenord } of [...konton, { namn: 'finns-inte-prov', losenord: scout.losenord }]) {
    const fel = await loggaInMed(namn, `${losenord.slice(1)}${losenord[0] === 'x' ? 'y' : 'x'}`);
    assert.deepEqual(await nej(fel), { status: 401, kropp: { kod: 'ej_inloggad' }, kakor: [] });
  }
  const utifran = await skicka('/api/konto/logga-in', { namn: scout.namn, losenord: scout.losenord }, { origin: 'https://annan.example' });
  assert.deepEqual(await nej(utifran), { status: 403, kropp: { kod: 'nekad' }, kakor: [] });
});

// I Chrome, genom sidan ------------------------------------------------------------------------------------------

test('återvägen till /chef: fel uppgifter ger samma ord, rätt ger sidan, och efter utloggningen visar bakåt den inte', async () => {
  const { sida, fel, stang: stangFonster } = await fonster('/chef');
  assert.equal(sida.url(), `${adress}/logga-in?till=%2Fchef`);
  const besked = sida.getByRole('main').getByRole('alert');
  for (const namn of [scout.namn, 'finns-inte-prov']) {
    const svaret = sida.waitForResponse(`${adress}/api/konto/logga-in`);
    await fyllOchSkicka(sida, namn, 'fel-losenord-prov');
    assert.equal((await svaret).status(), 401);
    await sida.getByRole('button', { name: 'Logga in' }).and(sida.locator(':enabled')).waitFor();
    assert.equal(await besked.innerText(), 'Fel användarnamn eller lösenord. Försök igen.', namn);
    const falt = sida.getByLabel('Lösenord');
    assert.equal(await falt.inputValue(), '');
    // Fokus ligger i fältet, och felet är fältets beskrivning. Annars hör den som använder skärmläsare bara Lösenord.
    const ruta = await besked.getAttribute('id');
    assert.ok(ruta);
    assert.equal(await falt.and(sida.locator(':focus')).getAttribute('aria-describedby', { timeout: 5_000 }), ruta);
  }
  // Chrome skriver en egen rad för varje svar över 399.
  const nekade = riktiga(fel);
  assert.equal(nekade.length, 4, nekade.join('\n'));
  assert.ok(nekade.every((rad) => /401/.test(rad)), nekade.join('\n'));

  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/chef');
  assert.equal(await sidrubrik(sida), 'Översikt');
  const menyn = await sida.getByRole('navigation').first().innerText();
  assert.match(menyn, /Översikt[^]*Bolag[^]*Konton/);
  // Ingen har spelat. Talen är riktiga nollor, och inget är ett streck eller gick inte att läsa.
  const oversikten = await enRad(sida.getByRole('main'));
  assert.match(oversikten, /0,00 kr Insats 0,00 kr Utbetalning 0,00 kr Resultat 0 Rundor Aktiva spelare 0 .*Inga rundor under perioden/);
  assert.doesNotMatch(oversikten, /—|Kunde inte läsas/);

  const gammal = (await sida.context().cookies()).map(({ name, value }) => `${name}=${value}`).join('; ');
  await loggaUt(sida);
  assert.deepEqual(await kaknamn(sida), []);
  // Den som har kopierat kakan är också ute.
  assert.equal((await oppna('/chef', gammal)).utfall, '307 /logga-in?till=%2Fchef');
  await sida.goBack();
  await framme(sida, '/logga-in?till=%2Fchef');
  await sida.getByLabel('Lösenord').waitFor();
  assert.equal(await sida.getByRole('heading', { name: 'Översikt' }).count(), 0);
  assert.deepEqual(riktiga(fel), nekade);
  await stangFonster();
});

test('Scouts konto väljer roll, och en främmande adress i till leder aldrig dit', async () => {
  for (const till of ['https://annan.example/chef', '//annan.example/chef', '/\\annan.example']) {
    const { sida, fel, stang: stangFonster } = await fonster(`/logga-in?${new URLSearchParams({ till })}`);
    await fyllOchSkicka(sida, scout.namn, scout.losenord);
    await framme(sida, '/logga-in/roll');
    assert.equal(await sidrubrik(sida), 'Vad ska du göra?', till);
    // Den som redan är inne går samma väg, utan formulär.
    await sida.goto(`${adress}/logga-in?${new URLSearchParams({ till })}`);
    assert.equal(sida.url(), `${adress}/logga-in/roll`);

    // Vem som är inloggad syns också på en telefon, där sidan inte har någon meny.
    for (const width of [1280, 390]) {
      await sida.setViewportSize({ width, height: 800 });
      assert.equal(await sida.getByText('Scout prov', { exact: true }).filter({ visible: true }).count(), 1, String(width));
    }

    const innehall = sida.getByRole('main');
    assert.equal(await innehall.getByRole('link').count(), 2);
    assert.doesNotMatch(await innehall.innerText(), /Kommer/);
    await innehall.getByRole('link', { name: /Chef/ }).click();
    await framme(sida, '/chef');
    assert.deepEqual(riktiga(fel), []);
    await stangFonster();
  }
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

test('bolagets konto går från startsidan till sitt bolag, bredvid Scouts, och loggar bara ut sig självt', async () => {
  const { sida, fel, stang: stangFonster } = await fonster('/');
  const synliga = (text: string) => sida.getByText(text, { exact: true }).filter({ visible: true }).count();
  await sida.getByRole('link', { name: 'Logga in' }).click();
  await framme(sida, '/logga-in');
  await fyllOchSkicka(sida, bolagets.namn, bolagets.losenord);
  await framme(sida, '/spelbolag');
  assert.equal(await sidrubrik(sida), 'Vilket bolag?');
  await sida.getByRole('link', { name: new RegExp(PROVBOLAG.namn) }).click();
  await framme(sida, `/spelbolag/${PROVBOLAG.slug}`);
  assert.equal(await sidrubrik(sida), 'Era spel');
  assert.match(await sida.getByRole('navigation').first().innerText(), /Spel[^]*Rapport[^]*Team/);
  // Namnet och Byt bolag syns en gång på varje skärm, och på en telefon på tvären är sidhuvudet en enda rad.
  for (const [width, height] of [[1280, 800], [390, 844], [844, 390]] as const) {
    await sida.setViewportSize({ width, height });
    assert.deepEqual([await synliga(PROVBOLAG.namn), await synliga('Byt bolag')], [1, 1], `${width}x${height}`);
  }
  assert.ok((await sida.getByRole('banner').boundingBox())!.height < 80);
  await sida.getByRole('link', { name: 'Byt bolag' }).click();
  await framme(sida, '/spelbolag');
  await sida.getByRole('link', { name: new RegExp(PROVBOLAG.namn) }).click();
  await framme(sida, `/spelbolag/${PROVBOLAG.slug}`);
  await loggaUt(sida);

  // Samma fönster, nu med Scout först. Bolagets sida frågar ändå efter bolagets konto, och leder tillbaka dit.
  await sida.goto(`${adress}/chef`);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/chef');
  await sida.goto(`${adress}/spelbolag/${PROVBOLAG.slug}`);
  assert.equal(sida.url(), `${adress}/logga-in?till=%2Fspelbolag%2F${PROVBOLAG.slug}`);
  await fyllOchSkicka(sida, bolagets.namn, bolagets.losenord);
  await framme(sida, `/spelbolag/${PROVBOLAG.slug}`);
  assert.deepEqual(await kaknamn(sida), ['__Host-bolag', '__Host-scout']);
  await loggaUt(sida);
  assert.deepEqual(await kaknamn(sida), ['__Host-scout']);
  await sida.goto(`${adress}/chef`);
  assert.equal(await sidrubrik(sida), 'Översikt');
  assert.deepEqual(riktiga(fel), []);
  await stangFonster();
});

test('ett konto utan bolag får ett besked på svenska, och kan logga ut därifrån', async () => {
  const { sida, fel, stang: stangFonster } = await fonster('/logga-in');
  await fyllOchSkicka(sida, extra('bolag utan medlemskap'), scout.losenord);
  await framme(sida, '/spelbolag');
  assert.match(await sidrubrik(sida), /Du har inte\s+tillgång/);
  await loggaUt(sida);
  assert.deepEqual(await kaknamn(sida), []);
  assert.ok(riktiga(fel).length > 0 && riktiga(fel).every((rad) => /403/.test(rad)), riktiga(fel).join('\n'));
  await stangFonster();
});

test('med avstängda skript skickar Enter ingenting, och inget av det ifyllda hamnar i adressen', async () => {
  const { sida, stang: stangFonster } = await fonster('/logga-in?till=%2Fchef', false);
  const skickat: string[] = [];
  sida.on('request', (fraga) => {
    if (fraga.isNavigationRequest() || fraga.method() !== 'GET') skickat.push(`${fraga.method()} ${fraga.url()}`);
  });
  await sida.getByLabel('Användarnamn eller e-post').fill('namn-prov');
  await sida.getByLabel('Lösenord').fill('losenord-prov');
  await sida.getByLabel('Lösenord').press('Enter');
  await sida.waitForTimeout(500);
  assert.deepEqual(skickat, []);
  assert.equal(sida.url(), `${adress}/logga-in?till=%2Fchef`);
  // Skulle knappen öppnas ändå går uppgifterna i kroppen, aldrig i adressen.
  assert.equal(await sida.locator('form').getAttribute('method'), 'post');
  await stangFonster();
});

// Samma bygge en gång till ----------------------------------------------------------------------------------------

test('utan databasens adress lever webben: startsidan och hälsan svarar, och inloggningen visar ett lugnt besked', async () => {
  const attStanga: (() => Promise<void>)[] = [];
  try {
    const { adress: tom } = await oppnaWebben({ webb: '', ca: databas.ca }, attStanga);
    const halsan = await fetch(`${tom}/api/halsa`);
    assert.deepEqual([halsan.status, ((await halsan.json()) as { klar: unknown }).klar], [200, false]);

    const { sida, fel, stang: stangFonster } = await nyttFonster(tom, { sprak: 'sv-SE' });
    assert.match(await sidrubrik(sida), /Live\s+blackjack/);
    const inloggningen = await sida.goto(`${tom}/logga-in?till=%2Fchef`);
    assert.equal(inloggningen?.status(), 200);
    assert.match(await sida.getByRole('main').innerText(), /Det går inte att logga in just nu/);
    assert.equal(await sida.locator('form, input').count(), 0);
    assert.equal(await sida.getByRole('main').getByRole('link').getAttribute('href'), '/');
    assert.doesNotMatch(await sida.content(), /DATABAS|PUBLIK_ADRESS|postgres/);
    assert.deepEqual(riktiga(fel), []);
    await stangFonster();

    const nej = await fetch(`${tom}/api/konto/logga-in`, {
      method: 'POST',
      headers: { origin: tom, 'content-type': 'application/json' },
      body: JSON.stringify({ namn: 'namn-prov', losenord: 'losenord-prov' }),
    });
    const { begaran, ...kropp } = (await nej.json()) as { begaran?: unknown };
    assert.deepEqual([nej.status, kropp, typeof begaran, satta(nej)], [503, { kod: 'lagring' }, 'string', []]);
  } finally {
    for (const ett of attStanga.toReversed()) await ett();
  }
});

test('är spelserverns port upptagen faller starten, och det som hann starta går att stänga', async () => {
  const upptagen = await taPort((_fraga, svar) => void svar.end(), ['127.0.0.1'], [4468, 4478, 4488]);
  const attStanga: (() => Promise<void>)[] = [];
  const port = upptagen.port - 3;
  try {
    await assert.rejects(oppnaWebben(
      { webb: databas.webb, spelserver: databas.spelserver, ca: databas.ca }, attStanga, { port },
    ), new RegExp(`Porten ${upptagen.port} är upptagen`));
    assert.equal(await svarar(port), true);
  } finally {
    for (const ett of attStanga.toReversed()) await ett();
    await upptagen.stang();
  }
  assert.equal(await svarar(port), false);
});

test('tar ett annat program porten medan spelservern startar provas nästa, och den egna är den som svarar', () => medEgenPlats(async (plats) => {
  const [forsta, andra] = [await ledigPort([4480, 4481, 4482]), await ledigPort([4483, 4484, 4485])];
  const start = startaSpelservern({
    publik: 'http://localhost:4440', hemlighet: randomBytes(32).toString('base64url'), databas: databas.spelserver, ca: databas.ca,
    portar: [forsta, andra],
  });
  // Faller taPortenUnderStarten är det dess fel som ska synas.
  start.catch(() => {});
  const annan = await taPortenUnderStarten(plats, forsta);
  try {
    const egen = await start;
    try {
      assert.equal(egen.adress, `http://127.0.0.1:${andra}`);
      assert.equal(await Promise.race([egen.slut.then(() => 'död'), vila(500, 'lever')]), 'lever');
    } finally {
      await egen.stang();
    }
    assert.deepEqual(await readdir(plats), []);
  } finally {
    await annan.stang();
  }
}));

test('svarar inte databasen visar registreringen ett lugnt besked, inte felsidan', async () => {
  const attStanga: (() => Promise<void>)[] = [];
  try {
    const borta = new URL(databas.webb);
    borta.hostname = 'db.exempel.invalid';
    const { adress: utan } = await oppnaWebben({ webb: borta.href, ca: databas.ca }, attStanga);
    for (const sok of ['', `?bolag=${PROVBOLAG.slug}`]) {
      const { utfall, html } = await oppna(`/logga-in/registrera${sok}`, '', utan);
      assert.equal(utfall, '200', sok);
      assert.match(html, /Nya konton(?:<[^>]*>|\s)+är stängda/, sok);
      assert.doesNotMatch(html, /<form|<input|exempel\.invalid|ENOTFOUND/, sok);
    }
  } finally {
    for (const ett of attStanga.toReversed()) await ett();
  }
});

// Bolagets och chefens sidor med utlagda spel ----------------------------------------------------------------------

test('bolaget ser sina spel och sin lobbyadress, och ett annat bolag ger samma nej som ett som inte finns', async (t) => {
  const { sida, fel } = await iChrome(t);
  await laggUtSpelen(igang);
  await sida.goto(`${adress}/logga-in`);
  await fyllOchSkicka(sida, bolagets.namn, bolagets.losenord);
  await framme(sida, '/spelbolag');
  await provaEraSpel(sida, adress);
  assert.deepEqual(utanSidbytet(fel), []);
  await provaNekade(sida, adress);
});

test('chefen ser de riktiga bolagen och går in på Provbolaget, och ett okänt bolag ger 404', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/chef`);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/chef');
  await provaChefensBolag(sida, adress);
  assert.deepEqual(utanSidbytet(fel), []);
  await provaOkantBolag(sida, adress);
});

test('chefen skapar ett bolag, lägger till och tar bort en scen och bjuder in, och frågan om osparat kommer först', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/chef/bolag`);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/chef/bolag');
  await provaNyttBolag(sida, adress);
  // Den upptagna adressen och personen som redan var inbjuden. Chrome skriver två rader om varje nej.
  const nekade = utanSidbytet(fel);
  assert.ok(nekade.length === 4 && nekade.every((rad) => /\b409\b/.test(rad)), nekade.join('\n'));
});

test('bolaget bjuder in en läsare och drar tillbaka inbjudan, och det nya bolagets team är lika stängt som ett som inte finns', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/logga-in`);
  await fyllOchSkicka(sida, bolagets.namn, bolagets.losenord);
  await framme(sida, '/spelbolag');
  await provaErtTeam(sida, adress);
  // Den avstängda som bjuds in igen.
  const nekade = utanSidbytet(fel);
  assert.ok(nekade.length === 2 && nekade.every((rad) => /\b409\b/.test(rad)), nekade.join('\n'));
  await provaNekade(sida, adress, '/team');
});

test('bolaget lägger ut ett spel med bara tangentbordet, och det står i lobbyn, i 390 och 1280 punkter', async (t) => {
  const { sida, fel } = await iChrome(t);
  await geEgnaScener({ databas, bolag: PROVBOLAG.slug });
  await sida.goto(`${adress}/spelbolag/${PROVBOLAG.slug}`);
  await fyllOchSkicka(sida, bolagets.namn, bolagets.losenord);
  await framme(sida, `/spelbolag/${PROVBOLAG.slug}`);
  await provaNyttSpel(sida, adress);
  assert.deepEqual(utanSidbytet(fel), []);
});

test('bolaget byter namn och gräns på spelet, pausar det och öppnar det igen, på samma adress hela vägen', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/spelbolag/${PROVBOLAG.slug}`);
  await fyllOchSkicka(sida, bolagets.namn, bolagets.losenord);
  await framme(sida, `/spelbolag/${PROVBOLAG.slug}`);
  await provaAndraSpelet(sida, adress, oppna);
  assert.deepEqual(utanSidbytet(fel), []);
});

test('chefen söker upp en spelare, ser startkrediten, spärrar och öppnar kontot, och ser sig själv i personalen', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/chef`);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/chef');
  await provaKonton(sida, adress);
  assert.deepEqual(utanSidbytet(fel), []);
});

// Sist av dem som använder Provbolaget: ett av dess två spel tas bort för gott.
test('chefen pausar, öppnar och tar bort ett spel, stänger och öppnar bolaget, och allt står i journalen', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/chef`);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/chef');
  await provaKontrollen(sida, adress);
  assert.deepEqual(utanSidbytet(fel), []);
});

test('dör studion är allt slut, och efter stängningen är fördelaren, webben, studion, spelservern, kanalen, dealerworkern och databasen borta, och mapparna', async () => {
  assert.deepEqual(await igangNu(igang), ALLT_IGANG);
  await stangPool();
  // Studion startas först. slut är det som startprogrammet väntar på innan det stänger resten.
  await ytor[0]!.stang();
  assert.equal(await Promise.race([slut.then(() => 'slut'), vila(5_000, 'igång')]), 'slut');
  await stang();
  assert.deepEqual(await igangNu(igang), ALLT_BORTA);
});
