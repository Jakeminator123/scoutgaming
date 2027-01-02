// Personens andra ja, att skicka till en leverantör: läget på kortet, tillbakadragandet och antalet köp som leverantören kan ha kvar
// något ur. I en riktig PostgreSQL. Köpen är påhittade rader.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rad } from '@scout/grund-databas';
import { type Kortlage, LEVERANTORSLAGEN, type Leverantorslage } from '../format.ts';
import { draTillbaka, kravPerson, lasKvarHosLeverantor, lasPersoner } from '../lagring.ts';
import { UTKAST } from '../samtyckestext.ts';
import {
  A, B, databasNej, efter, gor, iKo, KONTO, kor, laggIn, medan, medDealrar, medPersoner, NU, nyFil, nyttId, type Person, personFel, radera, sagJa, skapa, ta,
  type Varld,
} from './hjalp.ts';

const ANDRA = { samtycke: 'leverantor' } as const;
const dra = ({ studio }: Varld, p: Person, sekunder = 1): Promise<string | null> =>
  gor(studio, (tx) => draTillbaka(tx, { personId: p.id, nu: efter(sekunder) }));

test('kortet säger att det andra ja:et gäller precis när kravPerson ger ett bevis för leverantören', async (t) => {
  const v = await medPersoner(t);
  const { admin, studio } = v;
  /** Det andra ja:et har en egen fil, så att de två bevisen kan försvinna var för sig. */
  const egenFil = (p: Person): string => p.bevis.replace('00a4', '00a5');
  const paVagBort = (filId: string): Promise<unknown> => admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [filId]);
  const bada = async (p: Person, andrat: Parameters<typeof sagJa>[2] = {}): Promise<void> => {
    await sagJa(studio, p);
    await sagJa(studio, p, { ...ANDRA, bevisFilId: egenFil(p), ...andrat });
  };
  const forstaBort = (p: Person): Promise<unknown> =>
    admin.query("UPDATE studio.person_consents SET withdrawn_at = $2 WHERE person_id = $1 AND scope = 'bygga-och-visa'", [p.id, NU]);

  const fall: readonly (readonly [vad: string, lage: Kortlage, vantat: Leverantorslage, gor: (p: Person) => Promise<unknown>])[] = [
    ['inget ja', 'samtycke-saknas', 'inte-lamnat', async () => {}],
    ['bara det första', 'klar', 'inte-lamnat', (p) => sagJa(studio, p)],
    ['lämnas senare', 'klar', 'inte-lamnat', (p) => bada(p, { nu: efter(60) })],
    ['till ett utkast', 'klar', 'raknas-inte', (p) => bada(p, { textversion: `${UTKAST}9` })],
    ['utan bevis', 'klar', 'raknas-inte', (p) => bada(p, { bevisFilId: null })],
    ['beviset är på väg bort', 'klar', 'raknas-inte', async (p) => {
      await bada(p);
      await paVagBort(egenFil(p));
    }],
    ['det första har tappat sitt bevis', 'bevis-saknas', 'raknas-inte', async (p) => {
      await bada(p);
      await paVagBort(p.bevis);
    }],
    ['det första är borta', 'samtycke-saknas', 'raknas-inte', async (p) => {
      await bada(p);
      await forstaBort(p);
    }],
    ['gäller', 'klar', 'galler', (p) => bada(p)],
    ['utan bevis och sedan med', 'klar', 'galler', async (p) => {
      await bada(p, { bevisFilId: null });
      await bada(p);
    }],
    ['gäller, och ett till mot ett utkast', 'klar', 'galler', async (p) => {
      await bada(p);
      await bada(p, { textversion: `${UTKAST}9` });
    }],
    ['tillbakadraget', 'klar', 'inte-lamnat', async (p) => {
      await bada(p);
      await dra(v, p, 0);
    }],
    ['tillbakadraget och lämnat igen', 'klar', 'galler', async (p) => {
      await bada(p);
      await dra(v, p, 0);
      await bada(p);
    }],
    ['raderingen har börjat', 'raderas', 'inte-lamnat', async (p) => {
      await bada(p);
      await radera(studio, p);
    }],
    ['raderad', 'raderad', 'inte-lamnat', async (p) => {
      await bada(p);
      await radera(studio, p);
      await admin.query("UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1", [p.id]);
    }],
  ];
  assert.deepEqual(new Set(fall.map(([, , vantat]) => vantat)), new Set(LEVERANTORSLAGEN));

  const personer: Person[] = [];
  for (const [nr, [vad, , , forbered]] of fall.entries()) {
    const p = { ...A, id: nyttId(601 + nr), namn: `Provfigur ${nr + 1}`, bevis: nyttId(401 + nr) };
    await skapa(studio, p);
    for (const fil of [p.bevis, egenFil(p)]) await nyFil(admin, fil, 'personer', p.id);
    await assert.doesNotReject(forbered(p), vad);
    personer.push(p);
  }
  const korten = new Map((await lasPersoner(studio, NU)).map((kort) => [kort.id, kort]));
  for (const [nr, [vad, lage, vantat]] of fall.entries()) {
    const personId = personer[nr]!.id;
    const kort = korten.get(personId)!;
    assert.deepEqual([kort.lage, kort.leverantor], [lage, vantat], vad);
    const fickBevis = await gor(studio, (tx) => kravPerson(tx, { personId, andamal: 'leverantor', nu: NU })).then(() => true, () => false);
    assert.equal(fickBevis, vantat === 'galler', `${vad}: kravPerson`);
  }
});

test('två samtidiga tillbakadraganden ger ett id och ett null, och bara det andra ja:et är rört', async (t) => {
  const v = await medPersoner(t);
  const { admin, studio } = v;
  const jaen = async (villkor: string): Promise<Rad[]> =>
    (await admin.query(`SELECT c.xmin::text AS version, c.* FROM studio.person_consents c WHERE ${villkor} ORDER BY c.id`)).rows;
  for (const p of [A, B]) await sagJa(studio, p);
  assert.equal(await dra(v, A), null, 'inget är lämnat');

  // Tre lämnade: ett utan bevis, ett med och ett till ett utkast. Det senaste svarar för dem, vilken ordning raderna än har.
  await sagJa(studio, A, { ...ANDRA, nu: efter(1), bevisFilId: null });
  const { samtyckeId: senast } = await sagJa(studio, A, { ...ANDRA, nu: efter(9) });
  await sagJa(studio, A, { ...ANDRA, nu: efter(3), textversion: `${UTKAST}9` });
  await sagJa(studio, B, ANDRA);
  const ovriga = `NOT (c.person_id = '${A.id}' AND c.scope = 'leverantor')`;
  const fore = await jaen(ovriga);
  assert.equal(fore.length, 3);

  // Ett som rullas tillbaka har inte tagit något.
  await assert.rejects(gor(studio, async (tx) => {
    assert.equal(await draTillbaka(tx, { personId: A.id, nu: efter(20) }), senast);
    throw new Error('provet ångrade');
  }), /provet ångrade/);

  let forsta: string | null | undefined;
  let andra: Promise<string | null> | undefined;
  await medan(studio, async (tx) => {
    forsta = await draTillbaka(tx, { personId: A.id, nu: efter(20) });
  }, async (slapp) => {
    andra = dra(v, A, 21);
    await iKo(admin);
    slapp();
  });
  assert.deepEqual([forsta, await andra], [senast, null]);
  assert.deepEqual((await jaen(`NOT (${ovriga})`)).map((rad) => rad.withdrawn_at), [efter(20), efter(20), efter(20)]);
  assert.deepEqual(await jaen(ovriga), fore, 'det första ja:et och grannens');

  await radera(studio, B);
  await assert.rejects(dra(v, B), personFel('person_raderas'));
});

test('antalet köp hos leverantören är det som raderingen sedan väntar på, också för en dealer som fick sin person efteråt', async (t) => {
  const v = await medDealrar(t);
  const { admin, studio, arbetare, som } = v;
  const jobbId = nyttId(380);
  await laggIn(admin, 'studio.jobs', { id: jobbId, kind: 'baka-rorelser', payload: '{}', target_key: 'prov', max_attempts: 1, lease_seconds: 300, created_by: KONTO });
  await admin.query("UPDATE studio.jobs SET status = 'running', worker_id = 'arbetare-1', heartbeat_at = now(), started_at = now(), attempts = 1 WHERE id = $1", [jobbId]);
  await admin.query("UPDATE studio.jobs SET status = 'succeeded', finished_at = now() WHERE id = $1", [jobbId]);
  let antal = 0;
  const kop = (dealer: string, personId: string | null, state: string, rad: Rad = {}): Promise<void> => {
    const slut = state === 'succeeded' || state === 'failed';
    return laggIn(admin, 'studio.purchases', {
      job_id: jobbId, step: `steg-${(antal += 1)}`, dealer_id: dealer, person_id: personId, provider: 'leverantor-1', credits_max: 30,
      approved_by: KONTO, approved_at: NU, state, ...(slut && { finished_at: NU, credits_charged: 0 }), ...rad,
    });
  };
  const kvar = (p: Person): Promise<number> => lasKvarHosLeverantor(studio, p.id);
  assert.equal(await kvar(A), 0);

  await kop(A.dealer, A.id, 'unknown');
  await kop(A.dealer, A.id, 'unknown', { provider_task_id: 'uppgift-1' });
  await kop(A.dealer, A.id, 'failed', { provider_task_id: 'uppgift-2' });
  await kop(A.dealer, A.id, 'failed');
  await kop(A.dealer, A.id, 'succeeded', { provider_task_id: 'uppgift-3', provider_erased_at: NU, provider_erasure: '{}' });
  await kop(B.dealer, B.id, 'succeeded', { provider_task_id: 'uppgift-4' });
  assert.deepEqual([await kvar(A), await kvar(B)], [3, 1]);

  // Köpet skrevs när dealern saknade person. Det bär inte personens id, men hör till henne sedan dealern gör det.
  const sen = nyttId(329);
  await laggIn(admin, 'studio.dealers', { id: sen, slug: 'dealer-sen', label: 'Provdealer' });
  await kop(sen, null, 'succeeded', { provider_task_id: 'uppgift-5' });
  assert.equal(await kvar(A), 3, 'dealern har ingen person än');
  await admin.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [A.id, sen]);
  assert.deepEqual([await kvar(A), await kvar(B)], [4, 1]);

  assert.equal(await lasKvarHosLeverantor(arbetare, A.id.toUpperCase()), 4);
  for (const roll of ['webb', 'spelserver', 'lasning'] as const) await assert.rejects(lasKvarHosLeverantor(som(roll), A.id), databasNej('42501'), roll);
  await assert.rejects(lasKvarHosLeverantor(studio, nyttId(309)), personFel('saknas'));
  await assert.rejects(lasKvarHosLeverantor(studio, 'person-a'), personFel('felformad', 'personId'));

  const { jobbId: raderingen } = await radera(studio, A);
  await ta(arbetare, 'radera-person');
  assert.equal((await kor(arbetare, A, raderingen)).kop, 4, 'raderingen räknar samma köp');
  assert.equal(await kvar(A), 4);
});
