// Reglerna per jobbtyp. Tabellen är skriven för hand, så att en ändrad regel syns som ett rött prov.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { type Jobbregel, KOSTNADSFRIA, regelFor, REGLER } from '../jobbtyper.ts';
import { provaKoder } from '../koder.ts';
import { JOBBLAGEN, JOBBTYPER, KOPLAGEN, SATT } from '../typer.ts';
import { DEALER, flyttaJobb, laggInBestallning, laggInJobb, laggInKop, laggInUnderlag, medKod, radenFor } from './hjalp.ts';

const FACIT: Record<string, [forsok: number, garAttAvbryta: boolean, andamal: string, betald: boolean]> = {
  'radera-person': [20, false, 'radera', false],
  'ta-emot-docka': [3, true, 'bygga', false],
  'tvatta-bild': [3, true, 'bygga', false],
  'latta-varianter': [3, true, 'bygga', false],
  'baka-rorelser': [3, true, 'bygga', false],
  'filma-docka': [3, true, 'bygga', false],
  'red-ut-kop': [3, false, 'bygga', false],
  'las-tagning': [3, true, 'bygga', false],
  'kopa-vyer': [1, true, 'leverantor', true],
  'kopa-yta': [1, true, 'leverantor', true],
  'kapa-tagning': [3, true, 'bygga', false],
  'rakna-kort': [3, true, 'bygga', false],
  'bygg-docka': [3, true, 'bygga', false],
};

test('varje typ har sina regler, inga andra typer finns, och bara de kostnadsfria får köas om', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(REGLER).map(([typ, r]) => [typ, [r.forsok, r.garAttAvbryta, r.andamal, r.betald]])), FACIT);
  assert.deepEqual([...JOBBTYPER].sort(), Object.keys(FACIT).sort());
  for (const [typ, regel] of Object.entries(REGLER)) {
    assert.equal(regel.leaseS, 300, typ);
    // Under leasen hinner arbetaren alltid höra av sig, så en tidsgräns kortare än en minut är ett skrivfel.
    assert.ok(Number.isInteger(regel.tidsgransS) && regel.tidsgransS >= 60 && regel.tidsgransS <= 86_400, typ);
  }
  assert.deepEqual([...KOSTNADSFRIA].sort(), Object.keys(FACIT).filter((typ) => !FACIT[typ]![3]).sort());
});

test('en okänd typ har ingen regel, inte heller ett ord som alla objekt har', () => {
  for (const typ of ['kopt-film', 'echo', 'snabblage', '', 'constructor', 'toString', '__proto__']) assert.equal(regelFor(typ), null, typ);
  assert.equal(regelFor('filma-docka'), REGLER['filma-docka']);
});

test('en betald typ har ett enda försök och kräver ja till leverantören', () => {
  const gemensamt = { leaseS: 300, tidsgransS: 60, garAttAvbryta: true, andamal: 'leverantor' } as const;
  const rader: Jobbregel[] = [
    { ...gemensamt, betald: true, forsok: 1 },
    // @ts-expect-error en betald typ med fler försök går inte att skriva
    { ...gemensamt, betald: true, forsok: 3 },
    // @ts-expect-error och inte heller en som nöjer sig med ja till att bygga
    { ...gemensamt, betald: true, forsok: 1, andamal: 'bygga' },
  ];
  // Provet av typen är raderna ovanför: npm run typer faller om de blir tillåtna. Här står att tabellen följer den.
  assert.equal(rader.length, 3);
  for (const [typ, regel] of Object.entries<Jobbregel>(REGLER)) assert.ok(!regel.betald || (regel.forsok === 1 && regel.andamal === 'leverantor'), typ);
});

test('databasen godtar varje typ, sätt och läge, och provhjälpens jobb och köp', async (t) => {
  const { pool } = await nyPglite(t);
  await laggInUnderlag(pool);
  for (const [nr, typ] of JOBBTYPER.entries()) {
    const rad = await radenFor(pool, await laggInJobb(pool, 820 + nr, { kind: typ }));
    assert.deepEqual([rad.kind, rad.status, rad.attempts, rad.max_attempts, rad.lease_seconds], [typ, 'queued', 0, REGLER[typ].forsok, 300]);
  }
  for (const [nr, method] of SATT.entries()) await laggInBestallning(pool, 830 + nr, { method });
  for (const [nr, lage] of JOBBLAGEN.entries()) {
    const id = await laggInJobb(pool, 840 + nr);
    await flyttaJobb(pool, id, 'running');
    await flyttaJobb(pool, id, lage);
    assert.equal((await radenFor(pool, id)).status, lage);
  }
  // Gränsen i provaKoder är databasens: det största som koden godtar går in, och ett id till nekas av båda.
  const ids = (antal: number) => ({ ids: Array.from({ length: antal }, () => DEALER.utanPerson) });
  await laggInJobb(pool, 848, { payload: JSON.stringify(provaKoder(ids(409))) });
  assert.throws(() => provaKoder(ids(410)), medKod('felformad'));
  await assert.rejects(laggInJobb(pool, 849, { payload: JSON.stringify(ids(410)) }), { code: '23514' });

  // Köpet följer jobbets dealer och person.
  const { rows } = await pool.query('SELECT person_id FROM studio.dealers WHERE id = $1', [DEALER.medPersonA]);
  const order_id = await laggInBestallning(pool, 850, { dealer_id: DEALER.medPersonA, person_id: rows[0]?.person_id });
  const id = await laggInJobb(pool, 851, { order_id, person_id: rows[0]?.person_id });
  for (const [nr, lage] of KOPLAGEN.entries()) await laggInKop(pool, 860 + nr, id, lage);
  const kop = await pool.query('SELECT DISTINCT dealer_id, person_id FROM studio.purchases');
  assert.deepEqual(kop.rows, [{ dealer_id: DEALER.medPersonA, person_id: rows[0]?.person_id }]);
});
