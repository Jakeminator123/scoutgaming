// Provar lasSpar på minipaketet: ett klipps rutor, kedjan till en hel giv, och det som nekas.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { flyttaKort } from '../harled.ts';
import { provaRorelse } from '../kontroll.ts';
import type { Kvitto } from '../paket/format.ts';
import { lasPaket } from '../paket/las.ts';
import { raderUr } from '../paket/rader.ts';
import { lasSpar } from '../paket/spar.ts';
import { FILMER, minipaket, type Andring } from './minipaket.ts';

const NY = { id: 'prov-kort', version: 1, namn: 'Provkortet' };

async function oppna(t: TestContext, andring: Andring = {}) {
  const mapp = minipaket(t, andring);
  const paket = await lasPaket(mapp);
  const { lista } = raderUr(paket);
  const kvitto = { paket: paket.avtryck, underlag: paket.underlag } as Kvitto;
  const avtryck = (namn: keyof typeof FILMER) => paket.filmer.find(({ fil }) => fil === FILMER[namn])!.sha256;
  return { mapp, paket, lista, kvitto, avtryck, spar: await lasSpar(mapp, lista, kvitto) };
}

test('ett klipp har bara formatets fält, och landningen när det lägger ett kort', async (t) => {
  const { paket, lista, avtryck, spar } = await oppna(t);
  const giv = spar.klipp(avtryck('giv'));
  const rad = lista.rader.find((r) => r.avtryck === avtryck('giv'))!;
  assert.equal(giv.frames.length, rad.rutor);
  assert.equal(giv.rests, rad.kort![0]!.rutor[1]);
  assert.deepEqual(giv.hip, paket.hoft);
  assert.deepEqual(Object.keys(giv).sort(), ['frames', 'hip', 'rests', 'synligt']);
  // Paketet bär k på armarna och id på kortet, som formatet inte har.
  assert.deepEqual(Object.keys(giv.frames[0]!.R).sort(), ['e', 'p', 's', 'w']);
  assert.deepEqual(Object.keys(giv.frames[0]!.card!).sort(), ['c', 'l', 'n']);
  assert.deepEqual(giv.synligt!.map((syns, n) => (syns ? n : -1)).filter((n) => n >= 0), Array.from({ length: giv.rests! + 1 }, (_, n) => n));
  assert.equal(Object.hasOwn(spar.klipp(avtryck('vantan')), 'rests'), false);
});

test('drag, kort och hem blir en hel giv som kontrollen och flytten godtar', async (t) => {
  const { lista, avtryck, spar } = await oppna(t);
  const giv = spar.helGiv([avtryck('drag'), avtryck('giv'), avtryck('hem')], NY);
  assert.deepEqual(provaRorelse(giv), []);

  const { spar: rutor, fran, till, ...uppgifter } = giv;
  const drag = spar.klipp(avtryck('drag')).frames.length;
  assert.deepEqual(uppgifter, {
    ...NY,
    handling: 'ge-kort',
    plats: 2,
    hand: 1,
    kort: 1,
    riktning: null,
    bordsform: MATT.form,
    bilderPerSekund: lista.bilderPerSekund,
    landning: drag - 1 + spar.klipp(avtryck('giv')).rests!,
    handbyte: drag - 1,
    gjordUr: null,
  });
  const skon = { namn: 'A2.3', version: lista.poser['A2.3']!.version };
  assert.deepEqual([fran, till], [skon, skon]);

  const kort = rutor.frames.map(({ card }) => card!.c);
  const flyttat = (n: number) => Math.hypot(...kort[n]!.map((x, i) => x - kort[0]![i]!));
  assert.ok(flyttat(rutor.leavesShoe!) > 0.05 && flyttat(rutor.leavesShoe! - 1) <= 0.05);
  assert.ok(rutor.leavesShoe! < giv.handbyte!);

  const mal = { id: 'prov-kort-2', version: 1, namn: 'Provkort 2', plats: 2, hand: 1, kort: 2, lage: kortplats('P2H1C2') } as const;
  const flyttad = flyttaKort(giv, mal, MATT);
  assert.deepEqual(provaRorelse(flyttad), []);
  assert.deepEqual(flyttad.spar.frames[giv.landning!]!.card!.c.filter((_, i) => i !== 1), mal.lage.mitt.filter((_, i) => i !== 1));
});

test('tre delar och två hela filmer ger samma giv, och skarvrutan räknas en gång', async (t) => {
  const { avtryck, spar } = await oppna(t);
  const delar = ['drag', 'giv', 'hem'] as const;
  const giv = spar.helGiv(delar.map(avtryck), NY);
  assert.deepEqual(giv, spar.helGiv([avtryck('drag'), avtryck('tillSkon')], NY));
  assert.equal(giv.spar.frames.length, delar.reduce((summa, namn) => summa + spar.klipp(avtryck(namn)).frames.length, 0) - 2);
  assert.equal(giv.spar.synligt!.length, giv.spar.frames.length);
  // Serien är samma väg i en enda film.
  assert.deepEqual(giv.spar.frames, spar.klipp(avtryck('serie')).frames);
});

test('ett kort till dealern som läggs utan eget drag har inget handbyte', async (t) => {
  const { avtryck, spar } = await oppna(t, {
    kalla: ({ filmer }) => {
      filmer.find(({ fil }) => fil === FILMER.serie)!.id = 'DC2';
    },
  });
  const giv = spar.helGiv([avtryck('serie')], NY);
  assert.deepEqual([giv.plats, giv.hand, giv.kort, giv.handbyte], [null, null, 2, null]);
  assert.deepEqual(provaRorelse(giv), []);
});

test('en mapp med ett annat paket nekas, i manifestet eller i underlaget', async (t) => {
  const { mapp, lista, kvitto } = await oppna(t);
  const annat = /Mappen har ett annat paket/;
  const manifestet = minipaket(t, { filer: ({ manifest }) => (manifest.profil = 'något annat') });
  await assert.rejects(lasSpar(manifestet, lista, kvitto), annat);
  const sparet = minipaket(t, { filer: ({ spar }) => (spar[0].f.h[0] += 0.01) });
  await assert.rejects(lasSpar(sparet, lista, kvitto), annat);
  await assert.rejects(lasSpar(mapp, lista, { ...kvitto, underlag: { ...kvitto.underlag, 'mer.json': 'x' } }), annat);
  await lasSpar(mapp, lista, kvitto);
});

test('en kedja som inte är en hel giv nekas, och felet nämner varken id eller filnamn', async (t) => {
  const { avtryck, spar } = await oppna(t);
  const nekas = (kedja: readonly string[], mening: RegExp) =>
    assert.throws(
      () => spar.helGiv(kedja, NY),
      (fel: Error) => mening.test(fel.message) && !/P2H1C1|\.mp4|Kapat|prov-?\d|prov\//.test(fel.message),
    );
  nekas([avtryck('drag'), avtryck('hem')], new RegExp(`^Filmen ${avtryck('hem').slice(0, 12)}: klippet börjar inte i samma bild`));
  nekas([avtryck('drag'), avtryck('kort')], /slutar i samma bild/);
  nekas([], /slutar i samma bild/);
  nekas([avtryck('kort')], /behöver draget/);
  nekas([avtryck('drag'), avtryck('kort'), avtryck('tillSkon')], /varken fler eller färre/);
  nekas([avtryck('parkerad')], /varken fler eller färre/);
  nekas([avtryck('drag'), 'finns-inte'], /finns inte i paketet/);
  assert.throws(() => spar.klipp('finns-inte'), /finns inte i paketet/);
});
