import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hittaSida } from '../../../adress.ts';
import { valjBolag } from '../bolagsval.ts';

const nord = { slug: 'nord', namn: 'Nord' };
const syd = { slug: 'syd-spel', namn: 'Syd' };

test('ett konto utan bolag nekas, i stället för att se en tom sida', () => {
  assert.deepEqual(valjBolag([]), { slag: 'nekad' });
});

test('med ett bolag går man direkt dit, till en sida som finns', () => {
  assert.deepEqual(valjBolag([syd]), { slag: 'vidare', till: '/spelbolag/syd-spel' });
  const rad = hittaSida('/spelbolag/syd-spel')?.rad;
  assert.equal(rad?.vag, '/spelbolag/[bolag]');
  assert.ok(!rad.kommer);
});

test('med flera bolag väljer man själv, i den ordning som listan har', () => {
  assert.deepEqual(valjBolag([nord, syd]), { slag: 'lista', bolagen: [nord, syd] });
  assert.deepEqual(valjBolag([syd, nord]), { slag: 'lista', bolagen: [syd, nord] });
});
