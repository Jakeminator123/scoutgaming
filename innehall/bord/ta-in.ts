// Tar in bordets tal och kortens lägen ur en kopia av games och visar vad som skiljer sig från våra.
//
//   node innehall/bord/ta-in.ts <mapp med games>            visar bara
//   node innehall/bord/ta-in.ts <mapp med games> --skriv    skriver också om lägena i platser.ts
//
// Måtten i matt.ts skrivs aldrig om här. Ett ändrat mått förs in för hand, och då höjs versionen. Mappen med games ändras
// inte: koden körs i en tillfällig kopia. Det som games har mätt på dealerna läses aldrig.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sokDeladeHander, type Handrad } from './delade-hander.ts';
import type { HandNr, Plats } from './format.ts';
import { MATT } from './matt.ts';
import type { Rad } from './platser.ts';

export const PLATSFIL = join(import.meta.dirname, 'platser.ts');
const KOPIERAS = ['spel', 'rorelser', 'gemensamt', 'produktion/dealerkamera.ts', 'package.json'];
const RADLANGD = 7;
const DEALERNS_KORT = 12;

type Tre = [number, number, number];
type Kallkort = { c: Tre; l: Tre };
/** Det som läsaren skriver ut ur games. */
type Kalla = {
  CARD: { width: number; height: number; thickness: number; corner: number };
  MARKEN: { radie: number; hojd: number };
  /** `bakatM` är hur långt kameran är flyttad bakåt. Formatet har inget sådant mått, så ett värde syns som en skillnad. */
  kamera: {
    focalPx: number; pitch: number; roll: number; height: number; centre: object; film: { width: number; height: number };
    bakatM?: number;
  };
  bord: {
    felt: { centre: Tre; radius: number; edgeZ: number; frontZ: number; depth: number; widthAtEdge: number };
    rail: { width: number; above: number; below: number };
    shelf: { left: number; back: number };
    shoe: {
      foot: { byDealer: Tre; towardPlayers: Tre; back: Tre };
      length: number; width: number; backHeight: number; frontHeight: number; plateLean: number;
      windowLift: number; bedLean: number; deckLength: number; frontCorners: Tre[];
    };
    clearPiece: { corners: Tre[]; middle: Tre };
    box: { foot: Tre[]; width: number; depth: number; height: number; wall: number; pile: number };
    cutCard: { middle: Tre; size: [number, number] };
    betMarks: Tre[];
    insurance: Tre[];
  };
  friRadie: number;
  forsakring: number;
  golv: { feltOverFloor: number; giveOrTake: number };
  version: string;
  hander: { plats: number; h1: Kallkort[]; h2: Kallkort[] }[];
  dealern: Kallkort[];
};
type Lagen = { version: string; hander: Record<string, Rad>; dealern: Rad };

// Körs i den tillfälliga kopian. Bara de namngivna fälten läses. Kameran tas ur filen som games visar scenen med, eftersom
// den kan skilja sig från kameran i LIVE.
const LASARE = `
import { dealerkamera } from './produktion/dealerkamera.ts';
import { CARD, MARKEN } from './rorelser/rigg/standarden/space.ts';
import { LIVE } from './rorelser/rigg/standarden/table-live.ts';
import { givar } from './spel/blackjack/bas.ts';
import { egna } from './spel/blackjack/level-2.ts';
import { placeringsversion } from './spel/blackjack/placering.ts';
const kort = ({ c, l }) => ({ c, l });
const { felt, rail, shelf, shoe, clearPiece, box, cutCard, betMarks, insurance } = LIVE;
const sista = egna.at(-1);
process.stdout.write(JSON.stringify({
  CARD, MARKEN, kamera: dealerkamera,
  bord: { felt, rail, shelf, shoe, clearPiece, box, cutCard, betMarks, insurance },
  friRadie: LIVE.cardRule.ringClear,
  forsakring: LIVE.insuranceLine.radius,
  golv: { feltOverFloor: LIVE.floor.feltOverFloor, giveOrTake: LIVE.floor.giveOrTake },
  version: placeringsversion,
  hander: givar.map(({ plan }) => ({ plats: plan.plats, h1: plan.layout.h1.map(kort), h2: plan.layout.h2.map(kort) })),
  dealern: [...sista.tidigare, sista.kort].map(kort),
}));
`;

/** Något är fel med källan, och felet är en mening som går att visa som den är. */
class Kallfel extends Error {}

function lasKalla(mapp: string): Kalla {
  for (const namn of KOPIERAS) {
    if (!existsSync(join(mapp, namn))) throw new Kallfel(`Mappen är inte games: ${namn} saknas i den.`);
  }
  const kopia = realpathSync.native(mkdtempSync(join(tmpdir(), 'ta-in-')));
  try {
    for (const namn of KOPIERAS) cpSync(join(mapp, namn), join(kopia, namn), { recursive: true });
    writeFileSync(join(kopia, 'las-ut.mjs'), LASARE);
    // Koden där får bara läsa kopian: inte skriva, läsa något annat på datorn eller starta program. Miljön är tom så långt det
    // går. Windows lägger själv till användarnamn och sökvägar, och nätet spärras inte.
    const env = process.env['SystemRoot'] ? { SystemRoot: process.env['SystemRoot'] } : {};
    const svar = execFileSync(process.execPath, ['--permission', `--allow-fs-read=${kopia}`, 'las-ut.mjs'], {
      cwd: kopia, env, encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(svar) as Kalla;
  } finally {
    rmSync(kopia, { recursive: true, force: true });
  }
}

const rund = (tal: number, delar = 1e4): number => Math.round(tal * delar) / delar + 0;
const grader = (radianer: number): number => (radianer * 180) / Math.PI;

/** Talen ur games i samma form som MATT, utan version och form. */
function mattUr({ CARD, MARKEN, kamera, bord, friRadie, forsakring, golv }: Kalla): object {
  const { felt, rail, shelf, shoe, clearPiece, box, cutCard } = bord;
  return {
    kamera: {
      brannvidd: kamera.focalPx, lutning: grader(kamera.pitch), roll: grader(kamera.roll), hojd: kamera.height,
      mitt: kamera.centre, bild: { bredd: kamera.film.width, hojd: kamera.film.height },
      ...(kamera.bakatM ? { bakat: kamera.bakatM } : {}),
    },
    kort: { bredd: CARD.width, hojd: CARD.height, tjocklek: CARD.thickness, horn: CARD.corner },
    marker: MARKEN,
    filt: {
      mitt: felt.centre, radie: felt.radius, bakkant: felt.edgeZ, framkant: felt.frontZ, djup: felt.depth,
      bredd: felt.widthAtEdge,
    },
    sarg: { bredd: rail.width, over: rail.above, under: rail.below },
    hylla: { kant: shelf.left, djup: shelf.back },
    sko: {
      fot: { motDealern: shoe.foot.byDealer, motSpelarna: shoe.foot.towardPlayers, bak: shoe.foot.back },
      langd: shoe.length, bredd: shoe.width, hojdBak: shoe.backHeight, hojdFram: shoe.frontHeight,
      framlutning: grader(shoe.plateLean), mynningshojd: shoe.windowLift, baddlutning: grader(shoe.bedLean),
      leklangd: shoe.deckLength, framsida: shoe.frontCorners,
    },
    glidplatta: { horn: clearPiece.corners, mitt: clearPiece.middle },
    slask: { fot: box.foot, bredd: box.width, djup: box.depth, hojd: box.height, vagg: box.wall, korthog: box.pile },
    skarkort: { mitt: cutCard.middle, bredd: cutCard.size[0], djup: cutCard.size[1] },
    ringar: { friRadie, mitt: bord.betMarks },
    forsakring: { radie: forsakring, platser: bord.insurance },
    golv: { underFilten: golv.feltOverFloor, osakerhet: golv.giveOrTake },
  };
}

/** Alla tal i ett träd med sin väg dit, till exempel `sko.fot.bak.0`. */
function talen(varde: unknown, vag = ''): [string, unknown][] {
  if (typeof varde !== 'object' || varde === null) return [[vag, varde]];
  return Object.entries(varde).flatMap(([namn, v]) => talen(v, vag ? `${vag}.${namn}` : namn));
}

function mattskillnader(kalla: Kalla): string[] {
  const { version: _v, form: _f, ...vara } = MATT;
  const har = new Map(talen(vara));
  const dar = new Map(talen(mattUr(kalla)));
  return [...new Set([...har.keys(), ...dar.keys()])].flatMap((vag) => {
    const [a, b] = [har.get(vag), dar.get(vag)];
    const lika = typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a === b;
    return lika ? [] : [`Måttet ${vag} är ${a ?? 'borta'} här och ${typeof b === 'number' ? rund(b, 1e6) : (b ?? 'borta')} i games.`];
  });
}

/** En rad ur games. Ska den ha fler kort än games har fortsätter den med samma steg. */
function radUr(kort: readonly Kallkort[], antal: number): Rad {
  if (kort.length !== RADLANGD) throw new Kallfel(`En rad i games har ${kort.length} kort. Den ska ha ${RADLANGD}.`);
  const mitt = kort.map(({ c }): readonly [number, number] => [rund(c[0]), rund(c[2])]);
  const [[x0, z0], [x, z]] = [mitt.at(-2)!, mitt.at(-1)!];
  for (let i = 1; mitt.length < antal; i++) mitt.push([rund(x + i * (x - x0)), rund(z + i * (z - z0))]);
  const { l } = kort[0]!;
  return { vridning: rund(grader(Math.atan2(l[0], l[2])), 10), skala: 1, mitt };
}

function lagenUr(kalla: Kalla): Lagen {
  const platser = kalla.hander.map((h) => h.plats).toSorted((a, b) => a - b).join();
  if (platser !== '1,2,3,4,5,6,7') throw new Kallfel(`Games har platserna ${platser}. Det ska vara 1 till 7.`);
  // Den enda texten som följer med hit. Den kan bära ett namn eller kod, så felet visar den inte heller.
  if (!/^giv-\d{1,4}$/.test(kalla.version)) throw new Kallfel('Versionen i games ska heta giv- och ett nummer.');
  const fasta = kalla.hander.flatMap(({ plats, h1, h2 }) =>
    [h1, h2].map((kort, i): Handrad => ({ plats: plats as Plats, hand: (i + 1) as HandNr, rad: radUr(kort, RADLANGD) })));
  const dealern = radUr(kalla.dealern, DEALERNS_KORT);
  const alla = [...fasta, ...sokDeladeHander(MATT, fasta, dealern)].toSorted((a, b) => a.plats - b.plats || a.hand - b.hand);
  const hander = Object.fromEntries(alla.map(({ plats, hand, rad }) => [`P${plats}H${hand}`, rad]));
  return { version: `${kalla.version}-${avtryck(hander, dealern)}`, hander, dealern };
}

/** Ett kort avtryck av lägena, så att versionen alltid ändras när ett läge gör det. */
export const avtryck = (hander: Readonly<Record<string, Rad>>, dealern: Rad): string =>
  createHash('sha256').update(JSON.stringify([hander, dealern])).digest('hex').slice(0, 8);

const radtext = ({ vridning, skala, mitt }: Rad): string =>
  `{ vridning: ${vridning}, skala: ${skala}, mitt: [${mitt.map((p) => `[${p.join(', ')}]`).join(', ')}] }`;

/** Filen med nya lägen. Bara det mellan BÖRJAN och SLUT byts. */
export function medLagen(text: string, { version, hander, dealern }: Lagen): string {
  const [fore, resten] = text.split('// BÖRJAN\n');
  const efter = resten?.split('// SLUT\n')[1];
  if (fore === undefined || efter === undefined) throw Error('platser.ts saknar raderna BÖRJAN och SLUT.');
  return [
    `${fore}// BÖRJAN`,
    `export const PLATSVERSION: string = '${version}';`,
    'export const HANDER: Readonly<Record<string, Rad>> = {',
    ...Object.entries(hander).map(([namn, rad]) => `  ${namn}: ${radtext(rad)},`),
    '};',
    `export const DEALERN: Rad = ${radtext(dealern)};`,
    `// SLUT\n${efter}`,
  ].join('\n');
}

/** Lägena som står i en fil skriven av medLagen. */
function lagenI(text: string): Lagen {
  const rader = [...text.matchAll(/^(?:  (P\dH\d): |export const DEALERN: Rad = )\{ vridning: (.+), skala: (.+), mitt: (\[\[.+\]\]) \}/gm)].map(
    ([, namn = 'D', vridning, skala, mitt]) =>
      [namn, { vridning: Number(vridning), skala: Number(skala), mitt: JSON.parse(mitt!) as Rad['mitt'] }] as const,
  );
  const { D: dealern = { vridning: 0, skala: 1, mitt: [] }, ...hander } = Object.fromEntries<Rad>(rader);
  return { version: /PLATSVERSION: string = '(.*)'/.exec(text)?.[1] ?? '', hander, dealern };
}

function lagesskillnader(har: Lagen, dar: Lagen): string[] {
  const rader = (l: Lagen) => new Map(Object.entries({ ...l.hander, D: l.dealern }));
  const vara = rader(har);
  const skiljer = [...rader(dar)].flatMap(([namn, ny]) => {
    const gammal = vara.get(namn);
    if (gammal?.mitt.length !== ny.mitt.length) return [`Raden ${namn} saknas här.`];
    const svar = ny.mitt.flatMap(([x, z], i) => {
      const [x0, z0] = gammal.mitt[i]!;
      const langt = Math.hypot(x - x0, z - z0) * 1000;
      return langt === 0 ? [] : [`Kortet ${namn}C${i + 1} har flyttats ${langt.toFixed(1).replace('.', ',')} mm.`];
    });
    if (gammal.vridning !== ny.vridning) svar.push(`Raden ${namn} är vriden ${ny.vridning} grader. Här är den ${gammal.vridning}.`);
    if (gammal.skala !== ny.skala) svar.push(`Korten i ${namn} har storleken ${ny.skala}. Här är den ${gammal.skala}.`);
    return svar;
  });
  if (!skiljer.length && har.version !== dar.version) skiljer.push(`Lägena heter ${dar.version}. Här heter de ${har.version}.`);
  return skiljer;
}

/** Jämför och skriver om `platsfil` när `skriv` är satt. Svaret är raderna som visas, och om något fortfarande skiljer. */
export function taIn(mapp: string, skriv = false, platsfil = PLATSFIL): { rader: string[]; skiljer: boolean } {
  const kalla = lasKalla(mapp);
  const text = readFileSync(platsfil, 'utf8');
  const matt = mattskillnader(kalla);
  const nya = lagenUr(kalla);
  const lagen = lagesskillnader(lagenI(text), nya);
  const rader = [...matt, ...lagen];
  if (matt.length) rader.push('Måtten skrivs inte om. För in dem i matt.ts, höj versionen och kör igen.');
  if (lagen.length && skriv) {
    writeFileSync(platsfil, medLagen(text, nya));
    rader.push(`Lägena är omskrivna och heter nu ${nya.version}.`);
  } else if (lagen.length) {
    rader.push('Kör igen med --skriv för att skriva om lägena.');
  }
  if (!rader.length) rader.push('Inget skiljer.');
  return { rader, skiljer: matt.length > 0 || (lagen.length > 0 && !skriv) };
}

if (import.meta.main) {
  const ord = process.argv.slice(2);
  const mappar = ord.filter((o) => !o.startsWith('-'));
  const flaggor = ord.filter((o) => o.startsWith('-'));
  const [mapp] = mappar;
  if (!mapp || mappar.length > 1 || flaggor.some((f) => f !== '--skriv')) {
    console.error('Skriv vilken mapp games ligger i: node innehall/bord/ta-in.ts <mapp med games> [--skriv]');
    process.exitCode = 2;
  } else {
    try {
      const { rader, skiljer } = taIn(mapp, flaggor.length > 0);
      console.log(rader.join('\n'));
      if (skiljer) process.exitCode = 1;
    } catch (fel) {
      if (!(fel instanceof Kallfel)) throw fel;
      console.error(fel.message);
      process.exitCode = 2;
    }
  }
}
