import assert from 'node:assert/strict';
import test from 'node:test';
import type { Lagesram } from '../anslutning.ts';
import type { Tidtagare } from '../avbryt.ts';
import { type Bordsvisning, skapaBordslage, taEmot } from '../bordslage.ts';
import { avgjortLage, giv, korten, nyHand, nyPresentation, nyRam, nyttLage, rundlage } from './lage.ts';

/** En lokal klocka som provet flyttar. Timrarna går i tidsordning, var och en på sin tid. steg är hur långt den går vid varje läsning. */
function provtid(start = 0, steg = 0) {
  let nu = start, nummer = 0;
  const vantar = new Map<number, { vid: number; gor: () => void }>();
  const tid: Tidtagare = {
    satt(gor, ms) { vantar.set(++nummer, { vid: nu + ms, gor }); return nummer; },
    rensa(id) { vantar.delete(id as number); },
  };
  return {
    tid, vantar, lokalt: () => (nu += steg),
    till(mal: number) {
      for (;;) {
        const [forst] = [...vantar].filter(([, { vid }]) => vid <= mal).sort((a, b) => a[1].vid - b[1].vid);
        if (!forst) break;
        vantar.delete(forst[0]);
        nu = Math.max(nu, forst[1].vid);
        forst[1].gor();
      }
      nu = Math.max(nu, mal);
    },
  };
}
const plan = nyPresentation([giv(2), giv(3)]);
/** Två kort på väg till ruta 3. Turen öppnar vid 5 000. */
const rundan = (over: Parameters<typeof rundlage>[1] = {}) =>
  rundlage([nyHand(3, { cards: korten(['10', '6'], 2) })], { mina: [3], serverNow: 0, version: 2, ...over });
const kort = ({ bild }: Bordsvisning): number => bild!.rutor[3]!.hander[0]!.kort.length;

test('taEmot behåller rundan och dess plan när rundan är betald, och aldrig längre', () => {
  const dealern = taEmot(null, nyRam(rundan({ runda: { phase: 'dealer' }, actionDeadline: null }), plan));
  assert.equal(dealern.plan, plan);
  const betald = nyRam({ ...avgjortLage([], { mina: [3], version: 3 }), round: null }, nyPresentation([], { ver: 2, kind: 'collect' }));
  const kvar = taEmot(dealern, betald);
  assert.deepEqual([kvar.lage.version, kvar.lage.phase, kvar.lage.round], [3, 'settled', dealern.lage.round]);
  assert.equal(kvar.plan, plan);
  assert.equal(taEmot(kvar, betald).plan, plan, 'också när läget kommer en gång till');
  const nyss = taEmot(null, betald);
  assert.deepEqual([nyss.lage.round, nyss.plan], [null, null], 'den som ansluter då har ingen runda att behålla');
  const fonster = taEmot(kvar, nyRam(nyttLage({ mina: [3], version: 4 }), nyPresentation([{ type: 'idle' }], { ver: 3, kind: 'window' })));
  assert.deepEqual([fonster.lage.round, fonster.plan], [null, null]);
});

test('bordet ritas om på varje korts tid och när turen öppnar, utan ett nytt läge', () => {
  const t = provtid(), bord = skapaBordslage(t);
  assert.deepEqual(bord.las(), { bild: null, anslutning: { lage: 'ansluter' } });
  bord.nyRam(nyRam(rundan(), plan, { forsta: true }));
  const sett: [number, number, string][] = [];
  bord.lyssna(() => sett.push([t.lokalt(), kort(bord.las()), bord.las().bild!.fas]));
  t.till(6_000);
  assert.deepEqual(sett, [[3_712, 1, 'given'], [5_000, 2, 'min_tur'], [6_000, 2, 'min_tur']]);
  assert.equal(bord.las().bild!.sekunder, 14);
});

test('ett läge strax före en ändring: den kommer på sin tid, också när klockan går medan bilden räknas', () => {
  const paus = nyttLage({ version: 2, me: { pausedUntil: 5_000 } });
  const fall: [string, number, Lagesram, (visning: Bordsvisning) => unknown, unknown[]][] = [
    ['turen och det sista kortet', 5_000, nyRam(rundan(), plan), (v) => [v.bild!.fas, kort(v)], [['given', 1], ['min_tur', 2]]],
    ['ett kort mitt i planen', 3_712, nyRam(rundan(), plan), kort, [0, 1]],
    ['en paus som tar slut, och sedan ändras inget mer', 5_000, nyRam(paus), (v) => v.bild!.pausadTill, [5_000, null]],
  ];
  for (const [namn, vid, ram, las, [fore, efter]] of fall) {
    // Klockan går 0,2 ms per läsning. Läget räknas 0,1 ms före ändringen, och nästa läsning är 0,1 ms efter.
    const t = provtid(vid - 0.3, 0.2), bord = skapaBordslage(t);
    bord.nyRam({ ...ram, lage: { ...ram.lage, serverNow: vid - 0.3 }, mottaget: vid - 0.3, forsta: true });
    assert.deepEqual(las(bord.las()), fore, `${namn}: före`);
    t.till(vid + 3);
    assert.deepEqual(las(bord.las()), efter, `${namn}: efter`);
  }
});

test('las ger samma objekt tills något ändras', () => {
  const t = provtid(), bord = skapaBordslage(t);
  bord.nyRam(nyRam(rundan(), plan));
  const forst = bord.las();
  t.till(3_000);
  assert.equal(bord.las(), forst, 'tiden går men inget nytt syns');
  bord.valjRuta(null);
  assert.equal(bord.las(), forst, 'samma val');
  bord.valjRuta(4);
  assert.notEqual(bord.las(), forst);
  assert.equal(bord.las().bild!.rutor[4]!.vald, true);
});

test('en vald ledig ruta utan insats är inte vald längre när insatserna har stängt, men min egen är det', () => {
  for (const [vald, mina, kvar] of [[5, [3], [3]], [5, [3, 5], [5]]] as [number, number[], number[]][]) {
    const t = provtid(), bord = skapaBordslage(t);
    bord.nyRam(nyRam(nyttLage({ mina, serverNow: 0 })));
    bord.valjRuta(vald);
    bord.nyRam(nyRam(nyttLage({ mina, serverNow: 0, version: 2 })));
    const valda = () => bord.las().bild!.rutor.filter((ruta) => ruta.vald).map(({ ruta }) => ruta);
    assert.deepEqual(valda(), [vald], 'ett nytt läge i samma fönster ändrar inte valet');
    bord.nyRam(nyRam(rundan({ mina })));
    bord.nyRam(nyRam(nyttLage({ mina, serverNow: 0, version: 3 })));
    assert.deepEqual(valda(), kvar);
  }
});

test('ett tryck tolkas mot läget och klockan just nu, och bara när bordet är anslutet', () => {
  const t = provtid(), bord = skapaBordslage(t);
  const stanna = { slag: 'drag', drag: 'stand' } as const;
  assert.equal(bord.tolka(stanna), null, 'inget läge än');
  bord.nyRam(nyRam(rundan(), plan));
  t.till(6_000);
  assert.equal(bord.tolka(stanna), null, 'inte anslutet');
  bord.nyStatus({ lage: 'ansluten' });
  assert.deepEqual(bord.tolka(stanna), { op: 'act', roundId: 'runda-1', turnSeq: 1, box: 3, handIndex: 0, action: 'stand' });
  bord.nyRam(nyRam(nyttLage({ mina: [3], version: 3, serverNow: 6_000 })));
  assert.deepEqual([bord.tolka({ slag: 'ruta', ruta: 4 }), bord.tolka({ slag: 'ruta', ruta: 9 }), bord.las().bild!.rutor[4]!.vald], ['val', null, false], 'att tolka ändrar inget');
  bord.nyStatus({ lage: 'bruten', kod: 1006 });
  assert.equal(bord.tolka({ slag: 'lamna' }), null);
  bord.nyStatus({ lage: 'ansluten' });
  bord.stoppa();
  assert.equal(bord.tolka({ slag: 'lamna' }), null);
});

test('en lyssnare som aldrig svarar, kastar, svarar sent eller två gånger ändrar ingenting', () => {
  type Provbord = ReturnType<typeof skapaBordslage>;
  type Svar = (gor: () => void) => void;
  /** Alla bilder och tider som bordet visar genom en runda, sett av en lyssnare som anmäler sig sist. */
  function spela(uppspelaren: ((bord: Provbord, senare: Svar) => unknown) | null) {
    const t = provtid(), bord = skapaBordslage(t), sett: [number, Bordsvisning][] = [];
    if (uppspelaren) bord.lyssna(() => void uppspelaren(bord, (gor) => void t.tid.satt(gor, 700)));
    bord.lyssna(() => sett.push([t.lokalt(), bord.las()]));
    bord.nyRam(nyRam(rundan(), plan, { forsta: true }));
    t.till(8_000);
    bord.nyRam(nyRam(rundan({ version: 3, serverNow: 8_000, runda: { phase: 'dealer' }, actionDeadline: null }), plan));
    t.till(9_000);
    bord.nyRam(nyRam({ ...avgjortLage([], { mina: [3], version: 4, serverNow: 9_000 }), round: null }));
    t.till(30_000);
    return sett;
  }
  const ensam = spela(null);
  assert.deepEqual(ensam.map(([vid]) => vid).slice(0, 3), [0, 3_712, 5_000]);
  assert.equal(ensam.at(-1)![1].bild!.fas, 'avgjord');
  const uppspelare: Record<string, (bord: Provbord, senare: Svar) => unknown> = {
    'svarar aldrig': () => new Promise(() => {}),
    kastar: () => { throw new Error('bilden är trasig'); },
    'svarar sent': (bord, senare) => senare(() => bord.las()),
    'svarar två gånger': (bord, senare) => { senare(() => bord.valjRuta(null)); senare(() => bord.valjRuta(null)); },
  };
  for (const [namn, gor] of Object.entries(uppspelare)) assert.deepEqual(spela(gor), ensam, namn);
});

test('tjugo lägen mitt i samma plan når bordet direkt, och korten börjar aldrig om', () => {
  const t = provtid(), bord = skapaBordslage(t);
  bord.nyRam(nyRam(rundan(), plan));
  t.till(4_000);
  for (let version = 3; version <= 22; version++) {
    bord.nyRam(nyRam(rundan({ version, serverNow: 4_000, me: { available: 100_000 - version } }), plan, { ny: false }));
    assert.deepEqual([bord.las().bild!.saldo, kort(bord.las())], [100_000 - version, 1]);
  }
  assert.equal(t.vantar.size, 1, 'en enda timer');
  t.till(5_000);
  assert.deepEqual([kort(bord.las()), bord.las().bild!.knappar.drag], [2, ['hit', 'stand']]);
});

test('det senaste läget ligger kvar när anslutningen bryts, och klockan ställs om av det första läget efter', () => {
  const t = provtid(), bord = skapaBordslage(t);
  bord.nyRam(nyRam(rundan(), plan, { forsta: true }));
  bord.nyStatus({ lage: 'bruten', kod: 1006 });
  assert.deepEqual([bord.las().anslutning, kort(bord.las())], [{ lage: 'bruten', kod: 1006 }, 0]);
  t.till(5_000);
  assert.deepEqual([kort(bord.las()), bord.las().bild!.fas], [2, 'min_tur'], 'serverns tid går vidare');
  bord.nyStatus({ lage: 'ansluten' });
  // En annan server, vars klocka går 2 sekunder efter. Bara det första läget får flytta tiden bakåt.
  bord.nyRam(nyRam(rundan({ serverNow: 3_000 }), plan, { forsta: true, mottaget: 5_000 }));
  assert.deepEqual([kort(bord.las()), bord.las().bild!.fas], [0, 'given']);
  bord.nyRam(nyRam(rundan({ serverNow: 1_000 }), plan, { mottaget: 5_000 }));
  t.till(7_000);
  assert.equal(bord.las().bild!.fas, 'min_tur');
});

test('en lång paus väntas ut i flera steg, och stoppa lämnar ingen timer och ingen lyssnare', () => {
  const DYGN = 86_400_000, t = provtid(), bord = skapaBordslage(t);
  const langst: number[] = [];
  const { satt } = t.tid;
  bord.stoppa();
  const matt = skapaBordslage({ lokalt: t.lokalt, tid: { ...t.tid, satt: (gor, ms) => { langst.push(ms); return satt(gor, ms); } } });
  matt.nyRam(nyRam(nyttLage({ serverNow: 0, me: { pausedUntil: 30 * DYGN } })));
  let ganger = 0;
  matt.lyssna(() => ganger++);
  t.till(30 * DYGN - 1);
  assert.deepEqual([ganger, matt.las().bild!.pausadTill], [0, 30 * DYGN]);
  t.till(30 * DYGN);
  assert.deepEqual([ganger, matt.las().bild!.pausadTill], [1, null]);
  assert.ok(Math.max(...langst) < 2 ** 31);
  matt.nyRam(nyRam(rundan({ serverNow: t.lokalt() }), null));
  matt.stoppa();
  matt.stoppa();
  const sist = matt.las();
  matt.nyRam(nyRam(nyttLage()));
  matt.nyStatus({ lage: 'ansluten' });
  assert.deepEqual([t.vantar.size, matt.las() === sist, ganger], [0, true, 2]);
});

test('Rensa minns sitt fönster tills nästa insats har fått ja, och andra kommandon ändrar inget', () => {
  const t = provtid(), bord = skapaBordslage(t);
  bord.nyRam(nyRam(nyttLage({ mina: [3], serverNow: 0 })));
  const angra = () => bord.las().bild!.konsol.angra;
  const bas = { windowId: 'fonster-1' } as const;
  assert.equal(angra(), false);
  bord.harHant({ op: 'clear', ...bas });
  assert.equal(angra(), true);
  bord.harHant({ op: 'refill' }); bord.harHant({ op: 'pause' });
  assert.equal(angra(), true);
  for (const avsikt of [{ op: 'bet', ...bas, seat: 3, field: 'main', chip: 500 }, { op: 'undo', ...bas }, { op: 'repeat', ...bas }] as const) {
    bord.harHant({ op: 'clear', ...bas }); bord.harHant(avsikt);
    assert.equal(angra(), false, avsikt.op);
  }
});

test('ett nyöppnat bord utan eget minne visar Ångra när läget säger det, och minnet går aldrig före', () => {
  const t = provtid(), bord = skapaBordslage(t);
  const laget = (version: number, kanAngra: boolean) => bord.nyRam(nyRam(nyttLage({ mina: [3], serverNow: 0, version, me: { kanAngra } })));
  const angra = () => [bord.las().bild!.konsol.angra, bord.tolka({ slag: 'angra' })];
  bord.nyStatus({ lage: 'ansluten' });
  laget(1, true);
  assert.deepEqual(angra(), [true, { op: 'undo', windowId: 'fonster-1' }], 'som efter Rensa och en omladdning');
  laget(2, false);
  assert.deepEqual(angra(), [false, null]);
  bord.harHant({ op: 'clear', windowId: 'fonster-1' });
  assert.deepEqual(angra(), [false, null], 'Rensa i minnet, men servern säger nej');
});
