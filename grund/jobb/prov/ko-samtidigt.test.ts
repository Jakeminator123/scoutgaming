// Kön med två anslutningar i en riktig PostgreSQL. Den ena håller sin transaktion öppen medan den andra gör sitt, och
// varje par prövas åt båda hållen: den första sparar, och den första ångrar.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { hamta, klart, livstecken } from '../ko.ts';
import type { Hamtat, Jobblage, Utfall } from '../typer.ts';
import { begarForbi, efter, laggInJobb, laggInKop, laggInUnderlag, medHallen, medKod, nyttId, radenFor, TALIG, vantarPaRad } from './hjalp.ts';

/** Två pooler för arbetarna: en transaktion på samma pool hade blivit en del av den första. */
type Varld = { admin: Databaspool; studio: Databaspool; ett: Databaspool; tva: Databaspool };
async function varld(t: TestContext): Promise<Varld> {
  const { admin, som } = await nyProvdatabas(t);
  await laggInUnderlag(admin);
  return { admin, studio: som('studio'), ett: som('dealerworker'), tva: som('dealerworker') };
}
const ta = (pool: Databaspool, nu: Date = NU, arbetare = 'arbetare-2'): Promise<Hamtat | null> =>
  hamta(pool, { typer: ['baka-rorelser'], arbetare, nu });
const avsluta = (pool: Databaspool, hamtat: Hamtat, utfall: Utfall): Promise<Jobblage> =>
  transaktion(pool, (tx) => klart(tx, hamtat, utfall, NU), { granser: TALIG });
const statusen = async (v: Varld, id: string): Promise<unknown> => (await radenFor(v.admin, id)).status;
async function nyttHamtat(v: Varld, nr: number): Promise<Hamtat> {
  await laggInJobb(v.admin, nr);
  const hamtat = await ta(v.ett, NU, 'arbetare-1');
  assert.equal(hamtat?.id, nyttId(nr));
  return hamtat;
}
/** Startar det som ska vänta, och ser att det gör det. Löftet får falla först när provet läser det. */
async function somVantar<T>(v: Varld, arbete: Promise<T>): Promise<Promise<T>[]> {
  arbete.catch(() => {});
  await vantarPaRad(v.admin);
  // I en lista, annars hade await väntat in löftet här.
  return [arbete];
}
const HUR = ['spara', 'angra'] as const;

test('två arbetare får aldrig samma jobb, och ingen väntar på den andra', async (t) => {
  const v = await varld(t);
  await laggInJobb(v.admin, 841);
  await medHallen(v.ett, () => ta(v.ett, NU, 'arbetare-1'), async (forsta, slut) => {
    assert.equal(forsta?.id, nyttId(841));
    assert.equal(await ta(v.tva), null, 'det enda jobbet är taget');
    await laggInJobb(v.admin, 842, { available_at: efter(NU, 1) });
    assert.equal((await ta(v.tva, efter(NU, 1)))?.id, nyttId(842), 'nästa jobb går att ta');
    await slut('spara');
    assert.equal(await ta(v.tva), null);
  });
  await laggInJobb(v.admin, 843);
  await medHallen(v.ett, () => ta(v.ett, NU, 'arbetare-1'), async (_, slut) => {
    await slut('angra');
    assert.equal((await ta(v.tva))?.id, nyttId(843), 'ett jobb vars hämtning ångrades finns kvar');
  });

  for (let nr = 851; nr <= 856; nr += 1) await laggInJobb(v.admin, nr);
  const alla: (string | undefined)[] = [];
  for (let varv = 0; varv < 3; varv += 1) {
    alla.push(...(await Promise.all([v.ett, v.tva, v.ett, v.tva].map((pool, nr) => ta(pool, NU, `arbetare-${nr}`)))).map((jobb) => jobb?.id));
  }
  const tagna = alla.filter((id) => id !== undefined).toSorted();
  assert.deepEqual(tagna, [851, 852, 853, 854, 855, 856].map(nyttId), 'varje jobb en gång');
});

test('klart mot ett begärt avbrott: den som sparar först vinner', async (t) => {
  const v = await varld(t);
  for (const [nr, hur] of HUR.entries()) {
    const klartForst = await nyttHamtat(v, 841 + nr);
    await medHallen(v.ett, (tx) => klart(tx, klartForst, { lage: 'klart' }, NU), async (_, slut) => {
      const [begaran] = await somVantar(v, begarForbi(v.studio, klartForst.id));
      await slut(hur);
      await begaran;
    });
    if (hur === 'spara') assert.equal(await statusen(v, klartForst.id), 'succeeded');
    else await assert.rejects(avsluta(v.tva, klartForst, { lage: 'klart' }), medKod('avbrutet'));

    const avbrottForst = await nyttHamtat(v, 851 + nr);
    await medHallen(v.studio, (tx) => begarForbi(tx, avbrottForst.id), async (_, slut) => {
      const [avslutat] = await somVantar(v, avsluta(v.tva, avbrottForst, { lage: 'klart' }));
      await slut(hur);
      if (hur === 'spara') await assert.rejects(avslutat!, medKod('avbrutet'));
      else assert.equal(await avslutat, 'succeeded');
    });
    assert.equal(await statusen(v, avbrottForst.id), hur === 'spara' ? 'running' : 'succeeded');
    // Det nekade jobbet ska inte ligga kvar till nästa varv.
    if (hur === 'spara') await avsluta(v.ett, avbrottForst, { lage: 'avbrutet' });
  }
});

test('livstecken mot städningen: den som sparar först vinner', async (t) => {
  const v = await varld(t);
  const forsent = efter(NU, 301);
  for (const [nr, hur] of HUR.entries()) {
    const stadatForst = await nyttHamtat(v, 841 + nr);
    await medHallen(v.ett, () => ta(v.ett, forsent), async (_, slut) => {
      const [svar] = await somVantar(v, livstecken(v.tva, stadatForst, { framsteg: null, nu: forsent }));
      await slut(hur);
      assert.equal(await svar, hur === 'spara' ? 'forlorat' : 'kvar');
    });
    assert.equal(await statusen(v, stadatForst.id), hur === 'spara' ? 'queued' : 'running');
    await v.admin.query("UPDATE studio.jobs SET status = 'cancelled', finished_at = $2 WHERE id = $1", [stadatForst.id, NU]);

    const teckenForst = await nyttHamtat(v, 851 + nr);
    await medHallen(v.ett, (tx) => livstecken(tx, teckenForst, { framsteg: null, nu: forsent }), async (svar, slut) => {
      assert.equal(svar, 'kvar');
      assert.equal(await ta(v.tva, forsent), null, 'städningen väntar inte');
      await slut(hur);
      await ta(v.tva, forsent);
    });
    assert.equal(await statusen(v, teckenForst.id), hur === 'spara' ? 'running' : 'queued');
    await v.admin.query("UPDATE studio.jobs SET status = 'cancelled', finished_at = $2 WHERE id = $1", [teckenForst.id, NU]);
  }
});

test('hamta mot ett begärt avbrott: jobbet startar aldrig utan att avbrottet syns', async (t) => {
  const v = await varld(t);
  for (const [nr, hur] of HUR.entries()) {
    const id = await laggInJobb(v.admin, 841 + nr);
    await medHallen(v.ett, () => ta(v.ett), async (hamtat, slut) => {
      const [begaran] = await somVantar(v, begarForbi(v.studio, id));
      await slut(hur);
      await begaran;
      if (hur === 'spara') {
        assert.equal(await livstecken(v.tva, hamtat!, { framsteg: null, nu: NU }), 'avbryt');
        assert.equal(await avsluta(v.tva, hamtat!, { lage: 'avbrutet' }), 'cancelled');
      } else assert.equal(await ta(v.tva), null);
    });
    assert.equal(await statusen(v, id), 'cancelled');

    const avbrottForst = await laggInJobb(v.admin, 851 + nr);
    await medHallen(v.studio, (tx) => begarForbi(tx, avbrottForst), async (_, slut) => {
      assert.equal(await ta(v.tva), null, 'ett jobb som håller på att avbrytas hoppas över');
      await slut(hur);
      assert.equal((await ta(v.tva))?.id, hur === 'spara' ? undefined : avbrottForst);
    });
    assert.equal(await statusen(v, avbrottForst), hur === 'spara' ? 'cancelled' : 'running');
  }
});

test('ett köp som sparas medan klart väntar gör jobbet betalt', async (t) => {
  const v = await varld(t);
  for (const [nr, hur] of HUR.entries()) {
    const hamtat = await nyttHamtat(v, 841 + nr);
    // Köpets rad håller jobbets rad genom nyckeln, så att både klart och städningen ser den.
    await medHallen(v.admin, (tx) => laggInKop(tx, 881 + nr, hamtat.id), async (_, slut) => {
      assert.equal(await ta(v.tva, efter(NU, 301)), null);
      assert.equal(await statusen(v, hamtat.id), 'running', 'städningen rör inte jobbet medan köpet sparas');
      const [avslutat] = await somVantar(v, avsluta(v.ett, hamtat, { lage: 'misslyckat', kod: 'databas', omtag: true }));
      await slut(hur);
      assert.equal(await avslutat, hur === 'spara' ? 'failed' : 'queued');
    });
  }
});

test('två städningar väntar aldrig på varandra, och ett låst led i kedjan hindrar inte leden efter', async (t) => {
  const v = await varld(t);
  const avbrutet = await laggInJobb(v.admin, 841);
  await begarForbi(v.studio, avbrutet);
  const led = await laggInJobb(v.admin, 842, { after_job_id: avbrutet });
  await medHallen(v.ett, () => ta(v.ett), async (_, slut) => {
    assert.equal(await ta(v.tva), null);
    await slut('angra');
    assert.deepEqual([await statusen(v, avbrutet), await statusen(v, led)], ['queued', 'queued']);
  });
  assert.equal(await ta(v.tva), null);
  assert.deepEqual([await statusen(v, avbrutet), await statusen(v, led)], ['cancelled', 'cancelled']);

  const mitten = await laggInJobb(v.admin, 843, { after_job_id: avbrutet });
  const sist = await laggInJobb(v.admin, 844, { after_job_id: mitten });
  await medHallen(v.studio, (tx) => begarForbi(tx, mitten), async (_, slut) => {
    assert.equal(await ta(v.tva), null);
    assert.deepEqual([await statusen(v, mitten), await statusen(v, sist)], ['queued', 'cancelled']);
    await slut('spara');
  });
  assert.equal(await ta(v.tva), null);
  assert.equal((await radenFor(v.admin, mitten)).last_error, 'avbruten');
});
