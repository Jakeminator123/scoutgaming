// Kommandona genom tjänsten: den riktiga körningen, koordinatorn och bordskanalen mot minneslagret. Bara databasen, sessionen
// och nätet är låtsade, och klockan går när provet säger det. Pengarna mot PostgreSQL provas i kommando-databas.test.ts.
// Talet efter "Gammalt" är raden i det gamla provet shared-room-command-service.mjs.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import type { SpelarAktor } from '@scout/grund-konton/kanal';
import type { Behorighetsfraga, Bordslager, Kommandoenhet, Koordinator, Lasplan } from '@scout/grund-spelbord/portar';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage, Valor } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import { provversion, skapaMinneslager } from '@scout/prov-fixtur/bordslager';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { type Bordskanal, skapaBordskanal } from '../kanal/bordskanal.ts';
import { behorig, type Kommandobevis, TilltradeFel } from '../kanal/tilltrade.ts';
import { type Kanaldelar, skapaKanaltjanst } from '../kanal/tjanst.ts';
import { skapaLogg } from '../logg.ts';
import { speltyp } from '../spellista.ts';
import type { Bindning, Speltyp } from '../typer.ts';
import { bindningen, kommandoId, LatsadAnslutning, PUBLIK, sparradPool, spelaren, START, tills, varv } from './hjalp.ts';

const { oppet: A, pausat: B } = ID.bord;
const { a1: ETT, a2: TVA } = ID.spelare;
/** Startkrediten i minneslagret. */
const SALDO = 100_000;
const ANSLUTNING = 'v1.11111111-1111-4111-8111-111111111111.22222222-2222-4222-9222-222222222222';

type Falt = Record<string, unknown>;
type Vid = { bordId?: string; commandId?: string };
type Ram = { roomId: string; snapshot: Bordslage; presentation: Presentation | null };

/** Bara utkorgens mottagare frågar poolen när bordet ligger i minnet. */
function mottagarpool(): Databaspool {
  const rader = new Map<unknown, Falt>();
  const query = async (sql: string, varden: readonly unknown[] = []) => {
    const [id, ver, fingerprint, body] = varden;
    if (sql.includes('INTO play.presentation_receiver')) rader.set(id, { ver, fingerprint, body });
    const rad = sql.startsWith('SELECT') && sql.includes('play.presentation_receiver') ? rader.get(id) : undefined;
    return { rows: rad ? [rad] : [], rowCount: null, command: sql };
  };
  return { query, connect: async () => ({ query, release: () => {} }), end: async () => {} } as unknown as Databaspool;
}

type Ingrepp = {
  typ?: Partial<Speltyp>;
  delar?: Partial<Kanaldelar>;
  pool?: Databaspool;
  /** En annan tjänsts lager, för två servrar mot samma lagring. Behörigheten är då den första tjänstens. */
  minne?: ReturnType<typeof skapaMinneslager>;
  /** Körs under lås, efter behörigheten. */
  iPrövningen?: (fraga: Behorighetsfraga) => Promise<void>;
  /** Körs under lås, när kommandot är gjort men inte sparat. */
  foreCommit?: () => Promise<void>;
  /** Körs före klockans egen enhet. */
  iKlockan?: (plan: Lasplan) => void;
  kanal?: (riktig: Bordskanal) => Partial<Bordskanal>;
  logga?: () => void;
};

async function bordet(t: TestContext, val: Ingrepp = {}) {
  const spar: string[] = [];
  const notiser: unknown[][] = [];
  const logg: Falt[] = [];
  const bevisen: Kommandobevis[] = [];
  /** Spelare och bord som inte längre släpps in, som "spelare:bord". */
  const nekade = new Map<string, TilltradeFel>();
  const klocka = { tid: START };

  // Lagret. Behörigheten är den som tilltrade.ts skriver i beviset, utan databasen.
  const minnet = val.minne ?? skapaMinneslager({
    bord: [A, B].map((id) => ({ id, versioner: [provversion()] })),
    behorig: async (fraga) => {
      const bevis = fraga.authority as Kommandobevis;
      spar.push('behörighet');
      bevisen.push(bevis);
      bevis.lasta = fraga.lockedPlayers;
      bevis.nekad = nekade.get(`${fraga.spelareId}:${fraga.bordId}`) ?? null;
      await val.iPrövningen?.(fraga);
      return bevis.nekad === null;
    },
  });
  const lager: Bordslager = {
    ...minnet,
    runLocked: (async (plan: Lasplan, slag: 'kommando' | 'klocka', gor: (enhet: Kommandoenhet) => Promise<unknown>) => {
      if (slag === 'klocka') {
        val.iKlockan?.(plan);
        return minnet.runLocked(plan, slag, gor as never);
      }
      spar.push('lås');
      const svar = await minnet.runLocked(plan, slag, async (enhet) => {
        const receipts = {
          ...enhet.receipts,
          get: (nyckel: Parameters<Kommandoenhet['receipts']['get']>[0]) => {
            spar.push('kvitto');
            return enhet.receipts.get(nyckel);
          },
        };
        const gjort = await gor({ ...enhet, receipts });
        await val.foreCommit?.();
        return gjort;
      });
      spar.push('commit');
      return svar;
    }) as Bordslager['runLocked'],
  };

  // Körningens timer. Varvet går när provet säger det.
  let timer: { gor: () => void; ms: number } | null = null;
  const timrar: number[] = [];
  const skapaKoordinator = val.typ?.skapaKoordinator ?? speltyp('blackjack').skapaKoordinator;
  let koordinator: Koordinator | undefined;
  const typ: Speltyp = {
    ...speltyp('blackjack'),
    synligtSvar: (...arg) => {
      spar.push('urval');
      return speltyp('blackjack').synligtSvar(...arg);
    },
    ...val.typ,
    skapaKoordinator: (beroenden) => (koordinator = skapaKoordinator(beroenden)),
  };
  let port: Parameters<Kanaldelar['skapaAnslutning']>[0] | undefined;
  const pool = val.pool ?? mottagarpool();
  const provad = (aktor: SpelarAktor, bordId: string): Bindning => {
    const nej = nekade.get(`${aktor.kontoId}:${bordId}`);
    if (nej) throw nej;
    return bindningen({ aktor, bordId });
  };
  const tjanst = skapaKanaltjanst({
    kanal: { pool, ursprung: PUBLIK }, pool, typ, slump: deterministicRandom('kommandotjänsten'), klocka: { nu: () => klocka.tid },
    commit: null, karnsumma: null,
    logga: (rad) => {
      val.logga?.();
      logg.push(rad);
    },
  }, {
    provaBindning: async (_db, aktor, bordId) => {
      spar.push('bindning');
      return provad(aktor as SpelarAktor, bordId);
    },
    gallerFortfarande: async (_db, { aktor, bordId }) => void provad(aktor, bordId),
    skapaAnslutning: (portar) => {
      port = portar;
      return { uppgradera: () => assert.fail('uppgraderingen provas i anslutning.test.ts'), stang: async () => {} };
    },
    skapaBordskanal: (...arg) => {
      const riktig = skapaBordskanal(...arg);
      const ut: Bordskanal = {
        ...riktig,
        get antal() {
          return riktig.antal;
        },
        ...val.kanal?.(riktig),
      };
      return {
        ...ut,
        sparat: (bordId, mer) => {
          notiser.push(['sparat', bordId]);
          spar.push('notis');
          ut.sparat(bordId, mer);
        },
        spelareAndrad: (spelare, mer) => {
          notiser.push(['spelare', ...spelare, mer?.utom]);
          ut.spelareAndrad(spelare, mer);
        },
      };
    },
    korningsdelar: {
      store: lager, provaSchema: async () => {},
      setTimer: (gor, ms) => {
        timer = { gor, ms };
        timrar.push(ms);
        return timer;
      },
      clearTimer: () => {
        timer = null;
      },
    },
    ...val.delar,
  });
  t.after(() => tjanst.stang());

  /** Ett helt varv av klockan. Faller om varvet aldrig blir klart. */
  async function varvet(): Promise<void> {
    await tills(() => timer !== null, 'klockans nästa varv');
    const { gor } = timer!;
    timer = null;
    gor();
    await tills(() => timer !== null, 'varvets slut');
    await varv();
  }
  await tjanst.starta();
  await varvet();

  let nummer = 0;
  const lagesvy = async (vem: string, bordId = A): Promise<Bordslage> => (await koordinator!.snapshot(bordId, vem)) as Bordslage;
  const skicka = (vem: string, op: string, falt: Falt = {}, { bordId = A, commandId = kommandoId(++nummer) }: Vid = {}): Promise<Kommandosvar> =>
    tjanst.kommando(spelaren({ kontoId: vem }), bordId, { op, commandId, ...falt }, new AbortController().signal);
  async function satt(vem: string, plats: number, bordId = A): Promise<Kommandosvar> {
    const { seatGen, me } = await lagesvy(vem, bordId);
    return skicka(vem, 'join', { memberGen: me.memberGen, seats: [plats], seatGens: { [plats]: seatGen[plats] } }, { bordId });
  }
  async function satsa(vem: string, plats: number, chip = 10_000, bordId = A): Promise<Kommandosvar> {
    const { windowId } = await lagesvy(vem, bordId);
    return skicka(vem, 'bet', { windowId, seat: plats, field: 'main', chip }, { bordId });
  }
  /** Webbläsarens förbindelse, från det att handslaget är godkänt. */
  async function anslut(vem: string, bordId = A): Promise<LatsadAnslutning & { readonly sista: Ram | undefined }> {
    const ws = Object.defineProperty(new LatsadAnslutning(), 'sista', {
      get(this: LatsadAnslutning) {
        return this.ramar.at(-1);
      },
    }) as LatsadAnslutning & { readonly sista: Ram | undefined };
    const bindning = await port!.prova(spelaren({ kontoId: vem }), bordId, new AbortController().signal);
    port!.koppla(ws.ws, bindning, ANSLUTNING);
    await varv();
    return ws;
  }
  /** Ställer klockan på det som väntar och låter varven gå, tills rundan är avräknad. */
  async function tillsAvraknad(bordId: string, vem: string): Promise<Bordslage> {
    for (let nr = 0; nr < 40; nr++) {
      const nu = await lagesvy(vem, bordId);
      if (nu.phase === 'settled') return nu;
      const nasta = [nu.deadline, nu.actionDeadline, nu.plan?.endAt].filter((vid): vid is number => typeof vid === 'number' && vid > klocka.tid);
      if (nasta.length > 0) klocka.tid = Math.min(...nasta);
      await varvet();
    }
    throw new Error('Rundan blev aldrig avräknad.');
  }
  /** Lägger korten överst i skon, i den ordning de dras. */
  function laggSko(valorer: readonly Valor[], bordId = A): void {
    minnet.provkontroll.mutateRoom(bordId, (rad) => {
      const { cards } = (rad as { game: { shoe: { cards: unknown[] } } }).game.shoe;
      const kort = valorer.map((r, nr) => ({ r, s: ['♠', '♦', '♥', '♣'][nr % 4], serial: 900 + nr }));
      cards.splice(-kort.length, kort.length, ...kort.reverse());
    });
  }
  return {
    tjanst, minne: minnet, kontroll: minnet.provkontroll, spar, notiser, logg, bevisen, nekade, klocka, timrar, varvet, skicka, satt, satsa, anslut, lagesvy,
    tillsAvraknad, laggSko,
    /** Glömmer det som provet ordnade. */
    borja(): void {
      for (const lista of [spar, notiser, logg, bevisen, timrar]) lista.length = 0;
    },
  };
}

/** En tjänst med förvalen, utom det som provet byter. */
const utanRigg = (pool: Databaspool, delar: Partial<Kanaldelar>) =>
  skapaKanaltjanst({
    kanal: { pool, ursprung: PUBLIK }, pool, typ: speltyp('blackjack'), slump: deterministicRandom('utan rigg'), klocka: { nu: () => START },
    logga: () => {}, commit: null, karnsumma: null,
  }, delar);

/** Ett nej med just den koden, från tjänsten eller från bordet. */
const nekas = (lofte: Promise<unknown>, kod: string): Promise<void> =>
  assert.rejects(lofte, (fel: Error & { kod?: unknown; code?: unknown }) => {
    assert.equal(fel.kod ?? fel.code, kod, fel.stack);
    return true;
  });
/** Raderna som processens logg skriver dem. Ett fält med fel typ hade fallit bort utan att någon märkte det. */
function genomLoggen(rader: readonly Falt[]): unknown[] {
  const ut: unknown[] = [];
  const logga = skapaLogg({ skriv: (rad) => ut.push(JSON.parse(rad)), nu: () => START });
  for (const rad of rader) logga(rad as Parameters<typeof logga>[0]);
  return ut;
}
const saldot = (ws: { sista: Ram | undefined }): number | undefined => ws.sista?.snapshot.me.available;

// Ordningen ------------------------------------------------------------------------------------------------------------------

// Gammalt 80. Urvalet gjordes förut före commit. Nu görs det efter.
test('behörigheten prövas under låsen och före kvittot, och urvalet och notiserna kommer först efter commit', async (t) => {
  const h = await bordet(t);
  await h.satt(ETT, 3);
  h.borja();
  const svar = await h.skicka(ETT, 'refill');
  assert.deepEqual(h.spar, ['bindning', 'lås', 'behörighet', 'kvitto', 'commit', 'urval', 'notis']);
  assert.deepEqual(svar.result, { op: 'refill', version: svar.snapshot.version });
  assert.deepEqual([svar.replay, svar.snapshot.me.id, svar.snapshot.me.available], [false, ETT, 2 * SALDO]);
  assert.deepEqual(h.notiser, [['sparat', A], ['spelare', ETT, A]]);
  // Beviset bärs av tjänsten, med den bindning som prövades.
  assert.deepEqual(h.bevisen.map(({ bindning, slag }) => [bindning.aktor.kontoId, bindning.bordId, slag]), [[ETT, A, 'blackjack']]);
});

// Gammalt 91.
test('notisen gäller alla spelare som kommandot låste och väntar på COMMIT. Ett fel och ett omförsök säger inget', async (t) => {
  const ingrepp: Ingrepp = {};
  const h = await bordet(t, ingrepp);
  await h.satt(ETT, 3);
  await h.satt(TVA, 4);
  const { snapshot: { windowId } } = await h.satsa(ETT, 3);
  await h.satsa(TVA, 4);
  h.borja();

  const inne = Promise.withResolvers<void>();
  const slapp = Promise.withResolvers<void>();
  ingrepp.foreCommit = () => {
    inne.resolve();
    return slapp.promise;
  };
  const vantar = h.skicka(ETT, 'ready', { windowId }, { commandId: kommandoId(500) });
  await inne.promise;
  await varv();
  assert.deepEqual(h.notiser, []);
  slapp.resolve();
  await vantar;
  const alla = [['sparat', A], ['spelare', ETT, TVA, A]];
  assert.deepEqual(h.notiser, alla);

  const kvitton = h.kontroll.receipts().length;
  ingrepp.foreCommit = () => Promise.reject(new Error('COMMIT föll'));
  await assert.rejects(h.skicka(ETT, 'refill'), /COMMIT föll/);
  assert.equal(h.kontroll.receipts().length, kvitton);
  ingrepp.foreCommit = undefined;
  assert.equal((await h.skicka(ETT, 'ready', { windowId }, { commandId: kommandoId(500) })).replay, true);
  assert.deepEqual(h.notiser, alla, 'inget nytt efter felet och omförsöket');
});

// Gammalt 102.
test('en sparad väntan säger inget till någon, för den syns inte i något läge', async (t) => {
  const h = await bordet(t);
  await h.satt(ETT, 3);
  h.borja();
  const svar = await h.skicka(TVA, 'wait');
  assert.deepEqual([svar.result.op, svar.replay], ['wait', false]);
  assert.ok(h.spar.includes('commit'));
  assert.deepEqual(h.notiser, []);
  await h.skicka(ETT, 'refill');
  assert.deepEqual(h.notiser[0], ['sparat', A], 'varje annan ändring säger till');
});

// Gammalt 110. Lagret självt nekar, så här är det det riktiga.
test('ett kommando i en yttre transaktion nekas: ett svar därifrån hade varit ett löfte om något som inte är sparat', async (t) => {
  const satser: string[] = [];
  const query = async (sql: string) => {
    satser.push(sql.split(';')[0]!);
    return { rows: [], rowCount: 0, command: sql };
  };
  const pool = { query, connect: async () => ({ query, release: () => {} }), end: async () => {} } as unknown as Databaspool;
  const tjanst = utanRigg(pool, {
    provaBindning: async (_db, aktor, bordId) => bindningen({ aktor: aktor as SpelarAktor, bordId }),
    korningsdelar: { provaSchema: async () => {}, setTimer: () => ({}), clearTimer: () => {} },
  });
  t.after(() => tjanst.stang());
  await tjanst.starta();
  const kommando = () => tjanst.kommando(spelaren(), A, { op: 'refill', commandId: kommandoId(1) }, new AbortController().signal);
  // Med och utan det globala låset, som steg 8 tar bort.
  for (const [val, skal] of [[{ globalaLas: ['spel'] }, /yttre transaktion/], [{}, /laseskalering/]] as const) {
    satser.length = 0;
    await assert.rejects(transaktion(pool, kommando, val), skal);
    assert.deepEqual(satser.filter((sats) => /^(?:BEGIN|COMMIT|ROLLBACK)/.test(sats)), ['BEGIN', 'ROLLBACK']);
    assert.ok(!satser.some((sats) => /INSERT|UPDATE/.test(sats)));
  }
});

// Behörigheten ----------------------------------------------------------------------------------------------------------------

// Gammalt 116.
test('ett påhittat bevis ger aldrig ett ja, och kroppen kan inte bära ett', async (t) => {
  let given: typeof behorig | undefined;
  const pool = sparradPool();
  utanRigg(pool, {
    skapaKorning: (val) => {
      given = val.behorig;
      return {} as never;
    },
  });
  assert.equal(given, behorig, 'körningen får tillträdets egen prövning');
  const fraga: Behorighetsfraga = { spelareId: ETT, bordId: A, commandId: kommandoId(1), authority: {}, lockedPlayers: [ETT] };
  const tx = { lage: 'skriv', query: pool.query } as Tx;
  await assert.rejects(given(tx, fraga));
  const annans: Kommandobevis = {
    bindning: bindningen({ aktor: spelaren({ kontoId: TVA }), bordId: A }), slag: 'blackjack', avbryt: new AbortController().signal,
    lasta: [], nekad: null,
  };
  assert.equal(await given(tx, { ...fraga, authority: annans }), false);
  assert.deepEqual(pool.fragor, []);

  const riktig = await bordet(t);
  riktig.borja();
  await nekas(riktig.skicka(ETT, 'refill', { authority: annans }), 'kommando_ogiltigt');
  assert.deepEqual(riktig.spar, []);
});

// Gammalt 123.
test('ett återkallat tillträde nekar också ett omförsök, före kvittot och utan att något ändras', async (t) => {
  const ingrepp: Ingrepp = {};
  const h = await bordet(t, ingrepp);
  await h.satt(ETT, 3);
  await h.skicka(ETT, 'refill', {}, { commandId: kommandoId(500) });
  const kvitton = h.kontroll.receipts();
  h.borja();
  // Återkallas efter den första prövningen, så att det är den under lås som nekar.
  ingrepp.iPrövningen = async ({ authority }) => {
    (authority as Kommandobevis).nekad = new TilltradeFel('utloggad');
  };
  for (const commandId of [kommandoId(500), kommandoId(501)]) {
    h.spar.length = 0;
    await nekas(h.skicka(ETT, 'refill', {}, { commandId }), 'utloggad');
    assert.deepEqual(h.spar, ['bindning', 'lås', 'behörighet'], 'varken kvittot eller en commit');
  }
  assert.deepEqual(h.kontroll.receipts(), kvitton);
  assert.equal(h.kontroll.balance(ETT), 2 * SALDO);
  assert.deepEqual([h.notiser, h.logg], [[], []]);
});

// Gammalt 130. Förut rullades kommandot tillbaka. Nu står det kvar, och ingen får se den andra spelarens läge.
test('ett läge som hör till en annan spelare lämnas aldrig ut, men kommandot är sparat och omförsöket ger svaret', async (t) => {
  let fel = false;
  const { skapaKoordinator } = speltyp('blackjack');
  const h = await bordet(t, {
    typ: {
      skapaKoordinator(beroenden) {
        const riktig = skapaKoordinator(beroenden);
        return {
          ...riktig,
          async command(...arg) {
            const svar = await riktig.command(...arg);
            return fel ? { ...svar, snapshot: await riktig.snapshot(A, TVA) } : svar;
          },
        };
      },
    },
  });
  await h.satt(ETT, 3);
  h.borja();
  fel = true;
  await nekas(h.skicka(ETT, 'refill', {}, { commandId: kommandoId(500) }), 'bordet_otillgangligt');
  assert.equal(h.kontroll.balance(ETT), 2 * SALDO, 'kommandot står kvar');
  assert.deepEqual(h.notiser, [['sparat', A], ['spelare', ETT, A]], 'de andra får ändå veta det');
  assert.deepEqual(h.logg, [{ slag: 'kommando_fel', op: 'refill', kod: 'lage_ogiltigt', status: 503, efterCommit: true }]);
  assert.deepEqual(genomLoggen(h.logg), h.logg);
  fel = false;
  const igen = await h.skicka(ETT, 'refill', {}, { commandId: kommandoId(500) });
  assert.deepEqual([igen.replay, igen.snapshot.me.id, igen.snapshot.me.available], [true, ETT, 2 * SALDO]);
});

// Gammalt 137.
test('okända fält och ett annat bord i kroppen nekas före varje prövning', async (t) => {
  const h = await bordet(t);
  h.borja();
  for (const falt of [{ actorId: TVA }, { spelareId: TVA }, { roomId: B }, { roomId: A }]) {
    await nekas(h.skicka(ETT, 'refill', falt), 'kommando_ogiltigt');
  }
  assert.deepEqual([h.spar, h.kontroll.receipts(), h.logg], [[], [], []]);
});

// Gammalt 144. Förut avbröts kommandot. Nu går det klart, för spelaren har redan tryckt.
test('stoppet tar inte emot något nytt men väntar in ett påbörjat kommando, som går klart och får sitt svar', async (t) => {
  const inne = Promise.withResolvers<void>();
  const slapp = Promise.withResolvers<void>();
  const ingrepp: Ingrepp = {};
  const h = await bordet(t, ingrepp);
  await h.satt(ETT, 3);
  ingrepp.iPrövningen = () => {
    inne.resolve();
    return slapp.promise;
  };
  const vantar = h.skicka(ETT, 'refill', {}, { commandId: kommandoId(500) });
  await inne.promise;
  let stoppad = false;
  const stoppet = h.tjanst.stang().then(() => {
    stoppad = true;
  });
  await nekas(h.skicka(TVA, 'refill'), 'inte_igang');
  await varv();
  assert.equal(stoppad, false);
  slapp.resolve();
  assert.deepEqual([(await vantar).replay, h.kontroll.balance(ETT)], [false, 2 * SALDO]);
  await stoppet;
  assert.equal(h.kontroll.receipts().filter(({ commandId }) => commandId === kommandoId(500)).length, 1);
});

// Presentationen och pausen ----------------------------------------------------------------------------------------------------

// Gammalt 157.
test('ett kommando med en ny presentation väntar på leveransen, i stället för att skicka ett läge som inte passar ihop', async (t) => {
  const vantade: unknown[] = [];
  const h = await bordet(t, {
    kanal: (riktig) => ({
      sparat: (bordId, mer) => {
        vantade.push(mer?.presentationVer);
        riktig.sparat(bordId, mer);
      },
    }),
  });
  const { snapshot: { windowId } } = await h.satt(ETT, 3);
  await h.satsa(ETT, 3);
  await h.varvet();
  const ws = await h.anslut(ETT);
  const fore = ws.ramar.length;
  const svar = await h.skicka(ETT, 'ready', { windowId });
  await varv();
  assert.ok(svar.snapshot.presentationVer > ws.sista!.snapshot.presentationVer);
  assert.equal(vantade.at(-1), svar.snapshot.presentationVer, 'kanalen får veta vilken presentation den väntar på');
  assert.equal(ws.ramar.length, fore, 'inget skickas före leveransen');
  await h.varvet();
  assert.equal(ws.sista!.snapshot.presentationVer, svar.snapshot.presentationVer);
  for (const ram of ws.ramar as Ram[]) assert.equal(ram.presentation?.ver ?? 0, ram.snapshot.presentationVer);
});

// Gammalt 164. Förut var läget null. Bordets rad finns alltid nu.
test('en paus före den första platsen sparas, och läget säger att bordet inte är öppnat', async (t) => {
  const h = await bordet(t);
  const { result, snapshot } = await h.skicka(ETT, 'pause');
  assert.equal(result.op, 'pause');
  assert.deepEqual([snapshot.unopened, snapshot.me.id], [true, ETT]);
  assert.ok(snapshot.me.pausedUntil! > START);
  assert.equal(h.kontroll.receipts().length, 1);
});

// Gammalt 171.
test('en paus säger till vid alla spelarens bord, efter commit, och svaret nämner inte vilka de är', async (t) => {
  const h = await bordet(t);
  await h.satt(ETT, 3);
  await h.satt(ETT, 5, B);
  h.borja();
  const svar = await h.skicka(ETT, 'pause', {}, { commandId: kommandoId(500) });
  assert.deepEqual(h.notiser, [['sparat', A], ['spelare', ETT, A], ['sparat', B]]);
  assert.ok(h.spar.indexOf('commit') < h.spar.indexOf('notis'));
  assert.deepEqual(Object.keys(svar.result).sort(), ['op', 'pausedUntil']);
  assert.equal((await h.skicka(ETT, 'pause', {}, { commandId: kommandoId(500) })).replay, true);
  assert.equal(h.notiser.length, 3);
});

// Gammalt 249.
test('ett kommando väcker klockan direkt, loggens rad nämner ingen spelare, och en trasig logg ändrar inget', async (t) => {
  const h = await bordet(t);
  const { snapshot: { windowId } } = await h.satt(ETT, 3);
  await h.satsa(ETT, 3);
  await h.varvet();
  h.borja();
  await h.skicka(ETT, 'ready', { windowId }, { commandId: kommandoId(500) });
  assert.deepEqual(h.timrar, [0], 'leveransen går nu och inte vid nästa varv');
  await h.varvet();
  h.timrar.length = 0;
  await h.skicka(ETT, 'ready', { windowId }, { commandId: kommandoId(500) });
  assert.deepEqual(h.timrar, [], 'ett omförsök väcker ingen');
  assert.deepEqual(h.logg.map(({ slag, op, omforsok }) => [slag, op, omforsok]), [['kommando', 'ready', false], ['kommando', 'ready', true]]);
  assert.deepEqual(genomLoggen(h.logg), h.logg);
  for (const rad of h.logg) {
    assert.deepEqual(Object.keys(rad), ['slag', 'op', 'provaMs', 'transaktionMs', 'omforsok']);
    assert.ok((rad['provaMs'] as number) >= 0 && (rad['transaktionMs'] as number) >= 0);
  }

  const trasig = await bordet(t, {
    logga: () => {
      throw new Error('loggen är full');
    },
  });
  assert.equal((await trasig.satt(ETT, 3)).replay, false);
});

// Saldot vid spelarens andra bord --------------------------------------------------------------------------------------------------

// Gammalt 262.
test('en insats och en påfyllning vid ett bord syns för samma spelare vid ett annat bord, och bara för den', async (t) => {
  const h = await bordet(t);
  await h.satt(ETT, 0);
  const [vidA, vidB, annan] = [await h.anslut(ETT), await h.anslut(ETT, B), await h.anslut(TVA, B)];
  assert.deepEqual([vidB.sista!.snapshot.unopened, vidB.sista!.snapshot.me.active, annan.ramar.length], [true, false, 1]);
  await h.satsa(ETT, 0, 2_500);
  await varv();
  assert.deepEqual([saldot(vidA), saldot(vidB)], [SALDO - 2_500, SALDO - 2_500]);
  assert.equal(h.kontroll.balance(ETT), SALDO, 'insatsen är reserverad, inte dragen');
  await h.skicka(ETT, 'refill');
  await varv();
  assert.equal(saldot(vidB), 2 * SALDO - 2_500);
  assert.equal(annan.ramar.length, 1);
  for (const { roomId, snapshot, presentation } of vidB.ramar as Ram[]) assert.deepEqual([roomId, snapshot.me.id, presentation], [B, ETT, null]);
});

// Gammalt 274.
test('utbetalningen som klockan gör syns vid spelarens andra bord, också när ingen lyssnar på det första', async (t) => {
  const h = await bordet(t);
  await h.satt(ETT, 0);
  await h.satsa(ETT, 0, 2_500);
  // 20 mot dealerns 16, som blir 26.
  h.laggSko(['10', '9', '10', '7', '10']);
  const vidB = await h.anslut(ETT, B);
  assert.equal(saldot(vidB), SALDO - 2_500);
  await h.tillsAvraknad(A, ETT);
  await varv();
  assert.equal(saldot(vidB), SALDO + 2_500);
  assert.equal(h.kontroll.balance(ETT), SALDO + 2_500);
  assert.deepEqual(h.kontroll.ledger().filter(({ slag }) => slag === 'payout').map(({ belopp }) => belopp), [5_000]);
});

// Gammalt 288.
test('en insats som klockan släpper syns vid det andra bordet utan ny presentation, och den som nekas där får inget', async (t) => {
  const h = await bordet(t);
  await h.satt(ETT, 0);
  await h.satsa(ETT, 0, 2_500);
  h.kontroll.mutateRoom(A, (rad) => {
    // Fönstret stänger inte före det som provas: den som är borta släpper sin insats.
    rad.deadline = START + 300_000;
  });
  const vidB = await h.anslut(ETT, B);
  const utkorg = h.kontroll.outbox().length;
  h.klocka.tid += 120_000;
  await h.varvet();
  assert.ok(h.kontroll.ticks().some(({ kind, outcome }) => kind === 'seat.release' && outcome === 'applied'));
  assert.equal(h.kontroll.outbox().length, utkorg);
  assert.equal(saldot(vidB), SALDO);

  await h.satt(ETT, 0);
  h.nekade.set(`${ETT}:${B}`, new TilltradeFel('spelet_stangt'));
  const ramar = vidB.ramar.length;
  await h.skicka(ETT, 'refill');
  await varv();
  assert.deepEqual(vidB.stangningar, [{ kod: 1008, skal: 'spelet_stangt' }]);
  assert.equal(vidB.ramar.length, ramar, 'inget saldo följer med ett nej');
});

// Två servrar mot samma lagring, som under en utrullning. Den som sparar säger bara till sina egna lyssnare.
test('en insats vid ett bord i en annan server syns vid spelarens andra bord här, och kostar ingen ram när saldot står kvar', async (t) => {
  const pool = mottagarpool();
  const ena = await bordet(t, { pool });
  const andra = await bordet(t, { pool, minne: ena.minne });
  const [vidA, annan] = [await ena.anslut(ETT), await ena.anslut(TVA)];
  assert.deepEqual([saldot(vidA), saldot(annan)], [SALDO, SALDO]);

  await andra.satt(ETT, 0, B);
  await andra.satsa(ETT, 0, 2_500, B);
  assert.equal(saldot(vidA), SALDO, 'den andra servern säger inget till den här');
  await ena.varvet();
  await tills(() => saldot(vidA) === SALDO - 2_500, 'saldot vid bord A');
  assert.deepEqual([vidA.sista!.roomId, vidA.sista!.snapshot.me.active, vidA.stangningar], [A, false, []]);
  assert.equal(ena.kontroll.balance(ETT), SALDO, 'insatsen är reserverad, inte dragen');
  // Den andra spelarens saldo står kvar, och då läses ingenting om.
  await varv();
  assert.equal(annan.ramar.length, 1);
});

// Klockan ----------------------------------------------------------------------------------------------------------------------------

// Gammalt 299.
test('ett bord som faller rör inte de andra: hälsan är klar, och bara ett spärrat bord nekar kommandon, före varje lås', async (t) => {
  const trasiga = new Set<string>();
  const h = await bordet(t, {
    iKlockan: ({ rooms }) => {
      if (rooms.some((bordId) => trasiga.has(bordId))) throw new Error(`fel vid ${B} för ${TVA}`);
    },
  });
  await h.satt(ETT, 0);
  await h.satt(TVA, 3, B);
  await h.satsa(TVA, 3, 2_500, B);
  trasiga.add(B);
  h.klocka.tid = (await h.lagesvy(TVA, B)).deadline!;
  await h.varvet();
  assert.equal(h.tjanst.halsa().klar, true);
  assert.equal((await h.skicka(TVA, 'refill', {}, { bordId: B })).replay, false, 'ett första fel stänger inte bordet');

  for (let nr = 0; nr < 2; nr++) {
    h.klocka.tid += 30_000;
    await h.varvet();
  }
  h.spar.length = 0;
  await nekas(h.skicka(TVA, 'refill', {}, { bordId: B }), 'bordet_vilar');
  assert.ok(!h.spar.includes('lås'));
  assert.equal(h.tjanst.halsa().klar, true);
  assert.equal((await h.skicka(ETT, 'refill')).replay, false, 'de andra borden tar emot');
  const rader = h.logg.filter(({ slag }) => slag === 'korning_fel');
  assert.deepEqual(rader[0], { slag: 'korning_fel', kod: 'shared_table_room_failed', bordId: B, orsak: 'Error' });
  assert.deepEqual(genomLoggen(rader), rader);
  assert.doesNotMatch(JSON.stringify(h.logg), new RegExp(TVA));
});

// Den gamla tjänsten nekade också läsningarna så länge klockan låg nere. Här står den som redan är inne kvar, se lasning() i tjanst.ts.
test('klockan har fallit: den som är inne ser det sparade och behåller plats och insats, men inget nytt tas emot', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let nere = false;
  let foreCommit = async (): Promise<void> => {};
  const h = await bordet(t, {
    typ: {
      skapaKoordinator: (beroenden) => {
        const riktig = speltyp('blackjack').skapaKoordinator(beroenden);
        const fel = Object.assign(new Error('databasen startar om'), { code: '57P01' });
        return { ...riktig, dueTicks: (...arg) => (nere ? Promise.reject(fel) : riktig.dueTicks(...arg)) };
      },
    },
    foreCommit: () => foreCommit(),
  });
  await h.satt(ETT, 0);
  await h.satsa(ETT, 0);
  await h.varvet();
  const [inne, nekad] = [await h.anslut(ETT), await h.anslut(TVA)];
  assert.deepEqual([saldot(inne), nekad.ramar.length], [SALDO - 10_000, 1]);

  // Klockan faller mitt i ett kommando. Det går klart, och anslutningen visar det nya saldot.
  foreCommit = async () => {
    nere = true;
    await h.varvet();
    assert.equal(h.tjanst.halsa().klar, false);
  };
  assert.equal((await h.skicka(ETT, 'refill')).replay, false);
  await varv();
  assert.deepEqual([saldot(inne), inne.stangningar], [2 * SALDO - 10_000, []]);
  await nekas(h.skicka(ETT, 'refill'), 'inte_igang');
  await nekas(h.anslut(ETT), 'inte_igang');

  // Den som förlorar tillträdet stängs ute också nu. Den andra markeras som närvarande, längre än de 120 sekunder som släpper en plats.
  h.nekade.set(`${TVA}:${A}`, new TilltradeFel('spelaren_stangd'));
  for (let nr = 0; nr < 13; nr++) {
    h.klocka.tid += 10_000;
    t.mock.timers.tick(10_000);
    await h.varvet();
  }
  assert.equal(h.tjanst.halsa().klar, false);
  assert.deepEqual([nekad.stangningar, inne.stangningar], [[{ kod: 1008, skal: 'spelaren_stangd' }], []]);

  // Insatsen spelas. Hade spelaren räknats som borta hade det andra varvet låtit handen stanna av sig själv och sedan släppt platsen.
  nere = false;
  for (let nr = 0; nr < 2; nr++) await h.varvet();
  assert.equal(h.tjanst.halsa().klar, true);
  assert.deepEqual(h.kontroll.ticks().map(({ kind, outcome }) => [kind, outcome]), [['window.close', 'applied']]);
  const { phase, me, players } = await h.lagesvy(ETT);
  assert.deepEqual([phase, me.seats, me.available, players.map(({ leaving }) => leaving)], ['round', [0], 2 * SALDO - 10_000, [false]]);
  assert.equal(inne.sista!.snapshot.phase, 'round');
});

test('en lyssnare som hänger eller kastar stannar aldrig klockan: rundorna vid båda borden avräknas i tid', async (t) => {
  for (const satt of ['hänger', 'kastar'] as const) {
    await t.test(satt, async (t2) => {
      let trasig = false;
      const hanger = Promise.withResolvers<void>();
      const h = await bordet(t2, {
        // Den som hänger väntar i sin egen läsning tills provet är klart.
        delar: { gallerFortfarande: () => (trasig && satt === 'hänger' ? hanger.promise : Promise.resolve()) },
        kanal: (riktig) => ({
          spelareAndrad(...arg) {
            if (trasig && satt === 'kastar') throw new Error('lyssnaren föll');
            riktig.spelareAndrad(...arg);
          },
        }),
      });
      await h.satt(ETT, 0);
      await h.satsa(ETT, 0, 2_500);
      await h.satt(TVA, 3, B);
      await h.satsa(TVA, 3, 2_500, B);
      for (const bordId of [A, B]) await h.anslut(ETT, bordId);
      trasig = true;
      const start = h.klocka.tid;
      try {
        await h.tillsAvraknad(A, ETT);
        await h.tillsAvraknad(B, TVA);
      } finally {
        // Stoppet väntar in det som går mot databasen.
        hanger.resolve();
      }
      assert.deepEqual(h.kontroll.settlements().map(({ spelarId }) => spelarId).sort(), [ETT, TVA].sort());
      // Fönstret, given och högst två betänketider: inget har fått vänta på lyssnaren.
      assert.ok(h.klocka.tid - start < 120_000);
      assert.equal(h.tjanst.halsa().klar, true);
      assert.equal(h.logg.some(({ kod }) => kod === 'notis_fel'), satt === 'kastar');
    });
  }
});
