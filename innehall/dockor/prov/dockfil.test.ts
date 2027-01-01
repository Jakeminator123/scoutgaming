// Kontrollen av en färdig docka: en GLB per rad i planens tabell, alla gjorda i kod.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HANDPROFILER as HANDMATT, LEDLISTA, MIMIK } from '@scout/innehall-rigg/format';
import { provdocka } from '@scout/prov-klick/provdocka';
import { HANDPROFILER } from '../format.ts';
import { dockfilForStor, provaDockfil, STORSTA_DOCKFIL } from '../kontroll.ts';
import { docka, type Dokument, PREFIX } from './hjalp.ts';

const MAN = HANDMATT.profiler.man!;
const med = (andra: (dok: Dokument) => void): Uint8Array<ArrayBuffer> => docka(MAN, andra);
const nekad = (fil: Uint8Array): string | null => {
  const svar = provaDockfil(fil);
  return svar.lage === 'nekad' ? svar.brist : null;
};
/** En kopia med ett ändrat tal i huvudet. */
const medTal = (plats: number, tal: number): Uint8Array => {
  const fil = docka();
  new DataView(fil.buffer).setUint32(plats, tal, true);
  return fil;
};
const noden = (dok: Dokument, namn: string): Dokument => dok.nodes.find((nod: Dokument) => nod.name === namn);

test('en docka som är rätt tas emot utan brister, med sin egen höjd', () => {
  assert.deepEqual(provaDockfil(docka()), { lage: 'mottagen', brister: [], profil: 'man', narmast: 'man', kallhojdMm: 1720 });
  // Samma docka i en större buffert, som när fliken läser en bit av en fil.
  const fil = docka();
  const inuti = new Uint8Array(fil.length + 7);
  inuti.set(fil, 7);
  assert.deepEqual(provaDockfil(inuti.subarray(7)), provaDockfil(fil));
});

test('filen läses bara som en hel GLB i version 2 med allt i sig', () => {
  const hel = docka();
  const fall: Record<string, Uint8Array> = {
    tom: new Uint8Array(0),
    'inte en GLB': new TextEncoder().encode('{"asset":{"version":"2.0"}}'.padEnd(64)),
    avklippt: hel.subarray(0, hel.length - 4),
    'bara huvudet': hel.subarray(0, 30),
    'version 1': medTal(4, 1),
    'trasigt dokument': hel.map((byte, plats) => (plats === 20 ? 0x78 : byte)),
    'dokument utan innehåll': med((dok) => { for (const falt of Object.keys(dok)) delete dok[falt]; }),
    'bild utanför filen': med((dok) => { dok.images = [{ uri: 'https://bilder.example/hud.png' }]; }),
    'tal utanför filen': med((dok) => { dok.buffers[0].uri = 'kropp.bin'; }),
    'en lista som slutar utanför filen': med((dok) => { dok.bufferViews[0].byteLength = hel.length; }),
    packad: med((dok) => { dok.extensionsRequired = ['EXT_meshopt_compression']; }),
  };
  for (const [namn, fil] of Object.entries(fall)) assert.equal(nekad(fil), 'olaslig', namn);
});

test('högst 256 MiB, prövat på talet', () => {
  assert.equal(STORSTA_DOCKFIL, 268_435_456);
  assert.deepEqual([dockfilForStor(STORSTA_DOCKFIL), dockfilForStor(STORSTA_DOCKFIL + 1)], [false, true]);
  // En så stor vy av inget: prövningen tittar på längden först och läser aldrig filen.
  const stor = { byteLength: STORSTA_DOCKFIL + 1, get buffer(): never { return assert.fail('filen läses'); } } as unknown as Uint8Array;
  assert.equal(nekad(stor), 'olaslig');
});

test('en hel fil vars skelett eller hud inte duger kan inte röra sig', () => {
  const fall: Record<string, Uint8Array> = {
    'inget skelett': med((dok) => { delete dok.skins; }),
    'en led saknas': med((dok) => { noden(dok, 'LeftForeArm').name = 'Underarm'; }),
    'bruten kedja': med((dok) => {
      const [arm, underarm] = ['LeftForeArm', 'LeftHand'].map((namn) => noden(dok, namn));
      const hand = dok.nodes.indexOf(underarm);
      arm.children = arm.children.filter((nr: number) => nr !== hand);
      noden(dok, 'Hips').children.push(hand);
    }),
    'två leder med samma namn': med((dok) => { noden(dok, 'LeftForeArmTwist2').name = 'LeftForeArmTwist1'; }),
    'en led utan namn': med((dok) => { delete noden(dok, 'LeftForeArmTwist2').name; }),
    'en yta utan hud': med((dok) => { delete dok.nodes.at(-1).skin; }),
    'fem leder per hörn': med((dok) => { dok.meshes[0].primitives[0].attributes.WEIGHTS_1 = dok.meshes[0].primitives[0].attributes.WEIGHTS_0; }),
    'i centimeter': med((dok) => { noden(dok, 'Hips').scale = [100, 100, 100]; }),
  };
  // Vikterna ligger i talen. Den första är 1, och summan ska bli en annan.
  const vikter = docka();
  const vy = new DataView(vikter.buffer);
  const slut = 20 + vy.getUint32(12, true);
  const dok = JSON.parse(new TextDecoder().decode(vikter.subarray(20, slut))) as Dokument;
  const { bufferView } = dok.accessors[dok.meshes[0].primitives[0].attributes.WEIGHTS_0];
  vy.setFloat32(slut + 8 + dok.bufferViews[bufferView].byteOffset, 0.9, true);
  for (const [namn, fil] of Object.entries({ ...fall, 'vikter som inte blir ett': vikter })) assert.equal(nekad(fil), 'ror-sig-inte', namn);
});

test('utan blick, blinkning eller käke tas dockan emot med bristen ogon-mun', () => {
  const brister = (andra: (dok: Dokument) => void): unknown => {
    const svar = provaDockfil(med(andra));
    return svar.lage === 'mottagen' ? svar.brister : svar.brist;
  };
  const utanForm = (form: string) => (dok: Dokument): void => {
    const { targetNames } = dok.meshes[0].extras;
    targetNames[targetNames.indexOf(form)] = 'egenForm';
  };
  const utanOgonleder = (dok: Dokument): void => void (noden(dok, 'eye.L').name = 'hjalp');
  for (const form of ['jawOpen', 'eyeBlinkLeft', 'eyeBlinkRight']) assert.deepEqual(brister(utanForm(form)), ['ogon-mun'], form);
  assert.deepEqual(brister(utanOgonleder), ['ogon-mun']);
  assert.deepEqual(brister((dok) => { delete dok.meshes[0].extras; }), ['ogon-mun']);

  // Utan ögonleder räcker alla åtta former för blicken. Saknas en räcker de inte.
  const medFormer = (former: readonly string[]) => (dok: Dokument): void => {
    utanOgonleder(dok);
    dok.meshes[0].extras.targetNames.push(...former);
    dok.meshes[0].primitives[0].targets.push(...former.map(() => dok.meshes[0].primitives[0].targets[0]));
  };
  const blicken = MIMIK.gemensam.filter((form) => form.startsWith('eyeLook'));
  assert.equal(blicken.length, 8);
  assert.deepEqual(brister(medFormer(blicken)), []);
  assert.deepEqual(brister(medFormer(blicken.slice(1))), ['ogon-mun']);
});

test('varje handprofil känns igen inom 3 mm, och en hand mitt emellan ger den närmaste som förslag', () => {
  assert.deepEqual([...HANDPROFILER], Object.keys(HANDMATT.profiler), 'samma namn och ordning som i riggens lista');
  const profilen = (handrygg: number, langd: number): unknown => {
    const svar = provaDockfil(docka({ handrygg, langd }));
    return svar.lage === 'mottagen' ? [svar.profil, svar.narmast, svar.brister] : svar.brist;
  };
  for (const namn of HANDPROFILER) {
    const { handrygg, langd } = HANDMATT.profiler[namn]!;
    for (const [dr, dl] of [[0, 0], [2.9, -2.9], [-2.9, 2.9]] as const) {
      if (namn !== 'kvinna' && dr !== 0) continue;
      assert.deepEqual(profilen(handrygg + dr, langd + dl), [namn, namn, []], `${namn} ${dr} ${dl}`);
    }
  }
  // 4,5 mm från båda profilerna med samma handrygg. Då avgör bredden: klossarnas hand är 84 mm bred, som kvinna, och prov70 är 89.
  assert.deepEqual(profilen(92, 157.5), [null, 'kvinna', ['handstorlek']]);
  assert.deepEqual(profilen(101.1, MAN.langd), [null, 'man', ['handstorlek']]);
  // Uppgiften i filen räknas aldrig, varken när den stämmer eller inte.
  const ljuger = docka({ handrygg: 92, langd: 157.5 }, (dok) => { dok.asset.extras = { handprofil: 'kvinna', handprofilVersion: 3 }; });
  assert.deepEqual((provaDockfil(ljuger) as Dokument).profil, null);
  // Passar bara den ena handen passar ingen profil.
  const enHand = med((dok) => { noden(dok, 'RightHandMiddle1').translation[0] *= 1.1; });
  assert.deepEqual((provaDockfil(enHand) as Dokument).profil, null);
});

test('en led med ett vanligt prefix är samma led', () => {
  for (const prefix of PREFIX) {
    const fil = med((dok) => {
      for (const nod of dok.nodes) if (LEDLISTA.leder.includes(nod.name)) nod.name = prefix + nod.name;
    });
    assert.deepEqual(provaDockfil(fil), provaDockfil(docka()), prefix);
    // Med och utan prefix är det två leder med samma namn, också när riggen inte kräver leden eller när den ena är en vanlig nod.
    assert.equal(nekad(med((dok) => { noden(dok, 'LeftForeArmTwist2').name = `${prefix}LeftForeArmTwist1`; })), 'ror-sig-inte', prefix);
    assert.equal(nekad(med((dok) => { dok.nodes.push({ name: `${prefix}LeftArm` }); })), 'ror-sig-inte', prefix);
  }
  assert.equal(nekad(provdocka()), null);
});
