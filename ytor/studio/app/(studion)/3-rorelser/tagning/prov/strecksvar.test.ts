import assert from 'node:assert/strict';
import { test } from 'node:test';
import { raderaTagningen, sparaStrecken } from '../strecksvar.ts';

const STRECKEN = { dealer: 'dealer-1', sedd: 3, strecken: [0, 50, 95] };
const KLIPP = [{ id: 'klipp-1', handling: 'ge-kort', plats: 2, kort: 1, led: 1 }];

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

test('strecken sparas med PUT, ett tappat svar ger samma fråga en gång till, och sedan vet ingen', async () => {
  const andra = servern(null, [200, { version: 4 }]);
  assert.deepEqual(await sparaStrecken('tagning-1', STRECKEN, andra.hamta), { lage: 'sparad', version: 4 });
  const fragan = ['PUT', '/studio/api/tagningar/tagning-1/snitt', STRECKEN];
  assert.deepEqual(andra.fragor, [fragan, fragan]);
  const aldrig = servern([500, {}], null, [200, { version: 4 }]);
  assert.deepEqual(await sparaStrecken('tagning-1', STRECKEN, aldrig.hamta), { lage: 'fel', fel: 'oklart' });
  assert.equal(aldrig.fragor.length, 2);
});

test('ett nej frågas inte om, och varje kod får sitt eget fel', async () => {
  for (const [kod, fel] of [
    ['inaktuell', 'inaktuell'], ['saknas', 'borta'], ['ogiltig_data', 'ryms_inte'], ['nekad', 'nekad'], ['samtycke_saknas', 'samtycke'],
    ['ej_inloggad', 'utloggad'], ['toString', 'gick_inte'],
  ] as const) {
    const { hamta, fragor } = servern([409, { kod }], [200, { version: 4 }]);
    assert.deepEqual(await sparaStrecken('tagning-1', STRECKEN, hamta), { lage: 'fel', fel }, kod);
    assert.equal(fragor.length, 1, kod);
  }
});

test('raderingen: ja, ett tappat ja, klippen ur nejet, och en tagning som är borta', async () => {
  const fragan = ['POST', '/studio/api/tagningar/tagning-1/radera', { dealer: 'dealer-1' }];
  const tappat = servern(null, [200, { borttagen: true }]);
  assert.deepEqual(await raderaTagningen('tagning-1', 'dealer-1', tappat.hamta), { lage: 'raderad' });
  assert.deepEqual(tappat.fragor, [fragan, fragan]);
  const anvands = servern([409, { kod: 'anvands', klipp: KLIPP, begaran: 'b' }]);
  assert.deepEqual(await raderaTagningen('tagning-1', 'dealer-1', anvands.hamta), { lage: 'anvands', klipp: KLIPP });
  // Ett nej utan klipp är ett vanligt fel, aldrig en tom lista.
  assert.deepEqual(await raderaTagningen('tagning-1', 'dealer-1', servern([404, { kod: 'saknas' }]).hamta), { lage: 'fel', fel: 'borta' });
  assert.deepEqual(await raderaTagningen('tagning-1', 'dealer-1', servern([200, {}], [200, {}]).hamta), { lage: 'fel', fel: 'oklart' });
});
