// Städningen: en gång per dygn försvinner filer som är begärda bort och uppladdningar som aldrig blev klara. Den listar aldrig
// lagret, så en fil som ingen har begärt bort kommer aldrig med. Varje steg är sparat innan nästa börjar och går att göra om.
import { databasensTid, type Databaspool, STUDIOGRANSER, transaktion } from '@scout/grund-databas';
import { type Fil, foraldralosa, kvarAttRadera, markeraRaderad, skrivGravsten } from '@scout/grund-filer';
import { loggkodFor } from './felkod.ts';
import type { Logg, Loggkod, Mappar, Stadlager } from './typer.ts';

/**
 * Så ofta städas det. Så länge väntar också en fil, för en uppladdning kan bli klar efteråt: från att dess tillstånd gick ut, eller
 * från begäran när den aldrig hade något. Då är det ett jobb som lägger upp filen, och inget jobb får pågå så länge.
 */
export const DYGN_MS = 86_400_000;

export type Stadning = {
  /**
   * Läser listan när ett dygn har gått, och tar sedan en fil per anrop. Sant när mer är kvar att göra nu. Kastar bara när
   * listan inte går att läsa, och då är dygnet inte förbrukat.
   */
  steg(stopp: AbortSignal): Promise<boolean>;
};

type Val = {
  /** Poolen ur markDatabasen, så att felen får rätt kod. */
  readonly db: Databaspool;
  readonly mappar: Pick<Mappar, 'senastStadat' | 'sparaStadat'>;
  readonly lager: Stadlager;
  readonly logg: Logg;
  /** Datorns klocka. Den styr bara hur ofta. Vad som får tas avgör databasens. */
  readonly nu: () => Date;
};

type Post = Pick<Fil, 'id' | 'path' | 'store'> & { readonly foraldralos: boolean };
type Runda = {
  /** Databasens klocka när listan lästes. */
  readonly tid: Date;
  readonly kvar: Post[];
  borttagna: number;
  readonly fel: Map<Loggkod, number>;
};

export function skapaStadning({ db, mappar, lager, logg, nu }: Val): Stadning {
  /** Läses från disken en gång. */
  let senast: Date | null | undefined;
  let runda: Runda | undefined;

  async function lasRunda(): Promise<Runda | undefined> {
    if (senast === undefined) senast = await mappar.senastStadat();
    const borjan = nu();
    const sedan = senast === null ? DYGN_MS : borjan.getTime() - senast.getTime();
    // En tidpunkt i framtiden är fel, och då är det dags.
    if (sedan >= 0 && sedan < DYGN_MS) return undefined;

    const begarda = await kvarAttRadera(db);
    // Klockan läses efter listan, så att ingen fil markeras som borta före sin begäran.
    const tid = await databasensTid(db);
    const fore = new Date(tid.getTime() - DYGN_MS);
    const kvar: Post[] = [
      ...begarda.filter(({ vantarTill, begard }) => (vantarTill ?? begard).getTime() < fore.getTime())
        .map(({ id, path, store }) => ({ id, path, store, foraldralos: false })),
      // Tillståndets id blir filens id, och en uppladdning ligger alltid i det privata lagret.
      ...(await foraldralosa(db, { fore })).map(({ tillstandId, path }) => ({ id: tillstandId, path, store: 'blob' as const, foraldralos: true })),
    ];

    senast = borjan;
    try {
      // Före den första filen, så att en krasch inte ger en städning per omstart.
      await mappar.sparaStadat(borjan);
    } catch {
      logg('stadning_fel', { kod: 'lagring', antal: kvar.length });
      return undefined;
    }
    return { tid, kvar, borttagna: 0, fel: new Map() };
  }

  /** Sant när den här städningen markerade filen. Lagret och adressen frågas aldrig inne i en transaktion. */
  async function ta(post: Post, tid: Date, stopp: AbortSignal): Promise<boolean> {
    const granser = STUDIOGRANSER;
    // Falskt: uppladdningen fick sin rad efter att listan lästes. Då är filen inte längre föräldralös.
    if (post.foraldralos && !(await transaktion(db, (tx) => skrivGravsten(tx, { tillstandId: post.id, nu: tid }), { granser }))) return false;
    await (post.store === 'public' ? lager.publikt : lager.privat).taBort(post, stopp);
    // Ger adressen filen än är den inte borta för den som har länken. Raden står kvar, och filen tas igen nästa dygn.
    if (post.store === 'public' && !(await lager.adressenNekar(post.path, stopp))) return false;
    // Filen är borta, så raden får veta det också när stoppet har kommit.
    return transaktion(db, (tx) => markeraRaderad(tx, post.id, tid), { granser });
  }

  return {
    async steg(stopp) {
      if (!runda) {
        runda = await lasRunda();
        if (!runda) return false;
      } else {
        const post = runda.kvar.shift()!;
        try {
          if (await ta(post, runda.tid, stopp)) runda.borttagna += 1;
        } catch (fel) {
          if (stopp.aborted) {
            // Stoppet avbröt filen. Den och resten tas nästa dygn.
            runda = undefined;
            return false;
          }
          const kod = loggkodFor(fel);
          runda.fel.set(kod, (runda.fel.get(kod) ?? 0) + 1);
        }
      }
      if (runda.kvar.length > 0) return true;
      logg('stadning_klar', { antal: runda.borttagna });
      for (const [kod, antal] of runda.fel) logg('stadning_fel', { kod, antal });
      runda = undefined;
      return false;
    },
  };
}
