// Tar in ett uppackat rörelsepaket: prövar det och skriver paket/lista.json och paket/kvitto.ts.
//
//   node innehall/rorelser/ta-in.ts <mapp med uppackat paket>                                visar bara vad som skiljer
//   node innehall/rorelser/ta-in.ts <mapp med uppackat paket> --namnlista <fil> --skriv      skriver båda filerna
//
// Slutkod: 0 lika eller skrivet, 1 skiljer, 2 nekat. Utan namnlista skrivs inget.
//
// Repot är publikt och paketets id:n och filnamn kan bära personnamn. Därför visas aldrig ett fel som det är: ett oväntat fel
// ger bara steget och felets klass. Allt räknas ut i minnet innan något skrivs. Paketets mapp ändras aldrig.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arAlternativ } from './paket/delning.ts';
import { foljerTeckenregeln, namnlisttext, type Kvitto, type Lista, type Mal, type Rad } from './paket/format.ts';
import { provaPaket } from './paket/kontroll.ts';
import { lasPaket, Paketfel, type Paket } from './paket/las.ts';
import { raderUr } from './paket/rader.ts';

export const LISTFIL = join(import.meta.dirname, 'paket', 'lista.json');
export const KVITTOFIL = join(import.meta.dirname, 'paket', 'kvitto.ts');
export const STORSTA_LISTA = 1024 * 1024;

export type Val = { readonly namnlista?: string; readonly skriv?: boolean; readonly listfil?: string; readonly kvittofil?: string };
export type Svar = { readonly rader: string[]; readonly kod: 0 | 1 | 2 };

/**
 * Kvittot som det skrivs. Ett paket utan mappen styrkod ger ett kvitto utan fältet, så att paketet går att se på den egna
 * datorn. Då är typkontrollen och provet som binder riggen och listan röda, och listan går inte in i main.
 */
type Skrivet = Omit<Kvitto, 'styrkod'> & Partial<Pick<Kvitto, 'styrkod'>>;

/** Intaget nekas, och varje mening går att visa som den är. */
class Nekat extends Error {
  readonly rader: string[];
  constructor(...rader: string[]) {
    super(rader.join('\n'));
    this.rader = rader;
  }
}

const iOrdning = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sorterad = <T>(v: Readonly<Record<string, T>>): Record<string, T> =>
  Object.fromEntries(Object.entries(v).toSorted(([a], [b]) => iOrdning(a, b)));

// ---- Namnlistan ----

/** Texterna som skrivs har bara a till z. Ett namn med å, ä eller ö kan alltså bara stå där utan sina prickar. */
const utanPrickar = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '');

/**
 * Ett reguljärt uttryck per rad, utan skillnad på stora och små bokstäver, och ett till när raden ser annorlunda ut utan
 * prickar och accenter. Tomma rader och rader som börjar med # hoppas över.
 */
export function lasNamnlista(text: string): RegExp[] {
  const uttryck = text.replace(/^\uFEFF/, '').split(/\r?\n/).flatMap((hel, i) => {
    const rad = hel.trim();
    if (!rad || rad.startsWith('#')) return [];
    try {
      const former = [...new Set([rad, utanPrickar(rad)])].map((form) => new RegExp(form, 'i'));
      if (!former.some((ett) => ett.test(''))) return former;
    } catch {
      // Felet bär uttrycket, så det visas inte.
    }
    throw new Nekat(`Rad ${i + 1} i namnlistan är inget uttryck som går att använda.`);
  });
  if (!uttryck.length) throw new Nekat('Namnlistan är tom.');
  return uttryck;
}

/** \b ser inte gränsen mellan ett ord och en siffra eller _, så texten prövas också med dem utbytta mot mellanslag. */
function traffar(uttryck: readonly RegExp[], text: string): boolean {
  const former = /^[0-9a-f]{12,64}$/.test(text) ? [text] : [text, text.replace(/[\d_]+/g, ' ')];
  return uttryck.some((ett) => former.some((form) => ett.test(form)));
}

/** De fält vars nycklar kommer ur paketet. En sådan nyckel får aldrig stå i en utskrift. */
const FRIA_NYCKLAR = new Set(['poser', 'underlag', 'perKategori', 'perMapp', 'uppgivet', 'slag', 'medMottagare', 'utanMottagare']);

/** Varje sträng som ska skrivas, också nycklarna, med fältet den står i. */
function* strangar(varde: unknown, falt: string, namn = ''): Generator<readonly [falt: string, text: string]> {
  if (typeof varde === 'string') yield [falt, varde];
  if (typeof varde !== 'object' || varde === null) return;
  for (const [nyckel, under] of Object.entries(varde)) {
    if (Array.isArray(varde)) yield* strangar(under, falt);
    else if (FRIA_NYCKLAR.has(namn)) {
      yield [`${falt} (en nyckel)`, nyckel];
      yield* strangar(under, falt);
    } else {
      yield [`${falt}.${nyckel}`, nyckel];
      yield* strangar(under, `${falt}.${nyckel}`, nyckel);
    }
  }
}

/** Fälten med en sträng som inte får skrivas, vart och ett en gång. */
function faltMed(lista: Lista, kvitto: Skrivet, brister: (text: string) => boolean): string[] {
  const { rader, ...huvud } = lista;
  const alla = function* () {
    yield* strangar(huvud, 'listan');
    for (const rad of rader) yield* strangar(rad, 'listan.rader');
    yield* strangar(kvitto, 'kvittot');
  };
  return [...new Set([...alla()].flatMap(([falt, text]) => (brister(text) ? [falt] : [])))];
}

function provaStrangar(lista: Lista, kvitto: Skrivet, uttryck: readonly RegExp[] | null): void {
  // Läsaren prövar varje text för sig. Det här är nätet under: ett avtryck och paketets version får vara 64 tecken.
  const fel = faltMed(lista, kvitto, (text) => !/^[A-Za-z0-9._-]{1,64}$/.test(text));
  if (fel.length) throw new Nekat(...fel.map((falt) => `Fältet ${falt} har en text med otillåtna tecken, eller en som är för lång.`));
  const namn = uttryck ? faltMed(lista, kvitto, (text) => traffar(uttryck, text)) : [];
  if (namn.length) throw new Nekat(...namn.map((falt) => `Namnlistan träffar fältet ${falt}.`), 'Inget är skrivet.');
}

// ---- Filerna ----

/** Listan som fil: en rad per ställning och en per film. */
export function listtext({ bilderPerSekund, bild, poser, rader }: Lista): string {
  const block = (delar: readonly string[]): string => (delar.length ? `\n${delar.join(',\n')}\n` : '');
  return `{
"bilderPerSekund": ${bilderPerSekund},
"bild": ${JSON.stringify(bild)},
"poser": {${block(Object.entries(poser).map(([namn, pos]) => `${JSON.stringify(namn)}: ${JSON.stringify(pos)}`))}},
"rader": [${block(rader.map((rad) => JSON.stringify(rad)))}]
}
`;
}

export const kvittotext = (kvitto: Skrivet): string => `// Kvittot för rörelsepaketet som lista.json är gjord ur. ta-in.ts skriver det. Ändra det aldrig för hand.
import type { Kvitto } from './format.ts';

export const KVITTO: Kvitto = ${JSON.stringify(kvitto, null, 2)};
`;

/** Filens text med radslutet LF, eller null när filen inte finns. */
function lasText(fil: string): string | null {
  try {
    return readFileSync(fil, 'utf8').replaceAll('\r\n', '\n');
  } catch (fel) {
    if ((fel as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw fel;
  }
}

function tolkaJson<T>(text: string | undefined, duger: (v: Partial<T>) => boolean): T | null {
  try {
    const v = JSON.parse(text ?? 'null') as T | null;
    return v && duger(v) ? v : null;
  } catch {
    return null;
  }
}

// ---- Listan och kvittot ----

/**
 * Samma ordning varje gång, oberoende av manifestets. En delning från en annan hand än den närmast före står sist i listan, efter
 * den vanliga. Den som bara har plats och hand prövar ändå `arAlternativ`, för den vanliga kan vara parkerad eller borta.
 */
const stabil = (lista: Lista): Lista => ({
  ...lista,
  poser: sorterad(lista.poser),
  rader: lista.rader.toSorted((a, b) =>
    Number(arAlternativ(a)) - Number(arAlternativ(b)) || iOrdning(a.kategori, b.kategori) || iOrdning(a.fran, b.fran) || iOrdning(a.till, b.till) || iOrdning(a.avtryck, b.avtryck)),
});

function antalPer(rader: readonly Rad[], falt: 'kategori' | 'mapp'): Record<string, number> {
  const antal = new Map<string, number>();
  for (const rad of rader) antal.set(rad[falt], (antal.get(rad[falt]) ?? 0) + 1);
  return sorterad(Object.fromEntries(antal));
}

function kvittoUr(paket: Paket, lista: Lista, prov: Pick<Kvitto, 'kodning' | 'farg'>, bordet: Kvitto['bordet'], namnlista: boolean): Skrivet {
  const visade = new Set(paket.filmer.flatMap((film) => film.bilder));
  return {
    paket: paket.avtryck,
    schema: paket.schema,
    version: paket.version,
    underlag: sorterad(paket.underlag),
    basdocka: paket.basdocka,
    ...(paket.styrkod ? { styrkod: paket.styrkod } : {}),
    ...(paket.gamesCommit === undefined ? {} : { gamesCommit: paket.gamesCommit }),
    ...(paket.scenCm === undefined ? {} : { scenCm: paket.scenCm }),
    ...(paket.hallningsversion === undefined ? {} : { hallningsversion: paket.hallningsversion }),
    bilderPerSekund: paket.bilderPerSekund,
    bild: { bredd: paket.bild.bredd, hojd: paket.bild.hojd },
    kodning: prov.kodning,
    farg: prov.farg,
    filmer: lista.rader.length,
    perKategori: antalPer(lista.rader, 'kategori'),
    perMapp: antalPer(lista.rader, 'mapp'),
    otolkade: lista.rader.filter((rad) => rad.handling === undefined).length,
    uppgivet: sorterad(paket.antal),
    uppgivetOtolkat: { antal: Object.keys(paket.antalOtolkat).length, slag: sorterad(paket.antalOtolkat) },
    spar: {
      poster: paket.poster.raknat,
      utanFilm: [...paket.spar.keys()].filter((bild) => !visade.has(bild)).length,
      medMottagare: sorterad(paket.falt.medMottagare),
      utanMottagare: sorterad(paket.falt.utanMottagare),
    },
    bordet,
    namnlista,
  };
}

// ---- Skillnaden mot repots lista ----

const maltext = ({ plats, hand, kort, riktning, franHand }: Mal = {}): string =>
  [plats && `P${plats}`, hand && `H${hand}`, kort && `C${kort}`, riktning && ` ${riktning}`, franHand && ` ur hand ${franHand}`].filter(Boolean).join('').trim();

const ankartext = ({ poser }: Lista, namn: string): string => {
  const pos = poser[namn];
  return pos ? `${pos.ankare} ${maltext(pos.mal)}`.trim() : 'en okänd ställning';
};

const samla = (par: readonly (readonly [string, string])[]): Map<string, string> => {
  const svar = new Map<string, string>();
  for (const [nyckel, varde] of par) svar.set(nyckel, (svar.get(nyckel) ?? '') + varde);
  return svar;
};

/** Varje väg, alltså handling, mål och ställningar, med det som listan säger om dess filmer. En otolkad film står för sig själv. */
const vagar = (lista: Lista): Map<string, string> =>
  samla(lista.rader.map((rad) => {
    const vad = rad.handling ? `${rad.handling} ${maltext(rad.mal)}`.trim() : `utan handling, filmen ${rad.avtryck.slice(0, 12)} i ${rad.kategori}`;
    return [`${vad}, från ${ankartext(lista, rad.fran)} till ${ankartext(lista, rad.till)}`, JSON.stringify(rad)];
  }));

const ankarversioner = (lista: Lista): Map<string, string> =>
  samla(Object.entries(lista.poser).map(([namn, { version }]) => [ankartext(lista, namn), version]));

function jamfor(rubrik: string, har: ReadonlyMap<string, string>, nu: ReadonlyMap<string, string>): string[] {
  const nya = [...nu.keys()].filter((namn) => !har.has(namn));
  const borta = [...har.keys()].filter((namn) => !nu.has(namn));
  const andrade = [...nu].flatMap(([namn, varde]) => (har.has(namn) && har.get(namn) !== varde ? [namn] : []));
  if (!nya.length && !borta.length && !andrade.length) return [];
  return [
    `${rubrik}: tillkomna ${nya.length}, borttagna ${borta.length}, ändrade ${andrade.length}.`,
    ...nya.map((namn) => `  Tillkommen: ${namn}`),
    ...borta.map((namn) => `  Borttagen: ${namn}`),
    ...andrade.map((namn) => `  Ändrad: ${namn}`),
  ];
}

const TOM: Lista = { bilderPerSekund: 0, bild: { bredd: 0, hojd: 0 }, poser: {}, rader: [] };

function skillnader(lista: Lista, kvitto: Skrivet, gammalLista: Lista | null, gammaltKvitto: Skrivet | null): string[] {
  const har = gammalLista ?? TOM;
  // Också det gamla kvittots fält: ett valfritt fält som har fallit bort är en skillnad.
  const alla = [...new Set([...Object.keys(kvitto), ...Object.keys(gammaltKvitto ?? {})])] as (keyof Skrivet)[];
  const falt = alla.filter((namn) => JSON.stringify(gammaltKvitto?.[namn]) !== JSON.stringify(kvitto[namn]));
  const { kort, utanfor, storstaMm, kamerafalt } = kvitto.bordet;
  const svar = [
    ...(gammalLista ? [] : ['Repot har ingen lista som går att läsa.']),
    ...jamfor('Vägar', vagar(har), vagar(lista)),
    ...jamfor('Ankarversioner', ankarversioner(har), ankarversioner(lista)),
    ...(falt.length ? [`Kvittot skiljer i: ${falt.join(', ')}.`] : []),
  ];
  if (!svar.length) svar.push('Filerna är skrivna på ett annat sätt, men säger samma sak.');
  if (!kvitto.styrkod) svar.push('Paketet har ingen mapp styrkod. Kvittot får inget fält styrkod, och provet som binder riggen och listan blir rött.');
  if (utanfor || kamerafalt.length) {
    svar.push(`Paketet och bordet är inte överens: ${utanfor} av ${kort} kort ligger fel, som mest ${storstaMm} mm, och ${kamerafalt.length} av kamerans fält skiljer.`);
  }
  return svar;
}

// ---- Kommandot ----

/** Kategorin och ställningarna visas bara när de följer teckenregeln och namnlistan inte träffar dem. */
function feltext({ message, film }: Paketfel, uttryck: readonly RegExp[]): string {
  if (!film) return message;
  const visas = [film.kategori, film.fran, film.till].every((text) => foljerTeckenregeln(text) && !traffar(uttryck, text));
  return visas ? `${message} Den hör till ${film.kategori} och går från ${film.fran} till ${film.till}.` : message;
}

/** Prövar paketet och jämför med repots filer. Kastar aldrig: ett fel blir slutkod 2 och meningar som går att visa. */
export async function taIn(mapp: string, { namnlista, skriv = false, listfil = LISTFIL, kvittofil = KVITTOFIL }: Val = {}): Promise<Svar> {
  if (skriv && namnlista === undefined) {
    return { rader: ['Inget är skrivet: --skriv kräver --namnlista <fil utanför Git>, så att inget namn kommer in i repot.'], kod: 2 };
  }
  let steg = 'att läsa namnlistan';
  let uttryck: RegExp[] | null = null;
  try {
    if (namnlista !== undefined) {
      const text = namnlisttext(readFileSync(namnlista));
      if (text === null) throw new Nekat('Namnlistan är inte hel text i UTF-8. Spara om den som UTF-8.');
      uttryck = lasNamnlista(text);
    }
    steg = 'att läsa paketet';
    const paket = await lasPaket(mapp);
    steg = 'att pröva paketet';
    const prov = await provaPaket(paket);
    steg = 'att räkna fram listan';
    const svar = raderUr(paket);
    const lista = stabil(svar.lista);
    const kvitto = kvittoUr(paket, lista, prov, svar.bordet, uttryck !== null);
    steg = 'att pröva texterna';
    provaStrangar(lista, kvitto, uttryck);
    const nyLista = listtext(lista);
    if (Buffer.byteLength(nyLista) > STORSTA_LISTA) throw new Nekat('Listan blir större än 1 MB.');

    steg = 'att jämföra med repots lista';
    const [gammalLista, gammaltKvitto] = [lasText(listfil), lasText(kvittofil)];
    const forra = tolkaJson<Skrivet>(/KVITTO: Kvitto = (\{[^]*\});\s*$/.exec(gammaltKvitto ?? '')?.[1], () => true);
    // Utan namnlista går det inte att säga något om den, så då jämförs allt utom det fältet.
    const jamfort = uttryck || !forra ? kvitto : { ...kvitto, namnlista: forra.namnlista };
    if (nyLista === gammalLista && kvittotext(jamfort) === gammaltKvitto) return { rader: ['Inget skiljer.'], kod: 0 };
    const gammal = tolkaJson<Lista>(gammalLista ?? undefined, (v) => Array.isArray(v.rader) && typeof v.poser === 'object');
    const rader = skillnader(lista, jamfort, gammal, forra);
    if (!skriv) return { rader: [...rader, 'Kör igen med --namnlista och --skriv för att skriva om listan och kvittot.'], kod: 1 };

    steg = 'att skriva listan och kvittot';
    writeFileSync(listfil, nyLista);
    writeFileSync(kvittofil, kvittotext(kvitto));
    rader.push('Listan och kvittot är omskrivna.');
    return { rader, kod: 0 };
  } catch (fel) {
    if (fel instanceof Nekat) return { rader: fel.rader, kod: 2 };
    if (fel instanceof Paketfel) return { rader: [feltext(fel, uttryck ?? [])], kod: 2 };
    return { rader: [`Det gick inte ${steg} (${fel instanceof Error ? fel.constructor.name : 'okänt fel'}).`], kod: 2 };
  }
}

/** Kommandots ord, eller null när de inte går att förstå. */
export function lasOrd(ord: readonly string[]): { mapp: string; val: Val } | null {
  const mappar: string[] = [];
  let skriv = false;
  let namnlista: string | undefined;
  for (let i = 0; i < ord.length; i++) {
    const ett = ord[i]!;
    if (ett === '--skriv') skriv = true;
    else if (ett === '--namnlista') {
      namnlista = ord[++i];
      if (!namnlista || namnlista.startsWith('-')) return null;
    } else if (ett.startsWith('-')) return null;
    else mappar.push(ett);
  }
  const [mapp] = mappar;
  return mapp && mappar.length === 1 ? { mapp, val: { skriv, ...(namnlista ? { namnlista } : {}) } } : null;
}

if (import.meta.main) {
  const ord = lasOrd(process.argv.slice(2));
  const { rader, kod }: Svar = ord
    ? await taIn(ord.mapp, ord.val)
    : { rader: ['Skriv var paketet är uppackat: node innehall/rorelser/ta-in.ts <mapp> [--namnlista <fil utanför Git> [--skriv]]'], kod: 2 };
  (kod === 2 ? console.error : console.log)(rader.join('\n'));
  process.exitCode = kod;
}
