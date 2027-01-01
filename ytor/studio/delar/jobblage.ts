// Det som Jobbrad visar om ett jobb, och frågorna till servern medan det pågår. Utan React.
//
// Här står inget om vad jobbet gör. Det säger den som använder Jobbrad, i rader.
import { FELKODER, type Felkod, type Framsteg, type Jobb, JOBBLAGEN, type Jobblage } from '@scout/grund-jobb/typer';
import type { Ton } from '@scout/visning-utseende';
import type { Jobbsvar } from '../jobbrutter.ts';
import { jobb as ord } from '../texter/jobb.ts';
import { arObjekt, hamta as hamtaSvar } from './posta.ts';

export type Jobbuppgift = Jobbsvar['jobb'];

/** Samma fält som rutten svarar med, till en sida som själv läser jobbet. Mål, person och konto följer aldrig med. */
export const jobbuppgift = ({ id, typ, lage, framsteg, fel, avbrottBegart, skapad, slut }: Jobb): Jobbuppgift => ({
  id, typ, lage, framsteg, fel, avbryts: avbrottBegart !== null, skapad: skapad.toISOString(), slut: slut?.toISOString() ?? null,
});

export type Jobbvisning = {
  ton: Ton;
  ord: string;
  /** Varför det gick fel, att det görs ett försök till, eller att det inte har börjat. */
  rad: string | null;
  slut: boolean;
  /** Vilka knappar som får synas. De ritas bara när den som använder Jobbrad har gett dem. */
  avbryt: boolean;
  igen: boolean;
};

const TON: Readonly<Record<Jobblage, Ton>> = {
  queued: 'neutral', running: 'accent', succeeded: 'godkant', failed: 'fel', cancelled: 'neutral',
};

export const arSlut = (lage: Jobblage): boolean => lage !== 'queued' && lage !== 'running';

/** Så länge får ett jobb stå i kö innan raden slutar säga strax. Dealerworkern vilar upp till 15 sekunder. */
const STRAX_MS = 60_000;

/** Det som sägs om ett köat jobb. Utan framsteg har det inte börjat. nu är null tills sidan har fått ett svar. */
function koraden({ fel, framsteg, skapad }: Jobbuppgift, nu: number | null): string | null {
  // En felkod: det har redan försökt en gång.
  if (fel !== null) return ord.forsokTill;
  if (framsteg !== null) return null;
  return nu !== null && nu - Date.parse(skapad) > STRAX_MS ? ord.iKo : ord.borjar;
}

/** felord är sidans egna ord för en felkod, och går före dem i texter/jobb.ts. */
export function jobbvisning(jobb: Jobbuppgift, nu: number | null, felord: Partial<Record<Felkod, string>> = {}): Jobbvisning {
  const { lage, fel, avbryts } = jobb;
  const slut = arSlut(lage);
  if (!slut && avbryts) return { ton: 'neutral', ord: ord.avbryts, rad: null, slut, avbryt: false, igen: false };
  const kod = fel ?? 'okant';
  const rad = lage === 'failed' ? (felord[kod] ?? ord.fel[kod]) : lage === 'queued' ? koraden(jobb, nu) : null;
  return { ton: TON[lage], ord: ord.lagen[lage], rad, slut, avbryt: !slut, igen: lage === 'failed' || lage === 'cancelled' };
}

/** Kön tömmer framsteget varje gång jobbet hämtas. Det senaste står kvar, så att raderna inte blinkar bort medan jobbet pågår. */
export const medFramsteg = (nytt: Jobbuppgift, forra: Jobbuppgift): Jobbuppgift => ({ ...nytt, framsteg: nytt.framsteg ?? forra.framsteg });

export type Matare = { klara: number; alla: number; rad: string };

/**
 * Meningen som skärmläsaren får, en per fjärdedel som är passerad. Mätaren själv läses inte upp, för då avbryter varje steg det
 * förra. Att allt är klart sägs aldrig här: det vet servern först när jobbet är slut.
 */
export function fjardedel({ klara, alla }: Pick<Matare, 'klara' | 'alla'>): string | null {
  const passerade = alla > 0 ? Math.min(Math.floor((klara * 4) / alla), 3) : 0;
  return passerade > 0 ? ord.fjardedelar[passerade - 1]! : null;
}

// Frågorna ---------------------------------------------------------------------------------------------------------------

/** tappad: inget svar just nu, men frågorna fortsätter. utloggad och borta: inga fler frågor. */
export type Kontakt = 'finns' | 'tappad' | 'utloggad' | 'borta';
export type Jobbnytt = { jobb: Jobbuppgift | null; kontakt: Kontakt };

const TID_MS = 10_000;
/** Den första kommer snart, för sidan kan vara ritad innan jobbet började. */
const FORSTA_MS = 1_000;
const MELLAN_MS = 3_000;
const LANGST_MS = 30_000;

/** Tiden till nästa fråga: dubbelt så lång för varje svar i rad som inte kom. */
const paus = (missar: number): number => Math.min(MELLAN_MS * 2 ** missar, LANGST_MS);

/**
 * Frågar om jobbet tills det är slut, tills servern säger nej eller tills någon anropar funktionen som kommer tillbaka. Efter den
 * görs ingen fråga och visas inget mer.
 */
export function foljJobb(
  id: string,
  { visa, hamta = fetch, vanta = vantaMs }: {
    visa(nytt: Jobbnytt): void;
    hamta?: typeof fetch;
    vanta?(ms: number, avbrott: AbortSignal): Promise<void>;
  },
): () => void {
  const styr = new AbortController();
  const { signal } = styr;
  void (async () => {
    await vanta(FORSTA_MS, signal);
    for (let missar = 0; !signal.aborted; await vanta(paus(missar), signal)) {
      const svar = await hamtaSvar(`/api/jobb/${encodeURIComponent(id)}`, (ra) => lasJobbsvar(ra, id), { tid: TID_MS, avbrott: signal, hamta });
      if (signal.aborted) return;
      if (svar.ok) {
        missar = 0;
        visa({ jobb: svar.data, kontakt: 'finns' });
        if (arSlut(svar.data.lage)) return;
      } else if (svar.tappat) {
        missar += 1;
        visa({ jobb: null, kontakt: 'tappad' });
      } else {
        return visa({ jobb: null, kontakt: svar.kod === 'ej_inloggad' ? 'utloggad' : 'borta' });
      }
    }
  })();
  return () => styr.abort();
}

/** Kommer tillbaka direkt vid ett avbrott. */
function vantaMs(ms: number, avbrott: AbortSignal): Promise<void> {
  return new Promise((klar) => {
    const slut = () => {
      clearTimeout(klocka);
      avbrott.removeEventListener('abort', slut);
      klar();
    };
    const klocka = setTimeout(slut, ms);
    avbrott.addEventListener('abort', slut, { once: true });
  });
}

const arText = (varde: unknown): varde is string => typeof varde === 'string';

/** null: svaret gäller inte jobbet, eller har ett läge som sidan inte känner. En felkod som sidan inte känner blir okant. */
function lasJobbsvar(ra: unknown, id: string): Jobbuppgift | null {
  const jobb = arObjekt(ra) ? ra.jobb : null;
  if (!arObjekt(jobb) || jobb.id !== id || !arText(jobb.typ) || !arText(jobb.skapad)) return null;
  const lage = JOBBLAGEN.find((ett) => ett === jobb.lage);
  if (!lage) return null;
  const fel: Felkod | null = jobb.fel === null ? null : (FELKODER.find((en) => en === jobb.fel) ?? 'okant');
  return {
    id, typ: jobb.typ, lage, framsteg: lasFramsteg(jobb.framsteg), fel, avbryts: jobb.avbryts === true, skapad: jobb.skapad,
    slut: arText(jobb.slut) ? jobb.slut : null,
  };
}

function lasFramsteg(ra: unknown): Framsteg | null {
  if (!arObjekt(ra) || !arText(ra.steg) || !arObjekt(ra.tal)) return null;
  return { steg: ra.steg, tal: Object.fromEntries(Object.entries(ra.tal).filter((par): par is [string, number] => typeof par[1] === 'number')) };
}
