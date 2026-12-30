// Varje page.tsx går genom skyddadSida. Den läser huvudena, så att sidan ritas per anrop.
import type { Tx } from '@scout/grund-databas';
import { type AktorFor, provaSida } from '@scout/grund-konton';
import { headers } from 'next/headers.js';
import { forbidden, redirect } from 'next/navigation.js';
import type { ReactNode } from 'react';
import { app, publikAdress } from './miljo.ts';
import { SIDOR, type Studiovag } from './sidor.ts';
import { studioadress } from './steg.ts';

type Scout = AktorFor<'scout'>;
export type Nextsida = () => Promise<ReactNode>;

/**
 * En sida för den som är inloggad hos Scout och har vyn utvecklare. las hämtar sidans data i samma ögonblicksbild som prövningen.
 * Utan inloggning går besökaren till webbens /logga-in, utan rätt visas forbidden.tsx och efter ett fel error.tsx.
 */
export function skyddadSida<T = undefined>(
  vag: Studiovag,
  rita: (p: { aktor: Scout; data: T }) => ReactNode | Promise<ReactNode>,
  las?: (tx: Tx, aktor: Scout) => Promise<T>,
): Nextsida {
  const rad = SIDOR.find((en) => en.vag === vag);
  if (!rad) throw new Error(`Sidan ${vag} saknas i sidor.ts.`);
  return async () => {
    const inkomna = await headers();
    const publik = publikAdress();
    const beslut = await avgor<T>(vag, inkomna, publik, (adress) =>
      provaSida<'scout', T>(app(), rad.skydd, { huvuden: publikaHuvuden(inkomna, publik), vag: adress }, las));
    if ('till' in beslut) redirect(beslut.till);
    if ('visa' in beslut) return rita(beslut.visa);
    if (beslut.nej === 'nekad') forbidden();
    throw new Error(`Sidan ${vag} kunde inte visas.`);
  };
}

export type Beslut<T> = { visa: { aktor: Scout; data: T } } | { till: string } | { nej: 'nekad' | 'fel' };
type Sidutfall<T> = Awaited<ReturnType<typeof provaSida<'scout', T>>>;

/**
 * Beslutet utan Next, så att det går att pröva. Utan Scouts kaka frågas aldrig prova, och därmed inte heller databasen.
 * till är en hel adress: inloggningen är webbens, och redirect() hade annars lagt till /studio.
 */
export async function avgor<T>(vag: Studiovag, huvuden: Headers, publik: string, prova: (adress: string) => Promise<Sidutfall<T>>): Promise<Beslut<T>> {
  // Bara proxyn sätter huvudet, och den kastar ett som kommer utifrån.
  const adress = huvuden.get('x-scout-vag');
  if (adress === null) return { nej: 'fel' };
  const egen = studioadress(vag);
  if (adress.split('?')[0] !== egen) return { nej: 'nekad' };
  const till = `${publik}/logga-in?${new URLSearchParams({ till: egen })}`;
  if (!harScoutkaka(huvuden)) return { till };
  const utfall = await prova(rensad(adress, SIDOR.find((en) => en.vag === vag)?.sok ?? []));
  if (!('nej' in utfall)) return { visa: utfall };
  return utfall.nej === 'logga_in' ? { till } : { nej: utfall.nej };
}

/**
 * Bara sidans egna frågor, en gång var. grund/konton nekar annars hela sidan, och då får den som har rätten veta att den saknas
 * för att ett program har lagt till en egen fråga i länken. Sidan läser själv adressen och säger till om ett val.
 */
function rensad(adress: string, sok: readonly string[]): string {
  const [vag = '', ...resten] = adress.split('?');
  const alla = new URLSearchParams(resten.join('?'));
  const kvar = new URLSearchParams(sok.flatMap((namn) => (alla.has(namn) ? [[namn, alla.get(namn)!]] : [])));
  return kvar.size > 0 ? `${vag}?${kvar}` : vag;
}

/**
 * En ny kopia som säger besökarens adress. Bakom webbens vidareskick är värden studions egen, och den nekar grund/konton.
 * Därför skyddar värdprövningen inte här. Kvar är sessionen, kakan som bara följer med till webbens adress, och
 * origin och sec-fetch-*, som aldrig skrivs om.
 */
export function publikaHuvuden(huvuden: Headers, publik: string): Headers {
  const { host, protocol } = new URL(publik);
  const nya = new Headers([...huvuden]);
  nya.set('host', host);
  nya.set('x-forwarded-host', host);
  nya.set('x-forwarded-proto', protocol.slice(0, -1));
  return nya;
}

/** Samma namn som i grund/konton/kaka.ts, och prov/sida.test.ts håller ihop dem. */
export const SCOUTKAKA = '__Host-scout';

/** Säger bara att kakan finns, aldrig att den gäller. */
const harScoutkaka = (huvuden: Headers): boolean =>
  (huvuden.get('cookie') ?? '').split(';').some((del) => del.split('=')[0]!.trim() === SCOUTKAKA);
