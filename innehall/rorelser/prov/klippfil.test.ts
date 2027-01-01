// Provar klippets spårfil: den bär precis samma rutor som paketet, skrivs likadant varje gång och nekas när något inte stämmer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rad } from '../paket/format.ts';
import { sparkallaUr, type Klippruta, type Sparkalla } from '../paket/kalla.ts';
import { lasKlippfil, skrivKlippfil, SPARFORMAT } from '../paket/klippfil.ts';
import { Paketfel, SPARGRANSER } from '../paket/las.ts';
import { oppnaPaket } from './lagret-hjalp.ts';
import { FILMER } from './minipaket.ts';

const FILM = 'a'.repeat(64);
const RAD = { avtryck: FILM, kategori: 'klipp', fran: 'A1', till: 'A2.3', rutor: 2 } as Rad;
const textAv = (fil: Uint8Array): string => new TextDecoder().decode(fil);

const P = Array.from({ length: 21 }, () => [0, -0, 1e-7]);
const arm = () => ({ k: 1, p: P, w: [7, 8, 9], e: [4, 5, 6], s: [0.1, -0.25, 3] });
/** Två rutor med fälten i en annan ordning än formatets, och med fält som formatet inte har. Alla frivilliga fält finns i den första. */
const RUTOR = [
  {
    bild: 7,
    ruta: {
      samla: { L: 1 }, bord: [{ c: [1, 2, 3], antal: 2, yaw: 0.5, plats: 'P1', slag: 'marker', tumgrepp: 1, nyckel: 'x' }],
      card: { id: 0, n: [0, 1, 0], l: [1, 0, 0], c: [0.1, -0, 0.3], b: [1, 2], tumfas: 0.5, stack: 1, pinch: 2 },
      a: { mun: 0.25 }, ht: -0, hvSen: [1, 1, 1], hv: [2, 2, 2], g: [3, 3, 3], h: [-0, 1.5, 0.30000000000000004], L: arm(), R: arm(),
    },
    synlig: true,
  },
  { bild: 140, ruta: { R: arm(), L: arm(), h: [0, 0, 0], g: [1, 2, 3], card: null }, synlig: false },
] as unknown as readonly Klippruta[];
const KALLA: Sparkalla = { hoft: [0, -0, 0.9], skon: 140, klipp: () => RUTOR };

test('skriven och läst är varje film densamma som i mappen, också minus noll och dolda rutor', async (t) => {
  let bild = -1;
  const { paket, lista } = await oppnaPaket(t, {
    // JSON.stringify skriver minus noll som noll, så raden skrivs för hand.
    filer: ({ spar }) => {
      bild = spar[1].id;
      spar[1] = JSON.stringify(spar[1]).replace(/"h":\[[^,]+,/, '"h":[-0,');
    },
  });
  const kalla = sparkallaUr(paket);
  let minusNoll = 0;
  let dolda = 0;
  for (const rad of lista.rader) {
    const rutor = kalla.klipp(rad.avtryck);
    assert.deepEqual(lasKlippfil(skrivKlippfil(rad.avtryck, kalla), rad), { hoft: paket.hoft, skon: paket.poser.get('A2.3')!.bild, rutor });
    minusNoll += rutor.filter((ruta) => ruta.bild === bild && Object.is(ruta.ruta.h[0], -0)).length;
    dolda += rutor.filter(({ synlig }) => !synlig).length;
  }
  assert.ok(minusNoll > 0 && dolda > 0);
  // Kvittot räknar fälten i samma prövning.
  assert.deepEqual([paket.falt.medMottagare['synlig'], paket.falt.utanMottagare['lagt']], [paket.poster.raknat, 1]);
  const utan = { ...kalla, skon: null };
  assert.equal(lasKlippfil(skrivKlippfil(lista.rader[0]!.avtryck, utan), lista.rader[0]!).skon, null);
});

test('format 1 ger exakt de här byten: ändras de ska SPARFORMAT höjas', () => {
  const ARM = `{"s":[0.1,-0.25,3],"e":[4,5,6],"w":[7,8,9],"p":[${Array.from({ length: 21 }, () => '[0,-0,1e-7]').join()}]}`;
  assert.equal(SPARFORMAT, 1);
  assert.equal(
    textAv(skrivKlippfil(FILM, KALLA)),
    `{"format":1,"film":"${FILM}","hoft":[0,-0,0.9],"skon":140,"rutor":[
{"id":7,"f":{"R":${ARM},"L":${ARM},"h":[-0,1.5,0.30000000000000004],"g":[3,3,3],"hv":[2,2,2],"hvSen":[1,1,1],"ht":-0,"a":{"mun":0.25},"card":{"c":[0.1,-0,0.3],"l":[1,0,0],"n":[0,1,0],"b":[1,2],"tumfas":0.5,"stack":1,"pinch":2},"bord":[{"slag":"marker","plats":"P1","yaw":0.5,"antal":2,"c":[1,2,3],"tumgrepp":1}]},"synlig":true},
{"id":140,"f":{"R":${ARM},"L":${ARM},"h":[0,0,0],"g":[1,2,3],"card":null},"synlig":false}
]}
`,
  );
});

test('en fil som inte är klippets spår nekas, och felet bär inget ur filen', () => {
  const HEMLIGT = 'hemlig-text';
  const hel = textAv(skrivKlippfil(FILM, KALLA));
  const nekas = (fil: string | Uint8Array, mening: RegExp, rad: Rad = RAD): void =>
    assert.throws(
      () => lasKlippfil(typeof fil === 'string' ? Buffer.from(fil) : fil, rad),
      (fel) => {
        assert.ok(fel instanceof Paketfel, String(fel));
        assert.match(fel.message, new RegExp(`^Filmen ${rad.avtryck.slice(0, 12)}: `));
        assert.match(fel.message, mening);
        assert.deepEqual(fel.film, { sha256: rad.avtryck, kategori: 'klipp', fran: 'A1', till: 'A2.3' });
        assert.ok(!fel.message.includes(HEMLIGT) && fel.cause === undefined);
        return true;
      },
    );
  /** Filen med en text utbytt. Kastar när texten inte finns, så att inget fall prövar en hel fil. */
  const med = (fran: string, till: string): string => {
    assert.ok(hel.includes(fran), fran);
    return hel.replace(fran, till);
  };
  assert.equal(lasKlippfil(Buffer.from(hel), RAD).rutor.length, 2);

  nekas(med('"format":1', '"format":2'), /ett annat format/);
  nekas(med('"format":1', `"format":"${HEMLIGT}"`), /ett annat format/);
  nekas('null', /ett annat format/);
  nekas(hel, /hör till en annan film/, { ...RAD, avtryck: 'b'.repeat(64) });
  nekas(hel, /inte lika många rutor/, { ...RAD, rutor: 3 });
  nekas(med('"rutor":[', `"${HEMLIGT}":[`), /inte lika många rutor/);
  nekas(med('[0,-0,0.9]', '[0,-0]'), /höftens punkt/);
  nekas(med('"skon":140', `"skon":"${HEMLIGT}"`), /bilden vid skon/);
  nekas(`${hel}${HEMLIGT}`, /inte giltig JSON/);
  // Samma meningar som för en rad i paketets spår.
  nekas(med('"id":140', '"id":-1'), /ruta 1 i spårfilen: bildens nummer saknas eller har fel form\.$/);
  nekas(med('"synlig":false', `"synlig":"${HEMLIGT}"`), /ruta 1 i spårfilen: uppgiften om kortet syns saknas eller har fel form\.$/);
  nekas(med('"ht":-0', `"ht":"${HEMLIGT}"`), /ruta 0 i spårfilen: Fältet ht i en ruta saknas eller har fel form\.$/);
  // Blanksteg är tillåtna i JSON, så bara längden fäller raden.
  const lang = (tecken: number): string => med('"rutor":[\n', `"rutor":[\n${' '.repeat(tecken - hel.split('\n')[1]!.length)}`);
  assert.equal(lasKlippfil(Buffer.from(lang(SPARGRANSER.rad)), RAD).rutor.length, 2);
  nekas(lang(SPARGRANSER.rad + 1), /rad 2 i spårfilen är längre än/);
});

test('filen har en rad per ruta och bara formatets fält, aldrig ett filnamn eller ett id ur paketet', async (t) => {
  const { paket } = await oppnaPaket(t);
  const kalla = sparkallaUr(paket);
  const ur = paket.filmer.flatMap(({ fil, id }) => [fil, fil.split('/').at(-1)!, ...(id === undefined ? [] : [id])]);
  assert.ok(ur.length > Object.keys(FILMER).length * 2);
  for (const { sha256, rutor } of paket.filmer) {
    const text = textAv(skrivKlippfil(sha256, kalla));
    for (const hemligt of [...ur, paket.avtryck, paket.version, '"k":', '"samla"', '"lagt"']) assert.ok(!text.includes(hemligt), 'något ur paketet står i filen');
    const rader = text.trimEnd().split('\n');
    assert.equal(rader.length, rutor + 2);
    for (const rad of rader.slice(1, -1)) {
      const { f, ...ruta } = JSON.parse(rad.replace(/,$/, ''));
      assert.deepEqual([Object.keys(ruta), Object.keys(f.card)], [['id', 'synlig'], ['c', 'l', 'n']]);
    }
  }
});
