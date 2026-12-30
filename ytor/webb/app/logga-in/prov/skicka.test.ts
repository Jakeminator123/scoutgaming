import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inloggningsfel } from '../../../texter/fel/konto.ts';
import { type Formularlage, lasInloggad, skapaInloggning } from '../skicka.ts';

const LOSENORD = ' hemligt lösenord ';
type Svara = () => Response | Promise<Response>;

const json = (data: unknown, status = 200, huvuden: Record<string, string> = {}) => Response.json(data, { status, headers: huvuden });
const chef = () => json({ yta: 'scout', vyer: ['chef'] });

/** Formuläret utan webbläsare: fältet, det som ritades, sidorna man skickades till och anropen, med fältets innehåll när de gick. */
function formular(svara: Svara, { oppen = true, studion = false } = {}) {
  const falt = { value: LOSENORD };
  const lagen: Formularlage[] = [];
  const sidor: string[] = [];
  const anrop: { vag: string; kropp: unknown; falt: string }[] = [];
  const inloggning = skapaInloggning({
    visa: (lage) => void lagen.push(lage),
    ga: (adress) => void sidor.push(adress),
    studion,
    hamta: async (vag, val) => {
      anrop.push({ vag: String(vag), kropp: JSON.parse(String(val?.body)), falt: falt.value });
      return svara();
    },
  });
  const lamna = oppen ? inloggning.oppna() : () => {};
  const klicka = (till: string | null = null, namn = 'prov') => inloggning.loggaIn({ namn, losenord: falt, till });
  return { falt, lagen, sidor, anrop, inloggning, lamna, klicka };
}

/** Ett svar som väntar tills provet släpper det. */
function vantande(svar: Svara) {
  let slapp = () => {};
  const vantan = new Promise<void>((klar) => {
    slapp = klar;
  });
  return { slapp: () => slapp(), svara: async () => vantan.then(svar) };
}

// game-entry rad 119 och studio-login rad 47.
test('lösenordet är borta ur fältet innan anropet går, och kroppen har bara namn och lösenord', async () => {
  const { falt, anrop, klicka } = formular(chef);
  await klicka('/chef');
  assert.equal(falt.value, '');
  assert.deepEqual(anrop, [{ vag: '/api/konto/logga-in', kropp: { namn: 'prov', losenord: LOSENORD }, falt: '' }]);
});

test('två snabba klick ger ett anrop, och efter ett ja går inget mer iväg medan sidan byts', async () => {
  const { slapp, svara } = vantande(chef);
  const { falt, lagen, sidor, anrop, klicka } = formular(svara);
  const forsta = klicka('/chef');
  const andra = klicka('/chef');
  slapp();
  await Promise.all([forsta, andra]);
  falt.value = LOSENORD;
  await klicka('/chef');
  assert.equal(anrop.length, 1);
  assert.deepEqual(sidor, ['/chef']);
  // Knappen laddar fortfarande: ingen ritning efter den första.
  assert.deepEqual(lagen, [{ laddar: true, fel: null }]);
});

test('efter ett nej går det att försöka igen, och felet försvinner medan nästa försök pågår', async () => {
  const svaren = [json({ kod: 'ej_inloggad' }, 401), chef()];
  const { falt, lagen, sidor, klicka } = formular(() => svaren.shift()!);
  await klicka();
  assert.deepEqual(sidor, []);
  falt.value = LOSENORD;
  await klicka();
  assert.deepEqual(lagen, [{ laddar: true, fel: null }, { laddar: false, fel: { ok: false, kod: 'ej_inloggad' } }, { laddar: true, fel: null }]);
  assert.deepEqual(sidor, ['/chef']);
});

// studio-login rad 91 och game-entry rad 148.
test('ett sent svar efter att sidan lämnats gör ingenting', async () => {
  for (const svar of [chef, () => json({ kod: 'ej_inloggad' }, 401)]) {
    const { slapp, svara } = vantande(svar);
    const { lagen, sidor, klicka, lamna } = formular(svara);
    const forsok = klicka();
    lamna();
    slapp();
    await forsok;
    assert.deepEqual(sidor, []);
    assert.deepEqual(lagen, [{ laddar: true, fel: null }]);
  }
});

// studio-login rad 101: innan sidan är levande händer inget, och det som är skrivet står kvar.
test('innan sidan är levande skickas ingenting', async () => {
  const { falt, lagen, anrop, inloggning, klicka } = formular(chef, { oppen: false });
  await klicka();
  assert.deepEqual([anrop.length, lagen.length, falt.value], [0, 0, LOSENORD]);
  inloggning.oppna();
  await klicka();
  assert.equal(anrop.length, 1);
});

// partner-login rad 138.
test('fel namn och fel lösenord ger samma text, och serverns egen text eller lösenordet syns aldrig', async () => {
  const text = async (svar: Svara, namn: string) => {
    const { lagen, sidor, klicka } = formular(svar);
    await klicka('/chef', namn);
    assert.deepEqual(sidor, []);
    assert.doesNotMatch(JSON.stringify(lagen), /PRIVAT|hemligt/);
    return inloggningsfel(lagen.at(-1)!.fel!, 'sv');
  };
  const texter = [];
  for (const [kod, status] of [['ej_inloggad', 401], ['ogiltigt', 422]] as const) {
    for (const namn of ['prov', 'någon@exempel.test']) texter.push(await text(() => json({ kod, text: 'PRIVAT', konto: 'saknas' }, status), namn));
  }
  assert.equal(new Set(texter).size, 1);
  const forManga = await text(() => json({ kod: 'for_manga' }, 429, { 'Retry-After': '840' }), 'prov');
  assert.match(forManga, /14 minuter/);
  assert.notEqual(await text(() => Promise.reject(new Error('PRIVAT')), 'prov'), texter[0]);
});

test('återvägen följs bara till en egen sida som kontot får se', async () => {
  const mal = async (till: string | null, svar: unknown) => {
    const { sidor, klicka } = formular(() => json(svar));
    await klicka(till);
    return sidor;
  };
  const chefen = { yta: 'scout', vyer: ['chef'] };
  const bolaget = { yta: 'operator', vyer: [] };
  assert.deepEqual(await mal('/spelbolag', bolaget), ['/spelbolag']);
  assert.deepEqual(await mal('/chef', bolaget), ['/spelbolag']);
  for (const till of [null, '//ond.example/chef', 'https://ond.example', '/\\ond.example', '/spelbolag', '/logga-in']) {
    assert.deepEqual(await mal(till, chefen), ['/chef'], String(till));
  }
});

test('utvecklaren går till studion bara när den är öppen, och steget följer med', async () => {
  const mal = async (till: string | null, vyer: readonly string[], studion: boolean) => {
    const { sidor, klicka } = formular(() => json({ yta: 'scout', vyer }), { studion });
    await klicka(till);
    return sidor;
  };
  assert.deepEqual(await mal(null, ['utvecklare'], true), ['/studio']);
  assert.deepEqual(await mal('/studio/4-gra-studio', ['chef', 'utvecklare'], true), ['/studio/4-gra-studio']);
  assert.deepEqual(await mal('/studio/4-gra-studio', ['chef'], true), ['/chef']);
  for (const till of [null, '/studio/4-gra-studio']) assert.deepEqual(await mal(till, ['utvecklare'], false), ['/logga-in/roll']);
});

test('bara en känd yta med rätt vyer räknas som inloggad', async () => {
  assert.deepEqual(lasInloggad({ yta: 'scout', vyer: ['chef', 'utvecklare'] }), { yta: 'scout', vyer: ['chef', 'utvecklare'] });
  assert.deepEqual(lasInloggad({ vyer: [], yta: 'player' }), { yta: 'player', vyer: [] });
  const fel: unknown[] = [
    null, 'ja', [], {}, { ok: true }, { yta: 'scout' }, { yta: 'scout', vyer: [] }, { yta: 'scout', vyer: 'chef' }, { yta: 'scout', vyer: ['agare'] },
    { yta: 'scout', vyer: ['chef', 'chef'] }, { yta: 'scout', vyer: ['chef', 1] }, { yta: 'operator', vyer: ['chef'] }, { yta: 'okand', vyer: [] },
    { yta: ['player'], vyer: [] }, { yta: 'player', vyer: [], till: 'https://ond.example' },
  ];
  for (const ra of fel) {
    assert.equal(lasInloggad(ra), null, JSON.stringify(ra));
    const { lagen, sidor, klicka } = formular(() => json(ra));
    await klicka();
    assert.deepEqual([sidor, lagen.at(-1)], [[], { laddar: false, fel: { ok: false, kod: 'okant' } }]);
  }
});
