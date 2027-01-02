import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hittaSida } from '../../../adress.ts';
import { glomtvag, inloggningsvag } from '../lank.ts';
import { registreringsvag } from '../registrera/vag.ts';
import { landning } from '../tillbaka.ts';

const SPELAREN = { yta: 'player', vyer: [] } as const;

/** Frågorna som sidan själv får se: bara dem som dess rad i sidlistan släpper in. */
function oppna(lank: string, vag: string): URLSearchParams {
  const sida = hittaSida(lank);
  assert.equal(sida?.rad.vag, vag);
  return new URL(sida!.adress, 'https://prov.example').searchParams;
}

test('den som går till Glömt lösenordet? och tillbaka har kvar sin lobby eller sitt bord, och länken till registreringen', () => {
  for (const till of ['/lobby', '/lobby?bolag=provbolaget&bord=kvall', '/provbolaget', '/provbolaget/blackjack/kvall']) {
    const sok = oppna(inloggningsvag(oppna(glomtvag(till), '/logga-in/glomt').get('till')), '/logga-in');
    assert.deepEqual([sok.get('byt'), sok.get('till')], ['ja', till]);
    assert.equal(landning(SPELAREN, sok.get('till'), { studion: false }), till);
    assert.ok(registreringsvag(sok.get('till')));
  }
});

test('utan återväg är länkarna fasta, och en främmande adress blir aldrig något annat än en fråga till den egna sidan', () => {
  for (const till of [null, '']) assert.deepEqual([glomtvag(till), inloggningsvag(till)], ['/logga-in/glomt', '/logga-in?byt=ja']);
  for (const till of ['https://ond.example/lobby', '//ond.example', '/x&byt=nej&till=/lobby#x', 'javascript:alert(1)']) {
    const sok = oppna(inloggningsvag(oppna(glomtvag(till), '/logga-in/glomt').get('till')), '/logga-in');
    assert.deepEqual([...sok], [['till', till], ['byt', 'ja']]);
    assert.equal(landning(SPELAREN, till, { studion: false }), '/lobby');
  }
});

test('båda sidorna skickar med sin egen återväg i varje länk', () => {
  const hrefs = (fil: string): string[] => [...readFileSync(join(import.meta.dirname, '..', fil), 'utf8').matchAll(/href=\{([^}]+)\}/g)].map(([, mal]) => mal!);
  assert.ok(hrefs('page.tsx').includes('glomtvag(till)'));
  assert.deepEqual([hrefs('glomt/page.tsx'), hrefs('glomt/formular.tsx')], [['inloggningsvag(till)'], ['glomtvag(till)']]);
});
