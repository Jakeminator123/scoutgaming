import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kapning } from '../../../../../tagningen.ts';
import { tagning } from '../../../../../texter/tagning.ts';
import { forutFor, gorKlippen, ingetNytt } from '../klippsvar.ts';

const FRAGA = { dealer: 'dealer-1', sedd: 3 };
const FRAGAN = ['POST', '/studio/api/tagningar/tagning-1/klipp', FRAGA];

/** Svarar med listans svar i tur och ordning. Null är ett tappat svar. */
function servern(...svar: (readonly [number, unknown] | null)[]) {
  const fragor: unknown[] = [];
  const hamta = (async (adress: string, { method, body }: RequestInit) => {
    fragor.push([method, adress, JSON.parse(String(body))]);
    const nasta = svar[fragor.length - 1];
    if (!nasta) throw new TypeError('nätet');
    return Response.json(nasta[1], { status: nasta[0] });
  }) as unknown as typeof fetch;
  return { hamta, fragor };
}

test('köat och redan gjort är båda ett ja, och ett tappat svar ger samma fråga en gång till', async () => {
  for (const svaret of [{ jobb: 'jobb-1' }, { klart: true }]) {
    assert.deepEqual(await gorKlippen('tagning-1', FRAGA, servern([200, svaret]).hamta), { lage: 'tagen' });
  }
  const andra = servern(null, [200, { jobb: 'jobb-1' }]);
  assert.deepEqual(await gorKlippen('tagning-1', FRAGA, andra.hamta), { lage: 'tagen' });
  assert.deepEqual(andra.fragor, [FRAGAN, FRAGAN]);
  // Ett svar med fel form är inget ja.
  for (const aldrig of [servern([500, {}], null, [200, { klart: true }]), servern([200, { klart: false }], [200, {}])]) {
    assert.deepEqual(await gorKlippen('tagning-1', FRAGA, aldrig.hamta), { lage: 'fel', fel: 'oklart' });
    assert.equal(aldrig.fragor.length, 2);
  }
});

test('ett nej frågas inte om, och varje kod får sin egen mening', async () => {
  for (const [kod, fel] of [
    ['inaktuell', 'inaktuell'], ['saknas', 'borta'], ['ogiltig_data', 'hinder'], ['pagar_redan', 'pagar'], ['avbryts', 'pagar'], ['nekad', 'nekad'],
    ['samtycke_saknas', 'samtycke'], ['ej_inloggad', 'utloggad'], ['toString', 'gick_inte'],
  ] as const) {
    const { hamta, fragor } = servern([409, { kod }], [200, { klart: true }]);
    assert.deepEqual(await gorKlippen('tagning-1', FRAGA, hamta), { lage: 'fel', fel }, kod);
    assert.equal(fragor.length, 1, kod);
    assert.ok(tagning.klippen.fel[fel].length > 0, kod);
  }
  assert.equal(tagning.klippen.fel.inaktuell, tagning.strecken.fel.inaktuell, 'samma besked som när två sparar strecken samtidigt');
});

test('ett tryck som inte gav något nytt säger det, men inte medan arbetet pågår, när det gick fel eller när ett klipp kom till', () => {
  const laget = (id: string, lage: 'queued' | 'running' | 'succeeded' | 'failed', rader: Kapning['rader']): Kapning =>
    ({ hinder: null, klart: false, rader, jobb: { id, typ: 'kapa-tagning', lage, framsteg: null, fel: null, avbryts: false, skapad: '2027-01-01T00:00:00.000Z', slut: null } });
  const utan = [{ led: 1, granskning: 'ny', skal: null }, { led: 2, granskning: null, skal: 'utan-spar' }] as const;
  const forst = laget('a', 'succeeded', utan);
  const forut = forutFor(forst);
  assert.equal(ingetNytt(null, forst), false, 'ingen har tryckt');
  assert.equal(ingetNytt(forut, forst), false, 'sidan är inte omläst än');
  assert.deepEqual((['queued', 'running', 'failed', 'succeeded'] as const).map((lage) => ingetNytt(forut, laget('b', lage, utan))), [false, false, false, true]);
  assert.equal(ingetNytt(forut, laget('b', 'succeeded', [utan[0], { led: 2, granskning: 'ny', skal: null }])), false);
  assert.equal(forutFor(laget('a', 'failed', utan)), null, 'efter ett fel är varje klart arbete nytt');
});
