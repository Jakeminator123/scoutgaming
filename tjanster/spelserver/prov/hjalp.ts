// Gemensamt för delarnas prov utan databas: en ingress, en signerad fråga, låtsad tid och låtsade portar.
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { TestContext } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { type Ingress, lasIngress, signera } from '@scout/grund-ingress';
import type { BolagsAktor, Kanal, ScoutAktor, SpelarAktor } from '@scout/grund-konton/kanal';
import { WebSocket } from 'ws';
import type { Bindning, Huvuden, Kanaltjanst, Klocka } from '../typer.ts';

export const PUBLIK = 'https://spel.example.test';
export const MOTOR = 'https://motor.example.test';
/** De tre variablerna som lasIngress kräver, för ett prov som startar processen. */
export const INGRESSMILJO = { PUBLIK_ADRESS: PUBLIK, SPELSERVER_ADRESS: MOTOR, INGRESS_HEMLIGHET: 'prov-ingress-'.repeat(4) };
export const INGRESS: Ingress = lasIngress(INGRESSMILJO)!;

export const BORD = '3f0c1a52-7b1e-4c55-9d0a-2f6f1f0a9b11';
export const SKO = '9a0e7c14-52d3-4b0e-8a6f-6f1b7c2d3e44';
export const KOMMANDOVAG = `/api/shared-room/${BORD}/command`;
export const ANSLUTNINGSVAG = `/shared-room/${BORD}`;
/** Samma nummer ger samma id, så att ett omförsök går att skriva. */
export const kommandoId = (nr: number): string => `00000000-0000-4000-9000-${nr.toString(16).padStart(12, '0')}`;

// En fråga som den kommer till spelservern ---------------------------------------------------------------------------

export type Signeradfraga = Readonly<{ metod: string; vag: string; huvuden: Huvuden; kropp: string | undefined }>;
/** Ett huvud som är undefined tas bort, också ett av förvalen. Det läggs på efter signeringen, så att provet kan förstöra den. */
export type Fragval = Readonly<{ metod?: string; huvuden?: Readonly<Record<string, string | undefined>>; kropp?: unknown }>;

/** Som webben och realtidskanalen skickar den. En kropp som är en text går som den är, och allt annat blir JSON. */
export function signeradFraga(vag: string, { metod, huvuden = {}, kropp }: Fragval = {}): Signeradfraga {
  const text = kropp === undefined || typeof kropp === 'string' ? kropp : JSON.stringify(kropp);
  const start = new Headers({ origin: PUBLIK, ...(text === undefined ? {} : { 'content-type': 'application/json' }) });
  const alla: Record<string, string | undefined> = {
    ...Object.fromEntries(signera(start, INGRESS)), host: new URL(MOTOR).host, ...huvuden,
  };
  const kvar = Object.entries(alla).filter((ett): ett is [string, string] => ett[1] !== undefined);
  return { metod: metod ?? (text === undefined ? 'GET' : 'POST'), vag, huvuden: Object.fromEntries(kvar), kropp: text };
}

/** Huvudena efter provaIngress, för ett prov som börjar innanför ingressen. */
export const tvattade = (huvuden: Huvuden = {}): Huvuden => ({ host: new URL(PUBLIK).host, origin: PUBLIK, ...huvuden });

// Aktörer och tillträde ----------------------------------------------------------------------------------------------

const AKTOR = {
  kontoId: '5d1f0b7e-1c2a-4e63-8f4b-0a1b2c3d4e5f', namn: 'Provkontot', session: 'a'.repeat(64), epok: 1,
  gallerTill: new Date('2030-01-02T12:00:00.000Z'), begaran: '7e6d5c4b-3a29-4180-9f0e-1d2c3b4a5968',
};
export const spelaren = (val: Partial<SpelarAktor> = {}): SpelarAktor => ({ ...AKTOR, slag: 'player', ...val });
export const chefen = (val: Partial<ScoutAktor> = {}): ScoutAktor => ({ ...AKTOR, slag: 'scout', roll: 'admin', vy: 'chef', ...val });
export const bolaget = (val: Partial<BolagsAktor> = {}): BolagsAktor => ({ ...AKTOR, slag: 'operator', ...val });
export const bindningen = (val: Partial<Bindning> = {}): Bindning => ({
  aktor: spelaren(), bolagId: '1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9', bordId: BORD, spelId: '2c3d4e5f-6071-4829-93a4-b5c6d7e8f901', ...val,
});

// Låtsad tid ---------------------------------------------------------------------------------------------------------

/** Klockans start om inget annat anges, samma ögonblick som fixturens NU. */
export const START = Date.parse('2030-01-01T12:00:00.000Z');

/**
 * En klocka och timrar som bara går när provet stegar dem, en millisekund i taget, så att klockan är rätt i varje timer.
 * Löften hinns inte med däremellan: vänta med varv() mellan stegen. Timrarna är hela processens, så använd den aldrig i ett
 * prov med en riktig server, anslutning eller databas.
 */
export function latsadTid(t: TestContext, start = START): Klocka & { stega(ms: number): void } {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let tid = start;
  return {
    nu: () => tid,
    stega(ms) {
      for (let steg = 0; steg < ms; steg++) {
        tid += 1;
        t.mock.timers.tick(1);
      }
    },
  };
}

/** Låter väntande löften bli klara. */
export async function varv(antal = 5): Promise<void> {
  for (let nr = 0; nr < antal; nr++) await new Promise((klar) => setImmediate(klar));
}

/** Väntar in ett villkor utan att klockan går. Faller efter tusen varv. */
export async function tills(villkor: () => boolean, vad = 'villkoret'): Promise<void> {
  for (let nr = 0; nr < 1_000; nr++) {
    if (villkor()) return;
    await varv(1);
  }
  throw new Error(`${vad} uppfylldes aldrig.`);
}

// Låtsade portar -----------------------------------------------------------------------------------------------------

/** Serverns sida av en öppen anslutning. Listorna säger vad kanalen gjorde med den. */
export class LatsadAnslutning extends EventEmitter {
  readyState: 0 | 1 | 2 | 3 = WebSocket.OPEN;
  bufferedAmount = 0;
  pingar = 0;
  pongar = 0;
  brutna = 0;
  /** Sann: svarar inte på stängningen. */
  tyst = false;
  /** Ramarna som JSON. */
  readonly ramar: unknown[] = [];
  readonly stangningar: { kod: number | undefined; skal: string | undefined }[] = [];

  /** Samma objekt med typen som koden tar emot. */
  get ws(): WebSocket {
    return this as unknown as WebSocket;
  }
  send(data: Buffer | string, val: unknown, klar?: (fel?: Error) => void): void {
    this.ramar.push(JSON.parse(data.toString()));
    (typeof val === 'function' ? (val as () => void) : klar)?.();
  }
  ping(): void {
    this.pingar++;
  }
  pong(): void {
    this.pongar++;
  }
  /** Servern stänger. */
  close(kod?: number, skal?: string): void {
    this.stangningar.push({ kod, skal });
    if (this.tyst) this.readyState = WebSocket.CLOSING;
    else this.stangs(kod, skal);
  }
  terminate(): void {
    this.brutna++;
    this.stangs(1006);
  }
  /** Motparten stänger, eller förbindelsen är borta. */
  stangs(kod = 1005, skal = ''): void {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.emit('close', kod, Buffer.from(skal));
  }
  /** Motparten skickar ett meddelande. */
  far(text: string, binar = false): void {
    this.emit('message', Buffer.from(text), binar);
  }
}

/** En pool som nekar allt och minns frågorna, för prov av att något stannar före databasen. */
export function sparradPool(): Databaspool & { readonly fragor: readonly string[] } {
  const fragor: string[] = [];
  const neka = (vad: string): Promise<never> => {
    fragor.push(vad);
    return Promise.reject(new Error('Provet får inte nå databasen.'));
  };
  return { fragor, query: (sql) => neka(sql), connect: () => neka('connect'), end: () => Promise.resolve() };
}

/** Nyckeln i provets kaka, den enda som sessionspool känner igen. */
export const NYCKEL = 'c'.repeat(64);

/** Svarar bara på kontonas fråga om sessionen. En annan nyckel, eller nyckeln i fel sorts kaka, är ingen session. */
export function sessionspool({ slag = 'player', roll = 'player', nu = () => START }: { slag?: 'player' | 'operator' | 'scout'; roll?: string; nu?: () => number } = {}) {
  const avtryck = createHash('sha256').update(`${slag}:${NYCKEL}`).digest('hex');
  const sokta: unknown[] = [];
  return {
    ...sparradPool(),
    sokta,
    query: async (_sql: string, varden?: readonly unknown[]) => {
      sokta.push(varden?.[0]);
      const rad = {
        account_id: AKTOR.kontoId, epoch: 1, kontots_epok: 1, expires_at: new Date(nu() + 60_000), role: roll, status: 'active', display_name: AKTOR.namn,
      };
      const rows = varden?.[0] === avtryck ? [rad] : [];
      return { rows: rows as never[], rowCount: rows.length, command: 'SELECT' };
    },
  };
}

export const latsadKanal = (val: Partial<Kanal> = {}): Kanal => ({
  pool: sparradPool(), ursprung: PUBLIK, klocka: () => new Date(START), logg: () => {}, ...val,
});

/** Varje metod som provet inte skickar in kastar. */
export function latsadKanaltjanst(val: Partial<Kanaltjanst> = {}): Kanaltjanst {
  const vantas = (namn: string) => (): never => {
    throw new Error(`${namn} skulle inte anropas i provet.`);
  };
  return {
    kanal: latsadKanal(),
    starta: vantas('starta'),
    stang: vantas('stang'),
    halsa: () => ({ lever: true, klar: true, commit: null, coreSha: null }),
    uppgradera: vantas('uppgradera'),
    kommando: vantas('kommando'),
    glom: vantas('glom'),
    skobevis: vantas('skobevis'),
    bolagsbevis: vantas('bolagsbevis'),
    bokforing: vantas('bokforing'),
    ...val,
  };
}
