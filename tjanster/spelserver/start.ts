// Processen. Läser miljön, prövar starten, lyssnar och kopplar avstängningen. --prova prövar bara inställningarna.
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import process from 'node:process';
import { type Databaspool, skapaPool } from '@scout/grund-databas';
import { secureRandom } from '@scout/grund-slump/kalla';
import { stangIOrdning, type Stangningstider, type Stangningsutfall, stangServern } from './avstangning.ts';
import { raknaKarnsumma } from './karnsumma.ts';
import { felkod, skapaLogg } from './logg.ts';
import { lasMiljo, StartFel } from './miljo.ts';
import { skapaSpelserver, type Spelserver } from './server.ts';
import { provaDatabasadressen, provaDatabasen, provaServern, startorsak } from './startkontroll.ts';

const SIGNALER = ['SIGTERM', 'SIGINT'] as const;

/**
 * Så länge väntar poolen på svaret till en fråga. Serverns egna gränser är 15 s för en sats och 5 s för ett lås, och de
 * gäller också i bordens transaktioner och i väntan på det globala låset. Den här är längre, så att en frisk men långsam
 * fråga aldrig bryts härifrån. Utan den väntar klockans varv för alltid när svaret försvinner på vägen.
 * En transaktion utan svar tar två väntningar, satsen och dess ROLLBACK. Båda ryms i körningens tid vid stopp.
 */
export const LANGSTA_SVAR_MS = 18_000;
/** Poolen som processen kör med. */
export const oppnaPool = (adress: string): Databaspool => skapaPool({ adress, namn: 'spelserver', svarMs: LANGSTA_SVAR_MS });

/** Det som ett prov av processen byter ut. */
export type Processdelar = Readonly<{
  skapaPool: (adress: string) => Databaspool;
  provaDatabasen: typeof provaDatabasen;
  raknaKarnsumma: typeof raknaKarnsumma;
  skapaSpelserver: typeof skapaSpelserver;
  provaServern: typeof provaServern;
  tider: Partial<Stangningstider>;
}>;
const RIKTIGA: Processdelar = {
  skapaPool: oppnaPool, provaDatabasen, raknaKarnsumma, skapaSpelserver, provaServern,
  tider: {},
};

async function lyssna(server: Server, port: number, vard: string): Promise<void> {
  server.listen(port, vard);
  // once kastar när servern ger error i stället, till exempel för en upptagen port.
  await once(server, 'listening');
}

/** Provar på 127.0.0.1 och en ledig port. Den publika porten öppnas bara när provet är klart och ingen har sagt stopp. */
export async function oppnaEfterProv(
  server: Server,
  { port, vard, stopp }: { port: number; vard: string; stopp: AbortSignal },
  prova: (bas: string) => Promise<void>,
): Promise<void> {
  await lyssna(server, 0, '127.0.0.1');
  try {
    await prova(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await stangServern(server, 1_000);
  }
  stopp.throwIfAborted();
  await lyssna(server, port, vard);
}

/** Utan spelserver kom starten aldrig förbi databasen, och då finns bara poolen att stänga. */
async function stangAllt(spelserver: Spelserver | undefined, pool: Databaspool, tider: Partial<Stangningstider>): Promise<Stangningsutfall> {
  const stangDatabas = async (): Promise<void> => {
    await pool.end();
  };
  if (spelserver) return stangIOrdning({ stangKorning: () => spelserver.stang(), server: spelserver.server, stangDatabas }, tider);
  await stangDatabas();
  return { klar: true };
}

/**
 * Från miljön till en stängd databas. Porten är öppen tills SIGTERM eller SIGINT kommer. Ger slutkoden: 0 efter ett ordnat
 * stopp, 1 när starten nekades eller när något fastnade på vägen ner.
 */
export async function kor(
  argument: readonly string[],
  variabler: Readonly<Record<string, string | undefined>>,
  utbytta: Partial<Processdelar> = {},
): Promise<0 | 1> {
  const delar = { ...RIKTIGA, ...utbytta };
  const logga = skapaLogg({ skriv: (rad) => void process.stdout.write(`${rad}\n`), nu: Date.now });
  const steg = async <T>(namn: string, gor: () => T | Promise<T>): Promise<T> => {
    const borjan = performance.now();
    const klart = (utfall: string): void => logga({ slag: 'start', steg: namn, utfall, tidMs: performance.now() - borjan });
    try {
      const svar = await gor();
      klart('klar');
      return svar;
    } catch (fel) {
      klart(fel instanceof StartFel ? fel.kod : 'fel');
      throw fel;
    }
  };

  const avbrott = new AbortController();
  const stopp = avbrott.signal;
  const stoppa = (): void => avbrott.abort();
  // Lyssnarna står kvar under hela stoppet. En andra signal dödar annars processen mitt i det.
  for (const signal of SIGNALER) process.on(signal, stoppa);
  let pool: Databaspool | undefined;
  let spelserver: Spelserver | undefined;
  let slutkod: 0 | 1 = 0;
  try {
    const miljo = await steg('miljo', () => {
      if (argument.some((ett) => ett !== '--prova')) throw new StartFel('okant_argument');
      const last = lasMiljo(variabler);
      provaDatabasadressen(last);
      return last;
    });
    if (argument.length > 0) return 0;

    const databasen = (pool = delar.skapaPool(miljo.databas.adress));
    await steg('databas', () => delar.provaDatabasen(databasen, miljo));
    stopp.throwIfAborted();
    const servern = (spelserver = delar.skapaSpelserver({
      ingress: miljo.ingress, pool: databasen, slump: secureRandom(), klocka: { nu: Date.now },
      commit: miljo.commit, karnsumma: delar.raknaKarnsumma(logga), logga, sprites: miljo.sprites,
    }));
    await steg('korning', () => servern.starta());
    stopp.throwIfAborted();
    await steg('lyssna', () =>
      oppnaEfterProv(servern.server, { port: miljo.port, vard: miljo.vard, stopp }, (bas) => delar.provaServern(bas, miljo.ingress)));
    if (!stopp.aborted) await once(stopp, 'abort');
  } catch (fel) {
    // Ett stopp mitt i starten är inget fel.
    if (!stopp.aborted) {
      slutkod = 1;
      process.stderr.write(`Spelservern startade inte. ${startorsak(fel)}\n`);
    }
  } finally {
    if (pool) {
      const borjan = performance.now();
      const utfall = await stangAllt(spelserver, pool, delar.tider);
      if (!utfall.klar) slutkod = 1;
      logga({
        slag: 'stopp', steg: utfall.klar ? 'allt' : utfall.fastnade, utfall: utfall.klar ? 'klar' : 'fastnade', tidMs: performance.now() - borjan,
      });
    }
    for (const signal of SIGNALER) process.off(signal, stoppa);
  }
  return slutkod;
}

/** Processens skal. Den lämnar aldrig processen hängande, och ett okänt fel skrivs aldrig ut i sin helhet. */
export async function somProcess(gor: () => Promise<0 | 1>): Promise<void> {
  // Det som är skrivet ska ut först. En körning som fastnade håller annars processen vid liv med sina anslutningar.
  const avsluta = (kod: 0 | 1): void => void process.stdout.write('', () => process.stderr.write('', () => process.exit(kod)));
  process.on('uncaughtException', (fel) => {
    // Node hade skrivit ut felet med alla fält, och ett databasfel bär raden som det gäller. Texten skrivs inte heller: här kan
    // felet komma mitt i en spelares kommando, och inte bara från starten.
    process.stderr.write(`Spelservern föll. ${felkod(fel)}\n`);
    avsluta(1);
  });
  avsluta(await gor());
}

if (import.meta.main) await somProcess(() => kor(process.argv.slice(2), process.env));
