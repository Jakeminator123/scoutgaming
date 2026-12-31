// Den påhittade leverantören, dess prislista och den betalda jobbtypen kopt-prov. De läggs in i kodens listor i provets egen
// process och finns bara här. prov/kop-avstangd.test.ts läser aldrig den här filen: den prövar listorna som de står i koden.
import { randomUUID } from 'node:crypto';
import type { Fragare, Rad, Tx } from '@scout/grund-databas';
import { NU } from '@scout/prov-fixtur';
import { bestall } from '../bestall.ts';
import { type Jobbregel, REGLER } from '../jobbtyper.ts';
import { godkannKop, type Kopval } from '../kop.ts';
import { planera, type Prislista, PRISLISTOR } from '../leverantorer.ts';
import type { Jobb, Jobbtyp, Koder, Kop, Leverantorssvar } from '../typer.ts';
import { DEALER, nyttId, SKAPARE } from './hjalp.ts';

/** Samma namn som laggInKop i hjalp.ts skriver. */
export const LEVERANTOR = 'leverantor-1';
export const ANNAN_LEVERANTOR = 'leverantor-2';
export const KOPT = 'kopt-prov' as Jobbtyp;
/** En annan betald typ, som kan ha samma mål. */
export const ANNAN_KOPT = 'kopt-prov-tva' as Jobbtyp;

const REGEL: Jobbregel = { betald: true, forsok: 1, andamal: 'leverantor', tidsgransS: 600, leaseS: 300, garAttAvbryta: true };
/** Tio krediter i sekunden, och högst hälften till. En cent kostar tre krediter, så centen blir aldrig jämna av en slump. */
const pris = ({ sekunder }: Koder) => ({ vantat: Number(sekunder) * 10, hogst: Number(sekunder) * 15 });
const LISTA: Prislista = { datum: '2026-12-31', pris: { cent: 1, krediter: 3 }, typer: { [KOPT]: pris, [ANNAN_KOPT]: pris } };

Object.assign(REGLER, { [KOPT]: REGEL, [ANNAN_KOPT]: REGEL });
Object.assign(PRISLISTOR, { [LEVERANTOR]: LISTA, [ANNAN_LEVERANTOR]: LISTA });

/** Högsta priset för payloaden i kopval, två sekunder: samma tal som laggInKop skriver. */
export const HOGST = 30;
/** Köpets mål. Numret är provets eget. */
export const kopmal = (nr: number, dealerId: string = DEALER.utanPerson): string => `dealer/${dealerId}/${nr}`;

/** Raden som bara ett kommando får skriva. Rymmer tio köp om 30, vart och ett på högst 100. */
export async function laggInTak(admin: Fragare, { leverantor = LEVERANTOR, perKop = 100, perDygn = 300, godkannare = SKAPARE } = {}): Promise<void> {
  await admin.query('INSERT INTO studio.purchase_limits (provider, per_purchase, per_day, approver_id) VALUES ($1, $2, $3, $4)', [leverantor, perKop, perDygn, godkannare]);
}

/** Ett köp av två sekunder till beställningen, med det visade priset rätt räknat. */
export function kopval(bestallningId: string, mal: string, andrat: Partial<Kopval> = {}): Kopval {
  const val = { bestallningId, leverantor: LEVERANTOR, typ: KOPT, payload: { sekunder: 2 }, mal, efter: null, person: null, kontoId: SKAPARE, nu: NU, ...andrat };
  return { ...val, visat: andrat.visat ?? planera({ leverantor: val.leverantor, typ: val.typ, recept: val.payload }).avtryck };
}

/** Ett klick på köpknappen: beställningen och köpet i samma transaktion. Numret är nyckelns, och dealern har ingen person. */
export const klickaKop = (nr: number, mal: string, andrat: Partial<Kopval> = {}) => async (tx: Tx): Promise<{ kop: Kop; jobb: Jobb; ny: boolean }> => {
  const { bestallning } = await bestall(tx, {
    nyckel: nyttId(nr), dealerId: DEALER.utanPerson, metod: 'gor-klar', recept: { version: 1 }, notering: null, person: null, skapadAv: SKAPARE, nu: NU,
  });
  return godkannKop(tx, kopval(bestallning.id, mal, andrat));
};

/** Räknar varje anrop. Utan svara tas köpet emot med ett nytt nummer. */
export function nyLeverantor(
  svara: (signal: AbortSignal) => Promise<Leverantorssvar> = async () => ({ svar: 'mottagen', uppgift: `uppgift-${randomUUID()}` }),
): { skicka: (signal: AbortSignal) => Promise<Leverantorssvar>; antal: () => number } {
  let antal = 0;
  return {
    skicka: (signal) => {
      antal += 1;
      return svara(signal);
    },
    antal: () => antal,
  };
}

/** Köpets rad som den står i databasen. */
export async function kopraden(admin: Fragare, jobbId: string): Promise<Rad | undefined> {
  return (await admin.query('SELECT * FROM studio.purchases WHERE job_id = $1', [jobbId])).rows[0];
}
