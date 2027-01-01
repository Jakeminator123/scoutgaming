// Vägen från en mottagen fil till källan, de två lätta filerna och måtten. Dockorna görs i kod, och namnen är påhittade.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HANDPROFILER as HANDMATT } from '@scout/innehall-rigg/format';
import { PROVLEDER } from '@scout/prov-klick/provdocka';
import sharp from 'sharp';
import { provaDockfil } from '../kontroll.ts';
import { taEmotDocka } from '../ta-emot.ts';
import { docka, type Dokument } from './hjalp.ts';

type Klar = Extract<Awaited<ReturnType<typeof taEmotDocka>>, { lage: 'klar' }>;
const MAN = HANDMATT.profiler.man!;
const OKAND = { handrygg: 92, langd: 157.5 };

async function klar(val: Parameters<typeof taEmotDocka>[0]): Promise<Klar> {
  const svar = await taEmotDocka(val);
  assert.equal(svar.lage, 'klar', JSON.stringify(svar));
  return svar as Klar;
}
const dokumentet = (fil: Uint8Array): Dokument =>
  JSON.parse(new TextDecoder().decode(fil.subarray(20, 20 + new DataView(fil.buffer, fil.byteOffset).getUint32(12, true))));
const utanMellanrum = (text: string): string => text.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, '');

test('en docka som är rätt ger två lätta filer och måtten, och källan är filen som den kom', async () => {
  const { tvattad, dator, telefon, ...resten } = await klar({ fil: docka(), personensNamn: null, handprofil: null });
  assert.equal(tvattad, null);
  assert.equal(telefon, dator, 'utan bilder är de två samma fil');
  assert.ok(dator.length < docka().length / 2);
  const { rad } = resten;
  assert.deepEqual(resten, { lage: 'klar', kallhojdMm: 1720, ogonMun: false, namnBort: false, rad });
  assert.deepEqual([rad.hand_profile, rad.hand_profile_version, rad.scene_height_mm], ['man', HANDMATT.version, 1720]);
  assert.match(rad.code_version, /^[0-9a-f]{7,40}-\d+$/);
});

test('utan handprofil görs inget mer, och den valda storleken går före allt annat', async () => {
  const fil = docka(OKAND, (dok) => {
    dok.asset.extras = { handprofil: 'prov70', handprofilVersion: 2 };
    dok.meshes[0].extras.targetNames[0] = 'egenForm';
  });
  assert.deepEqual(await taEmotDocka({ fil, personensNamn: null, handprofil: null }), { lage: 'handstorlek', narmast: 'kvinna', ogonMun: true });
  const { rad, ogonMun } = await klar({ fil, personensNamn: null, handprofil: 'man' });
  assert.deepEqual([rad.hand_profile, rad.hand_profile_version, ogonMun], ['man', HANDMATT.version, true]);
});

test('ett namn i nod, material och extra uppgifter är borta ur alla tre filerna, och det som riggen läser är kvar', async () => {
  const band = { halfLength: 0.03, pivot: [0.28, 0, 0], axis: [1, 0, 0], bindRotation: [0, 0, 0, 1], recipe: 'ring-2' };
  const fil = docka(MAN, (dok) => {
    const noden = (namn: string): Dokument => dok.nodes.find((nod: Dokument) => nod.name === namn);
    dok.extras = { beställare: 'Provperson A' };
    dok.asset = { ...dok.asset, generator: 'Program för Provperson', copyright: '© Provperson A', extras: {
      gamesGrundperson: 1, casinoLangdCm: 181, handprofil: 'man', handprofilVersion: 3, kalla: 'PROVPERSON-A.blend',
      casinoRig: { version: 1, faceCalibration: { version: 1, appliedToMorphDeltas: { jawOpen: { applied: 0.5 } }, by: 'Provperson A' } },
      munBlick: { version: 2, kommentar: 'prövad av Provperson', drivning: { ogon: { Left: { stangt_vid: 0.8 } }, glipa: 1 } },
    } };
    dok.nodes.at(-1).name = 'Provperson A kropp';
    noden('LeftForeArmTwist2').extras = { from: 'Provperson A' };
    noden('Spine1').name = 'Provperson_rygg';
    dok.skins[0].name = 'Provperson A';
    dok.skins[0].extras = { avatarElbows: { bands: { Left: { ...band, helpers: ['Provperson_rygg'], for: 'Provperson A' } } }, by: 'Provperson A' };
    dok.meshes[0].name = 'provperson_a';
    dok.meshes[0].extras.targetNames[3] = 'provperson ler';
    dok.materials[0].name = 'Hud, Pröv-Person';
    dok.animations[0].name = 'Provperson A vilar';
    dok.scenes[0].name = 'Provperson A';
    dok.accessors[0].name = 'Provperson A';
    dok.extensionsUsed = ['KHR_xmp_json_ld'];
    dok.extensions = { KHR_xmp_json_ld: { packets: [{ 'dc:creator': 'Provperson A' }] } };
  });
  assert.equal(provaDockfil(fil).lage, 'mottagen');
  const { tvattad, dator, telefon, namnBort, rad } = await klar({ fil, personensNamn: 'Provperson A', handprofil: null });
  assert.equal(namnBort, true);
  for (const [namn, en] of Object.entries({ tvattad: tvattad!, dator, telefon })) {
    assert.ok(!utanMellanrum(new TextDecoder('latin1').decode(en)).includes('provperson'), `namnet står kvar i ${namn}`);
  }

  const dok = dokumentet(tvattad!);
  assert.deepEqual(dok.asset, { version: '2.0', extras: {
    gamesGrundperson: 1, casinoLangdCm: 181, handprofil: 'man', handprofilVersion: 3,
    casinoRig: { version: 1, faceCalibration: { version: 1, appliedToMorphDeltas: { jawOpen: { applied: 0.5 } } } },
    munBlick: { drivning: { ogon: { Left: { stangt_vid: 0.8 } } } },
  } });
  // Ryggens andra led är ingen som riggen kräver, så den kan heta vad som helst i filen. Här får den ett nummer.
  const nr = PROVLEDER.findIndex(({ namn }) => namn === 'Spine1');
  assert.deepEqual(dok.skins[0].joints.map((led: number) => dok.nodes[led].name), PROVLEDER.map(({ namn }) => (namn === 'Spine1' ? `led-${nr}` : namn)));
  assert.deepEqual(dok.skins[0].extras, { avatarElbows: { bands: { Left: { ...band, helpers: [`led-${nr}`] } } } });
  assert.deepEqual(dok.meshes[0].extras, { targetNames: ['jawOpen', 'eyeBlinkLeft', 'eyeBlinkRight', 'form-3', 'mouthSmileRight'] });
  // Filen anger 181 cm, och figurmodellen läser det också ur den tvättade filen. Talen efter dokumentet är orörda.
  assert.equal(rad.scene_height_mm, 1810);
  const tal = (en: Uint8Array): Uint8Array => en.subarray(20 + new DataView(en.buffer, en.byteOffset).getUint32(12, true));
  assert.deepEqual(tal(tvattad!), tal(fil));
  assert.deepEqual(provaDockfil(tvattad!), provaDockfil(fil));
});

test('också utan person får en led som riggen inte känner ett nummer, i källan och i de lätta filerna', async () => {
  const band = { halfLength: 0.03, pivot: [0.28, 0, 0], axis: [1, 0, 0], bindRotation: [0, 0, 0, 1], helpers: ['Provperson_rygg'] };
  const fil = docka(MAN, (dok) => {
    dok.nodes.find((nod: Dokument) => nod.name === 'Spine1').name = 'Provperson_rygg';
    dok.skins[0].extras = { avatarElbows: { bands: { Left: band } } };
  });
  const { tvattad, dator, telefon, namnBort } = await klar({ fil, personensNamn: null, handprofil: null });
  assert.equal(namnBort, false, 'ingen har sagt vems namn det är');
  const nr = PROVLEDER.findIndex(({ namn }) => namn === 'Spine1');
  const lederna = (en: Uint8Array): string[] => {
    const dok = dokumentet(en);
    return dok.skins[0].joints.map((led: number) => dok.nodes[led].name);
  };
  const vantade = PROVLEDER.map(({ namn }) => (namn === 'Spine1' ? `led-${nr}` : namn));
  for (const [namn, en] of Object.entries({ tvattad: tvattad!, dator, telefon })) {
    assert.doesNotMatch(new TextDecoder('latin1').decode(en), /provperson/i, namn);
    assert.deepEqual(lederna(en).toSorted(), vantade.toSorted(), namn);
  }
  assert.deepEqual(dokumentet(tvattad!).skins[0].extras, { avatarElbows: { bands: { Left: { ...band, helpers: [`led-${nr}`] } } } });
  // Den färdiga källan tas emot en gång till som den är.
  assert.equal((await klar({ fil: tvattad!, personensNamn: null, handprofil: null })).tvattad, null);
});

test('beskedet om ett namn kommer bara när personens namn stod i det som togs bort', async () => {
  const bort = async (personensNamn: string, material: string): Promise<boolean> =>
    (await klar({ fil: docka(MAN, (dok) => { dok.materials[0].name = material; }), personensNamn, handprofil: null })).namnBort;
  assert.equal(await bort('Provperson Åsén', 'tyg'), false);
  assert.equal(await bort('Provperson Åsén', 'TYG-ASEN_2'), true, 'utan accenter, skiljetecken och stora bokstäver');
  // Två bokstäver finns i nästan varje ord. Lederna och formerna är inte borta, så deras bokstäver räknas aldrig.
  assert.equal(await bort('Ty Provperson', 'tyg'), false);
  assert.equal(await bort('Arm Provperson', 'tyg'), false);
});

test('bilderna blir mindre på telefonen, och en trasig bild eller en för tung docka är ett svar', async () => {
  const bild = (sida: number, brus = false): Promise<Uint8Array> =>
    sharp({ create: { width: sida, height: sida, channels: 3, background: '#8a6a50', ...(brus && { noise: { type: 'gaussian' as const, mean: 128, sigma: 60 } }) } }).png().toBuffer();
  const medBild = (innehall: Uint8Array): Uint8Array<ArrayBuffer> => {
    const utan = docka();
    const fylld = Math.ceil(innehall.length / 4) * 4;
    const slut = new DataView(utan.buffer).getUint32(12, true) + 20;
    const tal = new DataView(utan.buffer).getUint32(slut, true);
    const utokad = docka(MAN, (dok) => {
      dok.buffers[0].byteLength = tal + fylld;
      dok.bufferViews.push({ buffer: 0, byteOffset: tal, byteLength: innehall.length });
      dok.images = [{ bufferView: dok.bufferViews.length - 1, mimeType: 'image/png' }];
      dok.textures = [{ source: 0 }];
      dok.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
    });
    const ny = new Uint8Array(utokad.length + fylld);
    ny.set(utokad);
    ny.set(innehall, utokad.length);
    const vy = new DataView(ny.buffer);
    vy.setUint32(8, ny.length, true);
    vy.setUint32(20 + vy.getUint32(12, true), tal + fylld, true);
    return ny;
  };
  const sidan = async (fil: Uint8Array): Promise<number | undefined> => {
    const dok = dokumentet(fil);
    const vy = dok.bufferViews[dok.images[0].bufferView];
    const start = 28 + new DataView(fil.buffer, fil.byteOffset).getUint32(12, true) + (vy.byteOffset ?? 0);
    return (await sharp(fil.subarray(start, start + vy.byteLength)).metadata()).width;
  };
  const val = { personensNamn: null, handprofil: null };
  const { dator, telefon } = await klar({ ...val, fil: medBild(await bild(3000)) });
  assert.deepEqual([await sidan(dator), await sidan(telefon)], [2048, 1024]);

  const trasig = await bild(64);
  trasig.fill(0, 20);
  assert.deepEqual(await taEmotDocka({ ...val, fil: medBild(trasig) }), { lage: 'nekad', brist: 'olaslig' });
  assert.deepEqual(await taEmotDocka({ ...val, fil: medBild(await bild(2048, true)) }), { lage: 'nekad', brist: 'for-tung' });
  // Ett nej från kontrollen går rakt ut.
  assert.deepEqual(await taEmotDocka({ ...val, fil: docka().subarray(0, 100) }), { lage: 'nekad', brist: 'olaslig' });
});
