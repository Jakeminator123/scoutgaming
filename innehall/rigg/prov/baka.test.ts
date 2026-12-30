// Bakningen på provdockan: samma ställning som figurmodellen, ingen hand under filten, och inga skarvar mellan klipp.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import { Vector3, type Object3D, type SkinnedMesh } from 'three';
import { baknyckel, skapaBakare, type Docka } from '../baka.ts';
import { lasBakning, packaBakning, stallningVid, type Bakning } from '../bakfil.ts';
import { dealerlage, forScen, fotstod, loadFigure, lyftkurva, planeraSarg, poseOfFrame, type Figure } from '../figur/index.ts';
import { handmatare } from '../kontakt.ts';
import { provposer, UTANFOR, type Ruta } from './gor-facit.ts';
import { docka, dockaMedDeladHandled, FILM, KORT_CM, lagHandled, LAGEN, NAMN, rorelseUr, rutorUr } from './provrorelse.ts';

const NARA_MM = 0.1;
const ladda = (d: Docka): Promise<Figure> => loadFigure(forScen(d.fil), d.lage === 'person' ? { person: true, provLangdCm: d.langdCm } : {});
const lederna = (figur: Figure): Object3D[] => [figur.root, ...(figur.root.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh).skeleton.bones];

/** En punkt en centimeter utanför varje led. Då syns också en led som bara har vridits. */
function punkter(figur: Figure): Map<string, Vector3> {
  figur.root.updateMatrixWorld(true);
  return new Map(lederna(figur).map((led) => [led.name, led.localToWorld(new Vector3(...UTANFOR))]));
}
function langst(a: ReadonlyMap<string, Vector3>, b: ReadonlyMap<string, Vector3>): number {
  assert.deepEqual([...a.keys()], [...b.keys()]);
  return Math.max(...[...a].map(([namn, p]) => p.distanceTo(b.get(namn)!))) * 1000;
}

/** Ställer dockan med den färdiga filen, som spelaren gör. */
function stall(figur: Figure, bakning: Bakning, tid: number): void {
  const { leder } = stallningVid(bakning, tid);
  const finns = new Map(lederna(figur).map((led) => [led === figur.root ? '' : (led.userData as { name: string }).name, led]));
  for (const [namn, { vridning, lage, skala }] of Object.entries(leder)) {
    const led = finns.get(namn);
    assert.ok(led, `dockan har ingen led ${namn}`);
    if (vridning) led.quaternion.fromArray(vridning);
    if (lage) led.position.fromArray(lage);
    if (skala) led.scale.fromArray(skala);
  }
}
const bakad = async (d: Docka, rorelse: Rorelse) => {
  const { bakning, matt } = await (await skapaBakare(d)).bakad(rorelse);
  return { bakning: await lasBakning(await packaBakning(bakning)), matt };
};
/** Handens lägsta höjd i mm vid många tider, mätt på den färdiga filen. */
function lagst(figur: Figure, bakning: Bakning, tider: readonly number[]): number {
  const hander = handmatare(figur.root);
  return Math.min(...tider.flatMap((tid) => (stall(figur, bakning, tid), hander.lagst()))) * 1000;
}
const tatt = (rutor: number): number[] => Array.from({ length: (rutor - 1) * 4 + 1 }, (_, i) => i / 4);

const pose = (namn: string): Ruta => provposer().find((p) => p.namn === namn)!.ruta;
type Arm = Ruta['R'];
const medHoger = (ruta: Ruta, flytta: (p: number[]) => number[]): Ruta => {
  const { R } = ruta;
  const arm: Arm = { ...R, e: flytta(R.e), w: flytta(R.w), p: R.p.map(flytta) };
  return { ...ruta, R: arm };
};
/** Höger hand vriden runt underarmen, i grader. */
function vriden(ruta: Ruta, grader: number): Ruta {
  const handled = new Vector3().fromArray(ruta.R.w);
  const langs = handled.clone().sub(new Vector3().fromArray(ruta.R.e)).normalize();
  return medHoger(ruta, (p) => new Vector3().fromArray(p).sub(handled).applyAxisAngle(langs, (grader * Math.PI) / 180).add(handled).toArray());
}
/** Höger hand så högt att den aldrig kommer nära filten. */
const upp = (ruta: Ruta): Ruta => medHoger(ruta, ([x, y, z]) => [x!, y! + 0.15, z!]);

/** Bakar rörelsen och jämför varje led med figurmodellen, ruta för ruta. Svarar med det mesta som läget person har lagt till. */
async function jamfor(d: Docka, rorelse: Rorelse, vad: string): Promise<{ stod: number; lyft: number; sarg: number }> {
  const [facit, figur] = [await ladda(d), await ladda(d)];
  const { spar } = rorelse;
  const { bakning, matt } = await bakad(d, rorelse);
  assert.equal(matt.lyfta, 0);
  const person = d.lage === 'person';
  const stod = person ? fotstod(d.langdCm) : 0;
  const lyft = person ? lyftkurva(spar.frames, 30) : [];
  const sarg = person ? planeraSarg(facit, (n) => ({ f: spar.frames[n]!, spar }), lyft, 30, stod) : [];
  for (const [n, ruta] of spar.frames.entries()) {
    facit.pose({ ...poseOfFrame(ruta, spar.hip), ...(person ? { ...dealerlage(lyft, n, stod), sargRad: sarg[n]! } : {}) });
    stall(figur, bakning, n);
    const mm = langst(punkter(facit), punkter(figur));
    assert.ok(mm <= NARA_MM, `${vad} ruta ${n}: ${mm.toFixed(3)} mm`);
  }
  return { stod, lyft: Math.max(0, ...lyft), sarg: Math.max(0, ...sarg.flat().map(Math.abs)) };
}

for (const lage of LAGEN) {
  test(`${lage}: varje led är inom 0,1 mm från figurmodellen, i den färdiga filen`, async () => {
    for (const id of ['vila', 'ge-kort', 'lag-hand'] as const) await jamfor(docka(lage), rorelseUr(rutorUr(id)), id);
  });
}

test('person: fotstödet, armbågens lyft och armens väg över sargen följer med i filen', async () => {
  // Vänster hand går fort lågt över sargen till skon, nuddar den mitt i klippet och går samma väg tillbaka.
  const skon = pose('vid skon');
  const rutor = Array.from({ length: 21 }, (_, n): Ruta => {
    const del = Math.min(1, Math.max(0, Math.abs(n - 10) - 1) / 6);
    const flytta = (p: number[]): number[] => [p[0]! - 0.2 * del, p[1]! - 0.02 * del, p[2]! + 0.06 * del];
    return { ...skon, card: null, L: { ...skon.L, e: flytta(skon.L.e), w: flytta(skon.L.w), p: skon.L.p.map(flytta) } };
  });
  const { stod, lyft, sarg } = await jamfor(docka('person', undefined, KORT_CM), rorelseUr(rutor), 'till skon');
  // Är något av dem noll prövar jämförelsen ingenting.
  assert.ok(stod > 5 && lyft > 3 && sarg > 0.1, `fotstöd ${stod} cm, lyft ${lyft} cm, sarg ${sarg} radianer`);
});

test('en hand under filten i en ruta lyfts, och de andra rutorna rörs inte', async () => {
  const d = docka('docka', dockaMedDeladHandled());
  const rutor = rutorUr('vila', 0, 6);
  rutor[3] = lagHandled(rutor[3]!);
  const { bakning, matt } = await bakad(d, rorelseUr(rutor));
  const [facit, figur] = [await ladda(d), await ladda(d)];
  const hojder = rutor.map((ruta, n) => {
    facit.pose(poseOfFrame(ruta, rorelseUr(rutor).spar.hip));
    stall(figur, bakning, n);
    if (n !== 3) assert.ok(langst(punkter(facit), punkter(figur)) <= NARA_MM, `ruta ${n}`);
    return Math.min(...handmatare(facit.root).lagst()) * 1000;
  });
  assert.deepEqual(hojder.flatMap((mm, n) => (mm < 0 ? [n] : [])), [3], 'figurmodellen själv har handen under i rutan');
  assert.equal(matt.lyfta, 1);
  assert.ok(Math.abs(matt.storstaLyftMm - (0.05 - hojder[3]!)) < 0.001);
  assert.ok(Math.abs(lagst(figur, bakning, [3]) - 0.05) < 0.005, 'handen ligger 0,05 mm över');
  assert.ok(lagst(figur, bakning, tatt(rutor.length)) >= 0);
});

test('en hand som går under filten bara mellan två rutor får en ruta till, och landningen har samma nummer', async () => {
  const d = docka('docka');
  const rorelse = rorelseUr(rutorUr('lag-hand'), { landning: 15, handbyte: 14 });
  const { bakning, matt } = await bakad(d, rorelse);
  const { tider, landning, handbyte } = bakning.huvud;
  const figur = await ladda(d);
  assert.ok(matt.extraRutor > 0);
  assert.deepEqual(tider.filter(Number.isInteger), rorelse.spar.frames.map((_, n) => n), 'källans rutor är kvar');
  assert.ok(tider.every((tid) => Number.isInteger(tid) || (tid > 14 && tid < 15)), 'inget annat steg har fått en ruta');
  assert.deepEqual([landning, handbyte], [15, 14]);
  assert.equal(matt.lyfta, 0);
  assert.ok(lagst(figur, bakning, tatt(rorelse.spar.frames.length)) >= 0);
  assert.ok(matt.lagstMm >= 0 && matt.lagstMellanMm >= 0);
});

test('en hand som går lägst nära stegets ände hittas, och måttet är det som mäts på filen', async () => {
  // Handen vänds en sjättedels varv på en enda ruta. En fjärdedel in, mitt i och tre fjärdedelar in är den över filten, men 0,4 mm under där emellan.
  const ruta = pose('på väg från skon');
  const d = docka('docka');
  for (const rutor of [[ruta, vriden(ruta, 60)], [vriden(ruta, 60), ruta]]) {
    const { bakning, matt } = await bakad(d, rorelseUr(rutor));
    const mm = lagst(await ladda(d), bakning, Array.from({ length: 129 }, (_, i) => i / 128));
    assert.ok(mm >= 0, `${mm.toFixed(3)} mm`);
    assert.ok(Math.abs(mm - matt.lagstMellanMm) < 0.01, `${matt.lagstMellanMm.toFixed(3)} mm i måttet, ${mm.toFixed(3)} på filen`);
  }
});

test('en hand som är över filten mitt i steget men under vid sidan om mitten hittas', async () => {
  const ruta = pose('på väg från skon');
  const d = docka('docka');
  for (const rutor of [[ruta, vriden(ruta, 65)], [vriden(ruta, 65), ruta]]) {
    const { bakning, matt } = await bakad(d, rorelseUr(rutor));
    assert.ok(matt.extraRutor > 0);
    const mm = lagst(await ladda(d), bakning, Array.from({ length: 129 }, (_, i) => i / 128));
    assert.ok(mm >= 0, `${mm.toFixed(3)} mm`);
  }
});

test('också mellan de extra rutorna går handen fri, mätt tätt', async () => {
  // Handen vänds en tredjedels varv på en enda ruta. Prövas bara tre lägen intill en extra ruta hamnar den 0,1 mm under där emellan.
  const ruta = pose('på väg från skon');
  const d = docka('docka');
  const { bakning, matt } = await bakad(d, rorelseUr([ruta, vriden(ruta, 120)]));
  assert.ok(matt.extraRutor > 0 && matt.storstaLyftExtraMm > 0);
  const mm = lagst(await ladda(d), bakning, Array.from({ length: 129 }, (_, i) => i / 128));
  assert.ok(mm >= 0, `${mm.toFixed(3)} mm`);
});

test('en hand som två omgångar extra rutor inte räcker till får en tredje', async () => {
  // Handen vänds nästan ett halvt varv på en enda ruta. Med bara två omgångar nekas 150 grader, och med för få försök 160.
  const ruta = pose('på väg från skon');
  const d = docka('docka');
  for (const grader of [150, 160]) {
    const { bakning, matt } = await bakad(d, rorelseUr([ruta, vriden(ruta, grader)]));
    const { tider } = bakning.huvud;
    assert.equal(Math.min(...tider.slice(1).map((tid, i) => tid - tider[i]!)), 1 / 8);
    assert.ok(matt.storstaLyftExtraMm <= 5);
    const mm = lagst(await ladda(d), bakning, Array.from({ length: 129 }, (_, i) => i / 128));
    assert.ok(mm >= 0, `${grader} grader: ${mm.toFixed(3)} mm`);
  }
});

test('en hand som går för djupt mellan två rutor stoppar bakningen med en mening', async () => {
  // Handen vänds ett halvt varv på en enda ruta, tätt över filten.
  const ruta = pose('på väg från skon');
  const rutor = [ruta, vriden(ruta, 180)];
  await assert.rejects(bakad(docka('docka'), rorelseUr(rutor)), /Handen går under filten mellan ruta 0 och 1, och tre omgångar extra rutor räcker inte\./);
});

for (const lage of LAGEN) {
  test(`${lage}: två klipp som möts i ett ankare har samma ställning där`, async () => {
    const d = docka(lage);
    // I det ena klippet vrids höger hand förbi ett halvt varv, och vänster kommer från skon. Det andra börjar i samma ruta utan den vägen.
    const [skon, luften] = [upp(pose('vid skon')), upp(pose('på väg från skon'))];
    const vridna = Array.from({ length: 19 }, (_, i) => vriden(luften, i * 20));
    for (const mote of vridna.slice(6, 14)) {
      const vag = vridna.slice(0, vridna.indexOf(mote));
      const [figurA, figurB] = [await ladda(d), await ladda(d)];
      const bakare = await skapaBakare(d);
      const { bakning: fore } = await bakare.bakad(rorelseUr([...vag, { ...vag.at(-1)!, L: skon.L }, mote]));
      // Bakaren minns inte heller ett klipp som slutar strax före ett halvt varv.
      await bakare.bakad(rorelseUr([luften, vag.at(-1)!]));
      const { bakning: efter } = await bakare.bakad(rorelseUr([mote, luften, luften]));
      stall(figurA, fore, vag.length + 1);
      stall(figurB, efter, 0);
      const mm = langst(punkter(figurA), punkter(figurB));
      assert.ok(mm < 0.05, `${mm.toFixed(3)} mm`);
    }
  });
}

test('en annan docka än den som skickas in nekas', async () => {
  const d = docka('docka');
  await assert.rejects(skapaBakare({ ...d, avtryck: docka('person').avtryck }), /Dockan är en annan/);
  const andrad = Uint8Array.from(d.fil);
  andrad[andrad.length - 1]! ^= 1;
  await assert.rejects(skapaBakare({ ...d, fil: andrad }), /Dockan är en annan/);
});

test('nyckeln byggs av avtrycket, handlingen och ankarna, och annat nekas', async () => {
  const rorelse = rorelseUr(rutorUr('vila', 0, 2));
  const gjordUr = (satt: 'flyttat kort' | 'baklänges') => ({ ...rorelse, gjordUr: { rorelse: rorelse.id, version: 1, satt } });
  assert.equal(baknyckel(FILM, rorelse), '0123456789ab-ge-kort-A2.3-A2M');
  assert.equal(baknyckel(FILM, gjordUr('flyttat kort')), '0123456789ab-ge-kort-A2.3-A2M-flyttad');
  assert.equal(baknyckel(FILM, gjordUr('baklänges')), '0123456789ab-ge-kort-A2.3-A2M-baklanges');
  const andringar = [{ del: 'blick', sida: null, tid: 0, varar: 0.2, flytt: [0, 0, 0.01], huvud: true }] as const;
  const justerad = { ...rorelse, gjordUr: { rorelse: rorelse.id, version: 1, satt: 'justerad', andringar } } as const;
  assert.equal(baknyckel(FILM, justerad), '0123456789ab-ge-kort-A2.3-A2M-justerad');
  const bakare = await skapaBakare(docka('docka'));
  assert.equal((await bakare.bakad(rorelse)).bakning.huvud.nyckel, rorelse.id);
  const fel = ['ett-namn', '', FILM, `${rorelse.id}-namn`, `namn-${rorelse.id}`, rorelse.id.replace('A2M', 'A1'), rorelse.id.replace('ge-kort', 'dra-kort'), `${rorelse.id}-flyttad`];
  for (const id of fel) await assert.rejects(bakare.bakad({ ...rorelse, id }), /nyckel|tolv första/i, id);
  for (const andrat of [{ handling: 'Namn' }, { handling: 'ge kort' }, { fran: { namn: 'Namn', version: '1' } }]) {
    assert.throws(() => baknyckel(FILM, { ...rorelse, ...andrat }), /får stå i en nyckel/);
  }
});

test('en rörelse med saker på bordet nekas', async () => {
  const bakare = await skapaBakare(docka('docka'));
  const rutor = rutorUr('ge-kort', 14, 20);
  const med = (andrat: Partial<Ruta>) => rorelseUr(rutor.map((ruta, n) => (n === 3 ? { ...ruta, ...andrat } : ruta)));
  await bakare.bakad(med({ bord: [] }));
  await assert.rejects(bakare.bakad(med({ bord: [{ slag: 'marker', antal: 1, c: [0, 0, -1] }] })), /saker på bordet/);
  await assert.rejects(bakare.bakad(med({ card: { ...rutor[3]!.card!, stack: 3 } })), /saker på bordet/);
});

test('rörelsens namn följer inte med i filen, och kortet syns i samma rutor som i spåret', async () => {
  const rorelse = rorelseUr(rutorUr('ge-kort'));
  const synligt = rorelse.spar.frames.map((_, n) => n !== 20);
  // Extra fält på ankaret och rörelsen får inte heller glida med.
  const med = { ...rorelse, fran: { ...rorelse.fran, namnet: NAMN }, anteckning: NAMN, spar: { ...rorelse.spar, synligt } };
  const { bakning } = await bakad(docka('docka'), med);
  assert.equal(med.namn, NAMN);
  assert.doesNotMatch(JSON.stringify(bakning.huvud), new RegExp(NAMN, 'i'));
  for (const [n, { card }] of med.spar.frames.entries()) {
    const { kort } = stallningVid(bakning, n);
    assert.equal(!!kort, !!card && synligt[n]!, `ruta ${n}`);
    if (kort) assert.ok(new Vector3(...card!.c).distanceTo(new Vector3(...kort.c)) < 1e-6);
  }
});
