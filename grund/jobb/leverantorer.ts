// Vad ett köp kostar hos en leverantör. Priset räknas ur jobbets payload, så ingen anropare kan skicka med ett eget.
import { innehallshash } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';
import { provaKoder } from './koder.ts';
import type { Jobbtyp, Koder, Plan } from './typer.ts';

export type Prislista = {
  /** Dagen då priset lästes hos leverantören, till exempel 2027-02-01. */
  readonly datum: string;
  /** Så många cent kostar så många krediter. Två hela tal, så att inget blir fel i en decimal. */
  readonly pris: { readonly cent: number; readonly krediter: number };
  /** Krediterna för ett jobb, räknade ur dess payload. En typ som saknas går inte att köpa. */
  readonly typer: { readonly [T in Jobbtyp]?: (payload: Koder) => { readonly vantat: number; readonly hogst: number } };
};

/** Tom med flit: utan prislista går inget att köpa. Fyll den inte innan allt under Öppna spärren i LAS-MIG.md är klart. */
export const PRISLISTOR: Readonly<Record<string, Prislista>> = {};

/** Databasens största tal i credits_max. */
const STORST = 2_147_483_647;

export const prislistaFor = (leverantor: string): Prislista | null => (Object.hasOwn(PRISLISTOR, leverantor) ? PRISLISTOR[leverantor]! : null);

/** Hela cent, avrundade uppåt: det visade är aldrig lägre än det som dras. */
export const iCent = ({ pris }: Prislista, krediter: number): number => Math.ceil((krediter * pris.cent) / pris.krediter);

/** Samma val ger samma plan så länge prislistan är densamma. recept är det som blir jobbets payload. */
export function planera({ leverantor, typ, recept }: { leverantor: string; typ: Jobbtyp; recept: Koder }): Plan {
  const lista = prislistaFor(leverantor);
  const rakna = lista && Object.hasOwn(lista.typer, typ) ? lista.typer[typ] : undefined;
  if (!lista || !rakna) throw new JobbFel('kop_avstangt');
  const provat = provaKoder(recept, 'recept');
  const krediter = rakna(provat);
  const [vantat, hogst] = [Math.ceil(krediter.vantat), Math.ceil(krediter.hogst)];
  // Ett tal som inte går att räkna fram ger falskt i varje jämförelse, och då nekas det.
  if (!(vantat >= 1 && vantat <= hogst && hogst <= STORST)) throw new JobbFel('felformad', { falt: 'recept' });
  const plan = { leverantor, typ, vantat, hogst, vantatCent: iCent(lista, vantat), hogstCent: iCent(lista, hogst), prislista: lista.datum };
  return { ...plan, avtryck: innehallshash({ ...plan, recept: provat }) };
}
