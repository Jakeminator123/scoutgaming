import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FELKODER, JOBBLAGEN } from '@scout/grund-jobb/typer';
import type { Jobbsvar } from '../../jobbrutter.ts';
import { jobb as ord } from '../../texter/jobb.ts';
import { foljJobb, type Jobbnytt, type Jobbuppgift, jobbvisning, medFramsteg } from '../jobblage.ts';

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
