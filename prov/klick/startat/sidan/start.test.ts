// Hela startprogrammet, en enda start och utan webbläsare: node verktyg/prov.ts prov/klick/startat/sidan
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { after, test } from 'node:test';
import { bolagBakom, minaBolag, skapaBolag } from '@scout/grund-bolag';
import { skapaPool } from '@scout/grund-databas';
import { loggaIn, oppen, provaSida, skapaApp, skyddad, svar } from '@scout/grund-konton';
import { startaAllt } from '../../start.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import type { Provkonto } from '../../startprogram/typer.ts';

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
const { adress, konton, databas, stang } = await startaAllt();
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
