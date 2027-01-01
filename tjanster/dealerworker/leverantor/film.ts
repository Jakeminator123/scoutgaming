// Filmtjänstens klient. Det den delar med modelltjänstens står i klient.ts.
// Den når tjänsten bara genom ledningen som skickas in, och bara proven har en. Köpen är avstängda.
import { falt, type Klienttider, type Ledning, skapaKlient, type Tjanst } from './klient.ts';
import type { Leverantor, Underlagsfil } from './typer.ts';

export type { Fraga, Ledning } from './klient.ts';
export type Filmtider = Klienttider;

/** Leverantörens namn på köpet. */
export const FILMTJANSTEN = 'filmtjansten';

const FILMEN: Tjanst = {
  las: ({ filer, ...recept }) => ({ recept, filer }),
  pagar: ['PENDING', 'RUNNING', 'THROTTLED'],
  misslyckat: ['FAILED', 'CANCELLED'],
  krediter: (svar) => falt(svar.cost).credits,
};

/** underlag är filerna som redan är lästa, efter id. Klienten läser aldrig en egen. */
export const skapaFilmtjanst = (val: {
  ledning: Ledning; underlag: ReadonlyMap<string, Underlagsfil>; tider?: Filmtider;
}): Leverantor => skapaKlient(FILMEN, val);
