// Proven av maskbild.ts: node verktyg/prov.ts innehall/filmklipp
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maskbild } from '../maskbild.ts';

/** Kurvan som visning/scen3d/filmyta.ts läser masken genom: smoothstep(0.02, 0.98). Avskriven, så att provet faller om de skiljs åt. */
function ytansTackning(mask: number): number {
  const t = Math.min(1, Math.max(0, (mask / 255 - 0.02) / 0.96));
  return t * t * (3 - 2 * t);
}

/** Varje täckning en gång, i den ljusaste färg som går att rita med den. */
const ALLA = Uint8Array.from({ length: 256 * 4 }, (_, i) => Math.floor(i / 4));
const BILD = { bredd: 32, hojd: 8 };

test('ytan läser tillbaka samma täckning, och färgen ryms alltid i den', () => {
  const ut = maskbild(ALLA, BILD);
  assert.equal(ut.length, 256 * 6);
  for (let tackning = 0; tackning < 256; tackning++) {
    const mask = ut[(256 + tackning) * 3]!;
    const last = ytansTackning(mask) * 255;
    // Ett steg i masken är som mest ett och ett halvt steg i täckningen.
    assert.ok(Math.abs(last - tackning) <= 1, `täckningen ${tackning} blev ${last}`);
    assert.ok(ut[tackning * 3]! <= last + 1e-6, `färgen ${ut[tackning * 3]} är ljusare än täckningen ${last}`);
    assert.ok(ut[tackning * 3]! >= tackning - 2, `täckningen ${tackning} blev mörk: ${ut[tackning * 3]}`);
  }
  assert.deepEqual([ut[256 * 3], ut[511 * 3]], [0, 255]);
});

test('raderna ligger kvar: bilden överst, masken under, och en ruta med fel storlek nekas', () => {
  const [bredd, hojd] = [3, 2];
  const rgba = new Uint8Array(bredd * hojd * 4);
  // Punkten längst till höger i den första raden.
  rgba.set([10, 20, 30, 255], 2 * 4);
  const ut = maskbild(rgba, { bredd, hojd });
  const vantat = new Uint8Array(bredd * hojd * 6);
  vantat.set([10, 20, 30], 2 * 3);
  vantat.set([255, 255, 255], (bredd * hojd + 2) * 3);
  assert.deepEqual(ut, vantat);
  assert.throws(() => maskbild(rgba, { bredd, hojd: 3 }), /24 byte och inte 36/);
});
