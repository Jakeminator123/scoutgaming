// Frågorna bakom knapparna, utan React: bara serverns eget ja räknas, ett tappat svar frågas om en gång, och varje nej har sin mening.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dealrar as ord } from '../../../../../texter/dealrar.ts';
import { bytDealerlage, raderaDealern } from '../dealertryck.ts';

const DEALER = '00000000-0000-4000-8000-0000000000d1';
const JA = { raderad: true, filer: 3 };

/** En server som svarar i tur och ordning. 'tappat' är ett svar som aldrig kommer fram. */
function servern(...svaren: readonly (readonly [number, unknown] | 'tappat')[]) {
  const fragor: unknown[] = [];
  const vantat: number[] = [];
  const hamta = (async (vag, val) => {
    fragor.push([vag, val?.method, val?.body]);
    const svar = svaren[fragor.length - 1];
    assert.ok(svar, 'en fråga för mycket');
    if (svar === 'tappat') throw new TypeError('nätet');
    return Response.json(svar[1], { status: svar[0] });
  }) as typeof fetch;
  return { fragor, vantat, val: { hamta, vanta: async (ms: number) => void vantat.push(ms) } };
}

test('läget: bara serverns eget läge är ett ja, och frågan är densamma för Ta ur och Ta tillbaka', async () => {
  for (const urListan of [true, false]) {
    const { fragor, val } = servern([200, { urListan }]);
    assert.equal(await bytDealerlage(DEALER, urListan, val), null);
    assert.deepEqual(fragor, [[`/studio/api/dealrar/${DEALER}/lage`, 'POST', JSON.stringify({ urListan })]]);
    const fel = servern([200, { urListan: !urListan }], [200, {}]);
    assert.equal(await bytDealerlage(DEALER, urListan, fel.val), 'oklart');
  }
  const nej = [[401, 'ej_inloggad', 'utloggad'], [403, 'nekad', 'nekad'], [404, 'saknas', 'borta'], [409, 'inaktuell', 'gick_inte'], [400, 'toString', 'gick_inte']] as const;
  for (const [status, kod, fel] of nej) {
    const { fragor, val } = servern([status, { kod }]);
    assert.equal(await bytDealerlage(DEALER, true, val), fel, kod);
    assert.equal(fragor.length, 1, 'ett nej frågas inte om');
    assert.match(ord.lagesfel[fel], /\.$/);
  }
});

test('raderingen: antalet kommer ur serverns svar, och inget annat än dess ja är ett ja', async () => {
  const { fragor, val } = servern([200, JA]);
  assert.deepEqual(await raderaDealern(DEALER, val), { lage: 'raderad', filer: 3 });
  assert.deepEqual(fragor, [[`/studio/api/dealrar/${DEALER}/radera`, 'POST', '{}']]);
  assert.deepEqual(await raderaDealern(DEALER, servern([200, { raderad: true, filer: 0 }]).val), { lage: 'raderad', filer: 0 });
  for (const kropp of [null, {}, { raderad: false, filer: 3 }, { raderad: 'true', filer: 3 }, { raderad: true }, { raderad: true, filer: -1 }, { raderad: true, filer: '3' }]) {
    assert.deepEqual(await raderaDealern(DEALER, servern([200, kropp], [200, kropp]).val), { lage: 'fel', fel: 'oklart' }, JSON.stringify(kropp));
  }
  const nej = [[409, 'anvands', 'anvands'], [409, 'jobb_pagar', 'arbete'], [409, 'har_person', 'person'], [401, 'ej_inloggad', 'utloggad'], [403, 'nekad', 'nekad'],
    [404, 'saknas', 'borta'], [422, 'ogiltigt', 'gick_inte'], [400, 'constructor', 'gick_inte']] as const;
  for (const [status, kod, fel] of nej) {
    const svar = servern([status, { kod }]);
    assert.deepEqual(await raderaDealern(DEALER, svar.val), { lage: 'fel', fel }, kod);
    assert.equal(svar.fragor.length, 1, 'ett nej frågas inte om');
    // Bara de som vet att dealern finns kvar får säga det.
    assert.equal(ord.radera.fel[fel].includes('inget är raderat'), ['anvands', 'arbete', 'person'].includes(fel), fel);
  }
});

test('ett tappat svar frågas om en gång efter en sekund, och säger aldrig raderad förrän servern har gjort det', async () => {
  // Den första frågan raderade dealern, fast svaret försvann. Den andra får samma ja.
  for (const forsta of ['tappat', [503, { kod: 'lagring' }], [200, 'skräp']] as const) {
    const { fragor, vantat, val } = servern(forsta, [200, { raderad: true, filer: 0 }]);
    assert.deepEqual(await raderaDealern(DEALER, val), { lage: 'raderad', filer: 0 });
    assert.deepEqual([vantat, fragor[0]], [[1_000], fragor[1]]);
  }
  const bada = servern('tappat', 'tappat');
  assert.deepEqual(await raderaDealern(DEALER, bada.val), { lage: 'fel', fel: 'oklart' });
  assert.equal(bada.fragor.length, 2);
  assert.doesNotMatch(ord.radera.fel.oklart, /är raderad|inget är raderat/);
  // Den andra frågan får ett nej som vet.
  assert.deepEqual(await raderaDealern(DEALER, servern('tappat', [409, { kod: 'anvands' }]).val), { lage: 'fel', fel: 'anvands' });
  assert.equal(await bytDealerlage(DEALER, true, servern('tappat', [200, { urListan: true }]).val), null);
  assert.equal(await bytDealerlage(DEALER, true, servern('tappat', 'tappat').val), 'oklart');
});
