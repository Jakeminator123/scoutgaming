// Anslutningen mot en påhittad WebSocket och en påhittad klocka. Ingenting här väntar på riktig tid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage, Kort } from '@scout/spel-blackjack/kontrakt/lage';
import { type Anslutningsstatus, type Anslutningsval, AVBROTTSKODER, type Lagesram, skapaAnslutning, type Vackare } from '../anslutning.ts';
import { ANNAN, BORD, giv, JAG, korten, nyHand, nyPresentation, nyttLage, rundlage, vandning } from './lage.ts';

// Webbläsarens egna objekt passar i dörren. Bara typerna prövas.
export type Passar = [typeof WebSocket extends Anslutningsval['WebSocket'] ? true : never, Window extends NonNullable<Vackare['natet']> ? true : never, Document extends NonNullable<Vackare['sidan']> ? true : never];
export const PASSAR: Passar = [true, true, true];

type Ram = { type: string; roomId: string; snapshot: Bordslage; presentation: Presentation | null };
/** Ett öppet insatsfönster. Presentationen har samma nummer som läget om inget annat sägs. */
function ram(version = 1, ver = version, over: Parameters<typeof nyttLage>[0] = {}): Ram {
  return {
    type: 'shared-room-state', roomId: BORD, snapshot: nyttLage({ version, presentationVer: ver, mina: [0], ...over }),
    presentation: ver === 0 ? null : nyPresentation([{ type: 'idle' }], { ver, kind: 'window' }),
  };
}

class Lyssnat {
  readonly lyssnare = new Map<string, (handelse: unknown) => void>();
  /** Alla som någon gång har lyssnat, också efter att de har släppts. */
  readonly nagonsin = new Map<string, (handelse: unknown) => void>();
  addEventListener(slag: string, gor: (handelse: unknown) => void) { this.lyssnare.set(slag, gor); this.nagonsin.set(slag, gor); }
  removeEventListener(slag: string, gor: (handelse: unknown) => void) { if (this.lyssnare.get(slag) === gor) this.lyssnare.delete(slag); }
  hand(slag: string, handelse: unknown = {}) { this.lyssnare.get(slag)?.(handelse); }
}
class Kontakten extends Lyssnat {
  readyState = 0;
  readonly stangd: unknown[] = [];
  readonly argument: unknown[];
  constructor(...argument: unknown[]) { super(); this.argument = argument; }
  oppna() { this.readyState = 1; this.hand('open'); }
  far(varde: unknown) { this.hand('message', { data: typeof varde === 'string' || varde instanceof Uint8Array ? varde : JSON.stringify(varde) }); }
  bryts(code: number, reason = '') { this.readyState = 3; this.hand('close', { code, reason }); }
  close(kod?: number) { this.stangd.push(kod); this.readyState = 3; }
  send() { assert.fail('klienten skickar aldrig något'); }
}

function bygg(over: Partial<Anslutningsval> & { vidRam?: (ram: Lagesram) => void; vidStatus?: (status: Anslutningsstatus) => void } = {}) {
  const kontakter: Kontakten[] = [], ramar: Lagesram[] = [], status: Anslutningsstatus[] = [];
  const timrar = new Map<number, { gor: () => void; vid: number }>();
  let nu = 100, nr = 0;
  const tid = {
    satt(gor: () => void, ms: number) { timrar.set(++nr, { gor, vid: nu + ms }); return nr; },
    rensa(id: unknown) { timrar.delete(id as number); },
  };
  const anslutning = skapaAnslutning({
    ursprung: 'https://spel.invalid', bordId: BORD, spelareId: JAG, tid, lokalt: () => nu,
    WebSocket: class extends Kontakten { constructor(adress: string, ...mer: unknown[]) { super(adress, ...mer); kontakter.push(this); } },
    ...over,
    vidRam(en) { ramar.push(en); over.vidRam?.(en); },
    vidStatus(en) { status.push(en); over.vidStatus?.(en); },
  });
  function ga(ms: number) {
    const till = nu + ms;
    for (;;) {
      const nasta = [...timrar].filter(([, t]) => t.vid <= till).sort((a, b) => a[1].vid - b[1].vid)[0];
      if (!nasta) break;
      timrar.delete(nasta[0]); nu = nasta[1].vid; nasta[1].gor();
    }
    nu = till;
  }
  const sista = () => kontakter.at(-1)!;
  return { anslutning, kontakter, ramar, status, timrar, ga, sista, versioner: () => ramar.map(({ lage }) => lage.version), nya: () => ramar.filter(({ ny }) => ny).map(({ presentation }) => presentation!.ver) };
}
/** Ett bord som är anslutet och har visat version 1. */
function anslutet(over?: Parameters<typeof bygg>[0]) {
  const h = bygg(over);
  h.anslutning.starta(); h.sista().oppna(); h.sista().far(ram());
  assert.deepEqual(h.status, [{ lage: 'ansluter' }, { lage: 'ansluten' }]);
  return h;
}

test('inget händer före starta. En enda anslutning till samma värd, utan underprotokoll, och stoppa släpper allt', () => {
  const h = bygg();
  assert.equal(h.kontakter.length, 0);
  h.anslutning.starta(); h.anslutning.starta();
  assert.equal(h.kontakter.length, 1);
  assert.deepEqual(h.sista().argument, [`wss://spel.invalid/shared-room/${BORD}`]);
  h.sista().oppna(); h.sista().far(ram());
  assert.deepEqual([h.versioner(), h.nya()], [[1], [1]]);
  h.anslutning.stoppa(); h.anslutning.stoppa();
  assert.equal(h.sista().lyssnare.size, 0);
  assert.deepEqual(h.sista().stangd, [1000]);
  assert.equal(h.timrar.size, 0);
  assert.throws(() => h.anslutning.starta(), /stoppad/);
});

test('ett främmande ursprung och ett trasigt bord nekas innan något ansluter. Utan https blir det ws', () => {
  for (const bordId of ['', '.', '..', 'bord/a', '%62ord', 'bord?a=b', 'bord#a', 'a'.repeat(129)]) assert.throws(() => bygg({ bordId }), TypeError, bordId);
  for (const ursprung of ['https://spel.invalid/', 'https://spel.invalid?a=b', 'https://a:b@spel.invalid', 'wss://spel.invalid', '//spel.invalid']) {
    assert.throws(() => bygg({ ursprung }), TypeError, ursprung);
  }
  const h = bygg({ ursprung: 'http://127.0.0.1:4760' });
  h.anslutning.starta();
  assert.deepEqual(h.sista().argument, [`ws://127.0.0.1:4760/shared-room/${BORD}`]);
});

test('aldrig bakåt och aldrig repris: samma version uppdaterar saldot, en äldre hoppas över', () => {
  const h = bygg();
  h.anslutning.starta();
  const k = h.sista(), saldo = (available: number) => ({ me: { available } });
  k.far(ram(2)); k.far(ram(2, 2, saldo(90))); k.far(ram(1)); k.far(ram(3, 2, saldo(80))); k.far(ram(4, 1));
  assert.deepEqual(h.ramar.map(({ lage, ny }) => [lage.version, lage.me.available, ny]), [[2, 100_000, true], [2, 90, false], [3, 80, false]]);
  assert.equal(h.kontakter.length, 1);
});

test('en äldre version med samma presentation hoppas över, på samma anslutning och efter ett avbrott', () => {
  // Så ser ett insatsfönster ut: varje insats ger en ny version, och presentationen är densamma.
  const h = bygg(), saldo = (available: number) => ({ me: { available } });
  h.anslutning.starta();
  h.sista().far(ram(3, 2, saldo(80))); h.sista().far(ram(2, 2, saldo(90)));
  const sett = () => h.ramar.map(({ lage }) => [lage.version, lage.me.available]);
  assert.deepEqual(sett(), [[3, 80]]);
  h.sista().bryts(1006); h.ga(250);
  h.sista().far(ram(2, 2, saldo(90)));
  assert.deepEqual([sett(), h.status.at(-1)!.lage], [[[3, 80]], 'ansluter_igen']);
  h.sista().far(ram(4, 2, saldo(70)));
  assert.deepEqual([sett(), h.kontakter.length], [[[3, 80], [4, 70]], 2]);
});

test('ett bord utan presentation visas, och den första presentationen är ny', () => {
  const h = bygg();
  h.anslutning.starta(); h.sista().far(ram(1, 0)); h.sista().far(ram(2, 1));
  assert.deepEqual(h.ramar.map(({ ny, forsta, presentation }) => [ny, forsta, presentation?.ver]), [[false, true, undefined], [true, false, 1]]);
});

test('ett trasigt läge visas aldrig. En ny anslutning hämtar det på nytt', () => {
  const andra = (gor: (r: any) => void) => { const r = ram(2); gor(r); return r; };
  const trasiga: unknown[] = [
    ...[
      (r: any) => { r.roomId = 'annat'; }, (r: any) => { r.snapshot.roomId = 'annat'; }, (r: any) => { r.presentation.roomId = 'annat'; },
      (r: any) => { r.snapshot.contract = 'annat'; }, (r: any) => { delete r.snapshot.presentationVer; }, (r: any) => { r.snapshot.version = -1; },
      (r: any) => { r.snapshot.version = 1.5; }, (r: any) => { r.presentation.ver = 1; }, (r: any) => { r.presentation.ver = 3; },
      (r: any) => { r.presentation = null; }, (r: any) => { r.presentation.configVersion = 9; }, (r: any) => { r.presentation.windowId = 'annat'; },
      (r: any) => { r.presentation.events[0].type = 'okand'; }, (r: any) => { r.presentation.events = Array(129).fill({ type: 'idle' }); },
      (r: any) => { r.snapshot.me.id = ANNAN; }, (r: any) => { delete r.type; },
    ].map(andra),
    '{trasig', 'null', '7', new Uint8Array([1, 2]),
    // 140 000 tecken är 280 000 byte.
    andra((r) => { r.mer = 'é'.repeat(140_000); }),
  ];
  for (const [i, trasig] of trasiga.entries()) {
    const h = anslutet();
    h.sista().far(trasig);
    assert.deepEqual(h.versioner(), [1], `nr ${i}`);
    assert.equal(h.kontakter[0]!.lyssnare.size, 0);
    assert.deepEqual(h.status.at(-1), { lage: 'ansluter_igen', kod: 1006 });
    h.ga(250); h.sista().far(ram(2));
    assert.deepEqual([h.kontakter.length, h.versioner(), h.status.at(-1)], [2, [1, 2], { lage: 'ansluten' }]);
  }
});

test('ett okänt slag hoppas över, och nästa läge tas emot på samma anslutning', () => {
  const h = anslutet();
  h.sista().far({ type: 'shared-room-chat', roomId: BORD, text: 'hej' }); h.sista().far(ram(2));
  assert.deepEqual([h.kontakter.length, h.versioner()], [1, [1, 2]]);
});

test('dealerns dolda kort når aldrig bordet, och kortens nummer före blandningen följer inte med', () => {
  const h = anslutet();
  const runda = (dealer: Kort[], phase: 'dealer' | 'settled'): Ram => ({
    ...ram(2), snapshot: rundlage([nyHand(0)], { version: 2, presentationVer: 2, mina: [0], runda: { dealer, phase, holeDraw: 7 } }),
    presentation: nyPresentation([giv(7, null, true)], { ver: 2 }),
  });
  const kort = [...korten(['10'], 4), ...korten(['9'], 7)].map((k) => ({ ...k, serial: 11 }));
  // Avgjord men inte bokförd: det dolda kortet tas bort här också, om servern skulle glömma det.
  h.sista().far(runda(kort, 'settled'));
  assert.deepEqual(h.ramar.at(-1)!.lage.round!.dealer, [{ r: '10', s: '♠', shoeDraw: 4 }]);
  assert.equal(h.ramar.at(-1)!.lage.round!.phase, 'dealer');
  // Mitt i rundan är det ett fel, och då visas inget av läget.
  h.sista().far(runda(kort, 'dealer'));
  assert.deepEqual([h.ramar.length, h.status.at(-1)!.lage], [2, 'ansluter_igen']);
  // Resultatet följer inte heller med presentationen.
  const h2 = anslutet();
  h2.sista().far({ ...ram(2), presentation: nyPresentation([vandning(7), { type: 'settle', dealerTotal: 19, dealerBlackjack: false, hands: [] }], { ver: 2 }) });
  assert.deepEqual(h2.ramar.at(-1)!.presentation!.events.map(({ type }) => type), ['reveal']);
});

test('efter ett avbrott: samma presentation är inte ny, och en gammal anslutning når aldrig fram', () => {
  const h = anslutet(), forsta = h.sista();
  forsta.bryts(1006); h.ga(250);
  forsta.nagonsin.get('message')!({ data: JSON.stringify(ram(99)) }); forsta.nagonsin.get('close')!({ code: 1008, reason: 'nekad' });
  h.sista().far(ram()); h.sista().far(ram(2));
  assert.deepEqual(h.ramar.map(({ lage, ny, forsta: f }) => [lage.version, ny, f]), [[1, true, true], [1, false, true], [2, true, false]]);
  // Också på en ny anslutning går bordet aldrig bakåt.
  h.sista().bryts(1006); h.ga(250); h.sista().far(ram(1));
  assert.deepEqual([h.versioner(), h.status.at(-1)!.lage], [[1, 1, 2], 'ansluter_igen']);
});

test('mottaget är tiden då läget kom', () => {
  const h = anslutet();
  h.ga(400); h.sista().far({ ...ram(2), mottaget: 9 });
  assert.deepEqual(h.ramar.map(({ mottaget }) => mottaget), [100, 500]);
});

test('en mottagare som kastar stoppar inte nästa läge', () => {
  const kasta = () => { throw new Error('bilden gick sönder'); };
  const h = anslutet({ vidRam: kasta, vidStatus: kasta });
  h.sista().far(ram(2));
  assert.deepEqual([h.versioner(), h.kontakter.length], [[1, 2], 1]);
  h.sista().bryts(1006); h.ga(250); h.sista().far(ram(3));
  assert.deepEqual([h.versioner(), h.status.at(-1)], [[1, 2, 3], { lage: 'ansluten' }]);
});

test('en mottagare som stoppar mitt i ett läge får inget mer', () => {
  const h = bygg({ vidRam: () => h.anslutning.stoppa() });
  h.anslutning.starta(); h.sista().far(ram()); h.kontakter[0]!.nagonsin.get('message')!({ data: JSON.stringify(ram(2)) });
  assert.deepEqual([h.versioner(), h.status, h.timrar.size], [[1], [{ lage: 'ansluter' }], 0]);
});

test('20 försök, sedan bruten. En WebSocket som kastar räknas likadant', () => {
  let skapade = 0;
  // Klockan står still, så bara antalet kan ta slut.
  const lokalt = () => 0, h = bygg({ lokalt });
  h.anslutning.starta();
  for (let i = 0; i < 20; i++) { assert.equal(h.kontakter.length, i + 1); h.sista().bryts(1006); h.ga(5_000); }
  assert.equal(h.kontakter.length, 21);
  h.sista().bryts(1006); h.ga(600_000);
  assert.deepEqual([h.kontakter.length, h.status.at(-1), h.timrar.size], [21, { lage: 'bruten', kod: 1006 }, 0]);
  const kastar = bygg({ lokalt, WebSocket: class { constructor() { skapade++; throw new Error('nekad av webbläsaren'); } } as never });
  kastar.anslutning.starta(); kastar.ga(600_000);
  assert.deepEqual([skapade, kastar.status], [21, [{ lage: 'ansluter' }, { lage: 'ansluter_igen', kod: 1006 }, { lage: 'bruten', kod: 1006 }]]);
});

test('stoppa under väntan: inget nytt försök', () => {
  const h = anslutet();
  h.sista().bryts(1006); h.anslutning.stoppa(); h.ga(60_000);
  assert.deepEqual([h.kontakter.length, h.timrar.size, h.status.length], [1, 0, 3]);
  assert.equal(h.anslutning.ateranslut(), false);
});

test('ett handslag som aldrig svarar bryts efter 10 s. En öppen anslutning får vänta på sitt läge', () => {
  const h = bygg();
  h.anslutning.starta(); h.ga(9_999);
  assert.equal(h.sista().stangd.length, 0);
  h.ga(1);
  assert.deepEqual([h.kontakter[0]!.stangd, h.kontakter[0]!.lyssnare.size, h.status.at(-1)], [[1000], 0, { lage: 'ansluter_igen', kod: 1006 }]);
  h.ga(250); h.sista().oppna(); h.ga(20_000);
  assert.deepEqual([h.kontakter.length, h.timrar.size], [2, 0]);
  h.sista().far(ram());
  assert.deepEqual(h.versioner(), [1]);
});

test('kanalens byte var tionde minut ger en ny budget varje gång, och ingen repris', () => {
  const h = anslutet();
  for (let byte = 1; byte <= 25; byte++) {
    h.sista().bryts(1001); h.ga(250);
    assert.equal(h.kontakter.length, byte + 1);
    h.sista().oppna(); h.sista().far(ram(byte + 1, 1));
  }
  assert.deepEqual([h.ramar.length, h.nya()], [26, [1]]);
});

test('att öppna räcker inte för en ny budget, och inte ett äldre läge heller', () => {
  for (const gammalt of [false, true]) {
    const h = anslutet();
    h.sista().far(ram(2));
    for (const ms of [250, 500, 1_000]) {
      h.sista().bryts(1001); h.ga(ms - 1);
      const fore = h.kontakter.length;
      h.ga(1);
      assert.equal(h.kontakter.length, fore + 1, `väntar ${ms} ms`);
      h.sista().oppna();
      if (gammalt) h.sista().far(ram(1));
    }
  }
});

test('varje stängning utom 1008 ansluter igen, med sin egen kod eller 1006', () => {
  for (const kod of [1000, 1002, 1003, 1005, 1007, 4000, ...AVBROTTSKODER]) {
    const h = anslutet();
    h.sista().bryts(kod);
    const vantad = AVBROTTSKODER.find((en) => en === kod) ?? 1006;
    assert.deepEqual(h.status.at(-1), { lage: 'ansluter_igen', kod: vantad }, String(kod));
    assert.equal(h.kontakter[0]!.lyssnare.size, 0);
    h.ga(5_000); h.sista().far(ram(2));
    assert.deepEqual([h.versioner(), h.nya()], [[1, 2], [1, 2]]);
  }
});

test('väntan dubblas från 250 ms till 5 s, och ett godkänt läge börjar om', () => {
  const h = bygg();
  h.anslutning.starta();
  for (const [i, ms] of [250, 500, 1_000, 2_000, 4_000, 5_000, 5_000].entries()) {
    h.sista().bryts(1006); h.ga(ms - 1);
    assert.equal(h.kontakter.length, i + 1, `försök ${i + 1} väntar ${ms} ms`);
    h.ga(1);
    assert.equal(h.kontakter.length, i + 2);
  }
  h.sista().far(ram()); h.sista().bryts(1006); h.ga(249);
  assert.equal(h.kontakter.length, 8);
  h.ga(1);
  assert.equal(h.kontakter.length, 9);
});

test('efter 1013 väntar den 5 s direkt', () => {
  const h = anslutet();
  h.sista().bryts(1013, 'fullt'); h.ga(4_999);
  assert.deepEqual([h.kontakter.length, h.status.at(-1)], [1, { lage: 'ansluter_igen', kod: 1013 }]);
  h.ga(1);
  assert.equal(h.kontakter.length, 2);
});

test('ett avbrott på 60 s är brutet. Återanslut ger en ny budget, och bara då', () => {
  const h = anslutet();
  assert.equal(h.anslutning.ateranslut(), false);
  h.sista().bryts(1012, 'omstart');
  const borjan = h.kontakter.length;
  for (let i = 0; i < 40 && h.status.at(-1)!.lage !== 'bruten'; i++) { h.ga(5_000); if (h.sista().readyState !== 3) h.sista().bryts(1012, 'omstart'); }
  assert.deepEqual(h.status.at(-1), { lage: 'bruten', kod: 1012 });
  const forsok = h.kontakter.length;
  assert.ok(forsok > borjan + 8 && forsok < 20, `${forsok} anslutningar`);
  h.ga(600_000);
  assert.equal(h.kontakter.length, forsok, 'bruten försöker inte själv');
  assert.equal(h.anslutning.ateranslut(), true);
  assert.deepEqual([h.kontakter.length, h.status.at(-1)], [forsok + 1, { lage: 'ansluter_igen', kod: 1012 }]);
  h.sista().bryts(1006); h.ga(250);
  assert.equal(h.kontakter.length, forsok + 2, 'väntan börjar om på 250 ms');
  h.sista().far(ram(2));
  assert.deepEqual(h.status.at(-1), { lage: 'ansluten' });
});

test('nätet eller sidan kommer tillbaka: ingen väntan, bruten börjar om, och en levande anslutning behålls', () => {
  const natet = new Lyssnat(), sidan = Object.assign(new Lyssnat(), { visibilityState: 'hidden' });
  const h = anslutet({ vackare: { natet, sidan } });
  natet.hand('online');
  assert.equal(h.kontakter.length, 1);
  h.sista().bryts(1006); sidan.hand('visibilitychange');
  assert.equal(h.kontakter.length, 1, 'en dold sida väntar');
  natet.hand('online');
  assert.deepEqual([h.kontakter.length, h.timrar.size], [2, 1], 'bara handslagets timer är kvar');
  for (let i = 0; i < 40 && h.status.at(-1)!.lage !== 'bruten'; i++) { h.sista().bryts(1006); h.ga(5_000); }
  assert.equal(h.status.at(-1)!.lage, 'bruten');
  const fore = h.kontakter.length;
  sidan.visibilityState = 'visible'; sidan.hand('visibilitychange');
  assert.equal(h.kontakter.length, fore + 1);
  h.sista().far(ram(2));
  assert.deepEqual(h.status.at(-1), { lage: 'ansluten' });
  h.anslutning.stoppa();
  assert.deepEqual([natet.lyssnare.size, sidan.lyssnare.size], [0, 0]);
});

test('1008 med varje skäl: en ny anslutning, och sedan slut med det första skälet', () => {
  for (const [skrivet, skal] of [['utloggad', 'utloggad'], ['spelet_stangt', 'spelet_stangt'], ['spelaren_stangd', 'spelaren_stangd'], ['nekad', 'nekad'], ['Transport closed', 'nekad'], ['toString', 'nekad'], ['', 'nekad']] as const) {
    for (const andra of [1008, 1006, 1013]) {
      const natet = new Lyssnat(), h = anslutet({ vackare: { natet } });
      h.sista().bryts(1008, skrivet);
      assert.equal(h.status.at(-1)!.lage, 'ansluter_igen');
      h.ga(250);
      assert.equal(h.kontakter.length, 2);
      h.sista().oppna(); h.sista().bryts(andra, 'spelet_stangt');
      assert.deepEqual(h.status.at(-1), { lage: 'slut', skal }, `${skrivet} och ${andra}`);
      h.ga(600_000);
      assert.deepEqual([h.kontakter.length, h.timrar.size, natet.lyssnare.size, h.anslutning.ateranslut()], [2, 0, 0, false]);
    }
  }
});

test('en förnyad inloggning: läget kommer, och ett senare 1008 får ett eget försök', () => {
  const h = anslutet();
  h.sista().bryts(1008, 'utloggad'); h.ga(250); h.sista().far(ram(2));
  h.sista().bryts(1006); h.ga(250); h.sista().far(ram(3));
  h.sista().bryts(1008, 'spelet_stangt'); h.ga(250);
  assert.deepEqual([h.kontakter.length, h.status.at(-1)!.lage], [4, 'ansluter_igen']);
  h.sista().bryts(1008, 'nekad');
  assert.deepEqual(h.status.at(-1), { lage: 'slut', skal: 'spelet_stangt' });
});
