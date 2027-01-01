import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FELKODER, JOBBLAGEN } from '@scout/grund-jobb/typer';
import type { Jobbsvar } from '../../jobbrutter.ts';
// Läses för sin krok: utan den kan Node inte läsa jobbrad.tsx.
import '../../prov/rita.ts';
import { jobb as ord } from '../../texter/jobb.ts';
import { fjardedel, foljJobb, type Jobbnytt, type Jobbuppgift, jobbvisning, medFramsteg } from '../jobblage.ts';

const KOAT: Jobbuppgift = { id: 'jobb-1', typ: 'ta-emot-docka', lage: 'queued', framsteg: null, fel: null, avbryts: false, skapad: '2027-01-01T00:00:00.000Z', slut: null };
const PAGAR: Jobbuppgift = { ...KOAT, lage: 'running', framsteg: { steg: 'laser', tal: { filer: 2 } } };
const KLART: Jobbuppgift = { ...KOAT, lage: 'succeeded', slut: '2027-01-01T00:01:00.000Z' };

test('varje läge har sitt ord, varje felkod sin mening, och knapparna finns bara när de gör något', () => {
  const alla = JOBBLAGEN.map((lage) => ({ lage, ...jobbvisning({ ...KOAT, lage }, null) }));
  assert.deepEqual(alla.map((en) => en.ord), ['Väntar', 'Pågår', 'Klart', 'Gick inte', 'Avbrutet']);
  assert.deepEqual(alla.filter(({ avbryt }) => avbryt).map(({ lage }) => lage), ['queued', 'running']);
  assert.deepEqual(alla.filter(({ igen }) => igen).map(({ lage }) => lage), ['failed', 'cancelled']);

  const meningar = FELKODER.map((fel) => jobbvisning({ ...KOAT, lage: 'failed', fel }, null).rad);
  assert.equal(new Set(meningar).size, FELKODER.length);
  for (const mening of meningar) assert.match(mening ?? '', /^\p{Lu}.+\.$/u);
  // Ett försök som gjordes om är inget fel än, och ett begärt avbrott går inte att begära igen.
  assert.deepEqual(jobbvisning({ ...KOAT, fel: 'lagring' }, null), { ton: 'neutral', ord: 'Väntar', rad: ord.forsokTill, slut: false, avbryt: true, igen: false });
  assert.deepEqual(jobbvisning({ ...PAGAR, avbryts: true }, null), { ton: 'neutral', ord: 'Avbryts', rad: null, slut: false, avbryt: false, igen: false });
});

test('raden säger strax bara den första minuten i kön, aldrig efter ett fel eller när jobbet har kommit igång', () => {
  const skapad = Date.parse(KOAT.skapad);
  const raden = (byt: Partial<Jobbuppgift>, efterMs: number | null) => jobbvisning({ ...KOAT, ...byt }, efterMs === null ? null : skapad + efterMs).rad;
  for (const efter of [null, 0, 60_000]) assert.equal(raden({}, efter), ord.borjar, String(efter));
  assert.equal(raden({}, 60_001), ord.iKo);
  // Efter ett försök som inte gick kan nästa dröja en kvart.
  for (const efter of [null, 0, 900_000]) assert.equal(raden({ fel: 'lagring' }, efter), ord.forsokTill, String(efter));
  // Lämnat tillbaka med ett framsteg: då säger sidans egna rader vad som väntas in.
  for (const lage of ['queued', 'running'] as const) assert.equal(raden({ lage, framsteg: PAGAR.framsteg }, 900_000), null, lage);
  assert.equal(raden({ lage: 'running' }, 900_000), null);
});

test('det senaste framsteget står kvar när jobbet hämtas igen, och ett nytt tar över', () => {
  assert.deepEqual(medFramsteg({ ...PAGAR, framsteg: null }, PAGAR), PAGAR);
  assert.deepEqual(medFramsteg({ ...KOAT, fel: 'lagring' }, PAGAR), { ...KOAT, fel: 'lagring', framsteg: PAGAR.framsteg });
  const nytt = { ...PAGAR, framsteg: { steg: 'laser', tal: { filer: 1 } } };
  assert.deepEqual(medFramsteg(nytt, PAGAR), nytt);
  assert.deepEqual(medFramsteg(KOAT, KOAT), KOAT);
});

type Svarare = () => Response;
const svara = (jobb: unknown, status = 200): Svarare => () => Response.json({ jobb }, { status });
const nej = (status: number, kod: string): Svarare => () => Response.json({ kod }, { status });
const brutet: Svarare = () => {
  throw new TypeError('nätet bröts');
};

/** Följer jobbet mot en påhittad server tills frågorna slutar av sig själva. Med stangVid stängs sidan i den pausen. */
async function folj(svaren: Svarare[], stangVid = Infinity) {
  const anrop: string[] = [];
  const pauser: number[] = [];
  const visat: Jobbnytt[] = [];
  await new Promise<void>((slut) => {
    const stang = foljJobb('jobb-1', {
      visa: (nytt) => void visat.push(nytt),
      hamta: (vag, val) => {
        anrop.push(`${val?.method} ${String(vag)}`);
        // Den sista frågan. Kommer det en till faller provet på antalet.
        if (anrop.length >= svaren.length) setImmediate(slut);
        return Promise.resolve().then(() => (svaren[anrop.length - 1] ?? svara(PAGAR))());
      },
      vanta: (ms) => {
        pauser.push(ms);
        if (pauser.length === stangVid) {
          stang();
          setImmediate(slut);
        }
        return pauser.length > 20 ? new Promise(() => {}) : Promise.resolve();
      },
    });
  });
  await new Promise((klar) => setImmediate(klar));
  return { anrop, pauser, visat };
}

test('frågorna slutar när jobbet är slut, när servern säger nej och när sidan stängs, och kommer glesare efter ett fel', async () => {
  const vag = 'GET /studio/api/jobb/jobb-1';
  const helt = await folj([svara(KOAT), svara(PAGAR), svara(KLART)]);
  assert.deepEqual(helt.anrop, [vag, vag, vag]);
  assert.deepEqual(helt.pauser, [1_000, 3_000, 3_000]);
  assert.deepEqual(helt.visat, [KOAT, PAGAR, KLART].map((jobb) => ({ jobb, kontakt: 'finns' })));

  // Utan svar dubblas pausen, till högst en halv minut. Ett svar gör den kort igen. En annans jobb är inget svar.
  const annans: Jobbsvar['jobb'] = { ...KLART, id: 'jobb-2' };
  const trogt = await folj([brutet, nej(503, 'databas'), svara(annans), svara({ ...KOAT, lage: 'nytt-lage' }), brutet, svara(PAGAR), svara({ ...KOAT, lage: 'failed', fel: 'ny-kod' })]);
  assert.deepEqual(trogt.pauser, [1_000, 6_000, 12_000, 24_000, 30_000, 30_000, 3_000]);
  assert.deepEqual(trogt.visat.map(({ kontakt }) => kontakt), ['tappad', 'tappad', 'tappad', 'tappad', 'tappad', 'finns', 'finns']);
  assert.deepEqual(trogt.visat.at(-1)?.jobb?.fel, 'okant');

  for (const [svarare, kontakt] of [[nej(401, 'ej_inloggad'), 'utloggad'], [nej(404, 'saknas'), 'borta'], [nej(403, 'nekad'), 'borta']] as const) {
    const { anrop, visat } = await folj([svarare]);
    assert.deepEqual([anrop.length, visat], [1, [{ jobb: null, kontakt }]]);
  }

  const stangd = await folj([svara(PAGAR), svara(PAGAR), svara(PAGAR)], 2);
  assert.deepEqual([stangd.anrop.length, stangd.visat.length], [1, 1]);
});

test('en mening per passerad fjärdedel, aldrig att allt är klart, och sidans egna felord går före de vanliga', () => {
  const sagt = (alla: number) => Array.from({ length: alla + 1 }, (_, klara) => fjardedel({ klara, alla }));
  const [en, tva, tre] = ord.fjardedelar;
  assert.deepEqual(sagt(8), [null, null, en, en, tva, tva, tre, tre, tre]);
  assert.deepEqual([...new Set(sagt(74))], [null, en, tva, tre], 'tre besked på 74 steg');
  assert.deepEqual([sagt(1), sagt(3)], [[null, tre], [null, en, tva, tre]]);
  assert.deepEqual(sagt(0), [null]);

  const raden = (fel: Jobbuppgift['fel'], lage: Jobbuppgift['lage'] = 'failed') => jobbvisning({ ...KOAT, lage, fel }, null, { underlag: 'Sidans ord.', okant: 'Sidans okända.' }).rad;
  assert.deepEqual([raden('underlag'), raden(null), raden('lagring')], ['Sidans ord.', 'Sidans okända.', ord.fel.lagring]);
  assert.equal(raden('underlag', 'queued'), ord.forsokTill, 'ett försök som görs om är inget fel än');
});

test('mätaren och talet ligger utanför det som läses upp, och utan mätaren ritas raderna där som förut', async () => {
  const { Jobbrad } = await import('../jobbrad.tsx');
  const rita = (jobb: Jobbuppgift, mataren?: Parameters<typeof Jobbrad>[0]['mataren']): { html: string; upplast: string } => {
    const html = renderToStaticMarkup(createElement(Jobbrad, { jobb, rubrik: 'Provet', rader: ({ tal }) => [`${tal.filer} filer kvar.`], ...(mataren && { mataren }) }));
    return { html, upplast: /<div aria-live="polite"[^>]*>(.*?)<\/div>/s.exec(html)![1]! };
  };
  const halvvags = () => ({ klara: 5, alla: 10, rad: '5 av 10' });
  const med = rita(PAGAR, halvvags);
  const progress = /<progress [^>]*>/.exec(med.html)?.[0] ?? '';
  for (const del of [`aria-label="${ord.matare}"`, 'aria-valuetext="5 av 10"', 'value="5"', 'max="10"']) assert.ok(progress.includes(` ${del}`), del);
  assert.match(med.html, /<span aria-hidden="true"[^>]*>5 av 10<\/span>/);
  assert.equal(med.upplast.replaceAll(/<[^>]+>/g, ''), ord.fjardedelar[1], 'bara meningen, varken talet eller raderna');

  // Ett framsteg som mätaren inte känner, och en sida utan mätare: raderna som förut.
  for (const utan of [rita(PAGAR, () => null), rita(PAGAR)]) {
    assert.doesNotMatch(utan.html, /<progress/);
    assert.match(utan.upplast, /<li>2 filer kvar\.<\/li>/);
  }
  // Innan jobbet har börjat och när det är slut finns inget att mäta.
  for (const jobb of [KOAT, KLART, { ...PAGAR, lage: 'cancelled' } satisfies Jobbuppgift]) assert.doesNotMatch(rita(jobb, halvvags).html, /<progress/, jobb.lage);
});
