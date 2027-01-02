// Biblioteket utan databasen: raderna som svar till studion, och vilka namn som är upptagna. Ren kod, och ingen dörr: frågorna och
// dörrarna står i lagring.ts.
import { SakertFel } from '@scout/grund-databas';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import type { Bakgrundsvisning, UtanFiler } from '@scout/innehall-bakgrunder/format';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Bord } from '@scout/innehall-bord/format';
import type { Personkort } from '@scout/innehall-personer/format';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Bibliotek } from './format.ts';
import { EGEN_FARG } from './rader.ts';
import type { Filadress } from './ur-rad.ts';

// Raderna ----------------------------------------------------------------------------------------------------------------

export type Lagerfil = Parameters<Filadress>[0];
export type Bakgrundsrad = {
  readonly id: string; readonly namn: string; readonly visning: UtanFiler<Bakgrundsvisning>; readonly stor: Lagerfil | null; readonly telefon: Lagerfil | null;
};
/** `harTelefon` är sant också när telefonens bild är borta. */
export type Biblioteksrad = {
  readonly bakgrunder: readonly (Bakgrundsrad & { readonly saknarLicens: boolean; readonly harTelefon: boolean })[];
  readonly bord: readonly { readonly bord: Bord; readonly egenFil: boolean; readonly fil: Lagerfil | null }[];
};

type Namngiven = { readonly id: string; readonly namn: string };
export const efterNamn = (a: Namngiven, b: Namngiven): number => a.namn.localeCompare(b.namn, 'sv', { numeric: true }) || (a.id < b.id ? -1 : 1);

/** Det som syns, med bildernas adresser. Null när den stora bilden är borta eller saknar adress. */
export function medBilder({ visning, stor, telefon }: Bakgrundsrad, adress: Filadress): Bakgrundsvisning | null {
  if (visning.slag === 'farg' || visning.slag === 'studio') return visning;
  const bild = stor && adress(stor);
  return bild === null ? null : { ...visning, bild, telefonbild: telefon && adress(telefon) };
}

export const biblioteketUr = ({ bakgrunder, bord }: Biblioteksrad, adress: Filadress): Bibliotek => ({
  bakgrunder: bakgrunder.toSorted(efterNamn).map(({ harTelefon, saknarLicens, ...rad }) => {
    const visning = medBilder(rad, adress);
    const utanTelefon = harTelefon && visning !== null && 'telefonbild' in visning && visning.telefonbild === null;
    return { id: rad.id, namn: rad.namn, visning: utanTelefon ? null : visning, saknarLicens };
  }),
  bord: bord.toSorted((a, b) => efterNamn(a.bord, b.bord)).map(({ bord: ett, egenFil, fil }) => ({ bord: ett, egenFil, fil: fil && adress(fil) })),
});

// Namnen -----------------------------------------------------------------------------------------------------------------

/** Två namn är samma utan skillnad på blanksteg och på stora och små bokstäver. */
const jamfort = (namn: string): string => (renatNamn(namn) ?? namn).toLowerCase();
export const finnsNamnet = (bland: readonly { readonly namn: string | null }[], namn: string): boolean =>
  bland.some((en) => en.namn !== null && jamfort(en.namn) === jamfort(namn));

const personensNamn = (): SakertFel => new SakertFel('personens_namn', 409);

/**
 * Får scenen heta så? Nej när någon i listan heter exakt så: namnet följer med till bolagen. Står hela personens namn bland andra ord
 * byter raderingen scenens namn.
 */
export const namnhinder = (personer: readonly Personkort[], namn: string): SakertFel | null => (finnsNamnet(personer, namn) ? personensNamn() : null);

/** Orden i gemener, delade som \W i databasen: bara bokstäver, siffror och understreck är kvar. */
const orden = (text: string): readonly string[] => text.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter((ord) => ord !== '');

/**
 * Står hela namnet i texten? Samma ordgränser som studio.person_name_patterns i databasfil 074: orden i följd, vad som än skiljer
 * dem åt, och det sista med eller utan genitivens s. Ett namn på ett enda tecken söks inte.
 */
function barNamnet(text: string, namn: string): boolean {
  const [alla, sokta] = [orden(text), orden(namn)];
  if (sokta.join('').length < 2) return false;
  return alla.some((_, fran) => sokta.every((ord, nr) => {
    const det = alla[fran + nr];
    return det === ord || (nr === sokta.length - 1 && det === `${ord}s`);
  }));
}

/** Ett namn som raderingen av en person tvättar ur biblioteket: personens eget, eller namnet på en av dess dealrar. */
export type Personnamn = { readonly namn: string | null };

/**
 * Nämner någon av texterna ett namn i listan? För raderna i biblioteket, som är strängare än scenens namn: ingen i studion kan
 * ändra dem. Ett namn bland andra ord hade därför stått kvar tills personen raderas, då databasfil 074 tvättar raden. Listan är
 * personerna och deras dealrar, som i databasfilen.
 */
export const personhinder = (namnen: readonly Personnamn[], texter: readonly string[]): SakertFel | null =>
  texter.some((text) => finnsNamnet(namnen, text) || namnen.some(({ namn }) => namn !== null && barNamnet(text, namn))) ? personensNamn() : null;

/** Namnen som alltid finns att välja i de två listorna. */
export const FASTA_NAMN: Readonly<Record<'bakgrund' | 'bord', readonly { readonly namn: string }[]>> = {
  bakgrund: [...FASTA, ...RUMMEN, { namn: EGEN_FARG }], bord: BORDEN,
};
