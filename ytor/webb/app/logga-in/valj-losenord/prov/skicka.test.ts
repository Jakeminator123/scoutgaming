import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { LOSENORD } from '@scout/grund-konton/regler';
import { losenordsfel } from '../../../../texter/fel/konto.ts';
import { glomtvag, inloggningsvag } from '../../lank.ts';
import { skapaLosenordsval, type Valjlage } from '../skicka.ts';

const HEMLIGT = ' hemligt lösenord ';
const NYCKEL = 'b'.repeat(43);
type Svara = () => Response | Promise<Response>;

const json = (data: unknown, status = 200, huvuden: Record<string, string> = {}) => Response.json(data, { status, headers: huvuden });
const ja = () => json({ ok: true });
const slut = () => json({ kod: 'saknas' }, 404);
const LADDAR: Valjlage = { laddar: true, brist: null, fel: null, klart: false };
const KLART: Valjlage = { laddar: false, brist: null, fel: null, klart: true };

/** Formuläret utan webbläsare: fälten, det som ritades och anropen, med fältens innehåll när de gick. */
function formular(svara: Svara, { oppen = true } = {}) {
  const losenord = { value: HEMLIGT };
  const upprepat = { value: HEMLIGT };
  const lagen: Valjlage[] = [];
  const anrop: { vag: string; kropp: unknown; falten: string }[] = [];
  const val = skapaLosenordsval({
    nyckel: NYCKEL,
    visa: (lage) => void lagen.push(lage),
    hamta: async (vag, { body } = {}) => {
      anrop.push({ vag: String(vag), kropp: JSON.parse(String(body)), falten: losenord.value + upprepat.value });
      return svara();
    },
  });
  const fyll = (ett = HEMLIGT, tva = ett) => {
    losenord.value = ett;
    upprepat.value = tva;
  };
  return { losenord, upprepat, lagen, anrop, val, fyll, klicka: () => val.valj({ losenord, upprepat }), lamna: oppen ? val.oppna() : () => {} };
}

/** Ett svar som väntar tills provet släpper det. */
function vantande(svar: Svara) {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { slapp: resolve, svara: async () => promise.then(svar) };
}

// partner-set-password rad 272 och studio-login rad 56.
test('koden och lösenordet går till rutten, fälten är tomma före anropet, och varken kod eller lösenord syns i läget', async () => {
  const { losenord, upprepat, lagen, anrop, klicka } = formular(ja);
  await klicka();
  // Upprepningen stannar på sidan.
  assert.deepEqual(anrop, [{ vag: '/api/konto/valj-losenord', kropp: { nyckel: NYCKEL, losenord: HEMLIGT }, falten: '' }]);
  assert.deepEqual([losenord.value, upprepat.value], ['', '']);
  assert.deepEqual(lagen, [LADDAR, KLART]);
  assert.doesNotMatch(JSON.stringify(lagen), new RegExp(`${NYCKEL}|hemligt`));
});

// studio-login rad 69.
test('det som inte duger stoppas före anropet, med felet vid rätt fält och det skrivna kvar', async () => {
  const { min, max } = LOSENORD.personal;
  const bra = 'x'.repeat(min);
  for (const [ett, tva, brist] of [
    ['x'.repeat(min - 1), 'x'.repeat(min - 1), 'losenord'], ['x'.repeat(max + 1), 'x'.repeat(max + 1), 'losenord'], ['kort', 'annat', 'losenord'],
    [`${bra}\t`, `${bra}\t`, 'losenord'], [bra, `${bra}x`, 'upprepat'], [bra, '', 'upprepat'], [bra, bra.toUpperCase(), 'upprepat'],
  ] as const) {
    const { losenord, upprepat, lagen, anrop, fyll, klicka } = formular(ja);
    fyll(ett, tva);
    await klicka();
    assert.deepEqual([anrop, lagen], [[], [{ laddar: false, brist, fel: null, klart: false }]]);
    assert.deepEqual([losenord.value, upprepat.value], [ett, tva]);
    // Rättat går det iväg, och felet vid fältet försvinner.
    fyll('x'.repeat(max));
    await klicka();
    assert.deepEqual([anrop.length, lagen.slice(1)], [1, [LADDAR, KLART]]);
  }
});

test('två snabba tryck ger ett anrop, och efter ett ja går inget mer iväg', async () => {
  const { slapp, svara } = vantande(ja);
  const { lagen, anrop, fyll, klicka } = formular(svara);
  const forsta = klicka();
  fyll();
  const andra = klicka();
  slapp();
  await Promise.all([forsta, andra]);
  fyll();
  await klicka();
  assert.equal(anrop.length, 1);
  assert.deepEqual(lagen, [LADDAR, KLART]);
});

// studio-login-client rad 51.
test('ett nej eller ett oklart svar ger ett anrop, utan serverns text och med tomma fält', async () => {
  const svaren: readonly (readonly [Svara, object])[] = [
    [() => json({ kod: 'for_manga', text: 'PRIVAT' }, 429, { 'Retry-After': '840' }), { kod: 'for_manga', vanta: 840 }],
    [() => json({ kod: 'ogiltigt', text: 'PRIVAT' }, 422), { kod: 'ogiltigt' }],
    [() => json({ kod: 'saknas', konto: 'PRIVAT' }, 404), { kod: 'saknas' }],
    [() => json({ kod: 'lagring' }, 503), { kod: 'okant' }],
    [() => new Response('PRIVAT', { status: 502 }), { kod: 'okant' }],
    [() => Promise.reject(new Error('PRIVAT')), { kod: 'okant' }],
    [() => json({ ok: true, yta: 'operator' }), { kod: 'okant' }],
  ];
  for (const [svar, nej] of svaren) {
    const { losenord, upprepat, lagen, anrop, klicka } = formular(svar);
    await klicka();
    assert.equal(anrop.length, 1);
    assert.deepEqual(lagen, [LADDAR, { laddar: false, brist: null, fel: { ok: false, ...nej }, klart: false }]);
    assert.deepEqual([losenord.value, upprepat.value], ['', '']);
  }
});

test('en länk som är slut stänger formuläret, utom efter ett oklart svar: då kan lösenordet redan vara valt', async () => {
  const forManga = () => json({ kod: 'for_manga' }, 429);
  const kor = async (svaren: Svara[]) => {
    const tur = [...svaren];
    const { lagen, anrop, fyll, klicka } = formular(() => tur.shift()!());
    for (const _ of svaren) {
      fyll();
      await klicka();
    }
    return { koder: lagen.flatMap(({ laddar, klart, fel }) => (laddar ? [] : klart ? 'klart' : fel?.kod)), antal: anrop.length };
  };
  // Ett andra tryck skickar inget till en länk som är slut.
  assert.deepEqual(await kor([slut, ja]), { koder: ['saknas'], antal: 1 });
  for (const oklart of [() => Promise.reject(new Error('bruten')), () => json({ kod: 'lagring' }, 503)]) {
    // Ett annat nej däremellan får inte glömma det oklara försöket.
    assert.deepEqual(await kor([oklart, forManga, slut, slut]), { koder: ['okant', 'for_manga', 'okant', 'okant'], antal: 4 });
    assert.deepEqual(await kor([oklart, ja]), { koder: ['okant', 'klart'], antal: 2 });
  }
  assert.match(losenordsfel({ kod: 'okant' }, 'sv'), /kan redan vara valt\. Prova att logga in\./);
});

// studio-login rad 100.
test('innan sidan är levande skickas ingenting, och det som är skrivet står kvar', async () => {
  const { losenord, lagen, anrop, val, klicka } = formular(ja, { oppen: false });
  await klicka();
  assert.deepEqual([anrop, lagen, losenord.value], [[], [], HEMLIGT]);
  val.oppna();
  await klicka();
  assert.equal(anrop.length, 1);
});

test('ett sent svar efter att sidan lämnats ändrar ingenting', async () => {
  for (const svar of [ja, slut]) {
    const { slapp, svara } = vantande(svar);
    const { lagen, klicka, lamna } = formular(svara);
    const forsok = klicka();
    lamna();
    slapp();
    await forsok;
    assert.deepEqual(lagen, [LADDAR]);
  }
});

// studio-login rad 56 och 153. Resten av vägen prövas i Chrome, i prov/klick.
test('sidan läser koden en gång, och varje länk därifrån är en fast adress som laddar en ny sida', () => {
  const MAPPEN = join(import.meta.dirname, '..');
  const filer = readdirSync(MAPPEN).filter((fil) => fil.endsWith('.tsx'));
  const kod = filer.map((fil) => readFileSync(join(MAPPEN, fil), 'utf8')).join('\n');
  assert.doesNotMatch(kod, /next\/link|next\/navigation|useSearchParams|sessionStorage|localStorage/);
  assert.match(kod, /history\.replaceState\(null, '', window\.location\.pathname\)/);
  // Koden går in i formuläret och vidare till händelsen, aldrig till något som ritas.
  assert.deepEqual([...kod.matchAll(/\b[\w-]+=\{[^}]*nyckel[^}]*\}/g)].map(([del]) => del), ['nyckel={nyckel}']);
  assert.deepEqual([...new Set([...kod.matchAll(/href=(\S+)/g)].map(([, mal]) => mal))].sort(), ['{glomtvag(null)}', '{inloggningsvag(null)}']);
  assert.deepEqual([glomtvag(null), inloggningsvag(null)], ['/logga-in/glomt', '/logga-in?byt=ja']);
  // Ramen, rutan och beskedet delas med de andra sidorna. Härifrån är också deras länkar hela sidladdningar.
  assert.match(kod, /<Ram [^>]*\bhel>/);
  const delen = (fil: string) => readFileSync(join(MAPPEN, '..', fil), 'utf8');
  for (const fil of ['ruta.tsx', 'skickarad.tsx', 'stangt.tsx', 'dealern.ts']) assert.doesNotMatch(delen(fil), /next\/link|next\/navigation/, fil);
  assert.match(delen('ram.tsx'), /<Markesram [^>]*\bhel=\{hel\}/);
  assert.match(delen('stangt.tsx'), /<Beskedsida [^>]*\bhel>/);
  assert.match(delen('../../delar/markesram.tsx'), /\{hel \? \(\s*<a \{\.\.\.HEM\}>/);
});
