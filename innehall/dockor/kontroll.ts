// Prövar en dealer och en färdig docka som kommer utifrån. Ren kod, så att fliken och servern svarar likadant.
import { type Falt, provaPost, text } from '@scout/innehall-bord/kontroll';
import { RADERAD_DEALER, renatNamn } from '@scout/innehall-personer/kontroll';
import type { Stallning } from '@scout/innehall-rigg/bakfil';
import { HANDPROFILER as HANDMATT, LEDLISTA, MIMIK } from '@scout/innehall-rigg/format';
import { kontrolleraHud, kontrolleraLeder } from '@scout/innehall-rigg/kontroll';
import { type Dealer, type Dockprov, type Egenbrist, type Egenprov, type Filmatt, type Handprofil, HANDPROFILER, type Oppningsskal } from './format.ts';

/** Namnet är märket på en raderad dealer. En levande med samma namn hade räknats som raderad så fort den togs ur listan. */
const arRaderadesNamn = (v: unknown): boolean => renatNamn(v)?.toLowerCase() === RADERAD_DEALER.toLowerCase();

const DEALER: Falt = {
  namn: ['namnet', (v) => text(120)(v) ?? (arRaderadesNamn(v) ? 'är det som en raderad dealer får' : null)],
  slag: ['slaget', (v) => (v === 'docka' || v === 'film' ? null : 'ska vara docka eller film')],
  person: ['personen', (v) => (v === null ? null : 'går inte att välja än')],
  agare: ['ägaren', (v) => (v === 'scout' ? null : 'ska vara Scout')],
};

/** Varje brist är en mening, och en tom lista betyder godkänt. */
export function provaDealer(dealer: Dealer): readonly string[] {
  return provaPost(dealer, 'Dealern', DEALER);
}

// Dockan ------------------------------------------------------------------------------------------------------------------

/** 256 MiB. Uppladdningen har en egen, lägre gräns. */
export const STORSTA_DOCKFIL = 256 * 1024 * 1024;
export const dockfilForStor = (bytes: number): boolean => bytes > STORSTA_DOCKFIL;

/** Så långt från profilen får handryggen och handens längd vara, i millimeter. */
const PASSAR_MM = 3;
/** Högre än så kan figurmodellen inte ställa en docka. Det brukar betyda att filen är i centimeter. */
const HOGSTA_M = 3;
/** Packade filer är redan lätta varianter. Ur dem går det inte att läsa huden, och källan ska vara den tunga. */
const PACKAD = new Set(['EXT_meshopt_compression', 'KHR_draco_mesh_compression']);

type Nod = { name?: string; mesh?: number; skin?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] };
type Yta = { attributes: Record<string, number>; targets?: unknown[] };
type Dokument = {
  asset: { version: string };
  buffers: { byteLength: number; uri?: string }[];
  bufferViews: { buffer: number; byteLength: number; byteOffset?: number; byteStride?: number }[];
  accessors: { type: string; componentType: number; count: number; normalized?: boolean; bufferView: number; byteOffset?: number; sparse?: unknown }[];
  images?: { uri?: string }[];
  extensionsRequired?: string[];
  nodes: Nod[];
  skins: { joints: number[]; inverseBindMatrices?: number }[];
  meshes: { primitives: Yta[]; extras?: { targetNames?: string[] } }[];
};

/** Filens andra del, med alla tal. Den första delen är dokumentet. */
const talens = (fil: Uint8Array): DataView => {
  const start = 28 + new DataView(fil.buffer, fil.byteOffset, fil.byteLength).getUint32(12, true);
  return new DataView(fil.buffer, fil.byteOffset + start, fil.byteLength - start);
};

/** Är filen en hel GLB i version 2 med allt i sig? Kastar när dokumentet inte går att läsa. */
function arHel(fil: Uint8Array): boolean {
  if (fil.byteLength < 28 || dockfilForStor(fil.byteLength)) return false;
  const vy = new DataView(fil.buffer, fil.byteOffset, fil.byteLength);
  const tal = (plats: number): number => vy.getUint32(plats, true);
  const slut = 20 + tal(12);
  if (tal(0) !== 0x46546c67 || tal(4) !== 2 || tal(8) !== fil.byteLength || tal(16) !== 0x4e4f534a || slut + 8 > fil.byteLength) return false;
  if (tal(slut + 4) !== 0x004e4942 || slut + 8 + tal(slut) !== fil.byteLength) return false;
  const dok = JSON.parse(new TextDecoder().decode(fil.subarray(20, slut))) as Dokument;
  const [buffert, ...fler] = dok.buffers;
  const ryms = ({ buffer, byteOffset = 0, byteLength }: Dokument['bufferViews'][number]): boolean =>
    buffer === 0 && byteOffset >= 0 && byteLength >= 0 && byteOffset + byteLength <= buffert!.byteLength;
  return dok.asset.version.startsWith('2.') && fler.length === 0 && buffert!.byteLength <= tal(slut) && dok.bufferViews.every(ryms)
    && [buffert!, ...(dok.images ?? [])].every(({ uri }) => uri === undefined) && !dok.extensionsRequired?.some((namn) => PACKAD.has(namn));
}

/** Blick, blinkning och mun. Blicken är två ögonleder eller alla åtta former, som i figurmodellen. */
function harOgonOchMun({ nodes, skins, meshes }: Dokument): boolean {
  const leder = new Set(skins.flatMap(({ joints }) => joints.map((nr) => nodes[nr]!.name)));
  const former = new Set(meshes.flatMap(({ primitives, extras }) => {
    const antal = Math.min(...primitives.map(({ targets }) => targets?.length ?? 0));
    return extras?.targetNames?.slice(0, antal) ?? [];
  }));
  const ogonleder = (leder.has('eye.L') || leder.has('eyeL')) && (leder.has('eye.R') || leder.has('eyeR'));
  const blick = ogonleder || MIMIK.gemensam.filter((namn) => namn.startsWith('eyeLook')).every((namn) => former.has(namn));
  return blick && ['eyeBlinkLeft', 'eyeBlinkRight', 'jawOpen'].every((namn) => former.has(namn));
}

// Måtten ------------------------------------------------------------------------------------------------------------------

type Punkt = readonly [number, number, number];
/** Fyra kolumner med fyra tal. */
type Matris = readonly number[];

const minus = (a: Punkt, b: Punkt): Punkt => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const gange = (a: Punkt, b: Punkt): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const langden = (a: Punkt): number => Math.hypot(...a);
const skala = (a: Punkt, tal: number): Punkt => [a[0] * tal, a[1] * tal, a[2] * tal];

const ihop = (a: Matris, b: Matris): Matris =>
  Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((summa, k) => summa + a[k * 4 + (i % 4)]! * b[i - (i % 4) + k]!, 0));

function lokalt({ matrix, translation: [x, y, z] = [0, 0, 0], rotation: [a, b, c, d] = [0, 0, 0, 1], scale: [u, v, w] = [1, 1, 1] }: Nod): Matris {
  if (matrix) return matrix;
  const [q, r, s, t] = [a!, b!, c!, d!];
  return [
    (1 - 2 * (r * r + s * s)) * u!, 2 * (q * r + s * t) * u!, 2 * (q * s - r * t) * u!, 0,
    2 * (q * r - s * t) * v!, (1 - 2 * (q * q + s * s)) * v!, 2 * (r * s + q * t) * v!, 0,
    2 * (q * s + r * t) * w!, 2 * (r * s - q * t) * w!, (1 - 2 * (q * q + r * r)) * w!, 0,
    x!, y!, z!, 1,
  ];
}

/** Varje nods läge i världen. En nod som är sin egen förälder fyller stacken, och det är också ett fel. */
function varldar(noder: readonly Nod[]): Matris[] {
  const foralder = new Map(noder.flatMap(({ children = [] }, nr) => children.map((barn) => [barn, nr] as const)));
  const klara: Matris[] = [];
  const varld = (nr: number): Matris => {
    const over = foralder.get(nr);
    return (klara[nr] ??= over === undefined ? lokalt(noder[nr]!) : ihop(varld(over), lokalt(noder[nr]!)));
  };
  return noder.map((_, nr) => varld(nr));
}

const LASARE: Readonly<Record<number, readonly [metod: 'getInt8' | 'getUint8' | 'getInt16' | 'getUint16' | 'getFloat32', bytes: number, storst: number]>> = {
  5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32_767], 5123: ['getUint16', 2, 65_535], 5126: ['getFloat32', 4, 1],
};

type Tal = { readonly antal: number; readonly tal: (nr: number, del: number) => number };

/** Talen i en av filens listor. Läsning utanför filen kastar. */
function lista({ accessors, bufferViews }: Dokument, bin: DataView, nr: number, delar: number): Tal {
  const { componentType, count, normalized, bufferView, byteOffset = 0, sparse } = accessors[nr]!;
  const vy = bufferViews[bufferView]!;
  const [metod, bytes, storst] = LASARE[componentType]!;
  if (sparse) throw new Error('Listan är gles.');
  const start = (vy.byteOffset ?? 0) + byteOffset;
  const steg = vy.byteStride ?? bytes * delar;
  const delat = normalized ? storst : 1;
  return { antal: count, tal: (rad, del) => bin[metod](start + rad * steg + del * bytes, true) / delat };
}

type Hand = { readonly handrygg: number; readonly langd: number; readonly bredd: number };
const SIDOR = ['Left', 'Right'] as const;

/**
 * Dockans höjd i meter, och händerna i millimeter som om hon var så lång som profilerna utgår från. Huden mäts i grundställningen.
 * Handryggen är från handled till långfingerknoge. Längden är den hud som når längst åt samma håll, och bredden är tvärs över
 * knogarna, båda utan tummen. Så mäter också games.
 */
function mat(dok: Dokument, bin: DataView): { hojd: number; hander: Hand[] } {
  const { nodes, skins, meshes } = dok;
  const iVarlden = varldar(nodes);
  const namn = nodes.map((nod) => nod.name ?? '');
  const hud: readonly [Punkt[], Punkt[]] = [[], []];
  let [lagst, hogst] = [Infinity, -Infinity];

  for (const { mesh, skin } of nodes) {
    if (mesh === undefined || skin === undefined) continue;
    const { joints, inverseBindMatrices } = skins[skin]!;
    const grund = inverseBindMatrices === undefined ? null : lista(dok, bin, inverseBindMatrices, 16);
    const leder = joints.map((nod, led) => (grund ? ihop(iVarlden[nod]!, Array.from({ length: 16 }, (_, k) => grund.tal(led, k))) : iVarlden[nod]!));
    const handen = joints.map((nod) => SIDOR.findIndex((sida) => namn[nod]!.startsWith(`${sida}Hand`) && !namn[nod]!.includes('Thumb')));
    for (const { attributes } of meshes[mesh]!.primitives) {
      const platser = lista(dok, bin, attributes.POSITION!, 3);
      const nummer = lista(dok, bin, attributes.JOINTS_0!, 4);
      const vikter = lista(dok, bin, attributes.WEIGHTS_0!, 4);
      for (let i = 0; i < platser.antal; i++) {
        const [px, py, pz] = [platser.tal(i, 0), platser.tal(i, 1), platser.tal(i, 2)];
        let [x, y, z, tyngst, led] = [0, 0, 0, 0, 0];
        for (let k = 0; k < 4; k++) {
          const vikt = vikter.tal(i, k);
          if (vikt === 0) continue;
          const nr = nummer.tal(i, k);
          const m = leder[nr]!;
          if (vikt > tyngst) [tyngst, led] = [vikt, nr];
          x += vikt * (m[0]! * px + m[4]! * py + m[8]! * pz + m[12]!);
          y += vikt * (m[1]! * px + m[5]! * py + m[9]! * pz + m[13]!);
          z += vikt * (m[2]! * px + m[6]! * py + m[10]! * pz + m[14]!);
        }
        lagst = Math.min(lagst, y);
        hogst = Math.max(hogst, y);
        hud[handen[led]!]?.push([x, y, z]);
      }
    }
  }

  const hojd = hogst - lagst;
  const mm = HANDMATT.referensMm / hojd;
  const plats = (led: string): Punkt => {
    const m = iVarlden[namn.indexOf(led)]!;
    return [m[12]!, m[13]!, m[14]!];
  };
  const hander = SIDOR.map((sida, nr): Hand => {
    const handled = plats(`${sida}Hand`);
    const rygg = minus(plats(`${sida}HandMiddle1`), handled);
    const handrygg = langden(rygg);
    const fram = skala(rygg, 1 / handrygg);
    const knogar = minus(plats(`${sida}HandIndex1`), plats(`${sida}HandPinky1`));
    const snett = minus(knogar, skala(fram, gange(knogar, fram)));
    const tvars = skala(snett, 1 / langden(snett));
    let [langd, vanster, hoger] = [0, Infinity, -Infinity];
    for (const punkt of hud[nr]!) {
      const fran = minus(punkt, handled);
      const ut = gange(fran, fram);
      langd = Math.max(langd, ut);
      if (Math.abs(ut - handrygg) > 0.14 * handrygg) continue;
      vanster = Math.min(vanster, gange(fran, tvars));
      hoger = Math.max(hoger, gange(fran, tvars));
    }
    return { handrygg: handrygg * mm, langd: langd * mm, bredd: Math.max(0, hoger - vanster) * mm };
  });
  return { hojd, hander };
}

/** Den av profilerna som ligger närmast båda händerna, i handrygg, längd och bredd tillsammans. */
function narmaste(profiler: readonly Handprofil[], hander: readonly Hand[]): Handprofil | null {
  const ifran = (profil: Handprofil): number => {
    const matt = HANDMATT.profiler[profil]!;
    return Math.hypot(...hander.flatMap((hand) => (['handrygg', 'langd', 'bredd'] as const).map((falt) => hand[falt] - matt[falt])));
  };
  return profiler.toSorted((a, b) => ifran(a) - ifran(b))[0] ?? null;
}

/**
 * Prövar hela filen och svarar med en kod, aldrig en text. Kastar aldrig. `olaslig` är en fil som inte går att läsa eller saknar
 * en del, och `ror-sig-inte` en hel fil vars skelett eller hud inte duger. Uppgifterna som filen bär om sig själv läses inte.
 */
export function provaDockfil(fil: Uint8Array): Dockprov {
  try {
    if (!arHel(fil)) return { lage: 'nekad', brist: 'olaslig' };
  } catch {
    return { lage: 'nekad', brist: 'olaslig' };
  }
  try {
    kontrolleraHud(fil);
    // Här står lednamnen utan det prefix som vissa program sätter framför dem.
    const dok = kontrolleraLeder(fil).doc as unknown as Dokument;
    const leder = [...new Set(dok.skins.flatMap(({ joints }) => joints))].map((nr) => dok.nodes[nr]!.name);
    const { hojd, hander } = mat(dok, talens(fil));
    const matt = [hojd, ...hander.flatMap((hand) => Object.values(hand))];
    if (leder.includes(undefined) || new Set(leder).size < leder.length || !matt.every(Number.isFinite) || hojd <= 0 || hojd > HOGSTA_M) {
      return { lage: 'nekad', brist: 'ror-sig-inte' };
    }
    const passar = HANDPROFILER.filter((namn) => {
      const { handrygg, langd } = HANDMATT.profiler[namn]!;
      return hander.every((hand) => Math.abs(hand.handrygg - handrygg) <= PASSAR_MM && Math.abs(hand.langd - langd) <= PASSAR_MM);
    });
    const profil = narmaste(passar, hander);
    return {
      lage: 'mottagen',
      brister: [...(harOgonOchMun(dok) ? [] : ['ogon-mun' as const]), ...(profil === null ? ['handstorlek' as const] : [])],
      profil,
      narmast: profil ?? narmaste(HANDPROFILER, hander)!,
      kallhojdMm: Math.max(1, Math.round(hojd * 1000)),
    };
  } catch {
    return { lage: 'nekad', brist: 'ror-sig-inte' };
  }
}

// Egen docka i fliken -----------------------------------------------------------------------------------------------------

/** Som filen kan se ut innan riggen har godkänt den: vad som helst får saknas. */
type Fritt = Partial<Omit<Dokument, 'accessors' | 'images' | 'nodes' | 'meshes'>> & {
  accessors?: {
    type: string; componentType: number; count: number; bufferView?: number; byteOffset?: number;
    sparse?: { count: number; indices: { bufferView: number; byteOffset?: number; componentType: number }; values: { bufferView: number; byteOffset?: number } };
  }[];
  images?: { uri?: string; bufferView?: number }[];
  nodes?: (Nod & { extras?: { name?: unknown }; extensions?: { EXT_mesh_gpu_instancing?: { attributes: Record<string, number> } } })[];
  meshes?: { primitives: (Yta & { indices?: number; mode?: number })[]; extras?: { targetNames?: string[] } }[];
  scene?: number;
  scenes?: unknown[];
  animations?: { channels: { sampler: number; target: { node?: number } }[]; samplers: { input: number }[] }[];
};

/** Så många tal har en post i en lista. */
const POSTER: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
/** En större bild tar över 256 MB uppackad, hur liten den än är i filen. */
const STORSTA_BILDSIDA = 8192;
/** En liten fil kan rita samma yta hur många gånger som helst. Den tyngsta källan har omkring en tiondel av det här. */
const FLEST_TRIANGLAR = 10_000_000;
/** Samma prefix som riggen stryker. Den gör det bara när skelettet är helt, och här ska också ett halvt gå att läsa. */
const utanPrefix = (namn = ''): string => namn.replace(/^mixamorig\d*[:_]?/i, '');

const dokumentet = (fil: Uint8Array): Fritt =>
  JSON.parse(new TextDecoder().decode(fil.subarray(20, 20 + new DataView(fil.buffer, fil.byteOffset, fil.byteLength).getUint32(12, true)))) as Fritt;

/** Varför `provaDockfil` säger att filen är oläslig. */
function skalet(fil: Uint8Array): Oppningsskal {
  if (dockfilForStor(fil.byteLength)) return 'trasig';
  try {
    const { buffers = [], images = [], extensionsRequired } = dokumentet(fil);
    if ([...buffers, ...images].some(({ uri }) => typeof uri === 'string' && !/^data:/i.test(uri))) return 'annan-adress';
    if (extensionsRequired?.some((namn) => PACKAD.has(namn))) return 'packad';
  } catch {
    // Går dokumentet inte att läsa är filen trasig.
  }
  return 'trasig';
}

/** Ryms varje lista i filen? En lista utan plats i filen är nollor, och de tar minne först när den läses. */
function listornaRyms({ accessors = [], bufferViews = [] }: Fritt): boolean {
  const bytes = (slag: number): number => (slag === 5125 ? 4 : (LASARE[slag]?.[1] ?? NaN));
  const ryms = (nr: number, start: number, antal: number, post: number, steg: number): boolean =>
    [start, antal, post, steg].every((tal) => Number.isSafeInteger(tal) && tal >= 0) && steg >= post &&
    start + (antal - 1) * steg + post <= (bufferViews[nr]?.byteLength ?? NaN);
  let utanfor = 0;
  return accessors.every(({ type, componentType, count, bufferView, byteOffset = 0, sparse }) => {
    const post = POSTER[type]! * bytes(componentType);
    if (sparse) {
      const { indices, values } = sparse;
      const nummer = bytes(indices.componentType);
      if (!(sparse.count <= count) || !ryms(indices.bufferView, indices.byteOffset ?? 0, sparse.count, nummer, nummer)) return false;
      if (!ryms(values.bufferView, values.byteOffset ?? 0, sparse.count, post, post)) return false;
    }
    if (sparse || bufferView === undefined) utanfor += count * post;
    if (!(utanfor <= STORSTA_DOCKFIL)) return false;
    return bufferView === undefined ? Number.isSafeInteger(count) && count >= 0 : ryms(bufferView, byteOffset, count, post, bufferViews[bufferView]?.byteStride || post);
  });
}

/** Är noderna träd? En nod som är sin egen förälder får läsaren av 3D-filer att vänta för alltid. */
function utanRing(noder: NonNullable<Fritt['nodes']>): boolean {
  const over = noder.map(() => 0);
  for (const { children = [] } of noder) for (const barn of children) over[barn]! += 1;
  const klara = noder.flatMap((_, nr) => (over[nr] === 0 ? [nr] : []));
  // Listan växer medan den gås igenom. Noderna i en ring kommer aldrig med.
  for (const nr of klara) for (const barn of noder[nr]!.children ?? []) if ((over[barn]! -= 1) === 0) klara.push(barn);
  return klara.length === noder.length;
}

/** Är någon PNG i filen för stor att packa upp? Måtten står först i bilden. */
function forStorBild({ images = [], bufferViews = [] }: Fritt, bin: DataView): boolean {
  return images.some(({ bufferView }) => {
    const { byteOffset = 0, byteLength } = bufferViews[bufferView!]!;
    if (byteLength < 24 || bin.getUint32(byteOffset) !== 0x89504e47) return false;
    return Math.max(bin.getUint32(byteOffset + 16), bin.getUint32(byteOffset + 20)) > STORSTA_BILDSIDA;
  });
}

function raknaTrianglar({ accessors = [], meshes = [], nodes = [] }: Fritt): number {
  return nodes.reduce((summa, { mesh, extensions }) => {
    if (mesh === undefined) return summa;
    const [kopior] = Object.values(extensions?.EXT_mesh_gpu_instancing?.attributes ?? {});
    const ytans = meshes[mesh]!.primitives.map(({ indices, attributes, mode = 4 }) => {
      const horn = accessors[indices ?? attributes.POSITION!]!.count;
      return mode === 4 ? Math.floor(horn / 3) : mode > 4 ? Math.max(0, horn - 2) : 0;
    });
    return summa + ytans.reduce((a, b) => a + b, 0) * (kopior === undefined ? 1 : accessors[kopior]!.count);
  }, 0);
}

/** Rörelserna som ändrar något över tid. En fil kan bära en ställning som en rörelse med en enda ruta, och den räknas inte. */
const raknaRorelser = ({ accessors = [], animations = [] }: Fritt): number =>
  animations.filter(({ channels, samplers }) =>
    channels.some(({ sampler, target }) => target.node !== undefined && accessors[samplers[sampler]!.input]!.count > 1)).length;

const DELENS_LEDER: readonly (readonly [Egenbrist, RegExp])[] = [
  ['overkropp', /^(?:Hips|Spine|Head)$/], ['armar', /Arm$/], ['hander', /Hand/], ['ben', /(?:Leg|Foot)$/],
];

/** Det som saknas i en fil vars skelett eller hud inte duger, i den ordning som `Egenbrist` står. Aldrig tom. */
function delarSomSaknas(dok: Fritt, fil: Uint8Array): Egenbrist[] {
  const { meshes = [], skins = [] } = dok;
  const nodes = (dok.nodes ?? []).map((nod) => ({ ...nod, name: utanPrefix(nod.name) }));
  const ogonMun: Egenbrist[] = harOgonOchMun({ ...dok, nodes, meshes, skins } as Dokument) ? [] : ['ogon-mun'];
  const ytor = nodes.filter(({ mesh }) => mesh !== undefined);
  const anvanda = new Set(ytor.flatMap(({ skin }) => (skin === undefined ? [] : [skin])));
  const skelett = skins.filter((_, nr) => anvanda.size === 0 || anvanda.has(nr)).map(({ joints }) => new Set(joints.map((nr) => nodes[nr]?.name)));
  if (!skelett.some(({ size }) => size > 0)) return ['skelett', ...ogonMun];

  const saknas = LEDLISTA.leder.filter((namn) => skelett.some((leder) => !leder.has(namn)));
  const utanHals = skelett.some((leder) => !LEDLISTA.hals.some((namn) => leder.has(namn)));
  const delar = DELENS_LEDER.flatMap(([del, ledens]) => ((del === 'overkropp' && utanHals) || saknas.some((namn) => ledens.test(namn)) ? [del] : []));
  const harHud = ({ mesh, skin }: Nod): boolean =>
    skin !== undefined && meshes[mesh!]!.primitives.every(({ attributes }) => attributes.WEIGHTS_0 !== undefined && attributes.JOINTS_0 !== undefined);
  if (!ytor.every(harHud)) delar.push('hud');
  return [...(delar.length > 0 ? delar : [felet(fil)]), ...ogonMun];
}

/** Alla leder och all hud finns, och ändå nekar riggen filen. */
function felet(fil: Uint8Array): Egenbrist {
  let dok: Dokument;
  try {
    dok = kontrolleraLeder(fil).doc as unknown as Dokument;
  } catch {
    return 'skelett';
  }
  try {
    kontrolleraHud(fil);
    const { hojd } = mat(dok, talens(fil));
    return hojd > 0 && hojd <= HOGSTA_M ? 'skelett' : 'hojd';
  } catch {
    // Huden saknar rätta vikter, eller går inte att mäta.
    return 'hud';
  }
}

/**
 * Prövar en docka som bara ska visas i fliken, och kastar aldrig. Beskedet följer `provaDockfil`, så att samma fil inte kan få ja
 * här och nej i steg 2. Sedan prövas att filen går att rita utan att sidan stannar: det gör inte servern, som har en egen tid.
 */
export function provaEgenDocka(fil: Uint8Array): Egenprov {
  const svar = provaDockfil(fil);
  if (svar.lage === 'nekad' && svar.brist === 'olaslig') return { besked: 'oppnas-inte', skal: skalet(fil) };
  try {
    const dok = dokumentet(fil);
    const { nodes = [], skins = [], meshes = [], scene = 0, scenes = [] } = dok;
    const gar = listornaRyms(dok) && utanRing(nodes) && !forStorBild(dok, talens(fil)) && scenes[scene] !== undefined;
    const trianglar = gar ? raknaTrianglar(dok) : Infinity;
    const syns = nodes.some(({ mesh }) => mesh !== undefined && meshes[mesh]!.primitives.length > 0);
    if (!syns || !(trianglar <= FLEST_TRIANGLAR)) return { besked: 'oppnas-inte', skal: 'trasig' };

    const rorelser = raknaRorelser(dok);
    const matt: Filmatt = { byte: fil.byteLength, trianglar, leder: new Set(skins.flatMap(({ joints }) => joints)).size, rorelser };
    const saknas: readonly Egenbrist[] = svar.lage === 'mottagen' ? svar.brister : delarSomSaknas(dok, fil);
    if (saknas.length === 0) return { besked: 'delar', saknas, matt };
    if (saknas.includes('handstorlek')) return { besked: 'handprofil', saknas, matt };
    return { besked: rorelser > 0 ? 'ror-sig' : 'star', saknas, matt };
  } catch {
    return { besked: 'oppnas-inte', skal: 'trasig' };
  }
}

/** Så mycket får en led peka åt ett annat håll än i standardens skelett, och så mycket längre eller kortare får den vara. */
const PASSAR = { grader: 15, kortast: 0.75, langst: 1.33 };
/** Leder som sitter på samma punkt har inget håll att jämföra. I meter. */
const SAMMA_PUNKT = 0.001;
/** Leder vars hud ligger längs vägen till nästa led. Runt de andra, som höften och tummens rot, ligger den åt flera håll. */
const MED_HUD_LANGS = /^(?:Spine|Head|(?:Left|Right)(?:Shoulder|Arm|UpLeg|Leg|Foot|Hand|HandThumb2|Hand(?:Index|Middle|Ring|Pinky)[12]))$/;
/**
 * Så långt åt sidan får huden ligga. På standarddockan och dockor ur samma skelett är det högst 28 grader, och ett skelett med andra
 * axlar skiljer oftast 90 eller 180. Närmare leden än `kortast`, som del av vägen till nästa led, har huden inget håll.
 */
const HUDEN = { grader: 45, kortast: 0.25 };

/** Ledens namn som scenen hittar den: ett namn bland de extra uppgifterna går före ledens eget. */
const scennamn = ({ name, extras }: NonNullable<Fritt['nodes']>[number]): unknown => extras?.name ?? utanPrefix(name);

/**
 * Ligger huden åt samma håll från leden som nästa led i vilan? Scenen skriver över ledernas vridningar men aldrig bindmatriserna.
 * Därför avgör hudens plats i ledens eget rum om den följer med, och filens vridning i noden säger inget. Vilans vridning är en
 * ställning och inte standardens bindrotation, så den går inte att jämföra med.
 */
function hudenLangsLederna(fil: Uint8Array, dok: Dokument, vila: Stallning): boolean {
  const { nodes, skins, meshes } = dok;
  const bin = talens(fil);
  /** Per led: punkterna i ledens rum gånger sina vikter, och vikterna, hoplagda. */
  const hud = new Map<number, number[]>();
  const sedda = new Set<string>();
  for (const { mesh, skin } of nodes) {
    if (mesh === undefined || skin === undefined) continue;
    const { joints, inverseBindMatrices } = skins[skin]!;
    const summor = joints.map(() => [0, 0, 0, 0]);
    for (const { attributes: { POSITION, JOINTS_0, WEIGHTS_0 } } of meshes[mesh]!.primitives) {
      // En fil kan rita samma yta tusentals gånger, och den säger samma sak varje gång.
      const ytan = [skin, POSITION, JOINTS_0, WEIGHTS_0].join();
      if (sedda.has(ytan)) continue;
      sedda.add(ytan);
      const [platser, nummer, vikter] = [lista(dok, bin, POSITION!, 3), lista(dok, bin, JOINTS_0!, 4), lista(dok, bin, WEIGHTS_0!, 4)];
      for (let i = 0; i < platser.antal; i++) {
        for (let k = 0; k < 4; k++) {
          const vikt = vikter.tal(i, k);
          if (vikt === 0) continue;
          const summa = summor[nummer.tal(i, k)]!;
          for (let del = 0; del < 3; del++) summa[del]! += vikt * platser.tal(i, del);
          summa[3]! += vikt;
        }
      }
    }
    const grund = inverseBindMatrices === undefined ? null : lista(dok, bin, inverseBindMatrices, 16);
    joints.forEach((nod, led) => {
      const iLeden = grund ? [0, 1, 2, 3].map((rad) => summor[led]!.reduce((a, tal, k) => a + grund.tal(led, k * 4 + rad) * tal, 0)) : summor[led]!;
      hud.set(nod, iLeden.map((tal, k) => tal + (hud.get(nod)?.[k] ?? 0)));
    });
  }
  return [...hud].every(([nod, [x, y, z, vikt]]) => {
    if (vikt === 0 || !MED_HUD_LANGS.test(String(scennamn(nodes[nod]!)))) return true;
    const nasta = (nodes[nod]!.children ?? []).map((barn) => vila.leder[String(scennamn(nodes[barn]!))]?.lage).filter((lage) => lage !== undefined);
    const mot = [0, 1, 2].map((del) => nasta.reduce((a, lage) => a + lage[del]! / nasta.length, 0)) as unknown as Punkt;
    const ligger = skala([x!, y!, z!], 1 / vikt!);
    const [ut, vagen] = [langden(ligger), langden(mot)];
    return ut < HUDEN.kortast * vagen || vagen < SAMMA_PUNKT || gange(ligger, mot) >= ut * vagen * Math.cos((HUDEN.grader * Math.PI) / 180);
  });
}

/** Så långt från standardens plats får en led hamna, i meter. I provspårets vila är händerna 5 till 8 mm över filten, och mer syns. */
const HOGST_IFRAN = 0.005;
/**
 * Standarddockans fil har en nod ovanför skelettets översta led, `rot`, som flyttar henne så här, i meter. En bakad ruta bär bara
 * leder, så vilan säger inget om den. Mätt i basdockan i paketets kvitto: byts hon ut ska talen mätas om.
 */
const STANDARDENS_NOD = { under: 'rot', lage: [0.0379, 0, -0.2] };

/**
 * Hamnar lederna på standardens plats när vilan är ställd? Scenen skriver bara över lederna i vilan. En annan nod ovanför eller
 * mellan dem behåller filens vridning, skala och läge, och jämförs därför med en docka som bara har standardens nod. Nätets egen
 * nod spelar ingen roll: en yta som följer ett skelett ritas där lederna är.
 */
function starSomStandarden({ nodes, skins }: Dokument, { leder }: Stallning): boolean {
  const iSkelett = new Set(skins.flatMap(({ joints }) => joints));
  const lagen = nodes.map((nod, nr) => (iSkelett.has(nr) ? leder[String(scennamn(nod))] : undefined));
  const stallda = (andra: (nod: Nod) => Nod): Matris[] =>
    varldar(nodes.map((nod, nr): Nod => {
      const led = lagen[nr];
      if (!led) return andra(nod);
      const { children = [], translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1] } = nod;
      return { children, translation: led.lage ?? translation, rotation: led.vridning ?? rotation, scale: led.skala ?? scale };
    }));
  const [star, ska] = [stallda((nod) => nod), stallda(({ children = [] }) => ({ children }))];
  const plats = STANDARDENS_NOD.under in leder ? STANDARDENS_NOD.lage : [0, 0, 0];
  return lagen.every((led, nr) => !led || Math.hypot(...plats.map((tal, k) => star[nr]![12 + k]! - ska[nr]![12 + k]! - tal)) <= HOGST_IFRAN);
}

/**
 * Går standardens bakade rörelser att spela på dockan? `vila` är en ruta ur dem. En bakad ruta bär varje leds läge, så dockan får
 * standardens längder, och vridningarna stämmer bara när hennes leder pekar åt samma håll och huden ligger längs dem. Höftens läge
 * räknas inte, för scenen skriver över det. Det som står ovanför skelettet räknas. Kastar aldrig.
 */
export function rorelsernaPassar(fil: Uint8Array, vila: Stallning): boolean {
  try {
    const dok = dokumentet(fil);
    const { nodes = [], skins = [] } = dok;
    // Som scenen hittar dem: bara leder i ett skelett.
    const leder = new Map(skins.flatMap(({ joints }) => joints).map((nr) => [scennamn(nodes[nr]!), nodes[nr]!]));
    const ledernaPassar = Object.entries(vila.leder).every(([namn, { lage }]) => {
      // Leden '' är dockans rot, och den finns alltid.
      if (namn === '') return true;
      const led = leder.get(namn);
      if (!led) return false;
      if (!lage || namn === 'Hips') return true;
      const [a, b] = [(led.matrix?.slice(12, 15) ?? led.translation ?? [0, 0, 0]) as unknown as Punkt, lage as unknown as Punkt];
      const [har, ska] = [langden(a), langden(b)];
      if (ska < SAMMA_PUNKT) return har < 10 * SAMMA_PUNKT;
      const rakt = gange(a, b) / (har * ska);
      return har >= PASSAR.kortast * ska && har <= PASSAR.langst * ska && rakt >= Math.cos((PASSAR.grader * Math.PI) / 180);
    });
    return ledernaPassar && starSomStandarden(dok as unknown as Dokument, vila) && hudenLangsLederna(fil, dok as unknown as Dokument, vila);
  } catch {
    return false;
  }
}
