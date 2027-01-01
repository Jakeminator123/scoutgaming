// Filmtjänstens klient mot den påhittade tjänsten. I varje fall finns högst en beställning per referens hos tjänsten.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import type { Koder } from '@scout/grund-jobb';
import { sparraNat } from '@scout/prov-fixtur';
import { type Filmtider, type Ledning, skapaFilmtjanst } from '../leverantor/film.ts';
import type { Underlagsfil } from '../leverantor/typer.ts';
import { Jobbstopp } from '../typer.ts';
import { pahittadFilmtjanst, type Satt } from './pahittad-filmtjanst.ts';

/** Tiden för beställningen går bara ut när tjänsten håller svaret: annars svarar den i samma varv. */
const TIDER: Filmtider = { bestallMs: 20, letaForsok: 3, vilaMs: 1 };
const ALDRIG = new Promise<never>(() => {});
const UTAN_FILER: Koder = { filer: [], sekunder: 5 };
/** Står i svaren från tjänsten och får aldrig synas i ett fel. */
const HEMLIGT = 'tjanstens-egen-text';

const fil = (): Underlagsfil => ({ id: randomUUID(), typ: 'image/png', innehall: new Uint8Array([1, 2, 3]) });
const nej = (status: number, mottagen = false): Satt => ({ satt: 'svara', status, kropp: { error: HEMLIGT }, mottagen });

function varld(t: TestContext, underlag: readonly Underlagsfil[] = []) {
  sparraNat(t);
  const tjanst = pahittadFilmtjanst();
  t.after(() => {
    const referenser = tjanst.bestallningar().map(({ referens }) => referens);
    assert.equal(new Set(referenser).size, referenser.length, 'två beställningar med samma referens');
  });
  const nyKlient = (ledning: Ledning = tjanst.ledning, tider: Filmtider = TIDER) =>
    skapaFilmtjanst({ ledning, underlag: new Map(underlag.map((en) => [en.id, en])), tider });
  return { tjanst, nyKlient, klient: nyKlient(), signal: new AbortController().signal };
}

/** Felet är ett Jobbstopp med koden, och varken det eller dess orsak bär något ur svaret. */
const stopp = (kod: string, omtag = false) => (fel: unknown): true => {
  assert.ok(fel instanceof Jobbstopp, String(fel));
  assert.deepEqual([fel.kod, fel.omtag, fel.message, fel.cause, Object.keys(fel).toSorted()], [kod, omtag, kod, undefined, ['kod', 'name', 'omtag']]);
  return true;
};
const NEKAR = stopp('leverantor');
const INGET_SVAR = stopp('leverantor', true);

test('ett tappat svar ger beställningens nummer utan en ny beställning', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  await klient.skicka(UTAN_FILER, signal, randomUUID());
  const referens = randomUUID();
  tjanst.styr('bestall', { satt: 'tappa' });
  // Den första frågan får inget svar, och den andra säger att beställningen inte syns än.
  tjanst.styr('leta', { satt: 'bryt' }, { satt: 'svara', status: 200, kropp: { bestallningar: [] } });
  assert.deepEqual(await klient.skicka(UTAN_FILER, signal, referens), { svar: 'mottagen', uppgift: 'uppgift-2' });
  assert.deepEqual([tjanst.fragor('bestall'), tjanst.fragor('leta')], [2, 3]);
  assert.deepEqual(tjanst.bestallningar()[1], { uppgift: 'uppgift-2', referens, recept: { sekunder: 5 }, filer: [] });
});

test('ett oklart svar leder till en fråga på referensen: numret när beställningen finns, annars ett fel', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  const oklara: [number, unknown][] = [
    ...[408, 409, 425, 499, 500, 502, 503, 504, 301, 302, 307, 418].map((status): [number, unknown] => [status, { error: HEMLIGT }]),
    // Ett nej som ändå bär ett nummer är inget säkert nej.
    [400, { id: 'uppgift-x' }], [429, { id: 7 }],
    [200, {}], [200, { id: null }], [200, { id: 7 }], [200, { id: '' }], [200, { id: 'två ord' }], [200, { id: 'a'.repeat(201) }],
    [200, { task: { id: 'uppgift-x' } }], [200, [{ id: 'uppgift-x' }]], [200, 'uppgift-x'], [200, ''], [200, null], [204, undefined],
  ];
  for (const [status, kropp] of oklara) {
    for (const mottagen of [true, false]) {
      const [fore, referens, fall] = [tjanst.fragor('bestall'), randomUUID(), `${status} ${JSON.stringify(kropp)} ${mottagen}`];
      tjanst.styr('bestall', { satt: 'svara', status, kropp, mottagen });
      const svar = klient.skicka(UTAN_FILER, signal, referens);
      const finns = (): string | undefined => tjanst.bestallningar().find((rad) => rad.referens === referens)?.uppgift;
      if (mottagen) assert.deepEqual(await svar, { svar: 'mottagen', uppgift: finns() }, fall);
      else await assert.rejects(svar, NEKAR, fall);
      assert.deepEqual([tjanst.fragor('bestall') - fore, finns() !== undefined], [1, mottagen], fall);
    }
  }
});

test('en beställning som kommer fram efter att klienten gav upp går att hitta på referensen', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  const [framme, sent] = [Promise.withResolvers<void>(), randomUUID()];
  tjanst.styr('bestall', { satt: 'hall', tills: framme.promise, mottagen: 'efter' });
  await assert.rejects(klient.skicka(UTAN_FILER, signal, sent), NEKAR);
  assert.deepEqual([tjanst.fragor('leta'), tjanst.bestallningar().length], [3, 0]);
  assert.deepEqual(await klient.leta(sent, signal), { lage: 'saknas' });
  framme.resolve();
  await new Promise((klar) => setImmediate(klar));
  assert.deepEqual(await klient.leta(sent, signal), { lage: 'finns', uppgift: 'uppgift-1' });

  // Kommer beställningen fram i tid men svaret för sent hittar klienten den själv.
  tjanst.styr('bestall', { satt: 'hall', tills: ALDRIG, mottagen: 'fore' });
  assert.deepEqual(await klient.skicka(UTAN_FILER, signal, randomUUID()), { svar: 'mottagen', uppgift: 'uppgift-2' });
  assert.equal(tjanst.fragor('bestall'), 2);
});

test('ett avbrott mitt i anropet slutar vänta, och beställningen går att hitta efteråt', async (t) => {
  const { tjanst, nyKlient, signal } = varld(t);
  // Lång tid för beställningen, så att bara avbrottet kan sluta väntan, också på en dator som står still en stund.
  const klient = nyKlient(undefined, { ...TIDER, bestallMs: 60_000 });
  // Bruten före: inget skickas, så referensen är oanvänd.
  const referens = randomUUID();
  await assert.rejects(klient.skicka(UTAN_FILER, AbortSignal.abort(), referens), NEKAR);
  assert.equal(tjanst.fragor('bestall'), 0);
  assert.deepEqual(await klient.skicka(UTAN_FILER, signal, referens), { svar: 'mottagen', uppgift: 'uppgift-1' });

  // Bruten medan tjänsten håller svaret på beställningen, och på frågan efter den.
  for (const [vad, antal] of [['bestall', 0], ['leta', 1]] as const) {
    const [avbrott, denna, fore] = [new AbortController(), randomUUID(), tjanst.fragor('leta')];
    if (vad === 'leta') tjanst.styr('bestall', { satt: 'tappa' });
    tjanst.styr(vad, { satt: 'hall', tills: ALDRIG, mottagen: 'fore' });
    const svar = klient.skicka(UTAN_FILER, avbrott.signal, denna);
    setImmediate(() => avbrott.abort());
    await assert.rejects(svar, NEKAR, vad);
    assert.equal(tjanst.fragor('leta') - fore, antal, vad);
    assert.equal((await klient.leta(denna, signal)).lage, 'finns', vad);
  }
  assert.equal(tjanst.fragor('bestall'), 3);
});

test('två anrop samtidigt och ett omförsök beställer en enda gång, också från en ny klient', async (t) => {
  const { tjanst, klient, nyKlient, signal } = varld(t);
  const referens = randomUUID();
  const svar = await Promise.allSettled([klient, klient, nyKlient()].map((en) => en.skicka(UTAN_FILER, signal, referens)));
  assert.deepEqual(svar[0], { status: 'fulfilled', value: { svar: 'mottagen', uppgift: 'uppgift-1' } });
  for (const ett of svar.slice(1)) assert.ok(ett.status === 'rejected' && NEKAR(ett.reason));

  // Hur det gick första gången spelar ingen roll: ett säkert nej, ett svar som försvann eller en beställning som aldrig kom fram.
  for (const satt of [nej(400), { satt: 'tappa' }, { satt: 'bryt' }] satisfies Satt[]) {
    const [igen, fore] = [randomUUID(), tjanst.fragor('bestall')];
    tjanst.styr('bestall', satt);
    await klient.skicka(UTAN_FILER, signal, igen).catch(NEKAR);
    for (const en of [klient, nyKlient()]) await assert.rejects(en.skicka(UTAN_FILER, signal, igen), NEKAR, satt.satt);
    assert.equal(tjanst.fragor('bestall') - fore, 1, satt.satt);
  }
});

test('ett säkert nej ges bara när inga filer följde med och tjänsten svarar att beställningen saknas', async (t) => {
  const bild = fil();
  const { tjanst, klient, signal } = varld(t, [bild]);
  const [utan, med]: [Koder, Koder] = [UTAN_FILER, { filer: [bild.id] }];
  const koder = [400, 401, 402, 403, 404, 405, 413, 415, 422, 429];
  for (const status of koder) {
    tjanst.styr('bestall', nej(status), nej(status));
    assert.deepEqual(await klient.skicka(utan, signal, randomUUID()), { svar: 'nekad', ingetKvar: true }, String(status));
    await assert.rejects(klient.skicka(med, signal, randomUUID()), NEKAR, String(status));
  }
  assert.deepEqual(tjanst.bestallningar(), []);

  // Tjänsten säger nej men har ändå tagit emot beställningen. Då är den kanske betald, och numret är det enda rätta svaret.
  for (const status of koder) {
    for (const payload of [utan, med]) {
      tjanst.styr('bestall', nej(status, true));
      const svar = await klient.skicka(payload, signal, randomUUID());
      assert.deepEqual(svar, { svar: 'mottagen', uppgift: tjanst.bestallningar().at(-1)?.uppgift }, String(status));
    }
  }
  // Numret på en annan plats i svaret, där klienten inte läser det.
  tjanst.styr('bestall', { satt: 'svara', status: 400, kropp: { task: { id: 'uppgift-21' } }, mottagen: true });
  assert.deepEqual(await klient.skicka(utan, signal, randomUUID()), { svar: 'mottagen', uppgift: 'uppgift-21' });

  // Går tjänsten inte att fråga är nej:et inte säkert.
  const [bryt, fel]: Satt[] = [{ satt: 'bryt' }, nej(429)];
  tjanst.styr('bestall', nej(429));
  tjanst.styr('leta', bryt!, fel!, fel!);
  await assert.rejects(klient.skicka(utan, signal, randomUUID()), NEKAR);
  assert.equal(tjanst.fragor('bestall'), 20 + 20 + 2);
});

test('bara filer som är lästa i förväg följer med, och en trasig lista skickar inget', async (t) => {
  const [ett, tva, fel] = [fil(), fil(), fil()];
  const { tjanst, klient, signal } = varld(t, [ett, tva]);
  // En fil som ligger under en annan fils id.
  const forvaxlad = skapaFilmtjanst({ ledning: tjanst.ledning, underlag: new Map([[ett.id, tva]]), tider: TIDER });
  const trasiga: [typeof klient, Koder][] = [
    [klient, {}], [klient, { filer: null }], [klient, { filer: ett.id }], [klient, { filer: { 0: ett.id } }], [klient, { filer: [7] }],
    [klient, { filer: ['constructor'] }], [klient, { filer: [ett.id, ett.id] }], [klient, { filer: [ett.id, fel.id] }], [forvaxlad, { filer: [ett.id] }],
  ];
  for (const [en, payload] of trasiga) {
    assert.throws(() => en.filer(payload), stopp('underlag'), JSON.stringify(payload));
    await assert.rejects(en.skicka(payload, signal, randomUUID()), stopp('underlag'), JSON.stringify(payload));
  }
  await assert.rejects(klient.skicka(UTAN_FILER, signal, 'inget-id'), NEKAR);
  assert.equal(tjanst.fragor('bestall'), 0);

  assert.deepEqual([klient.filer(UTAN_FILER), klient.filer({ filer: [tva.id, ett.id] })], [[], [tva.id, ett.id]]);
  await klient.skicka({ filer: [tva.id, ett.id], sekunder: 5, kamera: 'A' }, signal, randomUUID());
  const [bestalld] = tjanst.bestallningar();
  assert.deepEqual([bestalld?.recept, bestalld?.filer], [{ sekunder: 5, kamera: 'A' }, [tva.id, ett.id]]);
});

test('leta tar bara en ensam beställning med vår referens, och ett oläsligt svar är aldrig saknas', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  const [referens, annan] = [randomUUID(), randomUUID()];
  assert.deepEqual(await klient.leta(referens, signal), { lage: 'saknas' });
  await klient.skicka(UTAN_FILER, signal, referens);
  assert.deepEqual(await klient.leta(referens, signal), { lage: 'finns', uppgift: 'uppgift-1' });

  const ratt = { id: 'uppgift-1', referens };
  const olasliga: [number, unknown][] = [
    [200, { bestallningar: [ratt, { id: 'uppgift-2', referens }] }], [200, { bestallningar: [ratt, { id: 'uppgift-2', referens: annan }] }],
    [200, { bestallningar: [{ id: 'uppgift-2', referens: annan }] }], [200, { bestallningar: [{ id: 'uppgift-2' }] }],
    [200, { bestallningar: [{ referens }] }], [200, { bestallningar: [{ id: 7, referens }] }], [200, { bestallningar: [null] }],
    [200, { bestallningar: null }], [200, { bestallningar: {} }], [200, {}], [200, []], [200, HEMLIGT], [200, null], [204, null],
    [404, { error: HEMLIGT }], [404, { bestallningar: [] }], [500, { bestallningar: [] }], [302, null],
  ];
  for (const [status, kropp] of olasliga) {
    tjanst.styr('leta', { satt: 'svara', status, kropp });
    await assert.rejects(klient.leta(referens, signal), NEKAR, `${status} ${JSON.stringify(kropp)}`);
  }
  tjanst.styr('leta', { satt: 'bryt' });
  await assert.rejects(klient.leta(referens, signal), INGET_SVAR);
  const fore = tjanst.fragor('leta');
  await assert.rejects(klient.leta('inget-id', signal), NEKAR);
  assert.equal(tjanst.fragor('leta'), fore);

  // Bortser tjänsten från frågan medan en beställning reds ut blir den oklar, aldrig någon annans.
  const alla: Satt = { satt: 'svara', status: 200, kropp: { bestallningar: [ratt] } };
  tjanst.styr('bestall', { satt: 'bryt' });
  tjanst.styr('leta', alla, alla, alla);
  await assert.rejects(klient.skicka(UTAN_FILER, signal, annan), NEKAR);
});

test('hamta ger läget och ett helt belopp, och ett oläsligt belopp är null på ett misslyckat köp och annars ett fel', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  await klient.skicka(UTAN_FILER, signal, randomUUID());
  const id = 'uppgift-1';
  for (const status of ['PENDING', 'RUNNING', 'THROTTLED']) {
    tjanst.slutfor(id, { status, krediter: undefined });
    assert.deepEqual(await klient.hamta(id, signal), { lage: 'pagar' }, status);
  }
  for (const [status, lage] of [['SUCCEEDED', 'klart'], ['FAILED', 'misslyckat'], ['CANCELLED', 'misslyckat']] as const) {
    for (const krediter of [0, 1, 2_147_483_647]) {
      tjanst.slutfor(id, { status, krediter });
      assert.deepEqual(await klient.hamta(id, signal), { lage, krediter }, status);
    }
    for (const krediter of [undefined, null, '', '12', 'gratis', 12.5, -1, 2_147_483_648, Number.NaN, Infinity, true, [12], { antal: 12 }]) {
      tjanst.slutfor(id, { status, krediter });
      const vad = `${status} ${String(krediter)}`;
      if (lage === 'klart') await assert.rejects(klient.hamta(id, signal), NEKAR, vad);
      // Samma svar när frågan ställs igen.
      else for (let gang = 0; gang < 2; gang += 1) assert.deepEqual(await klient.hamta(id, signal), { lage, krediter: null }, vad);
    }
  }
  const cost = { credits: 12 };
  const olasliga: [number, unknown][] = [
    [200, { id, status: 'EXPIRED', cost }], [200, { id, status: 'succeeded', cost }], [200, { id, status: 'constructor', cost }], [200, { id, cost }],
    [200, { id: 'uppgift-2', status: 'SUCCEEDED', cost }], [200, { status: 'SUCCEEDED', cost }], [200, { id, status: 'SUCCEEDED', cost: 12 }],
    [200, null], [200, HEMLIGT], [404, { error: HEMLIGT }], [403, { id, status: 'SUCCEEDED', cost }],
    [200, { id: 'uppgift-2', status: 'FAILED' }], [200, { status: 'FAILED' }], [403, { id, status: 'FAILED' }],
  ];
  for (const [status, kropp] of olasliga) {
    tjanst.styr('hamta', { satt: 'svara', status, kropp });
    await assert.rejects(klient.hamta(id, signal), NEKAR, `${status} ${JSON.stringify(kropp)}`);
  }
  // Upptagen eller nere en stund: frågan får ställas igen, och det som står i svaret gäller inte.
  for (const status of [408, 425, 429, 500, 502, 503, 504]) for (const kropp of [{ id, status: 'SUCCEEDED', cost }, { id, status: 'FAILED', cost }, { id, status: 'FAILED' }]) {
    tjanst.styr('hamta', { satt: 'svara', status, kropp });
    await assert.rejects(klient.hamta(id, signal), INGET_SVAR, `${status} ${JSON.stringify(kropp)}`);
  }
  tjanst.styr('hamta', { satt: 'bryt' });
  await assert.rejects(klient.hamta(id, signal), INGET_SVAR);
  await assert.rejects(klient.hamta('inget nummer', signal), NEKAR);
});

test('radera ger beviset först när tjänsten säger att beställningen är borta, och går att göra om', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  for (let nr = 0; nr < 2; nr += 1) await klient.skicka(UTAN_FILER, signal, randomUUID());
  // Tjänsten säger ja men har den kvar, den säger nej, och svaret på frågan efteråt försvinner.
  tjanst.styr('radera', { satt: 'svara', status: 204 }, nej(403), nej(500));
  for (let nr = 0; nr < 3; nr += 1) await assert.rejects(klient.radera('uppgift-1', signal), NEKAR);
  assert.deepEqual(await klient.hamta('uppgift-1', signal), { lage: 'pagar' });
  tjanst.styr('hamta', { satt: 'bryt' });
  await assert.rejects(klient.radera('uppgift-1', signal), INGET_SVAR);
  assert.deepEqual(await klient.radera('uppgift-1', signal), { raderaStatus: 404, hamtaStatus: 404 });

  tjanst.styr('radera', { satt: 'bryt' });
  await assert.rejects(klient.radera('uppgift-2', signal), INGET_SVAR);
  assert.deepEqual(await klient.radera('uppgift-2', signal), { raderaStatus: 204, hamtaStatus: 404 });
  await assert.rejects(klient.radera('inget nummer', signal), NEKAR);
});

test('ett fel bär varken tjänstens text, ledningens fel, numret eller referensen', async (t) => {
  const { nyKlient, signal } = varld(t);
  const referens = randomUUID();
  const ledningar: Ledning[] = [
    async () => { throw new Error(`${HEMLIGT} ${referens} uppgift-9`); },
    () => { throw new Error(`${HEMLIGT} ${referens} uppgift-9`); },
    async () => ({ status: 500, kropp: { error: HEMLIGT, id: 'uppgift-9', referens } }),
  ];
  for (const ledning of ledningar) {
    const klient = nyKlient(ledning);
    const anrop = [
      () => klient.skicka(UTAN_FILER, signal, randomUUID()), () => klient.leta(referens, signal),
      () => klient.hamta('uppgift-9', signal), () => klient.radera('uppgift-9', signal),
    ];
    for (const ett of anrop) {
      const fel: unknown = await ett().then(() => assert.fail('ska falla'), (kastat: unknown) => kastat);
      assert.ok(fel instanceof Jobbstopp);
      for (const text of [fel.message, fel.stack ?? '', JSON.stringify(fel), String(fel.cause)]) {
        assert.ok(![HEMLIGT, referens, 'uppgift-9'].some((ord) => text.includes(ord)), 'felet bär något ur svaret');
      }
    }
  }
});
