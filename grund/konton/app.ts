// Appens inställning: ursprung, lat och delad databas, klocka och mejl. Läser aldrig miljön.
import { kravSchema, type Databaspool } from '@scout/grund-databas';
import { KontoFel } from './fel.ts';
import type { App, Appinre, Appval, Sida } from './typer.ts';

/** Baslinjen: kontona, sessionerna och försöken. */
const SCHEMA = [1];
const LANKFRAGA = 't';

const inrar = new WeakMap<App, Appinre>();

/** Fel i inställningen stoppar starten. De når aldrig en användare, så de säger rakt ut vad som är fel. */
function provaUrsprung(ursprung: string): void {
  const url = URL.canParse(ursprung) ? new URL(ursprung) : null;
  const sakert = url?.protocol === 'https:' || (url?.protocol === 'http:' && url.hostname === 'localhost');
  if (!sakert || url?.origin !== ursprung) {
    throw new Error('Ursprunget ska vara https och bara protokoll och värd. http går bara för localhost.');
  }
}

/** Varje led är fast text eller en hel platshållare. */
const LED = /^(?:\[[A-Za-z][A-Za-z0-9]*\]|(?!\.{1,2}$)[A-Za-z0-9._~-]+)$/;

function provaSidor(sidor: readonly Sida[]): readonly Sida[] {
  const sedda = new Set<string>();
  return Object.freeze(
    sidor.map(({ vag, sok }) => {
      const led = vag.split('/').slice(1);
      const platser = led.filter((del) => del.startsWith('['));
      if (!vag.startsWith('/') || (vag !== '/' && !led.every((del) => LED.test(del))) || new Set(platser).size !== platser.length) {
        throw new Error(`Sidan ${vag} har en trasig väg.`);
      }
      // Två platshållare på samma ställe är samma sida, vad de än heter.
      const form = led.map((del) => (del.startsWith('[') ? '[]' : del)).join('/');
      if (sedda.has(form)) throw new Error(`Sidan ${vag} finns två gånger.`);
      sedda.add(form);
      if (sok.some((fraga) => fraga === '') || new Set(sok).size !== sok.length) throw new Error(`Sidan ${vag} har trasiga sökfrågor.`);
      return Object.freeze({ vag, sok: Object.freeze([...sok]) });
    }),
  );
}

/** Hämtar poolen vid första anropet och delar den. Efter ett fel görs starten om, med samma pool om den kom fram. */
function latPool(hamta: () => Promise<Databaspool>): () => Promise<Databaspool> {
  let pool: Databaspool | undefined;
  let start: Promise<Databaspool> | undefined;
  const starta = async (): Promise<Databaspool> => {
    pool ??= await hamta();
    await kravSchema(pool, SCHEMA);
    return pool;
  };
  return () =>
    (start ??= starta().catch((fel: unknown) => {
      start = undefined;
      throw fel;
    }));
}

/** Kastar om inställningen är fel. Databasen rörs först vid det första anropet. */
export function skapaApp(val: Appval): App {
  provaUrsprung(val.ursprung);
  const sidor = provaSidor(val.sidor);
  const lanksida = sidor.find(({ vag }) => vag === val.lankvag);
  if (!lanksida || lanksida.vag.includes('[') || lanksida.sok.join() !== LANKFRAGA) {
    throw new Error(`lankvag ska vara en av sidorna, utan platshållare och med just sökfrågan ${LANKFRAGA}.`);
  }
  const { annanVard } = val;
  if (annanVard !== undefined && annanVard !== true) throw new Error('annanVard är true eller utelämnas.');
  const { klocka = () => new Date(), logg = (rad: string) => console.error(rad) } = val;
  const app: App = Object.freeze({ ursprung: val.ursprung });
  inrar.set(app, Object.freeze({
    ursprung: val.ursprung,
    annanVard: annanVard === true,
    mejl: val.mejl,
    sidor,
    pool: latPool(val.pool),
    klientadress: val.klientadress,
    nu: klocka,
    logg(rad: string) {
      try {
        logg(rad);
      } catch {
        // En trasig logg får inte dölja svaret.
      }
    },
  }));
  return app;
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Kastar för ett objekt som skapaApp inte har gjort. */
export function inre(app: App): Appinre {
  const allt = inrar.get(app);
  if (!allt) throw new KontoFel('lagring');
  return allt;
}
