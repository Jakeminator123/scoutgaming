// Tjänstens livslängd: starten, antagningen, läsportarna, hälsan och stängningen, med låtsade delar runt om.
// Talet efter "Gammalt" är raden i det gamla provet shared-room-service.mjs.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Bordskorning } from '@scout/grund-spelbord';
import type { Kedjerad, Skorad } from '@scout/grund-spelbord/portar';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordskanal } from '../kanal/bordskanal.ts';
import { type Kanaldelar, skapaKanaltjanst } from '../kanal/tjanst.ts';
import { speltyp } from '../spellista.ts';
import type { Speltyp } from '../typer.ts';
import { bindningen, bolaget, BORD, latsadKanal, SKO, sparradPool, spelaren, START, varv } from './hjalp.ts';

const ANNAT_BORD = 'b8a79685-7463-4251-90af-9e8d7c6b5a49';
const KOMMANDO = { op: 'refill', commandId: '00000000-0000-4000-9000-000000000001' };
const COMMIT = 'c'.repeat(40);
const KARNA = 'd'.repeat(64);
const { signal: ALDRIG_AVBRUTEN } = new AbortController();

type Falt = Record<string, unknown>;
type Korningsval = Parameters<Kanaldelar['skapaKorning']>[0];

type Ingrepp = {
  starta?: () => Promise<void>;
  stoppa?: () => Promise<void>;
  stangKanalen?: () => void;
  stangAnslutningen?: () => Promise<void>;
  provaBindning?: () => Promise<void>;
  lage?: () => Promise<void>;
  typ?: Partial<Speltyp>;
  delar?: Partial<Kanaldelar>;
};

/** Tjänsten med låtsad körning, kanal och anslutning. anrop är det som de fick, i ordning. */
function rigg(t: TestContext, val: Ingrepp = {}) {
  const anrop: unknown[][] = [];
  const logg: Falt[] = [];
  const pool = sparradPool();
  const kanal = latsadKanal({ pool });
  const halsa = { lage: 'stopped' as 'stopped' | 'running', failed: false, senasteFel: null as unknown, varvSedan: null as number | null };
  let korningsval: Korningsval | undefined;
  let kanalportar: Parameters<Kanaldelar['skapaBordskanal']>[0] | undefined;
  let anslutningsportar: Parameters<Kanaldelar['skapaAnslutning']>[0] | undefined;

  const korning = {
    async starta() {
      anrop.push(['korning.starta']);
      await val.starta?.();
      halsa.lage = 'running';
    },
    async stoppa() {
      anrop.push(['korning.stoppa']);
      await val.stoppa?.();
      halsa.lage = 'stopped';
    },
    halsa: () => halsa,
    vack: () => anrop.push(['korning.vack']),
    kommando: async ({ spelareId }: { spelareId: string }, kommando: { roomId: string }) => {
      anrop.push(['korning.kommando', spelareId, kommando.roomId]);
      return { result: null, replay: false, snapshot: null };
    },
    async lage(bordId: string, spelareId: string) {
      anrop.push(['lage', bordId, spelareId]);
      await val.lage?.();
      return { ratt: 'lage' };
    },
    presentation: async (bordId: string) => (anrop.push(['presentation', bordId]), { ratt: 'presentation' }),
    narvarande: async (bordId: string, spelareId: string) => void anrop.push(['narvarande', bordId, spelareId]),
  } as unknown as Bordskorning;
  const bordskanal: Bordskanal = {
    anslut: (_ws, { bordId }, id) => void anrop.push(['anslut', bordId, id]),
    sparat: (bordId) => void anrop.push(['sparat', bordId]),
    spelareAndrad: (spelare, { utom } = {}) => void anrop.push(['spelare', ...spelare, utom]),
    annatBordAndrat: (bordId) => void anrop.push(['annat bord', bordId]),
    observerat: ({ bordId, version, presentationVer }) => void anrop.push(['observerat', bordId, version, presentationVer]),
    harLyssnare: (bordId) => bordId === BORD,
    antal: 0,
    stang() {
      anrop.push(['bordskanal.stang']);
      val.stangKanalen?.();
    },
  };
  const tjanst = skapaKanaltjanst({
    kanal, pool, slump: deterministicRandom('tjänsten'), klocka: { nu: () => START }, commit: COMMIT, karnsumma: KARNA,
    logga: (rad) => void logg.push(rad),
    typ: {
      ...speltyp('blackjack'),
      synligtLage: ((ratt: unknown, bindning: unknown) => ({ ratt, bindning })) as unknown as Speltyp['synligtLage'],
      synligPresentation: ((ratt: unknown, bordId: unknown) => ({ ratt, bordId })) as unknown as Speltyp['synligPresentation'],
      synligtSvar: () => ({ result: { op: 'refill', version: 1 }, replay: false, snapshot: { presentationVer: 0 } }) as unknown as Kommandosvar,
      ...val.typ,
    },
  }, {
    skapaKorning: (given) => {
      korningsval = given;
      return korning;
    },
    skapaBordskanal: (portar) => {
      kanalportar = portar;
      return bordskanal;
    },
    skapaAnslutning: (portar) => {
      anslutningsportar = portar;
      return {
        uppgradera: (...arg) => void anrop.push(['uppgradera', ...arg]),
        async stang() {
          anrop.push(['anslutning.stang']);
          await val.stangAnslutningen?.();
        },
      };
    },
    provaBindning: async (db, aktor, bordId, slag) => {
      assert.equal(db, pool);
      anrop.push(['provaBindning', aktor.kontoId, bordId, slag]);
      await val.provaBindning?.();
      return bindningen({ bordId });
    },
    gallerFortfarande: async (db, bindning, slag) => {
      assert.equal(db, pool);
      anrop.push(['galler', bindning, slag]);
    },
    ...val.delar,
  });
  t.after(() => tjanst.stang().catch(() => {}));
  return {
    tjanst, kanal, pool, anrop, logg, halsa,
    korningsval: korningsval!, portar: kanalportar!, prova: anslutningsportar?.prova, koppla: anslutningsportar?.koppla,
    antal: (namn: string) => anrop.filter(([vad]) => vad === namn).length,
    kommando: () => tjanst.kommando(spelaren(), BORD, KOMMANDO, ALDRIG_AVBRUTEN),
    handslag: () => anslutningsportar!.prova(spelaren(), BORD, ALDRIG_AVBRUTEN),
  };
}

const STANGT = { kod: 'inte_igang' };
const AVBRUTET = { name: 'AbortError' };
/** Säger om löftet är klart, utan att vänta på det. */
function foljs(lofte: Promise<unknown>): { klart: boolean } {
  const svar = { klart: false };
  const klart = (): void => void (svar.klart = true);
  lofte.then(klart, klart);
  return svar;
}

// Starten ----------------------------------------------------------------------------------------------------------------------

// Gammalt 174. Valet av plånbok finns inte längre: det finns bara en.
test('att skapa tjänsten rör varken databasen eller nätet, och delarna får samma kanal och pool', async (t) => {
  const h = rigg(t);
  assert.deepEqual([h.anrop, h.pool.fragor], [[], []]);
  assert.equal(h.tjanst.kanal, h.kanal);
  assert.equal(h.korningsval.pool, h.pool);
  assert.deepEqual([h.korningsval.harLyssnare(BORD), h.korningsval.harLyssnare(ANNAT_BORD)], [true, false]);
  assert.deepEqual(h.tjanst.halsa(), { lever: true, klar: false, commit: COMMIT, coreSha: KARNA });

  // Och med de riktiga delarna.
  const pool = sparradPool();
  const riktig = skapaKanaltjanst({
    kanal: latsadKanal({ pool }), pool, typ: speltyp('blackjack'), slump: deterministicRandom('riktig'), klocka: { nu: () => START },
    logga: () => {}, commit: null, karnsumma: null,
  });
  assert.deepEqual(riktig.halsa(), { lever: true, klar: false, commit: null, coreSha: null });
  await riktig.stang();
  assert.deepEqual(pool.fragor, []);
});

// Gammalt 185.
test('antagningen är stängd tills starten är klar, och starten körs en gång', async (t) => {
  const startar = Promise.withResolvers<void>();
  const h = rigg(t, { starta: () => startar.promise });
  await assert.rejects(h.kommando(), STANGT);
  const forsta = h.tjanst.starta();
  assert.equal(h.tjanst.starta(), forsta);
  await assert.rejects(h.kommando(), STANGT);
  await assert.rejects(h.handslag(), STANGT);
  await assert.rejects(h.tjanst.skobevis(BORD, null), STANGT);
  assert.deepEqual([h.antal('provaBindning'), h.tjanst.halsa().klar], [0, false]);

  startar.resolve();
  await forsta;
  assert.equal(h.tjanst.halsa().klar, true);
  await h.tjanst.starta();
  assert.equal(h.antal('korning.starta'), 1);
  assert.equal((await h.handslag()).bordId, BORD);
  await h.kommando();
  assert.deepEqual(h.anrop.filter(([vad]) => vad === 'provaBindning'), Array(2).fill(['provaBindning', spelaren().kontoId, BORD, 'blackjack']));
  // Handslaget lämnas vidare orört, och den nya lyssnaren väcker klockan.
  const uppgradering = [{}, {}, Buffer.alloc(0), {}] as unknown as Parameters<typeof h.tjanst.uppgradera>;
  h.tjanst.uppgradera(...uppgradering);
  assert.deepEqual(h.anrop.at(-1), ['uppgradera', ...uppgradering]);
  h.koppla!({} as never, bindningen(), 'v1.a.b');
  assert.deepEqual(h.anrop.slice(-2), [['anslut', BORD, 'v1.a.b'], ['korning.vack']]);
});

// Gammalt 200.
test('en start som faller lämnar sitt fel, stänger allt och går inte att göra om', async (t) => {
  const fel = new Error('lösenordet till db.example.test');
  const h = rigg(t, { starta: () => Promise.reject(fel), stangAnslutningen: () => Promise.reject(new Error('stängningen föll också')) });
  await assert.rejects(h.tjanst.starta(), (kastat) => kastat === fel);
  assert.deepEqual(['korning.stoppa', 'bordskanal.stang', 'anslutning.stang'].map(h.antal), [1, 1, 1]);
  assert.deepEqual(h.tjanst.halsa(), { lever: false, klar: false, commit: COMMIT, coreSha: KARNA });
  await assert.rejects(h.kommando(), STANGT);
  await assert.rejects(h.tjanst.starta(), /startar bara en gång/);
  assert.equal(h.antal('korning.starta'), 1);
});

// Gammalt 213.
test('ett stopp medan schemat prövas väntar in prövningen, och klockan startar aldrig', async (t) => {
  const provning = Promise.withResolvers<void>();
  let timrar = 0;
  const { skapaBordskorning } = await import('@scout/grund-spelbord');
  const h = rigg(t, {
    delar: {
      skapaKorning: skapaBordskorning,
      korningsdelar: { provaSchema: () => provning.promise, setTimer: () => (timrar += 1), clearTimer: () => {} },
    },
  });
  const start = h.tjanst.starta();
  const fallen = assert.rejects(start, /stängdes under starten/);
  await varv();
  const stoppet = h.tjanst.stang();
  const klart = foljs(stoppet);
  assert.deepEqual([h.antal('bordskanal.stang'), h.tjanst.halsa().lever], [1, false]);
  await varv();
  assert.equal(klart.klart, false);
  provning.resolve();
  await Promise.all([fallen, stoppet]);
  assert.equal(timrar, 0);
  await assert.rejects(h.tjanst.starta(), /startar bara en gång/);
});

// Gammalt 223.
test('ett stopp under starten väntar in både starten och stoppet, och varje anrop får samma löfte', async (t) => {
  const startar = Promise.withResolvers<void>();
  const stoppar = Promise.withResolvers<void>();
  const h = rigg(t, { starta: () => startar.promise, stoppa: () => stoppar.promise });
  const fallen = assert.rejects(h.tjanst.starta(), /stängdes under starten/);
  await varv();
  const stoppet = h.tjanst.stang();
  assert.equal(h.tjanst.stang(), stoppet);
  const klart = foljs(stoppet);
  startar.resolve();
  await varv();
  assert.equal(klart.klart, false);
  await assert.rejects(h.handslag(), AVBRUTET);
  stoppar.resolve();
  await Promise.all([fallen, stoppet]);
  assert.equal(h.antal('korning.stoppa'), 1);
});

// Klockans händelser och läsportarna ----------------------------------------------------------------------------------------------

// Gammalt 234. Leveransen hör nu till körningen, och tjänsten hör den genom observationen.
test('bordet läses om när varvet har levererat, spelarnas andra bord direkt, och en ny version säger till lyssnarna vid andra bord', async (t) => {
  const h = rigg(t);
  const { vidCommit, vidObservation, vidFel } = h.korningsval as Required<Korningsval>;
  const [ett, tva] = [spelaren().kontoId, ANNAT_BORD];
  const sedd = { bordId: BORD, version: 7, presentationVer: 3, spelversion: 1 };
  vidObservation(sedd);
  assert.deepEqual(h.anrop, [], 'inget före starten');
  await h.tjanst.starta();
  h.anrop.length = 0;

  assert.equal(vidCommit({ bordId: BORD, spelare: [ett, tva] }), undefined, 'aldrig ett löfte');
  assert.deepEqual(h.anrop, [['spelare', ett, tva, BORD]]);
  assert.equal(vidObservation(sedd), undefined, 'aldrig ett löfte');
  // Versionen är ny för tjänsten. Vem som sparade den vet den inte: det kan vara en annan server.
  assert.deepEqual(h.anrop.slice(1), [['observerat', BORD, 7, 3], ['sparat', BORD], ['annat bord', BORD]]);
  vidObservation(sedd);
  assert.deepEqual(h.anrop.slice(4), [['observerat', BORD, 7, 3]], 'utan en egen händelse och utan en ny version räcker observationen');
  // Varje bord räknas för sig, och en ny version av presentationen ensam är inget nytt saldo.
  h.anrop.length = 0;
  vidObservation({ ...sedd, presentationVer: 4 });
  vidObservation({ ...sedd, bordId: ANNAT_BORD });
  vidObservation({ ...sedd, version: 8, presentationVer: 4 });
  assert.deepEqual(h.anrop, [
    ['observerat', BORD, 7, 4], ['observerat', ANNAT_BORD, 7, 3], ['annat bord', ANNAT_BORD], ['observerat', BORD, 8, 4], ['annat bord', BORD],
  ]);

  // Larmet bär felets kod, aldrig dess text.
  const databasfel = Object.assign(new Error(`saldot för ${ett}`), { code: '55P03' });
  assert.equal(vidFel({ kod: 'shared_table_room_contention', bordId: BORD, fel: databasfel }), undefined);
  vidFel({ kod: 'shared_table_system_failed', bordId: null, fel: new AggregateError([databasfel, new Error('två')]) });
  vidFel({ kod: 'shared_table_outbox_failed', bordId: BORD, fel: 'en text' });
  assert.deepEqual(h.logg, [
    { slag: 'korning_fel', kod: 'shared_table_room_contention', bordId: BORD, orsak: '55P03' },
    { slag: 'korning_fel', kod: 'shared_table_system_failed', bordId: null, orsak: '55P03' },
    { slag: 'korning_fel', kod: 'shared_table_outbox_failed', bordId: BORD, orsak: 'okant_fel' },
  ]);

  await h.tjanst.stang();
  h.anrop.length = 0;
  vidCommit({ bordId: BORD, spelare: [ett] });
  vidObservation(sedd);
  assert.deepEqual(h.anrop, [], 'inget efter stoppet');
});

// Gammalt 247.
test('läsportarna frågar för bindningens bord och spelare, och stoppet avbryter dem och väntar in databasen', async (t) => {
  const haller = Promise.withResolvers<void>();
  let hallen = false;
  const h = rigg(t, { lage: () => (hallen ? haller.promise : Promise.resolve()) });
  await h.tjanst.starta();
  h.anrop.length = 0;
  const bindning = bindningen();
  const { kontoId } = bindning.aktor;
  assert.deepEqual(await h.portar.las(bindning, ALDRIG_AVBRUTEN) as unknown, {
    lage: { ratt: { ratt: 'lage' }, bindning: { bordId: BORD, spelareId: kontoId } }, presentation: { ratt: { ratt: 'presentation' }, bordId: BORD },
  }, 'bara urvalen lämnar porten');
  await h.portar.galler(bindning, ALDRIG_AVBRUTEN);
  await h.portar.narvarande(bindning);
  assert.deepEqual(h.anrop, [['lage', BORD, kontoId], ['presentation', BORD], ['galler', bindning, 'blackjack'], ['narvarande', BORD, kontoId]]);
  // Saldot läses i lagret som körningen ger koordinatorn. Den låtsade körningen bygger ingen, och då finns inget att fråga.
  await assert.rejects(h.portar.saldo(bindning, ALDRIG_AVBRUTEN), STANGT);

  // Kanalens egen avbrytning.
  await assert.rejects(h.portar.galler(bindning, AbortSignal.abort()), AVBRUTET);
  assert.equal(h.antal('galler'), 1);

  hallen = true;
  const lasningen = assert.rejects(h.portar.las(bindning, ALDRIG_AVBRUTEN), AVBRUTET);
  await varv();
  const stoppet = h.tjanst.stang();
  const klart = foljs(stoppet);
  await varv();
  assert.equal(klart.klart, false, 'poolen får inte stängas under en läsning');
  const fore = h.anrop.length;
  await assert.rejects(h.portar.las(bindning, ALDRIG_AVBRUTEN), AVBRUTET);
  await assert.rejects(h.portar.narvarande(bindning), AVBRUTET);
  assert.equal(h.anrop.length, fore);
  haller.resolve();
  await Promise.all([lasningen, stoppet]);
});

// Gammalt 266.
test('stoppet avbryter ett handslag som prövas, och ett sent ja släpper inte in någon', async (t) => {
  const provning = Promise.withResolvers<void>();
  const h = rigg(t, { provaBindning: () => provning.promise });
  await h.tjanst.starta();
  const handslaget = assert.rejects(h.handslag(), AVBRUTET);
  await varv();
  const stoppet = h.tjanst.stang();
  const klart = foljs(stoppet);
  await varv();
  assert.equal(klart.klart, false);
  provning.resolve();
  await Promise.all([handslaget, stoppet]);
});

// Hälsan och stoppet ---------------------------------------------------------------------------------------------------------------

// Gammalt 321.
test('hälsan har fyra fält, och en klocka som har fallit stänger antagningen tills ett varv har lyckats', async (t) => {
  const h = rigg(t);
  await h.tjanst.starta();
  Object.assign(h.halsa, { failed: true, senasteFel: 'lösenordet', adress: 'db.example.test' });
  assert.deepEqual(h.tjanst.halsa(), { lever: true, klar: false, commit: COMMIT, coreSha: KARNA });
  await assert.rejects(h.kommando(), STANGT);
  await assert.rejects(h.handslag(), STANGT);
  assert.equal(h.antal('provaBindning'), 0);
  h.halsa.failed = false;
  assert.equal(h.tjanst.halsa().klar, true);
  await h.kommando();
});

test('ett varv som hänger stänger antagningen innan klockan har fallit, och den öppnas när varvet är klart', async (t) => {
  const h = rigg(t);
  await h.tjanst.starta();
  // Varvet väntar på ett svar från databasen. Det har varken lyckats eller fallit, och ingen loggrad är skriven.
  h.halsa.varvSedan = START - 9_999;
  assert.equal(h.tjanst.halsa().klar, true, 'ett varv får ta sin tid');
  await h.kommando();
  h.halsa.varvSedan = START - 10_000;
  assert.deepEqual(h.tjanst.halsa(), { lever: true, klar: false, commit: COMMIT, coreSha: KARNA });
  await assert.rejects(h.kommando(), STANGT);
  await assert.rejects(h.handslag(), STANGT);
  assert.deepEqual([h.antal('provaBindning'), h.antal('korning.kommando')], [1, 1], 'inget nytt nådde databasen');

  // Poolens svarMs bryter frågan, och varvet faller. Antagningen är stängd tills ett varv har lyckats.
  Object.assign(h.halsa, { varvSedan: null, failed: true });
  assert.equal(h.tjanst.halsa().klar, false);
  h.halsa.failed = false;
  assert.equal(h.tjanst.halsa().klar, true);
  await h.kommando();
});

// Gammalt 329.
test('ett fel i en del av stoppet hindrar inte de andra, och stoppet säger till', async (t) => {
  const fel = [new Error('kanalen'), new Error('nätet')];
  const stoppar = Promise.withResolvers<void>();
  const h = rigg(t, {
    stangKanalen: () => {
      throw fel[0];
    },
    stangAnslutningen: () => Promise.reject(fel[1]),
    stoppa: () => stoppar.promise,
  });
  await h.tjanst.starta();
  const stoppet = h.tjanst.stang();
  const klart = foljs(stoppet);
  const fallet = assert.rejects(stoppet, (kastat) => {
    assert.ok(kastat instanceof AggregateError);
    assert.deepEqual(kastat.errors, fel);
    return true;
  });
  await varv();
  assert.deepEqual([h.antal('korning.stoppa'), klart.klart], [1, false], 'klockan väntas in ändå');
  stoppar.resolve();
  await fallet;
  assert.deepEqual([h.tjanst.halsa().lever, h.tjanst.halsa().klar], [false, false]);
  await assert.rejects(h.kommando(), STANGT);
});

// Skobeviset -------------------------------------------------------------------------------------------------------------------------

test('skobeviset lämnar bara skornas rader och utfallet av prövningen, aldrig kedjan', async (t) => {
  const sko: Skorad = { shoeId: SKO, room: BORD, commitment: 'e'.repeat(64), openedAt: START, closedAt: START + 1, proof: null };
  const kedja = [{ room: ANNAT_BORD, payload: 'ett annat bords rad' }] as Kedjerad[];
  const fragat: unknown[] = [];
  const h = rigg(t, {
    typ: { provaSkobevis: ((underlag: { vald: unknown }, bordId: string) => ({ provad: underlag.vald, bordId })) as unknown as Speltyp['provaSkobevis'] },
    delar: {
      lasSkounderlag: async (_db, bordId, skoId) => {
        fragat.push([bordId, skoId]);
        return bordId === BORD ? { skor: [sko], vald: skoId ? sko : null, kedja, rader: 1 } : null;
      },
    },
  });
  await h.tjanst.starta();
  const skor = [{ skoId: SKO, commitment: 'e'.repeat(64), oppnad: START, stangd: START + 1 }];
  assert.deepEqual(await h.tjanst.skobevis(BORD, null), { skor, vald: null });
  assert.deepEqual(await h.tjanst.skobevis(BORD, SKO) as unknown, { skor, vald: { provad: sko, bordId: BORD } });
  assert.equal(await h.tjanst.skobevis(ANNAT_BORD, null), null);
  assert.deepEqual(fragat, [[BORD, undefined], [BORD, SKO], [ANNAT_BORD, undefined]]);
  await h.tjanst.stang();
  await assert.rejects(h.tjanst.skobevis(BORD, null), STANGT);
});

test('bolagets gräns prövas före läsningen: vid ett nej läses ingen sko, och svaret är detsamma som för ett okänt bord', async (t) => {
  const sko: Skorad = { shoeId: SKO, room: BORD, commitment: 'e'.repeat(64), openedAt: START, closedAt: null, proof: null };
  const gjort: unknown[] = [];
  let svaret: () => Promise<boolean> = async () => false;
  const h = rigg(t, {
    delar: {
      async arBolagetsBord(db, aktor, bordId) {
        assert.equal(db, h.pool);
        gjort.push(['gränsen', aktor, bordId]);
        return svaret();
      },
      async lasSkounderlag(_db, bordId, skoId) {
        gjort.push(['läsningen', bordId, skoId]);
        return bordId === BORD ? { skor: [sko], vald: null, kedja: [], rader: 0 } : null;
      },
    },
  });
  await assert.rejects(h.tjanst.bolagsbevis(bolaget(), BORD, null), STANGT);
  await h.tjanst.starta();
  for (const skoId of [null, SKO]) assert.equal(await h.tjanst.bolagsbevis(bolaget(), BORD, skoId), null);
  const fel = new Error('databasen');
  svaret = () => Promise.reject(fel);
  await assert.rejects(h.tjanst.bolagsbevis(bolaget(), BORD, null), (kastat) => kastat === fel);
  assert.deepEqual(gjort, Array(3).fill(['gränsen', bolaget(), BORD]), 'ett nej eller ett fel läste skorna');

  gjort.length = 0;
  svaret = async () => true;
  assert.deepEqual(await h.tjanst.bolagsbevis(bolaget(), BORD, null), await h.tjanst.skobevis(BORD, null));
  assert.equal(await h.tjanst.bolagsbevis(bolaget(), ANNAT_BORD, SKO), null);
  assert.deepEqual(gjort, [
    ['gränsen', bolaget(), BORD], ['läsningen', BORD, undefined], ['läsningen', BORD, undefined], ['gränsen', bolaget(), ANNAT_BORD], ['läsningen', ANNAT_BORD, SKO],
  ]);

  // Stoppet väntar in prövningen, och ett sent ja läser ingen sko.
  gjort.length = 0;
  const provning = Promise.withResolvers<boolean>();
  svaret = () => provning.promise;
  const sent = assert.rejects(h.tjanst.bolagsbevis(bolaget(), BORD, null), STANGT);
  const stoppet = h.tjanst.stang();
  const klart = foljs(stoppet);
  await varv();
  assert.equal(klart.klart, false, 'poolen får inte stängas under prövningen');
  provning.resolve(true);
  await Promise.all([sent, stoppet]);
  await assert.rejects(h.tjanst.bolagsbevis(bolaget(), BORD, null), STANGT);
  assert.deepEqual(gjort, [['gränsen', bolaget(), BORD]]);
});

test('ett skobevis läses åt gången, för chefen och bolagen tillsammans, och en full kö är 503 utan läsning', async (t) => {
  const gjort: string[] = [];
  let oppna = 0;
  let flest = 0;
  let slapp = Promise.withResolvers<void>();
  // Före riggens egen krok: faller provet väntar stoppet annars på en läsning som aldrig blir klar.
  t.after(() => slapp.resolve());
  const h = rigg(t, {
    delar: {
      arBolagetsBord: async (_db, _aktor, bordId) => bordId === BORD,
      async lasSkounderlag(_db, bordId, skoId) {
        gjort.push(skoId ?? 'listan');
        flest = Math.max(flest, (oppna += 1));
        await slapp.promise.finally(() => void (oppna -= 1));
        return { skor: [], vald: null, kedja: [], rader: 0 };
      },
    },
  });
  await h.tjanst.starta();
  const chefens = () => h.tjanst.skobevis(BORD, null);
  const bolagets = () => h.tjanst.bolagsbevis(bolaget(), BORD, SKO);
  const FULLT = { kod: 'bordet_otillgangligt', status: 503 };

  // En läser och åtta väntar. Den tionde nekas, vem den än är. Ett annat bolags bord får sitt nej utan en plats.
  const inne = Array.from({ length: 9 }, (_, nr) => (nr % 2 === 0 ? chefens() : bolagets()));
  await varv();
  assert.deepEqual(gjort, ['listan'], 'två läste samtidigt');
  const nej = [chefens(), bolagets()].map((ett) => assert.rejects(ett, FULLT));
  const svarade = nej.map((ett) => foljs(ett));
  await varv();
  assert.deepEqual(svarade, [{ klart: true }, { klart: true }], 'en full kö svarar genast');
  await Promise.all(nej);
  assert.equal(await h.tjanst.bolagsbevis(bolaget(), ANNAT_BORD, null), null);
  await h.kommando();
  assert.equal(gjort.length, 1);

  // Ett fel stoppar bara sin egen läsning. Resten får sin tur, och kön är tom igen.
  const fel = new Error('databasen');
  const fallen = assert.rejects(inne[0]!, (kastat) => kastat === fel);
  slapp.reject(fel);
  slapp = Promise.withResolvers<void>();
  slapp.resolve();
  await fallen;
  await Promise.all(inne.slice(1));
  await chefens();
  assert.deepEqual([gjort.length, flest], [10, 1]);

  // Stoppet väntar in den som läser. De som väntar på sin tur läser aldrig.
  slapp = Promise.withResolvers<void>();
  const [laser, ...vantar] = [chefens(), bolagets(), chefens()];
  await varv();
  const stoppet = h.tjanst.stang();
  const klart = foljs(stoppet);
  const nekade = Promise.all(vantar.map((ett) => assert.rejects(ett, STANGT)));
  await varv();
  assert.equal(klart.klart, false, 'poolen får inte stängas under läsningen');
  slapp.resolve();
  await Promise.all([laser, nekade, stoppet]);
  assert.deepEqual([gjort.length, flest], [11, 1]);
});

test('speltypen slås upp på sitt slag, och ett okänt slag kastar', () => {
  assert.equal(speltyp('blackjack').slag, 'blackjack');
  for (const slag of ['roulette', '', 'constructor']) assert.throws(() => speltyp(slag), /Okänd speltyp/);
});
