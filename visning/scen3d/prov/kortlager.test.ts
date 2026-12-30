// Lagret skriver korten i ett nät. Proven läser trianglarna som ritas, inte lagrets egna mellanled.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HandNr, KortId, Plats, Punkt } from '@scout/innehall-bord/format';
import { kortHorn } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { DEALERN, HANDER, kortplats, PLATSVERSION } from '@scout/innehall-bord/platser';
import { type Bordsbild, type Bordskort, type Kortmotiv, skapaUppspelare, type Uppspelarval } from '@scout/visning-scen3d';
import { Mesh, MeshStandardMaterial, Scene, Texture, Vector3 } from 'three';
import { ruta } from '../kortbild.ts';
import { skapaKortlager } from '../kortlager.ts';
import type { Ruta } from '../typer.ts';

const { bredd, hojd, tjocklek, horn: hornradie } = MATT.kort;
const RUTER_TIO: Kortmotiv = { r: '10', s: '♦' };
/** Koordinaterna ligger i nätet med 32 bitar, så de stämmer på en tiondels mikrometer. */
const NARA = 1e-6;

type Horn = { readonly lage: Vector3; readonly normal: Vector3; readonly u: number; readonly v: number };
type Triangel = { readonly horn: readonly Horn[]; readonly ut: Vector3 };

function uppstallning() {
  const scen = new Scene();
  const bild = new Texture();
  const lager = skapaKortlager(scen, bild);
  const nat = scen.getObjectByName('korten');
  assert.ok(nat instanceof Mesh);
  /** Trianglarna som ritas nu, kort för kort. */
  const korten = (antal: number): Triangel[][] => {
    if (!nat.visible) return [];
    const { index, attributes, drawRange } = nat.geometry;
    const horn = (i: number): Horn => {
      const nr = index.getX(i);
      return {
        lage: new Vector3().fromBufferAttribute(attributes.position, nr),
        normal: new Vector3().fromBufferAttribute(attributes.normal, nr),
        u: attributes.uv.getX(nr),
        v: attributes.uv.getY(nr),
      };
    };
    const alla: Triangel[] = [];
    for (let i = 0; i < drawRange.count; i += 3) {
      const [a, b, c] = [horn(i), horn(i + 1), horn(i + 2)];
      const ut = b.lage.clone().sub(a.lage).cross(c.lage.clone().sub(a.lage)).normalize();
      alla.push({ horn: [a, b, c], ut });
    }
    const per = alla.length / antal;
    assert.ok(Number.isInteger(per) && per > 0, `${alla.length} trianglar på ${antal} kort`);
    return Array.from({ length: antal }, (_, nr) => alla.slice(nr * per, (nr + 1) * per));
  };
  return { scen, bild, lager, nat, korten };
}

function visa(bild: Bordsbild): Triangel[][] {
  const { lager, korten } = uppstallning();
  lager.lagg(bild);
  return korten(bild.kort.length + (bild.losa?.length ?? 0));
}

const hornen = (kort: readonly Triangel[]): Horn[] => kort.flatMap(({ horn }) => horn);
const ovanifran = (kort: readonly Triangel[]): Triangel[] => kort.filter(({ ut }) => ut.y > 0.9);
const underifran = (kort: readonly Triangel[]): Triangel[] => kort.filter(({ ut }) => ut.y < -0.9);
const runtom = (kort: readonly Triangel[]): Triangel[] => kort.filter(({ ut }) => Math.abs(ut.y) <= 0.9);
const iRutan = ({ u, v }: Horn, r: Ruta): boolean => u >= r.u0 - NARA && u <= r.u1 + NARA && v >= r.v0 - NARA && v <= r.v1 + NARA;
const lagst = (kort: readonly Triangel[]): number => Math.min(...hornen(kort).map(({ lage }) => lage.y));
const lika = (a: number, b: number, vad: string): void => assert.ok(Math.abs(a - b) < NARA, `${vad}: ${a} i stället för ${b}`);

const kortid = (plats: number, hand: number, nr: number): KortId => `P${plats as Plats}H${hand as HandNr}C${nr}`;
/** Alla kort som kan ligga ute: elva i var och en av de 28 händerna, och tolv hos dealern. */
const FULLT: readonly Bordskort[] = [
  ...Array.from({ length: 7 * 4 * 11 }, (_, i) => kortid(Math.floor(i / 44) + 1, (Math.floor(i / 11) % 4) + 1, (i % 11) + 1)),
  ...Array.from({ length: 12 }, (_, i): KortId => `DC${i + 1}`),
].map((id) => ({ id, motiv: RUTER_TIO }));

for (const [id, skala] of [['P2H1C1', 1], ['P2H3C1', 0.6]] as const) {
  test(`kortets kontur, bildens läge och kanten har måtten i MATT.kort när skalan är ${skala}`, () => {
    const lage = kortplats(id);
    assert.equal(lage.skala, skala);
    const [kort] = visa({ kort: [{ id, motiv: RUTER_TIO }] });
    assert.ok(kort);
    const [b, h, r] = [bredd * skala, hojd * skala, hornradie * skala];
    const [nv, nh, , bv] = kortHorn(lage).map((p) => new Vector3(...p)) as [Vector3, Vector3, Vector3, Vector3];
    const hoger = nh.clone().sub(nv).normalize();
    const bort = bv.clone().sub(nv).normalize();
    /** Var på kortet ett hörn sitter, i meter från hörnet nära till vänster. */
    const pa = ({ lage: punkt }: Horn) => {
      const fran = punkt.clone().sub(nv);
      return { x: fran.dot(hoger), y: fran.dot(bort) };
    };

    for (const sida of [ovanifran(kort), underifran(kort), runtom(kort)]) {
      const punkter = hornen(sida).map(pa);
      lika(Math.min(...punkter.map(({ x }) => x)), 0, 'vänster kant');
      lika(Math.max(...punkter.map(({ x }) => x)), b, 'höger kant');
      lika(Math.min(...punkter.map(({ y }) => y)), 0, 'nära kant');
      lika(Math.max(...punkter.map(({ y }) => y)), h, 'borta kant');
      for (const { x, y } of punkter) {
        const dx = Math.max(0, Math.abs(x - b / 2) - b / 2 + r);
        const dy = Math.max(0, Math.abs(y - h / 2) - h / 2 + r);
        assert.ok(Math.hypot(dx, dy) <= r + NARA, 'ett hörn är inte rundat');
      }
    }

    // Ytan av ett kort med rundade hörn. Den faller också om en triangel saknas eller ligger dubbelt.
    const yta = (sida: readonly Triangel[]): number =>
      sida.reduce((summa, { horn: [p, q, s] }) => summa + q!.lage.clone().sub(p!.lage).cross(s!.lage.clone().sub(p!.lage)).length() / 2, 0);
    const rundad = b * h - (4 - Math.PI) * r * r;
    for (const sida of [ovanifran(kort), underifran(kort)]) assert.ok(Math.abs(yta(sida) / rundad - 1) < 0.001, `ytan är ${yta(sida)}`);
    const omkrets = 2 * (b + h) - (8 - 2 * Math.PI) * r;
    assert.ok(Math.abs(yta(runtom(kort)) / (omkrets * tjocklek) - 1) < 0.01, `kantens yta är ${yta(runtom(kort))}`);

    const [fram, bak, kant] = [ruta(RUTER_TIO), ruta(null), ruta('kant')];
    for (const punkt of hornen(ovanifran(kort))) {
      const { x, y } = pa(punkt);
      lika(punkt.u, fram.u0 + ((fram.u1 - fram.u0) * x) / b, 'framsidans u');
      lika(punkt.v, fram.v0 + ((fram.v1 - fram.v0) * y) / h, 'framsidans v');
      lika(punkt.lage.y, tjocklek, 'framsidans höjd');
    }
    for (const punkt of hornen(underifran(kort))) {
      const { x, y } = pa(punkt);
      lika(punkt.u, bak.u1 - ((bak.u1 - bak.u0) * x) / b, 'baksidans u');
      lika(punkt.v, bak.v0 + ((bak.v1 - bak.v0) * y) / h, 'baksidans v');
      lika(punkt.lage.y, 0, 'baksidans höjd');
    }
    for (const { horn, ut } of runtom(kort)) {
      const mitt = horn.reduce((summa, { lage: p }) => summa.add(p), new Vector3()).divideScalar(3);
      assert.ok(ut.dot(mitt.sub(new Vector3(...lage.mitt))) > 0, 'kanten är vänd inåt');
      assert.ok(horn.every((punkt) => iRutan(punkt, kant)));
    }
    for (const { horn, ut } of kort) for (const { normal } of horn) assert.ok(normal.dot(ut) > 0.9, 'ljuset faller åt fel håll');
  });
}

test('framsidan ligger uppåt på varje plats, och ett kort utan motiv har ingen framsida', () => {
  const ider = [
    ...Object.entries(HANDER).flatMap(([hand, { mitt }]) => mitt.map((_, i) => `${hand}C${i + 1}` as KortId)),
    ...DEALERN.mitt.map((_, i): KortId => `DC${i + 1}`),
  ];
  assert.equal(ider.length, 208);
  const [fram, bak] = [ruta(RUTER_TIO), ruta(null)];
  const { lager, korten } = uppstallning();

  lager.lagg({ kort: ider.map((id) => ({ id, motiv: RUTER_TIO })) });
  for (const [nr, kort] of korten(ider.length).entries()) {
    assert.ok(ovanifran(kort).length > 0 && hornen(ovanifran(kort)).every((punkt) => iRutan(punkt, fram)), `${ider[nr]} uppifrån`);
    assert.ok(underifran(kort).length > 0 && hornen(underifran(kort)).every((punkt) => iRutan(punkt, bak)), `${ider[nr]} underifrån`);
  }

  // Samma lager, så att inget av den förra bildens framsidor får bli kvar.
  lager.lagg({ kort: ider.map((id) => ({ id, motiv: null })) });
  for (const [nr, kort] of korten(ider.length).entries()) {
    assert.ok(hornen([...ovanifran(kort), ...underifran(kort)]).every((punkt) => iRutan(punkt, bak)), `${ider[nr]} visar något`);
  }
});

test('ett löst kort som är vänt visar baksidan, och ligger på filten i stället för i den', () => {
  const [a, b, c, d] = kortHorn(kortplats('DC2')) as [Punkt, Punkt, Punkt, Punkt];
  const [kort] = visa({ kort: [], losa: [{ horn: [b, a, d, c], motiv: RUTER_TIO }] });
  assert.ok(kort);
  assert.ok(ovanifran(kort).length > 0 && hornen(ovanifran(kort)).every((punkt) => iRutan(punkt, ruta(null))));
  assert.ok(hornen(underifran(kort)).every((punkt) => iRutan(punkt, ruta(RUTER_TIO))));
  lika(lagst(kort), 0, 'kortets undersida');
  // Vänt runt långsidan pekar baksidans bild fortfarande bort från spelaren.
  const { v0, v1 } = ruta(null);
  for (const { lage, v } of hornen(ovanifran(kort))) {
    lika(v, v0 + ((v1 - v0) * lage.clone().sub(new Vector3(...a)).dot(new Vector3(...d).sub(new Vector3(...a)))) / hojd ** 2, 'baksidans v');
  }
});

test('ett löst kort ligger precis där hörnen säger, också på högkant', () => {
  const losa = [
    { motiv: RUTER_TIO, horn: [[0, 0.2, -1.2], [bredd, 0.2, -1.2], [bredd, 0.2 + hojd, -1.2], [0, 0.2 + hojd, -1.2]] },
  ] as const;
  const [kort] = visa({ kort: [{ id: 'DC1', motiv: null }], losa }).slice(1);
  const fram = kort!.filter(({ ut }) => ut.z > 0.9);
  assert.ok(fram.length > 0 && hornen(fram).every((punkt) => iRutan(punkt, ruta(RUTER_TIO))));
  for (const { lage } of hornen(fram)) lika(lage.z, -1.2 + tjocklek / 2, 'framsidans z');
  lika(lagst(kort!), 0.2 + tjocklek / 2, 'nederkanten');
});

test('alla kort i en hand med elva kort har var sin höjd, i varje hand', () => {
  for (const hand of Object.keys(HANDER)) {
    const korten = visa({ kort: Array.from({ length: 11 }, (_, i) => ({ id: `${hand}C${i + 1}` as KortId, motiv: RUTER_TIO })) });
    for (const [nr, kort] of korten.entries()) lika(lagst(kort), nr * tjocklek, `${hand}C${nr + 1}`);
  }
});

test('ett kort ligger alltid över dem det täcker, också när det bara täcker det närmaste', () => {
  // Dealerns rad: kort 3 täcker kort 1 och kort 4 täcker bara kort 3. Kort 2 ligger för sig.
  const steg = (ider: readonly KortId[]): number[] =>
    visa({ kort: ider.map((id) => ({ id, motiv: RUTER_TIO })) }).map((kort) => Math.round(lagst(kort) / tjocklek));
  assert.deepEqual(steg(['DC1', 'DC2', 'DC3', 'DC4', 'DC5']), [0, 0, 1, 2, 3]);
  // Kort 5 kommer sist och täcker både kort 6 på filten och kort 4, som ligger högst.
  assert.deepEqual(steg(['DC1', 'DC3', 'DC4', 'DC6', 'DC5']), [0, 1, 2, 0, 3]);
});

test('320 kort går, och två kort som inte överlappar ligger båda på filten', () => {
  assert.equal(FULLT.length, 320);
  const korten = visa({ kort: FULLT });
  assert.equal(korten.length, 320);
  for (const [nr, kort] of korten.entries()) if (FULLT[nr]!.id.endsWith('H1C1')) lika(lagst(kort), 0, FULLT[nr]!.id);
  const { nat } = uppstallning();
  assert.ok(nat.geometry.index.count >= korten.flat().length * 3, 'nätet är för litet');
});

test('en bild som inte går att lägga kastar, och den förra är kvar', () => {
  const { lager, korten } = uppstallning();
  lager.lagg({ kort: [{ id: 'P1H1C1', motiv: RUTER_TIO }, { id: 'DC1', motiv: null }] });
  const forra = JSON.stringify(korten(2));
  const ny = { id: 'P5H1C1', motiv: RUTER_TIO } as const;
  const horn = kortHorn(kortplats('DC1')) as [Punkt, Punkt, Punkt, Punkt];
  const fel: readonly (readonly [Bordsbild, RegExp])[] = [
    [{ kort: [ny, { id: 'P9H1C1' as KortId, motiv: null }] }, /P9H1C1/],
    [{ kort: [ny, { id: 'P2C1' as KortId, motiv: null }] }, /P2C1/],
    [{ kort: [ny, { id: 'P5H1C1', motiv: null }] }, /samma plats: P5H1C1/],
    [{ kort: [...FULLT, { id: 'DC13', motiv: null }] }, /rymmer 320 kort, och bilden har 321/],
    [{ kort: FULLT, losa: [{ horn, motiv: null }] }, /rymmer 320 kort, och bilden har 321/],
  ];
  for (const [bild, orsak] of fel) {
    assert.throws(() => lager.lagg(bild), orsak);
    assert.equal(JSON.stringify(korten(2)), forra);
  }
});

test('allt är ett nät som aldrig faller bort ur bilden, ger skugga och går att tömma', () => {
  const { scen, bild, lager, nat, korten } = uppstallning();
  assert.equal(nat.visible, false, 'ett tomt lager ritas');
  lager.lagg({ kort: FULLT.slice(0, 30) });
  lager.lagg({ kort: FULLT.slice(0, 2) });
  assert.equal(korten(2).length, 2);
  assert.equal(scen.children.length, 1);
  assert.ok(nat.visible && nat.castShadow && nat.receiveShadow && !nat.frustumCulled);
  assert.ok(nat.material instanceof MeshStandardMaterial && nat.material.map === bild);
  lager.lagg({ kort: [] });
  assert.equal(nat.visible, false);
});

test('det som skickas till grafikkortet räcker till allt som ritas', () => {
  const { lager, nat } = uppstallning();
  for (const antal of [320, 3, 40]) {
    const versioner = Object.values(nat.geometry.attributes).map((del) => (del as { version: number }).version);
    lager.lagg({ kort: FULLT.slice(0, antal) });
    const { index, attributes, drawRange } = nat.geometry;
    const sista = Math.max(...Array.from({ length: drawRange.count }, (_, i) => index.getX(i)));
    for (const [i, namn] of ['position', 'normal', 'uv'].entries()) {
      const del = attributes[namn];
      assert.deepEqual(del.updateRanges, [{ start: 0, count: (sista + 1) * del.itemSize }], `${namn} med ${antal} kort`);
      assert.ok(del.version > versioner[i]!, `${namn} skickas inte`);
    }
  }
});

test('slapp lämnar tillbaka nätet och materialet, men inte bilden som någon annan äger', () => {
  const { scen, bild, lager, nat } = uppstallning();
  const slappta: string[] = [];
  nat.geometry.addEventListener('dispose', () => slappta.push('nät'));
  (nat.material as MeshStandardMaterial).addEventListener('dispose', () => slappta.push('material'));
  bild.addEventListener('dispose', () => slappta.push('bild'));
  lager.lagg({ kort: FULLT });
  lager.slapp();
  assert.deepEqual(slappta.sort(), ['material', 'nät']);
  assert.equal(scen.children.length, 0);
});

test('en scen med andra kortplatser nekas innan något startas', () => {
  // En yta som kastar så fort någon rör den. Med rätt version kommer starten dit, annars prövar provet ingenting.
  const yta = new Proxy({}, { get: () => { throw new Error('ytan rördes'); } }) as Uppspelarval['yta'];
  const form = MATT.form;
  const starta = (platsversion: string) => () =>
    skapaUppspelare({
      yta,
      niva: 'enkel',
      filer: { bord: '/bord.glb' },
      fel: (orsak) => assert.fail(orsak),
      scen: {
        sceneId: 'scen-1',
        version: 1,
        dealer: { slag: 'stillbild' },
        bord: { id: 'bord-1', namn: 'Grönt bord', form, filt: '#1a7f4b', tryck: '#f0e6c8', tra: '#3b2417' },
        mattversion: MATT.version,
        platsversion,
        bakgrund: { slag: 'studio' },
        sko: { id: 'sko-1', namn: 'Sko', slag: 'sko', form },
        slask: { id: 'slask-1', namn: 'Slask', slag: 'slask', form },
        stol: null,
        stillbild: null,
      },
    });
  assert.throws(starta('giv-1-gammal'), /kortplatserna giv-1-gammal, och här gäller giv-/);
  assert.throws(starta(PLATSVERSION), (fel: Error) => !/kortplatserna/.test(fel.message));
});
