// Filmens eget kort blir ett hål i masken, så att spelets kort syns där i stället. Ren räkning på rgb24, en ruta i taget.
//
// Rörelsens kortspår säger var kortet är, och bara där ändras något. Färgen säger vad som är kort: ljust och nästan utan färg mot
// det vitaste i området. Går kortet inte att skilja från handen blir svaret nej. Inget här läser eller säger vilket kort det är.
import type { Fyrhorning, Kamera, Punkt } from '@scout/innehall-bord/format';
import { tillBild } from '@scout/innehall-bord/geometri';
import { filmpunkt, type Bildpunkt } from './filmpunkt.ts';
import type { Filmklipp, Kortspar } from './format.ts';
import type { Storlek } from './frilagg.ts';
import { ljusastFarg, maskUr, tackningUr } from './maskkurva.ts';
import type { Tagningsuppgift } from './tagning.ts';

/** Kortets fyra hörn i filmens punkter. */
export type Kortruta = readonly [Bildpunkt, Bildpunkt, Bildpunkt, Bildpunkt];
/**
 * `punkter` är hålets storlek i varje område, i samma ordning, och 0 när handen täcker kortet eller inget kort finns där. Det som
 * ligger i två områden räknas inte, så ett kort som landat intill döljer aldrig att det nya saknas. `nej` är en mening som går att
 * visa, och då görs klippet inte.
 */
export type Utankort = { readonly ruta: Uint8Array; readonly punkter: readonly number[] } | { readonly nej: string };

/** Rör sig ett kort mindre än så mellan två rutor ligger det stilla, i meter. */
const STILLA = 0.001;

// Måtten är andelar av kortets längsta sida i bilden, och ytorna andelar av den i kvadrat.
/** Så långt utanför spårets kort får filmens ligga. */
const MARGINAL = 0.09;
/** Ringen utanför området, där handen visar sin färg och inget av kortet får synas. */
const RING = 0.12;
/** Så nära gränsen mellan hand och kort är färgen blandad. */
const KANT = 0.03;
/** Så långt från något helt täckt når en kant som är suddig av fart. */
const SUDDIG = 0.1;
/** Mindre vitt än så är inget kort. */
const MINST_VITT = 0.004;
/** Mer av kortets färg än så i ringen, eller mer av en främmande färg vid handen, ger nej. */
const [VITT_UTANFOR, FRAMMANDE] = [0.004, 0.002];

/** Från den här täckningen är punkten hel. Under den andra går färgen inte att läsa. */
const [HEL, LASBAR] = [0.9, 0.2];
/** Det vitaste är minst så ljust, av 255. En svart handske är inget kort. */
const LJUST = 80;
/** Mot det vitaste: så mörkt får kortet vara i skugga, och så mycket får färgerna skilja sig. */
const [I_SKUGGA, FARGLOST] = [0.4, 0.14];
/** Handen i området får vara så mycket mörkare och ljusare än i ringen, och färgen får skilja sig så mycket, av 1. */
const [MORKARE, LJUSARE, FARGFEL] = [0.5, 1.3, 0.08];
/** Så stor del av handen i ringen ska ha färgen. Mindre är brus, eller en nagel som också kan vara tryck på kortet. */
const MINST_I_RINGEN = 0.15;
/** Korten trycks i svart och rött. Går handens färg att förväxla med dem syns det inte vad som är tryck. */
const TRYCKFARGER = [[0, 0, 0], [0.1, 0.1, 0.1], [0.78, 0.12, 0.16]] as const;
/** Ligger handens och kortets färg närmare varandra än så går det inte att räkna var punkten ligger mellan dem. */
const MINSTA_SKILLNAD = 0.2;
/** Så nära ändarna räknas handens del som ingen eller hel, så att brus inte syns. */
const ANDE = 0.15;
/** Är en punkt i kortets kant mer än så mycket kort blir den helt tom, och annars är den som skuggan intill. */
const MEST_KORT = 0.4;

const VITT_INTILL = 'Filmens eget kort går inte att ta bort. Något intill det är lika vitt som kortet.';
const FARG_VID_HANDEN = 'Filmens eget kort går inte att ta bort. Handen ligger över en bild på kortet, eller har något i en annan färg på sig.';
const LJUST_PA_HANDEN = 'Filmens eget kort går inte att ta bort. Något på handen är lika ljust som kortet, till exempel en nagel eller en ring.';
const HANDEN_SOM_TRYCK = 'Filmens eget kort går inte att ta bort. Handen, eller något på den, har samma färg som trycket på kortet.';

/** Var kortet är i en ruta av filmen. Syns det inte längre i spåret ligger det kvar i filmen om det har landat, eller låg stilla sist. */
function lageVid(rutor: Kortspar['drag'][number]['rutor'], n: number, landningar: readonly number[]): Fyrhorning | null {
  const sist = rutor.findLastIndex((ruta, i) => i <= n && ruta !== null);
  const [nu, forr] = [rutor[sist], rutor[sist - 1]];
  if (!nu || sist === n || landningar.some((landning) => landning <= sist && rutor[landning])) return nu ?? null;
  return forr && nu.every((horn, i) => Math.hypot(...horn.map((x, k) => x - forr[i]![k]!)) < STILLA) ? nu : null;
}

/**
 * Där filmens egna kort kan synas, en lista för varje ruta i klippet. Listan har en plats för varje kort i spåret, i spårets ordning:
 * kortet som syns där, och varje kort som har landat eller låg stilla när spåret bytte till nästa. Annars null. `landningar` är
 * klippets rutor där ett kort landar, som `slappruta`, och ingen ruta i rörelsen. Kastar när spåret inte har något kort i en av dem,
 * och när ett kort är bakom kameran.
 */
export function kortomraden(
  spar: Kortspar,
  klipp: Pick<Filmklipp, 'rutor' | 'bild' | 'utsnitt'>,
  kamera: Kamera,
  landningar: readonly number[],
): readonly (readonly (Kortruta | null)[])[] {
  for (const landning of landningar) {
    if (!spar.drag.some(({ rutor }) => rutor[landning])) throw new Error(`Kortspåret har inget kort i ruta ${landning}, där det ska landa.`);
  }
  const iFilmen = (punkt: Punkt): Bildpunkt => {
    const p = tillBild(punkt, kamera);
    if (!p) throw new Error('Ett kort i kortspåret är bakom kameran.');
    return filmpunkt([p.x, p.y], klipp);
  };
  return Array.from({ length: klipp.rutor }, (_, n) =>
    spar.drag.map(({ rutor }): Kortruta | null => {
      const horn = lageVid(rutor, n, landningar);
      return horn && [iFilmen(horn[0]), iFilmen(horn[1]), iFilmen(horn[2]), iFilmen(horn[3])];
    }),
  );
}

type Farg = readonly [number, number, number];
const farg = (tal: (k: 0 | 1 | 2) => number): Farg => [tal(0), tal(1), tal(2)];
const skalar = (a: Farg, b: Farg): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const langden = (a: Farg): number => Math.sqrt(skalar(a, a));

type Omrade = { readonly nr: number; readonly sida: number; readonly inne: readonly number[]; readonly ring: readonly number[] };

/** Avståndet från en punkt till fyrhörningen, och 0 inne i den. */
function avstandTill(horn: Kortruta, x: number, y: number): number {
  let [inne, kortast] = [false, Infinity];
  for (const [i, [ax, ay]] of horn.entries()) {
    const [bx, by] = horn[(i + 1) % 4]!;
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inne = !inne;
    const langd2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = langd2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / langd2)) : 0;
    kortast = Math.min(kortast, (x - ax - t * (bx - ax)) ** 2 + (y - ay - t * (by - ay)) ** 2);
  }
  return inne ? 0 : Math.sqrt(kortast);
}

/** Punkterna i området och i ringen utanför det. */
function lasOmradet(horn: Kortruta, nr: number, { bredd, hojd }: Storlek): Omrade {
  const sida = Math.max(...horn.map(([x, y], i) => Math.hypot(x - horn[(i + 1) % 4]![0], y - horn[(i + 1) % 4]![1])));
  const [marginal, ut] = [MARGINAL * sida, (MARGINAL + RING) * sida];
  const [xled, yled] = [horn.map(([x]) => x), horn.map(([, y]) => y)];
  const [inne, ring]: [number[], number[]] = [[], []];
  for (let y = Math.max(0, Math.ceil(Math.min(...yled) - ut)); y <= Math.min(hojd - 1, Math.max(...yled) + ut); y++) {
    for (let x = Math.max(0, Math.ceil(Math.min(...xled) - ut)); x <= Math.min(bredd - 1, Math.max(...xled) + ut); x++) {
      const avstand = avstandTill(horn, x, y);
      if (avstand <= marginal) inne.push(y * bredd + x);
      else if (avstand <= ut) ring.push(y * bredd + x);
    }
  }
  return { nr, sida, inne, ring };
}

/** En färg i ringen, och hur många punkter som har den. */
type Handfarg = { readonly farg: Farg; antal: number };

/** Om `p` är en färg som handen har i ringen, mörkare eller ljusare eller blandad med kortets vita. */
function arHandens(p: Farg, iRingen: readonly Handfarg[], vitt: Farg): boolean {
  const lika = ({ farg: handen }: Handfarg): boolean => {
    for (let t = 0; t <= 1; t += 1 / 8) {
      const blandad = farg((k) => handen[k] * (1 - t) + vitt[k] * t);
      const ljus = Math.min(LJUSARE, Math.max(MORKARE, skalar(blandad, p) / (skalar(blandad, blandad) || 1)));
      if (langden(farg((k) => p[k] - blandad[k] * ljus)) <= FARGFEL) return true;
    }
    return false;
  };
  const antalet = (farger: readonly Handfarg[]): number => farger.reduce((summa, { antal }) => summa + antal, 0);
  return antalet(iRingen.filter(lika)) > MINST_I_RINGEN * antalet(iRingen);
}

const [UTANFOR, I_RINGEN, I_OMRADET, KLAR] = [0, 1, 2, 3];
/** `HALV` är en kant mot det genomskinliga, och `ANNAT` är helt täckt och inte kortets färg. */
const [TOMT, HALV, KORT, ANNAT, HAND, TRYCK] = [0, 1, 2, 3, 4, 5];

/** Kastar när filmen inte visar kort. Rutan kommer ur `skapaFrilaggning`, och svaret är en ny ruta. Ett område som är null hoppas över. */
export function skapaKorthal(
  { kort }: Pick<Tagningsuppgift, 'kort'>,
  bild: Storlek,
): (ruta: Uint8Array, omraden: readonly (Kortruta | null)[]) => Utankort {
  if (kort !== 'syns') throw new Error('Filmen visar inga egna kort, så det finns inget att ta bort.');
  const { bredd, hojd } = bild;
  if (!Number.isSafeInteger(bredd) || !Number.isSafeInteger(hojd) || bredd < 1 || hojd < 1) throw new Error('Bildens bredd och höjd ska vara hela tal över 0.');

  const antal = bredd * hojd;
  const masken = antal * 3;
  const tackningar = Float64Array.from({ length: 256 }, (_, i) => tackningUr(i));
  const zon = new Uint8Array(antal);
  const slag = new Uint8Array(antal);
  const blandad = new Uint8Array(antal);
  /** Hur många områden punkten ligger i. */
  const iAntal = new Uint8Array(antal);
  const tackning = new Float32Array(antal);
  /** Färgen delad med täckningen, från 0 till 1. Läses bara i områdena och ringarna. */
  const farger = new Float32Array(masken);
  const fargen = (q: number): Farg => farg((k) => farger[q * 3 + k]!);

  /** Nästan lika färger får samma namn. */
  const facket = (q: number): string => fargen(q).map((tal) => Math.round(tal * 32)).join();

  /** Punkterna i kvadraten runt `q`, utan `q`. */
  const runt = (q: number, radie: number): number[] => {
    const [mx, my] = [q % bredd, Math.floor(q / bredd)];
    const ut: number[] = [];
    for (let y = Math.max(0, my - radie); y <= Math.min(hojd - 1, my + radie); y++) {
      for (let x = Math.max(0, mx - radie); x <= Math.min(bredd - 1, mx + radie); x++) if (x !== mx || y !== my) ut.push(y * bredd + x);
    }
    return ut;
  };
  const iKors = (q: number): number[] =>
    [q % bredd > 0 ? q - 1 : -1, q % bredd < bredd - 1 ? q + 1 : -1, q - bredd, q + bredd < antal ? q + bredd : -1].filter((p) => p >= 0);

  const lasFargen = (ruta: Uint8Array, q: number): void => {
    const i = q * 3;
    const tackt = tackningar[ruta[masken + i]!]!;
    tackning[q] = tackt;
    for (let k = i; k < i + 3; k++) farger[k] = tackt > 0 ? Math.min(1, ruta[k]! / 255 / tackt) : 0;
    slag[q] = tackt >= HEL ? ANNAT : Math.max(ruta[i]!, ruta[i + 1]!, ruta[i + 2]!) === 0 ? TOMT : HALV;
  };

  const utanFarg = (p: Farg): boolean => Math.max(...p) - Math.min(...p) <= FARGLOST * Math.max(...p);
  /** Snittet av det vitaste i området, eller null när inget där är ett kort. Avrundat, så att trycket inte flyttar det. */
  const vitast = ({ sida, inne }: Omrade): Farg | null => {
    const minst = Math.max(1, Math.round(MINST_VITT * sida ** 2));
    const vita = inne.flatMap((q) => (slag[q] === ANNAT && Math.max(...fargen(q)) >= LJUST / 255 && utanFarg(fargen(q)) ? [fargen(q)] : []));
    if (vita.length < minst) return null;
    vita.sort((a, b) => b[0] + b[1] + b[2] - a[0] - a[1] - a[2]);
    return farg((k) => Math.round((vita.slice(0, minst).reduce((summa, p) => summa + p[k], 0) / minst) * 32) / 32);
  };
  const harKortetsFarg = (q: number, vitt: Farg): boolean => {
    if (tackning[q]! < LASBAR || slag[q] === TOMT) return false;
    const [r, g, b] = farg((k) => farger[q * 3 + k]! / vitt[k]);
    // I en kant har friläggningen räknat bort grönt, så där säger bara rött mot blått något.
    return Math.max(r, g, b) >= I_SKUGGA && utanFarg([r, tackning[q]! < 1 ? r : g, b]);
  };

  /**
   * Delar det som inte är kort i hand och tryck. Tryck är helt omgivet av kortet. Sticker en fingertopp fram bakom kortet når den
   * kanske inte ut i ringen, och jämförs då med allt av handen där, `iRingarna`. `handen` är färgerna att jämföra med för varje punkt av
   * handen.
   */
  const delaHandOchTryck = (punkter: readonly number[], minst: number): { readonly handen: Map<number, readonly Handfarg[]>; readonly iRingarna: readonly Handfarg[] } => {
    const handen = new Map<number, readonly Handfarg[]>();
    const iRingarna: Handfarg[] = [];
    for (const forst of punkter) {
      if (slag[forst] !== ANNAT) continue;
      const stycke = [forst];
      slag[forst] = HAND;
      let omgivet = true;
      const iRingen = new Map<string, Handfarg>();
      for (const q of stycke) {
        if (iKors(q).length < 4) omgivet = false;
        if (zon[q] === I_RINGEN) {
          const ett = iRingen.get(facket(q)) ?? { farg: fargen(q), antal: 0 };
          ett.antal++;
          iRingen.set(facket(q), ett);
        }
        for (const p of iKors(q)) {
          if (slag[p] === TOMT || slag[p] === HALV) omgivet = false;
          if (slag[p] !== ANNAT || zon[p] === UTANFOR) continue;
          slag[p] = HAND;
          stycke.push(p);
        }
      }
      iRingarna.push(...iRingen.values());
      const tryck = iRingen.size === 0 && (omgivet || stycke.length <= minst);
      const attJamfora = iRingen.size > 0 ? [...iRingen.values()] : iRingarna;
      for (const q of stycke) {
        if (tryck) slag[q] = TRYCK;
        else handen.set(q, attJamfora);
      }
    }
    return { handen, iRingarna };
  };

  /** Kortets punkter. En ensam punkt i kortets färg är brus eller en blank fläck på handen. */
  const hittaKortet = ({ inne }: Omrade, vitt: Farg): void => {
    const ljusa = new Set(inne.filter((q) => tackning[q]! >= HEL && harKortetsFarg(q, vitt)));
    for (const q of ljusa) if (runt(q, 1).some((p) => ljusa.has(p))) slag[q] = KORT;
  };

  /**
   * Om något ljust ligger på handen: ett stycke kort som bara gränsar till handen, eller en bit av handen som är avskuren av något
   * ljust och därför räknades som tryck. Ett kort som bara syns i en sluten glipa mellan två fingrar går inte att skilja från det.
   */
  const ljustPaHanden = (punkter: readonly number[], minst: number, iRingarna: readonly Handfarg[], vitt: Farg): boolean => {
    const sedda = new Set<number>();
    for (const forst of punkter) {
      if (slag[forst] !== KORT || sedda.has(forst)) continue;
      const stycke = [forst];
      sedda.add(forst);
      let baraHanden = true;
      for (const q of stycke) {
        for (const p of iKors(q)) {
          if (slag[p] === TOMT || slag[p] === HALV) baraHanden = false;
          if (sedda.has(p) || (slag[p] !== KORT && slag[p] !== TRYCK)) continue;
          sedda.add(p);
          stycke.push(p);
        }
      }
      if (baraHanden && stycke.length > minst) return true;
    }
    const kanda = new Map<string, boolean>();
    const somHanden = (q: number): boolean => {
      if (slag[q] !== TRYCK) return false;
      const svar = kanda.get(facket(q)) ?? arHandens(fargen(q), iRingarna, vitt);
      kanda.set(facket(q), svar);
      return svar;
    };
    // Kanten på ett rött märke är blandad med vitt och kan likna hud, men är bara en punkt bred.
    return punkter.filter((q) => somHanden(q) && iKors(q).every(somHanden)).length > minst;
  };

  /** En kant mot det genomskinliga hör till det som är närmast. Är både hand och kort lika nära avgör färgen. */
  const delaKanten = ({ sida, inne }: Omrade, vitt: Farg): void => {
    for (let varv = Math.ceil(SUDDIG * sida); varv > 0; varv--) {
      const nya: [number, number][] = [];
      for (const q of inne) {
        if (slag[q] !== HALV) continue;
        const intill = runt(q, 1).map((p) => slag[p]!);
        const [vidHanden, somKortet] = [intill.some((vad) => vad === HAND || vad === ANNAT), harKortetsFarg(q, vitt)];
        if (intill.some((vad) => vad === KORT || vad === TRYCK) && (!vidHanden || somKortet)) nya.push([q, TRYCK]);
        else if (vidHanden && !somKortet) nya.push([q, HAND]);
      }
      if (nya.length === 0) return;
      for (const [q, vad] of nya) slag[q] = vad;
    }
  };

  /** Märker de helt täckta punkterna som ligger så nära gränsen mellan hand och kort att färgen kan vara blandad. */
  const markGransen = ({ inne }: Omrade, bred: number): void => {
    for (const q of inne) {
      if (slag[q] !== KORT || tackning[q]! < HEL) continue;
      for (const p of runt(q, bred)) {
        const langt = Math.hypot((p % bredd) - (q % bredd), Math.floor(p / bredd) - Math.floor(q / bredd)) > bred;
        if (!langt && slag[p] === HAND && tackning[p]! >= HEL) blandad[q] = blandad[p] = 1;
      }
    }
  };

  /** Handens del av en punkt vid gränsen mellan hand och kort, och kortets färg där. */
  const handensDel = (q: number, bred: number, vitt: Farg): { readonly del: number; readonly kortet: Farg } => {
    const sjalv = { del: slag[q] === HAND ? 1 : 0, kortet: vitt };
    if (!blandad[q]) return sjalv;
    const snitt = (vad: number): Farg | null => {
      const rena = runt(q, 2 * bred + 1).filter((p) => slag[p] === vad && tackning[p]! >= HEL && !blandad[p]);
      return rena.length === 0 ? null : farg((k) => rena.reduce((summa, p) => summa + farger[p * 3 + k]!, 0) / rena.length);
    };
    // I en smal glipa mellan två fingrar finns inget rent av kortet, och då gäller det vitaste i området.
    const [handen, kortet] = [snitt(HAND), snitt(KORT) ?? vitt];
    if (!handen) return sjalv;
    const led = farg((k) => handen[k] - kortet[k]);
    const fran = farg((k) => farger[q * 3 + k]! - kortet[k]);
    if (langden(led) < MINSTA_SKILLNAD) return sjalv;
    const andel = Math.min(1, Math.max(0, skalar(led, fran) / skalar(led, led)));
    // Bredvid linjen mellan färgerna är punkten ingen blandning, till exempel en skugga på kortet.
    if (langden(farg((k) => fran[k] - andel * led[k])) > langden(led) / 4) return sjalv;
    return { del: Math.min(1, Math.max(0, (andel - ANDE) / (1 - 2 * ANDE))), kortet };
  };

  /** Skuggan på det gröna fortsätter in under kortets yttersta kant, så att ingen ljus rand blir kvar mellan den och spelets kort. */
  const skugganUnder = (q: number): number => {
    const styrka = (p: number): number => tackning[p]! * Math.max(...fargen(p));
    const intill = runt(q, 1).filter((p) => zon[p] !== UTANFOR);
    const skuggor = intill.flatMap((p) => (slag[p] === TOMT ? [tackning[p]!] : []));
    return skuggor.length === 0 || styrka(q) > MEST_KORT * Math.max(...intill.map(styrka)) ? 0 : Math.min(tackning[q]!, ...skuggor);
  };

  return (ruta, omraden) => {
    if (ruta.length !== masken * 2) throw new Error('Rutan ska vara lika bred som bilden och dubbelt så hög, med masken under.');
    if (!omraden.every((horn) => horn === null || horn.flat().every(Number.isFinite))) throw new Error('Kortets hörn går inte att räkna med.');
    const ut = Uint8Array.from(ruta);
    const alla = omraden.flatMap((horn, nr) => (horn ? [lasOmradet(horn, nr, bild)] : []));
    zon.fill(UTANFOR);
    slag.fill(TOMT);
    blandad.fill(0);
    iAntal.fill(0);
    for (const { ring } of alla) for (const q of ring) zon[q] = I_RINGEN;
    // Ett område räknas aldrig som ringen till ett annat.
    for (const { inne } of alla) {
      for (const q of inne) {
        zon[q] = I_OMRADET;
        iAntal[q]!++;
      }
    }
    for (const { inne, ring } of alla) for (const q of [...inne, ...ring]) lasFargen(ruta, q);

    const synliga = alla.flatMap((ett) => {
      const vitt = vitast(ett);
      return vitt ? [{ ...ett, vitt }] : [];
    });
    for (const { sida, ring, vitt } of synliga) {
      const vita = ring.filter((q) => zon[q] === I_RINGEN && harKortetsFarg(q, vitt)).length;
      if (vita > VITT_UTANFOR * sida ** 2) return { nej: VITT_INTILL };
    }
    for (const ett of synliga) hittaKortet(ett, ett.vitt);

    const { handen, iRingarna } = delaHandOchTryck(synliga.flatMap(({ inne }) => inne), Math.min(...synliga.map(({ sida }) => FRAMMANDE * sida ** 2)));
    for (const { sida, inne, vitt } of synliga) {
      const svar = new Map<readonly Handfarg[], Map<string, boolean>>();
      let frammande = 0;
      for (const q of inne) {
        const egna = slag[q] === HAND && handen.get(q);
        // I en smal glipa mellan två fingrar lyser det gröna igenom. En större grön yta har friläggningen redan sagt nej till.
        if (!egna || farger[q * 3 + 1]! > Math.max(farger[q * 3]!, farger[q * 3 + 2]!)) continue;
        const kanda = svar.get(egna) ?? new Map<string, boolean>();
        if (kanda.size === 0 && TRYCKFARGER.some((tryck) => arHandens(tryck, egna, vitt))) return { nej: HANDEN_SOM_TRYCK };
        svar.set(egna, kanda);
        const duger = kanda.get(facket(q)) ?? arHandens(fargen(q), egna, vitt);
        kanda.set(facket(q), duger);
        if (!duger) frammande++;
      }
      if (frammande > FRAMMANDE * sida ** 2) return { nej: FARG_VID_HANDEN };
    }
    for (const { sida, inne, vitt } of synliga) if (ljustPaHanden(inne, FRAMMANDE * sida ** 2, iRingarna, vitt)) return { nej: LJUST_PA_HANDEN };
    for (const ett of synliga) delaKanten(ett, ett.vitt);

    const skriv = (q: number, tackt: number, ny: Farg): void => {
      const mask = maskUr(tackt);
      ut.set(ny.map((tal) => Math.min(ljusastFarg(mask), Math.max(0, Math.round(tal * 255)))), q * 3);
      ut.fill(mask, masken + q * 3, masken + q * 3 + 3);
    };
    const bredden = (sida: number): number => Math.max(1, Math.round(KANT * sida));
    for (const ett of synliga) markGransen(ett, bredden(ett.sida));
    const punkter = omraden.map(() => 0);
    for (const { nr, sida, inne, vitt } of synliga) {
      for (const q of inne) {
        if (zon[q] === KLAR || (slag[q] !== KORT && slag[q] !== TRYCK && slag[q] !== HAND)) continue;
        zon[q] = KLAR;
        if (slag[q] !== HAND && tackning[q]! >= HEL && iAntal[q] === 1) punkter[nr]!++;
        if (tackning[q]! < HEL) {
          if (slag[q] === TRYCK) skriv(q, skugganUnder(q), [0, 0, 0]);
          continue;
        }
        const { del, kortet } = handensDel(q, bredden(sida), vitt);
        if (del === 0) skriv(q, 0, [0, 0, 0]);
        else if (del < 1) skriv(q, del, farg((k) => farger[q * 3 + k]! - (1 - del) * kortet[k]));
      }
    }
    return { ruta: ut, punkter };
  };
}
