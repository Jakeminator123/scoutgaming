// Rutan Ta bort utan webbläsare: kontrollen, namnet, hindren och svaren. Rutterna prövas mot databasen i
// prov/klick/startat/sidan/bolagsskrivning.test.ts, och rutan i Chrome i start.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { felmening } from '../../../delar/felmening.ts';
import { feltext } from '../../../texter/fel/konto.ts';
import { bolagsandringsfel, hinder } from '../../../texter/chef/kontroll.ts';
import { type Borttagningslage, efterNej, farTaBort, lasProvsvar, PROVAR, type Provsvar, skapaBorttagning } from '../borttagning.ts';

const SVAR: Provsvar = { namn: 'Nattbordet', oppet: true, spelen: [], hinder: null, kvar: null, kvitto: 'k1' };
const json = (kropp: unknown, status = 200) => () => Promise.resolve(Response.json(kropp, { status }));

/** Varje anrop får nästa svar i listan. */
function rutan(mal: { spel?: string }, ...svaren: (() => Promise<Response>)[]) {
  const anrop: unknown[] = [];
  const lagen: Borttagningslage[] = [];
  let klara = 0;
  const { prova, taBort } = skapaBorttagning({
    vag: '/api/prov',
    mal,
    visa: (lage) => void lagen.push(lage),
    klar: () => {
      klara += 1;
    },
    hamta: (vag, val) => {
      anrop.push([vag, val?.method, JSON.parse(String(val?.body))]);
      return (svaren.shift() ?? assert.fail('ett anrop för mycket'))();
    },
  });
  return { prova, taBort, anrop, nu: () => lagen.at(-1) ?? PROVAR, klara: () => klara };
}

test('namnet ska vara det som står, och ett hinder stoppar också rätt namn', () => {
  const fraga = (svar: Partial<Provsvar> = {}) => ({ slag: 'fraga', svar: { ...SVAR, ...svar } }) as const;
  for (const ratt of ['Nattbordet', ' Nattbordet ']) assert.ok(farTaBort(fraga(), ratt), ratt);
  for (const fel of ['', 'nattbordet', 'Nattborde', 'Kvällsbordet', 'Nattbordet 2']) assert.ok(!farTaBort(fraga(), fel), fel);
  // Två blanksteg syns som ett på sidan, och ö kan komma som två tecken från tangentbordet.
  assert.ok(farTaBort(fraga({ namn: 'Norra  Spelö' }), 'Norra Spelo\u0308'));
  for (const kod of ['bolaget_oppet', 'har_spelare'] as const) assert.ok(!farTaBort(fraga({ hinder: kod }), 'Nattbordet'), kod);
  for (const steg of [{ slag: 'provar' }, { slag: 'fel', kod: 'okant' }] as const) assert.ok(!farTaBort(steg, 'Nattbordet'));
});

test('kontrollen, sedan namnet och kvittot en gång, och två tryck är ett', async () => {
  const { prova, taBort, anrop, nu, klara } = rutan({ spel: 's1' }, json({ ...SVAR, namn: 'Natt  bordet' }), json({ ok: true }));
  // Innan kontrollen är gjord skickas inget.
  await taBort('Natt bordet');
  await prova();
  await taBort('Kvällsbordet');
  assert.deepEqual(anrop, [['/api/prov/prova', 'POST', { spel: 's1' }]]);
  await Promise.all([taBort('Natt bordet'), taBort('Natt bordet')]);
  await taBort('Natt bordet');
  // Namnet skickas så som servern har det.
  assert.deepEqual(anrop.slice(1), [['/api/prov/ta-bort', 'POST', { spel: 's1', namn: 'Natt  bordet', kvitto: 'k1' }]]);
  // Knappen arbetar tills den nya sidan är framme.
  assert.deepEqual([klara(), nu().arbetar, nu().last], [1, true, false]);
});

test('har något ändrats sedan kontrollen visas den nya följden, och inget tas bort förrän chefen har tryckt igen', async () => {
  const [forst, sedan] = [{ ...SVAR, namn: 'Alfa', spelen: ['Bord 1'] }, { ...SVAR, namn: 'Alfa', spelen: ['Bord 1', 'Bord 2'], kvitto: 'k2' }];
  const { prova, taBort, anrop, nu, klara } = rutan({}, json(forst), json({ kod: 'inaktuell' }, 409), json(sedan), json({ kod: 'har_spelare' }, 409));
  await prova();
  await taBort('Alfa');
  assert.deepEqual(anrop.map((ett) => (ett as string[])[0]), ['/api/prov/prova', '/api/prov/ta-bort', '/api/prov/prova']);
  assert.deepEqual([nu(), klara()], [{ steg: { slag: 'fraga', svar: sedan }, arbetar: false, last: false, igen: true }, 0]);
  // Nästa tryck bär det nya kvittot. Ett annat nej visas, och då görs ingen ny kontroll.
  await taBort('Alfa');
  assert.deepEqual(anrop.slice(3), [['/api/prov/ta-bort', 'POST', { namn: 'Alfa', kvitto: 'k2' }]]);
  assert.deepEqual(nu().steg, { slag: 'fel', kod: 'har_spelare' });
  for (const kod of ['nekad', 'borttaget', 'fel_namn', 'bolaget_oppet', 'har_spelare', 'lagring', 'okant'] as const) assert.equal(efterNej(kod), 'visa', kod);
});

test('ett oklart svar låser rutan, en kontroll som gick fel går att göra om, och bara den senaste gäller', async () => {
  for (const oklart of [() => Promise.reject(new TypeError('nätet')), json({ kod: 'lagring' }, 503), json({ ok: 'ja' })]) {
    const { prova, taBort, anrop, nu, klara } = rutan({}, json(SVAR), oklart);
    await prova();
    await taBort('Nattbordet');
    // Varken en ny kontroll eller ett nytt försök: det första kan ha gått fram.
    await taBort('Nattbordet');
    await prova();
    assert.deepEqual([anrop.length, nu().last, nu().arbetar, klara()], [2, true, false, 0]);
  }
  let slapp = (_svar: Response): void => {};
  const sen = () => new Promise<Response>((klar) => {
    slapp = klar;
  });
  const { prova, nu } = rutan({}, json({ kod: 'nekad' }, 403), sen, json({ ...SVAR, kvitto: 'ny' }));
  await prova();
  assert.deepEqual(nu(), { ...PROVAR, steg: { slag: 'fel', kod: 'nekad' } });
  const gammal = prova();
  await prova();
  slapp(Response.json({ ...SVAR, kvitto: 'gammal' }));
  await gammal;
  assert.deepEqual(nu().steg, { slag: 'fraga', svar: { ...SVAR, kvitto: 'ny' } });
});

test('bara ett svar i exakt rätt form är en kontroll, och varje hinder har sin mening', () => {
  const kvar = { antal: 2, fler: false, spelare: [{ id: 's1', namn: 'Alva' }, { id: 's2', namn: null }] };
  const hindrat = { ...SVAR, spelen: ['Bord 1'], hinder: 'har_spelare', kvar };
  assert.deepEqual(lasProvsvar(hindrat), hindrat);
  assert.deepEqual(lasProvsvar({ ...SVAR, hinder: 'bolaget_oppet' }), { ...SVAR, hinder: 'bolaget_oppet' });
  // Hindret och spelarna följs åt, och varje spelare är exakt id och namn.
  for (const fel of [
    { ...hindrat, kvar: null }, { ...hindrat, hinder: null }, { ...hindrat, hinder: 'bolaget_oppet' }, { ...hindrat, kvar: [] },
    ...[{ antal: '2' }, { antal: -1 }, { fler: 1 }, { spelare: {} }, { spelare: [{ id: 's1' }] }, { spelare: [{ id: '', namn: 'Alva' }] },
      { spelare: [{ id: 's1', namn: 'Alva', saldo: 1 }] }, { fel: 1 }].map((byt) => ({ ...hindrat, kvar: { ...kvar, ...byt } })),
  ]) assert.equal(lasProvsvar(fel), null, JSON.stringify(fel));
  const { kvitto: _utan, ...utanKvitto } = SVAR;
  for (const ra of [
    null, 'ja', [], utanKvitto, { ...SVAR, id: 'x' }, { ...SVAR, kvitto: '' }, { ...SVAR, namn: 1 }, { ...SVAR, oppet: 'ja' },
    { ...SVAR, spelen: 'Bord 1' }, { ...SVAR, spelen: [1] }, { ...SVAR, hinder: 'toString' }, { ...SVAR, hinder: undefined },
  ]) assert.equal(lasProvsvar(ra), null, JSON.stringify(ra));
  const mening = felmening(bolagsandringsfel);
  for (const [kod, text] of Object.entries(hinder)) {
    assert.equal(mening({ kod }), text);
    assert.notEqual(text, feltext({ kod: 'okant' }, 'sv'));
  }
});
