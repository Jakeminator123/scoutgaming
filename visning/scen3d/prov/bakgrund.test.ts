import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import { MATT } from '@scout/innehall-bord/matt';
import { Color, Light, Mesh, MeshStandardMaterial, Scene, SpotLight, Vector3, WebGLRenderTarget } from 'three';
import { skapaBakgrund } from '../bakgrund.ts';
import { laggStudio } from '../studio.ts';

const GRON: Bakgrundsvisning = { slag: 'farg', farg: GRONT };
const STUDIO: Bakgrundsvisning = { slag: 'studio' };
const BILD = { bild: '/rum.jpg', telefonbild: null, horisont: 0, ljusstyrka: 1, oskarpa: 0, ljus: null };
const PLATT: Bakgrundsvisning = { ...BILD, slag: 'platt' };

function uppstallning(skugga = 1024) {
  const scen = new Scene();
  const studio = laggStudio(scen, skugga);
  const golv = scen.getObjectByName('golv');
  assert.ok(golv instanceof Mesh);
  const fond = () => (scen.background instanceof Color ? `#${scen.background.getHexString()}` : null);
  const lampor = () => {
    const alla: unknown[] = [];
    scen.traverseVisible((del) => 'isLight' in del && alla.push(del));
    return alla.length;
  };
  return { scen, studio, golv, fond, lampor, bakgrund: skapaBakgrund(scen, studio) };
}

test('färg till studio och tillbaka: golvet syns bara i studion, och lamporna lyser alltid', () => {
  const { golv, fond, lampor, bakgrund } = uppstallning();
  const nu = () => ({ fond: fond(), golv: golv.visible, lampor: lampor() });
  const gron = { fond: GRONT, golv: false, lampor: 5 };
  const studio = { fond: '#3f3f42', golv: true, lampor: 5 };
  void bakgrund.byt(GRON);
  assert.deepEqual(nu(), gron);
  void bakgrund.byt(STUDIO);
  assert.deepEqual(nu(), studio);
  void bakgrund.byt(GRON);
  assert.deepEqual(nu(), gron);
  void bakgrund.byt({ slag: 'farg', farg: '#1A7f4b' });
  assert.deepEqual(nu(), { ...gron, fond: '#1a7f4b' });
  void bakgrund.byt(STUDIO);
  assert.deepEqual(nu(), studio);
});

test('det gröna tar aldrig bort skuggan: bara fonden och golvet skiljer sig från den grå studion', () => {
  for (const sida of [2048, 1024]) {
    const { scen, golv, fond, bakgrund } = uppstallning(sida);
    const ljuset = () => {
      const lampor: unknown[] = [];
      scen.traverseVisible((del) => {
        if (!(del instanceof Light)) return;
        const skugga = del instanceof SpotLight && del.castShadow ? del.shadow.mapSize.toArray() : null;
        lampor.push({ slag: del.type, styrka: del.intensity, farg: del.color.getHexString(), skugga });
      });
      return lampor;
    };
    void bakgrund.byt(STUDIO);
    const studions = ljuset();
    void bakgrund.byt(GRON);
    assert.deepEqual([fond(), golv.visible], [GRONT, false]);
    assert.deepEqual(ljuset(), studions);
    const taket = scen.getObjectByProperty('type', 'SpotLight');
    assert.ok(taket instanceof SpotLight && taket.castShadow);
    assert.deepEqual(taket.shadow.mapSize.toArray(), [sida, sida]);
  }
});

test('en platt bild ger ett fel i klartext och ändrar inget', () => {
  for (const fore of [GRON, STUDIO]) {
    const { scen, golv, bakgrund } = uppstallning();
    void bakgrund.byt(fore);
    const forra = { fond: scen.background, golv: golv.visible, delar: scen.children.length };
    assert.throws(() => bakgrund.byt(PLATT, '/platt.jpg'), { message: 'Bakgrunder med bild går inte att visa än. Välj en färg eller studion.' });
    assert.equal(scen.background, forra.fond);
    assert.deepEqual([golv.visible, scen.children.length], [forra.golv, forra.delar]);
  }
});

test('golvet ligger på måttens djup under filten', () => {
  const { golv } = uppstallning();
  assert.equal(golv.getWorldPosition(new Vector3()).y, -MATT.golv.underFilten);
});

test('skuggans storlek skickas in, och 0 är ingen skugga', () => {
  for (const [skugga, sidor] of [[2048, [2048]], [0, []]] as const) {
    const { scen } = uppstallning(skugga);
    const med: number[] = [];
    scen.traverse((del) => del.castShadow && del instanceof SpotLight && med.push(del.shadow.mapSize.x));
    assert.deepEqual(med, sidor);
  }
});

test('slapp tar bort allt ur scenen och lämnar tillbaka golvet och skuggkartan', () => {
  const { scen, studio, golv, bakgrund } = uppstallning();
  void bakgrund.byt(STUDIO);
  assert.ok(golv.material instanceof MeshStandardMaterial && golv.material.alphaMap);
  const tak = scen.getObjectByProperty('type', 'SpotLight');
  assert.ok(tak instanceof SpotLight);
  // Ritaren skapar skuggkartan först när den ritar. Här får lampan en egen.
  const karta = new WebGLRenderTarget(1, 1);
  tak.shadow.map = karta;
  const kvar = new Set(['nät', 'yta', 'toning', 'skugga']);
  golv.geometry.addEventListener('dispose', () => kvar.delete('nät'));
  golv.material.addEventListener('dispose', () => kvar.delete('yta'));
  golv.material.alphaMap.addEventListener('dispose', () => kvar.delete('toning'));
  karta.addEventListener('dispose', () => kvar.delete('skugga'));
  studio.slapp();
  assert.deepEqual([...kvar], []);
  assert.deepEqual([scen.children.length, scen.background], [0, null]);
});
