// Lägger ett recept på en rörelse: handen, armbågen eller blicken flyttas en bit, helt vid en tid och mjukt in och ut.
//
// Ren räkning, så filen går att köra i webbläsaren, i bakningen och i proven. Källan ändras aldrig, och samma recept ger
// alltid samma rörelse. Hur det ser ut på en docka mäts av matJustering i innehall/rigg.
import type { Bordsmatt } from '@scout/innehall-bord/format';
import { avstand, flyttad, plus, type Tre } from './flytt.ts';
import type { Andring, Rorelse, Ruta } from './format.ts';
import { greppen } from './grepp.ts';
import { AXELN, handgrans } from './handgrans.ts';
import type { NyRorelse } from './harled.ts';
import { provaRorelse } from './kontroll.ts';
import { mjuk } from './omvag.ts';

/** Ändringen tonas aldrig in eller ut på kortare tid än så här, i sekunder. Då rycker handen. Skattat. */
const KORTAST = 0.2;
/** Flyttas ingen ruta så här långt, i meter, räknas ändringen som ingen alls. */
const INGET = 0.0001;
/** Så söks den största andelen: i så många steg från 0, och sedan så många halveringar. */
const STEG = 40;
const HALVERINGAR = 12;

/** En ändring med sin vikt i varje ruta, 0 till 1. Andelen är hur mycket av den som går att göra. */
type Lagd = { readonly andring: Andring; readonly vikt: readonly number[]; readonly andel: number };

/** Hur stor del av ändringen receptet ber om vid en tid i sekunder, 0 till 1. */
export function toning({ tid: mitt, varar }: Andring, tid: number): number {
  return 1 - mjuk(Math.abs(tid - mitt), 0, Math.max(varar, KORTAST));
}

/** Hur mycket av en ändring som får verka i varje ruta, 0 till 1. Samma tal som `justera` räknar med. */
export function frihet(kalla: Rorelse, matt: Bordsmatt): Readonly<Record<'R' | 'L' | 'blick', readonly number[]>> {
  return greppen(kalla, matt).fri;
}

/** Sant när armen är sträckt så långt den får: axeln har följt med hela vägen i någon ruta. Annars är det något annat som tog emot. */
export function strackt(kalla: Rorelse, ny: Rorelse, sida: 'R' | 'L'): boolean {
  return ny.spar.frames.some((ruta, n) => avstand(ruta[sida].s, kalla.spar.frames[n]![sida].s) > AXELN - 0.001);
}

const finns = (d: Tre): boolean => d.some((x) => x !== 0);

/** Blicken flyttad. `med` är den del som huvudet följer med i, och `utan` den som bara ögonen gör. */
function medBlick(ruta: Ruta, med: Tre, utan: Tre): Ruta {
  const { h, g, hv, hvSen } = ruta;
  const ny: Ruta = { ...ruta, g: plus(plus(g, med), utan) };
  // Säger källan inget om huvudet följer det blicken. Då måste rutan säga var det ska stå kvar.
  if (!hv && !hvSen) return finns(utan) ? { ...ny, hv: plus(g, med) } : ny;
  const foljer = (p: readonly number[]): number[] => plus(p, med, avstand(h, p) / (avstand(h, g) || 1));
  return { ...ny, ...(hv ? { hv: foljer(hv) } : {}), ...(hvSen ? { hvSen: foljer(hvSen) } : {}) };
}

/** Den största andelen som går, från 0 och uppåt. Hela prövas först, för den går oftast. */
function storstaAndel(gar: (andel: number) => boolean): number {
  if (gar(1)) return 1;
  let [fri, stopp] = [0, 1];
  for (let i = 1; i < STEG; i++) {
    if (!gar(i / STEG)) {
      stopp = i / STEG;
      break;
    }
    fri = i / STEG;
  }
  for (let i = 0; i < HALVERINGAR; i++) {
    const mitt = (fri + stopp) / 2;
    if (gar(mitt)) fri = mitt;
    else stopp = mitt;
  }
  return fri;
}

/**
 * Rörelsen med receptet på. Tar något emot krymper just den ändringen, lika mycket i alla rutor, och de som ligger före den i
 * listan rörs inte. Ändras ingen ruta är svaret källan själv. Kastar med en mening när källan eller receptet inte duger.
 */
export function justera(kalla: Rorelse, andringar: readonly Andring[], ny: NyRorelse, matt: Bordsmatt): Rorelse {
  if (kalla.gjordUr?.satt === 'justerad') throw Error(`${kalla.namn} är redan justerad. Välj rörelsen den är gjord ur.`);
  if (kalla.bordsform !== matt.form) throw Error(`${kalla.namn} är gjord för ett bord med en annan form.`);
  if (andringar.length === 0) return kalla;
  const spar = structuredClone(kalla.spar);
  const { id, version, namn } = ny;
  const svar: Rorelse = {
    ...kalla,
    id,
    version,
    namn,
    gjordUr: { rorelse: kalla.id, version: kalla.version, satt: 'justerad', andringar: structuredClone(andringar) },
    spar,
  };
  const [brist] = provaRorelse(svar);
  if (brist) throw Error(brist);

  const { frames } = spar;
  const { plats, kort, landning, bilderPerSekund } = kalla;
  const { bar, fri } = greppen(kalla, matt);
  // Kortet på väg till sin plats går aldrig över platsens egen ring. Nästa kort ur skon hör till en annan plats.
  const egen = (n: number): number | null => (kort !== null && plats !== null && landning !== null && n <= landning ? plats - 1 : null);
  const gar = handgrans(spar, egen, matt);

  /** Rutan med ändringarna på: summan för varje arm och för blicken, och sedan en enda flytt av varje. */
  const stalld = (n: number, lagda: readonly Lagd[]): Ruta => {
    const summa = (vilka: (a: Andring) => boolean): Tre =>
      lagda.reduce<Tre>((d, { andring, vikt, andel }) => (vilka(andring) ? plus(d, [...andring.flytt], vikt[n]! * andel) : d), [0, 0, 0]);
    let ruta = frames[n]!;
    for (const sida of ['R', 'L'] as const) {
      const hand = summa((a) => a.del === 'hand' && a.sida === sida);
      if (finns(hand)) ruta = flyttad(ruta, hand, sida, bar(sida, n));
      const armbage = summa((a) => a.del === 'armbage' && a.sida === sida);
      if (finns(armbage)) ruta = { ...ruta, [sida]: { ...ruta[sida], e: plus(ruta[sida].e, armbage) } };
    }
    const [med, utan] = [true, false].map((huvud) => summa((a) => a.del === 'blick' && a.huvud === huvud)) as [Tre, Tre];
    return finns(med) || finns(utan) ? medBlick(ruta, med, utan) : ruta;
  };

  const lagda: Lagd[] = [];
  for (const andring of andringar) {
    const frihet = fri[andring.sida ?? 'blick'];
    // Ligger rutan vid ändringens tid fast görs inget. Annars skulle bara rutorna bredvid den röra sig.
    if (frihet[Math.round(andring.tid * bilderPerSekund)] === 0) continue;
    const vikt = frihet.map((del, n) => del * toning(andring, n / bilderPerSekund));
    const rorda = vikt.flatMap((v, n) => (v > 0 ? [n] : []));
    const andel = storstaAndel((k) => rorda.every((n) => gar(n, stalld(n, [...lagda, { andring, vikt, andel: k }]))));
    if (Math.hypot(...andring.flytt) * Math.max(...vikt) * andel >= INGET) lagda.push({ andring, vikt, andel });
  }
  const nya = frames.map((_, n) => stalld(n, lagda));
  // Också två ändringar som tar ut varandra ger källan.
  if (nya.every((ruta, n) => ruta === frames[n])) return kalla;
  return { ...svar, spar: { ...spar, frames: nya } };
}
