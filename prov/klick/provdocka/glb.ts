// Skriver en GLB 2.0 i minnet: nät, hud, ansiktsformer och animationer. Allt ligger i filen, utan yttre adresser.
import type { Punkt, Vridning } from './typer.ts';

/** En yta med ett material. Varje hörn har plats och normal. Listorna är lika långa som antalet hörn. */
export type Yta = {
  platser: Punkt[];
  normaler: Punkt[];
  trianglar: number[];
  farger?: Punkt[];
  hud?: { leder: [number, number, number, number]; vikter: [number, number, number, number] }[];
};
export type Nod = { namn: string; plats?: Punkt; barn?: readonly number[] };
export type Klipp = { namn: string; tider: number[]; vridningar: { nod: number; varden: Vridning[] }[]; former: number[][] | null };
export type Modell = {
  noder: readonly Nod[];
  rot: number;
  ytor: { material: string; farg: Punkt; yta: Yta }[];
  /** Lederna är de första noderna. Platserna är i världen. */
  hud?: readonly Punkt[];
  /** Hur mycket varje form flyttar varje hörn. Bara för en modell med en enda yta. */
  former?: { namn: string; flytt: Punkt[] }[];
  klipp?: Klipp[];
};

const FLYTTAL = 5126;
const HELTAL = 5123;
const BREDD = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 } as const;

export function skrivGlb(modell: Modell): Uint8Array<ArrayBuffer> {
  const bitar: Uint8Array[] = [];
  const bufferViews: { buffer: 0; byteOffset: number; byteLength: number }[] = [];
  const accessors: object[] = [];
  let langd = 0;

  /** Lägger tal i filen, jämnt till fyra byte, och ger deras nummer. */
  function tal(typ: keyof typeof BREDD, varden: readonly number[], slag = FLYTTAL, granser = false): number {
    const lista = slag === FLYTTAL ? new Float32Array(varden) : new Uint16Array(varden);
    const bit = new Uint8Array(Math.ceil(lista.byteLength / 4) * 4);
    bit.set(new Uint8Array(lista.buffer));
    bufferViews.push({ buffer: 0, byteOffset: langd, byteLength: lista.byteLength });
    bitar.push(bit);
    langd += bit.length;
    const bredd = BREDD[typ];
    const kolumner = Array.from({ length: bredd }, (_, k) => [...lista].filter((_v, i) => i % bredd === k));
    accessors.push({
      bufferView: bufferViews.length - 1,
      componentType: slag,
      count: varden.length / bredd,
      type: typ,
      ...(granser && { min: kolumner.map((k) => Math.min(...k)), max: kolumner.map((k) => Math.max(...k)) }),
    });
    return accessors.length - 1;
  }

  const primitives = modell.ytor.map(({ yta }, material) => ({
    material,
    attributes: {
      POSITION: tal('VEC3', yta.platser.flat(), FLYTTAL, true),
      NORMAL: tal('VEC3', yta.normaler.flat()),
      ...(yta.farger && { COLOR_0: tal('VEC3', yta.farger.flat()) }),
      ...(yta.hud && {
        JOINTS_0: tal('VEC4', yta.hud.flatMap((h) => h.leder), HELTAL),
        WEIGHTS_0: tal('VEC4', yta.hud.flatMap((h) => h.vikter)),
      }),
    },
    indices: tal('SCALAR', yta.trianglar, HELTAL),
    ...(modell.former && { targets: modell.former.map((f) => ({ POSITION: tal('VEC3', f.flytt.flat(), FLYTTAL, true) })) }),
  }));

  const kropp = modell.noder.length;
  const animations = modell.klipp?.map((klipp) => {
    const input = tal('SCALAR', klipp.tider, FLYTTAL, true);
    const kanaler = klipp.vridningar.map(({ nod, varden }) => ({ node: nod, path: 'rotation', output: tal('VEC4', varden.flat()) }));
    if (klipp.former) kanaler.push({ node: kropp, path: 'weights', output: tal('SCALAR', klipp.former.flat()) });
    return {
      name: klipp.namn,
      samplers: kanaler.map(({ output }) => ({ input, output, interpolation: 'LINEAR' })),
      channels: kanaler.map(({ node, path }, sampler) => ({ sampler, target: { node, path } })),
    };
  });
  const skins = modell.hud && [
    {
      joints: modell.hud.map((_, i) => i),
      skeleton: modell.rot,
      inverseBindMatrices: tal('MAT4', modell.hud.flatMap(([x, y, z]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1])),
    },
  ];
  const namn = modell.former?.map((f) => f.namn);
  const dokument = {
    asset: { version: '2.0', generator: 'scout provdocka' },
    scene: 0,
    scenes: [{ nodes: [modell.rot, kropp] }],
    nodes: [
      ...modell.noder.map((n) => ({
        name: n.namn,
        ...(n.plats && { translation: n.plats }),
        ...(n.barn?.length && { children: n.barn }),
      })),
      { name: 'kropp', mesh: 0, ...(skins && { skin: 0 }) },
    ],
    meshes: [{ primitives, ...(namn && { weights: namn.map(() => 0), extras: { targetNames: namn } }) }],
    materials: modell.ytor.map(({ material, farg }) => ({
      name: material,
      pbrMetallicRoughness: { baseColorFactor: [...farg, 1], metallicFactor: 0, roughnessFactor: 0.8 },
    })),
    ...(skins && { skins }),
    ...(animations && { animations }),
    accessors,
    bufferViews,
    buffers: [{ byteLength: langd }],
  };

  const text = new TextEncoder().encode(JSON.stringify(dokument));
  const textlangd = Math.ceil(text.length / 4) * 4;
  const fil = new Uint8Array(28 + textlangd + langd);
  const vy = new DataView(fil.buffer);
  const huvud = [0x46546c67, 2, fil.length, textlangd, 0x4e4f534a];
  huvud.forEach((v, i) => vy.setUint32(i * 4, v, true));
  fil.fill(0x20, 20, 20 + textlangd);
  fil.set(text, 20);
  vy.setUint32(20 + textlangd, langd, true);
  vy.setUint32(24 + textlangd, 0x004e4942, true);
  let plats = 28 + textlangd;
  for (const bit of bitar) {
    fil.set(bit, plats);
    plats += bit.length;
  }
  return fil;
}
