// Hela startprogrammet och lobbyn, med en enda start: node verktyg/prov.ts prov/klick/startat/sidan
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { after, test, type TestContext } from 'node:test';
import type { Locator } from 'playwright-core';
import { bolagBakom, minaBolag, skapaBolag } from '@scout/grund-bolag';
import { skapaPool } from '@scout/grund-databas';
import { loggaIn, oppen, provaSida, skapaApp, skyddad, svar } from '@scout/grund-konton';
import { startaAllt } from '../../start.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { FIXTURBOLAG, laggUtSpelen, PROVSPEL } from '../../startprogram/spelen.ts';
import type { Provkonto } from '../../startprogram/typer.ts';
import { oppnaSida } from '../../webblasare.ts';
import { brister, loggaInSpelaren } from './lobbyn.ts';

const PORTAR = Array.from({ length: 10 }, (_, i) => 4440 + i);

const svarar = (port: number): Promise<boolean> =>
  new Promise((klar) => {
    const uttag = connect(port, '127.0.0.1', () => {
      uttag.destroy();
      klar(true);
    }).once('error', () => klar(false));
  });
/** Portarna som någon lyssnar på. */
const upptagna = async (portar: readonly number[]): Promise<number[]> => {
  const lyssnar = await Promise.all(portar.map(svarar));
  return portar.filter((_, nr) => lyssnar[nr]);
};
const mappar = (): string[] => readdirSync(tmpdir()).filter((namn) => namn.startsWith('scout-startprogram-'));

const [portarFore, mapparFore] = [await upptagna(PORTAR), mappar()];
const igang = await startaAllt();
const { adress, konton, databas, stang } = igang;
after(stang);
const [scout, bolagets] = konton;
assert.ok(scout && bolagets);

const pool = skapaPool({ adress: databas.webb, ca: databas.ca, max: 2 });
let poolOppen = true;
const stangPool = async (): Promise<void> => {
  if (poolOppen) await pool.end();
  poolOppen = false;
};
after(stangPool);

/** Sidan för inloggning finns inte än. Samma inloggning körs därför här, mot samma databas som webben använder. */
const LANKVAG = '/logga-in/valj-losenord';
const app = skapaApp({
  ursprung: adress,
  pool: async () => pool,
  mejl: null,
  lankvag: LANKVAG,
  sidor: [{ vag: LANKVAG, sok: ['t'] }, { vag: '/spelbolag', sok: [] }],
  klientadress: () => null,
});
const skicka = (huvuden: Record<string, string> = {}): Request =>
  new Request(`${adress}/prov`, { method: 'POST', headers: { origin: adress, ...huvuden } });
const loggaInMed = ({ namn }: Provkonto, losenord: string): Promise<Response> => {
  const rutt = oppen(app, { slag: 'skriv' }, ({ begaran }) => loggaIn(app, { namn, losenord, ytor: ['scout', 'operator'], begaran }));
  return rutt(skicka(), { params: Promise.resolve({}) });
};
const kakaFor = async (konto: Provkonto): Promise<string> => {
  const inne = await loggaInMed(konto, konto.losenord);
  assert.equal(inne.status, 200);
  return inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');
};
/** Sidan genom fördelaren: status, vart den skickar och rubriken. */
const oppna = async (vag: string, cookie: string): Promise<{ status: number; till: string | null; rubrik: string | undefined }> => {
  const svaret = await fetch(`${adress}${vag}`, { redirect: 'manual', headers: { cookie } });
  const rubrik = /<h1[^>]*>([^<]*)</.exec(await svaret.text())?.[1];
  return { status: svaret.status, till: svaret.headers.get('location'), rubrik };
};

test('hälsan säger klar: true genom fördelaren', async () => {
  const halsan = await fetch(`${adress}/api/halsa`);
  assert.equal(halsan.status, 200);
  assert.equal(((await halsan.json()) as { klar: unknown }).klar, true);
});

test('chefens sida utan inloggning skickar till inloggningen', async () => {
  const utan = await fetch(`${adress}/chef`, { redirect: 'manual' });
  assert.equal(utan.status, 307);
  assert.equal(new URL(utan.headers.get('location') ?? '', adress).href, `${adress}/logga-in?till=%2Fchef`);
});

test('Scouts konto kommer in på chefens sida, men inte på spelbolagets', async () => {
  const cookie = await kakaFor(scout);
  assert.deepEqual(await oppna('/chef', cookie), { status: 200, till: null, rubrik: 'Översikt' });
  const nekad = await oppna('/spelbolag', cookie);
  assert.deepEqual([nekad.status, nekad.till], [307, '/logga-in?till=%2Fspelbolag']);
});

test('bolagets konto kommer in på spelbolagets sida, som administratör i Scout och provbolaget och ingen annanstans', async () => {
  const cookie = await kakaFor(bolagets);
  assert.deepEqual(await oppna('/spelbolag', cookie), { status: 200, till: null, rubrik: 'Era spel' });
  const nekad = await oppna('/chef', cookie);
  assert.deepEqual([nekad.status, nekad.till], [307, '/logga-in?till=%2Fchef']);

  // Sidan har inget innehåll än och frågar inte efter medlemskapet. Därför prövas det här med dörrarna den ska använda.
  const sida = { huvuden: new Headers({ cookie, host: new URL(adress).host }), vag: '/spelbolag' };
  const mina = await provaSida(app, { yta: 'operator' }, sida, minaBolag);
  assert.ok('data' in mina, JSON.stringify(mina));
  assert.deepEqual(mina.data.map(({ slug, hus, roll }) => [slug, hus, roll]), [[PROVBOLAG.slug, false, 'admin'], ['scout', true, 'admin']]);

  const skapa = skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.skapa' }, async ({ tx, aktor, begaran }) => {
    await skapaBolag(tx, aktor, { slug: 'annat-bolag', namn: 'Annat bolag', valuta: 'SEK', requestId: begaran });
    return svar(200, { ok: true });
  });
  assert.equal((await skapa(skicka({ cookie: await kakaFor(scout) }), { params: Promise.resolve({}) })).status, 200);
  const bakom = async (slug: string): Promise<string> => {
    const utfall = await provaSida(app, { yta: 'operator' }, sida, (tx, aktor) => bolagBakom(tx, aktor, slug, 'spel.skapa'));
    return 'nej' in utfall ? utfall.nej : utfall.data.bolag.namn;
  };
  assert.deepEqual([await bakom(PROVBOLAG.slug), await bakom('annat-bolag')], [PROVBOLAG.namn, 'nekad']);
});

test('fel lösenord ger 401 och ingen kaka', async () => {
  for (const konto of konton) {
    const nekad = await loggaInMed(konto, [...konto.losenord].toReversed().join(''));
    assert.equal(nekad.status, 401);
    assert.deepEqual(nekad.headers.getSetCookie(), []);
  }
});

/** En sida i Chrome på svenska, stängd efter provet. */
async function iChrome(t: TestContext): ReturnType<typeof oppnaSida> {
  const oppen = await oppnaSida('about:blank');
  t.after(oppen.stang);
  await oppen.sida.setExtraHTTPHeaders({ 'accept-language': 'sv' });
  return oppen;
}
/** Den synliga texten på en rad. Beloppen har hårda mellanslag. */
const enRad = async (del: Locator): Promise<string> => (await del.innerText()).replaceAll(/\s+/g, ' ');
/** Chrome avbryter det som hämtas när besökaren går vidare. Det är inget fel på sidan. */
const utanAvbrutna = (fel: readonly string[]): string[] => fel.filter((rad) => !rad.endsWith(': net::ERR_ABORTED'));

test('utan utlagda spel är lobbyn tom på båda adresserna, och ett okänt bolag finns inte', async () => {
  const TOMT = 'Här finns inga öppna spelbord just nu';
  for (const [vag, status, ord] of [['/lobby', 200, TOMT], [`/${PROVBOLAG.slug}`, 200, TOMT], ['/finns-inte', 404, 'finns inte']] as const) {
    const svaret = await fetch(`${adress}${vag}`, { headers: { 'accept-language': 'sv' } });
    assert.equal(svaret.status, status, vag);
    const html = await svaret.text();
    assert.ok(html.includes(ord), `${vag}: ${ord}`);
    assert.equal(html.includes(TOMT), status === 200, vag);
  }
});

test('Logga in beter sig likadant på startsidan och i båda lobbyerna', async () => {
  const lankar = async (vag: string): Promise<number> =>
    (await (await fetch(`${adress}${vag}`)).text()).match(/<a [^>]*href="\/logga-in/g)?.length ?? 0;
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
    assert.deepEqual(utanAvbrutna(fel), [], sida.url());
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

test('en inloggad spelare ser sitt namn och saldo i lobbyn, men inga sidor som inte finns', async (t) => {
  const { sida, fel } = await iChrome(t);
  await loggaInSpelaren(sida, igang);
  await sida.goto(`${adress}/lobby`);
  const huvudet = await enRad(sida.getByRole('banner'));
  assert.match(huvudet, /Spelare A1 .*1 000,00 kr/);
  assert.doesNotMatch(huvudet, /Logga in/);
  assert.doesNotMatch(await sida.content(), /Profil|Historik/);
  assert.deepEqual(utanAvbrutna(fel), []);
});

test('efter stängningen svarar ingen port, och ingen tillfällig mapp är kvar', async () => {
  const databasport = Number(new URL(databas.webb).port);
  const vara = (await upptagna(PORTAR)).filter((port) => !portarFore.includes(port));
  assert.ok(vara.length >= 2 && vara.includes(Number(new URL(adress).port)), `fördelaren och webben: ${vara}`);
  assert.ok(await svarar(databasport));
  assert.equal(mappar().length, mapparFore.length + 1);
  await stangPool();
  await stang();
  assert.deepEqual(await upptagna([...vara, databasport]), []);
  assert.deepEqual(mappar().filter((namn) => !mapparFore.includes(namn)), []);
});
