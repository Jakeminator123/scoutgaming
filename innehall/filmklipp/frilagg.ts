// Friläggningen: en ruta mot grönt blir bilden på svart med masken under. Ren räkning på rgb24, en ruta i taget.
//
// Ordningen: hur grön varje punkt är mot det rena gröna på sin plats, vad som hänger ihop med bakgrunden, spärren mot hål,
// kanten mellan dealern och bakgrunden, skuggan, och sist rutan. Mått i punkter gäller vid 1280 punkters bredd och följer bilden.
import { arGron } from './gront.ts';

export type Storlek = { readonly bredd: number; readonly hojd: number };
/** Del av bilden, i andelar från 0 till 1. */
export type Bilddel = { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
/**
 * Det rena gröna i ett rutnät över hela bilden, rad för rad: rött, grönt och blått per fält. Det som sparas i
 * film_takes.measured.
 */
export type RentGront = { readonly form: 1; readonly kolumner: number; readonly rader: number; readonly farger: readonly number[] };
/** Var spärren slog till, i bildens punkter. */
export type Hal = { readonly punkter: number; readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
/** `ruta` är dubbelt så hög som bilden: bilden på svart överst, masken under. */
export type Frilagd = { readonly ruta: Uint8Array; readonly hal: Hal | null };

const KOLUMNER = 32;
/** Är mindre än så av varje ruta grönt finns ingen grön bakgrund. */
const MINSTA_ANDEL = 0.05;
/** Så nära fältets grönaste punkt, i andel, ska en punkt ligga för att räknas med. Kanter och skuggor faller bort. */
const LJUSAST = 0.8;
/** Minst så stor del av fältet ska vara ljusast, annars är det brus eller en smal kant. */
const MINST_I_FALTET = 0.02;
/** Är fältet svagare än så mot det vanliga fältet är det något annat än skärmen, och färgen tas från fälten intill. */
const SVAGT_FALT = 0.4;
/** Så mycket får skärmens ljus sjunka från ett fält till nästa. Sjunker det fortare är det en skugga. */
const LJUSFALL = 0.03;
/** Är fältet mörkare än så mot det som ligger runt om har en skugga legat där hela tagningen. */
const STILLA_SKUGGA = 0.88;

/** Skiljer rutans ljus sig mindre än så från tagningens är det brus. Från det dubbla räknas skillnaden helt. */
const LJUSBRUS = 0.02;
/** Rutans ljus läses där skärmen är som ljusast, så att en stor skugga inte räknas som ett mörkare ljus. */
const LJUSASTE_DELEN = 0.8;
const LJUSRUTA = 16;
/** Syns skärmen i en mindre del av bilden än så går rutans ljus inte att läsa. */
const LJUSET_MINST = 0.05;

/** Mindre grönt än så är dealerns egen färg. */
const LAGST = 0.12;
/** Från den här andelen av det rena gröna är punkten bakgrund, om också rött är litet. */
const TYDLIGT = 0.5;
/** Så mycket rött mot grönt, utöver det rena grönas, är fortfarande skärmens ljus. Vid det andra talet är det tyg eller hud. */
const [ROTT_SOM_SKARMEN, ROTT_SOM_TYG] = [0.15, 0.35];
/** Så mycket får rött och blått mot grönt skilja sig från det rena gröna i skärmens egen ton. En skugga ändrar inte tonen. */
const TON = 0.12;
/** Grönt i en annan ton som fyller nästan hela en ruta med den här radien är ett plagg. Smalare är det en suddig kant. */
const PLAGG_RADIE = 6;

/** Inom så många punkter från bakgrunden är färgen nästan alltid blandad. */
const KANT_IN = 2;
/** Så långt når en kant som är suddig av fart. Från det första talet blir täckningen helare, och vid det andra är den hel. */
const [KANT_SUDDIG, KANT_UT] = [4, 6];
/** Längre bort än så letas ingen färg att räkna kanten mot. */
const FARG_INTILL = 18;
/** Ligger dealerns färg och det gröna närmare varandra än så går det inte att räkna var punkten ligger mellan dem. */
const MINSTA_SKILLNAD = 50;
/** Så nära ändarna räknas täckningen som ingen eller hel, så att brus inte syns. */
const ANDE = 0.05;

const SKUGGA_RADIE = 4;
/** Svagare än det första är brus. Från det andra räknas skuggan helt. */
const [SKUGGA_BRUS, SKUGGA_HEL] = [0.05, 0.12];
/** Till knät är skuggan som i filmen. Därefter planar den ut mot taket. */
const [SKUGGA_KNA, SKUGGA_TAK] = [0.4, 0.6];

const HAL_PUNKTER = 30;
/** Mörkgrönt som fyller nästan hela en ruta med den här radien är bredare än en kontaktskugga. */
const KONTAKT_RADIE = 12;
const FYLLD = 0.85;

/** Kurvan som medMask i visning/scen3d/filmyta.ts läser masken genom: smoothstep(0.02, 0.98). Ändras den ändras den här. */
const [KURVA_FRAN, KURVA_TILL] = [0.02, 0.98];

const inom = (tal: number, minst: number, mest: number): number => Math.min(mest, Math.max(minst, tal));
const gronhet = (r: number, g: number, b: number): number => g - Math.max(r, b);
const ljus = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Säger om två gröna färger har samma ton, hur ljusa de än är. `i` och `j` är platserna för deras röda tal. */
const sammaTon = (a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): boolean =>
  Math.abs(a[i]! / a[i + 1]! - b[j]! / b[j + 1]!) <= TON && Math.abs(a[i + 2]! / a[i + 1]! - b[j + 2]! / b[j + 1]!) <= TON;

/** Rutans ljus mot tagningens, utan bruset. */
function utanLjusbrus(kvot: number): number {
  const skillnad = kvot - 1;
  return 1 + skillnad * inom(Math.abs(skillnad) / LJUSBRUS - 1, 0, 1);
}

function provaStorlek({ bredd, hojd }: Storlek): void {
  if (!Number.isSafeInteger(bredd) || !Number.isSafeInteger(hojd) || bredd < 1 || hojd < 1) throw new Error('Bildens bredd och höjd ska vara hela tal över 0.');
}
function provaRuta(ruta: Uint8Array, { bredd, hojd }: Storlek): void {
  if (ruta.length !== bredd * hojd * 3) throw new Error('Rutan har inte samma storlek som bilden.');
}

/**
 * Fälten i skärmens egen ton, som är den ton där det finns mest grönt. Skugga och ljusfall ändrar inte tonen, så ett fält i en
 * annan ton är till exempel ett plagg, även när det täcker fältet hela tagningen och når bildens kant.
 */
function iSkarmensTon(farger: Float64Array, styrka: Float64Array, kanda: readonly number[]): Set<number> {
  let [skarmen, mest]: [readonly number[], number] = [[], 0];
  for (const falt of kanda) {
    const lika = kanda.filter((q) => sammaTon(farger, q * 3, farger, falt * 3));
    const gront = lika.reduce((summa, q) => summa + styrka[q]!, 0);
    if (gront > mest) [skarmen, mest] = [lika, gront];
  }
  return new Set(skarmen);
}

/**
 * Fälten där en skugga har legat still hela tagningen: de är tydligt mörkare än skärmen runt om. Når det mörka bildens kant är
 * det skärmens eget ljus, till exempel ett bord som är mörkare än väggen. `styrka` är fältens grönhet.
 */
function stillaSkugga(styrka: Float64Array, kanda: ReadonlySet<number>, kolumner: number): Set<number> {
  const rader = styrka.length / kolumner;
  const intill = (falt: number): number[] => {
    const [kolumn, rad] = [falt % kolumner, Math.floor(falt / kolumner)];
    return [kolumn > 0 ? falt - 1 : -1, kolumn < kolumner - 1 ? falt + 1 : -1, rad > 0 ? falt - kolumner : -1, rad < rader - 1 ? falt + kolumner : -1];
  };
  // Det ljusaste fält man måste över på den mörkaste vägen till bildens kant.
  const kanten = new Float64Array(styrka.length).fill(Infinity);
  for (let andrat = true; andrat; ) {
    andrat = false;
    for (const falt of kanda) {
      const vagen = Math.min(...intill(falt).map((q) => (q < 0 ? 0 : kanten[q]!)));
      const nytt = Math.max(styrka[falt]!, vagen);
      if (nytt >= kanten[falt]!) continue;
      kanten[falt] = nytt;
      andrat = true;
    }
  }
  const skuggan = new Set<number>();
  for (const falt of kanda) {
    let runtom = 0;
    for (const q of kanda) {
      const langd = Math.hypot((q % kolumner) - (falt % kolumner), Math.floor(q / kolumner) - Math.floor(falt / kolumner));
      runtom = Math.max(runtom, styrka[q]! * (1 - LJUSFALL) ** langd);
    }
    if (styrka[falt]! < STILLA_SKUGGA * Math.min(kanten[falt]!, runtom)) skuggan.add(falt);
  }
  // Mitten av en bred skugga ligger långt från det ljusa, men är inte ljusare än skuggan intill. En mängd går igenom också det som läggs till.
  for (const falt of skuggan) {
    for (const q of intill(falt)) {
      if (kanda.has(q) && styrka[q]! < kanten[q]! && styrka[q]! <= styrka[falt]! * (1 + LJUSBRUS / 2)) skuggan.add(q);
    }
  }
  // Skuggans mjuka kant går ut i fälten intill. Tas de inte med blir det ljus som skuggan mäts mot för mörkt.
  const mjukKant: number[] = [];
  for (const falt of skuggan) mjukKant.push(...intill(falt).filter((q) => kanda.has(q) && styrka[q]! < kanten[q]! * (1 - LJUSBRUS)));
  for (const falt of mjukKant) skuggan.add(falt);
  return skuggan;
}

/** Tar en ruta i taget, så att en lång tagning ryms i minnet. Null när filmen inte har någon grön bakgrund. */
export function skapaGronmatning(bild: Storlek): { lagg(ruta: Uint8Array): void; klar(): RentGront | null } {
  provaStorlek(bild);
  const { bredd, hojd } = bild;
  const kolumner = Math.min(KOLUMNER, bredd);
  const rader = inom(Math.round((kolumner * hojd) / bredd), 1, hojd);
  const antal = kolumner * rader;
  const farger = new Float64Array(antal * 3);
  /** Grönheten i den ljusaste färg fältet har haft. 0 där inget grönt har synts. */
  const bast = new Float64Array(antal);
  /** Grönheten när fältet syntes första gången. Rutans ljus räknas mot den, för mot den ljusaste skulle bruset krypa uppåt. */
  const forsta = new Float64Array(antal);
  const rutansFarger = new Float64Array(antal * 3);
  const rutansStyrka = new Float64Array(antal);
  let storstaAndel = 0;

  /** Fältens ljusaste gröna i rutan. Svarar med hur många punkter som är gröna. */
  const lasRutan = (ruta: Uint8Array): number => {
    let grona = 0;
    for (let falt = 0; falt < antal; falt++) {
      const [kolumn, rad] = [falt % kolumner, Math.floor(falt / kolumner)];
      const [x0, x1] = [Math.floor((kolumn * bredd) / kolumner), Math.floor(((kolumn + 1) * bredd) / kolumner)];
      const [y0, y1] = [Math.floor((rad * hojd) / rader), Math.floor(((rad + 1) * hojd) / rader)];
      let mest = 0;
      for (let y = y0; y < y1; y++) {
        for (let i = (y * bredd + x0) * 3; i < (y * bredd + x1) * 3; i += 3) {
          if (!arGron(ruta, i)) continue;
          grona++;
          mest = Math.max(mest, gronhet(ruta[i]!, ruta[i + 1]!, ruta[i + 2]!));
        }
      }
      rutansStyrka[falt] = 0;
      if (mest === 0) continue;
      let [r, g, b, n] = [0, 0, 0, 0];
      for (let y = y0; y < y1; y++) {
        for (let i = (y * bredd + x0) * 3; i < (y * bredd + x1) * 3; i += 3) {
          if (!arGron(ruta, i) || gronhet(ruta[i]!, ruta[i + 1]!, ruta[i + 2]!) < LJUSAST * mest) continue;
          r += ruta[i]!;
          g += ruta[i + 1]!;
          b += ruta[i + 2]!;
          n++;
        }
      }
      if (n < MINST_I_FALTET * (x1 - x0) * (y1 - y0)) continue;
      rutansStyrka[falt] = gronhet(r, g, b) / n;
      rutansFarger.set([r / n, g / n, b / n], falt * 3);
    }
    return grona;
  };

  return {
    lagg(ruta) {
      provaRuta(ruta, bild);
      storstaAndel = Math.max(storstaAndel, lasRutan(ruta) / (bredd * hojd));
      // Hela rutans ljus räknas bort: mittenvärdet av fälten mot vad de var från början. En skugga som flyttar sig rör färre än hälften.
      const kvoter: number[] = [];
      let sedda = 0;
      for (const [falt, forr] of forsta.entries()) {
        if (forr === 0) continue;
        sedda++;
        if (rutansStyrka[falt]! > 0) kvoter.push(rutansStyrka[falt]! / forr);
      }
      if (kvoter.length < sedda / 4) return;
      const ljuset = utanLjusbrus(kvoter.sort((a, b) => a - b)[kvoter.length >> 1] ?? 1);
      for (let falt = 0; falt < antal; falt++) {
        const styrka = rutansStyrka[falt]! / ljuset;
        if (styrka <= bast[falt]!) continue;
        if (forsta[falt] === 0) forsta[falt] = styrka;
        bast[falt] = styrka;
        for (const k of [0, 1, 2]) farger[falt * 3 + k] = rutansFarger[falt * 3 + k]! / ljuset;
      }
    },
    klar() {
      const matta = bast.filter((styrka) => styrka > 0).sort();
      if (storstaAndel < MINSTA_ANDEL || matta.length === 0) return null;
      const lagst = SVAGT_FALT * matta[matta.length >> 1]!;
      const ut = farger.slice();
      const kanda = iSkarmensTon(farger, bast, [...bast.keys()].filter((falt) => bast[falt]! >= lagst));
      for (const falt of stillaSkugga(bast, kanda, kolumner)) kanda.delete(falt);
      // Ett fält utan färg får snittet av de kända intill, varv för varv utåt.
      while (kanda.size < antal) {
        const nya: number[] = [];
        for (let falt = 0; falt < antal; falt++) {
          if (kanda.has(falt)) continue;
          const [kolumn, rad] = [falt % kolumner, Math.floor(falt / kolumner)];
          const summa = [0, 0, 0];
          let n = 0;
          for (let y = Math.max(0, rad - 1); y <= Math.min(rader - 1, rad + 1); y++) {
            for (let x = Math.max(0, kolumn - 1); x <= Math.min(kolumner - 1, kolumn + 1); x++) {
              const intill = y * kolumner + x;
              if (!kanda.has(intill)) continue;
              for (const k of [0, 1, 2]) summa[k]! += ut[intill * 3 + k]!;
              n++;
            }
          }
          if (n === 0) continue;
          ut.set(summa.map((tal) => tal / n), falt * 3);
          nya.push(falt);
        }
        for (const falt of nya) kanda.add(falt);
      }
      return { form: 1, kolumner, rader, farger: Array.from(ut, (tal) => Math.min(255, Math.round(tal))) };
    },
  };
}

function provaGront({ form, kolumner, rader, farger }: RentGront): void {
  const matt = Number.isSafeInteger(kolumner) && Number.isSafeInteger(rader) && kolumner > 0 && rader > 0;
  if (form !== 1 || !matt || farger.length !== kolumner * rader * 3) throw new Error('Mätningen av det gröna har fel antal tal.');
  for (let i = 0; i < farger.length; i += 3) {
    const [r, g, b] = [farger[i]!, farger[i + 1]!, farger[i + 2]!];
    if (!(Math.min(r, b) >= 0 && g <= 255 && gronhet(r, g, b) > 0)) throw new Error('Mätningen av det gröna har en färg som inte är grön.');
  }
}

/** Det rena gröna i varje punkt, mjukt mellan fältens mitt. */
function rentIVarjePunkt({ kolumner, rader, farger }: RentGront, { bredd, hojd }: Storlek, del: Bilddel): Float32Array {
  const ut = new Float32Array(bredd * hojd * 3);
  const mellan = (andel: number, antal: number): readonly [number, number, number] => {
    const lage = inom(andel * antal - 0.5, 0, antal - 1);
    const forst = Math.floor(lage);
    return [forst, Math.min(antal - 1, forst + 1), lage - forst];
  };
  for (let y = 0; y < hojd; y++) {
    const [r0, r1, v] = mellan(del.y + ((y + 0.5) / hojd) * del.hojd, rader);
    for (let x = 0; x < bredd; x++) {
      const [k0, k1, u] = mellan(del.x + ((x + 0.5) / bredd) * del.bredd, kolumner);
      for (let k = 0; k < 3; k++) {
        const farg = (rad: number, kolumn: number): number => farger[(rad * kolumner + kolumn) * 3 + k]!;
        ut[(y * bredd + x) * 3 + k] = (farg(r0, k0) * (1 - u) + farg(r0, k1) * u) * (1 - v) + (farg(r1, k0) * (1 - u) + farg(r1, k1) * u) * v;
      }
    }
  }
  return ut;
}

/** Maskens värde för varje täckning, 0 till 255, och den ljusaste färg som ryms i täckningen när ytan har läst masken. */
function maskkurvan(): { readonly mask: Uint8Array; readonly tak: Uint8Array } {
  const mask = new Uint8Array(256);
  const tak = new Uint8Array(256);
  for (let i = 1; i < 256; i++) {
    const baklanges = 0.5 - Math.sin(Math.asin(1 - (2 * i) / 255) / 3);
    mask[i] = i === 255 ? 255 : Math.round((KURVA_FRAN + (KURVA_TILL - KURVA_FRAN) * baklanges) * 255);
    const t = inom((mask[i]! / 255 - KURVA_FRAN) / (KURVA_TILL - KURVA_FRAN), 0, 1);
    tak[i] = Math.floor(t * t * (3 - 2 * t) * 255 + 1e-6);
  }
  return { mask, tak };
}

/** Avstånden räknas i femtedelar av en punkt: 5 rakt och 7 snett. */
const STEG = 5;
const SNETT = 7;
const LANGT = 60_000;

/**
 * Vad punkten är. `MORKT`, `TYDLIG` och `ANNAN_TON` är bara färgen, och den sista är tydligt grön i en annan ton än skärmen.
 * `BAKGRUND` hänger ihop med något tydligt, och `PLAGG` har spärren tagit.
 */
const [DEALER, MORKT, TYDLIG, ANNAN_TON, BAKGRUND, PLAGG] = [0, 1, 2, 3, 4, 5];

/**
 * `del` är den del av tagningens bild som rutorna visar, och är hela bilden om den saknas. Bredd och höjd ska vara jämna tal.
 */
export function skapaFrilaggning(gront: RentGront, bild: Storlek, del: Bilddel = { x: 0, y: 0, bredd: 1, hojd: 1 }): (ruta: Uint8Array) => Frilagd {
  provaStorlek(bild);
  const { bredd, hojd } = bild;
  if (bredd % 2 !== 0 || hojd % 2 !== 0) throw new Error('Bildens bredd och höjd ska vara jämna tal.');
  provaGront(gront);
  const ryms = (fran: number, langd: number): boolean => fran >= 0 && langd > 0 && fran + langd <= 1 + 1e-9;
  if (!ryms(del.x, del.bredd) || !ryms(del.y, del.hojd)) throw new Error('Delen ligger utanför bilden.');

  const antal = bredd * hojd;
  const skala = bredd / del.bredd / 1280;
  const punkter = (vid1280: number): number => Math.max(1, Math.round(vid1280 * skala));
  const [kantIn, kantSuddig, kantUt] = [Math.max(1, KANT_IN * skala) * STEG, Math.max(1, KANT_SUDDIG * skala) * STEG, Math.max(2, KANT_UT * skala) * STEG];
  const intill = Math.max(3, FARG_INTILL * skala) * STEG;
  const halGrans = HAL_PUNKTER * skala * skala;
  const [plaggradie, kontakt] = [punkter(PLAGG_RADIE), punkter(KONTAKT_RADIE)];
  const rent = rentIVarjePunkt(gront, bild, del);
  const { mask, tak } = maskkurvan();

  const gron = new Float32Array(antal);
  const slag = new Uint8Array(antal);
  const urval = new Uint8Array(antal);
  const ko = new Int32Array(antal);
  const tillBakgrund = new Uint16Array(antal);
  const tillDealer = new Uint16Array(antal);
  const avstand = new Uint16Array(antal);
  const narmastBakgrund = new Int32Array(antal);
  const narmastDealer = new Int32Array(antal);
  const skugga = new Float32Array(antal);
  const vikt = new Float32Array(antal);
  const mellansteg = new Float32Array(antal);
  const kolumnsumma = new Float64Array(bredd);

  /** Går från punkterna som står först i kön till grannarna som `ta` säger ja till. Svarar med hur många som står i kön sedan. */
  const sprid = (fran: number, ta: (q: number) => boolean): number => {
    let slut = fran;
    const prova = (q: number): void => {
      if (ta(q)) ko[slut++] = q;
    };
    for (let i = 0; i < slut; i++) {
      const q = ko[i]!;
      const x = q % bredd;
      if (x > 0) prova(q - 1);
      if (x < bredd - 1) prova(q + 1);
      if (q >= bredd) prova(q - bredd);
      if (q < antal - bredd) prova(q + bredd);
    }
    return slut;
  };

  /**
   * Avståndet från varje punkt till den närmaste i urvalet, och vilken den är. En punkt med 2 i urvalet är en nödlösning: den
   * räknas som längre bort än den är. Bildens kant räknas inte.
   */
  const matAvstand = (ut: Uint16Array, plats: Int32Array): void => {
    for (let q = 0; q < antal; q++) {
      ut[q] = urval[q] === 1 ? 0 : urval[q] === 2 ? 2 * kantUt : LANGT;
      plats[q] = urval[q] ? q : -1;
    }
    // Först uppifrån och sedan nerifrån. Varje svep läser grannen bakom och de tre i raden som redan är räknad.
    for (const at of [-1, 1]) {
      let q = at < 0 ? 0 : antal - 1;
      for (let y = 0; y < hojd; y++) {
        const rad = y > 0 ? at * bredd : 0;
        for (let x = 0; x < bredd; x++, q -= at) {
          let kortast = ut[q]!;
          if (kortast === 0) continue;
          let via = q;
          if (x > 0 && ut[q + at]! + STEG < kortast) kortast = ut[(via = q + at)]! + STEG;
          if (rad !== 0) {
            const over = q + rad;
            if (ut[over]! + STEG < kortast) kortast = ut[(via = over)]! + STEG;
            if (x > 0 && ut[over + at]! + SNETT < kortast) kortast = ut[(via = over + at)]! + SNETT;
            if (x < bredd - 1 && ut[over - at]! + SNETT < kortast) kortast = ut[(via = over - at)]! + SNETT;
          }
          if (via === q) continue;
          ut[q] = kortast;
          plats[q] = plats[via]!;
        }
      }
    }
  };

  /** Summan i en ruta med radien runt varje punkt. Det som ligger utanför bilden är 0. */
  const summera = (falt: Float32Array, radie: number): void => {
    for (let y = 0; y < hojd; y++) {
      const rad = y * bredd;
      let summa = 0;
      for (let x = 0; x < Math.min(radie, bredd); x++) summa += falt[rad + x]!;
      for (let x = 0; x < bredd; x++) {
        if (x + radie < bredd) summa += falt[rad + x + radie]!;
        if (x > radie) summa -= falt[rad + x - radie - 1]!;
        mellansteg[rad + x] = summa;
      }
    }
    kolumnsumma.fill(0);
    for (let q = 0; q < Math.min(radie, hojd) * bredd; q++) kolumnsumma[q % bredd]! += mellansteg[q]!;
    for (let y = 0; y < hojd; y++) {
      for (let x = 0; x < bredd; x++) {
        if (y + radie < hojd) kolumnsumma[x]! += mellansteg[(y + radie) * bredd + x]!;
        if (y > radie) kolumnsumma[x]! -= mellansteg[(y - radie - 1) * bredd + x]!;
        falt[y * bredd + x] = kolumnsumma[x]!;
      }
    }
  };

  const skarmensTon = (ruta: Uint8Array, i: number): boolean => sammaTon(ruta, i, rent, i);

  /** Hur ljus rutan är mot det rena gröna. Kameran kan ändra ljuset mitt i en tagning, och det är ingen skugga. */
  let ljuset = 1;
  const ljusruta = punkter(LJUSRUTA);
  const matLjuset = (ruta: Uint8Array): void => {
    const kvoter: number[] = [];
    let rutor = 0;
    for (let y0 = 0; y0 + ljusruta <= hojd; y0 += ljusruta) {
      for (let x0 = 0; x0 + ljusruta <= bredd; x0 += ljusruta) {
        let [nu, rena, n] = [0, 0, 0];
        for (let y = y0; y < y0 + ljusruta; y++) {
          for (let i = (y * bredd + x0) * 3; i < (y * bredd + x0 + ljusruta) * 3; i += 3) {
            if (!arGron(ruta, i) || !skarmensTon(ruta, i)) continue;
            nu += ljus(ruta[i]!, ruta[i + 1]!, ruta[i + 2]!);
            rena += ljus(rent[i]!, rent[i + 1]!, rent[i + 2]!);
            n++;
          }
        }
        rutor++;
        if (n >= 0.9 * ljusruta * ljusruta) kvoter.push(nu / rena);
      }
    }
    kvoter.sort((a, b) => a - b);
    ljuset = kvoter.length === 0 || kvoter.length < LJUSET_MINST * rutor ? 1 : utanLjusbrus(kvoter[Math.floor(LJUSASTE_DELEN * (kvoter.length - 1))]!);
  };

  /** Hur grön varje punkt är, och vad färgen ensam säger. */
  const lasFargen = (ruta: Uint8Array): void => {
    for (let q = 0, i = 0; q < antal; q++, i += 3) {
      const [r, g, b] = [ruta[i]!, ruta[i + 1]!, ruta[i + 2]!];
      const matt = gronhet(r, g, b);
      slag[q] = DEALER;
      gron[q] = 0;
      if (matt <= 0) continue;
      const rentG = rent[i + 1]!;
      const rentMatt = gronhet(rent[i]!, rentG, rent[i + 2]!);
      const motSkarmen = matt / (rentMatt * ljuset);
      const rott = r / g - rent[i]! / rentG;
      const somSkarmen = inom((ROTT_SOM_TYG - rott) / (ROTT_SOM_TYG - ROTT_SOM_SKARMEN), 0, 1);
      // I skugga är det gröna lika grönt mot sitt eget ljus. I det nästan svarta är ett par steg bara brus.
      const motLjuset = g > 24 || matt >= 5 ? (somSkarmen * (matt / g)) / (rentMatt / rentG) : 0;
      gron[q] = Math.min(1, Math.max(motSkarmen, motLjuset));
      if (somSkarmen < 0.5 || gron[q]! < TYDLIGT) continue;
      slag[q] = motSkarmen < TYDLIGT ? MORKT : skarmensTon(ruta, i) ? TYDLIG : ANNAN_TON;
    }
  };

  /** Bakgrunden är det tydligt gröna och det mörkgröna som hänger ihop med det. */
  const hittaBakgrund = (): void => {
    let n = 0;
    for (let q = 0; q < antal; q++) if (slag[q] === TYDLIG || slag[q] === ANNAN_TON) ko[n++] = q;
    sprid(n, (q) => {
      if (slag[q] !== MORKT) return false;
      slag[q] = BAKGRUND;
      return true;
    });
  };

  /** Lägger ihop det som spärren hittar. */
  const samlaHal = () => {
    let [n, x0, y0, x1, y1] = [0, bredd, hojd, -1, -1];
    return {
      lagg(langd: number): void {
        for (let i = 0; i < langd; i++) {
          const [x, y] = [ko[i]! % bredd, Math.floor(ko[i]! / bredd)];
          [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
        }
        n += langd;
      },
      svar: (): Hal | null => (n === 0 ? null : { punkter: n, x: x0, y: y0, bredd: x1 - x0 + 1, hojd: y1 - y0 + 1 }),
    };
  };
  type Halsamling = ReturnType<typeof samlaHal>;

  /** Gör det av slaget `vad` som är bredare än rutan med radien till ett plagg, som får stå kvar, med det som hänger ihop med det. */
  const hittaPlagg = (hal: Halsamling, vad: number, radie: number): void => {
    let summa = 0;
    for (let q = 0; q < antal; q++) {
      vikt[q] = slag[q] === vad ? 1 : 0;
      summa += vikt[q]!;
    }
    // I bildens hörn ryms bara en fjärdedel av rutan.
    if (summa < FYLLD * (radie + 1) ** 2) return;
    summera(vikt, radie);
    let n = 0;
    for (let y = 0, q = 0; y < hojd; y++) {
      const hoga = Math.min(hojd - 1, y + radie) - Math.max(0, y - radie) + 1;
      for (let x = 0; x < bredd; x++, q++) {
        const breda = Math.min(bredd - 1, x + radie) - Math.max(0, x - radie) + 1;
        if (slag[q] !== vad || vikt[q]! < FYLLD * breda * hoga) continue;
        slag[q] = PLAGG;
        ko[n++] = q;
      }
    }
    n = sprid(n, (q) => {
      if (slag[q] !== vad) return false;
      slag[q] = PLAGG;
      return true;
    });
    hal.lagg(n);
  };

  /** Grönt längre in i dealern än kanten, i ett stycke som är större än gränsen. */
  const hittaGrontInne = (hal: Halsamling): void => {
    const inne = (q: number): boolean => gron[q]! >= TYDLIGT && slag[q] !== PLAGG && tillBakgrund[q]! > kantUt;
    urval.fill(0);
    const ta = (q: number): boolean => {
      if (urval[q] || !inne(q)) return false;
      urval[q] = 1;
      return true;
    };
    for (let q = 0; q < antal; q++) {
      if (!ta(q)) continue;
      ko[0] = q;
      const n = sprid(1, ta);
      if (n > halGrans) hal.lagg(n);
    }
  };

  const valj = (ta: (q: number) => boolean | 2): void => {
    for (let q = 0; q < antal; q++) urval[q] = Number(ta(q));
  };
  const arBakgrund = (q: number): boolean => slag[q] === TYDLIG || slag[q] === ANNAN_TON || slag[q] === BAKGRUND;
  const helBakgrund = (q: number): boolean => arBakgrund(q) && tillDealer[q]! > kantIn;
  /** Dealerns egen färg. I ett smalt finger når ingen punkt så långt in, och då duger en som inte är grön. */
  const helDealer = (q: number): boolean | 2 => tillBakgrund[q]! > kantUt || (tillBakgrund[q]! > kantIn && gron[q]! <= LAGST && 2);

  /** Hur mörkt det gröna är mot det rena, jämnat över ytan. Svaret ligger i `skugga`, från 0 till taket. */
  const raknaSkuggan = (ruta: Uint8Array): void => {
    for (let q = 0, i = 0; q < antal; q++, i += 3) {
      // Närmast dealern är färgen blandad. Den räknas bara där inget renare finns intill, som i en smal glipa.
      vikt[q] = !arBakgrund(q) ? 0 : tillDealer[q]! > kantIn ? 1 : 1e-3;
      skugga[q] = vikt[q]! === 0 ? 0 : vikt[q]! * (1 - ljus(ruta[i]!, ruta[i + 1]!, ruta[i + 2]!) / (ljuset * ljus(rent[i]!, rent[i + 1]!, rent[i + 2]!)));
    }
    const radie = punkter(SKUGGA_RADIE);
    summera(skugga, radie);
    summera(vikt, radie);
    for (let q = 0; q < antal; q++) {
      const morkt = vikt[q]! > 5e-4 ? inom(skugga[q]! / vikt[q]!, 0, 1) : 0;
      const utanBrus = morkt * inom((morkt - SKUGGA_BRUS) / (SKUGGA_HEL - SKUGGA_BRUS), 0, 1);
      const over = SKUGGA_TAK - SKUGGA_KNA;
      skugga[q] = utanBrus <= SKUGGA_KNA ? utanBrus : SKUGGA_KNA + over * (1 - Math.exp((SKUGGA_KNA - utanBrus) / over));
    }
  };

  const fargradie = punkter(1);
  /** Snittet av rutans färg runt `mitt`, bland punkterna som `ta` säger ja till. `mitt` är alltid en av dem. */
  const fargVid = (ruta: Uint8Array, mitt: number, ta: (q: number) => boolean, ut: Float64Array): void => {
    const [mx, my] = [mitt % bredd, Math.floor(mitt / bredd)];
    let n = 0;
    ut.fill(0);
    for (let y = Math.max(0, my - fargradie); y <= Math.min(hojd - 1, my + fargradie); y++) {
      for (let x = Math.max(0, mx - fargradie); x <= Math.min(bredd - 1, mx + fargradie); x++) {
        const q = y * bredd + x;
        if (!ta(q)) continue;
        for (let k = 0; k < 3; k++) ut[k]! += ruta[q * 3 + k]!;
        n++;
      }
    }
    for (let k = 0; k < 3; k++) ut[k]! /= n;
  };
  const bakom = new Float64Array(3);
  const egen = new Float64Array(3);

  /**
   * Dealerns täckning i en punkt i kanten: var färgen ligger på linjen mellan det gröna intill och dealerns färg intill. Går det
   * inte att räkna så avgör grönheten. `bakom` får det grönas färg, och `egen` dealerns om den finns.
   */
  const tackningen = (ruta: Uint8Array, q: number): number => {
    const [b, d] = [narmastBakgrund[q]!, narmastDealer[q]!];
    if (b >= 0 && avstand[q]! <= intill) fargVid(ruta, b, helBakgrund, bakom);
    else for (let k = 0; k < 3; k++) bakom[k] = ljuset * rent[q * 3 + k]!;
    const efterGront = 1 - inom((gron[q]! - LAGST) / (1 - 2 * LAGST), 0, 1);
    if (d < 0) {
      egen.fill(0);
      return efterGront;
    }
    fargVid(ruta, d, (p) => tillBakgrund[p]! >= tillBakgrund[d]!, egen);
    let [langs, langd2] = [0, 0];
    for (let k = 0; k < 3; k++) {
      const led = egen[k]! - bakom[k]!;
      langs += (ruta[q * 3 + k]! - bakom[k]!) * led;
      langd2 += led * led;
    }
    if (langd2 < MINSTA_SKILLNAD ** 2) return efterGront;
    const andel = inom(langs / langd2, 0, 1);
    let bredvid2 = 0;
    for (let k = 0; k < 3; k++) bredvid2 += (ruta[q * 3 + k]! - bakom[k]! - andel * (egen[k]! - bakom[k]!)) ** 2;
    // Längre in är en färg bredvid linjen oftare en skugga på dealern än en blandning.
    const slack = tillBakgrund[q]! > kantIn ? langd2 / 64 : langd2 / 16;
    return bredvid2 > Math.max(144, slack) ? efterGront : inom((andel - ANDE) / (1 - 2 * ANDE), 0, 1);
  };

  return (ruta) => {
    provaRuta(ruta, bild);
    const hal = samlaHal();
    matLjuset(ruta);
    lasFargen(ruta);
    hittaPlagg(hal, ANNAN_TON, plaggradie);
    hittaBakgrund();
    // Mörkgrönt som hänger ihop med skärmen och är bredare än en kontaktskugga är troligen ett plagg.
    hittaPlagg(hal, BAKGRUND, kontakt);
    valj(arBakgrund);
    matAvstand(tillBakgrund, narmastBakgrund);
    valj((q) => !arBakgrund(q));
    matAvstand(tillDealer, narmastDealer);
    hittaGrontInne(hal);
    valj(helDealer);
    matAvstand(avstand, narmastDealer);
    for (let q = 0; q < antal; q++) if (avstand[q]! > intill) narmastDealer[q] = -1;
    valj(helBakgrund);
    matAvstand(avstand, narmastBakgrund);
    raknaSkuggan(ruta);

    const ut = new Uint8Array(antal * 6);
    for (let q = 0, i = 0; q < antal; q++, i += 3) {
      const m = antal * 3 + i;
      const langtIn = tillBakgrund[q]!;
      const kvar = arBakgrund(q) ? 1 : inom((kantUt - langtIn) / (kantUt - kantSuddig), 0, 1);
      if (kvar === 0) {
        ut[i] = ruta[i]!;
        ut[i + 1] = ruta[i + 1]!;
        ut[i + 2] = ruta[i + 2]!;
        ut[m] = ut[m + 1] = ut[m + 2] = 255;
        continue;
      }
      const dealern = helBakgrund(q) ? 0 : 1 - (1 - tackningen(ruta, q)) * kvar;
      const hel = Math.round((1 - (1 - dealern) * (1 - skugga[q]!)) * 255);
      ut[m] = ut[m + 1] = ut[m + 2] = mask[hel]!;
      if (dealern === 0) continue;
      // Det gröna som lyste igenom räknas bort. Mer grönt än dealern själv har intill är sken från skärmen.
      const farg = (k: number): number => ruta[i + k]! - (1 - dealern) * bakom[k]!;
      const [r, b] = [farg(0), farg(2)];
      const mestGront = Math.max(r, b, 0) + dealern * Math.max(0, gronhet(egen[0]!, egen[1]!, egen[2]!));
      const mest = Math.min(tak[hel]!, dealern * 255);
      ut[i] = inom(Math.round(r), 0, mest);
      ut[i + 1] = inom(Math.round(Math.min(farg(1), mestGront)), 0, mest);
      ut[i + 2] = inom(Math.round(b), 0, mest);
    }
    return { ruta: ut, hal: hal.svar() };
  };
}
