// Själva hjulet: skålen som står still, och rotorn med nummerringen, facken, konen och korset. Allt är svarvat ur måtten i profil.ts.
// Källa: casino 83a6bc8, studion/entre/hjul.mjs.
import { type BufferGeometry, Color, Group, type Material, Matrix4, Mesh } from 'three';
import type { Niva } from '../typer.ts';
import type { Hjulmaterial } from './material.ts';
import { FACK, farg, ORDNING } from './ordning.ts';
import {
  DIAMANT, type Horn, KONEN, liggerLangs, type Profil, type Profilpunkt, RINGEN, runda, SKALEN, skar, SKOTT, skottetsHojd, skuggor, skymmer,
} from './profil.ts';
import { siffrutan } from './siffror.ts';
import { farga, fasetter, foga, svarva, type Svarvning, VARV } from './svarv.ts';

const FARGER = { rod: new Color('#8a0d19'), svart: new Color('#0a0b0c'), noll: new Color('#0a5a31') } as const;
/** Mörkare än limelinjen: knopparna står mitt under lampan, och ska ha kvar sin rundning. */
const LIMEKNOPP = new Color('#8eb71d');

/** Ljuslisten som ligger infälld i kanten: radien, halva bredden och höjden. */
const LIST = { r: 0.4358, halv: 0.0019, upp: 0.10675 } as const;
/** Här slutar lacken i skålen, och stålet tar vid. Spåret och slänten har ådrorna åt olika håll och möts vid `slant`. */
const SLANT = 0.3805;
const STALKANT = 0.3262;
/** Gränserna inåt på rotorn: stålkanten, numren, läppen mot facken, facken och ringen mot konen. */
const GRANS = { nummer: 0.3112, lapp: 0.2694, fack: 0.2652, ring: 0.2042 } as const;

/** Korset i mitten: foten, halsen, kragen, navet och den smala halsen som kulan i toppen vilar på. */
const PELAREN: readonly Horn[] = [
  [0.06, 0.0745],
  [0.0605, 0.0795, 0.002],
  [0.052, 0.082, 0.002],
  [0.034, 0.0875, 0.02],
  [0.0175, 0.102, 0.016],
  [0.0155, 0.11, 0.002],
  [0.0215, 0.1122, 0.0015],
  [0.0215, 0.1152, 0.0015],
  [0.0162, 0.1178, 0.002],
  [0.0235, 0.128, 0.0105],
  [0.0162, 0.1382, 0.002],
  [0.0105, 0.1405, 0.002],
  [0.0098, 0.1437],
];
const ARMHOJD = 0.128;
/** Läget utanför sifferbilden, för det i samma material som inte har någon siffra. */
const UTAN_SIFFRA = [2, 2] as const;
/** En arm, svarvad runt sin egen axel: avståndet ut från pelaren står här på höjden. */
const ARMEN: readonly Horn[] = [
  [0.0062, 0.016],
  [0.0046, 0.03, 0.02],
  [0.0036, 0.066, 0.03],
  [0.0044, 0.082, 0.004],
  [0.0068, 0.084, 0.0008],
  [0.0068, 0.0872, 0.0008],
  [0.0046, 0.0892],
];

/** En kula svarvad ur en halvcirkel, från den låga änden till spetsen. `skaft` är radien där den sitter fast. */
function kulprofil(radie: number, mitt: number, skaft: number, bitar: number): Profil {
  const start = Math.acos(skaft / radie) - Math.PI;
  return Array.from({ length: bitar + 1 }, (_, i): Profilpunkt => {
    const vinkel = -Math.PI - start + ((Math.PI * 1.5 + start) * i) / bitar;
    return [i === bitar ? 0 : Math.cos(vinkel) * radie, mitt + Math.sin(vinkel) * radie];
  });
}

/** En diamant slipad som en båtbotten: en smal kant runt om och sex fasetter upp mot en ås på längden. */
function diamanten(nr: number): BufferGeometry {
  const { langd: l, bredd: b, hojd: h } = DIAMANT;
  const spetsar = (y: number) => [[l, y, 0], [0, y, b], [-l, y, 0], [0, y, -b]] as const;
  const [fot, kant] = [spetsar(-0.004), spetsar(DIAMANT.kant)];
  const as = [[l * 0.4, h, 0], [-l * 0.4, h, 0]] as const;
  const form = fasetter([
    ...[0, 1, 2, 3].map((i) => [fot[i]!, kant[i]!, kant[(i + 1) % 4]!, fot[(i + 1) % 4]!] as const),
    [kant[0], as[0], kant[1]], [kant[1], as[0], as[1]], [kant[1], as[1], kant[2]],
    [kant[2], as[1], kant[3]], [kant[3], as[1], as[0]], [kant[3], as[0], kant[0]],
  ], { buk: 0.34 });
  // Diamanten ligger mot slänten, som faller inåt.
  const [[r0, y0], [r1, y1]] = [SKALEN[11]!, SKALEN[10]!];
  const lutning = (y1 - y0) / (r1 - r0);
  const vinkel = DIAMANT.vinkel + (nr * VARV) / DIAMANT.antal;
  const plats = new Matrix4().makeRotationY(-vinkel)
    .multiply(new Matrix4().makeTranslation(DIAMANT.radie, y0 + (DIAMANT.radie - r0) * lutning, 0))
    .multiply(new Matrix4().makeRotationZ(Math.atan(lutning)));
  if (liggerLangs(nr)) plats.multiply(new Matrix4().makeRotationY(Math.PI / 2));
  return form.applyMatrix4(plats);
}

/** Ett skott: ett tunt blad med rundad rygg, som sluttar ned mot konen. */
function skottet(nr: number): BufferGeometry {
  const { inre, yttre, halvtjock: t } = SKOTT;
  const botten = 0.022;
  const snitt = ([[inre, 0.55], [inre + 0.0035, 1], [yttre, 1]] as const).map(([r, andel]) => {
    const topp = botten + (skottetsHojd(r) - botten) * andel;
    const sidan = [[botten, t], [topp - 0.0045, t], [topp - 0.0009, t], [topp, t * 0.55]] as const;
    return [...sidan.map(([y, z]) => [r, y, -z] as const), ...sidan.toReversed().map(([y, z]) => [r, y, z] as const)];
  });
  const sidor = [];
  for (let s = 0; s < snitt.length - 1; s++) {
    for (let i = 0; i < snitt[0]!.length - 1; i++) sidor.push([snitt[s]![i]!, snitt[s]![i + 1]!, snitt[s + 1]![i + 1]!, snitt[s + 1]![i]!]);
  }
  sidor.push(snitt[0]!.toReversed());
  const form = fasetter(sidor, { strav: 1.9 });
  const [lagen, riktningar, yta] = [form.getAttribute('position'), form.getAttribute('normal'), form.getAttribute('yta')];
  for (let i = 0; i < lagen.count; i++) {
    // Nedåt i facket blir det mörkt, och närmast ryggen vänder sig bladets sida upp mot ljuset.
    const fran = skottetsHojd(lagen.getX(i)) - lagen.getY(i);
    const uppat = fran < 0.002 ? 0.9 : 0;
    yta.setX(i, 0.28 + 0.72 * Math.max(0, 1 - fran / 0.018) ** 2);
    const [x, y, z] = [riktningar.getX(i), riktningar.getY(i) + uppat, riktningar.getZ(i)];
    const langd = Math.hypot(x, y, z);
    riktningar.setXYZ(i, x / langd, y / langd, z / langd);
  }
  return form.applyMatrix4(new Matrix4().makeRotationY(-(nr + 0.5) * FACK));
}

/** En sektor av nummerringen och facket innanför, i numrets färg. */
function facket(nr: number, ringen: Profil, botten: Profil, runtom: readonly Profilpunkt[], bitar: number): BufferGeometry[] {
  const [fran, till] = [(nr - 0.5) * FACK, (nr + 0.5) * FACK];
  const ton = FARGER[farg(ORDNING[nr]!)];
  const ring = svarva(ringen, { delar: bitar, fran, till, skugga: skuggor(ringen, runtom) });
  const ruta = siffrutan(nr);
  const uv = ring.getAttribute('uv');
  const langd = uv.getY(ringen.length - 1);
  // Numret står med foten mot axeln: uppåt i rutan är utåt på ringen.
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ruta.u + uv.getX(i) * ruta.bredd, ruta.v + (1 - uv.getY(i) / langd) * ruta.hojd);
  const golv = svarva(botten, { delar: bitar, fran, till, skugga: skuggor(botten, runtom), strav: 3.4 });
  const golvUv = golv.getAttribute('uv');
  const yta = golv.getAttribute('yta');
  for (let i = 0; i < golvUv.count; i++) {
    // Skotten på var sida skymmer mest i hörnen.
    const sida = Math.abs(golvUv.getX(i) * 2 - 1);
    yta.setX(i, yta.getX(i) * (1 - 0.5 * sida ** 2));
    golvUv.setXY(i, ...UTAN_SIFFRA);
  }
  return [farga(ring, ton), farga(golv, ton)];
}

/** Vänder ådrorna: runt varvet på kanten, och rakt mot mitten på slänten, där faneren möts parvis. */
function adra(form: BufferGeometry, runt: boolean): BufferGeometry {
  const uv = form.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const [varv, meter] = [uv.getX(i), uv.getY(i)];
    if (runt) uv.setXY(i, varv * 8, meter / 0.17);
    else uv.setXY(i, meter / 0.3, varv * 24);
  }
  return form;
}

export type Hjulet = {
  readonly grupp: Group;
  /** Det som snurrar. Vinkeln medurs uppifrån är -rotation.y. */
  readonly rotor: Group;
  slapp(): void;
};

export function skapaHjulet(niva: Niva, material: Hjulmaterial): Hjulet {
  const full = niva === 'full';
  const delar = full ? 128 : 80;
  const [skalen, ringen, konen] = [runda(SKALEN), runda(RINGEN), runda(KONEN)];
  const pelaren = [...runda(PELAREN), ...kulprofil(0.0172, 0.1578, 0.0098, 10)];
  const runtom = skymmer([skalen, ringen, konen, pelaren, [[0.7, 0], [0.3, 0]]]);
  const varv = (profil: Profil, val: Partial<Svarvning> = {}): BufferGeometry => svarva(profil, { delar, skugga: skuggor(profil, runtom), ...val });

  const grupp = new Group();
  const rotor = new Group();
  const lagg = (till: Group, form: BufferGeometry, av: Material): void => {
    const nat = new Mesh(form, av);
    nat.castShadow = nat.receiveShadow = true;
    till.add(nat);
  };

  const kanten = skar(skalen, Infinity, SLANT);
  // Lacken närmast ljuslisten fångar lite av skenet.
  const sken = kanten.map(([r, y]) => 0.07 * Math.exp(-Math.hypot(r - LIST.r, y - LIST.upp) / 0.0045));
  const listen = ([1, 0.8, -0.8, -1] as const).map((x): Profilpunkt => [LIST.r + LIST.halv * x, LIST.upp - (Math.abs(x) === 1 ? 0.0006 : 0)]);
  lagg(grupp, foga([
    adra(varv(kanten, { glod: sken }), true),
    adra(varv(skar(skalen, SLANT, STALKANT)), false),
    // Ljusare i mitten, som ett rör.
    svarva(listen, { delar, glod: [0.66, 1.15, 1.15, 0.66] }),
  ]), material.lack);
  lagg(grupp, foga([
    varv(skar(skalen, STALKANT, 0)),
    ...Array.from({ length: DIAMANT.antal }, (_, i) => diamanten(i)),
  ]), material.stal);

  const armar = (profil: Profil, delar: number, strav = 1): BufferGeometry[] => [0, 1, 2, 3].map((i) => {
    const ut = new Matrix4().makeRotationY((-i * VARV) / 4).setPosition(0, ARMHOJD, 0);
    return svarva(profil, { delar, strav }).applyMatrix4(ut.multiply(new Matrix4().makeRotationZ(-Math.PI / 2 + 0.05)));
  });
  const knoppen = (form: BufferGeometry): BufferGeometry => {
    const uv = form.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ...UTAN_SIFFRA);
    return farga(form, LIMEKNOPP);
  };
  const nummer = skar(ringen, GRANS.nummer, GRANS.lapp);
  const botten = skar(ringen, GRANS.fack, GRANS.ring);
  lagg(rotor, foga([
    ...ORDNING.flatMap((_, i) => facket(i, nummer, botten, runtom, full ? 3 : 2)),
    ...armar(kulprofil(0.0108, 0.0985, 0.0044, 9), full ? 24 : 12, 0.35).map(knoppen),
  ]), material.emalj);
  lagg(rotor, svarva(konen, { delar, skugga: skuggor(konen, runtom), spar: true }), material.svarvat);
  lagg(rotor, foga([
    // De smala ringarna är strävare: blank metall i ett streck som är en bildpunkt brett blir en prickad linje.
    varv(skar(ringen, Infinity, GRANS.nummer), { strav: 2 }),
    varv(skar(ringen, GRANS.lapp, GRANS.fack), { strav: 3.2 }),
    varv(skar(ringen, GRANS.ring, 0), { strav: 2 }),
    ...ORDNING.map((_, i) => skottet(i)),
    varv(pelaren, { delar: full ? 48 : 24 }),
    ...armar(runda(ARMEN), full ? 16 : 10),
  ]), material.stal);

  grupp.add(rotor);
  return {
    grupp,
    rotor,
    slapp: () => grupp.traverse((del) => void (del instanceof Mesh && del.geometry.dispose())),
  };
}
