// Räkningen av det som leverantören kan ha kvar, i PGlite. Köpen är påhittade rader, inlagda förbi koden. Att raderingen av en person
// räknar likadant prövas i innehall/personer/prov/andra-jaet.test.ts, mot studio.erase_person.
import assert from 'node:assert/strict';
import { after, beforeEach, test, type TestContext } from 'node:test';
import type { Rad } from '@scout/grund-databas';
import { raknaKvarHosLeverantor } from '@scout/grund-jobb';
import { nyPglite } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { KOPLAGEN, type Koplage } from '../typer.ts';
import { DEALER, laggInJobb, laggInKop, laggInUnderlag, medKod, nyttId, PERSON } from './hjalp.ts';

const { pool: admin, som } = await nyPglite({ after } as unknown as TestContext);
await laggInUnderlag(admin);
const jobbId = await laggInJobb(admin, 850);
const DEALER_B = nyttId(813);
await admin.query("INSERT INTO studio.dealers (id, slug, label, person_id) VALUES ($1, 'dealer-813', 'Dealer 3', $2)", [DEALER_B, PERSON.b]);
beforeEach(async () => { await admin.query('DELETE FROM studio.purchases'); });

const MED_A = { dealer_id: DEALER.medPersonA, person_id: PERSON.a };
const RADERAT = { provider_erased_at: NU, provider_erasure: '{}' };
let nasta = 900;
const kop = (lage: Koplage, rad: Rad): Promise<void> => laggInKop(admin, (nasta += 1), jobbId, lage, rad);
const rakna = (personId: string = PERSON.a, dealerIds: readonly string[] = [DEALER.medPersonA], roll: 'studio' | 'dealerworker' | 'webb' = 'studio'): Promise<number> =>
  raknaKvarHosLeverantor(som(roll), { personId, dealerIds });

test('varje köp räknas tills det är raderat där, utom ett misslyckat utan nummer', async () => {
  for (const lage of KOPLAGEN) {
    for (const nummer of [null, `uppgift-${lage}`]) {
      const vad = `${lage}, ${nummer === null ? 'utan' : 'med'} nummer`;
      await kop(lage, { ...MED_A, provider_task_id: nummer });
      assert.equal(await rakna(), lage === 'failed' && nummer === null ? 0 : 1, vad);
      if (lage === 'succeeded' || lage === 'failed') {
        await admin.query('UPDATE studio.purchases SET provider_erased_at = $1, provider_erasure = $2', [NU, RADERAT.provider_erasure]);
        assert.equal(await rakna(), 0, `${vad}, raderat där`);
      }
      await admin.query('DELETE FROM studio.purchases');
    }
  }
});

test('ett köp hittas genom personen eller dealern och räknas en gång, och en annan persons räknas aldrig', async () => {
  await kop('unknown', MED_A);
  await kop('succeeded', { dealer_id: DEALER_B, person_id: PERSON.b, provider_task_id: 'uppgift-1' });
  assert.equal(await rakna(), 1, 'person och dealer i samma köp');
  assert.equal(await rakna(PERSON.a, []), 1, 'bara personen');
  assert.equal(await rakna(PERSON.b, [DEALER_B]), 1);
  // Köpt medan dealern saknade person: bara dealern leder dit.
  await kop('unknown', {});
  assert.deepEqual([await rakna(), await rakna(PERSON.a, [DEALER.medPersonA, DEALER.utanPerson])], [1, 2]);
});

test('ett id med fel form nekas före frågan, och bara studion och dealerworkern får läsa', async () => {
  await assert.rejects(rakna('person-a'), medKod('felformad'));
  await assert.rejects(rakna(PERSON.a, [DEALER.medPersonA, 'dealer-1']), medKod('felformad'));
  assert.equal(await rakna(PERSON.a, [], 'dealerworker'), 0);
  await assert.rejects(rakna(PERSON.a, [], 'webb'), { code: '42501' });
});
