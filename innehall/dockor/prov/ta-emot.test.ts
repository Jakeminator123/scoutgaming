// Vägen från en mottagen fil till källan, de två lätta filerna och måtten. Dockorna görs i kod, och namnen är påhittade.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baknyckel } from '@scout/innehall-rigg/baka';
import { avlasare, forScen, loadFigure } from '@scout/innehall-rigg/figur';
import { HANDPROFILER as HANDMATT } from '@scout/innehall-rigg/format';
import { helGiv, kallkort } from '@scout/innehall-rorelser/prov/provspar';
import { PROVLEDER } from '@scout/prov-klick/provdocka';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import sharp from 'sharp';
import { Bone, PropertyBinding } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { provaDockfil } from '../kontroll.ts';
import { bakaRorelser, taEmotDocka } from '../ta-emot.ts';
import { docka, type Dokument, PREFIX } from './hjalp.ts';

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
  const { rad, bakare } = resten;
  assert.deepEqual(resten, { lage: 'klar', kallhojdMm: 1720, ogonMun: false, namnBort: false, rad, bakare });
  assert.equal(bakare.rad, rad, 'rörelserna bakas med samma mått');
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

/** Lederna som scenen hittar dem: `laddaDocka` i visning/scen3d slår upp varje led på filens eget namn. */
async function scenensLeder(fil: Uint8Array): Promise<string[]> {
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(fil.slice().buffer, '');
  const leder: string[] = [];
  scene.traverse((del) => void (del instanceof Bone && leder.push((del.userData as { name?: string }).name ?? del.name)));
  return leder;
}
/** Lederna som en bakad rörelse nämner: bakningen läser av riggens kopia med just den här. Roten heter ''. */
const bakadeLeder = async (kalla: Uint8Array): Promise<string[]> =>
  Object.keys(avlasare(await loadFigure(forScen(kalla, true), { person: true }))(null).leder).filter((namn) => namn !== '');

const TOPP = 'LeftHandIndex4_End';
/** En docka med en fingertopp utanför skelettets lista och en led som riggen inte känner. `andra` ändrar resten sist. */
const medPrefix = (prefix: string, andra: (dok: Dokument) => void = () => {}): Uint8Array<ArrayBuffer> => docka(MAN, (dok) => {
  const noden = (namn: string): Dokument => dok.nodes.find((nod: Dokument) => nod.name === namn);
  noden('Spine1').name = 'Egen_rygg';
  noden('LeftHandIndex3').children = [dok.nodes.length];
  for (const nr of dok.skins[0].joints) dok.nodes[nr].name = prefix + dok.nodes[nr].name;
  dok.nodes.push({ name: prefix + TOPP });
  andra(dok);
});

test('en docka med prefix framför lederna blir samma filer som en utan, och scenen hittar varje led som en bakad rörelse nämner', async () => {
  const val = { personensNamn: null, handprofil: null };
  const utan = await klar({ ...val, fil: medPrefix('') });
  for (const prefix of PREFIX) {
    const fil = medPrefix(prefix);
    const { tvattad, dator, telefon, bakare: _bakare, ...resten } = await klar({ ...val, fil });
    const kalla = tvattad ?? fil;
    const bakade = await bakadeLeder(kalla);
    for (const [namn, en] of Object.entries({ dator, telefon })) {
      const leder = await scenensLeder(en);
      for (const led of ['LeftArm', 'LeftHand', 'RightArm', 'RightHand']) assert.ok(leder.includes(led), `${prefix} ${namn}: scenen hittar inte ${led}`);
      assert.deepEqual(leder.toSorted(), bakade.toSorted(), `${prefix} ${namn}`);
      assert.ok(dokumentet(en).nodes.some((nod: Dokument) => nod.name === TOPP), `${prefix} ${namn}: fingertoppen`);
    }
    // Bara namnen är bytta: källan, de lätta filerna och måtten är desamma till sista byten.
    for (const [namn, a, b] of [['källan', kalla, utan.tvattad!], ['dator', dator, utan.dator], ['telefon', telefon, utan.telefon]] as const) {
      assert.ok(Buffer.from(a).equals(b), `${prefix} ${namn} är en annan fil`);
    }
    const { tvattad: _, dator: _dator, telefon: _telefon, bakare: _utans, ...utans } = utan;
    assert.deepEqual(resten, utans, prefix);
    assert.equal((await klar({ ...val, fil: kalla })).tvattad, null, 'den färdiga källan tas emot en gång till som den är');
  }
});

test('armbågarnas mått följer sina leder när prefixet stryks, och prefixet räknas aldrig som en persons namn', async () => {
  const armbagar = (prefix: string) => (dok: Dokument): void => {
    const helpers = ['LeftForeArmTwist1', 'Egen_rygg'].map((namn) => prefix + namn);
    dok.skins[0].extras = { avatarElbows: { bands: { Left: { halfLength: 0.03, pivot: [0.28, 0, 0], axis: [1, 0, 0], bindRotation: [0, 0, 0, 1], helpers } } } };
  };
  const nr = PROVLEDER.findIndex(({ namn }) => namn === 'Spine1');
  for (const personensNamn of [null, 'Arm Rig']) {
    const val = { personensNamn, handprofil: null };
    const utan = await klar({ ...val, fil: medPrefix('', armbagar('')) });
    assert.equal(utan.namnBort, false);
    // Måtten kan peka ut lederna med prefix eller utan: riggen läser dem mot sin egen kopia.
    for (const iArmbagen of ['mixamorig:', '']) {
      const { tvattad, namnBort, rad } = await klar({ ...val, fil: medPrefix('mixamorig:', armbagar(iArmbagen)) });
      assert.equal(namnBort, false);
      assert.deepEqual(dokumentet(tvattad!).skins[0].extras.avatarElbows.bands.Left.helpers, ['LeftForeArmTwist1', `led-${nr}`]);
      assert.ok(Buffer.from(tvattad!).equals(utan.tvattad!), `källan är en annan fil (${personensNamn}, ${iArmbagen})`);
      assert.deepEqual(rad, utan.rad);
    }
  }
  // Står personens namn efter prefixet är det borta, och det sägs.
  assert.equal((await klar({ fil: medPrefix('mixamorig:'), personensNamn: 'Egen Provperson', handprofil: null })).namnBort, true);
});

/** Så sparar three en docka som den själv har laddat: punkt och kolon är borta ur ledens namn, och hela namnet står i extras. */
const sparadAvThree = (dok: Dokument): void => {
  for (const nod of dok.nodes) if (nod.name) Object.assign(nod, { extras: { name: nod.name, egen: 1 }, name: PropertyBinding.sanitizeNodeName(nod.name) });
};

test('ledens andra namn, i extras, följer aldrig med: källan, de lätta filerna och en bakad rörelse säger samma namn', async () => {
  const val = { personensNamn: null, handprofil: null };
  const filer = {
    'riggen känner alla leder': docka(MAN, sparadAvThree),
    'utan prefix, med en okänd led': medPrefix('', sparadAvThree),
    'med prefix och en okänd led': medPrefix('mixamorig:', sparadAvThree),
    // Utan text i extras tar three sitt eget namn på leden, utan punkten.
    'extras utan text': docka(MAN, (dok) => void (dok.nodes.find((nod: Dokument) => nod.name === 'eye.L').extras = { name: null })),
  };
  for (const [namn, fil] of Object.entries(filer)) {
    assert.equal(provaDockfil(fil).lage, 'mottagen', namn);
    const { tvattad, dator, telefon } = await klar({ ...val, fil });
    const kalla = tvattad ?? fil;
    const bakade = (await bakadeLeder(kalla)).toSorted();
    for (const en of [kalla, dator, telefon]) assert.deepEqual((await scenensLeder(en)).toSorted(), bakade, namn);
    assert.deepEqual(bakade.filter((led) => /Egen|mixamorig/.test(led)), [], namn);
    assert.equal(bakade.length, PROVLEDER.length, namn);
    assert.equal((await klar({ ...val, fil: kalla })).tvattad, null, `${namn}: den färdiga källan tas emot en gång till som den är`);
  }
});

test('personens namn i en leds extras är borta, och det sägs, men riggens egna namn räknas inte', async () => {
  const fil = docka(MAN, (dok) => void (dok.nodes.find((nod: Dokument) => nod.name === 'Spine1').extras = { name: 'Egen_rygg' }));
  const { tvattad, namnBort } = await klar({ fil, personensNamn: 'Egen Provperson', handprofil: null });
  assert.equal(namnBort, true);
  assert.doesNotMatch(new TextDecoder('latin1').decode(tvattad!), /egen/i);
  assert.equal((await klar({ fil: medPrefix('mixamorig:', sparadAvThree), personensNamn: 'Arm Rig', handprofil: null })).namnBort, false);
});

test('två noder får aldrig samma namn för att ett prefix stryks', async () => {
  // Två fingertoppar utanför skelettets lista. Riggen läser ingen av dem och släpper därför fram filen.
  const fil = docka(MAN, (dok) => void dok.nodes.push({ name: TOPP }, { name: `mixamorig:${TOPP}` }));
  const { tvattad, dator } = await klar({ fil, personensNamn: null, handprofil: null });
  for (const en of [tvattad ?? fil, dator]) {
    const namnen = dokumentet(en).nodes.flatMap(({ name }: Dokument) => name ?? []);
    assert.equal(new Set(namnen).size, namnen.length);
  }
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

test('ett avbrott mitt i bakningen släpps fram före nästa rörelse', async () => {
  const stopp = new AbortController();
  const bakade: unknown[] = [];
  const { bakare } = await klar({ fil: docka(), personensNamn: null, handprofil: null });
  const rorelse = { ...helGiv(kallkort('P4H1C1')), handling: 'ge-kort' };
  const en = { ...rorelse, id: baknyckel('ab'.repeat(32), rorelse) };
  const raknar: typeof bakare = {
    ...bakare,
    bakad(nasta) {
      bakade.push(nasta);
      // Som livstecknet i dealerworkern: en klocka, som bara får sin tur när räkningen släpper fram den.
      setImmediate(() => stopp.abort(new Error('avbrutet')));
      return bakare.bakad(nasta);
    },
  };
  await assert.rejects(bakaRorelser(raknar, [en, en, en], stopp.signal), { message: 'avbrutet' });
  assert.equal(bakade.length, 1);
});
