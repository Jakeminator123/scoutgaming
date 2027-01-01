// Rörelseprovet med påhittad scen och hämtning: följden, Spela igen, filer som inte går att läsa, och stängning mitt i.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { RORELSEPROVET } from '@scout/innehall-dockor/format';
import { bakningUr, packaBakning } from '@scout/innehall-rigg/bakfil';
import type { Bordsbild, Docka, Dockled, Dockval, Narbild, Uppspelare, Uppspelarval } from '@scout/visning-scen3d';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { type Provlage, skapaProvscen } from '../provscen.ts';

const RORELSER = RORELSEPROVET.map((rorelse, nr) => ({ ...rorelse, fil: `rorelse-${nr}` }));
const RUTA = { x: 0, y: 0, bredd: 400, hojd: 300 };
const GICK_INTE: Provlage = { slag: 'fel', mening: 'Provet gick inte att visa.' };

/** En liten bakad fil. `handling` säger vilken av de fem det är. */
function bakad(nr: number): Promise<Uint8Array> {
  const { handling, fran, till } = RORELSER[nr]!;
  const stallning = { leder: { hand: { lage: [0, 0.1, 0] } }, kort: null, former: {} };
  return packaBakning(bakningUr({
    nyckel: `prov-${nr}`, handling, plats: null, hand: null, kort: null, riktning: null, fran: { namn: fran, version: '1' }, till: { namn: till, version: '1' },
    bilderPerSekund: 30, landning: null, handbyte: null, docka: 'prov', lage: 'docka', kodversion: 'prov', tider: [0, 1],
  }, [stallning, stallning]));
}

type Spelning = { led: readonly Dockled[]; bord: Bordsbild | undefined; klar: () => void };
type Svar = (signal: AbortSignal) => Response | Promise<Response>;

/** `svar` är ett annat svar än den bakade filen, per fil. `docka` är hur dockans egen fil går att läsa. */
function rigga({ svar = {}, sjalv = true, docka = () => Promise.resolve(), ladda = () => Promise.resolve() }: {
  svar?: Record<string, Svar>; sjalv?: boolean; docka?: () => Promise<void>; ladda?: () => Promise<void>;
} = {}) {
  const hamtat: string[] = [];
  const avbrott: AbortSignal[] = [];
  const lagen: Provlage[] = [];
  const spelningar: Spelning[] = [];
  const scener: { fel: Uppspelarval['fel']; stangd: boolean; val: Dockval | null; bilder: () => readonly Narbild[] }[] = [];
  const skapaUppspelare = ({ fel }: Uppspelarval): Uppspelare => {
    const scen: (typeof scener)[number] = { fel, stangd: false, val: null, bilder: () => assert.fail('bordets kamera gäller') };
    scener.push(scen);
    const dockan: Partial<Docka> = {
      spela: (led, val) => void spelningar.push({ led, bord: val?.bord, klar: () => val?.klar?.() }),
      punkt: () => [0, 0.4, -1.6],
    };
    return {
      klar: Promise.resolve(),
      bytTillbehor() {},
      rita() {},
      narbilder: (las) => void (las && (scen.bilder = las)),
      docka: async (val) => (await docka(), (scen.val = val), dockan as Docka),
      stang: () => void (scen.stangd = true),
    } as Partial<Uppspelare> as Uppspelare;
  };
  const scen = skapaProvscen(
    {} as HTMLCanvasElement,
    {
      docka: 'dockan', rorelser: RORELSER, bordet: { bordsfil: '/bord.glb', bord: BORDEN[0]!, sko: SKOR[0]!, slask: SLASKAR[0]! },
      rutor: () => [{ del: 'ansikte', ruta: RUTA }, { del: 'hander', ruta: RUTA }],
    },
    sjalv,
    (lage) => void lagen.push(lage),
    {
      async hamta(adress, val) {
        const fil = String(adress);
        hamtat.push(fil);
        avbrott.push(val!.signal!);
        const nr = Number(/^\/studio\/api\/fil\/rorelse-(\d)$/.exec(fil)?.[1]);
        return (await svar[`rorelse-${nr}`]?.(val!.signal!)) ?? new Response((await bakad(nr)) as Uint8Array<ArrayBuffer>);
      },
      ladda: async () => (await ladda(), { skapaUppspelare }),
    },
  );
  return { scen, hamtat, avbrott, lagen, spelningar, scener };
}

/** Väntar tills `villkor` stämmer. Uppackningen av en fil tar olika många varv, så varven går inte att räkna. */
async function tills(villkor: () => boolean): Promise<void> {
  for (let varv = 0; varv < 2000 && !villkor(); varv++) await new Promise(setImmediate);
  assert.ok(villkor(), 'det hände aldrig');
}
const senaste = (r: ReturnType<typeof rigga>, slag: Provlage['slag']) => tills(() => r.lagen.at(-1)?.slag === slag);

test('de fem spelas i följd med ett kort till plats 4, och Spela igen börjar om med ett tomt bord', async () => {
  const r = rigga();
  await senaste(r, 'klar');
  assert.deepEqual(r.hamtat, RORELSER.map(({ fil }) => `/studio/api/fil/${fil}`));
  const [scen] = r.scener;
  assert.deepEqual([scen!.val!.fil, scen!.val!.vila?.huvud.nyckel], ['/studio/api/fil/dockan', 'prov-4'], 'den sista rörelsen slutar i vilan');
  assert.equal(scen!.bilder().length, 2);

  const [forsta] = r.spelningar;
  assert.deepEqual(forsta!.led.map(({ bakning }) => bakning!.huvud.nyckel), ['prov-0', 'prov-1', 'prov-2', 'prov-3', 'prov-4']);
  assert.deepEqual(forsta!.led.map(({ lagger }) => lagger?.id ?? null), [null, null, null, 'P4H1C1', null]);
  forsta!.klar();
  assert.deepEqual(r.lagen, [{ slag: 'klar', prov: 'vilar' }, { slag: 'klar', prov: 'spelar' }, { slag: 'klar', prov: 'klar' }]);

  r.scen.spela();
  assert.deepEqual(r.lagen.at(-1), { slag: 'klar', prov: 'spelar' });
  assert.deepEqual(r.spelningar.map(({ bord }) => bord), [{ kort: [] }, { kort: [] }]);
  assert.deepEqual([r.hamtat.length, r.scener.length], [5, 1], 'något hämtades en gång till');
});

test('med minskad rörelse vilar hon tills någon trycker, och ett tryck innan hon syns gör inget', async () => {
  const r = rigga({ sjalv: false });
  r.scen.spela();
  await senaste(r, 'klar');
  for (let varv = 0; varv < 5; varv++) await new Promise(setImmediate);
  assert.deepEqual([r.lagen, r.spelningar], [[{ slag: 'klar', prov: 'vilar' }], []]);
  r.scen.spela();
  assert.deepEqual([r.lagen.at(-1), r.spelningar.length], [{ slag: 'klar', prov: 'spelar' }, 1]);
});

test('en fil som saknas, är trasig eller hänger ger ett fel, och inget spelas', async (t: TestContext) => {
  const tider: number[] = [];
  t.mock.method(AbortSignal, 'timeout', (ms: number) => (tider.push(ms), AbortSignal.abort(new Error('signal timed out'))));
  const hanger: Svar = (signal) => new Promise((_, neka) => (signal.aborted ? neka(signal.reason as Error) : undefined));
  const nej: Svar[] = [async () => new Response((await bakad(3)) as Uint8Array<ArrayBuffer>, { status: 404 }), () => new Response('trasig'), hanger];
  for (const ett of nej) {
    const r = rigga({ svar: { 'rorelse-3': ett } });
    await senaste(r, 'fel');
    assert.deepEqual([r.lagen, r.spelningar, r.scener], [[GICK_INTE], [], []]);
  }
  assert.deepEqual(new Set(tider), new Set([15_000]));

  const utanKod = rigga({ ladda: () => Promise.reject(new Error('Loading chunk failed')) });
  await senaste(utanKod, 'fel');
  assert.deepEqual(utanKod.lagen, [GICK_INTE]);
  // Scenens egen mening visas som den är, och scenen stängs.
  const utanDocka = rigga({ docka: () => Promise.reject(new Error('Dockans 3D-fil gick inte att hämta.')) });
  await senaste(utanDocka, 'fel');
  assert.deepEqual([utanDocka.lagen, utanDocka.scener[0]!.stangd], [[{ slag: 'fel', mening: 'Dockans 3D-fil gick inte att hämta.' }], true]);

  // Tappas grafiken mitt i provet säger det som spelades inget mer.
  const tappad = rigga();
  await senaste(tappad, 'klar');
  tappad.scener[0]!.fel('Bilden tappades.');
  tappad.spelningar[0]!.klar();
  tappad.scen.spela();
  assert.deepEqual([tappad.lagen.at(-1), tappad.scener[0]!.stangd, tappad.spelningar.length], [{ slag: 'fel', mening: 'Bilden tappades.' }, true, 1]);
});

test('stängs provet medan något hämtas avbryts det, och inget öppnas eller sägs efteråt', async () => {
  const rorelserna = rigga({ svar: { 'rorelse-0': (signal) => new Promise((_, neka) => signal.addEventListener('abort', () => neka(new Error('aborted')))) } });
  await tills(() => rorelserna.hamtat.length === 5);
  rorelserna.scen.stang();
  assert.ok(rorelserna.avbrott.every(({ aborted }) => aborted));

  const koden = Promise.withResolvers<void>();
  const utanKod = rigga({ ladda: () => koden.promise });
  utanKod.scen.stang();
  koden.resolve();

  const dockans = Promise.withResolvers<void>();
  const utanDocka = rigga({ docka: () => dockans.promise });
  await tills(() => utanDocka.scener.length === 1);
  // Ytan är tom tills dockan finns.
  assert.deepEqual(utanDocka.scener[0]!.bilder(), []);
  utanDocka.scen.stang();
  dockans.resolve();

  for (let varv = 0; varv < 50; varv++) await new Promise(setImmediate);
  for (const r of [rorelserna, utanKod, utanDocka]) {
    assert.deepEqual([r.lagen, r.spelningar, r.scener.filter(({ stangd }) => !stangd)], [[], [], []]);
  }
  assert.deepEqual([rorelserna.scener.length, utanKod.scener.length], [0, 0]);
});
