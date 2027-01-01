// Ett besked som svarar 500. Att sidan får statusen och ändå visar beskedet prövas i prov/klick/startat/sidan/spelaren.test.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { Felstatus } from '../felstatus.ts';

test('ritningen går sönder på servern, och i webbläsaren visas innehållet som det är', (t) => {
  const sidan = createElement(Felstatus, null, createElement('h1', null, 'Beskedet'));
  assert.throws(() => renderToString(sidan), /Sidan svarar 500/);
  Object.assign(globalThis, { window: {} });
  t.after(() => Reflect.deleteProperty(globalThis, 'window'));
  assert.equal(renderToString(sidan), '<h1>Beskedet</h1>');
});

test('bara läget fel i lobbyn svarar 500: tomt och stängt är vanliga sidor', () => {
  // Sidan är .tsx och går inte att köra här, så villkoret läses ur koden.
  const skalet = readFileSync(join(import.meta.dirname, '../../app/lobby/lobbyskal.tsx'), 'utf8');
  assert.match(skalet, /return slag === 'fel' \? <Felstatus>\{sidan\}<\/Felstatus> : sidan;/);
  assert.equal(skalet.match(/<Felstatus>/g)?.length, 1);
});
