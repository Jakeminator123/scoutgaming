// Lagret mot PostgreSQL: lås i ordning, en transaktion per enhet och behörigheten före allt annat.
import { type Databaspool, Lagringsfel, pagar, transaktion, type Tx } from '@scout/grund-databas';
import { oppnaPlanbok, taSpelarlas } from '@scout/grund-planbok';
import { LockSetExceeded } from './fel.ts';
import { kravId, provaKedjan, skapaLasning, skapaUtkorg, skapaVersionslasning, skrivNarvaro } from './las.ts';
import { skapaRundport, skapaSkoport } from './rundor.ts';
import {
  type Lasprov, Radfel, skapaBordsport, skapaKedjeskrivning, skapaKlockport, skapaKvittoport, skapaMedlemsport, skapaNarvaroport,
  skapaPausport, skapaUtkorgsport,
} from './skriv.ts';
import type { Behorig, Bordslager, Klockenhet, Kommandoenhet, Lasplan } from './typer.ts';

type Slag = 'kommando' | 'klocka';

/**
 * Det ett kommando får anropa innan behörigheten har svarat true. Listan är över det som är tillåtet, så att en ny port är
 * stängd tills någon har tagit ställning.
 */
const FORE_BEHORIGHETEN: ReadonlySet<string> = new Set([
  'behorighet', 'rooms.read', 'versioner.fryst', 'versioner.aktuell', 'members.get', 'members.list', 'members.roomsOf', 'presence.get',
  'ticks.get', 'pause.get', 'audit.shoe', 'audit.engineDraws', 'wallet.funds', 'wallet.available', 'wallet.currency', 'wallet.gen',
  'wallet.reservation',
]);

/** Låsen som transaktionen redan håller, och om en enhet är öppen i den. En enhet efteråt får bara vilja ha en del av dem. */
type Hallet = { plan: Lasplan; oppen: boolean };
const HALLNA = new WeakMap<Tx, Hallet>();

const inom = (vill: Lasplan, har: Lasplan): boolean =>
  vill.rooms.every((id) => har.rooms.includes(id)) && vill.players.every((id) => har.players.includes(id));

function sorterad(ider: readonly string[], vad: string): string[] {
  if (!Array.isArray(ider)) throw new TypeError('Låsplanen saknar en lista.');
  for (const id of ider) kravId(id, vad);
  return [...new Set(ider)].sort();
}

function kravGrans(ms: number): number {
  if (!Number.isInteger(ms) || ms < 1 || ms > 60_000) throw new TypeError('En tidsgräns är 1 till 60 000 ms.');
  return ms;
}

/** Bord, spelare och sist kedjan. Det globala låset tog transaktionen redan när den öppnades. */
async function taLasen(tx: Tx, plan: Lasplan): Promise<void> {
  if (plan.rooms.length > 0) {
    // Ett bord som inte finns ger ingen rad och inget fel. rooms.read svarar då null.
    await tx.query('SELECT t.id FROM play.tables t WHERE t.id = ANY($1::uuid[]) ORDER BY t.id FOR NO KEY UPDATE', [plan.rooms]);
  }
  await taSpelarlas(tx, plan.players);
  // Klass 3, ett för alla bord till steg 8. Tas nu och inte vid första raden: behörigheten låser kontot efteråt.
  await tx.query('SELECT pg_advisory_xact_lock(3, 0)');
}

/** Alla portar i en enhet, bundna till dess lås. stang() gör dem obrukbara. */
function byggEnhet(tx: Tx, plan: Lasplan, slag: Slag, behorig: Behorig) {
  let oppen = true;
  let anrop = 0;
  let tillaten = slag === 'klocka';
  let fallt: Radfel | null = null;
  let nummer = 0;
  const punkter: { punkt: object; namn: string }[] = [];

  /** I en yttre transaktion lever databasen vidare när enheten är slut. Det förbjudna ordet når den aldrig, men fäller allt. */
  function kravOppen(namn: string): void {
    if (oppen) return;
    void tx.query('ROLLBACK').catch(() => {});
    throw new Error(`Enheten är stängd: ${namn}.`);
  }
  /** Prövas också mellan två frågor i samma anrop. */
  const db: Tx = Object.freeze({
    lage: tx.lage,
    query: (async (sql: string, varden?: readonly unknown[]) => {
      kravOppen('frågan');
      return tx.query(sql, varden);
    }) as Tx['query'],
  });
  const last: Lasprov = {
    bord(bordId) {
      kravId(bordId, 'bordet');
      if (!plan.rooms.includes(bordId)) throw new LockSetExceeded({ rooms: [bordId] });
    },
    spelare(spelarId) {
      kravId(spelarId, 'spelaren');
      if (!plan.players.includes(spelarId)) throw new LockSetExceeded({ players: [spelarId] });
    },
  };

  /** Samma prövning före varje metod: enheten är öppen, ingen rad har saknats och behörigheten har svarat. */
  function vakta<P extends object>(namn: string, port: P): P {
    const metoder = Object.entries(port) as [string, (...arg: unknown[]) => Promise<unknown>][];
    return Object.freeze(
      Object.fromEntries(
        metoder.map(([metod, gor]) => {
          const hela = namn === '' ? metod : `${namn}.${metod}`;
          return [
            metod,
            async (...arg: unknown[]): Promise<unknown> => {
              kravOppen(hela);
              if (fallt) throw fallt;
              if (!tillaten && !FORE_BEHORIGHETEN.has(hela)) throw new Error(`Behörigheten har inte svarat: ${hela}.`);
              anrop++;
              try {
                return await gor(...arg);
              } catch (fel) {
                if (fel instanceof Radfel) fallt ??= fel;
                throw fel;
              } finally {
                anrop--;
              }
            },
          ];
        }),
      ),
    ) as P;
  }

  const wallet = oppnaPlanbok(db, {
    assertRoom: last.bord,
    assertPlayer: last.spelare,
    namnrymd: slag === 'klocka' ? 'tick' : 'command',
  });
  const version = skapaVersionslasning();

  const enhet: Klockenhet = {
    rooms: vakta('rooms', skapaBordsport(db, last, wallet)),
    rundor: vakta('rundor', skapaRundport(db, last)),
    wallet: vakta('wallet', wallet),
    versioner: vakta<Klockenhet['versioner']>('versioner', {
      async fryst(bordId, nr) {
        last.bord(bordId);
        return version.fryst(db, bordId, nr);
      },
      async aktuell(bordId) {
        last.bord(bordId);
        return version.aktuell(db, bordId);
      },
    }),
    members: vakta('members', skapaMedlemsport(db, last)),
    presence: vakta('presence', skapaNarvaroport(db, last)),
    ticks: vakta('ticks', skapaKlockport(db, last)),
    pause: vakta('pause', skapaPausport(db, last)),
    audit: vakta('audit', { ...skapaKedjeskrivning(db, last), ...skapaSkoport(db, last) }),
    outbox: vakta('outbox', skapaUtkorgsport(db, last)),
    ...vakta<Pick<Klockenhet, 'savepoint' | 'rollbackTo'>>('', {
      async savepoint() {
        const namn = `spelbord_${++nummer}`;
        await db.query(`SAVEPOINT ${namn}`);
        const punkt = Object.freeze({ namn });
        punkter.push({ punkt, namn });
        return punkt;
      },
      async rollbackTo(punkt) {
        const nr = punkter.findIndex((p) => p.punkt === punkt);
        if (nr < 0) throw new Error('Sparpunkten finns inte i enheten.');
        await db.query(`ROLLBACK TO SAVEPOINT ${punkter[nr]!.namn}`);
        // De senare punkterna är borta. Den här går att använda igen.
        punkter.length = nr + 1;
      },
    }),
  };
  const kommando: Pick<Kommandoenhet, 'behorighet' | 'receipts'> = {
    ...vakta<Pick<Kommandoenhet, 'behorighet'>>('', {
      async behorighet(fraga) {
        if (nummer > 0) throw new Error('Behörigheten prövas före den första sparpunkten.');
        tillaten = false;
        // Det riktiga objektet: läsbeviset hör till just den transaktionen.
        tillaten = (await behorig(tx, fraga)) === true;
        return tillaten;
      },
    }),
    receipts: vakta('receipts', skapaKvittoport(db, last)),
  };

  return {
    enhet: Object.freeze(slag === 'kommando' ? { ...enhet, ...kommando } : enhet),
    stang(): void {
      oppen = false;
    },
    /** Ett anrop som ingen väntade på hade blivit sparat till hälften. */
    klart(): void {
      if (fallt) throw fallt;
      if (anrop > 0) throw new Error('Ett anrop till lagret var inte klart när enheten slutade.');
    },
  };
}

/** globaltLas är true om inget sägs, och bort i steg 8. Bara proven stänger av det, så att de finare låsen syns. */
export function skapaBordslager({ pool, behorig, lockTimeoutMs = 5000, statementTimeoutMs = 15_000, globaltLas = true }: {
  pool: Databaspool;
  behorig: Behorig;
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
  globaltLas?: boolean;
}): Bordslager {
  const granser = { lasMs: kravGrans(lockTimeoutMs), satsMs: kravGrans(statementTimeoutMs) };

  async function kor<T>(tx: Tx, vill: Lasplan, slag: Slag, gor: (enhet: never) => Promise<T>): Promise<T> {
    if (!['kommando', 'klocka'].includes(slag)) throw new TypeError('Okänt slag av enhet.');
    const plan = { rooms: sorterad(vill?.rooms, 'bordet'), players: sorterad(vill?.players, 'spelaren') };
    const fore = HALLNA.get(tx) ?? null;
    // Hållna lås utökas aldrig, och en enhet i en öppen enhet hade delat dess lås utan att den vet om det.
    if (fore && (fore.oppen || !inom(plan, fore.plan))) throw new Lagringsfel('laseskalering');
    const hallet: Hallet = { plan: fore?.plan ?? plan, oppen: true };
    HALLNA.set(tx, hallet);
    const arbete = byggEnhet(tx, plan, slag, behorig);
    try {
      if (!fore) await taLasen(tx, plan);
      const svar = await gor(arbete.enhet as never);
      arbete.klart();
      return svar;
    } finally {
      arbete.stang();
      hallet.oppen = false;
    }
  }

  /** Klockan i en yttre transaktion: bara LockSetExceeded går att ta om. Den rullas tillbaka hit och lämnas som ett värde. */
  async function iSparpunkt<T>(tx: Tx, gor: () => Promise<T>): Promise<{ svar: T } | { omtag: LockSetExceeded }> {
    const fore = HALLNA.get(tx);
    await tx.query('SAVEPOINT spelbord_enhet');
    try {
      const svar = await gor();
      await tx.query('RELEASE SAVEPOINT spelbord_enhet');
      return { svar };
    } catch (fel) {
      if (!(fel instanceof LockSetExceeded)) throw fel;
      // Faller återrullningen är det driftfelet som når anroparen.
      await tx.query('ROLLBACK TO SAVEPOINT spelbord_enhet');
      await tx.query('RELEASE SAVEPOINT spelbord_enhet');
      // Låsen som enheten tog är också släppta.
      if (fore) HALLNA.set(tx, fore);
      else HALLNA.delete(tx);
      return { omtag: fel };
    }
  }

  async function runLocked<T>(plan: Lasplan, slag: Slag, gor: (enhet: never) => Promise<T>): Promise<T> {
    const nastlad = pagar(pool);
    const utfall = await transaktion(
      pool,
      async (tx): Promise<{ svar: T } | { omtag: LockSetExceeded }> => {
        if (!nastlad) return { svar: await kor(tx, plan, slag, gor) };
        // Behörigheten hade prövats efter sparpunkten, och rullas den tillbaka släpps kontots lås. Kastas felet här inne
        // fäller det också det yttre.
        if (slag === 'kommando') throw new Error('Ett kommando körs aldrig i en yttre transaktion.');
        return iSparpunkt(tx, () => kor(tx, plan, slag, gor));
      },
      { granser, globalaLas: globaltLas ? ['spel'] : [] },
    );
    if ('omtag' in utfall) throw utfall.omtag;
    return utfall.svar;
  }

  return {
    runLocked: runLocked as Bordslager['runLocked'],
    read: skapaLasning(pool),
    presence: { touch: (bordId, spelarId, vid) => skrivNarvaro(pool, bordId, spelarId, vid) },
    outbox: skapaUtkorg(pool),
    audit: { verifyChain: () => provaKedjan(pool) },
  };
}
