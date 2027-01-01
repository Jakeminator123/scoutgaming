// Rutorna ritas i minnet och friläggs på riktigt. Varje punkt är snittet av 16 prov, och ritningen minns hur stor del av den som
// är kort och hand: det är facit. Allt är påhittat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fyrhorning, Kamera, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { kallkort, overlapp } from '@scout/innehall-rorelser/prov/provspar';
import { kortomraden, skapaKorthal, type Kortruta } from '../filmkort.ts';
import type { Kortspar } from '../format.ts';
import { skapaFrilaggning, type Storlek } from '../frilagg.ts';
import { kortsparUrKnutar } from '../kortspar.ts';
import { landningen, medLandningen } from '../strecken.ts';
import type { Snitt } from '../tagning.ts';

type Farg = readonly [number, number, number];
/** Var på kortet ett ställe är: 0 till 1 tvärs och längs. */
type Tryck = (u: number, v: number) => Farg | null;
type Hand = { readonly farg: Farg; readonly naglar?: Farg; readonly ring?: Farg; readonly manschett?: Farg; readonly form?: readonly Finger[]; readonly bakom?: Finger };
/** Ett streck med rund ände: från, till och radien. */
type Finger = readonly [number, number, number, number, number];
type Scen = { readonly kort?: Kortruta; readonly fler?: readonly Kortruta[]; readonly tryck?: Tryck; readonly hand?: Hand; readonly skugga?: number; readonly kortskugga?: boolean };

const GRON: Farg = [20, 180, 30];
const VITT: Farg = [246, 245, 240];
const SVART: Farg = [24, 24, 28];
/** 320 punkter är lika tätt som 1280 över hela bilden. */
const BILD: Storlek = { bredd: 320, hojd: 240 };
const DEL = { x: 0.25, y: 0.25, bredd: 0.25, hojd: 0.25 };
const RENT = { form: 1, kolumner: 1, rader: 1, farger: GRON } as const;

/** Ett kort som är 80 punkter långt, lite vridet och smalare bortåt. */
const KORTET: Kortruta = [[124, 152], [180, 164], [193, 85], [143, 77]];
const flyttat = (horn: Kortruta, dx: number, dy: number): Kortruta => horn.map(([x, y]) => [x + dx, y + dy]) as unknown as Kortruta;

/** Underarmen nerifrån, handflatan, tummen och fyra fingrar. Fingrarna ligger över kortets nedre vänstra del. */
const HANDEN: readonly Finger[] = [
  [20, 236, 84, 172, 20], [84, 172, 96, 160, 24], [96, 158, 150, 126, 6.5], [98, 168, 156, 142, 7], [100, 178, 158, 158, 7], [92, 186, 140, 178, 6], [88, 150, 128, 108, 6],
];
/** En ring runt pekfingret, där det ligger över kortet. */
const RINGEN: Finger = [133.5, 128.8, 139.5, 139.2, 2.5];
const morkare = (farg: Farg, kvar: number): Farg => [farg[0] * kvar, farg[1] * kvar, farg[2] * kvar];

/** Var i kortet punkten är, eller null utanför. Hörnen står nära vänster, nära höger, borta höger, borta vänster. */
function iKortet([a, b, c, d]: Kortruta, x: number, y: number): readonly [number, number] | null {
  if (x < Math.min(a[0], d[0]) || x > Math.max(b[0], c[0]) || y < Math.min(c[1], d[1]) || y > Math.max(a[1], b[1])) return null;
  let [u, v] = [0.5, 0.5];
  for (let varv = 0; varv < 6; varv++) {
    const plats = (k: 0 | 1): number => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v;
    const du = (k: 0 | 1): number => (b[k] - a[k]) * (1 - v) + (c[k] - d[k]) * v;
    const dv = (k: 0 | 1): number => (d[k] - a[k]) * (1 - u) + (c[k] - b[k]) * u;
    const [fx, fy, det] = [x - plats(0), y - plats(1), du(0) * dv(1) - du(1) * dv(0)];
    u += (fx * dv(1) - fy * dv(0)) / det;
    v += (fy * du(0) - fx * du(1)) / det;
  }
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? [u, v] : null;
}
/** Utan uppdelning i namn, för det här räknas miljontals gånger. */
function iFingret(f: Finger, x: number, y: number): boolean {
  const langs = f[2] - f[0];
  const tvars = f[3] - f[1];
  const t = Math.min(1, Math.max(0, ((x - f[0]) * langs + (y - f[1]) * tvars) / (langs * langs + tvars * tvars)));
  return (x - f[0] - t * langs) ** 2 + (y - f[1] - t * tvars) ** 2 <= f[4] * f[4];
}

/** Färgen på ett ställe, och om det är kort eller hand. */
function motivet(scen: Scen, x: number, y: number): { readonly farg: Farg; readonly vad: 'kort' | 'hand' | null } {
  const { hand, skugga = 0 } = scen;
  const fingrar = hand?.form ?? HANDEN;
  if (hand && fingrar.some((finger) => iFingret(finger, x, y))) {
    const nagel = fingrar.slice(2).some(([, , bx, by]) => Math.hypot(x - bx, y - by) <= 4);
    if (hand.naglar && nagel) return { farg: hand.naglar, vad: 'hand' };
    if (hand.ring && iFingret(HANDEN[2]!, x, y) && iFingret(RINGEN, x, y)) return { farg: hand.ring, vad: 'hand' };
    return { farg: hand.manschett && x < 122 && y > 150 ? hand.manschett : hand.farg, vad: 'hand' };
  }
  // Handens skugga faller snett nedåt höger, på kortet och på det gröna.
  const kvar = hand && skugga > 0 && fingrar.some((finger) => iFingret(finger, x - 7, y - 9)) ? 1 - skugga : 1;
  const korten = [scen.kort ?? KORTET, ...(scen.fler ?? [])];
  for (const horn of korten) {
    const plats = iKortet(horn, x, y);
    if (plats) return { farg: morkare(scen.tryck?.(...plats) ?? VITT, kvar), vad: 'kort' };
  }
  if (hand?.bakom && iFingret(hand.bakom, x, y)) return { farg: hand.farg, vad: 'hand' };
  const iSkuggan = scen.kortskugga && korten.some((horn) => iKortet(horn, x - 9, y - 12));
  return { farg: morkare(GRON, Math.min(kvar, iSkuggan ? 0.7 : 1)), vad: null };
}

type Ritad = { readonly bild: Storlek; readonly ruta: Uint8Array; readonly kort: Float32Array; readonly hand: Float32Array };
/** Ritar scenen och frilägger den. `skala` är bildens storlek mot den vid 1280 punkter. */
function rita(scen: Scen, { skala = 1, brus = 0 } = {}): Ritad {
  const bild = { bredd: BILD.bredd * skala, hojd: BILD.hojd * skala };
  const antal = bild.bredd * bild.hojd;
  const [ruta, kort, hand] = [new Uint8Array(antal * 3), new Float32Array(antal), new Float32Array(antal)];
  const korten = [scen.kort ?? KORTET, ...(scen.fler ?? [])].flat();
  const fingrar = scen.hand ? (scen.hand.form ?? HANDEN) : [];
  /** Utanför det här, med plats för skuggorna, är allt grönt. */
  const ram = {
    hoger: 12 + Math.max(...korten.map(([x]) => x), ...fingrar.map((f) => Math.max(f[0], f[2]) + f[4])),
    uppe: Math.min(...korten.map(([, y]) => y), ...fingrar.map((f) => Math.min(f[1], f[3]) - f[4])) - 12,
  };
  let fro = 7;
  for (let q = 0; q < antal; q++) {
    // En punkt räknas från sin mitt, så punkt 0 går från -0,5 till 0,5.
    const prov = (n: number): ReturnType<typeof motivet> =>
      motivet(scen, ((q % bild.bredd) + ((n % 4) + 0.5) / 4) / skala - 0.5, (Math.floor(q / bild.bredd) + (Math.floor(n / 4) + 0.5) / 4) / skala - 0.5);
    // Är punktens fyra hörn lika räcker de.
    const tomt = (q % bild.bredd) / skala > ram.hoger || (Math.floor(q / bild.bredd) + 1) / skala < ram.uppe;
    const hornen = (tomt ? [0] : [0, 3, 12, 15]).map(prov);
    const lika = hornen.every(({ farg, vad }) => vad === hornen[0]!.vad && farg.every((tal, k) => tal === hornen[0]!.farg[k]));
    const alla = lika ? hornen : Array.from({ length: 16 }, (_, n) => prov(n));
    const summa = [0, 1, 2].map((k) => alla.reduce((tal, { farg }) => tal + farg[k]!, 0) / alla.length);
    kort[q] = alla.filter(({ vad }) => vad === 'kort').length / alla.length;
    hand[q] = alla.filter(({ vad }) => vad === 'hand').length / alla.length;
    for (const k of [0, 1, 2]) {
      fro = (fro * 48271) % 2147483647;
      ruta[q * 3 + k] = Math.min(255, Math.max(0, Math.round(summa[k]!) + (brus > 0 ? (fro % (2 * brus + 1)) - brus : 0)));
    }
  }
  const fri = skapaFrilaggning(RENT, bild, DEL)(ruta);
  assert.equal(fri.hal, null, 'friläggningen ska godta ritningen');
  return { bild, ruta: fri.ruta, kort, hand };
}

const vid1280 = (horn: Kortruta, skala: number): Kortruta => horn.map(([x, y]) => [(x + 0.5) * skala - 0.5, (y + 0.5) * skala - 0.5]) as unknown as Kortruta;
const kortHal = (ritad: Ritad, omraden: readonly Kortruta[] = [KORTET], skala = 1) => skapaKorthal({ kort: 'syns' }, ritad.bild)(ritad.ruta, omraden.map((horn) => vid1280(horn, skala)));
/** assert.deepEqual skriver ut hela rutan när den faller, och det tar minuter. */
const lika = (a: Uint8Array, b: Uint8Array): boolean => Buffer.compare(a, b) === 0;

const HUDTONER: Readonly<Record<string, Farg>> = { ljus: [240, 207, 184], mellan: [228, 147, 116], 'mörk': [96, 62, 46] };
/** Händer som inte går att skilja från kortets svarta eller röda tryck. */
const SOM_TRYCKET: Readonly<Record<string, Farg>> = { 'svart handske': [26, 26, 30], 'mörkgrå handske': [60, 60, 64], 'röd handske': [190, 28, 40], 'mycket mörk': [70, 45, 33] };
const MELLAN = HUDTONER.mellan!;
const ROTT: Farg = [200, 30, 42];
const ruta = (u: number, v: number, u0: number, v0: number, u1: number, v1: number): boolean => u >= u0 && u < u1 && v >= v0 && v < v1;
/** Tecken i det bortre hörnet och märken på den del av kortet som inga fingrar når. */
const SVART_TRYCK: Tryck = (u, v) => (ruta(u, v, 0.08, 0.82, 0.2, 0.94) || ruta(u, v, 0.45, 0.62, 0.6, 0.76) ? SVART : null);
const ROTT_TRYCK: Tryck = (u, v) => (ruta(u, v, 0.1, 0.8, 0.16, 0.95) || Math.hypot(u - 0.7, v - 0.7) < 0.12 || ruta(u, v, 0.4, 0.84, 0.55, 0.92) ? ROTT : null);
/** En bild som fyller kortets mitt, i flera färger. */
const BILDKORT: Tryck = (u, v) => (!ruta(u, v, 0.18, 0.12, 0.82, 0.88) ? null : v < 0.3 ? [236, 190, 50] : v < 0.5 ? ROTT : v < 0.7 ? [40, 60, 150] : SVART);

const tacktUr = (mask: number): number => {
  const t = Math.min(1, Math.max(0, (mask / 255 - 0.02) / 0.96));
  return t * t * (3 - 2 * t);
};
/** Om något av `del` finns inom två punkter. */
function intill(del: Float32Array, q: number, { bredd }: Storlek): boolean {
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
    if ((del[q + dy * bredd + dx] ?? 0) > 0) return true;
  }
  return false;
}

/** Hela kortet är hål utan kant, hela handen är kvar, och allt annat är orört. Gränsen mellan hand och kort har två punkters slack. */
function provaHalet(ritad: Ritad, svar: ReturnType<typeof kortHal>, vad: string): void {
  assert.ok('ruta' in svar, `${vad}: ${'nej' in svar ? svar.nej : ''}`);
  const { bild, ruta: fore, kort, hand } = ritad;
  const masken = kort.length * 3;
  let [synligt, orort, blandat, fel] = [0, 0, 0, 0];
  for (let q = 0; q < kort.length; q++) {
    const i = q * 3;
    const efter = [0, 1, 2].map((k) => svar.ruta[i + k]!);
    const samma = efter.every((tal, k) => tal === fore[i + k]) && svar.ruta[masken + i] === fore[masken + i];
    const plats = `${vad}, ${q % bild.bredd}, ${Math.floor(q / bild.bredd)}`;
    if (kort[q]! > 0 && !intill(hand, q, bild)) {
      synligt++;
      assert.ok(Math.max(...efter) <= 3, `${plats}: något av kortet är kvar, ${efter}`);
      if (kort[q] === 1) assert.equal(svar.ruta[masken + i], 0, `${plats}: inget hål`);
    } else if (!intill(kort, q, bild)) {
      orort++;
      assert.ok(samma, `${plats}: ändrad, fast den inte är kort`);
    } else if (kort[q]! + hand[q]! > 0.99) {
      blandat++;
      fel += Math.abs(tacktUr(svar.ruta[masken + i]!) - hand[q]!);
    }
  }
  assert.ok(synligt > 300 && orort > 1000, `${vad}: ${synligt} synliga och ${orort} orörda`);
  // Vid fingrarnas kant står handens del kvar, inte mer och inte mindre.
  if (blandat > 0) assert.ok(fel / blandat < 0.12, `${vad}: ${(fel / blandat).toFixed(3)} fel vid kanten`);
  // Det som ligger i två områden räknas inte i något av dem.
  assert.ok(svar.punkter.every((antal) => antal > (svar.punkter.length === 1 ? 0.9 * synligt : 300)), `${vad}: ${svar.punkter} punkter`);
}
function nekas(svar: ReturnType<typeof kortHal>, mening: RegExp, vad: string): void {
  assert.ok('nej' in svar, `${vad} ska ge nej`);
  assert.match(svar.nej, mening, vad);
  assert.deepEqual(Object.keys(svar), ['nej'], vad);
}
const ATTA_HALL = [[1, 0], [0, 1], [-1, 0], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]] as const;

test('kortet under fingrarna blir ett hål och handen är kvar, i tre hudtoner, två storlekar, med och utan brus', () => {
  for (const [ton, farg] of Object.entries(HUDTONER)) {
    for (const skala of [1, 0.5]) {
      for (const brus of [0, 6]) {
        const ritad = rita({ hand: { farg }, tryck: ROTT_TRYCK }, { skala, brus });
        provaHalet(ritad, kortHal(ritad, [KORTET], skala), `${ton}, ${skala}, brus ${brus}`);
      }
    }
    // Ett finger under kortet, med toppen 5 punkter utanför.
    const ritad = rita({ hand: { farg, bakom: [160, 120, 186, 122, 6] } }, { brus: 3 });
    provaHalet(ritad, kortHal(ritad), `${ton}, en fingertopp bakom kortet`);
  }
});

test('två filmer där bara kortets tryck skiljer ger exakt samma ruta', () => {
  for (const farg of Object.values(HUDTONER)) {
    for (const val of farg === MELLAN ? [{}, { skala: 0.5 }, { brus: 6 }] : [{}, { skala: 0.5 }]) {
      const [a, b, c] = [SVART_TRYCK, ROTT_TRYCK, undefined].map((tryck) => rita({ hand: { farg }, ...(tryck ? { tryck } : {}) }, val));
      assert.ok(!lika(a!.ruta, b!.ruta) && !lika(a!.ruta, c!.ruta), 'filmerna ska skilja sig');
      const [ua, ub, uc] = [a!, b!, c!].map((ritad) => kortHal(ritad, [KORTET], val.skala));
      assert.ok(ua && ub && uc && 'ruta' in ua && 'ruta' in ub && 'ruta' in uc);
      assert.ok(lika(ua.ruta, ub.ruta) && lika(ua.ruta, uc.ruta), `${farg}: trycket syns i svaret`);
    }
  }
});

test('kortet i handens skugga, och ett kort som ligger 3 punkter fel, blir hål', () => {
  for (const [ton, farg] of Object.entries(HUDTONER)) {
    for (const skugga of [0.25, 0.45]) {
      const ritad = rita({ hand: { farg }, skugga, tryck: SVART_TRYCK }, { brus: 3 });
      provaHalet(ritad, kortHal(ritad), `${ton}, skugga ${skugga}`);
    }
  }
  for (const [dx, dy] of ATTA_HALL) {
    const ritad = rita({ hand: { farg: MELLAN }, kort: flyttat(KORTET, 3 * dx, 3 * dy), tryck: ROTT_TRYCK });
    provaHalet(ritad, kortHal(ritad), `filmens kort ${3 * dx}, ${3 * dy} punkter fel`);
  }
});

test('ett ensamt kort på det gröna blir hål utan kant, och skuggan står kvar', () => {
  for (const skala of [1, 0.5]) {
    const ritad = rita({ tryck: BILDKORT, kortskugga: true }, { skala });
    const svar = kortHal(ritad, [KORTET], skala);
    provaHalet(ritad, svar, `skala ${skala}`);
    // Under kortet ligger skuggan, lika mörk som förut.
    const plats = (Math.round(166 * skala) * ritad.bild.bredd + Math.round(165 * skala)) * 3;
    const masken = ritad.kort.length * 3;
    assert.ok('ruta' in svar && svar.ruta[masken + plats] === ritad.ruta[masken + plats]);
    assert.ok(Math.abs(tacktUr(svar.ruta[masken + plats]!) - 0.3) < 0.08, `skuggan är ${tacktUr(svar.ruta[masken + plats]!)}`);
    assert.ok(svar.ruta.subarray(0, masken).every((tal) => tal <= 3), 'bara skuggan är kvar');
  }
});

test('en hand som täcker hela kortet ger 0 punkter och samma ruta', () => {
  for (const [ton, farg] of Object.entries({ ...HUDTONER, ...SOM_TRYCKET })) {
    const ritad = rita({ hand: { farg, form: [[20, 236, 158, 122, 62]] }, tryck: BILDKORT }, { brus: 6 });
    const svar = kortHal(ritad);
    assert.ok('ruta' in svar && svar.punkter[0] === 0, ton);
    assert.ok(svar.ruta !== ritad.ruta && lika(svar.ruta, ritad.ruta), ton);
  }
});

test('det som är lika vitt som kortet intill det ger nej: en överexponerad hand, en vit handske, en vit manschett och ett kort 12 punkter fel', () => {
  for (const [skala, brus] of [[1, 0], [0.5, 6]] as const) {
    const svar = (scen: Scen): ReturnType<typeof kortHal> => kortHal(rita(scen, { skala, brus }), [KORTET], skala);
    nekas(svar({ hand: { farg: [255, 252, 246] } }), /lika vitt/, 'överexponerad');
    nekas(svar({ hand: { farg: [225, 226, 230] } }), /lika vitt/, 'vit handske');
    nekas(svar({ hand: { farg: MELLAN, manschett: VITT } }), /lika vitt/, 'vit manschett');
    for (const [dx, dy] of ATTA_HALL) {
      nekas(svar({ hand: { farg: MELLAN }, kort: flyttat(KORTET, 12 * dx, 12 * dy) }), /lika vitt/, `${skala}: kortet ${12 * dx}, ${12 * dy} fel`);
    }
  }
});

test('en bild på kortet under ett finger ger nej, och röda naglar också', () => {
  for (const [ton, farg] of Object.entries(HUDTONER)) {
    for (const [skala, brus] of [[1, 0], [0.5, 6]] as const) {
      const svar = (scen: Scen): ReturnType<typeof kortHal> => kortHal(rita(scen, { skala, brus }), [KORTET], skala);
      nekas(svar({ hand: { farg }, tryck: BILDKORT }), /en bild på kortet/, `${ton}, ${skala}, bild`);
      nekas(svar({ hand: { farg, naglar: [190, 20, 40] } }), /annan färg|samma färg som trycket/, `${ton}, ${skala}, naglar`);
    }
  }
});

test('något ljust på ett finger över kortet ger nej: vita, bleka och blanka naglar, och en ring', () => {
  const ljusa: Readonly<Record<string, Farg>> = { vit: VITT, blek: [240, 214, 205], ljusrosa: [240, 222, 215], silver: [200, 200, 205], 'mörkt silver': [190, 190, 195] };
  for (const [ton, farg] of Object.entries(HUDTONER)) {
    for (const [skala, brus] of [[1, 3], [0.5, 0]] as const) {
      for (const [namn, ljus] of Object.entries(ljusa)) {
        nekas(kortHal(rita({ hand: { farg, naglar: ljus } }, { skala, brus }), [KORTET], skala), /en nagel eller en ring|lika vitt/, `${ton}, ${skala}, nagel ${namn}`);
        nekas(kortHal(rita({ hand: { farg, ring: ljus } }, { skala, brus }), [KORTET], skala), /en nagel eller en ring/, `${ton}, ${skala}, ring ${namn}`);
      }
    }
  }
});

test('en hand i tryckets färg ger nej, med och utan tryck under fingrarna', () => {
  // Annars räknas ett märke som rör ett finger som hand, och filmens valör blir kvar ovanpå spelets kort.
  for (const [namn, farg] of Object.entries(SOM_TRYCKET)) {
    for (const tryck of [BILDKORT, SVART_TRYCK, ROTT_TRYCK, undefined]) {
      const ritad = rita({ hand: { farg }, ...(tryck ? { tryck } : {}) }, { brus: 3 });
      nekas(kortHal(ritad), /samma färg som trycket/, namn);
    }
  }
});

test('utanför området ändras ingen punkt, med brus överallt', () => {
  const ritad = rita({ hand: { farg: MELLAN }, tryck: ROTT_TRYCK }, { brus: 6 });
  const { bredd, hojd } = BILD;
  // Längre ut än ringen är varje punkt ett eget tal, också i masken.
  const iRutan = (q: number, luft: number): boolean => q % bredd > 124 - luft && q % bredd < 193 + luft && Math.floor(q / bredd) > 77 - luft && Math.floor(q / bredd) < 164 + luft;
  const fore = ritad.ruta.map((tal, i) => (iRutan(Math.floor(i / 3) % (bredd * hojd), 20) ? tal : (i * 7919 + (i >> 5)) % 251));
  const svar = kortHal({ ...ritad, ruta: fore });
  assert.ok('ruta' in svar && svar.punkter[0]! > 2000);
  let andrade = 0;
  for (let i = 0; i < fore.length; i++) {
    if (svar.ruta[i] === fore[i]) continue;
    andrade++;
    assert.ok(iRutan(Math.floor(i / 3) % (bredd * hojd), 8), `plats ${i} ändrades utanför området`);
  }
  assert.ok(andrade > 5000);
});

test('ett landat kort blir också hål när spåret har bytt till nästa, intill eller under det nya', () => {
  for (const [dx, dy] of [[70, -8], [24, -14]] as const) {
    const landat = flyttat(KORTET, dx, dy);
    const ritad = rita({ hand: { farg: MELLAN }, fler: [landat], tryck: ROTT_TRYCK }, { brus: 3 });
    provaHalet(ritad, kortHal(ritad, [KORTET, landat]), `landat ${dx}, ${dy}`);
    // Utan det landade kortets område sticker det ut som något vitt.
    nekas(kortHal(ritad), /lika vitt/, `bara det nya, ${dx}, ${dy}`);
  }
});

test('punkter säger vilket område som saknar kort, också när ett annat har sitt', () => {
  for (const [dx, dy] of [[70, -8], [24, -14]] as const) {
    const landat = flyttat(KORTET, dx, dy);
    // Filmens nya kort ligger långt från sitt område. Det landade ligger rätt.
    const ritad = rita({ kort: flyttat(KORTET, -100, -20), fler: [landat], tryck: ROTT_TRYCK }, { brus: 3 });
    for (const omraden of [[KORTET, landat], [KORTET, null, landat]]) {
      const svar = skapaKorthal({ kort: 'syns' }, BILD)(ritad.ruta, omraden);
      assert.ok('ruta' in svar, `landat ${dx}, ${dy}: ${'nej' in svar ? svar.nej : ''}`);
      assert.equal(svar.punkter.length, omraden.length);
      assert.ok(svar.punkter.at(-1)! > 1000, `det landade har ${svar.punkter.at(-1)}`);
      assert.ok(svar.punkter.slice(0, -1).every((antal) => antal === 0), `det nya saknas, men svaret är ${svar.punkter}`);
    }
  }
});

test('en film utan kort, fel storlek och trasiga hörn kastar, och indata ändras aldrig', () => {
  assert.throws(() => skapaKorthal({ kort: 'syns-inte' }, BILD), /inga egna kort/);
  assert.throws(() => skapaKorthal({ kort: 'syns' }, { bredd: 320, hojd: 0 }), /hela tal över 0/);
  const ritad = rita({ hand: { farg: MELLAN } });
  const hal = skapaKorthal({ kort: 'syns' }, BILD);
  assert.throws(() => hal(ritad.ruta.subarray(0, ritad.ruta.length / 2), [KORTET]), /dubbelt så hög/);
  assert.throws(() => hal(ritad.ruta, [flyttat(KORTET, Number.NaN, 0)]), /går inte att räkna med/);
  const [fore, omraden] = [Uint8Array.from(ritad.ruta), Object.freeze([Object.freeze(KORTET.map((p) => Object.freeze([...p])))]) as unknown as readonly Kortruta[]];
  const [en, tva] = [hal(ritad.ruta, omraden), hal(ritad.ruta, omraden)];
  assert.ok(lika(ritad.ruta, fore), 'rutan som kom in är orörd');
  assert.ok('ruta' in en && 'ruta' in tva && en.ruta !== tva.ruta && lika(en.ruta, tva.ruta), 'varje svar är en egen ruta, och inget minns den förra');
  const utan = hal(ritad.ruta, []);
  assert.ok('ruta' in utan && utan.punkter.length === 0 && lika(utan.ruta, fore));
});

const { bild: KAMERABILD } = MATT.kamera;
const hornVid = (x: number, y = 0): Fyrhorning => kortHorn(kortplats('P3H1C1')).map(([a, , c]) => [a + x, y, c] satisfies Punkt) as unknown as Fyrhorning;
const sparet = (...drag: readonly (readonly (Fyrhorning | null)[])[]): Kortspar => ({ form: 1, bilderPerSekund: 30, drag: drag.map((rutor, i) => ({ nr: i + 1, rutor })) });

test('området är spårets hörn i filmens punkter, i två bildstorlekar och ett utsnitt', () => {
  const spar = sparet([null, hornVid(0.1, 0.02), hornVid(0)]);
  const hela = { x: 0, y: 0, ...KAMERABILD };
  const delen = { x: 216, y: 12, bredd: 1296, hojd: 960 };
  const fall = [
    [KAMERABILD, hela, (x: number, y: number) => [x, y]],
    [{ bredd: KAMERABILD.bredd / 2, hojd: KAMERABILD.hojd / 2 }, hela, (x: number, y: number) => [(x + 0.5) / 2 - 0.5, (y + 0.5) / 2 - 0.5]],
    [{ bredd: 1296, hojd: 960 }, delen, (x: number, y: number) => [x - 216, y - 12]],
  ] as const;
  for (const [bild, utsnitt, facit] of fall) {
    const omraden = kortomraden(spar, { rutor: 3, bild, utsnitt }, MATT.kamera, []);
    assert.deepEqual(omraden.map((ruta) => ruta.map((horn) => horn !== null)), [[false], [true], [true]]);
    for (const [n, horn] of [[1, hornVid(0.1, 0.02)], [2, hornVid(0)]] as const) {
      for (const [i, punkt] of horn.entries()) {
        const { x, y } = tillBild(punkt, MATT.kamera)!;
        const [fx, fy] = facit(x, y);
        assert.ok(Math.hypot(omraden[n]![0]![i]![0] - fx!, omraden[n]![0]![i]![1] - fy!) < 1e-9, `ruta ${n}, hörn ${i}`);
      }
    }
  }
  const bakom: Kamera = { ...MATT.kamera, lutning: -170 };
  assert.throws(() => kortomraden(spar, { rutor: 3, bild: KAMERABILD, utsnitt: hela }, bakom, []), /bakom kameran/);
});

const HELA_BILDEN = { bild: KAMERABILD, utsnitt: { x: 0, y: 0, ...KAMERABILD } };

test('ett kort som låg stilla när spåret släppte det är kvar i området, men inte ett som var på väg', () => {
  const [lag, skon] = [hornVid(0), hornVid(0.4, 0.05)];
  const omradena = (spar: Kortspar, landningar: readonly number[] = []) => kortomraden(spar, { rutor: 5, ...HELA_BILDEN }, MATT.kamera, landningar);
  /** Kortens nummer i varje ruta, och ett streck för ett kort som inte kan synas. */
  const korten = (...arg: Parameters<typeof omradena>): string => omradena(...arg).map((ruta) => ruta.map((horn, i) => (horn ? i + 1 : '-')).join('')).join(' ');
  const landat = sparet([lag, lag, null, null, null], [null, null, null, skon, skon]);
  assert.equal(korten(landat), '1- 1- 1- 12 12');
  const ute = omradena(landat);
  assert.deepEqual(ute[4]![0], ute[0]![0], 'det landade kortet ligger där det låg');
  const snabbt = sparet([hornVid(0.02), lag, null, null, null], [null, null, skon, skon, skon]);
  assert.equal(korten(snabbt), '1- 1- -2 -2 -2', 'på väg');
  assert.equal(korten(snabbt, [1]), '1- 1- 12 12 12', 'landar i den enda rutan');
  assert.equal(korten(snabbt, [3]), '1- 1- -2 -2 -2', 'det andra kortets landning gäller inte det första');
  assert.equal(korten(sparet([lag, lag, null, null, null])), '1 1 1 1 1', 'utan något nästa kort');
  assert.equal(korten(sparet([null, skon, null, lag, lag])), '- 1 - 1 1', 'dolt en stund på vägen');
  assert.equal(korten(sparet([null, skon, null, lag, null]), [3]), '- 1 - 1 1', 'på väg före landningen');
  for (const fel of [2, 5, -1, 0.5, Number.NaN]) assert.throws(() => korten(sparet([lag, lag, null, null, null]), [fel]), /inget kort i ruta/, `landar i ${fel}`);
});

test('ett kort som landar strax före nästa är kvar i området till ledets slut, i varje ruta som går att välja', () => {
  const { spar, landning } = overlapp(kallkort('P4H1C1'));
  assert.ok(landning);
  const slut = spar.frames.length - 1;
  const snitt: Snitt = {
    form: 1,
    led: [{
      forsta: 100, sista: 100 + slut, handling: 'ge kort', plats: 4, hand: 1, kort: 1, riktning: null, fran: { namn: 'A2M', version: 'prov' }, till: { namn: 'A2M', version: 'prov' },
      rorelse: { avtryck: 'a'.repeat(64), forsta: 0, sista: slut }, knutar: [{ filmruta: 100, rorelseruta: 0 }, { filmruta: 100 + landning, rorelseruta: landning }, { filmruta: 100 + slut, rorelseruta: slut }],
    }],
  };
  const { lagst, hogst } = landningen(snitt, 1, landning)!;
  assert.ok(hogst - lagst > 40);
  for (let ruta = lagst; ruta <= hogst; ruta++) {
    const kortspar = kortsparUrKnutar(spar, medLandningen(snitt, 1, landning, ruta)!.led[0]!, 30);
    const omraden = kortomraden(kortspar, { rutor: slut + 1, ...HELA_BILDEN }, MATT.kamera, [ruta - 100]);
    assert.equal(omraden.at(-1)!.length, 2, 'nästa kort är framme ur skon i ledets sista ruta');
    const landat = omraden[ruta - 100]![0];
    assert.ok(landat);
    for (let n = ruta - 100; n <= slut; n++) {
      const avstand = (omraden[n]![0] ?? []).map(([x, y], i) => Math.hypot(x - landat[i]![0], y - landat[i]![1]));
      assert.ok(avstand.length === 4 && Math.max(...avstand) < 0.01, `landar i ${ruta}: kortet saknas eller har flyttats i klippets ruta ${n}`);
    }
  }
});
