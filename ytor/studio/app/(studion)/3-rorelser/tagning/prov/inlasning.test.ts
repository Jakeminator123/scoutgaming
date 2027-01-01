import assert from 'node:assert/strict';
import { test } from 'node:test';
import { begarInlasning, lasningsadress, provaFilmen, tagningsadress } from '../inlasning.ts';

const FRAGA = { dealer: 'dealer-1', fil: 'fil-1', kort: true, genererad: false, foljd: [] };

/** Svarar med listans svar i tur och ordning. Null är ett tappat svar. */
function servern(...svar: (readonly [number, unknown] | null)[]) {
  const kroppar: unknown[] = [];
  const hamta = (async (_adress: string, { body }: RequestInit) => {
    kroppar.push(JSON.parse(String(body)));
    const nasta = svar[kroppar.length - 1];
    if (!nasta) throw new TypeError('nätet');
    return Response.json(nasta[1], { status: nasta[0] });
  }) as unknown as typeof fetch;
  return { hamta, kroppar };
}

test('ett tappat svar ger samma fråga en gång till, och sedan vet ingen', async () => {
  const andra = servern(null, [200, { jobb: 'jobb-1' }]);
  assert.deepEqual(await begarInlasning(FRAGA, andra.hamta), { lage: 'klar', jobb: 'jobb-1', tagning: null });
  assert.deepEqual(andra.kroppar, [FRAGA, FRAGA]);
  const aldrig = servern(null, [500, {}], [200, { jobb: 'jobb-1' }]);
  assert.deepEqual(await begarInlasning(FRAGA, aldrig.hamta), { lage: 'fel', fel: 'oklart' });
  assert.equal(aldrig.kroppar.length, 2);
});

test('är filmen redan läst kommer tagningen, och ett nej från servern frågas inte om', async () => {
  assert.deepEqual(await begarInlasning(FRAGA, servern([200, { tagning: 'tagning-1' }]).hamta), { lage: 'klar', jobb: null, tagning: 'tagning-1' });
  for (const [kod, fel] of [['nekad', 'nekad'], ['samtycke_saknas', 'samtycke'], ['saknas', 'borta'], ['pagar_redan', 'pagar'], ['ej_inloggad', 'utloggad'], ['toString', 'gick_inte']] as const) {
    const { hamta, kroppar } = servern([409, { kod }], [200, { jobb: 'jobb-1' }]);
    assert.deepEqual(await begarInlasning(FRAGA, hamta), { lage: 'fel', fel }, kod);
    assert.equal(kroppar.length, 1);
  }
});

test('en fil som inte är en film, och en som inte går att läsa, ger en mening utan filens namn', async () => {
  const fil = new File(['ingen film alls'], 'Provperson A.mp4', { type: 'video/mp4' });
  assert.equal(await provaFilmen(fil), 'Filen är inte en film i formatet MP4.');
  const trasig = Object.assign(new File(['x'], 'Provperson A.mp4'), { slice: () => { throw new Error('Provperson A.mp4'); } });
  assert.equal(await provaFilmen(trasig), 'Filen gick inte att läsa. Välj den igen.');
});

test('adressen bär bara de id:n som skickas med', () => {
  assert.equal(tagningsadress(), '/3-rorelser/tagning');
  assert.equal(tagningsadress({ dealer: 'a', jobb: 'b' }), '/3-rorelser/tagning?dealer=a&jobb=b');
  assert.equal(lasningsadress('a', { lage: 'klar', jobb: 'b', tagning: null }), '/3-rorelser/tagning?dealer=a&jobb=b');
  assert.equal(lasningsadress('a', { lage: 'klar', jobb: null, tagning: 'c' }), '/3-rorelser/tagning?dealer=a&tagning=c');
});
