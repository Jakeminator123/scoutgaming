// Hela startprogrammet, inloggningen, och bolagets och chefens sidor: node verktyg/prov.ts prov/klick/startat/sidan
// Studion står i två filer i ../studion, och spelarens väg i spelaren.test.ts och spelarens-rundor.test.ts. Var och en startar sitt
// eget. Startar en fil till allt: läs avsnittet Provet av hela webben i LAS-MIG.md. Lösenorden finns bara i minnet, och inget fel får visa dem.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readdir } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { test } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { taPort } from '../../provsida.ts';
import { oppnaWebben } from '../../start.ts';
import { geEgnaScener } from '../../startprogram/egna-scener.ts';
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
import { FRAN_LOBBYN, provaGlomt } from './glomt.ts';
import { provaKonton } from './konton.ts';
import { provaKontrollen } from './kontrollen.ts';
import { provaKortleken, provaNekadKortlek } from './kortleken.ts';
import { provaNyttSpel } from './nytt-spel.ts';
import { provaOvningen } from './ovningen.ts';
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
  assert.equal(studions.length, 10);
  for (const vag of studions) {
    for (const slag of ['admin', 'developer']) assert.equal(fick[slag]?.[vag], '200', `${slag} ${vag}`);
    assert.equal(fick.chief?.[vag], '403', `en chef når ${vag}`);
    for (const slag of ['ingen', 'spelare', 'bolag']) assert.equal(fick[slag]?.[vag], `307 /logga-in?till=${encodeURIComponent(vag)}`, `${slag} ${vag}`);
  }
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
    // Fokus ligger i fältet, och felets mening är fältets beskrivning. Annars hör den som använder skärmläsare bara Lösenord.
    const ruta = await besked.locator('p[id]').getAttribute('id');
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
  assert.match(oversikten, / 0,00 kr Resultat de senaste 7 dagarna Inga rundor under perioden .*Insats 0,00 kr Utbetalning 0,00 kr Rundor 0 Aktiva spelare 0 /);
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

test('en övningshand och ett snurr på hjulet går att spela på startsidan, och servern frågas aldrig', async (t) => provaOvningen(await iChrome(t)));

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
    // Stängd är inget fel.
    assert.equal((await fetch(`${tom}/lobby`)).status, 200);

    const { sida, fel, stang: stangFonster } = await nyttFonster(tom, { sprak: 'sv-SE' });
    assert.equal(await sidrubrik(sida), 'Från ett foto till ditt bord');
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

test('svarar inte databasen visar registreringen ett lugnt besked, inte felsidan, och lobbyn svarar 500 efter en enda fråga', async () => {
  // En databas som bryter varje anslutning. Ingen fråga kommer fram, så varje försök är en ny anslutning.
  let forsok = 0;
  const databasen = createServer((uttag) => {
    forsok++;
    uttag.on('error', () => {}).destroy();
  });
  await once(databasen.listen(0, '127.0.0.1'), 'listening');
  const attStanga: (() => Promise<void>)[] = [async () => void databasen.close()];
  try {
    const borta = new URL(databas.webb);
    borta.host = `127.0.0.1:${(databasen.address() as AddressInfo).port}`;
    const { adress: utan } = await oppnaWebben({ webb: borta.href, ca: databas.ca }, attStanga);
    for (const sok of ['', `?bolag=${PROVBOLAG.slug}`]) {
      const { utfall, html } = await oppna(`/logga-in/registrera${sok}`, '', utan);
      assert.equal(utfall, '200', sok);
      assert.match(html, /Nya konton(?:<[^>]*>|\s)+är stängda/, sok);
      assert.doesNotMatch(html, /<form|<input|ECONN|terminated/, sok);
      assert.ok(!html.includes(borta.host), sok);
    }
    // Next ritar en trasig sida två gånger. Läsningen ska ändå vara en.
    for (const vag of ['/lobby', `/${PROVBOLAG.slug}`]) {
      forsok = 0;
      const { utfall, html } = await oppna(vag, '', utan);
      assert.deepEqual([utfall, forsok], ['500', 1], vag);
      assert.match(html, /Det gick inte att hämta spelborden/, vag);
      assert.ok(!html.includes(borta.host), vag);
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

test('chefen skapar ett bolag, tar bort en scen och bjuder in, och frågan om osparat kommer först', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/chef/bolag`);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/chef/bolag');
  await provaNyttBolag(sida, adress, pool);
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

test('chefen ser att spelet svarar och kontrollerar en kortlek, bolaget ser samma lista, och ett annat bolag ger 403', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/chef`);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await framme(sida, '/chef');
  await provaKortleken(sida, adress, pool, () => fyllOchSkicka(sida, bolagets.namn, bolagets.losenord));
  assert.deepEqual(utanSidbytet(fel), []);
  await provaNekadKortlek(sida, adress);
  assert.equal(await arKlar(), true);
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

// Sist av dem som loggar in: det byter lösenordet på bolagets konto.
test('den som har glömt väljer ett nytt lösenord med länken, med bara tangentbordet, och länken gäller en gång', async (t) => {
  const oppen = await fonster(FRAN_LOBBYN);
  t.after(oppen.stang);
  await provaGlomt(oppen, { igang, scout, bolagets, skicka, loggaInMed, kakaFor, oppna, framme });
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
