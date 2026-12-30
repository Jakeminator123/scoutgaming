// Webbens inställningar. Inget läses eller kastas vid import: bygget och startsidan går utan en enda inställning.
import { isIP } from 'node:net';
import { type Databaspool, provaAdress, skapaPool } from '@scout/grund-databas';
import { type App, skapaApp } from '@scout/grund-konton';
import { LANKVAG, SIDOR } from './sidor.ts';

export type Miljo = Readonly<Record<string, string | undefined>>;

/** Adressens origin, eller null när värdet inte går att använda. http går bara för den egna datorn. */
function ursprung(varde: string | undefined): string | null {
  const url = URL.parse(varde ?? '');
  const duger = url?.protocol === 'https:' || (url?.protocol === 'http:' && url.hostname === 'localhost');
  return url && duger && url.origin === varde ? varde : null;
}

/** Databasens adress måste vara rollen webb. En annan roll får för mycket eller för litet. */
function databasadress(varde: string | undefined): string | null {
  try {
    return varde && provaAdress(varde).roll === 'webb' ? varde : null;
  } catch {
    return null;
  }
}

/** Det som krävs för inloggningen, med namnet på variabeln. */
const KRAV: Readonly<Record<string, (varde: string | undefined) => string | null>> = {
  PUBLIK_ADRESS: ursprung,
  WEBB_DATABAS_URL: databasadress,
};

/** Namnen på det som saknas eller är trasigt, aldrig värdena. */
export function saknade(miljo: Miljo = process.env): readonly string[] {
  return Object.entries(KRAV).filter(([namn, las]) => las(miljo[namn]) === null).map(([namn]) => namn);
}

/** Adressen som sidorna svarar på. Saknas den riktiga gäller plattformens, och på den egna datorn localhost. */
export function publikAdress(miljo: Miljo = process.env): string {
  return ursprung(miljo.PUBLIK_ADRESS)
    ?? ursprung(`https://${miljo.VERCEL_PROJECT_PRODUCTION_URL ?? ''}`)
    ?? URL.parse(`http://localhost:${miljo.PORT || 3000}`)?.origin
    ?? 'http://localhost:3000';
}

let appen: App | undefined;
let poolen: Databaspool | undefined;

/** En per process. Kastar aldrig: databasen läses först när en skyddad sida eller rutt behöver den. */
export function app(): App {
  return (appen ??= skapaApp({
    ursprung: publikAdress(),
    pool,
    mejl: null,
    lankvag: LANKVAG,
    sidor: SIDOR,
    klientadress: ({ headers }) => klientadress(headers),
  }));
}

/** Samma pool som appens. Kastar om ett krav saknas, och felet har bara variablernas namn. */
export async function pool(): Promise<Databaspool> {
  if (poolen) return poolen;
  const borta = saknade();
  if (borta.length > 0) throw new Error(`Inställningen saknas eller är fel: ${borta.join(', ')}`);
  return (poolen = skapaPool({ adress: process.env.WEBB_DATABAS_URL!, namn: 'webb' }));
}

/**
 * Besökarens adress, eller null när den är okänd. Bara plattformens eget huvud räknas, och bara på plattformen.
 * x-forwarded-for läses aldrig: den kan avsändaren skriva själv, och då gäller inget tak per nät.
 */
export function klientadress(huvuden: Headers, miljo: Miljo = process.env): string | null {
  const adress = miljo.VERCEL === '1' ? huvuden.get('x-vercel-forwarded-for') : null;
  return adress !== null && isIP(adress) !== 0 ? adress : null;
}
