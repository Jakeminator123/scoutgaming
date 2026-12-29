import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { fastKlocka, NU } from './klocka.ts';

test('klockan står still tills provet stegar den', async () => {
  const klocka = fastKlocka();
  assert.equal(klocka.nu().toISOString(), '2030-01-01T12:00:00.000Z');
  await vanta(5);
  assert.equal(klocka.ms(), NU.getTime());

  klocka.stega(1500);
  assert.equal(klocka.nu().toISOString(), '2030-01-01T12:00:01.500Z');
  assert.equal(klocka.ms(), NU.getTime() + 1500);
  assert.equal(fastKlocka().ms(), NU.getTime(), 'En ny klocka börjar om på NU.');
});

test('provet kan inte råka ändra klockan på annat sätt', () => {
  const start = new Date('2031-05-05T00:00:00.000Z');
  const klocka = fastKlocka(start);
  klocka.nu().setFullYear(1999);
  start.setFullYear(1999);
  assert.equal(klocka.nu().toISOString(), '2031-05-05T00:00:00.000Z');
  for (const fel of [-1, 0.5, Number.NaN]) assert.throws(() => klocka.stega(fel), RangeError);
  assert.throws(() => fastKlocka(new Date('ingen tid')), RangeError);
});
