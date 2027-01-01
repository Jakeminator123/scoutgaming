// Studions två inställningar. Inget läses eller kastas vid import, så bygget går utan dem.
import { type Databaspool, provaAdress, skapaPool } from '@scout/grund-databas';
import { type App, skapaApp } from '@scout/grund-konton';
import { LANKRAD, SIDOR } from './sidor.ts';
import { studioadress } from './steg.ts';
import { ursprung } from './varden.ts';

export type Miljo = Readonly<Record<string, string | undefined>>;

/** Databasens adress måste vara rollen studio. Webbens roll når lösenord och inloggningsnamn. */
function databasadress(varde: string | undefined): string | null {
  try {
    return varde && provaAdress(varde).roll === 'studio' ? varde : null;
  } catch {
    return null;
  }
}

const KRAV: Readonly<Record<string, (varde: string | undefined) => string | null>> = {
  PUBLIK_ADRESS: ursprung,
  STUDIO_DATABAS_URL: databasadress,
};

/** Namnen på det som saknas eller är trasigt, aldrig värdena. */
export function saknade(miljo: Miljo = process.env): readonly string[] {
  return Object.entries(KRAV).filter(([namn, las]) => las(miljo[namn]) === null).map(([namn]) => namn);
}

const fel = (namn: readonly string[]): Error => new Error(`Inställningen saknas eller är fel: ${namn.join(', ')}`);

/**
 * Webbens adress, som besökaren ser. Kastar om den saknas. Plattformens egen adress duger inte i stället:
 * den är studions, och där finns varken inloggningen eller kakan.
 */
export function publikAdress(miljo: Miljo = process.env): string {
  const adress = ursprung(miljo.PUBLIK_ADRESS);
  if (adress === null) throw fel(['PUBLIK_ADRESS']);
  return adress;
}

let appen: App | undefined;
let poolen: Databaspool | undefined;

/** En per process. Kastar bara om PUBLIK_ADRESS saknas. Databasen läses först när en sida behöver den. */
export function app(): App {
  return (appen ??= byggApp(publikAdress(), { annanVard: true }));
}

/**
 * Till rutterna, som skapas när filen läses. Bygget läser dem utan en enda inställning, så den här kastar aldrig. Utan
 * PUBLIK_ADRESS nekar den allt: den prövar begärans egen värd, ingen begäran har den adressen, och pool() kastar.
 */
export function ruttapp(): App {
  return ursprung(process.env.PUBLIK_ADRESS) === null ? byggApp('https://studion.invalid') : app();
}

/** Samma pool som appens, en per process. Kastar om ett krav saknas, och felet har bara variablernas namn. */
export function pool(): Databaspool {
  if (poolen) return poolen;
  const borta = saknade();
  if (borta.length > 0) throw fel(borta);
  return (poolen = skapaPool({ adress: process.env.STUDIO_DATABAS_URL!, namn: 'studio' }));
}

/** Med annanVard prövar rutterna inte begärans egen värd. Webben skickar hit, så i molnet är den studions. */
function byggApp(adress: string, val: { annanVard?: true } = {}): App {
  return skapaApp({
    ...val,
    ursprung: adress,
    pool: async () => pool(),
    // Studion loggar inte in någon och skickar inga mejl. Det gör webben.
    mejl: null,
    lankvag: LANKRAD.vag,
    sidor: [...SIDOR.map(({ vag, sok }) => ({ vag: studioadress(vag), sok })), LANKRAD],
    klientadress: () => null,
  });
}
