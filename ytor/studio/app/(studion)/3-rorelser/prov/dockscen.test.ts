// Dockscenen med påhittad scen och hämtning: när något hämtas, vad som händer när det inte går, och vilket tryck som gäller.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { bakningUr, packaBakning } from '@scout/innehall-rigg/bakfil';
import type { Bordsbild, Docka, Dockled, Uppspelare, Uppspelarval } from '@scout/visning-scen3d';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { skapaDockscen, type Spellage, type Spelunderlag } from '../dockscen.ts';
import type { Vald } from '../grannar.ts';
import { filnamn, VILANS_FIL } from '../leden.ts';
import { kartunderlag } from '../underlag.ts';

const { rutor } = kartunderlag();
const giv = (plats: number): Vald => {
  const ruta = rutor.find(({ id }) => id === `ge-kort.p${plats}.h1.k1`)!;
  return { ruta, vag: ruta.vagar[0]! };
};
const [TREAN, FYRAN, FEMMAN] = [giv(3), giv(4), giv(5)];
const FOLJDEN = [TREAN, FYRAN, FEMMAN];

/** En liten bakad fil med ankarna ur filens namn. `version` är ankarnas. */
function bakad(fil: string, version = '1'): Promise<Uint8Array> {
  const [fran, till] = fil.slice(fil.lastIndexOf('.A') + 1).split('-');
  const ankare = (namn = 'A2.3') => ({ namn, version });
  const stallning = { leder: { hand: { lage: [0, 0.1, 0] } }, kort: null, former: {} };
  return packaBakning(bakningUr({
    nyckel: 'prov', handling: 'prov', plats: null, hand: null, kort: null, riktning: null, fran: ankare(fran), till: ankare(till),
    bilderPerSekund: 30, landning: null, handbyte: null, docka: 'prov', lage: 'docka', kodversion: 'prov', tider: [0, 1],
  }, [stallning, stallning]));
}

type Spelning = { led: readonly Dockled[]; bord: Bordsbild | undefined; klar: () => void };
type Svar = (fil: string, signal: AbortSignal) => Response | Promise<Response>;

/** `svar` byts under provet: ett svar per filnamn, annars den bakade filen. `ladda` är hur 3D-koden går att hämta, försök för försök. */
function rigga({ svar = {}, docka = true, ladda = [true] }: { svar?: Record<string, Svar>; docka?: boolean; ladda?: (boolean | 'hanger')[] } = {}) {
  const hamtat: string[] = [];
  const lagen: Spellage[] = [];
  const spelningar: Spelning[] = [];
  const lagda: Bordsbild[] = [];
  const scener: { fel: Uppspelarval['fel']; stangd: boolean }[] = [];
  let laddningar = 0;
  const dockan = { spela: (led, val) => void spelningar.push({ led, bord: val?.bord, klar: () => val?.klar?.() }) } as Partial<Docka> as Docka;
  const skapaUppspelare = ({ fel }: Uppspelarval): Uppspelare => {
    const scen = { fel, stangd: false };
    scener.push(scen);
    return {
      klar: Promise.resolve(),
      bytTillbehor() {},
      lagg: (bild) => void lagda.push(bild),
      docka: () => (docka ? Promise.resolve(dockan) : Promise.reject(new Error('Dockans 3D-fil gick inte att hämta.'))),
      stang: () => void (scen.stangd = true),
    } as Partial<Uppspelare> as Uppspelare;
  };
  const scen = skapaDockscen(
    {} as HTMLCanvasElement,
    { bordsfil: '/filer/bord.glb', dockfiler: '/filer/docka/', bord: BORDEN[0]!, sko: SKOR[0]!, slask: SLASKAR[0]! },
    (lage) => void lagen.push(lage),
    {
      async hamta(adress, val) {
        const fil = String(adress).slice('/filer/docka/'.length);
        hamtat.push(fil);
        return (await svar[fil]?.(fil, val!.signal!)) ?? new Response((await bakad(fil)) as Uint8Array<ArrayBuffer>);
      },
      async ladda() {
        const gar = ladda[laddningar++] ?? true;
        if (gar === 'hanger') await new Promise(() => {});
        if (!gar) throw new Error('Loading chunk failed');
        return { skapaUppspelare };
      },
    },
  );
  return { scen, svar, hamtat, lagen, spelningar, lagda, scener, laddningar: () => laddningar };
}

const spelad = (lage: Spellage | undefined) => {
  assert.ok(lage?.slag === 'spelar' || lage?.slag === 'klar', `läget är ${lage?.slag}`);
  return lage;
};
const givarna = (...platser: number[]) => platser.map((plats) => `Kort 1 till plats ${plats}`);
const korten = ({ led }: Spelning) => led.map(({ lagger }) => lagger?.id);

test('inget hämtas före första trycket, och sedan spelas följden till slutet', async () => {
  const r = rigga();
  await new Promise(setImmediate);
  assert.deepEqual([r.hamtat, r.laddningar(), r.lagen, r.scener], [[], 0, [], []]);

  await r.scen.spela(FOLJDEN);
  assert.deepEqual(new Set(r.hamtat), new Set([VILANS_FIL, ...FOLJDEN.map(filnamn)]));
  assert.deepEqual(r.spelningar.map(korten), [['P3H1C1', 'P4H1C1', 'P5H1C1']]);
  assert.deepEqual(r.lagen.map(({ slag }) => slag), ['hamtar', 'spelar']);
  r.spelningar[0]!.klar();
  assert.deepEqual(r.lagen.at(-1), { slag: 'klar', spelade: FOLJDEN.map(filnamn), namn: givarna(3, 4, 5), saknas: [], utanDocka: false });

  // En läst fil och scenen är kvar.
  const antal = r.hamtat.length;
  await r.scen.spela([FYRAN]);
  assert.deepEqual([r.hamtat.length, r.scener.length, r.spelningar.length], [antal, 1, 2]);
});

test('en rörelse som saknas, är trasig eller hänger stoppar inte de andra, och hämtas igen vid nästa tryck', async (t: TestContext) => {
  const tider: number[] = [];
  t.mock.method(AbortSignal, 'timeout', (ms: number) => (tider.push(ms), AbortSignal.abort(new Error('för sent'))));
  const hanger: Svar = (_, signal) => new Promise((_klar, nekad) => (signal.aborted ? nekad(signal.reason as Error) : undefined));
  for (const fel of [() => new Response(null, { status: 404 }), () => new Response('trasig'), hanger] satisfies Svar[]) {
    const r = rigga({ svar: { [filnamn(FYRAN)]: fel } });
    await r.scen.spela(FOLJDEN);
    const [spelning] = r.spelningar;
    assert.deepEqual(spelning!.led.map(({ bakning }) => bakning !== null), [true, false, true]);
    assert.deepEqual(korten(spelning!), ['P3H1C1', 'P4H1C1', 'P5H1C1']);
    const { namn, saknas } = spelad(r.lagen.at(-1));
    assert.deepEqual([namn, saknas], [givarna(3, 5), givarna(4)]);

    delete r.svar[filnamn(FYRAN)];
    await r.scen.spela(FOLJDEN);
    assert.deepEqual(spelad(r.lagen.at(-1)).saknas, []);
    assert.equal(r.hamtat.filter((fil) => fil === filnamn(FYRAN)).length, 2);
  }
  assert.deepEqual(new Set(tider), new Set([15_000]));
});

test('utan dockan läggs korten på bordet, och läget säger det', async () => {
  const r = rigga({ docka: false });
  await r.scen.spela(FOLJDEN);
  assert.deepEqual(r.lagda.map(({ kort }) => kort.map(({ id }) => id)), [['P3H1C1', 'P4H1C1', 'P5H1C1']]);
  const lage = spelad(r.lagen.at(-1));
  assert.deepEqual([lage.slag, lage.utanDocka, lage.namn], ['klar', true, []]);
});

test('utan 3D-koden, eller med tappad grafik, blir läget ett fel på svenska, och nästa försök börjar om', async () => {
  const r = rigga({ ladda: [false] });
  await r.scen.spela([FYRAN]);
  assert.deepEqual(r.lagen.at(-1), { slag: 'fel', mening: 'Det gick inte att visa bordet.' });
  await r.scen.spela([FYRAN]);
  assert.equal(r.lagen.at(-1)?.slag, 'spelar');

  r.scener[0]!.fel('Bilden tappades.');
  assert.deepEqual(r.lagen.at(-1), { slag: 'fel', mening: 'Bilden tappades.' });
  assert.ok(r.scener[0]!.stangd);
  // Det som spelades när grafiken försvann säger inget mer.
  r.spelningar[0]!.klar();
  assert.equal(r.lagen.at(-1)?.slag, 'fel');
  await r.scen.spela([FYRAN]);
  assert.deepEqual([r.lagen.at(-1)?.slag, r.scener.length], ['spelar', 2]);
});

test('3D-kod som hänger ger ett fel efter 30 sekunder, och nästa försök går', async (t: TestContext) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const r = rigga({ ladda: ['hanger'] });
  const forsta = r.scen.spela([FYRAN]);
  // Rörelsen hinner läsas klart, så bara 3D-koden är kvar att vänta på.
  for (let varv = 0; varv < 5; varv++) await new Promise(setImmediate);
  t.mock.timers.tick(29_999);
  await new Promise(setImmediate);
  assert.deepEqual(r.lagen, [{ slag: 'hamtar' }]);
  t.mock.timers.tick(1);
  await forsta;
  assert.deepEqual(r.lagen.at(-1), { slag: 'fel', mening: 'Det gick inte att visa bordet.' });
  await r.scen.spela([FYRAN]);
  assert.deepEqual([r.lagen.at(-1)?.slag, r.laddningar(), r.scener.length], ['spelar', 2, 1]);
});

test('det senaste trycket gäller, också när en tidigare hämtning blir klar efteråt', async () => {
  const { promise: slapp, resolve } = Promise.withResolvers<void>();
  const r = rigga({ svar: { [filnamn(TREAN)]: async (fil) => (await slapp, new Response((await bakad(fil)) as Uint8Array<ArrayBuffer>)) } });
  const langsam = r.scen.spela([TREAN]);
  await r.scen.spela([FEMMAN]);
  resolve();
  await langsam;
  assert.deepEqual(r.spelningar.map(korten), [['P5H1C1']]);
  assert.deepEqual(spelad(r.lagen.at(-1)).spelade, [filnamn(FEMMAN)]);
});

test('delar som inte möts spelas efter varandra på samma bord, och stang mitt i en hämtning startar inget', async () => {
  const nyare: Svar = async (fil) => new Response((await bakad(fil, '2')) as Uint8Array<ArrayBuffer>);
  const r = rigga({ svar: { [filnamn(FYRAN)]: nyare, [filnamn(FEMMAN)]: nyare } });
  await r.scen.spela(FOLJDEN);
  assert.deepEqual(r.spelningar.map(korten), [['P3H1C1']]);
  r.spelningar[0]!.klar();
  assert.deepEqual(r.spelningar.map(korten), [['P3H1C1'], ['P4H1C1', 'P5H1C1']]);
  // Utan bord ligger det kvar som den förra delen lade.
  assert.deepEqual(r.spelningar.map(({ bord }) => bord?.kort), [[], undefined]);
  assert.equal(r.lagen.at(-1)?.slag, 'spelar');
  r.spelningar[1]!.klar();
  assert.equal(r.lagen.at(-1)?.slag, 'klar');

  const stangd = rigga();
  const pagar = stangd.scen.spela([FYRAN]);
  stangd.scen.stang();
  await pagar;
  await stangd.scen.spela([FYRAN]);
  assert.deepEqual([stangd.scener.filter((scen) => !scen.stangd), stangd.spelningar, stangd.lagen], [[], [], [{ slag: 'hamtar' }]]);
});

test('en egen docka hämtas ur sin egen fil och står i sin egen vila, och Scouts docka som förut', async () => {
  const oppnad = async (egen: Partial<Spelunderlag>) => {
    const [hamtat, dockor]: [string[], string[]] = [[], []];
    const uppspelare = {
      klar: Promise.resolve(), bytTillbehor() {}, lagg() {}, stang() {},
      docka: ({ fil }: { fil: string }) => (dockor.push(fil), Promise.resolve({ spela() {} } as Partial<Docka> as Docka)),
    } as Partial<Uppspelare> as Uppspelare;
    const scen = skapaDockscen(
      {} as HTMLCanvasElement,
      { bordsfil: '/filer/bord.glb', dockfiler: '/filer/docka/', bord: BORDEN[0]!, sko: SKOR[0]!, slask: SLASKAR[0]!, ...egen },
      () => {},
      {
        async hamta(adress) {
          hamtat.push(String(adress));
          return new Response((await bakad(VILANS_FIL)) as Uint8Array<ArrayBuffer>);
        },
        ladda: async () => ({ skapaUppspelare: () => uppspelare }),
      },
    );
    await scen.spela([TREAN]);
    return { hamtat: new Set(hamtat), dockor };
  };
  assert.deepEqual(await oppnad({}), { hamtat: new Set([`/filer/docka/${VILANS_FIL}`, `/filer/docka/${filnamn(TREAN)}`]), dockor: ['/filer/docka/docka.glb'] });
  // Hennes filer ligger under egna id:n: dockans fil har hela adressen, och vilan är en av hennes rörelser.
  assert.deepEqual(await oppnad({ dockfiler: '/studio/api/fil/', docka: '/studio/api/fil/telefonen', vila: 'vilan' }),
    { hamtat: new Set(['/studio/api/fil/vilan', `/studio/api/fil/${filnamn(TREAN)}`]), dockor: ['/studio/api/fil/telefonen'] });
});
