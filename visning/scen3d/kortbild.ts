// Kortens bild: 52 framsidor, baksidan och papperet i kanten, i ett rutnät på en enda duk. Allt ritas i kod, i millimeter från
// kortets hörn borta till vänster. Baksidans förlaga: casino 27cce132d, dockan/editor/kort-ytor.ts (kortmaterial).
//
// Kameran ser kortet snett framifrån, så det blir ungefär hälften så högt på skärmen. Därför är tecken och färger ritade höga.
// Båda valörerna står rättvända, inte upp och ner som på ett tryckt kort: annars läses en ensam 6 som en 9.
import { MATT } from '@scout/innehall-bord/matt';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { type Kortmotiv, type LasRuta, type Pensel, type RitaKortbild, webb } from './typer.ts';

const VALORER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const satisfies readonly Kortmotiv['r'][];
const FARGER = ['♠', '♥', '♦', '♣'] as const satisfies readonly Kortmotiv['s'][];

/**
 * Var den lilla valören står, i meter på ett kort i full storlek: `luft` in från kortets båda kanter. Den står borta till vänster
 * och nära till höger. I det andra paret täcks den helt i P2H2. Nästa kort lämnar bara en remsa på 12 till 14 mm, och valören
 * måste rymmas i den. Högre tecken blir halva och går inte att läsa. Det prövas i kortbild.test.ts.
 * Tian har två tecken och får vara bredare, inåt kortet.
 */
export const VALORHORN = { luft: 0.0015, bredd: 0.013, tiansBredd: 0.016, hojd: 0.013 } as const;
/** Den stora valören mitt på kortet, i meter. Den läses på det översta kortet, där inget täcker. */
export const VALORMITT = { bredd: 0.022, tiansBredd: 0.027, hojd: 0.042 } as const;

/** Bildpunkter per millimeter. */
const TATHET = 3;
const KORT = { bredd: MATT.kort.bredd * 1000, hojd: MATT.kort.hojd * 1000, horn: MATT.kort.horn * 1000 };
const KOLUMNER = 9;
/** Från en ruta till nästa, i punkter. Luften mellan rutorna är minst 38 punkter, så bilden kan halveras fem gånger. */
const STEG = { x: 227, y: 304 };
const BILD = { bredd: 2048, hojd: 1824 };
const BAKSIDA = VALORER.length * FARGER.length;
const KANT = BAKSIDA + 1;

export const PAPPER = '#f7f5ef';
/** Linjen runt kortet. Utan den flyter två kort som ligger på varandra ihop. */
const KONTUR = { farg: '#9a9588', bredd: 2 };
const BLACK: Readonly<Record<Kortmotiv['s'], string>> = { '♠': '#15161a', '♥': '#c2131f', '♦': '#c2131f', '♣': '#15161a' };
/** Det röda trycket innanför papperets vita kant, i millimeter. */
export const RYGG = { bredd: 51.7, hojd: 77.8, farg: '#b8333b', linje: 'rgba(255, 255, 255, 0.26)', linjebredd: 0.375, steg: 3.5 };

const HORN = { luft: VALORHORN.luft * 1000, bredd: VALORHORN.bredd * 1000, tiansBredd: VALORHORN.tiansBredd * 1000, hojd: VALORHORN.hojd * 1000 };
/** En versal är så här stor del av teckenstorleken i Arial, Helvetica och Roboto. */
const VERSAL = 0.716;
/** Färgen bredvid valören, i samma remsa, och den stora i mitten. */
const LITEN = { bredd: 11, hojd: 12, mellan: 2 };
const STOR = { bredd: 14, hojd: 24, mellan: 2 };

/** En form: startpunkten, och sedan raka linjer (två tal) eller böjda (sex tal, som bezierCurveTo). */
type Form = readonly (readonly number[])[];
const cirkel = (x: number, y: number, r: number): Form => {
  const k = r * 0.5523;
  return [
    [x, y - r],
    [x + k, y - r, x + r, y - k, x + r, y],
    [x + r, y + k, x + k, y + r, x, y + r],
    [x - k, y + r, x - r, y + k, x - r, y],
    [x - r, y - k, x - k, y - r, x, y - r],
  ];
};
const FOT: Form = [[0, 0], [0.05, 0], [0.05, 0.25, 0.09, 0.42, 0.2, 0.5], [-0.2, 0.5], [-0.09, 0.42, -0.05, 0.25, -0.05, 0]];
/** Färgerna i en ruta från -0,5 till 0,5, med y nedåt. Aldrig som tecken: en telefon kan byta dem mot bildtecken. */
const FORMER: Readonly<Record<Kortmotiv['s'], readonly Form[]>> = {
  '♠': [
    [
      [0, -0.5],
      [0.1, -0.28, 0.5, -0.1, 0.5, 0.15],
      [0.5, 0.31, 0.39, 0.39, 0.27, 0.39],
      [0.15, 0.39, 0.04, 0.31, 0, 0.2],
      [-0.04, 0.31, -0.15, 0.39, -0.27, 0.39],
      [-0.39, 0.39, -0.5, 0.31, -0.5, 0.15],
      [-0.5, -0.1, -0.1, -0.28, 0, -0.5],
    ],
    FOT,
  ],
  '♥': [
    [
      [0, 0.5],
      [-0.1, 0.24, -0.5, 0.06, -0.5, -0.22],
      [-0.5, -0.4, -0.38, -0.5, -0.25, -0.5],
      [-0.13, -0.5, -0.04, -0.41, 0, -0.29],
      [0.04, -0.41, 0.13, -0.5, 0.25, -0.5],
      [0.38, -0.5, 0.5, -0.4, 0.5, -0.22],
      [0.5, 0.06, 0.1, 0.24, 0, 0.5],
    ],
  ],
  '♦': [
    [
      [0, -0.5],
      [0.1, -0.31, 0.28, -0.12, 0.44, 0],
      [0.28, 0.12, 0.1, 0.31, 0, 0.5],
      [-0.1, 0.31, -0.28, 0.12, -0.44, 0],
      [-0.28, -0.12, -0.1, -0.31, 0, -0.5],
    ],
  ],
  '♣': [cirkel(0, -0.26, 0.24), cirkel(-0.26, 0.12, 0.24), cirkel(0.26, 0.12, 0.24), cirkel(0, 0, 0.14), FOT],
};

function nummer(motiv: Parameters<LasRuta>[0]): number {
  if (motiv === null) return BAKSIDA;
  if (motiv === 'kant') return KANT;
  const [r, s] = [VALORER.indexOf(motiv.r), FARGER.indexOf(motiv.s)];
  if (r < 0 || s < 0) throw new Error(`Kortet ${motiv.r}${motiv.s} finns inte i leken.`);
  return s * VALORER.length + r;
}

/** Rutans övre vänstra hörn i punkter på duken. */
function borjan(motiv: Parameters<LasRuta>[0]): { x: number; y: number } {
  const nr = nummer(motiv);
  const luft = { x: STEG.x - KORT.bredd * TATHET, y: STEG.y - KORT.hojd * TATHET };
  return { x: (nr % KOLUMNER) * STEG.x + luft.x / 2, y: Math.floor(nr / KOLUMNER) * STEG.y + luft.y / 2 };
}

/** Var i bilden motivet står. Kortets kant borta är `v1`, och kanten nära är `v0`. */
export const ruta: LasRuta = (motiv) => {
  const { x, y } = borjan(motiv);
  return {
    u0: x / BILD.bredd,
    v0: 1 - (y + KORT.hojd * TATHET) / BILD.hojd,
    u1: (x + KORT.bredd * TATHET) / BILD.bredd,
    v1: 1 - y / BILD.hojd,
  };
};

function ritaKontur(pensel: Pensel): void {
  const { bredd, hojd, horn } = KORT;
  pensel.strokeStyle = KONTUR.farg;
  pensel.lineWidth = KONTUR.bredd;
  pensel.beginPath();
  pensel.arc(horn, horn, horn, Math.PI, Math.PI * 1.5);
  pensel.arc(bredd - horn, horn, horn, Math.PI * 1.5, Math.PI * 2);
  pensel.arc(bredd - horn, hojd - horn, horn, 0, Math.PI / 2);
  pensel.arc(horn, hojd - horn, horn, Math.PI / 2, Math.PI);
  pensel.closePath();
  pensel.stroke();
}

function ritaFarg(pensel: Pensel, s: Kortmotiv['s'], mitt: readonly [number, number], storlek: { bredd: number; hojd: number }): void {
  pensel.save();
  pensel.translate(...mitt);
  pensel.scale(storlek.bredd, storlek.hojd);
  // Var form fylls för sig, så att två som går över varandra aldrig tar ut varandra.
  for (const [start, ...linjer] of FORMER[s]) {
    pensel.beginPath();
    pensel.moveTo(start![0]!, start![1]!);
    for (const linje of linjer) {
      if (linje.length === 2) pensel.lineTo(...(linje as [number, number]));
      else pensel.bezierCurveTo(...(linje as [number, number, number, number, number, number]));
    }
    pensel.closePath();
    pensel.fill();
  }
  pensel.restore();
}

/**
 * Valören dras ut till `[bredd, hojd]`, så att den blir lika stor vilket typsnitt telefonen än har. `y` är tecknets nederkant:
 * dukens mittlinje ligger olika högt i olika webbläsare, men grundlinjen gör det inte.
 */
function ritaValor(pensel: Pensel, r: Kortmotiv['r'], [bredd, hojd]: readonly [number, number], [x, y]: readonly [number, number]): void {
  pensel.font = `700 ${hojd / VERSAL}px Arial, Helvetica, Roboto, sans-serif`;
  pensel.save();
  pensel.translate(x, y);
  pensel.scale(bredd / pensel.measureText(r).width, 1);
  pensel.fillText(r, 0, 0);
  pensel.restore();
}

function ritaFramsida(pensel: Pensel, { r, s }: Kortmotiv): void {
  pensel.fillStyle = BLACK[s];
  const tian = r === '10';
  const liten = [tian ? HORN.tiansBredd : HORN.bredd, HORN.hojd] as const;
  const valorX = HORN.luft + liten[0] / 2;
  const farg = { x: HORN.luft + liten[0] + LITEN.mellan + LITEN.bredd / 2, y: HORN.luft + HORN.hojd / 2 };
  ritaValor(pensel, r, liten, [valorX, HORN.luft + HORN.hojd]);
  ritaFarg(pensel, s, [farg.x, farg.y], LITEN);
  // Nära till höger står valören ytterst och färgen innanför, eftersom nästa kort täcker kortet inifrån.
  ritaValor(pensel, r, liten, [KORT.bredd - valorX, KORT.hojd - HORN.luft]);
  ritaFarg(pensel, s, [KORT.bredd - farg.x, KORT.hojd - farg.y], LITEN);
  // I mitten står valören och färgen bredvid varandra.
  const stor = [(tian ? VALORMITT.tiansBredd : VALORMITT.bredd) * 1000, VALORMITT.hojd * 1000] as const;
  const vanster = (KORT.bredd - stor[0] - STOR.mellan - STOR.bredd) / 2;
  ritaValor(pensel, r, stor, [vanster + stor[0] / 2, (KORT.hojd + stor[1]) / 2]);
  ritaFarg(pensel, s, [vanster + stor[0] + STOR.mellan + STOR.bredd / 2, KORT.hojd / 2], STOR);
}

function ritaBaksida(pensel: Pensel): void {
  const { bredd, hojd, steg } = RYGG;
  pensel.save();
  pensel.translate((KORT.bredd - bredd) / 2, (KORT.hojd - hojd) / 2);
  pensel.beginPath();
  pensel.rect(0, 0, bredd, hojd);
  pensel.clip();
  pensel.fillStyle = RYGG.farg;
  pensel.fillRect(0, 0, bredd, hojd);
  pensel.strokeStyle = RYGG.linje;
  pensel.lineWidth = RYGG.linjebredd;
  for (let x = -Math.ceil(hojd / steg) * steg; x < bredd; x += steg) {
    pensel.beginPath();
    pensel.moveTo(x, 0);
    pensel.lineTo(x + hojd, hojd);
    pensel.moveTo(x + hojd, 0);
    pensel.lineTo(x, hojd);
    pensel.stroke();
  }
  pensel.restore();
}

/** Ritar hela bilden. Den som anropar lämnar tillbaka den med `dispose()`. */
export const ritaKortbild: RitaKortbild = () => {
  const duk = webb.document.createElement('canvas');
  duk.width = BILD.bredd;
  duk.height = BILD.hojd;
  const pensel = duk.getContext('2d');
  if (!pensel) throw new Error('Webbläsaren kan inte rita korten.');
  // Papper också mellan rutorna: då är det papper som syns i kortets kant när bilden krymps.
  pensel.fillStyle = PAPPER;
  pensel.fillRect(0, 0, BILD.bredd, BILD.hojd);
  pensel.textAlign = 'center';
  for (const motiv of [null, ...FARGER.flatMap((s) => VALORER.map((r) => ({ r, s })))]) {
    const { x, y } = borjan(motiv);
    pensel.save();
    pensel.translate(x, y);
    pensel.scale(TATHET, TATHET);
    ritaKontur(pensel);
    if (motiv) ritaFramsida(pensel, motiv);
    else ritaBaksida(pensel);
    pensel.restore();
  }
  const bild = new CanvasTexture(duk as never);
  bild.colorSpace = SRGBColorSpace;
  // Kortet ses från sidan. Utan det här suddas valören ut i djupled. Mindre kopior av bilden gör three själv.
  bild.anisotropy = 8;
  return bild;
};
