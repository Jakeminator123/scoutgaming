import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Foljdsvar } from '../../../../personrutter.ts';
import { personer } from '../../../../texter/personer.ts';
import { arRattNamn, foljdrader, forloppsrader, type Raderingsfel, skapaRadering } from '../raderingen.ts';

const ord = personer.radera;
const NAMN = 'Provperson A';
const KVITTO = 'a'.repeat(64);
const PERSON = '00000000-0000-4000-8000-0000001a2b3c';
const VEM = 'Det gäller personen med beteckningen 1A2B3C. Den står under namnet på kortet.';

const TOMT: Foljdsvar = { foljd: { lage: 'active', filer: 0, dealrar: 0, jobb: 0, kvitto: KVITTO }, spel: { pausas: 0, bolag: [] } };
const FULLT: Foljdsvar = {
  foljd: { lage: 'active', filer: 12, dealrar: 1, jobb: 2, kvitto: KVITTO },
  spel: {
    pausas: 2,
    bolag: [
      { id: 'b-1', namn: 'Scout', eget: true, spel: [{ id: 's-1', namn: 'Kvällsbordet', visas: true }] },
      { id: 'b-2', namn: 'Provbolaget', eget: false, spel: [{ id: 's-2', namn: 'Lunchbordet', visas: true }, { id: 's-3', namn: 'Morgonbordet', visas: false }] },
    ],
  },
};

type Svarare = () => Promise<Response>;
const svara = (kropp: unknown, status = 200): Svarare => () => Promise.resolve(Response.json(kropp, { status }));
const nej = (status: number, kod: string): Svarare => svara({ kod, begaran: 'b' }, status);
const ja = svara({ jobb: { id: 'jobb-1' } });
const bruten: Svarare = () => Promise.reject(new TypeError(`nätet bröts för ${NAMN}`));

/** En påhittad server. Varje anrop tar nästa svar i listan, och sedan ett ja. */
function riggad(...svaren: Svarare[]) {
  const anrop: { metod: string | undefined; vag: string; kropp: unknown }[] = [];
  const pauser: number[] = [];
  const hamta: typeof fetch = (vag, val) => {
    anrop.push({ metod: val?.method, vag: String(vag), kropp: typeof val?.body === 'string' ? JSON.parse(val.body) : null });
    return (svaren.shift() ?? ja)();
  };
  const vanta = (ms: number): Promise<void> => {
    pauser.push(ms);
    return Promise.resolve();
  };
  return { anrop, pauser, ...skapaRadering('person-1', { hamta, vanta }) };
}

test('rutan säger alltid vem det gäller och varje tal, också noll, och Ta tillbaka samtycket säger först att det är en radering', () => {
  assert.deepEqual(foljdrader(TOMT, 'radera', PERSON), [
    VEM, 'Personen har inga filer.', 'Personen har ingen dealer.', 'Inget spel pausas.', 'Inget spel byter namn.',
  ]);
  // Spelet som visar en annan dealer byter också namn, men pausas inte.
  const fullt = ['12 filer tas bort.', '1 dealer tas bort.', '2 arbeten som pågår avbryts.', '2 spel pausas tills en ny dealer är vald.', '3 spel får nya namn och nya adresser.'];
  assert.deepEqual(foljdrader(FULLT, 'radera', PERSON), [VEM, ...fullt]);
  assert.deepEqual(foljdrader(FULLT, 'samtycket', PERSON), ['Tar du tillbaka samtycket raderas allt om personen.', VEM, ...fullt]);
  assert.deepEqual(foljdrader(null, 'radera', PERSON), [VEM]);
});

test('knappen är låst tills namnet är personens, och blanksteg spelar ingen roll', () => {
  for (const ratt of [NAMN, `  Provperson   A `]) assert.ok(arRattNamn(ratt, NAMN), ratt);
  for (const fel of ['', ' ', 'provperson a', 'Provperson', 'Provperson B', `${NAMN}.`]) assert.ok(!arRattNamn(fel, NAMN), fel);
  // Ett kort utan namn går aldrig att låsa upp.
  for (const skrivet of ['', NAMN]) for (const utan of [null, '']) assert.ok(!arRattNamn(skrivet, utan));
});

test('två tryck ger en fråga, ett tappat svar ger samma fråga igen, och en som redan är raderad är klar', async () => {
  const { radera, anrop, pauser } = riggad(bruten);
  const fragan = { metod: 'POST', vag: '/studio/api/personer/person-1/radera', kropp: { namn: NAMN, kvitto: KVITTO } };
  const [forsta, andra] = await Promise.all([radera(NAMN, KVITTO), radera(NAMN, KVITTO)]);
  assert.equal(forsta.lage === 'borjad' && forsta.jobb.id, 'jobb-1');
  assert.deepEqual(andra, { lage: 'pagar' });
  assert.deepEqual(anrop, [fragan, fragan]);
  assert.deepEqual(pauser, [1_000]);

  // Tappas båda vet ingen om det började. Då går det att trycka igen, med samma fråga.
  const osaker = riggad(bruten, nej(503, 'databas'));
  assert.deepEqual(await osaker.radera(NAMN, KVITTO), { lage: 'fel', fel: 'oklart' });
  assert.equal((await osaker.radera(NAMN, KVITTO)).lage, 'borjad');
  assert.deepEqual(osaker.anrop, [fragan, fragan, fragan]);

  assert.deepEqual(await riggad(nej(409, 'raderad')).radera(NAMN, KVITTO), { lage: 'raderad' });
  assert.deepEqual(await riggad(svara({ ...TOMT, foljd: { ...TOMT.foljd, lage: 'erased' } })).las(), { lage: 'raderad' });
});

test('efter ett tappat svar säger bara ett svar som avgör saken något om raderingen, också vid nästa tryck', async () => {
  const utloggad = nej(401, 'ej_inloggad');
  const fel = (vilket: Raderingsfel) => ({ lage: 'fel', fel: vilket });
  // Servern kan ha börjat innan svaret tappades.
  for (const oavgjort of [utloggad, nej(403, 'nekad'), nej(429, 'okant'), nej(400, 'constructor')]) {
    const rigg = riggad(bruten, oavgjort, oavgjort);
    assert.deepEqual(await rigg.radera(NAMN, KVITTO), fel('okand'));
    assert.deepEqual(await rigg.radera(NAMN, KVITTO), fel('okand'), 'nästa tryck glömde det tappade svaret');
  }
  const tvaTappade = riggad(bruten, bruten, utloggad);
  assert.deepEqual(await tvaTappade.radera(NAMN, KVITTO), fel('oklart'));
  assert.deepEqual(await tvaTappade.radera(NAMN, KVITTO), fel('okand'));

  // De här svaren ger servern först när den har läst personen under låset.
  for (const [avgor, vilket] of [[nej(422, 'fel_namn'), 'namnet'], [nej(409, 'andrad_plan'), 'andrad'], [nej(404, 'saknas'), 'borta']] as const) {
    const rigg = riggad(bruten, avgor, utloggad);
    assert.deepEqual(await rigg.radera(NAMN, KVITTO), fel(vilket));
    assert.deepEqual(await rigg.radera(NAMN, KVITTO), fel('utloggad'));
  }
  assert.deepEqual(await riggad(bruten, nej(409, 'raderad')).radera(NAMN, KVITTO), { lage: 'raderad' });

  // Följden säger om den har börjat.
  for (const [lage, vilket] of [['active', 'utloggad'], ['erasing', 'okand']] as const) {
    const rigg = riggad(bruten, bruten, svara({ ...TOMT, foljd: { ...TOMT.foljd, lage } }), utloggad);
    await rigg.radera(NAMN, KVITTO);
    await rigg.las();
    assert.deepEqual(await rigg.radera(NAMN, KVITTO), fel(vilket), lage);
  }
  for (const vilket of ['utloggad', 'okand', 'oklart', 'nekad', 'gick_inte'] as const) assert.doesNotMatch(ord.fel[vilket], /inget är raderat/, vilket);
});

test('följden visas hel eller inte alls, varje nej har sin mening, och namnet står varken i en adress, ett fel eller loggen', async (t) => {
  const loggar = (['log', 'info', 'warn', 'error', 'debug'] as const).map((namn) => t.mock.method(console, namn, () => {}));
  const hel = riggad(svara(FULLT));
  assert.deepEqual(await hel.las(), { lage: 'last', svar: FULLT });
  assert.deepEqual(hel.anrop, [{ metod: 'GET', vag: '/studio/api/personer/person-1/foljd', kropp: null }]);
  const { kvitto: _, ...utanKvitto } = TOMT.foljd;
  for (const trasigt of [{}, { foljd: TOMT.foljd }, { ...TOMT, foljd: utanKvitto }, { ...TOMT, spel: { pausas: 1, bolag: [{ id: 'b-1', namn: 'Scout', eget: true }] } }]) {
    assert.deepEqual(await riggad(svara(trasigt)).las(), { lage: 'fel', fel: 'olast' });
  }

  const fallen: [Svarare, Raderingsfel, Raderingsfel][] = [
    [nej(401, 'ej_inloggad'), 'utloggad', 'utloggad'], [nej(403, 'nekad'), 'nekad', 'nekad'], [nej(404, 'saknas'), 'borta', 'borta'],
    [nej(422, 'fel_namn'), 'namnet', 'namnet'], [nej(409, 'andrad_plan'), 'andrad', 'andrad'],
    [nej(400, 'constructor'), 'gick_inte', 'olast'], [bruten, 'oklart', 'olast'],
  ];
  for (const [svarare, felRadera, felLas] of fallen) {
    const utfall = [await riggad(svarare, svarare).radera(NAMN, KVITTO), await riggad(svarare).las()];
    assert.deepEqual(utfall, [{ lage: 'fel', fel: felRadera }, { lage: 'fel', fel: felLas }]);
    assert.doesNotMatch(JSON.stringify(utfall), /Provperson/);
  }
  assert.equal(new Set(Object.values(ord.fel)).size, Object.keys(ord.fel).length);
  assert.deepEqual(loggar.map((logg) => logg.mock.callCount()), [0, 0, 0, 0, 0]);
});

test('förloppet säger varje sak som väntas in, i samma ordning, och aldrig ingenting', () => {
  const steget = (tal: Record<string, number>) => forloppsrader({ steg: 'radera', tal });
  assert.deepEqual(steget({ mappar: 1, jobb: 2, kop: 0, tillstand: 1, filer: 3 }), [
    '3 filer är kvar att ta bort.',
    'Väntar på en uppladdning som kan vara på väg. Det kan ta drygt en timme.',
    'Väntar på 2 arbeten som ska sluta.',
    'Väntar på att tillfälliga filer tas bort på 1 ställe.',
  ]);
  assert.deepEqual(steget({ kop: 1 }), ['Väntar på att 1 köp raderas hos leverantören.']);
  assert.deepEqual(steget({}), ['Inget är kvar att vänta på. Snart klart.']);
  assert.deepEqual(steget({ filer: 0, jobb: 0 }), steget({}));
});
