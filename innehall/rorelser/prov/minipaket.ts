// Bygger ett litet rörelsepaket (schema 1) i en tillfällig mapp till proven. Allt är påhittat: id:na är neutrala, spåren
// räknas ur provspar.ts, och filmerna har riktiga lådhuvuden och tabeller men inga bilder.
//
// Ett prov säger vad det bryter i `andring`. `kalla` ändrar paketet innan filerna räknas ut, så att det fortfarande hänger
// ihop: en ny film, ett annat namn, en flyttad plats. `filer` ändrar de färdiga filerna, så att de inte gör det. `lador`
// ändrar lådorna i en film utan att manifestet följer med.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import type { KortId } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import type { Ruta, Spelkort } from '../format.ts';
import { helGiv, kallkort, markerUt, overlapp } from './provspar.ts';

/** En post i spåret. Rutan får bära fält som formatet inte har. */
export type Kallpost = { id: number; f: Ruta & Record<string, unknown>; synlig: boolean; lagt?: unknown };

export type Kallfilm = {
  fil: string;
  kategori: string;
  /** Saknas på en serie. */
  id?: string;
  fran: string;
  till: string;
  /** Ett bildnummer per ruta. */
  bilder: number[];
  /** För en del: filmen den är kapad ur, och rutan där den börjar. */
  ur?: Kallfilm;
  start?: number;
};

export type Kalla = {
  bilderPerSekund: number;
  bild: { bredd: number; hojd: number };
  /** I ordningen drag, kort, tillSkon, giv, byte, hem, vantan, dela, parkerad, okand och serie. Se `FILMER`. */
  filmer: Kallfilm[];
  /** Ställningens namn till bildens nummer. */
  poser: Record<string, number>;
  a3s: Record<string, { plats: number; hand: number; kort: number }>;
  poster: Kallpost[];
  /** Läggs till manifestets `antal`. */
  antal: Record<string, number>;
};

/** Filerna innan de skrivs. JSON-filerna är värden, och spåret en lista med rader. */
export type Filer = { manifest: any; rorelser: any; delar: any; profiler: any; spar: any[] };

export type Lador = {
  bredd: number;
  hojd: number;
  bilderPerSekund: number;
  /** Antal bilder i `stts` och i `stsz`. */
  tider: number;
  storlekar: number;
  profil: number;
  niva: number;
  farg: { primarer: number; overforing: number; matris: number; fulltOmfang: boolean };
  /** Lådan som säger att bara vissa bilder är nyckelbilder, och den som visar bilderna i en annan ordning. */
  stss: boolean;
  ctts: boolean;
  /** Var i filmen redigeringslistan börjar. */
  redigering: number;
};

export type Andring = {
  kalla?: (kalla: Kalla) => void;
  lador?: (film: Kallfilm) => Partial<Lador>;
  filer?: (filer: Filer) => void;
};

/** Filmernas sökvägar i ett oförändrat minipaket. De är påhittade: bara första ledet betyder något för intaget. */
export const FILMER = {
  /** Från redo vid skon till handbytet. */
  drag: 'L1/prov/film-1.mp4',
  /** Hela kortet, till nästa handbyte och till skon. Båda går genom ställningen där kortet ligger. */
  kort: 'L1/prov/film-2.mp4',
  tillSkon: 'L1/prov/film-3.mp4',
  /** Delarna av samma kort: fram till det lagda kortet, vidare till nästa handbyte, och hem till skon. */
  giv: 'Kapat/prov-4.mp4',
  byte: 'Kapat/prov-5.mp4',
  hem: 'Kapat/prov-6.mp4',
  /** Från vilan till skon. Ställningen A1.2 står still i tre rutor mitt i. */
  vantan: 'L1/prov/film-7.mp4',
  /** Tar över kortet på P2H1C2 och lägger det på P2H2C1. */
  dela: 'L2/prov/film-8.mp4',
  parkerad: 'Slask/prov/film-9.mp4',
  /** Ett id som ingen tabell känner, från vilan till vilan. */
  okand: 'Slask/prov/film-10.mp4',
  /** Draget och kortet i en film, utan id. */
  serie: 'L1/prov-11.mp4',
} as const;

/** Kortet som minipaketet delar ut, och de två som delningen flyttar mellan. */
export const KORT: KortId = 'P2H1C1';
export const DELAT: { readonly tar: KortId; readonly lagger: KortId } = { tar: 'P2H1C2', lagger: 'P2H2C1' };

const blanda = (a: readonly number[], b: readonly number[], u: number): number[] => a.map((x, i) => Math.round((x + (b[i]! - x) * u) * 1e6) / 1e6 + 0);

function byggKalla(): Kalla {
  const poster: Kallpost[] = [];
  /** En ny bild. Numren har en lucka, som i ett riktigt paket. Fälten k, id och samla har ingen mottagare i formatet. */
  const bild = (ruta: Ruta, synlig = false, card: Spelkort = ruta.card!, extra: object = {}): number => {
    const id = poster.length < 40 ? poster.length : poster.length + 100;
    const { bord: _, ...f } = structuredClone(ruta);
    poster.push({ id, f: { ...f, R: { ...f.R, k: 1 }, L: { ...f.L, k: 1 }, card: { ...card, id: 0 }, ...extra } as Kallpost['f'], synlig });
    return id;
  };

  const giv = helGiv(kallkort(KORT, 0));
  const { frames } = giv.spar;
  const byte = giv.handbyte!;
  const landar = giv.landning!;
  const iSkon = frames[0]!.card!;

  const redo = bild(frames[0]!);
  const drag = [redo, ...frames.slice(1, byte + 1).map((ruta) => bild(ruta, true))];
  const handbyte = drag.at(-1)!;
  const lagger = [handbyte, ...frames.slice(byte + 1, landar + 1).map((ruta) => bild(ruta, true))];
  // Ställningen med lagt kort är landningen en gång till, utan synligt kort. Därefter hör kortet i rutan till skon.
  const lagt = bild(frames[landar]!);
  const kvar = [...lagger, lagt];
  const hemat = [...frames.slice(landar + 1, -1).map((ruta) => bild(ruta, false, iSkon)), redo];
  const over = overlapp(kallkort(KORT, 0));
  const iLuften = (card: Spelkort): boolean => Math.hypot(...card.c.map((x, i) => x - frames[landar]!.card!.c[i]!)) > 0.05;
  const nasta = over.spar.frames.slice(over.landning! + 1, -1).map((ruta) => bild(ruta, true, iLuften(ruta.card!) ? ruta.card! : iSkon));

  const vila = markerUt(2).spar.frames[0]!;
  const a1 = bild(vila);
  const nick = (ruta: Ruta, y: number): Ruta => ({ ...ruta, h: [ruta.h[0]!, ruta.h[1]! + y, ruta.h[2]!] });
  const lugn = bild(nick(vila, -0.02));
  const vantan = [a1, bild(nick(vila, -0.01)), lugn, lugn, lugn, bild(nick(frames[0]!, -0.01)), redo];

  const fran = helGiv(kallkort(DELAT.tar, 0)).spar.frames[landar]!.card!;
  const delning = helGiv(kallkort(DELAT.lagger, 0)).spar.frames;
  const till = delning[landar]!.card!;
  const flyttat = (u: number): Spelkort => ({ ...till, c: blanda(fran.c, till.c, u) });
  const dela = [
    a1,
    ...[0, 0, 0.3, 0.7, 1].map((u) => bild(delning[byte + Math.round(u * (landar - byte))]!, true, flyttat(u))),
    ...delning.slice(landar + 1, landar + 5).map((ruta) => bild(ruta, false, iSkon)),
    redo,
  ];
  const parkerad = [redo, ...[0.004, 0.008, 0.004].map((y) => bild(nick(frames[0]!, y))), redo];
  const okand = [a1, ...[0.003, 0.006, 0.003].map((y) => bild(nick(vila, y), false, iSkon, { samla: { L: 1 } })), a1];
  // En kontrollbild som ingen film visar.
  bild(frames[landar]!);
  poster.at(-1)!.lagt = { ...frames[landar]!.card, id: 0 };

  const a3 = 'A3P2C1';
  const kort: Kallfilm = { fil: FILMER.kort, kategori: 'klipp', id: KORT, fran: 'A2M', till: 'A2M', bilder: [...kvar, ...nasta, handbyte] };
  const tillSkon: Kallfilm = { fil: FILMER.tillSkon, kategori: 'retur', id: KORT, fran: 'A2M', till: 'A2.3', bilder: [...kvar, ...hemat] };
  const start = kvar.length - 1;
  return {
    bilderPerSekund: 30,
    bild: { ...MATT.kamera.bild },
    filmer: [
      { fil: FILMER.drag, kategori: 'klipp', id: 'drag', fran: 'A2.3', till: 'A2M', bilder: drag },
      kort,
      tillSkon,
      { fil: FILMER.giv, kategori: 'giv', id: KORT, fran: 'A2M', till: a3, bilder: [...kvar], ur: kort, start: 0 },
      { fil: FILMER.byte, kategori: 'retur', id: KORT, fran: a3, till: 'A2M', bilder: kort.bilder.slice(start), ur: kort, start },
      { fil: FILMER.hem, kategori: 'retur', id: KORT, fran: a3, till: 'A2.3', bilder: tillSkon.bilder.slice(start), ur: tillSkon, start },
      { fil: FILMER.vantan, kategori: 'klipp', id: 'till-skon', fran: 'A1', till: 'A2.3', bilder: vantan },
      { fil: FILMER.dela, kategori: 'klipp', id: 'split-P2H2', fran: 'A1', till: 'A2.3', bilder: dela },
      { fil: FILMER.parkerad, kategori: 'slask', id: 'ratta-p2c9', fran: 'A2.3', till: 'A2.3', bilder: parkerad },
      { fil: FILMER.okand, kategori: 'slask', id: 'provrorelse-7', fran: 'A1', till: 'A1', bilder: okand },
      { fil: FILMER.serie, kategori: 'serie', fran: 'A2.3', till: 'A2.3', bilder: [...drag, ...tillSkon.bilder.slice(1)] },
    ],
    poser: { A1: a1, 'A1.2': lugn, 'A2.3': redo, A2M: handbyte, [a3]: lagt },
    a3s: { [a3]: { plats: 2, hand: 1, kort: 1 } },
    poster,
    antal: {},
  };
}

const u8 = (...v: number[]): Buffer => Buffer.from(v);
const u16 = (...v: number[]): Buffer => Buffer.concat(v.map((x) => u8((x >> 8) & 255, x & 255)));
const u32 = (...v: number[]): Buffer => Buffer.concat(v.map((x) => u16(Math.floor(x / 65536), x % 65536)));
const lada = (typ: string, ...inne: Buffer[]): Buffer => {
  const allt = Buffer.concat(inne);
  return Buffer.concat([u32(allt.length + 8), Buffer.from(typ, 'latin1'), allt]);
};
const MATRIS = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000);
/** Enheter per bild. Tidsskalan är så många gånger bilderna per sekund. */
const STEG = 512;
/** Så många byte är varje påhittad bild i mdat. */
const BILD = 4;

/** En film med riktiga huvuden och tabeller. `marke` ligger i lådan free, så att två lika långa filmer får olika avtryck. */
export function byggFilm(l: Lador, marke: string): Buffer {
  const skala = l.bilderPerSekund * STEG;
  const langd = l.tider * STEG;
  const ftyp = lada('ftyp', Buffer.from('isom'), u32(512), Buffer.from('isomiso2avc1mp41'));
  const sps = u8(0x67, l.profil, 0, l.niva);
  const avcC = lada('avcC', u8(1, l.profil, 0, l.niva, 0xff, 0xe1), u16(sps.length), sps, u8(1), u16(1), u8(0x68));
  const { primarer, overforing, matris, fulltOmfang } = l.farg;
  const colr = lada('colr', Buffer.from('nclx'), u16(primarer, overforing, matris), u8(fulltOmfang ? 128 : 0));
  // 78 byte fasta fält: måtten står på plats 24, upplösningen på 28, antalet bilder per prov på 40 och djupet på 74.
  const fasta = Buffer.concat([Buffer.alloc(6), u16(1), Buffer.alloc(16), u16(l.bredd, l.hojd), u32(0x480000, 0x480000, 0), u16(1), Buffer.alloc(32), u16(24, 0xffff)]);
  const moov = (forsta: number): Buffer =>
    lada(
      'moov',
      lada('mvhd', u32(0, 0, 0, skala, langd, 65536), u16(256, 0), u32(0, 0), MATRIS, Buffer.alloc(24), u32(2)),
      lada(
        'trak',
        lada('tkhd', u32(3, 0, 0, 1, 0, langd, 0, 0), u16(0, 0, 0, 0), MATRIS, u32(l.bredd * 65536, l.hojd * 65536)),
        lada('edts', lada('elst', u32(0, 1, langd, l.redigering, 65536))),
        lada(
          'mdia',
          lada('mdhd', u32(0, 0, 0, skala, langd), u16(0x55c4, 0)),
          lada('hdlr', u32(0, 0), Buffer.from('vide'), Buffer.alloc(12), Buffer.from('prov\0')),
          lada(
            'minf',
            lada('vmhd', u32(1), u16(0, 0, 0, 0)),
            lada('dinf', lada('dref', u32(0, 1), lada('url ', u32(1)))),
            lada(
              'stbl',
              lada('stsd', u32(0, 1), lada('avc1', fasta, avcC, colr)),
              lada('stts', u32(0, 1, l.tider, STEG)),
              ...(l.stss ? [lada('stss', u32(0, 1, 1))] : []),
              ...(l.ctts ? [lada('ctts', u32(0, 1, l.tider, STEG))] : []),
              lada('stsc', u32(0, 1, 1, l.storlekar, 1)),
              lada('stsz', u32(0, 0, l.storlekar), ...Array.from({ length: l.storlekar }, () => u32(BILD))),
              lada('stco', u32(0, 1, forsta)),
            ),
          ),
        ),
      ),
    );
  const free = lada('free', Buffer.from(marke));
  // Bilderna börjar efter allt annat och mdats huvud. Längden på moov beror inte på talet.
  const forsta = ftyp.length + moov(0).length + free.length + 8;
  return Buffer.concat([ftyp, moov(forsta), free, lada('mdat', Buffer.alloc(l.storlekar * BILD))]);
}

const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const RADIANER = Math.PI / 180;

function byggFiler({ bilderPerSekund, bild, filmer, poser, a3s, poster, antal }: Kalla, bytes: ReadonlyMap<Kallfilm, Buffer>): Filer {
  const gemensamt = ({ fran, till, id, ur, start }: Kallfilm) => ({ fran, till, ...(id === undefined ? {} : { id }), ...(ur ? { kalla: ur.fil, start } : {}) });
  const underlag = (film: Kallfilm) => ({ path: film.fil, kind: film.kategori, ids: film.bilder, ...gemensamt(film) });
  const { brannvidd, lutning, roll, hojd, mitt } = MATT.kamera;
  const bilder = Object.entries(poser).map(([namn, nr]) => ({ fil: `ankare/${namn}.png`, id: namn, bild: nr, typ: 'ren skarv' }));
  return {
    manifest: {
      schema: 1,
      version: sha256(Buffer.from('minipaket')),
      ankare: 'prov-1',
      fps: bilderPerSekund,
      bredd: bild.bredd,
      hojd: bild.hojd,
      profil: 'fri text om kodningen',
      antal: { delar: filmer.filter(({ ur }) => ur).length, filmer: filmer.length, skarvposer: bilder.length, bilder: bilder.length, ...antal },
      filmer: filmer.map((film) => ({
        fil: film.fil,
        kategori: film.kategori,
        rutor: film.bilder.length,
        franId: film.bilder[0],
        tillId: film.bilder.at(-1),
        sha256: sha256(bytes.get(film)!),
        ...gemensamt(film),
      })),
      bilder,
    },
    rorelser: {
      antal: poster.length,
      fps: bilderPerSekund,
      hip: helGiv(kallkort(KORT)).spar.hip,
      poses: poser,
      a3s: Object.fromEntries(Object.entries(a3s).map(([namn, kort]) => [namn, { ...kort, id: `P${kort.plats}H${kort.hand}C${kort.kort}` }])),
      filmer: filmer.filter(({ ur }) => !ur).map(underlag),
    },
    delar: filmer.filter(({ ur }) => ur).map(underlag),
    profiler: {
      kamera: {
        focalPx: brannvidd,
        pitch: lutning * RADIANER,
        roll: roll * RADIANER,
        height: hojd,
        centre: { ...mitt },
        film: { width: MATT.kamera.bild.bredd, height: MATT.kamera.bild.hojd },
      },
      grundmodellSha256: sha256(Buffer.from('basdocka')),
    },
    spar: poster,
  };
}

/** Skriver ett minipaket och svarar med mappen. Den tas bort när provet är klart. */
export function minipaket(t: TestContext, andring: Andring = {}): string {
  const mapp = mkdtempSync(join(tmpdir(), 'minipaket-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  const skriv = (fil: string, innehall: string | Buffer): void => {
    mkdirSync(dirname(join(mapp, fil)), { recursive: true });
    writeFileSync(join(mapp, fil), innehall);
  };

  const kalla = byggKalla();
  andring.kalla?.(kalla);
  const bytes = new Map(
    kalla.filmer.map((film, i) => {
      const lador: Lador = {
        ...kalla.bild,
        bilderPerSekund: kalla.bilderPerSekund,
        tider: film.bilder.length,
        storlekar: film.bilder.length,
        profil: 100,
        niva: 40,
        farg: { primarer: 1, overforing: 1, matris: 1, fulltOmfang: false },
        stss: false,
        ctts: false,
        redigering: 0,
        ...andring.lador?.(film),
      };
      return [film, byggFilm(lador, `film ${i}`)];
    }),
  );
  // En kopia, så att en ändring i en fil inte följer med till en annan.
  const filer = structuredClone(byggFiler(kalla, bytes));
  andring.filer?.(filer);

  for (const [film, b] of bytes) skriv(film.fil, b);
  skriv('manifest.json', JSON.stringify(filer.manifest));
  skriv('underlag/rorelser.json', JSON.stringify(filer.rorelser));
  skriv('underlag/delar.json', JSON.stringify(filer.delar));
  skriv('underlag/profiler.json', JSON.stringify(filer.profiler));
  skriv('underlag/rorelser.ndjson.gz', gzipSync(filer.spar.map((rad) => (typeof rad === 'string' ? rad : JSON.stringify(rad))).join('\n') + '\n'));
  return mapp;
}
