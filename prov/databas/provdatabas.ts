// En egen databas per prov i en riktig PostgreSQL 18, med TLS och en riktig inloggning per roll.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import type { TestContext } from 'node:test';
import { startaKluster } from './kluster.ts';
import { grundlagg, provkluster, type Klusternyckel } from './mall.ts';
import type { Databasval, EgetKluster, Provdatabas, Provkluster } from './typer.ts';

/** Köraren kor.ts pekar ut sitt kluster med en fil. Utan den startar varje provfil ett eget. */
export const MILJONAMN = 'SCOUT_PROVKLUSTER';

async function oppnaDeltKluster(): Promise<Provkluster> {
  const fil = process.env[MILJONAMN];
  // Går filen inte att läsa är det ett fel i riggen, och då ska provet falla.
  if (fil) return provkluster(JSON.parse(readFileSync(fil, 'utf8')) as Klusternyckel);
  // Stoppas när processen avslutas, se kluster.ts.
  return provkluster(await grundlagg(await startaKluster({ fsync: false })));
}
let delat: Promise<Provkluster> | undefined;

/** Riktig PostgreSQL 18. Databasen stängs när provet är slut. Går den inte att starta faller provet. */
export async function nyProvdatabas(t: TestContext, val?: Databasval): Promise<Provdatabas> {
  const databas = await (await (delat ??= oppnaDeltKluster())).nyDatabas(val);
  t.after(() => databas.stang());
  return databas;
}

/** Ett kluster som bara det här provet använder. Krävs för omstart. */
export async function egetKluster(t: TestContext): Promise<EgetKluster> {
  const kluster = await startaKluster({ fsync: true });
  let databaser: ReturnType<typeof provkluster> | undefined;
  // Poolerna först, medan servern svarar. En enda städning: Node kör dem i den ordning de läggs till.
  const stang = async (): Promise<void> => {
    try {
      await databaser?.slappAlla();
    } finally {
      await kluster.stang();
    }
  };
  t.after(stang);
  databaser = provkluster(await grundlagg(kluster));
  return { nyDatabas: databaser.nyDatabas, stang, startaOm: (satt) => kluster.startaOm(satt) };
}
