// Gör databasens rader till scener och till bolagets val. Ren kod utan SQL: frågorna står i lagring.ts.
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord, Tillbehor } from '@scout/innehall-bord/format';
import type { Uppgift } from '@scout/innehall-rorelsescheman/format';
import { arStamning } from '@scout/innehall-rorelsescheman/kontroll';
import type {
  Bakgrundsval, Bolagsval, Bordsscen, Bordsval, Dealerscen, Dealerslag, Dealerval, Dockunderlag, Placering, Rattighet, Scenrorelse, Scenunderlag,
  Scenpost, Scenutkast, Scenval, Sparadscen, Spelscen,
} from './format.ts';
import { provaBordsscen, provaSpelscen, provaUtkast } from './kontroll.ts';
import { ritat } from './rader.ts';

type Fil = { readonly store: 'repo' | 'blob' | 'public'; readonly path: string };

/** Adressen till en fil, eller null när den inte får visas. */
export type Filadress = (fil: Fil) => string | null;

/** Bakgrundens tal och färg som de står i databasen. Det som inte hör till slaget är null. */
type Bakgrundsrad = {
  readonly slag: Bakgrundsvisning['slag'];
  readonly farg: string | null;
  readonly horisont: number | null;
  readonly ljusstyrka: number | null;
  readonly oskarpa: number | null;
  readonly ljus: unknown;
  readonly vridning: number | null;
  readonly speglad: boolean | null;
};

/** En låst scenversion. `filer` är null när ingen av filerna får visas. */
export type Scenrad = {
  readonly scene_id: string;
  readonly version: number;
  readonly slag: Dealerslag;
  /** Dockans eller filmdealerns. */
  readonly dealer_id: string | null;
  readonly dealer_version: number | null;
  readonly placement: Readonly<Record<string, unknown>>;
  readonly bord: Bord;
  readonly bakgrund: Bakgrundsrad;
  readonly sko: Tillbehor | null;
  readonly slask: Tillbehor | null;
  readonly stol: Tillbehor | null;
  readonly filer: { readonly [del in 'dealer_desktop' | 'background' | 'background_mobile' | 'still']?: Fil } | null;
};

/** En rad i schemat. `fil` är null när rörelsen inte är bakad för dockan eller filen är borta. */
type Rorelserad = Omit<Scenrorelse, 'fil'> & { readonly fil: Fil | null };

/** Scenen som spelaren ritar den. Bakgrunden, bordet och deras filer kan vara bolagets val. `rorelser` är null utan docka. */
export type Spelrad = Omit<Scenrad, 'filer'> & {
  readonly filer: (NonNullable<Scenrad['filer']> & { readonly [del in 'dealer_mobile' | 'table']?: Fil }) | null;
  readonly rorelser: readonly Rorelserad[] | null;
};

/** En scen i en lista. */
export type Listrad = {
  readonly scene_id: string;
  readonly version: number;
  readonly namn: string;
  readonly slag: Dealerslag;
  readonly rattighet: Rattighet;
  readonly stillbild: Fil | null;
};

/** En scen som bolaget har fått. */
export type Valrad = Scenrad & {
  readonly namn: string;
  readonly dealernamn: string | null;
  /** Dealern har status ready. Alltid sant för en stillbild, som inte har någon dealer. */
  readonly dealer_klar: boolean;
  readonly rattighet: Rattighet;
  readonly bakgrund_id: string;
  readonly bakgrundsnamn: string;
};

/** Delarna som har en egen fil, med vyns namn och med ordet i en brist. `valt_bord` är 3D-filen till bordet som bolaget valde. */
const DELAR = {
  dealer_desktop: 'dockan',
  dealer_mobile: 'dockan för telefon',
  background: 'bakgrunden',
  background_mobile: 'telefonens bakgrund',
  table: 'bordet',
  shoe: 'skon',
  discard: 'slasken',
  chair: 'stolen',
  still: 'stillbilden',
  valt_bord: 'det valda bordet',
} as const;

/**
 * Raden bakom frågan om en låst scen får läggas ut. `borta` är delarna som raderna pekar på men som vyn inte visar. En docka
 * har alltid båda sina filer där: webben ser inte om raden saknar en. `privata` är de som vyn visar men som inte ligger i det
 * publika lagret.
 */
export type Underlagsrad = Scenrad & {
  readonly rattighet: Rattighet;
  readonly har_stol: boolean;
  readonly vald_form: string | null;
  readonly borta: readonly (keyof typeof DELAR)[];
  readonly privata: readonly (keyof typeof DELAR)[];
  readonly docka: Omit<Dockunderlag, 'uppgifter'> | null;
  readonly nyare: number | null;
};

/** Slaget avgör vilka fält som följer med. En bild eller ett tal som saknas nekas sedan av kontrollen. */
function visningUr(rad: Bakgrundsrad, bild: string | null, telefonbild: string | null): unknown {
  const { slag, farg, horisont, ljusstyrka, oskarpa, ljus, vridning, speglad } = rad;
  if (slag === 'farg') return { slag, farg };
  if (slag === 'studio') return { slag };
  const platt = { slag, bild, telefonbild, horisont, ljusstyrka, oskarpa, ljus };
  return slag === 'platt' ? platt : { ...platt, vridning, speglad };
}

/** Scenen med det som finns i raden, också när något saknas. */
function utkastUr(rad: Scenrad, adress: Filadress) {
  const adressTill = (fil: Fil | undefined): string | null => (fil ? adress(fil) : null);
  const { slag, dealer_id, dealer_version: version, filer } = rad;
  // Bara de här tre nycklarna får följa med ut ur placement.
  const { mattversion, platsversion, riggversion }: { readonly [nyckel in keyof Placering]?: unknown } = rad.placement;
  const dealer = {
    docka: { slag, docka: dealer_id, version, riggversion, fil: adressTill(filer?.dealer_desktop) },
    film: { slag, filmdealer: dealer_id, version },
    stillbild: { slag },
  }[slag];
  return {
    sceneId: rad.scene_id,
    version: rad.version,
    dealer,
    bord: rad.bord,
    mattversion,
    platsversion,
    bakgrund: visningUr(rad.bakgrund, adressTill(filer?.background), adressTill(filer?.background_mobile)),
    sko: ritat(rad.sko),
    slask: ritat(rad.slask),
    stol: rad.stol,
    stillbild: adressTill(filer?.still),
  };
}

/** Scenen som spelaren får den, eller null när den inte går att visa. */
export function scenUr(rad: Scenrad, adress: Filadress): Bordsscen | null {
  const scen: unknown = utkastUr(rad, adress);
  return provaBordsscen(scen).length === 0 ? (scen as Bordsscen) : null;
}

/** Ger varje värde ett litet nummer, samma nummer för samma värde. */
function numrera(): (varde: string) => string {
  const nummer = new Map<string, string>();
  return (varde) => {
    const nr = nummer.get(varde) ?? String(nummer.size + 1);
    nummer.set(varde, nr);
    return nr;
  };
}

/**
 * Raderna som går att spela, i samma ordning. En rad utan fil, eller vars fil inte når spelaren, lämnas ute. Det som bara ska gå
 * att jämföra blir nummer inom scenen: ankarets version, som är räknad ur rörelsens innehåll, och slutordet, som utvecklaren
 * skriver fritt. En stämning utanför spelets lista är också fri text, och den styr inget. Den blir null.
 */
function rorelserUr(rader: readonly Rorelserad[], adress: Filadress): readonly Scenrorelse[] {
  const [ankarnummer, ordnummer] = [numrera(), numrera()];
  const ankaret = ({ namn, version }: Rorelserad['fran']): Scenrorelse['fran'] => ({ namn, version: ankarnummer(JSON.stringify([namn, version])) });
  return rader.flatMap((rad): Scenrorelse[] => {
    const fil = rad.fil && adress(rad.fil);
    if (fil === null) return [];
    const { slutord, stamning } = rad;
    return [{
      ...rad, fran: ankaret(rad.fran), till: ankaret(rad.till), slutord: slutord === null ? null : ordnummer(slutord),
      stamning: arStamning(stamning) ? stamning : null, fil,
    }];
  });
}

/** Scenen med filerna och rörelserna, eller null när scenen inte går att visa. */
export function spelscenUr(rad: Spelrad, adress: Filadress): Spelscen | null {
  const scen = scenUr(rad, adress);
  if (!scen) return null;
  const { table, dealer_mobile } = rad.filer ?? {};
  const spelscen: Spelscen = {
    ...scen,
    filer: { bord: table ? adress(table) : null, dockaTelefon: dealer_mobile ? adress(dealer_mobile) : null },
    rorelser: rorelserUr(rad.rorelser ?? [], adress),
  };
  return provaSpelscen(spelscen).length === 0 ? spelscen : null;
}

/** Bara det publika lagret når spelaren. Värden spelar ingen roll här: adressen prövas, den visas aldrig. */
const publikt: Filadress = ({ store, path }) => (store === 'public' ? `/${path}` : null);

/** Delarnas ord, alltid i samma ordning. */
const orden = (delar: readonly (keyof typeof DELAR)[]): readonly string[] =>
  (Object.keys(DELAR) as (keyof typeof DELAR)[]).filter((del) => delar.includes(del)).map((del) => DELAR[del]);

/**
 * En stol vars fil saknar tillbehör hade försvunnit tyst för spelaren. Här blir den en brist. `uppgifter` är det som varje docka
 * ska kunna.
 */
export function underlagUr(rad: Underlagsrad, uppgifter: readonly Uppgift[]): Scenunderlag {
  const utkast = utkastUr(rad, publikt);
  return {
    sceneId: rad.scene_id,
    version: rad.version,
    slag: rad.slag,
    rattighet: rad.rattighet,
    bordsform: rad.bord.form,
    valtBordsform: rad.vald_form,
    scen: rad.har_stol && rad.stol === null ? { ...utkast, stol: undefined } : utkast,
    raderade: orden(rad.borta),
    privata: orden(rad.privata),
    docka: rad.docka && { ...rad.docka, uppgifter },
    nyare: rad.nyare,
  };
}

/** Listan i namnens ordning, så att Scen 2 står före Scen 10. */
export function scenvalUr(rader: readonly Listrad[], adress: Filadress): readonly Scenval[] {
  return rader
    .map(({ scene_id, version, namn, slag, rattighet, stillbild }): Scenval => ({
      sceneId: scene_id,
      version,
      namn,
      slag,
      stillbild: stillbild && adress(stillbild),
      rattighet,
    }))
    .toSorted((a, b) => a.namn.localeCompare(b.namn, 'sv', { numeric: true }) || (a.sceneId < b.sceneId ? -1 : 1));
}

/**
 * Bolagets val. Raderna har scenen som bolaget fick senast först, och den första scenen med en dealer, en bakgrund eller ett
 * bord gäller. En scen som inte går att visa ger inga val. En scen som är spärrad, eller vars dealer inte är klar, ger bakgrund
 * och bord men ingen dealer.
 *
 * Bilden väljs för sig: den första som finns. Stillbilden visar hela scenen med dealern, så en sådan scens bild tas aldrig.
 */
export function bolagsvalUr(rader: readonly Valrad[], adress: Filadress): Bolagsval {
  const dealers = new Map<string, Dealerval>();
  const bakgrunder = new Map<string, Bakgrundsval>();
  const bord = new Map<string, Bordsval>();
  for (const rad of rader) {
    const scen = scenUr(rad, adress);
    if (!scen) continue;
    const { sceneId, version, bakgrund: visning, stillbild: bild } = scen;
    const { slag, rattighet, bakgrund_id: bakgrund } = rad;
    // Samma bakgrund är lika i alla scener och behåller sin första plats i listan.
    const egen = 'bild' in visning ? (visning.telefonbild ?? visning.bild) : null;
    bakgrunder.set(bakgrund, { id: bakgrund, namn: rad.bakgrundsnamn, bild: egen, visning });
    const utanDealer = rattighet === 'blocked' || !rad.dealer_klar;
    bord.set(scen.bord.id, { bild: bord.get(scen.bord.id)?.bild ?? (utanDealer ? null : bild), bord: scen.bord });
    if (utanDealer) continue;
    const id = rad.dealer_id ?? sceneId;
    const scenen: Dealerscen = { sceneId, version, form: scen.bord.form, forval: { bakgrund, bord: scen.bord.id } };
    const forst = dealers.get(id) ?? {
      id,
      namn: rad.dealernamn ?? rad.namn,
      slag,
      bild,
      rattighet,
      ...scenen,
      scener: [],
      perScen: [],
    };
    dealers.set(id, { ...forst, bild: forst.bild ?? bild, scener: [...forst.scener, sceneId], perScen: [...forst.perScen, scenen] });
  }
  return { dealers: [...dealers.values()], bakgrunder: [...bakgrunder.values()], bord: [...bord.values()] };
}

// Studions utkast ------------------------------------------------------------------------------------------------------

/**
 * Scenen som studion sparar den. `namn` är det som chefen och bolagen ser. `draft` är tomt eller ett utkast, kanske med `utlagt`,
 * utkastet som senast lades ut, och `namn`, ett nytt namn som väntar på att scenen läggs ut.
 */
export type Utkastrad = { readonly id: string; readonly namn: string; readonly draft: Readonly<Record<string, unknown>>; readonly revision: number };
export type Postrad = Utkastrad & Pick<Scenpost, 'undanlagd' | 'sparad' | 'last'> & { readonly tilldelad: boolean };

/** Ett utkast med fel form är inget utkast: steg 4 kan inte öppna det. */
const somUtkast = (v: unknown): Scenutkast | null => (provaUtkast(v).length === 0 ? (v as Scenutkast) : null);

export const sammaUtkast = (ett: Scenutkast | null, annat: Scenutkast | null): boolean =>
  ett !== null && annat !== null && (Object.keys(ett) as (keyof Scenutkast)[]).every((val) => ett[val] === annat[val]);

export function sparadUr({ id, namn, draft, revision }: Utkastrad): Sparadscen {
  const { utlagt: _, namn: nytt, ...utkast } = draft;
  return { id, namn: typeof nytt === 'string' ? nytt : namn, utkast: somUtkast(utkast), revision };
}

/** Ett namn som väntar är en ändring. En scen som låstes utanför studion har inget utkast som skiljer sig, tills någon sparar ett. */
export function scenpostUr(rad: Postrad): Scenpost {
  const { undanlagd, sparad, last, tilldelad, draft } = rad;
  const scen = sparadUr(rad);
  const ororda = scen.namn === rad.namn && (scen.utkast === null || sammaUtkast(scen.utkast, somUtkast(draft.utlagt)));
  return { ...scen, lage: last === null || !tilldelad ? 'utkast' : ororda ? 'utlagd' : 'andrad', undanlagd, sparad, last };
}
