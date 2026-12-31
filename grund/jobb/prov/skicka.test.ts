// Skickandet av ett köp, som rollen dealerworker i PGlite och mot en påhittad leverantör som räknar anropen. Köpen läggs in
// förbi koden. Två anslutningar prövas i skicka-samtidigt.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, Lagringsfel, type Klient, type Rad, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite, type Pgliteprov } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { hamta } from '../ko.ts';
import { begarAvbrott } from '../koa.ts';
import type { Personbevis } from '../personbevis.ts';
import { skickaKop } from '../skicka.ts';
import type { Hamtat, Kop, Leverantorssvar } from '../typer.ts';
import {
  ARBETARE, begarForbi, bevis, DEALER, efter, flyttaJobb, laggInBestallning, laggInJobb, laggInKop, laggInUnderlag, medKod, nyttId, PERSON, radenFor, SKAPARE,
} from './hjalp.ts';
import { kopraden, laggInTak, LEVERANTOR, nyLeverantor } from './hjalp-kop.ts';

type Varld = { admin: Databaspool; worker: Databaspool; som: Pgliteprov['som'] };
async function varld(t: TestContext): Promise<Varld> {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  // Rymmer alla köp i ett prov. Taket prövas för sig.
  await laggInTak(pool, { perDygn: 100_000 });
  return { admin: pool, worker: som('dealerworker'), som };
}
/** Ett hämtat jobb med ett godkänt köp. Köpets nummer är jobbets plus 100. */
async function nyttKop(v: Varld, nr: number, jobb: Rad = {}, kop: Rad = {}): Promise<Hamtat> {
  await laggInJobb(v.admin, nr, jobb);
  await laggInKop(v.admin, nr + 100, nyttId(nr), 'approved', kop);
  const hamtat = await hamta(v.worker, { typer: ['baka-rorelser'], arbetare: ARBETARE, nu: NU });
  assert.equal(hamtat?.id, nyttId(nr));
  return hamtat;
}
/** Jobbets signal, när inget stopp kommer. */
const INGET_STOPP = new AbortController().signal;
type Prova = (tx: Tx, kop: Kop) => Promise<Personbevis | null>;
const utanPerson: Prova = async () => null;
const skicka = (db: Databaspool, hamtat: Hamtat, leverantor: ReturnType<typeof nyLeverantor>, prova = utanPerson, nu = () => NU) =>
  skickaKop(db, hamtat, { prova, skicka: leverantor.skicka, avbryt: INGET_STOPP, nu });
/** Läge, nummer, krediter och om köpet är slut. */
async function laget(v: Varld, hamtat: Hamtat): Promise<unknown[]> {
  const rad = (await kopraden(v.admin, hamtat.id))!;
  return [rad.state, rad.provider_task_id, rad.credits_charged, rad.finished_at !== null];
}
const GODKANT = ['approved', null, null, false];
const OKLART = ['unknown', null, null, false];
const ALDRIG = ['failed', null, 0, true];
/** Arbetaren har tystnat, och en annan frågar kön. Städningen stänger jobbet och köpet. */
const senare = (v: Varld): Promise<Hamtat | null> => hamta(v.worker, { typer: ['baka-rorelser'], arbetare: 'arbetare-2', nu: efter(NU, 301) });

/**
 * Tappar fråga nummer nar: på väg till databasen, eller när bara svaret är på väg tillbaka. dor säger att inget når fram
 * efteråt, som när processen dör. Annars är det bara den frågan som försvinner.
 */
function tappar(pool: Databaspool, val: { nar: number; vad: 'fragan' | 'svaret'; dor: boolean } | null): Databaspool & { fragor: string[] } {
  const fragor: string[] = [];
  const brutet = (): Error => Object.assign(new Error('anslutningen bröts'), { code: 'ECONNRESET' });
  return {
    fragor,
    query: () => assert.fail('varje fråga går i en transaktion'),
    end: () => pool.end(),
    async connect(): Promise<Klient> {
      const klient = await pool.connect();
      return {
        release: (kasta) => klient.release(kasta),
        async query<R extends Rad>(sql: string, varden?: readonly unknown[]) {
          const nr = fragor.push(sql);
          if (val && ((nr === val.nar && val.vad === 'fragan') || (val.dor && nr > val.nar))) throw brutet();
          const svar = await klient.query<R>(sql, varden);
          if (nr === val?.nar) throw brutet();
          return svar;
        },
      };
    },
  };
}

// dealer-forge.test.mjs och games test_flode.py: ett tappat svar ger aldrig ett nytt köp
test('processen dör vid varje fråga: högst ett anrop, jobbet hämtas aldrig igen, och ett skickat köp blir aldrig failed', async (t) => {
  const v = await varld(t);
  const MOTTAGEN: Leverantorssvar = { svar: 'mottagen', uppgift: 'uppgift-0' };
  const forst = await nyttKop(v, 300);
  const helt = tappar(v.worker, null);
  let sparatFore: unknown[] = [];
  const leverantor = nyLeverantor(async () => {
    sparatFore = await laget(v, forst);
    return MOTTAGEN;
  });
  assert.deepEqual(await skicka(helt, forst, leverantor), { lage: 'skickat', uppgift: 'uppgift-0' });
  assert.deepEqual(sparatFore, ['submitted', null, null, false], 'köpet är sparat före anropet');
  assert.deepEqual([await laget(v, forst), leverantor.antal()], [['submitted', 'uppgift-0', null, false], 1]);

  const antal = helt.fragor.length;
  const sparat = helt.fragor.indexOf('COMMIT') + 1;
  assert.ok(sparat > 1 && antal > sparat + 1, helt.fragor.join('\n'));
  let nr = 300;
  for (const dor of [true, false]) {
    for (const vad of ['fragan', 'svaret'] as const) {
      for (let nar = 1; nar <= antal; nar += 1) {
        nr += 1;
        const fall = `${dor ? 'allt' : 'bara'} fråga ${nar}, ${vad}`;
        const uppgift = `uppgift-${nr}`;
        const hamtat = await nyttKop(v, nr);
        const { skicka: anrop, antal: anropen } = nyLeverantor(async () => ({ svar: 'mottagen', uppgift }));
        const db = tappar(v.worker, { nar, vad, dor });
        const svar = await skickaKop(db, hamtat, { prova: utanPerson, skicka: anrop, avbryt: INGET_STOPP, nu: () => NU }).catch(() => 'fel');

        const fore = nar < sparat || (nar === sparat && vad === 'fragan');
        const skickat = !dor && nar > sparat;
        // Är processen död syns svaret aldrig, men numret kan ha hunnit fram.
        const framme = skickat || (vad === 'svaret' && nar === antal);
        assert.deepEqual(svar, nar <= sparat ? 'fel' : skickat ? { lage: 'skickat', uppgift } : { lage: 'oklart' }, fall);
        assert.equal(anropen(), nar <= sparat ? 0 : 1, fall);

        assert.equal(await senare(v), null, fall);
        assert.deepEqual(await laget(v, hamtat), fore ? ALDRIG : framme ? ['submitted', uppgift, null, false] : OKLART, fall);
        assert.equal((await radenFor(v.admin, hamtat.id)).status, 'failed', fall);
        await assert.rejects(skickaKop(v.worker, hamtat, { prova: utanPerson, skicka: anrop, avbryt: INGET_STOPP, nu: () => NU }), medKod('forlorat'), fall);
        assert.equal(anropen(), nar <= sparat ? 0 : 1, fall);
      }
    }
  }
});

test('ett säkert nej avslutar köpet utan krediter, också när jobbet hann förloras, men blir oklart när det inte går att spara', async (t) => {
  const v = await varld(t);
  const nej: Leverantorssvar = { svar: 'nekad', ingetKvar: true };
  const nekat = await nyttKop(v, 301);
  assert.deepEqual(await skicka(v.worker, nekat, nyLeverantor(async () => nej)), { lage: 'nekat' });
  assert.deepEqual([await laget(v, nekat), (await kopraden(v.admin, nekat.id))!.finished_at], [ALDRIG, NU]);

  const sent = await nyttKop(v, 302);
  assert.deepEqual(await skicka(v.worker, sent, nyLeverantor(async () => {
    await senare(v);
    assert.deepEqual(await laget(v, sent), OKLART);
    return nej;
  })), { lage: 'nekat' });
  assert.deepEqual(await laget(v, sent), ALDRIG);

  const osparat = await nyttKop(v, 303);
  const matare = tappar(v.worker, null);
  await skicka(matare, await nyttKop(v, 304), nyLeverantor(async () => nej));
  const db = tappar(v.worker, { nar: matare.fragor.indexOf('COMMIT') + 2, vad: 'fragan', dor: true });
  assert.deepEqual(await skicka(db, osparat, nyLeverantor(async () => nej)), { lage: 'oklart' });
  await senare(v);
  assert.deepEqual(await laget(v, osparat), OKLART);
});

test('ett fel, ett svar som inte går att lita på och ett nummer som inte går att spara ger ett oklart köp efter ett enda anrop', async (t) => {
  const v = await varld(t);
  const upptaget = await nyttKop(v, 301);
  await v.admin.query("UPDATE studio.purchases SET provider_task_id = 'uppgift-tagen', state = 'submitted' WHERE job_id = $1", [upptaget.id]);
  const mottagen = (uppgift: unknown) => async () => ({ svar: 'mottagen', uppgift }) as Leverantorssvar;
  const fall: readonly [string, () => Promise<Leverantorssvar>][] = [
    ['kastar direkt', () => { throw new Error('nej'); }],
    ['kastar senare', async () => { throw new Error('nej'); }],
    ['inget svar', async () => undefined as unknown as Leverantorssvar],
    ['okänt svar', async () => ({ svar: 'kanske' }) as unknown as Leverantorssvar],
    // Leverantören kan ha kvar personens bild, och raderingen frågar aldrig efter ett nekat köp.
    ['ett nej utan besked om underlaget', async () => ({ svar: 'nekad' }) as unknown as Leverantorssvar],
    ['ett nej med något kvar', async () => ({ svar: 'nekad', ingetKvar: false }) as unknown as Leverantorssvar],
    ['inget nummer', mottagen(undefined)],
    ['tomt nummer', mottagen('')],
    ['fel tecken', mottagen('två ord')],
    ['radbrytning', mottagen('uppgift-1\n')],
    ['för långt', mottagen('a'.repeat(201))],
    ['ett annat köps nummer', mottagen('uppgift-tagen')],
  ];
  for (const [nr, [namn, svara]] of fall.entries()) {
    const hamtat = await nyttKop(v, 310 + nr);
    const leverantor = nyLeverantor(svara);
    assert.deepEqual(await skicka(v.worker, hamtat, leverantor), { lage: 'oklart' }, namn);
    assert.deepEqual([await laget(v, hamtat), leverantor.antal()], [OKLART, 1], namn);
    await assert.rejects(skicka(v.worker, hamtat, leverantor), medKod('redan_skickat'), namn);
    assert.equal(leverantor.antal(), 1, namn);
  }
  const langt = await nyttKop(v, 330);
  const uppgift = `A.b_c:d-${'9'.repeat(192)}`;
  assert.deepEqual(await skicka(v.worker, langt, nyLeverantor(mottagen(uppgift))), { lage: 'skickat', uppgift }, 'alla godkända tecken, 200 långt');
});

test('leverantören får 15 s och en egen signal, och en dator som har sovit i mer än 30 s skickar inget', async (t) => {
  const v = await varld(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const satt: readonly ((signal: AbortSignal) => Promise<never>)[] = [
    (signal) => new Promise((_, nej) => signal.addEventListener('abort', () => nej(signal.reason))),
    () => new Promise(() => {}),
  ];
  for (const [nr, svara] of satt.entries()) {
    const hamtat = await nyttKop(v, 301 + nr);
    const startat = Promise.withResolvers<AbortSignal>();
    const leverantor = nyLeverantor((signal) => {
      startat.resolve(signal);
      return svara(signal);
    });
    const svar = skicka(v.worker, hamtat, leverantor);
    const signal = await startat.promise;
    t.mock.timers.tick(14_999);
    assert.equal(signal.aborted, false);
    t.mock.timers.tick(1);
    assert.equal(signal.aborted, true);
    assert.deepEqual(await svar, { lage: 'oklart' });
    assert.deepEqual([await laget(v, hamtat), leverantor.antal()], [OKLART, 1]);
  }

  for (const [nr, sekunder, lage, anrop] of [[311, 30, 'skickat', 1], [312, 30.001, 'oklart', 0]] as const) {
    const hamtat = await nyttKop(v, nr);
    const leverantor = nyLeverantor();
    let tid = NU;
    const nu = (): Date => {
      const svar = tid;
      tid = efter(NU, sekunder);
      return svar;
    };
    assert.equal((await skicka(v.worker, hamtat, leverantor, utanPerson, nu)).lage, lage);
    assert.deepEqual([(await laget(v, hamtat))[0], leverantor.antal()], [anrop ? 'submitted' : 'unknown', anrop]);
  }
});

test('ett sent nummer sparas också när jobbet är förlorat och köpet är oklart eller sagt vara aldrig skickat', async (t) => {
  const v = await varld(t);
  const fall: readonly [string, () => Promise<unknown>, unknown[]][] = [
    ['oklart', async () => {}, OKLART],
    ['aldrig skickat', () => v.admin.query("UPDATE studio.purchases SET state = 'failed', credits_charged = 0, finished_at = $1 WHERE state = 'unknown'", [NU]), ALDRIG],
  ];
  for (const [nr, [namn, sedan, fore]] of fall.entries()) {
    const hamtat = await nyttKop(v, 301 + nr);
    const uppgift = `uppgift-${nr}`;
    const svar = await skicka(v.worker, hamtat, nyLeverantor(async () => {
      assert.equal(await senare(v), null);
      await sedan();
      assert.deepEqual([(await radenFor(v.admin, hamtat.id)).status, await laget(v, hamtat)], ['failed', fore], namn);
      return { svar: 'mottagen', uppgift };
    }));
    assert.deepEqual(svar, { lage: 'skickat', uppgift }, namn);
    assert.deepEqual(await laget(v, hamtat), ['submitted', uppgift, null, false], namn);
  }

  // Raden säger att försöket var någon annans. Då är svaret inte arbetarens att skriva.
  const annans = await nyttKop(v, 311);
  assert.deepEqual(await skicka(v.worker, annans, nyLeverantor(async () => {
    await v.admin.query("UPDATE studio.jobs SET worker_id = 'arbetare-3' WHERE id = $1", [annans.id]);
    return { svar: 'mottagen', uppgift: 'uppgift-annans' };
  })), { lage: 'oklart' });
  assert.equal((await laget(v, annans))[1], null);

  // Köpet har redan ett annat nummer. Det skrivs aldrig över, och arbetaren får inte tro att det egna är sparat.
  const upptaget = await nyttKop(v, 312);
  assert.deepEqual(await skicka(v.worker, upptaget, nyLeverantor(async () => {
    await v.admin.query("UPDATE studio.purchases SET provider_task_id = 'uppgift-forst' WHERE job_id = $1", [upptaget.id]);
    return { svar: 'mottagen', uppgift: 'uppgift-sedan' };
  })), { lage: 'oklart' });
  assert.deepEqual(await laget(v, upptaget), ['submitted', 'uppgift-forst', null, false]);
});

test('i en öppen transaktion skickas inget, för då är köpet inte sparat före anropet', async (t) => {
  const v = await varld(t);
  const hamtat = await nyttKop(v, 301);
  const leverantor = nyLeverantor();
  const nekad = (fel: unknown): boolean => fel instanceof Lagringsfel && fel.kod === 'ogiltig_transaktion';
  for (const pool of [v.worker, v.admin]) {
    await transaktion(pool, () => assert.rejects(skicka(v.worker, hamtat, leverantor), nekad)).catch(() => {});
    assert.deepEqual([await laget(v, hamtat), leverantor.antal()], [GODKANT, 0]);
  }
  assert.equal((await skicka(v.worker, hamtat, leverantor)).lage, 'skickat', 'efteråt går det');
});

test('ett begärt avbrott, ett förlorat jobb, ett skickat köp och fel person skickar inget och ändrar inget', async (t) => {
  const v = await varld(t);
  const leverantor = nyLeverantor();
  const nekas = async (hamtat: Hamtat, kod: Parameters<typeof medKod>[0], prova = utanPerson): Promise<void> => {
    const fore = await kopraden(v.admin, hamtat.id);
    await assert.rejects(skicka(v.worker, hamtat, leverantor, prova), medKod(kod), kod);
    assert.deepEqual([await kopraden(v.admin, hamtat.id), leverantor.antal()], [fore, 0], kod);
  };

  const avbrutet = await nyttKop(v, 301);
  await begarForbi(v.som('studio'), avbrutet.id);
  await nekas(avbrutet, 'avbrutet');

  const mitt = await nyttKop(v, 302);
  for (const fel of [{ arbetare: 'arbetare-2' }, { forsok: 2 }, { startad: efter(NU, 1) }]) await nekas({ ...mitt, ...fel }, 'forlorat');
  await flyttaJobb(v.admin, mitt.id, 'failed');
  await nekas(mitt, 'forlorat');

  const utanKop = await laggInJobb(v.admin, 303, { available_at: efter(NU, 900) });
  await nekas({ ...mitt, id: utanKop }, 'saknas');

  const skickat = await nyttKop(v, 304);
  await begarForbi(v.som('studio'), skickat.id);
  for (const [lage, slut] of [['submitted', null], ['unknown', null], ['succeeded', NU], ['failed', NU]] as const) {
    await v.admin.query('UPDATE studio.purchases SET state = $2, finished_at = $3, credits_charged = 1 WHERE job_id = $1', [skickat.id, lage, slut]);
    await nekas(skickat, 'redan_skickat');
  }

  const bestallning = await laggInBestallning(v.admin, 390, { dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  const medPerson = await nyttKop(v, 305, { order_id: bestallning, person_id: PERSON.a });
  await nekas(medPerson, 'fel_person');
  await nekas(medPerson, 'fel_person', async (tx) => bevis(tx, PERSON.b, 'leverantor'));
  await nekas(medPerson, 'fel_person', async (tx) => bevis(tx, PERSON.a, 'bygga'));
  const gammalt = await transaktion(v.worker, async (tx) => bevis(tx, PERSON.a, 'leverantor'));
  await nekas(medPerson, 'fel_person', async () => gammalt);
  const utan = await nyttKop(v, 306);
  await nekas(utan, 'fel_person', async (tx) => bevis(tx, PERSON.a, 'leverantor'));
  const eget = new Error('samtycket saknas');
  await assert.rejects(skicka(v.worker, medPerson, leverantor, async () => { throw eget; }), (fel) => fel === eget);
  assert.deepEqual([await laget(v, medPerson), leverantor.antal()], [GODKANT, 0]);

  let last: Kop | undefined;
  assert.equal((await skicka(v.worker, medPerson, leverantor, async (tx, kop) => {
    last = kop;
    return bevis(tx, PERSON.a, 'leverantor');
  })).lage, 'skickat');
  assert.deepEqual([last?.dealerId, last?.personId, last?.leverantor, last?.lage], [DEALER.medPersonA, PERSON.a, 'leverantor-1', 'approved']);
  // Efter anropet går köpet inte att avbryta.
  assert.equal(await transaktion(v.som('studio'), (tx) => begarAvbrott(tx, { jobbId: medPerson.id, kontoId: SKAPARE, nu: NU })), 'gar_inte');
});

test('ett stopp medan köpet prövas skickar inget och lämnar köpet orört, men efter att det är sparat bryter stoppet inget', async (t) => {
  const v = await varld(t);
  const stopp = new Error('processen stängs');
  const hamtat = await nyttKop(v, 301);
  const leverantor = nyLeverantor();
  const medStopp = (db: Databaspool, val: { prova?: Prova; skicka?: typeof leverantor.skicka }, stoppet: AbortController) =>
    skickaKop(db, hamtat, { prova: utanPerson, skicka: leverantor.skicka, ...val, avbryt: stoppet.signal, nu: () => NU });

  const iProvet = new AbortController();
  await assert.rejects(medStopp(v.worker, { prova: async () => (iProvet.abort(stopp), null) }, iProvet), (fel) => fel === stopp);
  // Också när stoppet kommer medan den sista frågan i transaktionen väntar.
  const iSparandet = new AbortController();
  const db: Databaspool = {
    ...v.worker,
    async connect() {
      const klient = await v.worker.connect();
      return { ...klient, query: (sql, varden) => (sql.includes("SET state = 'submitted'") && iSparandet.abort(stopp), klient.query(sql, varden)) };
    },
  };
  await assert.rejects(medStopp(db, {}, iSparandet), (fel) => fel === stopp);
  assert.deepEqual([await laget(v, hamtat), leverantor.antal()], [GODKANT, 0]);

  const iAnropet = new AbortController();
  const svar = medStopp(v.worker, {
    skicka: async (signal) => {
      iAnropet.abort(stopp);
      assert.equal(signal.aborted, false);
      return { svar: 'mottagen', uppgift: 'uppgift-1' };
    },
  }, iAnropet);
  assert.deepEqual(await svar, { lage: 'skickat', uppgift: 'uppgift-1' });
  assert.deepEqual(await laget(v, hamtat), ['submitted', 'uppgift-1', null, false]);
});

test('ett godkänt köp skickas inte när taket har tagits bort eller sänkts medan det stod i kön, och städningen stänger det utan krediter', async (t) => {
  const v = await varld(t);
  const satt = async (perKop: number, perDygn: number): Promise<void> => {
    await v.admin.query('DELETE FROM studio.purchase_limits');
    await laggInTak(v.admin, { perKop, perDygn });
  };
  const fall: readonly [string, () => Promise<unknown>, Parameters<typeof medKod>[0], string | undefined][] = [
    ['raden är borta', () => v.admin.query('DELETE FROM studio.purchase_limits WHERE provider = $1', [LEVERANTOR]), 'kop_avstangt', undefined],
    ['bara en annan leverantör har ett tak', async () => {
      await v.admin.query('DELETE FROM studio.purchase_limits');
      await laggInTak(v.admin, { leverantor: 'leverantor-2' });
    }, 'kop_avstangt', undefined],
    ['per köp', () => satt(29, 30), 'over_taket', 'perKop'],
    ['per dygn', () => satt(30, 29), 'over_taket', 'perDygn'],
    ['noll', () => satt(0, 0), 'over_taket', 'perKop'],
  ];
  const leverantor = nyLeverantor();
  for (const [nr, [namn, stang, kod, falt]] of fall.entries()) {
    const hamtat = await nyttKop(v, 301 + nr);
    await stang();
    await assert.rejects(skicka(v.worker, hamtat, leverantor), (fel) => medKod(kod)(fel) && (fel as { falt?: string }).falt === falt, namn);
    assert.deepEqual([await laget(v, hamtat), leverantor.antal()], [GODKANT, 0], namn);
    await senare(v);
    assert.deepEqual(await laget(v, hamtat), ALDRIG, namn);
  }
  await satt(30, 30);
  assert.equal((await skicka(v.worker, await nyttKop(v, 311), leverantor)).lage, 'skickat', 'precis i taket, och de stängda köpen räknas inte');
  // Dygnet är fullt av det som just skickades.
  await assert.rejects(skicka(v.worker, await nyttKop(v, 312), leverantor), medKod('over_taket'));
  assert.equal(leverantor.antal(), 1);
});

test('bara dealerworkern kan skicka: databasen nekar studion, webben och spelservern', async (t) => {
  const v = await varld(t);
  const hamtat = await nyttKop(v, 301);
  const leverantor = nyLeverantor();
  for (const roll of ['studio', 'webb', 'spelserver', 'lasning'] as const) {
    await assert.rejects(skicka(v.som(roll), hamtat, leverantor), (fel) => (fel as { code?: unknown }).code === '42501', roll);
    assert.deepEqual([await laget(v, hamtat), leverantor.antal()], [GODKANT, 0], roll);
  }
});
