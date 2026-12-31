// Kön med två anslutningar i en riktig PostgreSQL. Den ena håller sin transaktion öppen medan den andra gör sitt, och
// varje par prövas åt båda hållen: den första sparar, och den första ångrar.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { hamta, klart, livstecken, vanta } from '../ko.ts';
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

test('vanta mot ett köp som sparas: sparas köpet först köas jobbet inte om, annars väntar köpet på vanta', async (t) => {
  const v = await varld(t);
  const laget = async (id: string): Promise<unknown[]> => {
    const { status, attempts } = await radenFor(v.admin, id);
    return [status, attempts];
  };
  for (const [nr, hur] of HUR.entries()) {
    const kopForst = await nyttHamtat(v, 841 + nr);
    await medHallen(v.admin, (tx) => laggInKop(tx, 881 + nr, kopForst.id), async (_, slut) => {
      const [lamnat] = await somVantar(v, transaktion(v.tva, () => vanta(v.tva, kopForst, efter(NU, 60)), { granser: TALIG }));
      await slut(hur);
      if (hur === 'spara') await assert.rejects(lamnat!, medKod('felformad'));
      else await lamnat;
    });
    assert.deepEqual(await laget(kopForst.id), hur === 'spara' ? ['running', 1] : ['queued', 0]);

    const vantaForst = await nyttHamtat(v, 851 + nr);
    await medHallen(v.ett, () => vanta(v.ett, vantaForst, efter(NU, 60)), async (_, slut) => {
      const [kopet] = await somVantar(v, laggInKop(v.admin, 891 + nr, vantaForst.id));
      await slut(hur);
      await kopet;
    });
    assert.deepEqual(await laget(vantaForst.id), hur === 'spara' ? ['queued', 0] : ['running', 1]);
  }
});

test('ett köp som skickas medan livstecken väntar: arbetaren får kvar, fast avbrott är begärt', async (t) => {
  const v = await varld(t);
  for (const [nr, hur] of HUR.entries()) {
    const hamtat = await nyttHamtat(v, 841 + nr);
    await laggInKop(v.admin, 881 + nr, hamtat.id, 'approved');
    await begarForbi(v.studio, hamtat.id);
    // Jobbets rad först, sedan köpets, som den som skickar köpet gör.
    await medHallen(v.admin, async (tx) => {
      await tx.query('SELECT FROM studio.jobs WHERE id = $1 FOR UPDATE', [hamtat.id]);
      await tx.query("UPDATE studio.purchases SET state = 'submitted' WHERE job_id = $1", [hamtat.id]);
    }, async (_, slut) => {
      const [svar] = await somVantar(v, transaktion(v.tva, (tx) => livstecken(tx, hamtat, { framsteg: null, nu: NU }), { granser: TALIG }));
      await slut(hur);
      assert.equal(await svar, hur === 'spara' ? 'kvar' : 'avbryt');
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

test('städningen väntar aldrig på ett köp som någon annan skriver i, och skriver aldrig över ett nummer som sparas', async (t) => {
  const v = await varld(t);
  for (const [nr, hur] of HUR.entries()) {
    const { id } = await nyttHamtat(v, 841 + nr);
    await laggInKop(v.admin, 881 + nr, id, 'submitted');
    await v.admin.query("UPDATE studio.jobs SET status = 'failed', finished_at = $2 WHERE id = $1", [id, NU]);
    const laget = async (): Promise<unknown[]> => {
      const { rows } = await v.admin.query('SELECT state, provider_task_id FROM studio.purchases WHERE job_id = $1', [id]);
      return Object.values(rows[0]!);
    };
    await medHallen(v.ett, (tx) => tx.query('UPDATE studio.purchases SET provider_task_id = $2 WHERE job_id = $1', [id, `uppgift-${nr}`]), async (_, slut) => {
      assert.equal(await ta(v.tva), null, 'hämtningen går klart medan raden är låst');
      await slut(hur);
    });
    assert.deepEqual(await laget(), ['submitted', hur === 'spara' ? `uppgift-${nr}` : null]);
    assert.equal(await ta(v.tva), null);
    assert.deepEqual(await laget(), hur === 'spara' ? ['submitted', `uppgift-${nr}`] : ['unknown', null]);
  }
});
