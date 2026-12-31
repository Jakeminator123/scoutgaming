// Hela startprogrammet och lobbyn, en enda start och en enda Chrome: node verktyg/prov.ts prov/klick/startat/sidan
// Allt som startar webben ligger här. Två filer som bygger webben samtidigt förstör för varandra.
// Lösenorden finns bara i minnet. Inget fel får visa dem, inte heller ett fel från Playwright.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { connect } from 'node:net';
import process from 'node:process';
import { after, test, type TestContext } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { skapaPool } from '@scout/grund-databas';
import { INLOGGNING, PROVLOSENORD } from '@scout/prov-fixtur';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import type { Locator, Page } from 'playwright-core';
import { nyMedspelare } from '../../medspelaren.ts';
import { taPort } from '../../provsida.ts';
import { oppnaWebben, startaAllt } from '../../start.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import {
  adressFor, ANNAT_BOLAG, byggdaSidor, EXTRAKONTON, laggInExtra, rutterna, sattMedlemskap, type Slag, STUDION, vantadRutt, vantadSida,
} from '../../startprogram/matris.ts';
import { ledigPort } from '../../startprogram/klar.ts';
import { medEgenPlats, taPortenUnderStarten } from '../../startprogram/portkrock.ts';
import { FIXTURBOLAG, laggUtSpelen, PROVSPEL } from '../../startprogram/spelen.ts';
import { startaSpelservern } from '../../startprogram/spelservern.ts';
import { type OppenSida, oppnaSida, utanSidbytet } from '../../webblasare.ts';
import { provaChefensBolag, provaEraSpel, provaErtTeam, provaNekade, provaNyttBolag, provaOkantBolag } from './bolagen.ts';
import { laggSko, matRutorna, noteraNar, sedda, syns } from './bordet.ts';
import { bilden, GRA_STUDION, nyBild, OKANT, sammaBild, sparaBilden, tabbaTill, valdI, valen, vantaPaScenen } from './gra-studio.ts';
import {
  bokfort, enter, fokus, knappen, matKonsolen, noteraUtfall, peka, raden, rundansSlut, rutan, sammaPunkt, styrNatet, upptagna, utanNat, utfallen,
} from './handen.ts';
import { brister, loggaInSpelaren } from './lobbyn.ts';
import {
  EN_STARTKREDIT, lasSparad, medEnTill, oppnaBolagetIgen, raknaAllt, sattBolagslage, STARTKREDIT,
} from './registreringen.ts';
import { menyn, provaHistoriken, provaProfilen } from './spelaren.ts';
import { ANNANS_BORD, anslut, bordetFor, handslag } from './spelet.ts';

const svarar = (port: number): Promise<boolean> =>
  new Promise((klar) => {
    const uttag = connect(port, '127.0.0.1', () => {
      uttag.destroy();
      klar(true);
    }).once('error', () => klar(false));
  });

const igang = await startaAllt();
const { adress, konton, databas, ytor, dealerworker, spelserver, kanal, slut, stang } = igang;
after(stang);
const [scout, bolagets] = konton;
assert.ok(scout && bolagets);

const pool = skapaPool({ adress: databas.migrator, ca: databas.ca, max: 2 });
let poolOppen = true;
const stangPool = async (): Promise<void> => {
  if (poolOppen) await pool.end();
  poolOppen = false;
};
after(stangPool);
await laggInExtra(pool, scout.namn);

const extra = (slag: (typeof EXTRAKONTON)[number]['slag']): string => EXTRAKONTON.find((konto) => konto.slag === slag)!.namn;
/** Alla sju. Kontona som provet har lagt till har samma lösenord som Scouts. */
const SLAG: readonly (Slag & { namn?: string; losenord?: string })[] = [
  { slag: 'ingen', roll: null },
  { slag: 'bolag', roll: 'operator', medlem: true, namn: bolagets.namn, losenord: bolagets.losenord },
  { slag: 'admin', roll: 'admin', namn: scout.namn, losenord: scout.losenord },
  ...EXTRAKONTON.map((konto) => ({ ...konto, losenord: scout.losenord })),
];

// Över nätet, genom fördelaren -----------------------------------------------------------------------------------

const skicka = (vag: string, kropp: object, huvuden: Record<string, string> = {}, metod = 'POST'): Promise<Response> =>
  fetch(`${adress}${vag}`, {
    method: metod,
    redirect: 'manual',
    headers: { origin: adress, 'content-type': 'application/json', ...huvuden },
    ...(metod !== 'GET' && { body: JSON.stringify(kropp) }),
  });
const loggaInMed = (namn: string, losenord: string): Promise<Response> => skicka('/api/konto/logga-in', { namn, losenord });
const kakaFor = async (namn: string, losenord: string): Promise<string> => {
  const inne = await loggaInMed(namn, losenord);
  assert.equal(inne.status, 200, `inloggningen av ${namn}`);
  return inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');
};
/** Bara namnen på kakorna i ett svar: värdet är en hemlighet, och ett rött prov skriver ut det som jämförs. */
const satta = (svaret: Response): string[] => svaret.headers.getSetCookie().map((kaka) => kaka.split('=')[0]!);
/** 200, 403, eller 307 och vart. En annan värd skrivs ut hel. */
const oppna = async (vag: string, cookie = '', bas = adress): Promise<{ utfall: string; html: string; sparas: string | null }> => {
  const svaret = await fetch(`${bas}${vag}`, { redirect: 'manual', headers: { cookie } });
  const till = svaret.headers.get('location');
  const html = await svaret.text();
  return { utfall: till === null ? String(svaret.status) : `${svaret.status} ${new URL(till, bas).href.replace(bas, '')}`, html, sparas: svaret.headers.get('cache-control') };
};
const rubrik = (html: string): string | undefined => /<h1[^>]*>([^<]*)</.exec(html)?.[1]?.trim();

test('hälsan säger klar: true genom fördelaren', async () => {
  const halsan = await fetch(`${adress}/api/halsa`);
  assert.equal(halsan.status, 200);
  assert.equal(((await halsan.json()) as { klar: unknown }).klar, true);
});

/** Ett bord som inte finns. Utan inloggning svarar spelservern aldrig om bordet. */
const INGET_BORD = '00000000-0000-4000-8000-0000000005ff';
const kommandovag = (bord: string): string => `/api/shared-room/${bord}/command`;
const arKlar = async (): Promise<unknown> => ((await (await fetch(`${spelserver.adress}/halsa`)).json()) as { klar: unknown }).klar;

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

/** Bordets sida finns först när ett spel är utlagt, och prövas därför för sig, efter laggUtSpelen. */
const BORDSSIDAN = '/[bolag]/[spel]/[spelbord]';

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

let chrome: OppenSida | undefined;
after(() => chrome?.stang());
/** Ett eget fönster per prov, i samma Chrome. */
const fonster = async (vag: string, skript = true): Promise<OppenSida> => {
  chrome ??= await oppnaSida('about:blank');
  const nytt = await chrome.nytt(`${adress}${vag}`, { sprak: 'sv-SE', skript });
  // Här räknas ingen 3D-bild, så ett prov som väntar förgäves behöver inte ta en hel minut av jobbets fyra.
  nytt.sida.setDefaultTimeout(30_000);
  return nytt;
};

/** Playwright skriver ut det ifyllda när något går fel. Därför kastas ett eget fel, utan orsaken. */
async function fyllHemligt(falt: Locator, varde: string): Promise<void> {
  const gick = await falt.fill(varde).then(() => true, () => false);
  if (!gick) throw new Error('Fältet för lösenordet gick inte att fylla i.');
}
async function fyllOchSkicka(sida: Page, namn: string, losenord: string): Promise<void> {
  await sida.getByLabel('Användarnamn eller e-post').fill(namn);
  await fyllHemligt(sida.getByLabel('Lösenord'), losenord);
  await sida.getByRole('button', { name: 'Logga in' }).click();
}
/** Med eget fel, av samma skäl: Playwright skriver ut hela adressen, och den kan ha fel innehåll. */
async function framme(sida: Page, vag: string, bas = adress): Promise<void> {
  const gick = await sida.waitForURL(`${bas}${vag}`).then(() => true, () => false);
  if (!gick) throw new Error(`Sidan kom inte till ${vag}. Den blev kvar på ${new URL(sida.url()).pathname}.`);
}
const sidrubrik = (sida: Page): Promise<string> => sida.getByRole('heading', { level: 1 }).innerText();
const loggaUt = async (sida: Page, till = '/', bas = adress): Promise<void> => {
  await sida.getByRole('button', { name: 'Logga ut' }).click();
  await framme(sida, till, bas);
};
/** Frågan i en adress skrivs aldrig ut. */
const riktiga = (fel: readonly string[]): string[] => utanSidbytet(fel).map((rad) => rad.replace(/\?\S+/g, '?…'));
/** Bara namnen: värdet är en hemlighet. */
const kaknamn = async (sida: Page): Promise<string[]> => (await sida.context().cookies()).map(({ name }) => name).sort();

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
  assert.equal(await sida.getByRole('main').getByText('—', { exact: true }).count(), 4);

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
      // Den grå studion är byggd, och har ett eget prov av sina knappar.
      if (vag === GRA_STUDION) assert.ok(knappar > 0, `${vag} har inget att välja`);
      else assert.equal(knappar, 0, `${vag} har en knapp eller ett fält som inget gör`);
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
      // Steg 1 är tre sätt att börja, och steg 4 är byggt och visar scenen. De andra visar en bild av hur steget ska se ut.
      const byggt = `${STUDION}/${steg}` === GRA_STUDION;
      assert.equal(await innehall.getByRole('img').count(), plats === 0 || byggt ? 0 : 1, steg);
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

test('utan studions adress säger Utvecklare Kommer och är ingen länk, och /studio ger 404', async () => {
  const attStanga: (() => Promise<void>)[] = [];
  try {
    // Samma bygge och samma databas, som webben i produktionen innan studion finns där.
    const { adress: utan, ytor: bara } = await oppnaWebben({ webb: databas.webb, ca: databas.ca }, attStanga);
    assert.equal(bara.length, 1);
    chrome ??= await oppnaSida('about:blank');
    const { sida, fel, stang: stangFonster } = await chrome.nytt(`${utan}/logga-in?${new URLSearchParams({ till: STUDION })}`, { sprak: 'sv-SE' });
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

    chrome ??= await oppnaSida('about:blank');
    const { sida, stang: stangFonster } = await chrome.nytt(`${trasig}/logga-in`, { sprak: 'sv-SE' });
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

// Lobbyn ----------------------------------------------------------------------------------------------------------

/** Ett eget fönster på startsidan, stängt efter provet. */
async function iChrome(t: TestContext): Promise<OppenSida> {
  const oppen = await fonster('/');
  t.after(oppen.stang);
  return oppen;
}
/** Den synliga texten på en rad. Beloppen har hårda mellanslag. */
const enRad = async (del: Locator): Promise<string> => (await del.innerText()).replaceAll(/\s+/g, ' ');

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
  const { sida, fel, stang: stangFonster } = await (chrome ??= await oppnaSida('about:blank')).nytt(adress, { sprak: 'en-GB' });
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
  await sida.getByText('Namnet är upptaget. Välj ett annat.').waitFor();
  // Den som använder skärmläsare hamnar i fältet som ska ändras.
  await sida.getByLabel(SVENSKA.namn, { exact: true }).and(sida.locator(':focus')).waitFor();
  await ryms('felet');
  await sida.goto(`${adress}/logga-in/registrera?bolag=finns-inte`);
  assert.match(await sidrubrik(sida), /Det går inte\s+att skapa konto här/);
  await ryms('nejet');
});

test('utan databasens adress lever webben: startsidan och hälsan svarar, och inloggningen visar ett lugnt besked', async () => {
  const attStanga: (() => Promise<void>)[] = [];
  try {
    const { adress: tom } = await oppnaWebben({ webb: '', ca: databas.ca }, attStanga);
    const halsan = await fetch(`${tom}/api/halsa`);
    assert.deepEqual([halsan.status, ((await halsan.json()) as { klar: unknown }).klar], [200, false]);

    const { sida, fel, stang: stangFonster } = await (chrome ??= await oppnaSida('about:blank')).nytt(tom, { sprak: 'sv-SE' });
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

test('bolaget ser sina spel och sin lobbyadress, och ett annat bolag ger samma nej som ett som inte finns', async (t) => {
  const { sida, fel } = await iChrome(t);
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
  const [marken, lamna] = [knappen(sida, 'Lägg 50,00 kr'), knappen(sida, 'Lämna bordet')];
  await marken.waitFor();
  assert.equal(await fokus(sida), 'mark-5000');
  const insatsen = (kronor: number) => () => sida.locator('[data-bord]').getByText(new RegExp(`^(?:Insats )?${kronor},00\\skr$`)).filter({ visible: true }).first().waitFor();
  const utan = (): Promise<void> => knappen(sida, 'Redo').waitFor({ state: 'detached' });
  const reserverat = async (): Promise<number> => (await bokfort(pool, medspelaren.bordId, extra('spelare'))).reserverat;
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    await sida.setViewportSize({ width, height });
    await lamna.scrollIntoViewIfNeeded();
    const ligger = () => Promise.all([marken, lamna].map((en) => en.boundingBox()));
    const fore = await ligger();
    await sammaPunkt(sida, marken, [insatsen(50), insatsen(100)]);
    assert.equal(await reserverat(), 10_000, `två lika insatser i ${width}`);
    assert.deepEqual(await ligger(), fore, `inget flyttar sig när Ångra och Redo kommer i ${width}`);
    // Ett tryck för mycket träffar ingenting.
    await sammaPunkt(sida, knappen(sida, 'Ångra'), [insatsen(50), utan, () => sida.waitForTimeout(500)]);
    assert.deepEqual([await reserverat(), await ligger()], [0, fore], `efter Ångra i ${width}`);
  }
  await peka(sida, lamna);
  await sida.locator('[data-konsol] button').first().waitFor({ state: 'detached' });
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
  await mattPaTelefonen('insatsfönstret', ['Lägg 50,00 kr', 'Lägg 100,00 kr', 'Ångra', 'Redo', 'Lämna bordet']);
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

  // Båda lämnar bordet, och lobbyns huvud har samma saldo.
  await peka(telefonen.sida, telefonen.knapp('Lämna bordet'));
  await enter(datorn.sida, datorn.knapp('Lämna bordet'), 'Lämna bordet');
  for (const { sida } of [telefonen, datorn]) await sida.locator('[data-konsol] button').first().waitFor({ state: 'detached' });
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

test('dör studion är allt slut, och efter stängningen är fördelaren, webben, studion, spelservern, kanalen, dealerworkern och databasen borta, och mapparna', async () => {
  // Bara det egna. Ett annat startprogram på samma dator kan ta porten 4440 direkt när den blir ledig.
  const kvar = async () => ({
    fordelaren: process.getActiveResourcesInfo().includes('TCPServerWrap'),
    ytorna: await Promise.all(ytor.map((yta) => Promise.race([yta.slut.then(() => false), vila(500, true)]))),
    dealerworkern: await Promise.race([dealerworker.slut.then(() => false), vila(500, true)]),
    spelservern: await Promise.race([spelserver.slut.then(() => false), vila(500, true)]),
    kanalen: await svarar(kanal.port),
    databasen: await svarar(Number(new URL(databas.webb).port)),
    // Studions, webbens, dealerworkerns och spelserverns.
    mapparna: [...ytor, dealerworker, spelserver].map(({ mapp }) => existsSync(mapp)),
  });
  assert.deepEqual(await kvar(), {
    fordelaren: true, ytorna: [true, true], dealerworkern: true, spelservern: true, kanalen: true, databasen: true,
    mapparna: [true, true, true, true],
  });
  await stangPool();
  // Studion startas först. slut är det som startprogrammet väntar på innan det stänger resten.
  await ytor[0]!.stang();
  assert.equal(await Promise.race([slut.then(() => 'slut'), vila(5_000, 'igång')]), 'slut');
  await stang();
  assert.deepEqual(await kvar(), {
    fordelaren: false, ytorna: [false, false], dealerworkern: false, spelservern: false, kanalen: false, databasen: false,
    mapparna: [false, false, false, false],
  });
});
