// Hela programmet som egen process mot riktig PostgreSQL: dödad mitt i ett jobb, stoppad, kraschad och nekad.
import assert from 'node:assert/strict';
import { type ChildProcess, fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test, type TestContext } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { begarRadering, registreraFil } from '@scout/grund-filer';
import { filsokvag } from '@scout/grund-filer/format';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { nyProvdatabas, provadress, type Provdatabas } from '@scout/prov-databas';
import { TIDER } from '../forsok.ts';
import { farStada, kravKlocka, LANGSTA_SVAR } from '../program.ts';
import { borjaRaderingen, jobbraden, koaJobb, laggInUnderlag, mapprader, nyPerson } from './hjalp.ts';

/** Lång, för datorn kör ofta flera sviter samtidigt. */
const LANGST = 60_000;
/** Så länge att jobbet aldrig blir klart av sig själv under provet. */
const LANGT_JOBB = { vantaMs: 3_600_000 };

/**
 * Provet styr processen genom kanalen: ett fel som ingen fångar, eller SIGTERM. Windows har inga signaler, så där skickas
 * händelsen. PROVETS_KLOCKA ställer processens klocka så många millisekunder fel. Med PROVETS_VARD leder varje värdnamn till den
 * egna datorn, så att databasen kan heta som en i molnet.
 */
const STYRNING = `data:text/javascript,import dns from 'node:dns';
import tls from 'node:tls';
if (process.env.PROVETS_VARD) {
  const sla = dns.lookup;
  dns.lookup = (namn, val, svar) => sla('127.0.0.1', val, svar);
  tls.checkServerIdentity = () => undefined;
}
process.on('message', ({ krasch }) => {
  if (krasch) setTimeout(() => { throw new Error(krasch); });
  else if (process.platform === 'win32') process.emit('SIGTERM');
  else process.kill(process.pid, 'SIGTERM');
});
const fel = Number(process.env.PROVETS_KLOCKA ?? 0);
if (fel) {
  const Ratt = Date;
  globalThis.Date = class extends Ratt {
    constructor(...del) { super(...(del.length ? del : [Ratt.now() + fel])); }
    static now() { return Ratt.now() + fel; }
  };
}`;

type Rad = { handelse: string; jobb?: string; kod?: string; lage?: string; antal?: number };
type Korning = {
  barn: ChildProcess;
  rader: Rad[];
  utdata(): string;
  /** Väntar på händelsen, för ett visst jobb om det anges. */
  tills(handelse: string, jobb?: string): Promise<void>;
  /** Klar när processen är borta. Kastar om utdatan bar ett värde ur miljön. */
  slut: Promise<number | null>;
  /** Slutkoden, eller null när processen dödades. Faller när den aldrig slutar. */
  slutkod(): Promise<number | null>;
  klar: boolean;
};
type Varld = { databas: Provdatabas; admin: Databaspool; studio: Databaspool; mapp: string; filmapp: string; starta(andrat?: Record<string, string | undefined>): Korning };

async function vantaTills(sant: () => boolean | Promise<boolean>, vad: string): Promise<void> {
  for (const slut = Date.now() + LANGST; !(await sant()); await vila(25)) assert.ok(Date.now() < slut, `${vad} kom aldrig`);
}

async function varld(t: TestContext): Promise<Varld> {
  const databas = await nyProvdatabas(t);
  await laggInUnderlag(databas.admin);
  const rot = realpathSync(mkdtempSync(join(tmpdir(), 'scout-programmet-')));
  const cafil = join(rot, 'ca.crt');
  writeFileSync(cafil, databas.ca);
  const adress = databas.adress('dealerworker');
  const barnen: Korning[] = [];
  t.after(async () => {
    for (const { barn, slut } of barnen) {
      barn.kill('SIGKILL');
      await slut;
    }
    rmSync(rot, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  const starta: Varld['starta'] = (andrat = {}) => {
    const egna: Record<string, string | undefined> = {
      DEALERWORKER_DATABAS_URL: adress, DEALERWORKER_MAPP: join(rot, 'arbete'), DEALERWORKER_FILMAPP: join(rot, 'filer'), NODE_EXTRA_CA_CERTS: cafil, ...andrat,
    };
    const { SystemRoot, TEMP, TMPDIR } = process.env;
    const barn = fork(join(import.meta.dirname, 'pahittad.ts'), [], {
      env: { SystemRoot, TEMP, TMPDIR, ...egna }, execArgv: ['--import', STYRNING], stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let utdata = '';
    const rader: Rad[] = [];
    barn.stderr!.on('data', (bit) => (utdata += bit));
    createInterface({ input: barn.stdout! }).on('line', (rad) => {
      utdata += `${rad}\n`;
      // Allt på stdout är loggens rader.
      rader.push(JSON.parse(rad) as Rad);
    });
    let slutat = false;
    const korning: Korning = {
      barn, rader, utdata: () => utdata, klar: false,
      // close kommer aldrig när det är vi som bryter kanalen. Därför väntas slutet och utdatan in var för sig.
      slut: Promise.all([once(barn, 'exit'), once(barn.stdout!, 'end'), once(barn.stderr!, 'end')]).then(([[kod]]) => {
        slutat = true;
        // Varje körning, hur den än slutade: inget värde ur miljön, inget lösenord och ingen sökväg.
        for (const hemligt of [...Object.values(egna), new URL(adress).password, basename(rot)]) {
          if (hemligt) assert.ok(!utdata.includes(hemligt), 'utdatan bär ett värde ur miljön');
        }
        return kod as number | null;
      }),
      async slutkod() {
        await vantaTills(() => slutat, 'slutet');
        return korning.slut;
      },
      tills: (handelse, jobb) =>
        vantaTills(() => {
          const kom = rader.some((rad) => rad.handelse === handelse && (jobb === undefined || rad.jobb === jobb));
          assert.ok(kom || !slutat, `processen slutade före ${handelse}: ${utdata}`);
          return kom;
        }, handelse),
    };
    // Faller prövningen ovan ska provet falla där det läser slut, inte som ett fel ingen tog hand om.
    korning.slut.catch(() => {});
    barn.on('message', (besked) => (korning.klar = besked === 'klar'));
    barnen.push(korning);
    return korning;
  };
  return { databas, admin: databas.admin, studio: databas.som('studio'), mapp: join(rot, 'arbete', 'jobb'), filmapp: join(rot, 'filer'), starta };
}

/** Köar ett jobb och väntar tills det har skrivit sin fil och står mitt i arbetet. */
async function mittIJobbet({ studio, mapp }: Varld, korning: Korning, nr: number): Promise<string> {
  const id = await koaJobb(studio, nr, { payload: LANGT_JOBB });
  await korning.tills('mapp_oppnad', id);
  await vantaTills(() => readdirSync(join(mapp, id), { recursive: true }).length === 2, 'filen');
  return id;
}

/** En fil på disken och i registret, begärd bort. Svaret är id:t och platsen på disken. */
async function begardFil({ studio, filmapp }: Varld, nr: number, store: 'blob' | 'public'): Promise<{ id: string; plats: string }> {
  const id = `00000000-0000-4000-8000-000000000${nr}`;
  const innehall = Buffer.from(`fil ${nr}`);
  const sha256 = createHash('sha256').update(innehall).digest('hex');
  const contentType = 'image/webp';
  const path = filsokvag('bakgrunder', id, sha256, contentType);
  const access = store === 'public' ? 'public' : 'private';
  await skapaLokalKlient(filmapp).put(path, innehall, { access, contentType, nyckel: 'lokal', abortSignal: AbortSignal.timeout(LANGST) });
  await transaktion(studio, (tx) => registreraFil(tx, { id, slag: 'bakgrunder', store, path, sha256, bytes: innehall.length, contentType, personId: null }));
  await transaktion(studio, (tx) => begarRadering(tx, { ids: [id] }));
  const plats = join(filmapp, access, path);
  assert.ok(existsSync(plats));
  return { id, plats };
}

/** Miljön för samma databas under ett namn som i molnet, med en egen arbetsmapp. */
function paNatet({ databas, mapp }: Varld): Record<string, string> {
  const adress = new URL(databas.adress('dealerworker'));
  adress.hostname = 'db.example.test';
  return { DEALERWORKER_DATABAS_URL: adress.href, DEALERWORKER_MAPP: join(mapp, '../../annan'), PROVETS_VARD: adress.hostname };
}

/** Väntar tills kön har stått tom ett tag: jobbet får hämtas först en stund efter starten. Då har städningen haft sin tur. */
async function efterTomKo({ studio }: Varld, korning: Korning, nr: number): Promise<void> {
  await korning.tills('startad');
  await korning.tills('mapp_tom', await koaJobb(studio, nr, { nu: new Date(Date.now() + 1_500) }));
}

test('dödad mitt i jobbet: nästa start tömmer mappen och svarar för den innan den hämtar något', async (t) => {
  const v = await varld(t);
  const forsta = v.starta();
  const dodat = await mittIJobbet(v, forsta, 101);
  assert.ok(forsta.klar, 'den som startade processen fick veta att allt var klart');
  forsta.barn.kill('SIGKILL');
  assert.notEqual(await forsta.slutkod(), 0);
  assert.deepEqual(readdirSync(v.mapp), [dodat], 'mappen är kvar');
  const [oppen] = await mapprader(v.admin);
  assert.deepEqual([oppen?.jobb, oppen?.tomd], [dodat, null], 'raden är öppen');
  assert.equal((await jobbraden(v.admin, dodat)).lage, 'running');

  // Jobbet ligger redan i kön, så det är bara tömningen som kan hålla det tillbaka.
  const nasta = await koaJobb(v.studio, 102);
  const andra = v.starta();
  await andra.tills('mapp_tom', nasta);
  // Städningen kommer när kön är tom, och när det är hör inte hit.
  const jobbens = andra.rader.filter(({ handelse }) => handelse !== 'stadning_klar');
  assert.deepEqual(jobbens.map(({ handelse, jobb }) => [handelse, jobb]), [
    ['startad', undefined], ['mapp_tom', dodat], ['jobb_hamtat', nasta], ['mapp_oppnad', nasta], ['jobb_klart', nasta], ['mapp_tom', nasta],
  ]);
  assert.deepEqual(readdirSync(v.mapp), []);
  const rader = await mapprader(v.admin);
  assert.deepEqual(rader.map(({ jobb, arbetare, tomd }) => [jobb, arbetare, tomd !== null]), [[dodat, oppen!.arbetare, true], [nasta, oppen!.arbetare, true]]);
  assert.equal((await jobbraden(v.admin, nasta)).lage, 'succeeded');
  andra.barn.disconnect();
  assert.equal(await andra.slutkod(), 0);
});

test('ett snällt stopp lämnar tillbaka jobbet utan att räkna försöket, tömmer mappen och slutar med 0', async (t) => {
  const v = await varld(t);
  const satten: Record<string, (barn: ChildProcess) => void> = {
    'bruten kanal': (barn) => barn.disconnect(),
    SIGTERM: (barn) => void barn.send({}),
  };
  for (const [nr, [satt, stoppa]] of Object.entries(satten).entries()) {
    const korning = v.starta();
    const id = await mittIJobbet(v, korning, 111 + nr);
    assert.equal((await jobbraden(v.admin, id)).forsok, 1, satt);
    stoppa(korning.barn);
    assert.equal(await korning.slutkod(), 0, satt);
    assert.deepEqual(korning.rader.slice(-3).map(({ handelse }) => handelse), ['jobb_lamnat', 'mapp_tom', 'stoppad'], satt);
    const { lage, forsok, fel } = await jobbraden(v.admin, id);
    assert.deepEqual({ lage, forsok, fel }, { lage: 'queued', forsok: 0, fel: null }, satt);
    assert.deepEqual(readdirSync(v.mapp), [], satt);
    assert.ok((await mapprader(v.admin)).every(({ tomd }) => tomd !== null), satt);
    // Nästa varv ska inte hämta det här jobbet.
    await v.admin.query("UPDATE studio.jobs SET available_at = now() + interval '1 day' WHERE id = $1", [id]);
  }
});

test('ett fel som ingen fångade räknar försöket, tömmer mappen och slutar med 1, utan att texten syns', async (t) => {
  const v = await varld(t);
  const korning = v.starta();
  const id = await mittIJobbet(v, korning, 121);
  const text = 'fri text om person A';
  korning.barn.send({ krasch: text });
  assert.equal(await korning.slutkod(), 1);
  assert.deepEqual(korning.rader.slice(-4).map(({ handelse }) => handelse), ['krasch', 'jobb_misslyckat', 'mapp_tom', 'stoppad']);
  assert.ok(!korning.utdata().includes(text), 'texten nådde utdatan');
  const { lage, forsok, fel } = await jobbraden(v.admin, id);
  assert.deepEqual({ lage, forsok, fel }, { lage: 'queued', forsok: 1, fel: 'okant' });
  assert.deepEqual(readdirSync(v.mapp), []);
});

test('en begärd fil i vart lager försvinner från disken, och en omstart samma dygn städar inte igen', async (t) => {
  const v = await varld(t);
  const borta = async (id: string): Promise<boolean> =>
    (await v.admin.query('SELECT 1 FROM studio.assets WHERE id = $1 AND deleted_at IS NOT NULL', [id])).rows.length === 1;
  const filer = [await begardFil(v, 901, 'blob'), await begardFil(v, 902, 'public')];
  const forsta = v.starta();
  await forsta.tills('stadning_klar');
  for (const { id, plats } of filer) assert.deepEqual([existsSync(plats), await borta(id)], [false, true]);
  assert.deepEqual(forsta.rader.filter(({ handelse }) => handelse.startsWith('stadning')).map(({ handelse, antal }) => [handelse, antal]), [['stadning_klar', 2]]);
  forsta.barn.disconnect();
  assert.equal(await forsta.slutkod(), 0);

  const sen = await begardFil(v, 903, 'blob');
  const kvar = async (korning: Korning, stadningen: string[]): Promise<void> => {
    assert.deepEqual(korning.rader.map(({ handelse }) => handelse).filter((handelse) => handelse.startsWith('stadning')), stadningen);
    assert.deepEqual([existsSync(sen.plats), await borta(sen.id)], [true, false]);
    korning.barn.disconnect();
    assert.equal(await korning.slutkod(), 0);
  };
  const andra = v.starta();
  await efterTomKo(v, andra, 141);
  await kvar(andra, []);

  // En ny mapp har aldrig städat. Här är det bara databasens värd som hindrar.
  const annanVard = v.starta(paNatet(v));
  await efterTomKo(v, annanVard, 142);
  await kvar(annanVard, ['stadning_avstangd']);
});

test('raderingen av en person hämtas bara mot en databas på den egna datorn', async (t) => {
  const v = await varld(t);
  const personId = '00000000-0000-4000-8000-000000000911';
  await nyPerson(v.studio, personId, 'Provperson A');
  const id = await borjaRaderingen(v.studio, personId, 'Provperson A');
  const lage = async (): Promise<unknown[]> => (({ lage, forsok }) => [lage, forsok])(await jobbraden(v.admin, id));

  // Filerna ligger i ett lager på nätet, och den lokala klienten hade kallat dem borta.
  const annanVard = v.starta(paNatet(v));
  await efterTomKo(v, annanVard, 151);
  assert.deepEqual(await lage(), ['queued', 0]);
  assert.equal(annanVard.rader.filter(({ handelse }) => handelse === 'stadning_avstangd').length, 1);
  annanVard.barn.disconnect();
  assert.equal(await annanVard.slutkod(), 0);

  const korning = v.starta();
  await korning.tills('jobb_klart', id);
  assert.deepEqual(await lage(), ['succeeded', 1]);
  assert.ok(!korning.utdata().includes('Provperson'), 'namnet nådde utdatan');
});

test('bara en databas på den egna datorn städas', () => {
  const adress = (vard: string): string => provadress(`postgresql://${vard}/prov?sslmode=verify-full`, 'dealerworker');
  for (const vard of ['localhost', 'localhost:5433', '127.0.0.1', '[::1]']) assert.equal(farStada(adress(vard)), true, vard);
  for (const vard of ['db.example.test', 'localhost.example.test', 'xlocalhost', '127.0.0.1.example.test', '127.0.0.2', '192.0.2.1', '[::2]']) {
    assert.equal(farStada(adress(vard)), false, vard);
  }
});

test('fel roll, en variabel som saknas, en klocka som går fel och en mapp som inte går att skriva i nekar starten med 1, och inget jobb hämtas', async (t) => {
  const v = await varld(t);
  const id = await koaJobb(v.studio, 131);
  const fall: [Record<string, string | undefined>, kod: string, text: RegExp][] = [
    [{ DEALERWORKER_DATABAS_URL: v.databas.adress('studio') }, 'fel_roll', /rollen dealerworker/],
    [{ DEALERWORKER_DATABAS_URL: undefined }, 'miljo', /DEALERWORKER_DATABAS_URL saknas/],
    [{ PROVETS_KLOCKA: '-120000' }, 'klocka', /klocka skiljer/],
    // Certifikatet är en fil, så ingen mapp kan ligga i det.
    [{ DEALERWORKER_FILMAPP: join(v.mapp, '../../ca.crt/filer') }, 'lagring', /DEALERWORKER_FILMAPP går inte att skriva i/],
    // I produktionen nekar den lokala filklienten, och felet säger det i stället för att skylla på disken.
    [{ NODE_ENV: 'production' }, 'lagring', /lokala filklienten körs inte i produktionen/],
  ];
  for (const [andrat, kod, text] of fall) {
    const korning = v.starta(andrat);
    assert.equal(await korning.slutkod(), 1, kod);
    assert.deepEqual(korning.rader.map((rad) => [rad.handelse, rad.kod]), [['start_nekad', kod], ['stoppad', undefined]]);
    assert.match(korning.utdata(), text);
    if (andrat.DEALERWORKER_DATABAS_URL) assert.ok(!korning.utdata().includes(new URL(andrat.DEALERWORKER_DATABAS_URL).password));
    assert.equal(korning.klar, false, 'ingen fick veta att allt var klart');
  }
  assert.equal((await jobbraden(v.admin, id)).lage, 'queued');
});

test('databasens egen gräns för en sats kommer först, och två väntningar på en tyst anslutning ryms i tiden för avslutet', () => {
  assert.ok(LANGSTA_SVAR > 15_000 && 2 * LANGSTA_SVAR < TIDER.avslutMs, String(LANGSTA_SVAR));
});

test('klockan får skilja 60 sekunder från databasens åt båda hållen, och en långsam fråga räknas inte', () => {
  const fore = new Date('2026-01-01T12:00:00Z');
  const om = (sekunder: number): Date => new Date(fore.getTime() + sekunder * 1000);
  for (const sekunder of [-60, 0, 65]) kravKlocka(om(sekunder), fore, om(5));
  for (const sekunder of [-61, 66]) assert.throws(() => kravKlocka(om(sekunder), fore, om(5)), { name: 'Startfel', kod: 'klocka' }, String(sekunder));
});
