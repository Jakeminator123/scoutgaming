// Spelarens val av bakgrund och bord: bara ur spelbolagets scener, med förvalet först. Utan lista är bordet som vanligt.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import type { Spelscen } from '@scout/innehall-scener/format';
import { lasBordsval, utseendelistan } from '../app/[bolag]/[spel]/[spelbord]/bordsval.ts';
import { lasKalla } from '../delar/las.ts';
import { lasLager } from '../delar/lager.ts';

const uuid = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const [BOLAGET, SCENEN, SCEN_2, DOCKAN, ROTT, RUMMET, FILTEN, BLATT, RAKT] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(uuid) as [
  string, string, string, string, string, string, string, string, string,
];
const lager = lasLager({ FILVARD: 'lager.example.test' });
const LAGRET = 'https://lager.example.test';

/** Varje bord har sin egen filt, om inget annat sägs. */
const bordet = (id: string, form = 'halvcirkel', filt = `#0f554${id.slice(-1)}`) => ({ id, namn: `Bord ${id.slice(-1)}`, form, filt, tryck: '#e9dcb4', tra: '#5a5f63' });
const tillbehor = (slag: 'sko' | 'slask', form = 'halvcirkel') => ({ id: `${slag}-1`, namn: 'Tillbehör 1', slag, form });
const BILDEN = { horisont: 2, ljusstyrka: 0.8, oskarpa: 3, ljus: null };
const RUM = { slag: 'rum', bild: `${LAGRET}/rum.webp`, telefonbild: `${LAGRET}/rum-liten.webp`, ...BILDEN, vridning: 30, speglad: false } as const;
const PLATT = { slag: 'platt', bild: `${LAGRET}/platt.webp`, telefonbild: null, ...BILDEN } as const;
const ROD = { slag: 'farg', farg: '#aa2222' } as const;
const STUDIO = { slag: 'studio' } as const;

/** Scenen som bordet redan visar. */
const SCEN: Spelscen = {
  sceneId: SCENEN, version: 7, dealer: { slag: 'docka', docka: DOCKAN, version: 2, riggversion: 'rigg-1', fil: `${LAGRET}/docka.glb` },
  bord: bordet(FILTEN), mattversion: 'matt-1', platsversion: 'platser-1', bakgrund: RUM,
  sko: tillbehor('sko'), slask: tillbehor('slask'), stol: null, stillbild: null,
  filer: { bord: `${LAGRET}/bord.glb`, dockaTelefon: null }, rorelser: [],
};

const fil = (path: string) => ({ store: 'public', path });
/** En av bolagets scener i databasens form, som lasBolagsval läser den. */
const rad = (id: string, bakgrund: object, bord: ReturnType<typeof bordet>, bilder: object = {}) => ({
  scene_id: id, version: 7, slag: 'docka', dealer_id: DOCKAN, dealer_version: 2, namn: 'Hemlig scen', dealernamn: 'Hemlig dealer', dealer_klar: true,
  rattighet: 'cleared', placement: { mattversion: 'matt-1', platsversion: 'platser-1', riggversion: 'rigg-1' },
  bord, sko: tillbehor('sko', bord.form), slask: tillbehor('slask', bord.form), stol: null,
  filer: { dealer_desktop: fil('docka.glb'), ...bilder }, ...bakgrund,
});
const RADER = [
  rad(SCEN_2, { bakgrund_id: ROTT, bakgrundsnamn: 'Rött', bakgrund: ROD }, bordet(BLATT)),
  rad(SCENEN, { bakgrund_id: RUMMET, bakgrundsnamn: 'Salongen', bakgrund: { slag: 'rum', ...BILDEN, vridning: 30, speglad: false } }, bordet(FILTEN), {
    background: fil('rum.webp'), background_mobile: fil('rum-liten.webp'),
  }),
];

/** Den riktiga läsningen mot en påhittad databas. fragor är värdena i varje fråga om bolagets scener. */
function databasen(svara: () => Promise<{ rows: unknown[] }>) {
  const fragor: unknown[][] = [];
  const query = async (sql: string, varden?: unknown[]) => {
    if (!varden) return { command: sql, rows: [], rowCount: 0 };
    fragor.push(varden);
    return svara();
  };
  const pool = { query, connect: async () => ({ query, release: () => {} }) } as unknown as Databaspool;
  const las: typeof lasKalla = (namn, gor) => lasKalla(namn, gor, async () => pool);
  return { las, fragor };
}
const logg = (t: TestContext) => {
  const { mock } = t.mock.method(console, 'error', () => {});
  return () => mock.calls.map(({ arguments: ord }) => ord.join(' '));
};

test('listan kommer ur spelbolagets scener, och bär bara id, namn och utseende', async (t) => {
  const rader = logg(t);
  const { las, fragor } = databasen(async () => ({ rows: RADER }));
  const svar = await lasBordsval(BOLAGET, SCEN, { lager, las }), lista = svar?.lista;
  assert.deepEqual(fragor, [[BOLAGET]]);
  // Exakt lika: ett fält till, som dealern, scenen eller bolaget, fäller provet.
  assert.deepEqual(lista, {
    bakgrunder: [{ id: RUMMET, namn: 'Salongen', visning: RUM }, { id: ROTT, namn: 'Rött', visning: ROD }],
    bord: [bordet(FILTEN), bordet(BLATT)],
  });
  assert.doesNotMatch(JSON.stringify(lista), new RegExp(`Hemlig|docka|${[BOLAGET, SCENEN, SCEN_2, DOCKAN].join('|')}`));
  assert.deepEqual(rader(), []);
});

test('en filmdealer har samma val som dockan, och ett bord med en annan form är inte heller där med', async () => {
  const film: Spelscen = { ...SCEN, dealer: { slag: 'film', filmdealer: DOCKAN, version: 1 } };
  const rakt = rad(uuid(10), { bakgrund_id: ROTT, bakgrundsnamn: 'Rött', bakgrund: ROD }, bordet(RAKT, 'rak'));
  const lista = (scen: Spelscen) => lasBordsval(BOLAGET, scen, { lager, las: databasen(async () => ({ rows: [...RADER, rakt] })).las });
  assert.deepEqual((await lista(film))?.lista?.bord.map(({ id }) => id), [FILTEN, BLATT]);
  assert.deepEqual(await lista(film), await lista(SCEN));
});

const bakgrund = (id: string, visning: Spelscen['bakgrund'], namn = 'Bakgrund') => ({ id, namn, visning, bild: 'bild' in visning ? visning.bild : null });
const bordsval = (...bord: readonly ReturnType<typeof bordet>[]) => bord.map((ett) => ({ bild: 'https://lager.example.test/still.webp', bord: ett }));

test('ett förval som bolaget inte längre har står ändå först, och bakgrunden är då utan namn', () => {
  const lista = utseendelistan(SCEN, { bakgrunder: [bakgrund(ROTT, ROD)], bord: bordsval(bordet(BLATT)) });
  assert.deepEqual(lista?.bakgrunder.map(({ id, namn, visning }) => [id, namn, visning]), [['eget', null, RUM], [ROTT, 'Bakgrund', ROD]]);
  assert.deepEqual(lista?.bord, [bordet(FILTEN), bordet(BLATT)]);
  // Samma bild, men vriden på ett annat sätt, är inte förvalet.
  const vriden = utseendelistan(SCEN, { bakgrunder: [bakgrund(RUMMET, { ...RUM, vridning: 31 })], bord: [] });
  assert.deepEqual(vriden?.bakgrunder.map(({ id }) => id), ['eget', RUMMET]);
});

test('en platt bild och ett bord med en annan form går inte att välja', () => {
  const lista = utseendelistan(SCEN, {
    bakgrunder: [bakgrund(ROTT, PLATT), bakgrund(RUMMET, RUM), bakgrund(SCENEN, STUDIO)],
    bord: bordsval(bordet(RAKT, 'rak'), bordet(FILTEN)),
  });
  assert.deepEqual(lista?.bakgrunder.map(({ id }) => id), [RUMMET, SCENEN]);
  assert.deepEqual(lista?.bord.map(({ id }) => id), [FILTEN]);
});

test('två bord som ser likadana ut är ett val, och förvalet är det som står kvar', () => {
  const { filt } = bordet(FILTEN);
  const lista = utseendelistan(SCEN, {
    bakgrunder: [], bord: bordsval(bordet(ROTT, 'halvcirkel', filt.toUpperCase()), bordet(RAKT, 'rak', '#1a3266'), bordet(BLATT, 'halvcirkel', '#1a3266'), bordet(RUMMET, 'halvcirkel', '#1a3266')),
  });
  assert.deepEqual(lista?.bord.map(({ id }) => id), [FILTEN, BLATT]);
  // Samma filt med ett annat tryck är ett eget val.
  assert.equal(utseendelistan(SCEN, { bakgrunder: [], bord: bordsval({ ...bordet(ROTT, 'halvcirkel', filt), tryck: '#ffffff' }) })?.bord.length, 2);
});

test('utan två val av något finns ingen lista', () => {
  assert.equal(utseendelistan(SCEN, { bakgrunder: [], bord: [] }), null);
  assert.equal(utseendelistan(SCEN, { bakgrunder: [bakgrund(RUMMET, RUM), bakgrund(ROTT, PLATT)], bord: bordsval(bordet(FILTEN), bordet(RAKT, 'rak')) }), null);
});

test('utan lager, scen, dealer eller bordets fil ställs ingen fråga', async () => {
  const { las, fragor } = databasen(async () => ({ rows: RADER }));
  assert.deepEqual(await lasBordsval(BOLAGET, SCEN, { lager: null, las }), { lista: null });
  for (const scen of [
    null,
    { ...SCEN, dealer: { slag: 'stillbild' } },
    { ...SCEN, filer: { ...SCEN.filer, bord: null } },
  ] satisfies (Spelscen | null)[]) {
    assert.deepEqual(await lasBordsval(BOLAGET, scen, { lager, las }), { lista: null });
  }
  assert.deepEqual(fragor, []);
});

// timeout: utan gränsen hade provet annars hängt i stället för att falla.
test('en läsning som faller eller hänger är inte en tom lista, och aldrig ett fel till sidan', { timeout: 10_000 }, async (t) => {
  const rader = logg(t);
  const nekad = Object.assign(new Error('uppgift om ett bolag'), { code: '42501' });
  assert.equal(await lasBordsval(BOLAGET, SCEN, { lager, las: databasen(() => Promise.reject(nekad)).las }), null);
  assert.equal(await lasBordsval(BOLAGET, SCEN, { lager, las: () => { throw nekad; } }), null);
  assert.equal(await lasBordsval(BOLAGET, SCEN, { lager, las: () => new Promise<never>(() => {}), gransMs: 0 }), null);
  assert.deepEqual(rader(), ['Bakgrunderna och borden kunde inte läsas: otillganglig 42501', 'Bakgrunderna och borden hann inte läsas']);
});
