// Låsfilerna för Pythonmiljöerna i avbilden, utan docker och utan Python. Installationen prövas i avbilden, av prov/avbild.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEALERWORKERN, lasLasfil, PYTHONMILJOER, ROT } from '../../prov/avbild.ts';

test('låsfilerna har kedjans versioner, ett avtryck per paket och en enda cv2 per miljö', () => {
  const kedjans: Record<(typeof PYTHONMILJOER)[number], Record<string, string>> = {
    matning: { mediapipe: '1.2.2', numpy: '2.5.4', 'opencv-contrib-python': '5.0.0.93', pillow: '13.0.0' },
    rigg: { numpy: '2.4.4', scipy: '1.17.1', 'opencv-python': '4.13.0.92', pillow: '12.1.1' },
  };
  // mediapipe drar in 15 paket, och riggens fyra inga. Ett paket till ska vara ett val som syns här.
  const antal = { matning: 19, rigg: 4 };
  for (const miljo of PYTHONMILJOER) {
    const paketen = lasLasfil(readFileSync(join(ROT, DEALERWORKERN, 'python', `${miljo}.txt`), 'utf8'));
    // Samma namn på PyPI, hur det än skrivs.
    const namnen = paketen.map(({ namn }) => namn.toLowerCase().replace(/[-_.]+/g, '-'));
    assert.deepEqual(Object.fromEntries(paketen.filter(({ namn }) => namn in kedjans[miljo]).map(({ namn, version }) => [namn, version])), kedjans[miljo]);
    assert.equal(paketen.length, antal[miljo]);
    assert.equal(new Set(namnen).size, paketen.length, `${miljo} har ett namn två gånger`);
    assert.equal(new Set(paketen.map(({ sha256 }) => sha256)).size, paketen.length, `${miljo} har samma avtryck två gånger`);
    assert.equal(namnen.filter((namn) => namn.startsWith('opencv-')).length, 1, `${miljo} ska ha en enda cv2`);
  }
});

test('en rad utan version eller avtryck, och en annan källa än PyPI, stoppar läsningen av en låsfil', () => {
  const [avtryck, annat] = ['a'.repeat(64), 'b'.repeat(64)];
  assert.deepEqual(lasLasfil(`# en kommentar\n\nnumpy==2.4.4 --hash=sha256:${avtryck}\n`), [{ namn: 'numpy', version: '2.4.4', sha256: avtryck }]);
  for (const rad of [
    'numpy', 'numpy==2.4.4', `numpy --hash=sha256:${avtryck}`, `numpy>=2.4.4 --hash=sha256:${avtryck}`, `numpy==2.* --hash=sha256:${avtryck}`,
    'numpy==2.4.4 --hash=sha256:kort', `numpy==2.4.4 --hash=md5:${avtryck}`, `numpy==2.4.4 --hash=sha256:${avtryck} --hash=sha256:${annat}`,
    '--index-url https://example.test/simple', '--extra-index-url https://example.test/simple', '-r annan.txt', '-e .',
    'git+https://example.test/numpy.git', `numpy @ https://example.test/numpy.whl --hash=sha256:${avtryck}`,
  ]) {
    assert.throws(() => lasLasfil(`scipy==1.17.1 --hash=sha256:${annat}\n${rad}\n`), /låsfilen/, rad);
  }
});
