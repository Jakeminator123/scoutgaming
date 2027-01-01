// Mellanlagringen av bolagens adresser: hur länge, för vem, och att ett fel aldrig blir "bolaget finns inte".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bolag } from '@scout/grund-bolag';
import { LAGRINGSTID_MS, MAX_ADRESSER, skapaBolagslager } from '../bolagslager.ts';

const rad = (slug: string, val: Partial<Bolag> = {}): Bolag =>
  ({ id: `id-${slug}`, slug, namn: `Namnet ${slug}`, lage: 'active', hus: false, valuta: 'SEK', revision: 1, ...val });
const visas = (slug: string, namn = `Namnet ${slug}`) => ({ id: `id-${slug}`, slug, namn, hus: false });

/** Ett lager över en påhittad tabell, med en klocka som provet ställer. fragor är det som nådde databasen. */
function prov(...bolagen: Bolag[]) {
  const tabell = new Map(bolagen.map((bolag) => [bolag.slug, bolag]));
  const fragor: string[] = [];
  const tid = { nu: 1_000_000, svarstid: 0, nere: false };
  const las = skapaBolagslager(async (slug) => {
    fragor.push(slug);
    tid.nu += tid.svarstid;
    if (tid.nere) throw new Error('nere');
    return tabell.get(slug) ?? null;
  }, () => tid.nu);
  return { tabell, fragor, tid, las };
}

test('samma adress frågar databasen en gång i tio sekunder, också när inget bolag har den', async () => {
  // Tiden står i LAS-MIG.md. Ändras den här ska den ändras där.
  assert.equal(LAGRINGSTID_MS, 10_000);
  const { las, fragor, tid } = prov(rad('alpha'));
  for (let nr = 0; nr < 3; nr++) assert.deepEqual([await las('alpha'), await las('okant')], [visas('alpha'), null]);
  tid.nu += LAGRINGSTID_MS - 1;
  await las('alpha');
  await las('okant');
  assert.deepEqual(fragor, ['alpha', 'okant']);
  tid.nu += 1;
  await las('alpha');
  await las('okant');
  assert.deepEqual(fragor, ['alpha', 'okant', 'alpha', 'okant']);
});

test('ett bolag som stängs, tas bort eller byter namn eller adress är borta när tiden har gått, hur ofta det än läses', async () => {
  for (const andra of [rad('alpha', { lage: 'suspended' }), rad('alpha', { lage: 'removed' }), rad('alpha', { namn: 'Nytt' }), null]) {
    const { las, tabell, tid } = prov(rad('alpha'));
    await las('alpha');
    if (andra) tabell.set('alpha', andra);
    else tabell.delete('alpha');
    // En läsning förlänger aldrig tiden.
    for (let nr = 0; nr < 4; nr++) {
      assert.deepEqual(await las('alpha'), visas('alpha'));
      tid.nu += LAGRINGSTID_MS / 4;
    }
    assert.deepEqual(await las('alpha'), andra?.lage === 'active' ? visas('alpha', 'Nytt') : null);
  }
});

test('tiden räknas från frågan, och en klocka som ställs tillbaka förlänger den inte', async () => {
  const { las, fragor, tid } = prov(rad('alpha'));
  tid.svarstid = LAGRINGSTID_MS;
  await las('alpha');
  tid.svarstid = 0;
  await las('alpha');
  assert.equal(fragor.length, 2);
  tid.nu -= 1;
  await las('alpha');
  assert.equal(fragor.length, 3);
});

test('ett uppslag som går sönder kastar och sparas aldrig, och ett stängt bolag syns direkt när det öppnas', async () => {
  const { las, tabell, tid } = prov(rad('alpha'), rad('beta', { lage: 'suspended' }));
  tid.nere = true;
  await assert.rejects(las('alpha'), /nere/);
  tid.nere = false;
  assert.deepEqual(await las('alpha'), visas('alpha'));
  // Är det sparade för gammalt när databasen är nere används det inte heller.
  tid.nu += LAGRINGSTID_MS;
  tid.nere = true;
  await assert.rejects(las('alpha'), /nere/);
  tid.nere = false;

  assert.equal(await las('beta'), null);
  tabell.set('beta', rad('beta'));
  assert.deepEqual(await las('beta'), visas('beta'));
});

test('nyckeln är hela adressen: liknande adresser får aldrig varandras bolag, och fel form når varken lagret eller databasen', async () => {
  const lika = ['alpha', 'alph', 'alpha-1', 'alpha1', 'a'.repeat(62), 'a'.repeat(63)];
  const { las, fragor } = prov(...lika.map((slug) => rad(slug)));
  for (let nr = 0; nr < 2; nr++) for (const slug of lika) assert.deepEqual(await las(slug), visas(slug));
  assert.deepEqual(fragor, lika);
  for (const slug of ['', 'Alpha', 'ALPHA', 'alpha ', 'alpha/', '%61lpha', 'alpha?bord=x', 'lobby', 'chef', '__proto__', 'a'.repeat(64)]) assert.equal(await las(slug), null, slug);
  assert.deepEqual(fragor, lika);
  // Ett svar för ett annat bolag är ett fel, och sparas inte.
  const fel = skapaBolagslager(async () => rad('beta'));
  for (let nr = 0; nr < 2; nr++) await assert.rejects(fel('alpha'), /ett annat bolag/);
});

test('lagret växer inte av påhittade adresser: är det fullt går den äldsta', async () => {
  const { las, fragor } = prov();
  for (let nr = 0; nr <= MAX_ADRESSER; nr++) await las(`okant-${nr}`);
  fragor.length = 0;
  await las(`okant-${MAX_ADRESSER}`);
  await las('okant-1');
  assert.deepEqual(fragor, []);
  await las('okant-0');
  assert.deepEqual(fragor, ['okant-0']);
});
