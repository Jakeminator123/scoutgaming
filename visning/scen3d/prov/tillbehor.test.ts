// Skon och slasken mot de uppmätta måtten. Proven läser hörnen i näten som ritas.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Punkt, Tillbehor } from '@scout/innehall-bord/format';
import { skomynning, slaskmitt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { Mesh, MeshStandardMaterial, Scene, Vector3 } from 'three';
import { skapaTillbehor } from '../tillbehor.ts';

const [SKO, SLASK] = [SKOR[0]!, SLASKAR[0]!];

function uppstallning(sko = SKO, slask = SLASK) {
  const scen = new Scene();
  const tillbehor = skapaTillbehor(scen);
  tillbehor.byt({ sko, slask });
  const del = (namn: string): Mesh & { material: MeshStandardMaterial } => {
    const nat = scen.getObjectByName(namn);
    assert.ok(nat instanceof Mesh && nat.material instanceof MeshStandardMaterial, `${namn} saknas`);
    return nat as Mesh & { material: MeshStandardMaterial };
  };
  const falt = (namn: string, vad: 'position' | 'normal'): Vector3[] => {
    const lagen = del(namn).geometry.getAttribute(vad);
    return Array.from({ length: lagen.count }, (_, i) => new Vector3().fromBufferAttribute(lagen, i));
  };
  return { scen, tillbehor, del, falt };
}

function narmast(punkter: readonly Vector3[], horn: Punkt, hogst: number, namn: string): void {
  const avstand = Math.min(...punkter.map((p) => p.distanceTo(new Vector3(...horn))));
  assert.ok(avstand <= hogst, `${namn}: närmaste hörn är ${(avstand * 1000).toFixed(1)} mm bort`);
}

test('skons, glidplattans och slaskens hörn ligger där de är uppmätta', () => {
  const { falt } = uppstallning();
  const [skon, slasken] = [falt('skon', 'position'), falt('slasken', 'position')];
  // Skon är mätt i en bild och är inte helt vinkelrät. Högst 3,5 mm skiljer.
  for (const [namn, horn] of Object.entries(MATT.sko.fot)) narmast(skon, horn, 0.0035, `skons fot ${namn}`);
  for (const [i, horn] of MATT.sko.framsida.entries()) narmast(skon, horn, 0.0035, `skons framsida ${i}`);
  for (const [i, horn] of MATT.glidplatta.horn.entries()) narmast(skon, horn, 1e-6, `glidplattan ${i}`);
  for (const [i, horn] of MATT.slask.fot.entries()) narmast(slasken, horn, 0.0035, `slaskens fot ${i}`);
  const hojd = (punkter: readonly Vector3[]) => Math.max(...punkter.map(({ y }) => y));
  assert.ok(Math.abs(hojd(skon) - MATT.sko.hojdBak) < 1e-6);
  assert.ok(Math.abs(hojd(slasken) - MATT.slask.hojd) < 1e-6);
  for (const { y } of [...skon, ...slasken]) assert.ok(y > -1e-6, 'Något ligger under filten.');
});

test('korten i lådorna ryms, och kortet som dras ur skon ligger framför dem', () => {
  const { falt } = uppstallning();
  const { mitt, ut } = skomynning(MATT);
  const [m, normal] = [new Vector3(...mitt), new Vector3(...ut)];
  for (const p of falt('skon-kort', 'position')) {
    assert.ok(p.clone().sub(m).dot(normal) < -MATT.kort.tjocklek, 'Kortleken når nästa kort.');
    assert.ok(p.y > 0 && p.y < MATT.sko.hojdBak);
  }
  const { mitt: slaskens } = slaskmitt(MATT);
  for (const p of falt('slasken-kort', 'position')) {
    assert.ok(Math.hypot(p.x - slaskens[0], p.z - slaskens[2]) < Math.hypot(MATT.slask.bredd, MATT.slask.djup) / 2);
    assert.ok(p.y < MATT.slask.hojd);
  }
});

test('plasten täcker aldrig ett kort fel: den skriver inget djup, och glidplattan är lägre än ett kort', () => {
  const { del, falt } = uppstallning();
  for (const namn of ['skon', 'slasken']) {
    const { material, renderOrder, castShadow } = del(namn);
    assert.deepEqual([material.transparent, material.depthWrite, material.depthTest, castShadow], [true, false, true, false]);
    // Trycket på filten har ordningen 0 och är också genomskinligt.
    assert.ok(renderOrder > 0);
  }
  const [a, b, c, d] = MATT.glidplatta.horn;
  const nara = falt('skon', 'position').filter((p) => [a, b, c, d].some((h) => Math.hypot(p.x - h[0], p.z - h[2]) < 1e-6));
  assert.ok(nara.length > 0);
  for (const { y } of nara) assert.ok(y < MATT.kort.tjocklek);
});

test('ytorna vänder utåt', () => {
  const { falt } = uppstallning();
  // Kortleken är en enda form, så alla dess ytor vänder från mitten. Trianglarnas ordning säger vilken sida som ritas.
  for (const namn of ['skon-kort', 'slasken-kort']) {
    const [lagen, normaler] = [falt(namn, 'position'), falt(namn, 'normal')];
    const mitt = lagen.reduce((summa, p) => summa.add(p), new Vector3()).divideScalar(lagen.length);
    for (let i = 0; i < lagen.length; i += 3) {
      const [a, b, c] = [lagen[i]!, lagen[i + 1]!, lagen[i + 2]!];
      const ut = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      assert.ok(ut.dot(normaler[i]!) > 0.99);
      assert.ok(ut.dot(a.clone().sub(mitt)) > 0);
    }
  }
});

/** Färg och täckning i alla hörn. */
const farger = (namn: string, sko: Tillbehor, slask: Tillbehor): number[] =>
  Array.from(uppstallning(sko, slask).del(namn).geometry.getAttribute('color').array);

test('varje val i listan har ett eget utseende, och ett okänt id ritas som det första', () => {
  for (const [lista, slag, namn] of [[SKOR, 'sko', 'skon'], [SLASKAR, 'slask', 'slasken']] as const) {
    assert.deepEqual(lista.map(({ id }) => id), ['klar', 'rokig']);
    for (const rad of lista) assert.deepEqual([rad.slag, rad.form], [slag, MATT.form]);
    const med = (rad: Tillbehor) => (slag === 'sko' ? farger(namn, rad, SLASK) : farger(namn, SKO, rad));
    const [klar, rokig] = [med(lista[0]!), med(lista[1]!)];
    // Rökig är minst tre gånger så mörk och täcker minst dubbelt så mycket på ytorna.
    assert.ok(klar[0]! > 3 * rokig[0]! && rokig[3]! > 2 * klar[3]!);
    for (const id of ['finns-inte', 'toString']) assert.deepEqual(med({ ...lista[0]!, id }), klar);
  }
});

test('inget ritas utan val, null tar bort båda och allt minne lämnas', () => {
  const tom = new Scene();
  const inget = skapaTillbehor(tom);
  assert.equal(tom.children.length, 0);
  inget.byt(null);
  assert.equal(tom.children.length, 0);

  for (const bort of ['null', 'ett nytt val', 'slapp'] as const) {
    const { scen, tillbehor } = uppstallning();
    const kvar = new Set<string>();
    for (const nat of scen.children as Mesh[]) {
      for (const del of ['geometry', 'material'] as const) {
        kvar.add(`${nat.name} ${del}`);
        (nat[del] as MeshStandardMaterial).addEventListener('dispose', () => kvar.delete(`${nat.name} ${del}`));
      }
    }
    assert.equal(kvar.size, 8);
    if (bort === 'null') tillbehor.byt(null);
    else if (bort === 'slapp') tillbehor.slapp();
    else tillbehor.byt({ sko: SKOR[1]!, slask: SLASKAR[1]! });
    assert.deepEqual([...kvar], [], bort);
    assert.equal(scen.children.length, bort === 'ett nytt val' ? 4 : 0);
  }
});
