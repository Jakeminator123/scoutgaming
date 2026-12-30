// Provar listans rader på minipaketet: skarvar, segment, kortets följder, ställningar och jämförelsen med bordet.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats, PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Spelkort } from '../format.ts';
import { ankarversion, rutavtryck, type Lista, type Rad } from '../paket/format.ts';
import { lasPaket, type Paket } from '../paket/las.ts';
import { raderUr } from '../paket/rader.ts';
import { DELAT, FILMER, KORT, minipaket, type Kalla, type Kallfilm, type Kallpost } from './minipaket.ts';

async function rakna(t: TestContext, kalla?: (kalla: Kalla) => void) {
  const paket = await lasPaket(minipaket(t, kalla ? { kalla } : {}));
  const { lista, bordet } = raderUr(paket);
  return { paket, lista, bordet, rad: (fil: string) => radFor(paket, lista, fil) };
}
function radFor(paket: Paket, lista: Lista, fil: string): Rad {
  const film = paket.filmer.find((f) => f.fil === fil)!;
  return lista.rader.find(({ avtryck }) => avtryck === film.sha256)!;
}
const filmen = ({ filmer }: Kalla, fil: string): Kallfilm => filmer.find((film) => film.fil === fil)!;
const bilden = ({ poster }: Kalla, id: number): Kallpost => poster.find((post) => post.id === id)!;
/** Posten där minipaketets kort landar: rutan före ställningen med det lagda kortet. */
function landningen(kalla: Kalla): Kallpost {
  const { bilder } = filmen(kalla, FILMER.kort);
  return bilden(kalla, bilder[bilder.indexOf(kalla.poser['A3P2C1']!) - 1]!);
}

test('en ställning som står still i tre rutor är en skarv, och filmen får två segment', async (t) => {
  const { paket, rad } = await rakna(t);
  const { skarvar, segment, rutor } = rad(FILMER.vantan);
  const { bilder } = paket.filmer.find(({ fil }) => fil === FILMER.vantan)!;
  const forsta = bilder.indexOf(paket.poser.get('A1.2')!.bild);
  assert.deepEqual(skarvar, [[forsta, forsta + 2, 'A1.2']]);
  assert.deepEqual(segment, [rutavtryck(bilder.slice(0, forsta + 1)), rutavtryck(bilder.slice(forsta + 2))]);
  assert.equal(rutor, bilder.length);
});

test('en film som står still i sin start eller sitt slut får ingen skarv där', async (t) => {
  const { rad } = await rakna(t, (kalla) => {
    const { bilder } = filmen(kalla, FILMER.okand);
    bilder.unshift(bilder[0]!, bilder[0]!);
    bilder.push(bilder.at(-1)!);
  });
  const { skarvar, segment } = rad(FILMER.okand);
  assert.equal(skarvar, undefined);
  assert.equal(segment.length, 1);
});

test('samma rutor ger samma rutavtryck i hela filmer, delar och tagningar', async (t) => {
  const { rad } = await rakna(t);
  const [drag] = rad(FILMER.drag).segment;
  const [giv] = rad(FILMER.giv).segment;
  const [byte] = rad(FILMER.byte).segment;
  const [hem] = rad(FILMER.hem).segment;
  assert.deepEqual(rad(FILMER.kort).segment, [giv, byte]);
  assert.deepEqual(rad(FILMER.tillSkon).segment, [giv, hem]);
  assert.deepEqual(rad(FILMER.serie).segment, [drag, giv, hem]);
  assert.equal(new Set([drag, giv, byte, hem]).size, 4);
  assert.deepEqual(rad(FILMER.serie).skarvar!.map(([, , pos]) => pos), ['A2M', 'A3P2C1']);
});

test('ett kort som läggs får sin kortplats, och ett övertaget kort får också den det låg på', async (t) => {
  const { paket, rad, bordet } = await rakna(t);
  const bilder = (fil: string) => paket.filmer.find((film) => film.fil === fil)!.bilder;
  const syns = (fil: string) => bilder(fil).flatMap((bild, n) => (paket.spar.get(bild)!.synlig ? [n] : []));

  const [delat, ...fler] = rad(FILMER.dela).kort!;
  assert.deepEqual(fler, []);
  assert.deepEqual(delat, { rutor: [1, syns(FILMER.dela).at(-1)!], ...DELAT });

  const lagt = bilder(FILMER.giv).length - 2;
  assert.deepEqual(rad(FILMER.giv).kort, [{ rutor: [0, lagt], lagger: KORT }]);
  // I hela kortet dras nästa kort efter ställningen. Det syns till filmens slut och läggs därför inte.
  const [forsta, nasta, ...inga] = rad(FILMER.kort).kort!;
  assert.deepEqual([forsta, inga], [{ rutor: [0, lagt], lagger: KORT }, []]);
  assert.deepEqual(nasta, { rutor: [nasta!.rutor[0], bilder(FILMER.kort).length - 1] });
  assert.deepEqual(rad(FILMER.drag).kort, [{ rutor: [1, bilder(FILMER.drag).length - 1] }]);
  assert.equal(rad(FILMER.vantan).kort, undefined);

  // Samma landning i fyra filmer är ett kort. De två andra är delningens.
  assert.deepEqual(bordet, { matt: MATT.version, platser: PLATSVERSION, kort: 3, utanfor: 0, storstaMm: bordet.storstaMm, kamerafalt: [] });
  assert.ok(bordet.storstaMm <= 0.1);
});

test('en flyttad kortplats stoppar inte: kortet får ingen plats och räknas som avvikelse', async (t) => {
  const { rad, bordet } = await rakna(t, (kalla) => {
    landningen(kalla).f.card!.c[0]! += 0.002;
  });
  assert.equal(rad(FILMER.giv).kort![0]!.lagger, undefined);
  assert.equal(rad(FILMER.dela).kort![0]!.lagger, DELAT.lagger);
  assert.equal(bordet.kort, 3);
  assert.equal(bordet.utanfor, 1);
  assert.ok(Math.abs(bordet.storstaMm - 2) < 0.1, `största avståndet är ${bordet.storstaMm} mm`);
});

test('gränsen är en tiondels millimeter från kortplatsen', async (t) => {
  const [x, , z] = kortplats(KORT).mitt;
  const medAvstand = async (mm: number) => {
    const { rad, bordet } = await rakna(t, (kalla) => {
      const { c } = landningen(kalla).f.card!;
      [c[0], c[2]] = [x, z + mm / 1000];
    });
    return [rad(FILMER.giv).kort![0]!.lagger, bordet.utanfor];
  };
  assert.deepEqual(await medAvstand(0.05), [KORT, 0]);
  assert.deepEqual(await medAvstand(0.09), [KORT, 0]);
  assert.deepEqual(await medAvstand(0.11), [undefined, 1]);
  assert.deepEqual(await medAvstand(0.2), [undefined, 1]);
});

test('ett kort tas från sin plats bara när det ligger plant på filten i första rutan', async (t) => {
  const medForsta = async (andra: (kort: Spelkort) => void) => {
    const { rad } = await rakna(t, (kalla) => andra(bilden(kalla, filmen(kalla, FILMER.dela).bilder[1]!).f.card!));
    return rad(FILMER.dela).kort![0]!.tar;
  };
  const lutat = (grader: number) => (kort: Spelkort) => {
    const v = (grader * Math.PI) / 180;
    kort.n = [Math.sin(v), Math.cos(v), 0];
  };
  const upp = (meter: number) => (kort: Spelkort) => void (kort.c[1] = meter);
  assert.equal(await medForsta(lutat(2)), DELAT.tar);
  assert.equal(await medForsta(lutat(182)), DELAT.tar, 'ett kort med baksidan upp ligger också');
  assert.equal(await medForsta(lutat(3)), undefined);
  assert.equal(await medForsta(upp(0.0009)), DELAT.tar);
  assert.equal(await medForsta(upp(0.0011)), undefined);
  assert.equal(await medForsta(upp(0.005)), undefined);
});

test('ett kort som försvinner i luften över sin plats är inte lagt där', async (t) => {
  const { rad, bordet } = await rakna(t, (kalla) => {
    landningen(kalla).f.card!.c[1] = 0.02;
  });
  assert.equal(rad(FILMER.giv).kort![0]!.lagger, undefined);
  assert.equal(bordet.utanfor, 1);
  assert.equal(bordet.storstaMm, 20);
});

test('nivån kommer bara ur en mapp som heter L och en siffra, och en del har källans', async (t) => {
  const { rad } = await rakna(t, (kalla) => {
    filmen(kalla, FILMER.vantan).fil = 'Nytt/prov/film-7.mp4';
    filmen(kalla, FILMER.okand).fil = 'L12/prov/film-10.mp4';
  });
  const niva = (fil: string) => [rad(fil).mapp, rad(fil).niva];
  assert.deepEqual(niva(FILMER.dela), ['L2', 2]);
  assert.deepEqual(niva(FILMER.giv), ['L1', 1]);
  assert.deepEqual(niva(FILMER.parkerad), ['Slask', undefined]);
  assert.deepEqual(niva('Nytt/prov/film-7.mp4'), ['Nytt', undefined]);
  assert.deepEqual(niva('L12/prov/film-10.mp4'), ['L12', undefined]);
});

test('en del pekar på filmen den är kapad ur, och en film utan känt id har ingen handling', async (t) => {
  const { lista, rad } = await rakna(t);
  const { ur, start, handling, mal } = rad(FILMER.hem);
  assert.equal(ur, rad(FILMER.tillSkon).avtryck);
  assert.equal(start, rad(FILMER.tillSkon).skarvar![0]![0]);
  assert.deepEqual([handling, mal], ['hand-hem', { plats: 2, hand: 1, kort: 1 }]);
  assert.equal(rad(FILMER.giv).start, 0);
  for (const fil of [FILMER.okand, FILMER.serie]) {
    for (const falt of ['handling', 'mal', 'ur', 'start']) assert.equal(Object.hasOwn(rad(fil), falt), false, `${fil}: ${falt}`);
  }
  assert.equal(lista.rader.length, Object.keys(FILMER).length);
});

test('ett lagt kort blir ställningen A3 med mål, och versionen räknas ur ställningens ruta', async (t) => {
  const { paket, lista } = await rakna(t);
  const version = (namn: string) => ankarversion(paket.spar.get(paket.poser.get(namn)!.bild)!.ruta);
  assert.deepEqual(lista.poser['A3P2C1'], { ankare: 'A3', mal: { plats: 2, hand: 1, kort: 1 }, version: version('A3P2C1') });
  assert.deepEqual(lista.poser['A2.3'], { ankare: 'A2.3', version: version('A2.3') });
  assert.deepEqual(Object.keys(lista.poser), [...paket.poser.keys()]);
});

test('kameran jämförs i grader med två decimaler, och bara fält som skiljer nämns', async (t) => {
  const paket = await lasPaket(minipaket(t));
  const med = (kamera: Partial<Paket['kamera']>) => raderUr({ ...paket, kamera: { ...paket.kamera, ...kamera } }).bordet.kamerafalt;
  const grad = Math.PI / 180;
  assert.deepEqual(med({ lutning: paket.kamera.lutning + 0.004 * grad }), []);
  assert.deepEqual(med({ lutning: paket.kamera.lutning + 0.02 * grad }), ['lutning']);
  assert.deepEqual(med({ mitt: { ...paket.kamera.mitt, y: 400 }, ovriga: ['bakat'] }), ['mitt.y', 'bakat']);
  const { brannvidd, lutning, roll, hojd, mitt, bild } = paket.kamera;
  const ettITaget: Record<string, Partial<Paket['kamera']>> = {
    brannvidd: { brannvidd: brannvidd + 0.1 },
    lutning: { lutning: lutning - 0.02 * grad },
    roll: { roll: roll + 0.02 * grad },
    hojd: { hojd: hojd + 0.0001 },
    'mitt.x': { mitt: { ...mitt, x: mitt.x + 0.5 } },
    'mitt.y': { mitt: { ...mitt, y: mitt.y + 0.5 } },
    'bild.bredd': { bild: { ...bild, bredd: bild.bredd + 1 } },
    'bild.hojd': { bild: { ...bild, hojd: bild.hojd + 1 } },
  };
  for (const [namn, kamera] of Object.entries(ettITaget)) assert.deepEqual(med(kamera), [namn]);
});
