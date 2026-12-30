import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { skapaKommandoklient, type Kommandoklient, type Kommandoutfall } from '../kommandon.ts';
import { FORNYA_MS, skapaVantan, vantarPaPlats } from '../vanta.ts';

const nummer = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Några varv i händelseslingan, så att allt som inte väntar på en timer hinner bli klart. */
const lugn = async () => { for (let i = 0; i < 3; i++) await new Promise((klar) => { setImmediate(klar); }); };

/** Bara det som väntan läser. */
type Delar = { owners?: (string | null)[]; phase?: Bordslage['phase']; insats?: number; seats?: number[]; pausedUntil?: number | null };
function lage({ owners = Array<string>(7).fill('spelare-b'), phase = 'round', insats = 0, seats = [], pausedUntil = null }: Delar = {}): Bordslage {
  return { owners, phase, serverNow: 1000, bets: owners.map(() => ({ main: 0, pp: 0, tp: insats })), me: { id: 'spelare-a', seats, pausedUntil } } as unknown as Bordslage;
}
const ledigPlats = () => lage({ owners: ['b', 'b', 'b', null, 'b', 'b', 'b'] });

function bygg(nyKlient: (tid: Parameters<typeof skapaVantan>[0]['tid']) => Kommandoklient, forst: Bordslage | null = lage()) {
  const timrar = new Map<number, { gor: () => void; vid: number }>();
  let nu = 0, nr = 0;
  const tid = {
    satt(gor: () => void, ms: number) { timrar.set(++nr, { gor, vid: nu + ms }); return nr; },
    rensa(id: unknown) { timrar.delete(id as number); },
  };
  const bord = { lage: forst, ansluten: true };
  const vantan = skapaVantan({ nyKlient: () => nyKlient(tid), bord: () => bord, nu: () => nu, tid });
  async function ga(ms: number) {
    const till = nu + ms;
    for (;;) {
      const nasta = [...timrar].filter(([, t]) => t.vid <= till).sort((a, b) => a[1].vid - b[1].vid)[0];
      if (!nasta) break;
      timrar.delete(nasta[0]); nu = nasta[1].vid; nasta[1].gor();
      await lugn();
    }
    nu = till;
  }
  return { bord, vantan, timrar, ga };
}

/** En påhittad kommandoklient som bara antecknar det som skickas. */
function medPahittad(forst?: Bordslage | null) {
  const klienter: { stoppad: boolean }[] = [];
  const skickat: { klient: number; avsikt: unknown }[] = [];
  const svar: (Kommandoutfall | Error)[] = [];
  const h = bygg(() => {
    const post = { stoppad: false }, nr = klienter.push(post) - 1;
    let laget: Kommandoklient['lage'] = 'ledig';
    return {
      get lage() { return laget; },
      async skicka(avsikt) {
        skickat.push({ klient: nr, avsikt });
        const s = svar.shift() ?? { status: 'ok', commandId: nummer(1), replay: false, resultat: { op: 'wait', version: 1 } };
        if (s instanceof Error) throw s;
        if (s.status === 'osakert') laget = 'osaker';
        return s;
      },
      forsokIgen: () => assert.fail('en väntan skickas aldrig om'),
      stoppa() { post.stoppad = true; laget = 'stoppad'; },
    };
  }, forst);
  return { ...h, klienter, skickat, svar };
}

test('bara den som saknar plats vid ett fullt bord och inte har paus väntar', () => {
  const vantar = (l: Bordslage | null, nu = 1000): boolean => vantarPaPlats(l, nu);
  assert.equal(vantar(lage()), true);
  assert.equal(vantar(ledigPlats()), false, 'en ledig plats tar man, den väntar man inte på');
  assert.equal(vantar(lage({ phase: 'bets' })), false, 'platser utan insats gör inte bordet fullt');
  assert.equal(vantar(lage({ phase: 'bets', insats: 5 })), true);
  assert.equal(vantar(lage({ seats: [0] })), false);
  assert.deepEqual([1999, 2000].map((nu) => vantar(lage({ pausedUntil: 2000 }), nu)), [false, true], 'tills pausen är slut');
  assert.equal(vantar(null), false);
  assert.equal(vantar(lage({ owners: [] })), false);
});

test('pausen prövas mot klockan, inte mot tiden i ett läge som ligger kvar', async () => {
  // Läget är från 1000 och pausen slutar 2000. Inget nytt läge kommer, till exempel medan sidan ansluter igen.
  const h = medPahittad(lage({ pausedUntil: 2000 }));
  await h.ga(1500);
  h.vantan.uppdatera();
  assert.equal(h.timrar.size, 0, 'pausen gäller än');
  await h.ga(1500);
  assert.equal(h.skickat.length, 0);
  h.vantan.uppdatera();
  assert.equal(h.timrar.size, 1, 'vid 3000 är pausen slut');
  await h.ga(0);
  assert.deepEqual(h.skickat, [{ klient: 0, avsikt: { op: 'wait' } }]);
});

test('en förnyelse som försvinner ryms i den tid bordet räknar en väntan', () => {
  // Talen står i spelbordets koordinator (FULL_TABLE.waitingMs och WAIT_WRITE_AFTER_MS), som klienten inte får läsa.
  const BORDET_RAKNAR_MS = 30_000, SKRIVS_INTE_FORE_MS = 5_000;
  assert.ok(FORNYA_MS * 3 <= BORDET_RAKNAR_MS);
  // Bordet kan bära en tid som är 5 sekunder och en förnyelse gammal. Sedan kommer tidsgränsen och pausen före omförsöket.
  assert.ok(SKRIVS_INTE_FORE_MS + FORNYA_MS + 10_000 + 500 < BORDET_RAKNAR_MS);
});

test('väntan skickas en gång när bordet blir fullt och förnyas tills en plats är ledig', async () => {
  const h = medPahittad();
  for (let i = 0; i < 3; i++) h.vantan.uppdatera();
  await h.ga(0);
  assert.equal(h.skickat.length, 1, 'ett anrop, hur många lägen som än kommer');
  for (let i = 0; i < 5; i++) h.vantan.uppdatera();
  await h.ga(FORNYA_MS - 1);
  assert.equal(h.skickat.length, 1);
  await h.ga(1 + FORNYA_MS * 2);
  assert.deepEqual(h.skickat, Array(4).fill({ klient: 0, avsikt: { op: 'wait' } }), 'samma klient, och bara wait');
  h.bord.lage = ledigPlats(); h.vantan.uppdatera();
  assert.equal(h.timrar.size, 0);
  await h.ga(FORNYA_MS * 10);
  assert.equal(h.skickat.length, 4);
});

test('inget skickas utan anslutning, och väntan förnyas genast när den är tillbaka', async () => {
  const h = medPahittad();
  h.vantan.uppdatera(); await h.ga(0);
  h.bord.ansluten = false;
  await h.ga(FORNYA_MS * 3);
  assert.deepEqual([h.skickat.length, h.timrar.size], [1, 0]);
  h.bord.ansluten = true; h.vantan.uppdatera();
  await h.ga(0);
  assert.equal(h.skickat.length, 2);
});

test('en osäker klient byts ut, och ett fel stoppar inte nästa förnyelse', async () => {
  const h = medPahittad();
  h.svar.push({ status: 'osakert', commandId: nummer(1) }, new Error('nätet'));
  h.vantan.uppdatera();
  await h.ga(FORNYA_MS * 2);
  assert.deepEqual(h.skickat.map(({ klient }) => klient), [0, 1, 1]);
  assert.deepEqual(h.klienter, [{ stoppad: true }, { stoppad: false }]);
});

test('utan inloggning eller rätt till bordet är väntan slut, också när svaret är osäkert', async () => {
  const fall: [Kommandoutfall, number][] = [
    [{ status: 'nekat', commandId: nummer(1), http: 409, kod: 'NO_ROOM' }, 2],
    [{ status: 'osakert', commandId: nummer(1) }, 2],
    ...([401, 403] as const).flatMap((http): [Kommandoutfall, number][] => [
      [{ status: 'nekat', commandId: nummer(1), http, kod: 'NEJ' }, 1], [{ status: 'osakert', commandId: nummer(1), http, kod: 'NEJ' }, 1],
    ]),
  ];
  for (const [svar, antal] of fall) {
    const h = medPahittad();
    h.svar.push(svar);
    h.vantan.uppdatera(); await h.ga(0);
    h.vantan.uppdatera(); await h.ga(FORNYA_MS);
    assert.equal(h.skickat.length, antal, JSON.stringify(svar));
  }
});

test('med den riktiga klienten: ett 403 efter ett svar som försvann avslutar väntan', async () => {
  const kroppar: string[] = [];
  let nr = 0;
  const h = bygg((tid) => skapaKommandoklient({
    bordId: 'bord-a', tid, felkoder: { AUTHORITY_REJECTED: 403 }, nyttId: () => nummer(++nr),
    async hamta(_adress, val) {
      if (kroppar.push(String(val.body)) === 1) throw new TypeError('Nätet försvann.');
      return Response.json({ kod: 'AUTHORITY_REJECTED', begaran: 'begaran-1' }, { status: 403 });
    },
  }));
  h.vantan.uppdatera();
  await h.ga(FORNYA_MS * 5);
  assert.deepEqual(kroppar, Array(2).fill(JSON.stringify({ op: 'wait', commandId: nummer(1) })));
  assert.equal(h.timrar.size, 0);
});

test('med den riktiga klienten: är spelaren utloggad räcker ett enda anrop', async () => {
  let anrop = 0;
  const h = bygg((tid) => skapaKommandoklient({
    bordId: 'bord-a', tid, felkoder: { ej_inloggad: 401 }, nyttId: () => nummer(1),
    async hamta() { anrop++; return Response.json({ kod: 'ej_inloggad', begaran: 'begaran-1' }, { status: 401 }); },
  }));
  h.vantan.uppdatera();
  await h.ga(FORNYA_MS * 5);
  assert.deepEqual([anrop, h.timrar.size], [1, 0]);
});

test('stoppa tar bort timern och stoppar klienten. Den som sitter eller har paus skickar inget', async () => {
  const h = medPahittad();
  h.vantan.uppdatera(); await h.ga(0);
  h.vantan.stoppa(); h.vantan.stoppa(); h.vantan.uppdatera();
  await h.ga(FORNYA_MS * 5);
  assert.deepEqual([h.skickat.length, h.klienter[0]!.stoppad, h.timrar.size], [1, true, 0]);
  for (const forst of [null, lage({ pausedUntil: 5000 }), lage({ seats: [0] })]) {
    const annan = medPahittad(forst);
    annan.vantan.uppdatera(); await annan.ga(FORNYA_MS * 3);
    assert.deepEqual([annan.skickat.length, annan.klienter.length], [0, 0]);
  }
});
