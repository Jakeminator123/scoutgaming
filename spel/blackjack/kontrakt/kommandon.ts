// Kommandona som en spelare skickar till bordet, svaren på dem, och koderna som en spelare kan få.
//
// Krav på klienten: efter ett 503, och när svaret uteblir, vet den inte om kommandot sparades. Då försöker den om med samma
// commandId och samma innehåll, aldrig med ett nytt id. Ett nytt id är ett nytt kommando, och då kan samma insats läggas
// två gånger. Samma id ger det sparade svaret och ändrar inget mer. Till dess väntar spelarens nästa kommando.
import { type Atgard, type Bordslage, FLEST_HANDER, type Lagesbindning, lasare, synligtLage } from './lage.ts';

/** commandId är ett uuid. Samma id med samma innehåll ger samma svar och händer aldrig två gånger. chip är hela ören. */
export type Bordskommando = { readonly roomId: string; readonly commandId: string } & (
  | { op: 'join'; memberGen: number; seats: readonly number[]; seatGens: Readonly<Record<string, number>> }
  | { op: 'leave'; memberGen: number }
  | { op: 'bet'; windowId: string; seat: number; field: 'main' | 'pp' | 'tp'; chip: number }
  | { op: 'allSeats'; windowId: string; chip: number }
  | { op: 'undo' | 'clear' | 'doubleBets' | 'repeat' | 'ready'; windowId: string }
  | { op: 'act'; roundId: string; turnSeq: number; box: number; handIndex: number; action: Atgard }
  | { op: 'insurance'; roundId: string; phase: 'insurance'; take: boolean }
  | { op: 'next'; roundId: string }
  | { op: 'pause' | 'refill' | 'wait' }
);

/** Det kommandot gjorde. Belopp är hela ören. */
export type Bordsresultat =
  | { op: 'join'; version: number; memberGen: number; seats: readonly number[]; seatGen: readonly number[] }
  | { op: 'bet' | 'undo' | 'clear' | 'doubleBets' | 'allSeats' | 'repeat'; version: number; reserved: number }
  | { op: 'ready'; version: number; started: boolean; roundId?: string }
  | { op: 'act'; version: number; debits?: readonly { kind: 'double' | 'split'; amount: number }[] }
  | { op: 'wait'; version: number; waiting: boolean }
  | { op: 'pause'; pausedUntil: number }
  | { op: 'leave' | 'insurance' | 'next' | 'refill'; version: number };
/** replay är sant när kommandot redan var sparat, och då är result det sparade svaret. */
export type Kommandosvar = { result: Bordsresultat; replay: boolean; snapshot: Bordslage };

// Kommandot in ---------------------------------------------------------------------------------------------------

type Op = Bordskommando['op'];
/** Fälten utom op och commandId. Kommandot ska ha precis de här. */
const FALT = {
  join: ['memberGen', 'seats', 'seatGens'], leave: ['memberGen'], bet: ['windowId', 'seat', 'field', 'chip'], undo: ['windowId'],
  clear: ['windowId'], doubleBets: ['windowId'], allSeats: ['windowId', 'chip'], repeat: ['windowId'], ready: ['windowId'],
  act: ['roundId', 'turnSeq', 'box', 'handIndex', 'action'], insurance: ['roundId', 'phase', 'take'], next: ['roundId'], pause: [], refill: [],
  wait: [],
} as const satisfies Readonly<Record<Op, readonly string[]>>;
const OPS = Object.keys(FALT) as Op[];

const inat = lasare('kommando_ogiltigt');
/** Bara det som JSON.parse kan ge. En egenskap med egen kod nekas utan att den körs. */
function rent(varde: unknown): unknown {
  if (typeof varde !== 'object' || varde === null) return varde;
  for (const nyckel of Reflect.ownKeys(varde)) {
    if (nyckel === 'length' && Array.isArray(varde)) continue;
    const falt = Object.getOwnPropertyDescriptor(varde, nyckel)!;
    if (typeof nyckel !== 'string' || !falt.enumerable || !Object.hasOwn(falt, 'value')) inat.fel();
  }
  return varde;
}
/** Platsernas generationer. Bara platserna som är nya för spelaren behöver stå här, så en tom lista går bra. */
function generationerna(varde: unknown): Readonly<Record<string, number>> {
  const poster = Object.entries(inat.post(rent(varde)));
  return Object.freeze(Object.fromEntries(poster.map(([plats, generation]) => [/^[0-6]$/.test(plats) ? plats : inat.fel(), inat.tal(generation)])));
}
/** Formen, aldrig läget: vilka marker som finns, vems tur det är och vad som får plats avgör bordet. */
const LAS: Readonly<Record<(typeof FALT)[Op][number], (varde: unknown) => unknown>> = {
  memberGen: (varde) => inat.tal(varde), turnSeq: (varde) => inat.tal(varde), chip: (varde) => inat.tal(varde, 1),
  windowId: inat.id, roundId: inat.id, seat: inat.plats, box: inat.plats, handIndex: inat.handIndex, action: inat.atgard, take: inat.ja,
  field: inat.ett('main', 'pp', 'tp'), phase: inat.ett('insurance'),
  seats: (varde) => Object.freeze(inat.platser(rent(varde), 1)), seatGens: generationerna,
};

/**
 * Kastar KontraktFel. Bordets id kommer ur adressen, aldrig ur kroppen, och spelaren ur sessionen: ett fält för mycket nekar
 * hela kommandot. Inget rättas, fylls i eller sorteras om, för kvittot jämför hela kommandot med det förra med samma id.
 */
export function tolkaKommando(bordId: string, kropp: unknown): Bordskommando {
  const falt = inat.post(rent(kropp));
  const op = inat.ett(...OPS)(falt.op);
  const vantade: readonly (typeof FALT)[Op][number][] = FALT[op];
  if (Object.keys(falt).length !== vantade.length + 2 || !vantade.every((namn) => Object.hasOwn(falt, namn))) inat.fel();
  const lasta = Object.fromEntries(vantade.map((namn) => [namn, LAS[namn](falt[namn])]));
  return Object.freeze({ roomId: inat.uuid(bordId), commandId: inat.uuid(falt.commandId), op, ...lasta }) as Bordskommando;
}

// Svaret ut ------------------------------------------------------------------------------------------------------

const ut = lasare('svar_ogiltigt');
const slaget = ut.ett('double', 'split');

function resultatet(varde: unknown): Bordsresultat {
  const ratt = ut.post(varde);
  const op = ut.ett(...OPS)(ratt.op);
  // Pausen gäller alla spelarens bord. Vilka de är står i rooms, och det stannar på servern.
  if (op === 'pause') return { op, pausedUntil: ut.tal(ratt.pausedUntil) };
  const version = ut.tal(ratt.version);
  switch (op) {
    case 'join':
      return { op, version, memberGen: ut.tal(ratt.memberGen), seats: ut.platser(ratt.seats, 1), seatGen: ut.lista(ratt.seatGen, (nr) => ut.tal(nr), 7, 7) };
    case 'ready':
      return ut.ja(ratt.started) ? { op, version, started: true, roundId: ut.id(ratt.roundId) } : { op, version, started: false };
    case 'act': {
      if (ratt.debits === undefined) return { op, version };
      const debits = ut.lista(ratt.debits, (rad) => {
        const { kind, amount } = ut.post(rad);
        return { kind: slaget(kind), amount: ut.tal(amount, 1) };
      }, FLEST_HANDER);
      return { op, version, debits };
    }
    case 'wait':
      return { op, version, waiting: ut.ja(ratt.waiting) };
    case 'leave': case 'insurance': case 'next': case 'refill':
      return { op, version };
    default:
      return { op, version, reserved: ut.tal(ratt.reserved) };
  }
}

/**
 * Aldrig bokförings-id, kedjans nummer, andra bord eller vem bordet väntar på. Fält utanför listan läses inte ens. Läget går
 * genom synligtLage. Kastar KontraktFel, och då är kommandot ändå sparat: urvalet görs efter commit.
 */
export function synligtSvar(ratt: unknown, bindning: Lagesbindning): Kommandosvar {
  const { result, replay, snapshot } = ut.post(ratt);
  return { result: resultatet(result), replay: ut.ja(replay), snapshot: synligtLage(snapshot, bindning) };
}

// Koderna --------------------------------------------------------------------------------------------------------

type Felstatus = 400 | 401 | 403 | 404 | 405 | 409 | 413 | 415 | 503;
const KODER = {
  // Bordets
  INVALID_CHIP: 400, INVALID_ROOM: 400, INVALID_SEATS: 400, REQUEST_ID_REQUIRED: 400, UNKNOWN_COMMAND: 400,
  ACTOR_REQUIRED: 401,
  AUTHORITY_REJECTED: 403, NOT_YOUR_BOX: 403,
  BETTING_CLOSED: 409, CLEAR_FIRST: 409, DEADLINE_PASSED: 409, INSUFFICIENT_BALANCE: 409, INSURANCE_NOT_FUNDED: 409,
  INSURANCE_UNAVAILABLE: 409, LEAVING: 409, LIMITS: 409, NOT_SEATED: 409, NOT_YOUR_TURN: 409, NO_BETS: 409, NO_REPEAT: 409,
  NO_ROOM: 409, PAUSED: 409, READY: 409, REFILL_REFUSED: 409, REQUEST_REUSED: 409, ROUND_IN_PROGRESS: 409, SEAT_TAKEN: 409,
  STALE_COMMAND: 409, WRONG_CURRENCY: 409,
  // Kärnans och plånbokens
  ILLEGAL_ACTION: 409, NO_ACTIVE_ROUND: 409, PLAYER_UNAVAILABLE: 409,
  // Kontonas och kanalens
  felformad: 400, ej_inloggad: 401, nekad: 403, spelet_stangt: 403, spelaren_stangd: 403, saknas: 404, fel_metod: 405,
  for_stor: 413, fel_typ: 415,
  // Det som är serverns fel. Kommandot kan vara sparat
  lagring: 503, avbruten: 503, bordet_otillgangligt: 503, inte_igang: 503, bordet_vilar: 503,
} as const satisfies Readonly<Record<string, Felstatus>>;

export type Felkod = keyof typeof KODER;
/** Varje kod som en spelare kan få. */
export const FELKODER: Readonly<Record<Felkod, Felstatus>> = Object.freeze(KODER);

/** Koder ur kärnan och plånboken som aldrig ska nå en spelare. De blir bordet_otillgangligt, 503, och loggas. */
export const INTERNA_KODER: ReadonlySet<string> = new Set([
  // Kärnans
  'AVAILABLE_REQUIRED', 'FUNDING_REQUIRED', 'INPUTS_REQUIRED', 'INVALID_BETS', 'INVALID_CONFIG', 'INVALID_INPUT', 'INVALID_STAKE',
  'INVALID_STATE', 'RESERVATION_INSUFFICIENT', 'RESERVATION_REQUIRED', 'ROUND_NOT_SETTLED', 'SHOE_EXHAUSTED',
  // Plånbokens
  'AVRAKNING_KROCKAR', 'LEDGER_KEY_REUSED', 'RESERVATION_OWNER', 'RESERVATION_ROOM',
]);

/** Skälet när servern stänger anslutningen med 1008. */
export type Stangningsskal = 'utloggad' | 'spelet_stangt' | 'spelaren_stangd' | 'nekad';
