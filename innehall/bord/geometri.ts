// Ren räkning på bordets mått: korten på filten, det som står i vägen, skons mynning och kameran. Inga beroenden, så att
// webbläsaren, bakningen och proven räknar likadant.
import type { Bordsmatt, Kamera, Kortlage, Punkt } from './format.ts';
import { MATT } from './matt.ts';

const GRAD = Math.PI / 180;
/** Kortet ligger så här långt innanför skons framsida. */
const INNANFOR = 0.001;

const plus = (a: Punkt, b: Punkt, langd = 1): Punkt => [a[0] + b[0] * langd, a[1] + b[1] * langd, a[2] + b[2] * langd];
const skalar = (a: Punkt, b: Punkt): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Det fjärde hörnet i en rektangel, när de tre första står i ordning. */
const fjarde = (a: Punkt, b: Punkt, c: Punkt): Punkt => [a[0] + c[0] - b[0], 0, a[2] + c[2] - b[2]];

/**
 * Kortets fyra hörn i ordning runt kortet. Vid vridning 0 är det nära till vänster, nära till höger, borta till höger och
 * borta till vänster, sett från spelarna. `luft` läggs till i meter på varje sida och ändras inte av kortets skala.
 */
export function kortHorn(lage: Kortlage, luft = 0): readonly Punkt[] {
  const sin = Math.sin(lage.vridning * GRAD);
  const cos = Math.cos(lage.vridning * GRAD);
  const b = (MATT.kort.bredd * lage.skala) / 2 + luft;
  const h = (MATT.kort.hojd * lage.skala) / 2 + luft;
  const [x, y, z] = lage.mitt;
  const horn = (sida: number, langs: number): Punkt => [
    x + cos * sida * b + sin * langs * h,
    y,
    z - sin * sida * b + cos * langs * h,
  ];
  return [horn(-1, 1), horn(1, 1), horn(1, -1), horn(-1, -1)];
}

/** Om två former på filten ligger på varandra. Formerna är utan inbuktningar, och de får röra varandra. */
export function overlappar(a: readonly Punkt[], b: readonly Punkt[]): boolean {
  for (const form of [a, b]) {
    for (const [i, p] of form.entries()) {
      const q = form[(i + 1) % form.length]!;
      const langs = (punkt: Punkt) => punkt[0] * (p[2] - q[2]) + punkt[2] * (q[0] - p[0]);
      const pa = a.map(langs);
      const pb = b.map(langs);
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
    }
  }
  return true;
}

/** Det som står eller ligger på filten och som inget kort får ligga på. Ringarna och filtens kant ingår inte. */
export function hinder(m: Bordsmatt): readonly { namn: string; horn: readonly Punkt[] }[] {
  const { fot } = m.sko;
  const [a, b, c] = m.slask.fot;
  const { mitt, bredd, djup } = m.skarkort;
  const horn = (x: number, z: number): Punkt => [mitt[0] + (x * bredd) / 2, 0, mitt[2] + (z * djup) / 2];
  return [
    { namn: 'skon', horn: [fot.motDealern, fot.motSpelarna, fot.bak, fjarde(fot.motDealern, fot.motSpelarna, fot.bak)] },
    { namn: 'glidplattan', horn: m.glidplatta.horn },
    { namn: 'slasken', horn: [a, b, c, fjarde(a, b, c)] },
    { namn: 'skärkortet', horn: [horn(-1, 1), horn(1, 1), horn(1, -1), horn(-1, -1)] },
  ];
}

/**
 * Nästa kort i skon: dess mitt och tre riktningar med längden 1. `lang` följer kortets långsida tvärs över skon mot dealern,
 * `kort` går uppåt längs framsidan och `ut` pekar rakt ut ur den.
 */
export function skomynning(m: Bordsmatt): { mitt: Punkt; lang: Punkt; kort: Punkt; ut: Punkt } {
  const { fot, bredd, framlutning, mynningshojd } = m.sko;
  const dx = fot.bak[0] - fot.motSpelarna[0];
  const dz = fot.bak[2] - fot.motSpelarna[2];
  const langd = Math.hypot(dx, dz);
  const bakat: Punkt = [dx / langd, 0, dz / langd];
  const lang: Punkt = [bakat[2], 0, -bakat[0]];
  const cos = Math.cos(framlutning * GRAD);
  const sin = Math.sin(framlutning * GRAD);
  const kort: Punkt = [bakat[0] * cos, sin, bakat[2] * cos];
  const ut: Punkt = [-bakat[0] * sin, cos, -bakat[2] * sin];
  const nederkant = plus(fot.motSpelarna, lang, bredd / 2);
  const mitt = plus(plus(nederkant, kort, mynningshojd / sin + m.kort.bredd / 2), ut, -INNANFOR);
  return { mitt, lang, kort, ut };
}

/** Slaskens mitt på filten, och hur många grader framsidan är vriden från x bort från spelarna. */
export function slaskmitt(m: Bordsmatt): { mitt: Punkt; vridning: number } {
  const [a, b, c] = m.slask.fot;
  const fram = Math.atan2(a[2] - b[2], b[0] - a[0]);
  const sida = Math.atan2(b[2] - c[2], c[0] - b[0]) - Math.PI / 2;
  return { mitt: [(a[0] + c[0]) / 2, 0, (a[2] + c[2]) / 2], vridning: (fram + sida) / 2 / GRAD };
}

/**
 * Bordets mittlinje, räknad ur insatsringarna. Den går genom punkten `genom`, och `tvars` är riktningen tvärs över den, från
 * plats 7 mot plats 1. Bordet står lite snett under kameran, så linjen är inte x = 0.
 */
export function mittlinje(m: Bordsmatt): { genom: Punkt; tvars: Punkt } {
  const ringar = m.ringar.mitt;
  const par = Math.ceil(ringar.length / 2);
  let genom: Punkt = [0, 0, 0];
  let tvars: Punkt = [0, 0, 0];
  // Ringarna parvis mitt emot varandra: 1 och 7, 2 och 6, 3 och 5, och den mittersta med sig själv.
  for (const [i, ring] of ringar.slice(0, par).entries()) {
    const motsatt = ringar[ringar.length - 1 - i]!;
    genom = plus(plus(genom, ring, 0.5 / par), motsatt, 0.5 / par);
    tvars = plus(plus(tvars, ring), motsatt, -1);
  }
  const langd = Math.hypot(tvars[0], tvars[2]);
  return { genom, tvars: [tvars[0] / langd, 0, tvars[2] / langd] };
}

/** Var kameran står, vart den tittar, och bildens höger och upp. Riktningarna har längden 1. */
export function kameraram(k: Kamera): { lage: Punkt; fram: Punkt; hoger: Punkt; upp: Punkt } {
  const sin = Math.sin(k.lutning * GRAD);
  const cos = Math.cos(k.lutning * GRAD);
  const rollSin = Math.sin(k.roll * GRAD);
  const rollCos = Math.cos(k.roll * GRAD);
  return {
    lage: [0, k.hojd, 0],
    fram: [0, -sin, -cos],
    hoger: [rollCos, -cos * rollSin, sin * rollSin],
    upp: [rollSin, cos * rollCos, -sin * rollCos],
  };
}

/** Var i bilden en punkt syns. `null` om punkten ligger bakom kameran. */
export function tillBild(p: Punkt, k: Kamera): { x: number; y: number } | null {
  const { lage, fram, hoger, upp } = kameraram(k);
  const fran = plus(p, lage, -1);
  const djup = skalar(fran, fram);
  if (djup <= 1e-9) return null;
  return {
    x: k.mitt.x + (k.brannvidd * skalar(fran, hoger)) / djup,
    y: k.mitt.y - (k.brannvidd * skalar(fran, upp)) / djup,
  };
}

/** Punkten på filten som syns på ett ställe i bilden. `null` vid och ovanför horisonten. */
export function tillFilt(bild: { x: number; y: number }, k: Kamera): Punkt | null {
  const { lage, fram, hoger, upp } = kameraram(k);
  const at = (bild.x - k.mitt.x) / k.brannvidd;
  const ned = (bild.y - k.mitt.y) / k.brannvidd;
  const stral = plus(plus(fram, hoger, at), upp, -ned);
  if (stral[1] > -1e-9) return null;
  const langd = -lage[1] / stral[1];
  return [lage[0] + stral[0] * langd, 0, lage[2] + stral[2] * langd];
}
