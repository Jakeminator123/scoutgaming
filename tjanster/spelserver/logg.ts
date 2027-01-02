// De loggrader som får skrivas, med typade fält och ett tak per timme. Ett fel i loggen når aldrig den som loggar.
import { arBordsId } from '@scout/grund-ingress';
import type { Klocka, Logga } from './typer.ts';

type Varde = string | number | boolean;
/** Ger värdet som får skrivas, eller undefined när fältet ska bort. rad är hela raden, för ett fält som beror på ett annat. */
type Falt = (varde: unknown, rad: Readonly<Record<string, unknown>>) => Varde | undefined;

const UUID_4 = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
/** Samma form som i ingressens lasAnslutningshuvud. */
const ANSLUTNING = new RegExp(`^v1\\.${UUID_4}\\.${UUID_4}$`);
/** Högst 63 tecken och inget bindestreck: ett id, en sessions avtryck på 64 tecken, en kaka och en adress går aldrig in. */
const ORD = /^[A-Za-z0-9][A-Za-z0-9_]{0,62}$/;
const MAX_KONTORAD = 4_000;

const text = (monster: RegExp): Falt => (varde) => (typeof varde === 'string' && monster.test(varde) ? varde : undefined);
const heltal = (minst: number, hogst: number): Falt => (varde) =>
  typeof varde === 'number' && Number.isInteger(varde) && varde >= minst && varde <= hogst ? varde : undefined;
const antal = heltal(0, Number.MAX_SAFE_INTEGER);
/** Hela millisekunder, högst ett år. En mätning med decimaler avrundas. */
const tid: Falt = (varde) => (typeof varde === 'number' ? heltal(0, 31_536_000_000)(Math.round(varde), {}) : undefined);
const ord = text(ORD);
const anslutning = text(ANSLUTNING);
const uuid = text(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const bordId: Falt = (varde) => (arBordsId(varde) ? varde : undefined);
const sant: Falt = (varde) => (typeof varde === 'boolean' ? varde : undefined);
/** Motpartens skäl är skrivet av en webbläsare, så det kan vara vad som helst. Koden räcker då. */
const eget: Falt = (varde, rad) => (rad['av'] === 'server' ? ord(varde, rad) : undefined);
/** Kontonas egen rad är redan tvättad, så den kortas i stället för att falla bort. */
const kontorad: Falt = (varde) => (typeof varde === 'string' && varde !== '' ? varde.slice(0, MAX_KONTORAD) : undefined);

/** kraver är fältet som raden är meningslös utan. tak är rader per timme. */
type Rad = Readonly<{ tak: number; kraver: string; falt: Readonly<Record<string, Falt>> }>;

const RADER: Readonly<Record<string, Rad>> = {
  bord_ansluten: { tak: 2_000, kraver: 'anslutning', falt: { anslutning, tidMs: tid } },
  bord_stangd: {
    tak: 2_000,
    kraver: 'anslutning',
    falt: {
      anslutning, av: text(/^(?:server|motpart)$/), kod: heltal(1_000, 4_999), skal: eget, orsak: ord, alderMs: tid, ramar: antal,
      senasteLasningMs: tid, lasningMs: tid, lassteg: ord,
    },
  },
  bord_lasning: {
    tak: 500,
    kraver: 'anslutning',
    falt: {
      anslutning, utfall: ord, orsak: ord, omforsok: antal, totalMs: tid, provaMs: tid, lageMs: tid, presentationMs: tid, vantandeMax: antal,
    },
  },
  kommando: { tak: 5_000, kraver: 'op', falt: { op: ord, provaMs: tid, transaktionMs: tid, omforsok: sant } },
  kommando_fel: { tak: 500, kraver: 'kod', falt: { op: ord, kod: ord, status: heltal(100, 599), efterCommit: sant } },
  korning_fel: { tak: 500, kraver: 'kod', falt: { kod: ord, bordId, orsak: ord } },
  konto_fel: { tak: 200, kraver: 'rad', falt: { rad: kontorad } },
  // Bara antalet avvikelser: vilken spelare, runda och summa det gäller skrivs aldrig.
  bokforing: { tak: 50, kraver: 'utfall', falt: { utfall: ord, avvikelser: antal, kod: ord, tidMs: tid } },
  // Varför en bild av bordet inte kom fram till Sprites. antal är de som har samlats sedan den förra raden med samma orsak.
  bordsbild: {
    tak: 500, kraver: 'orsak', falt: { orsak: ord, kod: ord, falt: ord, status: heltal(100, 599), bordId, bolagId: uuid, tidMs: tid, antal },
  },
  // En glömska som Sprites har gjort. Spelarens referens skrivs aldrig, inte heller i felet.
  glomska: { tak: 500, kraver: 'form', falt: { form: ord, bolagId: uuid, dealerId: uuid, forsok: antal, tidMs: tid } },
  glomska_fel: {
    tak: 500, kraver: 'orsak',
    falt: { orsak: ord, kod: ord, status: heltal(100, 599), form: ord, bolagId: uuid, dealerId: uuid, forsok: antal, tidMs: tid, antal },
  },
  karnsumma_saknas: { tak: 50, kraver: 'kod', falt: { kod: ord } },
  start: { tak: 50, kraver: 'steg', falt: { steg: ord, utfall: ord, tidMs: tid } },
  stopp: { tak: 50, kraver: 'steg', falt: { steg: ord, utfall: ord, tidMs: tid } },
};

const TIMME = 3_600_000;

/** Bara de listade fälten läses, i listans ordning. null: raden ska inte skrivas. */
function tvatta(slag: string, { kraver, falt }: Rad, handelse: Readonly<Record<string, unknown>>): string | null {
  const ut: Record<string, Varde> = { slag };
  for (const [namn, prova] of Object.entries(falt)) {
    const varde = Object.hasOwn(handelse, namn) ? prova(handelse[namn], handelse) : undefined;
    if (varde !== undefined) ut[namn] = varde;
  }
  return Object.hasOwn(ut, kraver) ? JSON.stringify(ut) : null;
}

/**
 * Det enda som får skrivas om ett okänt fel: dess kod, annars namnet på dess typ. Aldrig texten, för den kan bära en spelare,
 * ett belopp eller en kaka.
 */
export function felkod(fel: unknown): string {
  const { kod, code, name } = Object(fel instanceof AggregateError ? fel.errors[0] : fel) as Record<string, unknown>;
  return [kod, code, name].find((ett): ett is string => typeof ett === 'string' && ORD.test(ett)) ?? 'okant_fel';
}

/** Högst en rad per orsak och sallanMs, så att ett fel som upprepas inte fyller loggen. antal är de som har samlats sedan den förra. */
export function skapaGlesLogg(slag: string, { logga, klocka, sallanMs }: { logga: Logga; klocka: Klocka; sallanMs: number }) {
  const rader = new Map<string, { vid: number; antal: number }>();
  return (orsak: string, falt: Readonly<Record<string, string | number>>): void => {
    const nu = klocka.nu();
    const rad = rader.get(orsak) ?? { vid: -Infinity, antal: 0 };
    rader.set(orsak, rad);
    rad.antal += 1;
    if (nu - rad.vid < sallanMs && nu >= rad.vid) return;
    logga({ slag, orsak, ...falt, antal: rad.antal });
    Object.assign(rad, { vid: nu, antal: 0 });
  };
}

/** nu är väggklockan i millisekunder. skriv får en rad utan radslut. */
export function skapaLogg({ skriv, nu }: { skriv: (rad: string) => void; nu: () => number }): Logga {
  const fonster = new Map<string, { borjan: number; antal: number }>();
  return (handelse) => {
    try {
      const { slag } = handelse;
      const regel = typeof slag === 'string' && Object.hasOwn(RADER, slag) ? RADER[slag] : undefined;
      if (!regel) return;
      const rad = tvatta(slag, regel, handelse);
      if (rad === null) return;
      const tidpunkt = nu();
      let ett = fonster.get(slag);
      // En klocka som hoppar bakåt börjar om i stället för att tysta loggen.
      if (!ett || tidpunkt - ett.borjan >= TIMME || tidpunkt < ett.borjan) fonster.set(slag, (ett = { borjan: tidpunkt, antal: 0 }));
      if (ett.antal >= regel.tak) return;
      ett.antal++;
      skriv(rad);
    } catch {
      // Loggen ändrar aldrig det som loggas.
    }
  };
}
