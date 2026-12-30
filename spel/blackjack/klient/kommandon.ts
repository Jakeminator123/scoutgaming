// Spelarens kommandon till bordet, ett i taget. Klienten läser aldrig bordets läge ur svaret: det kommer bara från anslutningen.
//
// Pengar: ett tryck får ett nummer (commandId), och numret följer trycket tills servern har gett ett svar som går att lita på.
// Kommer inget sådant svar skickas exakt samma byte igen. Servern känner igen numret och drar aldrig insatsen två gånger.
import type { Bordskommando } from '@scout/spel-blackjack/kontrakt/kommandon';
import { medTidsgrans, type Tidtagare } from './avbryt.ts';

type Op = Bordskommando['op'];
type Utan<T> = T extends unknown ? Omit<T, 'roomId' | 'commandId'> : never;
/** Det spelaren vill göra. Klienten lägger till numret, och bordet står i adressen. */
export type Avsikt = Utan<Bordskommando>;
export type Kommandoresultat = { op: Exclude<Op, 'pause'>; version: number } | { op: 'pause'; pausedUntil: number };
export type Kommandoutfall =
  | { status: 'ok'; commandId: string; replay: boolean; resultat: Kommandoresultat }
  | { status: 'nekat'; commandId: string; http: number; kod: string }
  /** Ingen vet om kommandot hände. Numret är kvar till forsokIgen. */
  | { status: 'osakert'; commandId: string; http?: 401 | 403; kod?: string }
  /** Inget skickades och inget nytt nummer skapades. */
  | { status: 'upptagen' } | { status: 'stoppad' };

export interface Kommandoklient {
  readonly lage: 'ledig' | 'skickar' | 'osaker' | 'stoppad';
  /** Ett nytt tryck. Blir svaret osäkert görs ett omförsök av sig självt. */
  skicka(avsikt: Avsikt, val?: { signal?: AbortSignal }): Promise<Kommandoutfall>;
  /** Skickar det osäkra trycket en gång till, med samma nummer och samma byte. Utan ett osäkert tryck blir det 'upptagen'. */
  forsokIgen(val?: { signal?: AbortSignal }): Promise<Kommandoutfall>;
  /** Slutgiltigt. Ett kommando som är på väg kan ändå hända på servern. */
  stoppa(): void;
}

const FALT: Readonly<Record<Op, readonly string[]>> = {
  join: ['memberGen', 'seats', 'seatGens'], leave: ['memberGen'],
  bet: ['windowId', 'seat', 'field', 'chip'], allSeats: ['windowId', 'chip'],
  undo: ['windowId'], clear: ['windowId'], doubleBets: ['windowId'], repeat: ['windowId'], ready: ['windowId'],
  act: ['roundId', 'turnSeq', 'box', 'handIndex', 'action'], insurance: ['roundId', 'phase', 'take'], next: ['roundId'],
  pause: [], refill: [], wait: [],
};

/**
 * Bordet prövar behörigheten innan det letar efter numret, så ett 401 eller 403 säger inget om ett tidigare försök.
 * Undantaget är koderna här: bordet ger dem först när det har sett att numret är nytt. En kod som saknas i listan behåller
 * numret, för ett låst tryck kostar mindre än en insats som läggs två gånger.
 */
const NEJ_EFTER_KVITTOT: ReadonlySet<string> = new Set(['NOT_YOUR_BOX']);

type Tryck = Readonly<{ op: Op; commandId: string; kropp: string }>;
type Sakert = Extract<Kommandoutfall, { status: 'ok' | 'nekat' }>;

const arPost = (varde: unknown): varde is Record<string, unknown> => typeof varde === 'object' && varde !== null && !Array.isArray(varde);
const arHeltal = (varde: unknown): varde is number => Number.isSafeInteger(varde) && (varde as number) >= 0;

/** Bara kommandots egna fält följer med. Ett fel här är ett fel i koden som anropar, så det kastas innan något har skickats. */
function skapaTryck(avsikt: Avsikt, nyttId: () => string): Tryck {
  const { op } = avsikt;
  if (!Object.hasOwn(FALT, op)) throw new TypeError('Okänt kommando.');
  const falt = FALT[op].map((namn) => [namn, (avsikt as Record<string, unknown>)[namn]] as const);
  for (const [namn, varde] of falt) {
    if (varde === undefined || (namn === 'chip' && !(arHeltal(varde) && varde > 0))) throw new TypeError(`Kommandot ${op} har ett ogiltigt värde i ${namn}.`);
  }
  const commandId = nyttId();
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(commandId)) throw new TypeError('Kommandots nummer är inget uuid.');
  return { op, commandId, kropp: JSON.stringify({ op, ...Object.fromEntries(falt), commandId }) };
}

function tolkaOk(svar: unknown, tryck: Tryck, bordId: string): Sakert | null {
  if (!arPost(svar) || !arPost(svar.result) || typeof svar.replay !== 'boolean') return null;
  const { result, replay, snapshot } = svar;
  if (snapshot !== null && !(arPost(snapshot) && snapshot.roomId === bordId)) return null;
  if (result.op !== tryck.op) return null;
  const bas = { status: 'ok', commandId: tryck.commandId, replay } as const;
  if (tryck.op === 'pause') return arHeltal(result.pausedUntil) ? { ...bas, resultat: { op: 'pause', pausedUntil: result.pausedUntil } } : null;
  return arHeltal(result.version) ? { ...bas, resultat: { op: tryck.op, version: result.version } } : null;
}

async function lasJson(svar: Response, langst: number): Promise<unknown> {
  const lasare = svar.body?.getReader();
  if (!lasare) return null;
  const avkodare = new TextDecoder('utf-8', { fatal: true });
  let byte = 0, text = '';
  try {
    for (let bit = await lasare.read(); !bit.done; bit = await lasare.read()) {
      byte += bit.value.byteLength;
      if (byte > langst) throw new RangeError('Svaret är för stort.');
      text += avkodare.decode(bit.value, { stream: true });
    }
    return JSON.parse(text + avkodare.decode());
  } finally {
    lasare.cancel().catch(() => {});
  }
}

export function skapaKommandoklient(p: {
  bordId: string; hamta: (adress: string, val: RequestInit) => Promise<Response>; nyttId: () => string; tid: Tidtagare;
  /** Serverns koder för ett nej, med statusen som hör till. */
  felkoder: Readonly<Record<string, number>>; tidsgransMs?: number; omforsokEfterMs?: number; langstaSvar?: number;
}): Kommandoklient {
  const { bordId, hamta, nyttId, tid, felkoder, tidsgransMs = 10_000, omforsokEfterMs = 500, langstaSvar = 256 * 1024 } = p;
  if (!/^[a-z0-9_-]{1,128}$/i.test(bordId)) throw new TypeError('Bordets id är ogiltigt.');
  const adress = `/api/shared-room/${bordId}/command`;
  const stopp = new AbortController();
  let lage: 'ledig' | 'skickar' | 'osaker' = 'ledig';
  let osakert: Tryck | null = null;

  /** null är ett svar som inte går att lita på. Läser och ändrar inget utanför sig själv, så ett sent svar gör ingenting. */
  async function fraga(tryck: Tryck, signal: AbortSignal): Promise<Sakert | null> {
    const svar = await hamta(adress, {
      method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: tryck.kropp, signal,
    });
    const { status } = svar;
    // Bara 200 och ett tydligt nej går att lita på. Ett 429 kommer från något framför bordet.
    if (svar.redirected || (status !== 200 && (status < 400 || status > 499 || status === 429))) {
      svar.body?.cancel().catch(() => {});
      return null;
    }
    const varde = await lasJson(svar, langstaSvar);
    if (status === 200) return tolkaOk(varde, tryck, bordId);
    // Ett nej är { kod, begaran }, som skyddad() svarar. Bara koden läses.
    if (!arPost(varde) || typeof varde.kod !== 'string') return null;
    const { kod } = varde;
    return Object.hasOwn(felkoder, kod) && felkoder[kod] === status ? { status: 'nekat', commandId: tryck.commandId, http: status, kod } : null;
  }

  /** Ett försök tar slut senast vid tidsgränsen, också om hamta struntar i signalen. */
  async function forsok(tryck: Tryck, yttre: AbortSignal | undefined): Promise<Sakert | null> {
    const { signal, slapp } = medTidsgrans([yttre, stopp.signal], tidsgransMs, tid);
    if (signal.aborted) return null;
    try {
      const avbrott = new Promise<null>((klar) => { signal.addEventListener('abort', () => klar(null), { once: true }); });
      return await Promise.race([avbrott, fraga(tryck, signal)]);
    } catch {
      return null;
    } finally {
      slapp();
    }
  }

  /** Väntar tills tiden har gått eller någon avbryter. */
  function vila(yttre: AbortSignal | undefined): Promise<void> {
    const { signal } = medTidsgrans([yttre, stopp.signal], omforsokEfterMs, tid);
    return new Promise((klar) => {
      if (signal.aborted) klar();
      else signal.addEventListener('abort', () => klar(), { once: true });
    });
  }

  async function kor(tryck: Tryck, yttre: AbortSignal | undefined, omforsok: boolean): Promise<Kommandoutfall> {
    let varitOsakert = lage === 'osaker';
    let igen = omforsok;
    lage = 'skickar';
    osakert = tryck;
    for (;;) {
      const svar = await forsok(tryck, yttre);
      if (stopp.signal.aborted) return { status: 'stoppad' };
      const behorighet = svar?.status === 'nekat' && (svar.http === 401 || svar.http === 403) && !NEJ_EFTER_KVITTOT.has(svar.kod) ? { http: svar.http as 401 | 403, kod: svar.kod } : null;
      if (svar && !(behorighet && varitOsakert)) {
        osakert = null;
        lage = 'ledig';
        return svar;
      }
      varitOsakert = true;
      if (igen) {
        igen = false;
        await vila(yttre); // Är anropet avbrutet eller stoppat skickar nästa försök ingenting.
        continue;
      }
      lage = 'osaker';
      return { status: 'osakert', commandId: tryck.commandId, ...behorighet };
    }
  }

  return {
    get lage() { return stopp.signal.aborted ? 'stoppad' : lage; },
    async skicka(avsikt, val) {
      if (stopp.signal.aborted) return { status: 'stoppad' };
      if (lage !== 'ledig') return { status: 'upptagen' };
      return kor(skapaTryck(avsikt, nyttId), val?.signal, true);
    },
    async forsokIgen(val) {
      if (stopp.signal.aborted) return { status: 'stoppad' };
      if (lage !== 'osaker' || !osakert) return { status: 'upptagen' };
      return kor(osakert, val?.signal, false);
    },
    stoppa() { stopp.abort(); },
  };
}
