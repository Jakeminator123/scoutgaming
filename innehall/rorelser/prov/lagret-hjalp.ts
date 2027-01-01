// Hjälp till proven av paketet i det privata lagret: ett minipaket med sin lista och sitt kvitto, databasen i processen och
// det lokala lagret i en tillfällig mapp. Inget här når nätet eller ägarens paket.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type BlobKlient, type Fil, type PrivatLager, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { nyPglite } from '@scout/prov-databas';
import type { Kvitto, Lista } from '../paket/format.ts';
import { sparkallaUr } from '../paket/kalla.ts';
import { skrivKlippfil } from '../paket/klippfil.ts';
import { sparfil } from '../paket/lagret.ts';
import { lasPaket, type Paket } from '../paket/las.ts';
import { raderUr } from '../paket/rader.ts';
import { FILMER, minipaket, type Andring } from './minipaket.ts';

export const NYCKEL = 'lokal';

export type Provpaket = {
  /** Mappen med det uppackade minipaketet. */
  readonly mapp: string;
  readonly paket: Paket;
  readonly lista: Lista;
  /** Bara det som läsningen och kommandot jämför: paketets avtryck och underlagets. */
  readonly kvitto: Kvitto;
  avtryck(namn: keyof typeof FILMER): string;
};

export async function oppnaPaket(t: TestContext, andring: Andring = {}): Promise<Provpaket> {
  const mapp = minipaket(t, andring);
  const paket = await lasPaket(mapp);
  return {
    mapp,
    paket,
    lista: raderUr(paket).lista,
    kvitto: { paket: paket.avtryck, underlag: paket.underlag } as Kvitto,
    avtryck: (namn) => paket.filmer.find(({ fil }) => fil === FILMER[namn])!.sha256,
  };
}

/** En tom mapp utan länkar i sökvägen, som cachen kräver. Den tas bort när provet är klart. */
export function nyMapp(t: TestContext, namn: string): string {
  const mapp = realpathSync.native(mkdtempSync(join(tmpdir(), `scout-${namn}-`)));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  return mapp;
}

export type Provlagring = {
  /** Superanvändaren: bara för att ordna data och läsa facit. */
  readonly admin: Databaspool;
  som(roll: string): Databaspool;
  /** Mappen med filerna. De privata ligger under `private`. */
  readonly filer: string;
  readonly klient: BlobKlient;
  readonly lager: PrivatLager;
  /** Ett lager till mot samma filer, med en egen tom cache. */
  nyttLager(): PrivatLager;
};

export async function oppnaLagring(t: TestContext): Promise<Provlagring> {
  const { pool: admin, som } = await nyPglite(t);
  const filer = nyMapp(t, 'filer');
  const klient = skapaLokalKlient(filer);
  const nyttLager = (): PrivatLager => skapaPrivatLager({ klient: async () => klient, nyckel: () => NYCKEL, cacheMapp: nyMapp(t, 'cache') });
  return { admin, som, filer, klient, lager: nyttLager(), nyttLager };
}

/** Raden före filen, som rollen studio. */
export async function laggInFil({ som, lager }: Provlagring, fil: Fil, innehall: Uint8Array): Promise<Fil> {
  await transaktion(som('studio'), (tx) => registreraFil(tx, fil));
  const { store: _, ...post } = fil;
  await lager.spara({ ...post, store: 'blob' }, innehall);
  return fil;
}

/** Lägger in klippens spår så som kommandot gör. Utan `filmer` alla i paketet. Svaret har raden för varje film. */
export async function laggInSpar(
  lagring: Provlagring,
  { paket, kvitto }: Pick<Provpaket, 'paket' | 'kvitto'>,
  filmer: readonly string[] = paket.filmer.map(({ sha256 }) => sha256),
): Promise<ReadonlyMap<string, Fil>> {
  const kalla = sparkallaUr(paket);
  const rader = new Map<string, Fil>();
  for (const film of filmer) {
    const innehall = skrivKlippfil(film, kalla);
    rader.set(film, await laggInFil(lagring, sparfil(kvitto, film, innehall), innehall));
  }
  return rader;
}
