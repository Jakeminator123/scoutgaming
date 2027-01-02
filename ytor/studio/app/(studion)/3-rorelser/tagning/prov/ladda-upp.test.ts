// Det som står vid uppladdningen innan någon har valt en fil. Filmen går inte att ändra efteråt, så kraven måste synas här.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { rita } from '../../../../../prov/rita.ts';
import { tagning as ord } from '../../../../../texter/tagning.ts';

const { LaddaUpp } = await import('../ladda-upp.tsx');
const text = (person: string | null): string => rita(createElement(LaddaUpp, { dealer: 'dealern-1', person, filmer: [] }));

test('kraven för att filmen ska bli klipp står före uppladdningen, och en film där kort syns säger att den inte går', () => {
  // För en dealer utan person är svaret Ja från början.
  const utan = text(null);
  assert.ok(utan.includes(ord.kraven) && utan.includes(ord.kravenForKlipp) && utan.includes(ord.kortHindrar));
  const med = text('personen-1');
  assert.ok(med.includes(ord.kravenForKlipp) && !med.includes(ord.kortHindrar));
});
