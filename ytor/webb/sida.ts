// Varje page.tsx går genom oppenSida eller skyddadSida. Båda läser huvudena, så att sidan ritas per anrop.
import type { Tx } from '@scout/grund-databas';
import { type Aktor, type AktorFor, provaSida, type Sidkrav } from '@scout/grund-konton';
import { vyerFor, type Yta } from '@scout/grund-konton/regler';
import { headers } from 'next/headers.js';
import { forbidden, redirect } from 'next/navigation.js';
import type { ReactNode } from 'react';
import { allaFragor, egenAdress, egnaFragor } from './adress.ts';
import type { Inloggad } from './app/logga-in/tillbaka.ts';
import { harKaka } from './kakor.ts';
import { app } from './miljo.ts';
import { type Oppenvag, SIDOR, type Sidrad, type Skyddadvag, type YtaFor } from './sidor.ts';
import { type Sprak, VAGHUVUD, valjSprak } from './texter/sprak.ts';

/**
 * delar är platshållarna i adressen. sok har bara sidans egna sökfrågor, och bara dem som står en gång.
 * alla har samma frågor med varje värde. Den läses bara av sidan som ska neka en dubbel fråga, som registreringens bolag.
 */
export type Sidindata = { delar: Readonly<Record<string, string>>; sok: URLSearchParams; alla: URLSearchParams; sprak: Sprak };
type Sidval = { params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export type Nextsida = (p: Sidval) => Promise<ReactNode>;

/** En sida som alla får se. Den frågar aldrig vem som tittar. */
export function oppenSida(vag: Oppenvag, rita: (p: Sidindata) => ReactNode | Promise<ReactNode>): Nextsida {
  const rad = radFor(vag);
  return async (val) => rita(await indata(rad, val, await headers()));
}

/**
 * En sida för den som är inloggad på sidans yta. las hämtar sidans data i samma ögonblicksbild som prövningen.
 * Utan inloggning går besökaren till /logga-in, utan rätt visas forbidden.tsx och efter ett fel error.tsx.
 * fore körs före kontots prövning, för en sida som ska svara 404 eller 308 också för den som är utloggad. Den vet inte vem som tittar.
 */
export function skyddadSida<V extends Skyddadvag, T = undefined>(
  vag: V,
  rita: (p: Sidindata & { aktor: AktorFor<YtaFor<V>>; data: T }) => ReactNode | Promise<ReactNode>,
  las?: (tx: Tx, aktor: AktorFor<YtaFor<V>>, p: Sidindata) => Promise<T>,
  fore?: (p: Sidindata) => Promise<void>,
): Nextsida {
  const rad = radFor(vag);
  // SIDOR är prövad mot Skydd. TypeScript kan bara inte följa raden genom V.
  const krav = rad.skydd as Sidkrav<YtaFor<V>> & { yta: YtaFor<V> };
  return async (val) => {
    const huvuden = await headers();
    const p = await indata(rad, val, huvuden);
    await fore?.(p);
    const beslut = await avgor<YtaFor<V>, T>({ ...rad, yta: krav.yta }, huvuden, (adress) =>
      provaSida<YtaFor<V>, T>(app(), krav, { huvuden, vag: adress }, las && ((tx, aktor) => las(tx, aktor, p))));
    if ('till' in beslut) redirect(beslut.till);
    if ('visa' in beslut) return rita({ ...p, ...beslut.visa });
    if (beslut.nej === 'nekad') forbidden();
    throw new Error(`Sidan ${vag} kunde inte visas.`);
  };
}

export type Beslut<A, T> = { visa: { aktor: A; data: T } } | { till: string } | { nej: 'nekad' | 'fel' };
type Sidutfall<Y extends Yta, T> = Awaited<ReturnType<typeof provaSida<Y, T>>>;

/** Beslutet utan Next, så att det går att pröva. Utan ytans kaka frågas aldrig prova, och därmed inte heller databasen. */
export async function avgor<Y extends Yta, T>(
  krav: { vag: string; sok: readonly string[]; yta: Y },
  huvuden: Headers,
  prova: (vag: string) => Promise<Sidutfall<Y, T>>,
): Promise<Beslut<AktorFor<Y>, T>> {
  const adress = huvuden.get(VAGHUVUD);
  if (adress === null) return { nej: 'fel' };
  const egen = egenAdress(krav, adress);
  if (egen === null) return { nej: 'nekad' };
  const till = `/logga-in?${new URLSearchParams({ till: egen })}`;
  if (!harKaka(huvuden, krav.yta)) return { till };
  const utfall = await prova(adress);
  if (!('nej' in utfall)) return { visa: utfall };
  return utfall.nej === 'logga_in' ? { till } : { nej: utfall.nej };
}

/** Raden bär kravet för Scout, så att valfri bara står i sidlistan. */
const ROLLVAL = SIDOR.find((rad) => rad.vag === '/logga-in/roll')!;
const KRAVEN = [ROLLVAL.skydd, { yta: 'operator' }, { yta: 'player' }] as const;
type Provsida = (krav: (typeof KRAVEN)[number], huvuden: Headers) => Promise<{ aktor: Aktor } | { nej: string }>;

/**
 * Ytorna där besökarens session gäller, till /logga-in. Bara en yta vars kaka finns frågar databasen.
 * Ett nej eller ett fel räknas som utloggad: då visas formuläret, och ingen skickas runt mellan två sidor.
 */
export async function inloggade(huvuden: Headers, prova: Provsida = provaYta): Promise<readonly Inloggad[]> {
  const svaren = await Promise.all(KRAVEN.filter(({ yta }) => harKaka(huvuden, yta)).map((krav) => prova(krav, huvuden).catch(() => null)));
  return svaren.flatMap((svar) =>
    svar && 'aktor' in svar ? [{ yta: svar.aktor.slag, vyer: svar.aktor.slag === 'scout' ? vyerFor(svar.aktor.roll) : [] }] : []);
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Adressen är alltid /logga-in: frågan i den riktiga hör inte till prövningen av kontot. */
const provaYta: Provsida = async (krav, huvuden) => provaSida(app(), krav, { huvuden, vag: '/logga-in' });

function radFor(vag: string): Sidrad {
  const rad = SIDOR.find((en) => en.vag === vag);
  if (!rad) throw new Error(`Sidan ${vag} saknas i sidor.ts.`);
  return rad;
}

async function indata({ sok: namn }: Sidrad, { params, searchParams }: Sidval, huvuden: Headers): Promise<Sidindata> {
  const sok = new URLSearchParams(Object.entries(await searchParams).flatMap(([ett, varde]) => [varde ?? []].flat().map((v) => [ett, v])));
  return { delar: Object.freeze({ ...(await params) }), sok: egnaFragor(sok, namn), alla: allaFragor(sok, namn), sprak: valjSprak(huvuden) };
}
