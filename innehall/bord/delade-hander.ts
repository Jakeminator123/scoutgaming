// Söker lägen för hand 3 och 4 på filten. Körs bara av ta-in.ts, aldrig när ett bord visas: svaret står i platser.ts.
//
// Hand 1, hand 2 och dealerns rad ligger fast. Alla platser ska kunna dela till fyra händer samtidigt, så varje ny hand
// måste gå fri från alla andra, med luft emellan så att två händer aldrig ser ut som en. Ryms inte alla görs korten i hand 3
// och 4 mindre, lika mycket på alla platser.
import type { Bordsmatt, HandNr, Plats, Punkt } from './format.ts';
import { hinder, kortHorn, overlappar } from './geometri.ts';
import { radkort, type Rad } from './platser.ts';

/** Så många kort provas i en spelarhand. Kort 12 och senare ligger på kort 11 och tar ingen ny plats. */
const KORT = 11;
/** Kort i en rad. Från kort 8 fortsätter raden med korta steg (se radkort). */
const RADLANGD = 7;
/** Steget mellan två kort i full storlek. Lite över 15 mm, så att det håller även när lägena rundas av till 0,1 mm. */
const STEG = 0.0152;
/** Så långt från ringen söks det första kortet, i ett rutnät, och åt så här många håll kan raden gå. */
const LANGST = 0.3;
const RUTA = 0.0075;
const RIKTNINGAR = 12;
const SKALSTEG = 0.05;
/** Så långt håller sig ett kort från andra rader, från det som står i vägen och från filtens kant. Samma regel som casinos. */
export const LUFT = 0.003;
export const MINSTA_SKALA = 0.5;

export type Handrad = { readonly plats: Plats; readonly hand: HandNr; readonly rad: Rad };
type Form = { horn: readonly Punkt[]; x: number; z: number; radie: number };
/** Ett kort som det är, och med luften runt om. */
type Kort = { kort: Form; luftigt: Form };

const rund = (tal: number): number => Math.round(tal * 1e4) / 1e4;

function form(horn: readonly Punkt[]): Form {
  const x = horn.reduce((s, p) => s + p[0], 0) / horn.length;
  const z = horn.reduce((s, p) => s + p[2], 0) / horn.length;
  return { horn, x, z, radie: Math.max(...horn.map((p) => Math.hypot(p[0] - x, p[2] - z))) };
}

/** Den snabba frågan om avstånd först: de flesta former ligger långt från varandra. */
const krockar = (a: Form, b: Form): boolean =>
  Math.hypot(a.x - b.x, a.z - b.z) < a.radie + b.radie && overlappar(a.horn, b.horn);

/** Kortaste vägen på filten från en punkt till ett kort, noll om punkten ligger under det. Hörnen i kortHorns ordning. */
export function avstand(punkt: Punkt, horn: readonly Punkt[]): number {
  let inne = true;
  let narmast = Infinity;
  for (const [i, a] of horn.entries()) {
    const b = horn[(i + 1) % horn.length]!;
    const [ex, ez, px, pz] = [b[0] - a[0], b[2] - a[2], punkt[0] - a[0], punkt[2] - a[2]];
    if (ex * pz - ez * px > 0) inne = false;
    const andel = Math.max(0, Math.min(1, (px * ex + pz * ez) / (ex * ex + ez * ez)));
    narmast = Math.min(narmast, Math.hypot(px - ex * andel, pz - ez * andel));
  }
  return inne ? 0 : narmast;
}

export function paFilten(horn: readonly Punkt[], { filt }: Bordsmatt): boolean {
  return horn.every((p) => Math.hypot(p[0] - filt.mitt[0], p[2] - filt.mitt[2]) <= filt.radie && p[2] >= filt.bakkant);
}

const korten = (rad: Rad, antal: number): Kort[] =>
  Array.from({ length: antal }, (_, i) => {
    const lage = radkort(rad, i + 1);
    return { kort: form(kortHorn(lage)), luftigt: form(kortHorn(lage, LUFT)) };
  });
const kortformer = (rad: Rad, antal: number): Form[] => korten(rad, antal).map((k) => k.kort);

/** Prövar en storlek. Svaret är tomt om någon hand inte ryms. */
function provaSkala(m: Bordsmatt, fasta: readonly Handrad[], upptaget: readonly Form[], skala: number): Handrad[] | null {
  const ringar = m.ringar.mitt;
  const lagt = [...upptaget];
  const svar: Handrad[] = [];

  const fritt = ({ kort, luftigt }: Kort): boolean =>
    paFilten(luftigt.horn, m) &&
    !ringar.some((r) => avstand(r, kort.horn) < m.ringar.friRadie) &&
    !lagt.some((annat) => krockar(luftigt, annat));
  const hemma = (x: number, z: number, egen: number): boolean => {
    const till = ringar.map((r) => Math.hypot(r[0] - x, r[2] - z));
    return till.every((d, i) => i === egen || d > till[egen]!);
  };

  for (const plats of mittenForst(ringar.length)) {
    const egen = plats - 1;
    const vridning = fasta.find((h) => h.plats === plats && h.hand === 1)?.rad.vridning;
    if (vridning === undefined) throw Error(`Plats ${plats} saknar hand 1.`);
    for (const hand of [3, 4] as const) {
      const rad = narmasteRad(ringar[egen]!, vridning, skala, (r) =>
        r.mitt.every(([x, z]) => hemma(x, z, egen)) && korten(r, r.mitt.length === 1 ? 1 : KORT).every(fritt));
      if (!rad) return null;
      svar.push({ plats, hand, rad });
      lagt.push(...kortformer(rad, KORT));
    }
  }
  return svar;
}

/** Platserna i mitten har trängst och får välja först: 4, 3, 5, 2, 6, 1, 7. */
function mittenForst(antal: number): Plats[] {
  const mitten = (antal + 1) / 2;
  const alla = Array.from({ length: antal }, (_, i) => (i + 1) as Plats);
  return alla.toSorted((a, b) => Math.abs(a - mitten) - Math.abs(b - mitten) || a - b);
}

/** Den godkända rad vars första kort ligger närmast ringen. */
function narmasteRad(ring: Punkt, vridning: number, skala: number, godkand: (rad: Rad) => boolean): Rad | null {
  const antal = Math.round(LANGST / RUTA);
  const starter: { langt: number; x: number; z: number }[] = [];
  for (let i = -antal; i <= antal; i++) {
    for (let j = -antal; j <= antal; j++) {
      const langt = Math.hypot(i, j) * RUTA;
      if (langt <= LANGST) starter.push({ langt, x: ring[0] + i * RUTA, z: ring[2] + j * RUTA });
    }
  }
  starter.sort((a, b) => a.langt - b.langt);
  for (const { x, z } of starter) {
    // Ryms inte första kortet behöver ingen riktning provas.
    if (!godkand({ vridning, skala, mitt: [[rund(x), rund(z)]] })) continue;
    for (let v = 0; v < RIKTNINGAR; v++) {
      const at = (v / RIKTNINGAR) * 2 * Math.PI;
      const mitt = Array.from({ length: RADLANGD }, (_, i): readonly [number, number] => [
        rund(x + Math.sin(at) * STEG * skala * i),
        rund(z + Math.cos(at) * STEG * skala * i),
      ]);
      const rad: Rad = { vridning, skala, mitt };
      if (godkand(rad)) return rad;
    }
  }
  return null;
}

/**
 * Lägen för hand 3 och 4 på alla platser. `fasta` är hand 1 och 2, och `dealern` är dealerns rad. Kastar om händerna inte
 * ryms ens med de minsta korten.
 */
export function sokDeladeHander(m: Bordsmatt, fasta: readonly Handrad[], dealern: Rad): readonly Handrad[] {
  const upptaget = [
    ...fasta.flatMap((h) => kortformer(h.rad, KORT)),
    ...kortformer(dealern, dealern.mitt.length),
    ...hinder(m).map((h) => form(h.horn)),
  ];
  for (let skala = 1; skala >= MINSTA_SKALA; skala = rund(skala - SKALSTEG)) {
    const svar = provaSkala(m, fasta, upptaget, skala);
    if (svar) return svar.toSorted((a, b) => a.plats - b.plats || a.hand - b.hand);
  }
  throw Error(`Hand 3 och 4 ryms inte på bordet, inte ens när korten är ${MINSTA_SKALA} av full storlek.`);
}
