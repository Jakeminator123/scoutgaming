// Raderingen av en person, ett varv per försök. Databasen säger vad som är kvar, och här tas filerna ur lagren. Det som andra
// måste göra klart väntas in: jobbet lämnas tillbaka med antalen och hämtas igen.
//
// Jobbet skriver utanför las och spara, se LAS-MIG.md. Varje steg är sparat för sig och går att göra om, så ett avbrott var som
// helst fortsätter i nästa försök. Inget härifrån bär ett namn eller en sökväg.
import { databasensTid, type Databaspool, STUDIOGRANSER, transaktion, type Tx } from '@scout/grund-databas';
import { foraldralosa, kvarAttRadera, markeraRaderad, skrivGravsten } from '@scout/grund-filer';
import { korRadering, type Raderingslage } from '@scout/innehall-personer/lagring';
import { type Jobbkod, Jobbstopp, type Raderingslager } from '../typer.ts';

/** Den längsta väntan till nästa varv. Kan en fil tas tidigare kommer varvet då. */
export const LANGSTA_VANTAN = 10_000;
/**
 * Så länge efter att tillståndet gick ut kan en uppladdning som började i tid bli klar. Räcker för den största filen, 250 MB, på en
 * lina på 0,6 Mbit/s. Tas filen tidigare kan den komma tillbaka, och då letar ingen efter den: raden säger redan att den är borta.
 */
export const SENASTE_SANDNINGEN = 3_600_000;
const FLEST_KORNINGAR = 5;
const DYGN_MS = 86_400_000;

type Val = Parameters<Jobbkod<Raderingslager>>[0];

const skriv = <T>(db: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(db, arbete, { granser: STUDIOGRANSER });

/** 40001: ett bolag till fick scenen. 40P01: två väntade på varandra. Koden står i felet självt, eller som orsak i ett säkert fel. */
function skaKorasOm(fel: unknown): boolean {
  const { code, cause } = Object(fel) as { code?: unknown; cause?: unknown };
  return [code, cause].some((kod) => kod === '40001' || kod === '40P01');
}

/** Pausar spelen och begär bort filerna. Är inget kvar töms namnen. Hela transaktionen körs om, aldrig en del av den. */
async function fraga(db: Databaspool, val: { personId: string; jobbId: string }, avbryt: AbortSignal): Promise<Raderingslage> {
  for (let gang = 1; ; gang += 1) {
    avbryt.throwIfAborted();
    try {
      return await skriv(db, (tx) => korRadering(tx, val));
    } catch (fel) {
      if (gang === FLEST_KORNINGAR || !skaKorasOm(fel)) throw fel;
    }
  }
}

/**
 * Tar de begärda filerna som ingen kan lägga upp igen: tillståndet har gått ut, och en uppladdning som började före det har hunnit
 * bli klar. Svaret är millisekunderna till nästa varv. En fil som faller stoppar inte de andra: felet kastas när resten är tagna.
 *
 * `pagar` är sant så länge ett annat av personens jobb pågår eller har kvar sin mapp. Det kan ha skrivit raden och lägga upp filen
 * först nu, utan tillstånd. Filen tas då, men raden markeras först i ett varv när jobbet är slut, så att filen tas en gång till.
 */
async function taFilerna({ db, privat, avbryt }: Val, personId: string, pagar: boolean): Promise<number> {
  // Databasens klocka, läst efter att filerna begärdes bort.
  const nu = await databasensTid(db);
  const kvar = (gickUt: Date | null): number => (gickUt === null ? 0 : Math.max(0, gickUt.getTime() + SENASTE_SANDNINGEN - nu.getTime()));

  // Uppladdningar som aldrig fick en rad, också de vars tillstånd gäller än. Med en gravsten tas filen nedan, som de andra.
  const utanRad = (await foraldralosa(db, { fore: new Date(nu.getTime() + DYGN_MS) })).filter((en) => en.personId === personId);
  for (const { tillstandId, gickUt } of utanRad) {
    avbryt.throwIfAborted();
    if (kvar(gickUt) === 0) await skriv(db, (tx) => skrivGravsten(tx, { tillstandId, nu }));
  }

  const filer = await kvarAttRadera(db, { personId });
  const fel: unknown[] = [];
  for (const fil of filer.filter(({ vantarTill }) => kvar(vantarTill) === 0)) {
    avbryt.throwIfAborted();
    try {
      await (fil.store === 'public' ? privat.publikt : privat).taBort(fil, avbryt);
      // Ger adressen filen än är den inte borta för den som har länken. Nästa varv frågar igen.
      if (fil.store === 'public' && !(await privat.adressenNekar(fil.path, avbryt))) continue;
      if (pagar && fil.vantarTill === null) continue;
      await skriv(db, (tx) => markeraRaderad(tx, fil.id, nu));
    } catch (orsak) {
      avbryt.throwIfAborted();
      fel.push(orsak);
    }
  }
  if (fel.length > 0) throw fel[0];

  const vantar = [...utanRad.map(({ gickUt }) => kvar(gickUt)), ...filer.map(({ vantarTill }) => kvar(vantarTill))].filter((ms) => ms > 0);
  return Math.min(LANGSTA_VANTAN, ...vantar);
}

export const raderaPerson: Jobbkod<Raderingslager> = async (val) => {
  const { hamtat: { id: jobbId, personId }, db, avbryt, framsteg } = val;
  if (personId === null) throw new Jobbstopp('okant');
  const mitt = { personId, jobbId };

  let lage = await fraga(db, mitt, avbryt);
  if (!lage.klar) {
    const vantan = await taFilerna(val, personId, lage.jobb + lage.mappar > 0);
    lage = await fraga(db, mitt, avbryt);
    if (!lage.klar) {
      const { klar: _, ...tal } = lage;
      framsteg({ steg: 'vantar', tal });
      // Kön jämför med datorns klocka, och tillstånden med databasens. Därför räknas väntan och inte klockslaget.
      return { lage: 'vanta', till: new Date(Date.now() + vantan) };
    }
  }
  return {
    lage: 'klart',
    // Samma fråga igen ger samma svar, nu i transaktionen som avslutar jobbet.
    async las(tx) {
      if (!(await korRadering(tx, mitt)).klar) throw new Jobbstopp('databas', { omtag: true });
    },
  };
};
