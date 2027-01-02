import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { LOSENORD } from '@scout/grund-konton/regler';
import { registreringsfel } from '../../../../texter/fel/konto.ts';
import { type Registreringslage, skapaRegistrering } from '../skicka.ts';

const HEMLIGT = ' hemligt lösenord ';
type Svara = () => Response | Promise<Response>;
type Val = { oppen?: boolean; bolag?: string | null; till?: string | null };

const json = (data: unknown, status = 200, huvuden: Record<string, string> = {}) => Response.json(data, { status, headers: huvuden });
const spelare = () => json({ yta: 'player', vyer: [] });
const LADDAR: Registreringslage = { laddar: true, brist: null, fel: null };

/** Formuläret utan webbläsare: fälten, det som ritades, sidorna man skickades till och anropen, med fältens innehåll när de gick. */
function formular(svara: Svara, { oppen = true, bolag = 'provbolaget', till = '/provbolaget?bord=ett' }: Val = {}) {
  const losenord = { value: HEMLIGT };
  const upprepat = { value: HEMLIGT };
  const lagen: Registreringslage[] = [];
  const sidor: string[] = [];
  const anrop: { vag: string; kropp: unknown; falten: string }[] = [];
  const registrering = skapaRegistrering({
    visa: (lage) => void lagen.push(lage),
    ga: (adress) => void sidor.push(adress),
    bolag,
    till,
    hamta: async (vag, val) => {
      anrop.push({ vag: String(vag), kropp: JSON.parse(String(val?.body)), falten: losenord.value + upprepat.value });
      return svara();
    },
  });
  const lamna = oppen ? registrering.oppna() : () => {};
  const fyll = (ett = HEMLIGT, tva = ett) => {
    losenord.value = ett;
    upprepat.value = tva;
  };
  const klicka = (namn = 'ny.spelare') => registrering.registrera({ namn, losenord, upprepat });
  return { losenord, upprepat, lagen, sidor, anrop, registrering, lamna, fyll, klicka };
}

/** Ett svar som väntar tills provet släpper det. */
function vantande(svar: Svara) {
  let slapp = () => {};
  const vantan = new Promise<void>((klar) => {
    slapp = klar;
  });
  return { slapp: () => slapp(), svara: async () => vantan.then(svar) };
}

// player-registration rad 208.
test('det som inte duger stoppas före anropet, med felet vid rätt fält och det skrivna kvar', async () => {
  const { min, max } = LOSENORD.player;
  const bra = 'x'.repeat(min);
  for (const [namn, ett, tva, brist] of [
    ['', bra, bra, 'namn'], ['ab', bra, bra, 'namn'], ['a'.repeat(33), bra, bra, 'namn'], ['ny spelare', bra, bra, 'namn'], ['.ny', bra, bra, 'namn'],
    ['ny@exempel.test', bra, bra, 'namn'], ['ab', 'kort', 'annat', 'namn'],
    ['nya', 'x'.repeat(min - 1), 'x'.repeat(min - 1), 'losenord'], ['nya', 'x'.repeat(max + 1), 'x'.repeat(max + 1), 'losenord'],
    ['nya', 'kort', 'annat', 'losenord'], ['nya', bra, `${bra}x`, 'upprepat'], ['nya', bra, '', 'upprepat'], ['nya', bra, bra.toUpperCase(), 'upprepat'],
  ] as const) {
    const { losenord, upprepat, lagen, sidor, anrop, fyll, klicka } = formular(spelare);
    fyll(ett, tva);
    await klicka(namn);
    assert.deepEqual([anrop, sidor, lagen], [[], [], [{ laddar: false, brist, fel: null }]], `${namn} ${ett.length} ${tva.length}`);
    assert.deepEqual([losenord.value, upprepat.value], [ett, tva]);
  }
});

test('efter en rättad brist går anropet iväg, och felet vid fältet försvinner', async () => {
  const { lagen, sidor, anrop, fyll, klicka } = formular(spelare);
  fyll(HEMLIGT, 'något annat');
  await klicka();
  fyll();
  await klicka('  Ny.Spelare ');
  assert.equal(anrop.length, 1);
  assert.deepEqual(lagen, [{ laddar: false, brist: 'upprepat', fel: null }, LADDAR]);
  assert.deepEqual(sidor, ['/provbolaget?bord=ett']);
});

// player-registration rad 225.
test('båda lösenorden är borta ur fälten innan anropet går, och upprepningen skickas aldrig', async () => {
  const { losenord, upprepat, anrop, klicka } = formular(spelare);
  await klicka();
  assert.deepEqual([losenord.value, upprepat.value], ['', '']);
  assert.deepEqual(anrop, [
    { vag: '/api/konto/registrera?bolag=provbolaget', kropp: { namn: 'ny.spelare', losenord: HEMLIGT }, falten: '' },
  ]);
});

test('bolaget står i ruttens adress, och Scout är ingen fråga alls', async () => {
  for (const [bolag, vag] of [
    [null, '/api/konto/registrera'],
    ['provbolaget', '/api/konto/registrera?bolag=provbolaget'],
    // Ett felskrivet bolag får aldrig bli Scout på vägen: servern ska få säga nej.
    ['', '/api/konto/registrera?bolag='],
    ['a&bolag=b', '/api/konto/registrera?bolag=a%26bolag%3Db'],
  ] as const) {
    const { anrop, klicka } = formular(spelare, { bolag });
    await klicka();
    assert.deepEqual(anrop.map((ett) => ett.vag), [vag]);
  }
});

test('två snabba tryck ger ett anrop, och efter ett ja går inget mer iväg medan sidan byts', async () => {
  const { slapp, svara } = vantande(spelare);
  const { lagen, sidor, anrop, fyll, klicka } = formular(svara);
  const forsta = klicka();
  fyll();
  const andra = klicka();
  slapp();
  await Promise.all([forsta, andra]);
  fyll();
  await klicka();
  assert.equal(anrop.length, 1);
  assert.deepEqual(sidor, ['/provbolaget?bord=ett']);
  // Knappen laddar fortfarande: ingen ritning efter den första.
  assert.deepEqual(lagen, [LADDAR]);
});

// player-registration rad 252.
test('ett nej eller ett oklart svar stannar på sidan, utan omförsök och utan serverns text', async () => {
  const svaren: readonly (readonly [Svara, object])[] = [
    [() => json({ kod: 'upptaget', text: 'PRIVAT' }, 409), { kod: 'upptaget' }],
    [() => json({ kod: 'saknas', bolag: 'PRIVAT' }, 404), { kod: 'saknas' }],
    [() => json({ kod: 'for_manga' }, 429, { 'Retry-After': '1750' }), { kod: 'for_manga', vanta: 1750 }],
    [() => json({ kod: 'lagring' }, 503), { kod: 'okant' }],
    [() => new Response('PRIVAT', { status: 502 }), { kod: 'okant' }],
    [() => Promise.reject(new Error('PRIVAT')), { kod: 'okant' }],
    // Ett konto på en annan yta, eller ett svar med mer i, är inget nytt spelarkonto.
    [() => json({ yta: 'operator', vyer: [] }), { kod: 'okant' }],
    [() => json({ yta: 'scout', vyer: ['chef'] }), { kod: 'okant' }],
    [() => json({ yta: 'player', vyer: [], saldo: 1 }), { kod: 'okant' }],
  ];
  for (const [svar, nej] of svaren) {
    const { losenord, upprepat, lagen, sidor, anrop, klicka } = formular(svar);
    await klicka();
    assert.deepEqual([anrop.length, sidor], [1, []]);
    assert.deepEqual(lagen, [LADDAR, { laddar: false, brist: null, fel: { ok: false, ...nej } }]);
    assert.deepEqual([losenord.value, upprepat.value], ['', '']);
  }
});

test('är namnet upptaget efter ett oklart svar står det att kontot kan finnas, aldrig att välja ett annat', async () => {
  const upptaget = () => json({ kod: 'upptaget' }, 409);
  const oklara: readonly Svara[] = [() => Promise.reject(new Error('bruten')), () => new Response('', { status: 502 }), () => json({ kod: 'lagring' }, 503)];
  for (const oklart of oklara) {
    // I tur och ordning. Ett annat nej däremellan får inte glömma det oklara försöket.
    const svaren = [oklart, () => json({ kod: 'for_manga' }, 429), upptaget, upptaget, upptaget];
    const { lagen, anrop, fyll, klicka } = formular(() => svaren.shift()!());
    for (const namn of ['ny.spelare', 'ny.spelare', ' Ny.Spelare ', 'ny.spelare', 'annan.spelare']) {
      fyll();
      await klicka(namn);
    }
    assert.equal(anrop.length, 5);
    assert.deepEqual(lagen.flatMap(({ fel }) => fel?.kod ?? []), ['okant', 'for_manga', 'okant', 'okant', 'upptaget']);
  }
});

test('tappas svaret och sidan laddas om säger samma namn att logga in, aldrig att välja ett annat', async () => {
  const konton = new Set<string>();
  const svara = () => {
    if (konton.has('ny.spelare')) return json({ kod: 'upptaget' }, 409);
    konton.add('ny.spelare');
    throw new Error('Kontot är sparat, och svaret är borta.');
  };
  await formular(svara).klicka();
  // Omladdningen: en ny sida, som inte minns det oklara försöket.
  const { lagen, sidor, klicka } = formular(svara);
  await klicka();
  const fel = lagen.at(-1)?.fel;
  assert.ok(fel);
  assert.deepEqual([fel.kod, sidor], ['upptaget', []]);
  assert.match(registreringsfel(fel, 'sv'), /^Namnet är upptaget\. .*logga in/);
  assert.match(registreringsfel(fel, 'en'), /^That name is taken\. .*logging in/);
  assert.doesNotMatch(`${registreringsfel(fel, 'sv')} ${registreringsfel(fel, 'en')}`, /ett annat|another|choose/i);
});

test('felet vid ett upptaget namn har länken till inloggningen, med samma återväg som resten av sidan', () => {
  const [sidan, formularet] = ['../page.tsx', '../formular.tsx'].map((fil) => readFileSync(join(import.meta.dirname, fil), 'utf8')) as [string, string];
  const namnfaltet = /<Falt\s+ref=\{namn\}.*?\sname="namn"/s.exec(formularet)?.[0] ?? '';
  assert.match(namnfaltet, /upptaget \? .*registreringsfel\(fel, sprak\).*<Link [^>]*href=\{inloggningen\}[^>]*>\s*\{ord\.loggaIn\}/s);
  // Varje länk i formuläret går till adressen som sidan räknade ut.
  assert.deepEqual([...formularet.matchAll(/href=(\{[^}]*\})/g)].map(([, mal]) => mal), ['{inloggningen}', '{inloggningen}']);
  assert.match(sidan, /const inloggningen = `\/logga-in\?\$\{new URLSearchParams\(\{ till \}\)\}`/);
  for (const del of [/<Formular [^>]*inloggningen=\{inloggningen\}/, /<Link href=\{inloggningen\}/]) assert.match(sidan, del);
});

test('ett sent svar efter att sidan lämnats gör ingenting', async () => {
  for (const svar of [spelare, () => json({ kod: 'upptaget' }, 409)]) {
    const { slapp, svara } = vantande(svar);
    const { lagen, sidor, klicka, lamna } = formular(svara);
    const forsok = klicka();
    lamna();
    slapp();
    await forsok;
    assert.deepEqual([sidor, lagen], [[], [LADDAR]]);
  }
});

test('innan sidan är levande skickas ingenting, och det som är skrivet står kvar', async () => {
  const { losenord, lagen, anrop, registrering, klicka } = formular(spelare, { oppen: false });
  await klicka();
  assert.deepEqual([anrop.length, lagen.length, losenord.value], [0, 0, HEMLIGT]);
  registrering.oppna();
  await klicka();
  assert.equal(anrop.length, 1);
});

test('återvägen följs bara till en egen sida som en spelare får se, annars till lobbyn', async () => {
  const mal = async (till: string | null) => {
    const { sidor, klicka } = formular(spelare, { till });
    await klicka();
    return sidor;
  };
  for (const till of ['/lobby', '/lobby?bolag=provbolaget&bord=ett', '/provbolaget']) assert.deepEqual(await mal(till), [till]);
  for (const till of [null, '//ond.example/lobby', 'https://ond.example', '/\\ond.example', '/chef', '/studio', '/spelbolag', '/', '/logga-in/registrera']) {
    assert.deepEqual(await mal(till), ['/lobby'], String(till));
  }
});
