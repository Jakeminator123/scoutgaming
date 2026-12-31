// Profilen utan webbläsare: vad som skickas, vad svaret betyder och vem som kommer tillbaka hit efter inloggningen.
// Rutten mot en databas prövas i prov/klick/startat/sidan/uppgifterna.test.ts, och sidan i en webbläsare i spelaren.test.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Profil } from '@scout/grund-konton';
import { type Roll, vyerFor, ytaFor } from '@scout/grund-konton/regler';
import { avgorLage, type Inloggad, landning, start } from '../app/logga-in/tillbaka.ts';
import { skapaSparning, type Sparlage, sparfel, VILAR } from '../app/profil/spara.ts';
import { SIDOR } from '../sidor.ts';
import { feltext } from '../texter/fel/konto.ts';
import { profil as texter } from '../texter/spelare/profil.ts';

type Svara = () => Response | Promise<Response>;

const NY: Profil = { visningsnamn: 'Nya Namnet', sprak: 'en' };
const LADDAR: Sparlage = { ...VILAR, laddar: true };
const SPARAT: Sparlage = { ...VILAR, sparat: true };
const json = (data: unknown, status = 200, huvuden: Record<string, string> = {}) => Response.json(data, { status, headers: huvuden });
const ja = () => json(NY);
const fel = (kod: 'okant' | 'lagring'): Sparlage => ({ ...VILAR, fel: { ok: false, kod } });

/** Formuläret utan webbläsare: det som ritades, det som sidan fick veta var sparat, och anropen. */
function formular(svara: Svara = ja) {
  const lagen: Sparlage[] = [];
  const klara: Profil[] = [];
  const anrop: { vag: string; metod?: string; kropp: unknown }[] = [];
  const { spara } = skapaSparning({
    visa: (lage) => void lagen.push(lage),
    klar: (profil) => void klara.push(profil),
    hamta: async (vag, val) => {
      anrop.push({ vag: String(vag), metod: val?.method, kropp: JSON.parse(String(val?.body)) });
      return svara();
    },
  });
  return { lagen, klara, anrop, spara };
}

test('ett tryck skickar exakt namnet, städat, och språket, och sidan får det som servern sparade', async () => {
  const { lagen, klara, anrop, spara } = formular();
  await spara({ visningsnamn: '  Nya   Namnet ', sprak: 'en' });
  assert.deepEqual(anrop, [{ vag: '/api/spelare/profil', metod: 'PUT', kropp: NY }]);
  assert.deepEqual([lagen, klara], [[LADDAR, SPARAT], [NY]]);
});

test('två tryck i samma ögonblick ger ett anrop, och efter svaret går det att spara igen', async () => {
  const vantan = Promise.withResolvers<void>();
  const { lagen, klara, anrop, spara } = formular(() => vantan.promise.then(ja));
  const tryck = [spara(NY), spara({ visningsnamn: 'Något annat', sprak: 'sv' })];
  vantan.resolve();
  await Promise.all(tryck);
  assert.deepEqual(anrop.map(({ kropp }) => kropp), [NY]);
  assert.deepEqual([lagen, klara], [[LADDAR, SPARAT], [NY]]);
  await spara(NY);
  assert.equal(anrop.length, 2);
});

test('ett namn som inte duger skickas aldrig, och efter en rättning går det iväg', async () => {
  for (const visningsnamn of ['', ' ', 'A', ' A ', 'x'.repeat(41), 'Nya\u0000Namnet', 'Nya\nNamnet', 'Nya\u200bNamnet']) {
    const { lagen, klara, anrop, spara } = formular();
    await spara({ visningsnamn, sprak: 'sv' });
    assert.deepEqual([anrop, klara, lagen], [[], [], [{ ...VILAR, brist: true }]], JSON.stringify(visningsnamn));
    await spara(NY);
    assert.deepEqual([anrop.length, lagen.slice(1)], [1, [LADDAR, SPARAT]]);
  }
  // Gränserna som texten säger: 2 till 40 tecken.
  for (const visningsnamn of ['Bo', 'x'.repeat(40)]) {
    const { anrop, spara } = formular();
    await spara({ visningsnamn, sprak: 'sv' });
    assert.equal(anrop.length, 1, visningsnamn);
  }
  for (const { namn } of [texter.sv, texter.en]) for (const text of [namn.hjalp, namn.brist]) assert.match(text, /\b2 \p{L}+ 40\b/u);
});

test('ett oklart svar öppnar knappen, säger aldrig Sparat, och nästa tryck sparar', async () => {
  const oklara: readonly (readonly [string, Svara, 'okant' | 'lagring'])[] = [
    ['avbrott', () => Promise.reject(new Error('PRIVAT')), 'okant'],
    ['ingen kod', () => new Response('PRIVAT', { status: 502 }), 'okant'],
    ['okänd kod', () => json({ kod: 'PRIVAT' }, 500), 'okant'],
    ['bruten databas', () => json({ kod: 'lagring', text: 'PRIVAT' }, 503), 'lagring'],
    // Rätt status men fel form.
    ['tomt', () => new Response(null, { status: 204 }), 'okant'],
    ['ingen json', () => new Response('ok'), 'okant'],
    ['bara ok', () => json({ ok: true }), 'okant'],
    ['utan språk', () => json({ visningsnamn: NY.visningsnamn }), 'okant'],
    ['fel språk', () => json({ ...NY, sprak: 'de' }), 'okant'],
    ['namn som inte duger', () => json({ ...NY, visningsnamn: '' }), 'okant'],
    ['mer än profilen', () => json({ ...NY, saldo: 1 }), 'okant'],
  ];
  for (const [vad, svara, kod] of oklara) {
    const svaren = [svara, ja];
    const { lagen, klara, anrop, spara } = formular(() => svaren.shift()!());
    await spara(NY);
    assert.deepEqual([lagen, klara], [[LADDAR, fel(kod)], []], vad);
    assert.equal(sparfel({ kod }, 'sv'), 'Vi vet inte om det sparades. Tryck Spara igen.', vad);
    assert.equal(sparfel({ kod }, 'en'), 'We do not know if it was saved. Press Save again.', vad);
    await spara(NY);
    assert.deepEqual([anrop.length, lagen.slice(2), klara], [2, [LADDAR, SPARAT], [NY]], vad);
  }
  // Knappen heter som meningen säger.
  for (const ord of [texter.sv, texter.en]) assert.ok(ord.oklart.includes(ord.spara));
});

test('ett säkert nej har sin egen mening, och är aldrig ett oklart svar', async () => {
  for (const [kod, status] of [['ej_inloggad', 401], ['nekad', 403], ['ogiltigt', 422], ['for_manga', 429]] as const) {
    const { lagen, klara, spara } = formular(() => json({ kod, text: 'PRIVAT' }, status));
    await spara(NY);
    assert.deepEqual([lagen, klara], [[LADDAR, { ...VILAR, fel: { ok: false, kod } }], []], kod);
    for (const sprak of ['sv', 'en'] as const) {
      assert.equal(sparfel({ kod }, sprak), feltext({ kod }, sprak));
      assert.notEqual(sparfel({ kod }, sprak), texter[sprak].oklart);
    }
  }
});

// player-profile rad 30: namnet och språket går att ändra, saldot aldrig, och det finns en enda huvudknapp.
test('formuläret har två val och en knapp, och får varken saldo, valuta eller id', () => {
  const kod = (fil: string) => readFileSync(join(import.meta.dirname, '../app/profil', fil), 'utf8');
  const formularet = kod('formular.tsx');
  const antal = (monster: RegExp) => formularet.match(monster)?.length ?? 0;
  assert.deepEqual([antal(/<Falt\b/g), antal(/<Segment\b/g), antal(/<(?:input|select|textarea|Rullista|Reglage)\b/g)], [1, 1, 0]);
  assert.deepEqual([antal(/type="submit"/g), antal(/slag="primar"/g)], [1, 1]);
  assert.doesNotMatch(formularet, /saldo|valuta|kontoId|spelarId/i);
  // Sidan skickar bara de två till webbläsarens del.
  assert.deepEqual(/<Formular ([^>]*)\/>/.exec(kod('page.tsx'))?.[1]?.match(/\w+(?==)/g), ['visningsnamn', 'sprak']);
});

test('till profilen och historiken kommer en spelare tillbaka efter inloggningen, och ingen annan', () => {
  const konto = (roll: Roll): Inloggad => ({ yta: ytaFor(roll)!, vyer: vyerFor(roll) });
  const stangd = { studion: false };
  const lage = (till: string, ...roller: Roll[]) => avgorLage({ klar: true, till, inne: roller.map(konto), ...stangd });
  for (const till of ['/profil', '/historik']) {
    assert.deepEqual(SIDOR.find(({ vag }) => vag === till)?.skydd, { yta: 'player' }, till);
    assert.equal(landning(konto('player'), till, stangd), till);
    assert.equal(landning(konto('player'), `${till}?spelare=x`, stangd), till, 'en okänd fråga följer inte med');
    assert.deepEqual(lage(till, 'player'), { slag: 'vidare', till });
    assert.deepEqual(lage(till), { slag: 'formular' });
    for (const roll of ['admin', 'chief', 'developer', 'operator'] as const) {
      assert.equal(landning(konto(roll), till, stangd), start(konto(roll), stangd), `${roll} ${till}`);
      assert.deepEqual(lage(till, roll), { slag: 'formular' }, `${roll} ${till}`);
      assert.deepEqual(lage(till, roll, 'player'), { slag: 'vidare', till }, `${roll} och spelare ${till}`);
    }
    for (const ond of [`/${till}`, `${till}/`, `${till}/annan`, `${till}#x`, `https://ond.example${till}`]) {
      assert.equal(landning(konto('player'), ond, stangd), '/lobby', ond);
    }
  }
});
