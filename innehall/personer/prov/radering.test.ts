// Raderingen av en person, från rutan till det tömda namnet, i en riktig PostgreSQL. Studion börjar och dealerworkern kör.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import type { Databaspool, Rad, Tx } from '@scout/grund-databas';
import { begarRadering, markeraRaderad } from '@scout/grund-filer';
import { klart, koa, livstecken, oppnaMapp, type Personbevis, svaraTom } from '@scout/grund-jobb';
import { ID } from '@scout/prov-fixtur';
import { borjaRadera, korRadering, kravPerson, lasRaderingsjobb, type Raderingslage, raderingsfoljd, taDealerlas } from '../lagring.ts';
import {
  A, B, databasNej, efter, felkod, gor, iKo, KONTO, kopiera, kor, laggIn, ledigt, medan, medDealrar, NU, nyDealer, nyFil, nyttId, type Person, personFel, radera,
  rader, type Raderingsval, skapa, ta, taFilerna, vantar, type Varld,
} from './hjalp.ts';

const KLAR: Raderingslage = { klar: true, filer: 0, tillstand: 0, kop: 0, jobb: 0, mappar: 0 };
const kvar = (antal: Partial<Raderingslage>): Raderingslage => ({ ...KLAR, klar: false, ...antal });

/** Ett jobb på personens dealer, köat som studion gör det. Med utanBevis är dealern i målet det enda som visar vems det är. */
const nyttJobb = async (studio: Databaspool, p: Person, nr: number, utanBevis = false): Promise<string> =>
  gor(studio, async (tx) => koaPaDealern(tx, p, nr, utanBevis ? null : await kravPerson(tx, { personId: p.id, andamal: 'bygga', nu: NU })));
async function koaPaDealern(tx: Tx, p: Person, nr: number, person: Personbevis | null = null): Promise<string> {
  const { jobb } = await koa(tx, { typ: 'baka-rorelser', payload: {}, bestallning: null, mal: `dealer/${p.dealer}/${nr}`, person, efter: null, skapadAv: KONTO, nu: NU });
  return jobb.id;
}
const jobbrad = async ({ admin }: Varld, id: string): Promise<Rad> => (await admin.query('SELECT * FROM studio.jobs WHERE id = $1', [id])).rows[0]!;
/** Raderna som inte nämner personen. De ska vara likadana efteråt. */
const andras = async ({ admin }: Varld, p: Person): Promise<string[]> =>
  (await rader(admin)).filter((rad) => ![p.id, p.dealer, p.docka, p.dator, p.bevis].some((id) => rad.includes(id)));

test('fel namn, ett gammalt kvitto, någon annans kvitto och en okänd person tar ingenting', async (t) => {
  const { admin, studio } = await medDealrar(t);
  const fore = await rader(admin);
  const nej = (andrat: Partial<Raderingsval>, kod: 'fel_namn' | 'andrad_plan'): Promise<void> =>
    assert.rejects(radera(studio, A, andrat), (fel: unknown) => personFel(kod)(fel) && !inspect(fel, { showHidden: true }).includes('Provfigur'));
  for (const namn of ['', B.namn, A.namn.toLowerCase(), `${A.namn}x`, 'Raderad person']) await nej({ namn }, 'fel_namn');
  for (const kvitto of ['', (await raderingsfoljd(studio, B.id)).kvitto]) await nej({ kvitto }, 'andrad_plan');
  await assert.rejects(raderingsfoljd(studio, nyttId(309)), personFel('saknas'));
  for (const falt of ['personId', 'kontoId'] as const) await assert.rejects(radera(studio, A, { kvitto: 'k', [falt]: 'x' }), personFel('felformad', falt));
  assert.deepEqual(await rader(admin), fore);
  // Två personer utan filer, dealrar och jobb har ändå olika kvitton.
  const tomma = [nyttId(303), nyttId(304)] as const;
  for (const id of tomma) await skapa(studio, { id, namn: 'Provfigur Tom' });
  assert.notEqual((await raderingsfoljd(studio, tomma[0])).kvitto, (await raderingsfoljd(studio, tomma[1])).kvitto);
  // Samma namn med andra blanksteg duger.
  assert.equal((await radera(studio, A, { namn: ` ${A.namn.replace(' ', '  ')} ` })).ny, true);
});

test('bara den plan som rutan visade går att radera: en ny fil, dealer eller ett nytt jobb nekar', async (t) => {
  const { admin, studio, arbetare } = await medDealrar(t);
  const extra = { dealer: nyttId(323), docka: nyttId(333), dator: nyttId(343) };
  const andringar: readonly (readonly [string, () => Promise<unknown>, Partial<Awaited<ReturnType<typeof raderingsfoljd>>>])[] = [
    ['en fil', () => nyFil(admin, nyttId(353), 'personer', A.id), { filer: 4 }],
    ['en fil i stället för en annan', async () => {
      await gor(studio, (tx) => begarRadering(tx, { ids: [nyttId(353)] }));
      await gor(arbetare, (tx) => markeraRaderad(tx, nyttId(353), NU));
      await nyFil(admin, nyttId(359), 'personer', A.id);
    }, {}],
    ['en dealer utan filer', () => laggIn(admin, 'studio.dealers', { id: nyttId(324), slug: 'prov-324', label: 'Provdealer', person_id: A.id }), { dealrar: 2 }],
    ['en dealer med filer', () => nyDealer(admin, extra, A.id), { dealrar: 3, filer: 6 }],
    ['ett jobb', () => nyttJobb(studio, A, 1), { jobb: 1 }],
    ['ett jobb i stället för ett annat', async () => {
      await admin.query("UPDATE studio.jobs SET status = 'cancelled', last_error = 'avbruten', finished_at = $2 WHERE person_id = $1", [A.id, NU]);
      await nyttJobb(studio, A, 2);
    }, {}],
  ];
  let sett = await raderingsfoljd(studio, A.id);
  assert.deepEqual(sett, { lage: 'active', filer: 3, dealrar: 1, jobb: 0, kvitto: sett.kvitto });
  // Grannens ändringar rör inte planen.
  await nyFil(admin, nyttId(354), 'personer', B.id);
  await nyttJobb(studio, B, 1);
  assert.deepEqual(await raderingsfoljd(studio, A.id), sett);
  for (const [vad, andra, antal] of andringar) {
    await andra();
    const fore = await rader(admin);
    await assert.rejects(radera(studio, A, { kvitto: sett.kvitto }), personFel('andrad_plan'), vad);
    assert.deepEqual(await rader(admin), fore, vad);
    const nu = await raderingsfoljd(studio, A.id);
    assert.deepEqual(nu, { ...sett, ...antal, kvitto: nu.kvitto }, vad);
    sett = nu;
  }
  assert.equal((await radera(studio, A, { kvitto: sett.kvitto })).ny, true);
});

test('det som sparas medan raderingen väntar på låset syns, och dealerns lås väntas också in', async (t) => {
  const { admin, studio, arbetare } = await medDealrar(t);
  let svar: Promise<unknown> | undefined;
  // En dealer som får personen tar personens lås delat, i spärren.
  await medan(admin, (tx) => laggIn(tx, 'studio.dealers', { slug: 'prov-325', label: 'Provdealer', person_id: A.id }), async (slapp) => {
    svar = radera(studio, A);
    svar.catch(() => {});
    await iKo(admin);
    slapp();
  });
  await assert.rejects(svar!, personFel('andrad_plan'));
  const trycket = async (p: Person): Promise<Raderingsval> =>
    ({ personId: p.id, namn: p.namn, kvitto: (await raderingsfoljd(studio, p.id)).kvitto, kontoId: KONTO, nu: NU });
  const [a, b] = [await trycket(A), await trycket(B)];
  await medan(arbetare, (tx) => taDealerlas(tx, A.dealer, 'delat'), async () => {
    await vantar(studio, (tx) => borjaRadera(tx, a), 'dealerns lås');
    await gor(studio, (tx) => borjaRadera(tx, b));
  });
  // Den nyaste dealern har det lägsta id:t och tas först. Den som väntar på den håller inte nästa.
  const lagst = nyttId(320);
  await laggIn(admin, 'studio.dealers', { id: lagst, slug: 'prov-320', label: 'Provdealer', person_id: A.id });
  await medan(arbetare, (tx) => taDealerlas(tx, lagst, 'delat'), async () => {
    svar = radera(studio, A);
    svar.catch(() => {});
    await iKo(admin);
    await ledigt(arbetare, (tx) => taDealerlas(tx, A.dealer, 'ensamt'));
  });
  await svar;
});

test('raderingen köas en gång utan att bära något, alla ja återkallas och varje jobb om personen ombeds sluta', async (t) => {
  const v = await medDealrar(t);
  const { admin, studio } = v;
  // Personens eget jobb, ett som bara har dealern i målet, ett köpt och ett ur en beställning från före knytningen.
  const [eget, iMalet, kopt] = [await nyttJobb(studio, A, 1), await nyttJobb(studio, A, 2, true), await nyttJobb(studio, A, 3)];
  await laggIn(admin, 'studio.purchases', {
    job_id: kopt, step: 'steg-1', dealer_id: A.dealer, person_id: A.id, provider: 'leverantor-1', credits_max: 1, approved_by: KONTO, state: 'submitted',
  });
  const sen = { dealer: nyttId(323), bestallning: nyttId(361), jobb: nyttId(362) };
  await laggIn(admin, 'studio.dealers', { id: sen.dealer, slug: 'prov-323', label: 'Provdealer' });
  await laggIn(admin, 'studio.orders', {
    id: sen.bestallning, request_key: sen.bestallning, dealer_id: sen.dealer, method: 'gor-klar', recipe: '{}', plan_hash: 'ab'.repeat(32), created_by: KONTO,
  });
  await laggIn(admin, 'studio.jobs', {
    id: sen.jobb, kind: 'baka-rorelser', payload: '{}', order_id: sen.bestallning, max_attempts: 3, lease_seconds: 300, created_by: KONTO,
  });
  await admin.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [A.id, sen.dealer]);
  const grannens = await nyttJobb(studio, B, 1);
  assert.equal((await raderingsfoljd(studio, A.id)).jobb, 4);

  const fore = await andras(v, A);
  const { jobbId, ny } = await radera(studio, A, { nu: efter(5) });
  assert.equal(ny, true);
  const { kind, target_key, person_id, payload, created_by, status } = await jobbrad(v, jobbId);
  assert.deepEqual({ kind, target_key, person_id, payload, created_by, status }, {
    kind: 'radera-person', target_key: `person/${A.id}`, person_id: A.id, payload: {}, created_by: KONTO, status: 'queued',
  });
  for (const id of [eget, iMalet, sen.jobb]) {
    const { cancel_requested_at, cancel_requested_by } = await jobbrad(v, id);
    assert.deepEqual([cancel_requested_at, cancel_requested_by], [efter(5), KONTO]);
  }
  for (const id of [kopt, grannens, jobbId]) assert.equal((await jobbrad(v, id)).cancel_requested_at, null);
  const { rows } = await admin.query('SELECT person_id, withdrawn_at FROM studio.person_consents ORDER BY person_id');
  assert.deepEqual(rows, [{ person_id: A.id, withdrawn_at: efter(5) }, { person_id: B.id, withdrawn_at: null }]);
  // Jobbet ur beställningen nämner inte personen.
  assert.deepEqual((await andras(v, A)).filter((rad) => !rad.includes(sen.jobb)), fore.filter((rad) => !rad.includes(sen.jobb)));
  // Raderingen själv räknas inte som ett jobb som är i vägen.
  assert.deepEqual({ ...(await raderingsfoljd(studio, A.id)), kvitto: '' }, { lage: 'erasing', filer: 3, dealrar: 2, jobb: 4, kvitto: '' });
});

test('ett jobb som pågår med öppen mapp: raderingen ber det sluta, väntar in det och tömmer sedan namnet', async (t) => {
  const v = await medDealrar(t);
  const { admin, studio, arbetare } = v;
  await nyttJobb(studio, A, 1);
  const bygget = await ta(arbetare, 'baka-rorelser');
  await oppnaMapp(arbetare, bygget, NU);
  // Grannen har också ett jobb igång, med en egen öppen mapp.
  await nyttJobb(studio, B, 1);
  const grannens = await ta(arbetare, 'baka-rorelser', 'arbetare-2');
  await oppnaMapp(arbetare, grannens, NU);
  const fore = await andras(v, A);

  const { jobbId } = await radera(studio, A);
  const raderingen = await ta(arbetare, 'radera-person', 'arbetare-3');
  assert.equal(raderingen.id, jobbId);
  assert.deepEqual(await kor(arbetare, A, jobbId), kvar({ filer: 3, jobb: 1, mappar: 1 }));
  assert.equal(await livstecken(arbetare, bygget, { framsteg: null, nu: NU }), 'avbryt');
  assert.equal(await livstecken(arbetare, grannens, { framsteg: null, nu: NU }), 'kvar');
  // Bygget försöker spara ändå. Kön nekar resultatet.
  await assert.rejects(gor(arbetare, (tx) => klart(tx, bygget, { lage: 'klart' }, NU)), felkod('avbrutet'));
  await gor(arbetare, (tx) => klart(tx, bygget, { lage: 'avbrutet' }, NU));
  assert.deepEqual(await kor(arbetare, A, jobbId), kvar({ filer: 3, mappar: 1 }));

  // Alla filer blev begärda i första varvet, också den publika.
  assert.deepEqual(await taFilerna(arbetare, A), [A.bevis, A.docka, A.dator].sort());
  assert.deepEqual(await kor(arbetare, A, jobbId), kvar({ mappar: 1 }), 'mappen ensam stoppar');
  await svaraTom(arbetare, { jobbId: bygget.id, arbetare: bygget.arbetare, nu: NU });

  // Får jobbet inte avsluta rullas tömningen tillbaka.
  await assert.rejects(gor(arbetare, async (tx) => {
    assert.deepEqual(await korRadering(tx, { personId: A.id, jobbId }), KLAR);
    await klart(tx, { ...raderingen, arbetare: 'arbetare-1' }, { lage: 'klart' }, NU);
  }), felkod('forlorat'));
  assert.equal((await raderingsfoljd(studio, A.id)).lage, 'erasing');

  await gor(arbetare, async (tx) => {
    assert.deepEqual(await korRadering(tx, { personId: A.id, jobbId }), KLAR);
    assert.deepEqual(await korRadering(tx, { personId: A.id, jobbId }), KLAR, 'samma fråga igen');
    await klart(tx, raderingen, { lage: 'klart' }, NU);
  });
  const efterat = await lasRaderingsjobb(studio, A.id);
  assert.deepEqual([efterat?.id, efterat?.lage], [jobbId, 'succeeded']);
  assert.deepEqual({ ...(await raderingsfoljd(studio, A.id)), kvitto: '' }, { lage: 'erased', filer: 0, dealrar: 1, jobb: 0, kvitto: '' });
  assert.ok(!(await rader(admin)).some((rad) => rad.includes(A.namn)));
  await assert.rejects(radera(studio, A), personFel('raderad'));
  assert.deepEqual(await andras(v, A), fore, 'grannens rader och filer');
});

test('dubbelt tryck ger samma jobb, och ett misslyckat ger ett nytt', async (t) => {
  const v = await medDealrar(t);
  const { admin, studio, arbetare } = v;
  const jobbet = async (): Promise<unknown[]> => {
    const jobb = await lasRaderingsjobb(studio, A.id.toUpperCase());
    return [jobb?.id, jobb?.lage, jobb?.fel];
  };
  for (const id of [A.id, nyttId(309)]) assert.equal(await lasRaderingsjobb(studio, id), null);
  await assert.rejects(lasRaderingsjobb(studio, 'x'), personFel('felformad', 'personId'));
  const { kvitto } = await raderingsfoljd(studio, A.id);
  const svar = await Promise.all([radera(studio, A, { kvitto }), radera(studio, A, { kvitto })]);
  assert.deepEqual(svar.map(({ ny }) => ny).sort(), [false, true]);
  const [{ jobbId }] = svar;
  assert.equal(svar[1].jobbId, jobbId);

  const raderingen = await ta(arbetare, 'radera-person');
  assert.deepEqual(await jobbet(), [jobbId, 'running', null]);
  assert.equal(await lasRaderingsjobb(studio, B.id), null);
  const gammalt = { kvitto: 'gammalt' };
  assert.deepEqual(await radera(studio, A, gammalt), { jobbId, ny: false }, 'det som pågår gäller');
  // Ett jobb från före spärren i 068, med bara dealern i målet. Nästa tryck ber det sluta, men aldrig raderingen själv eller
  // grannens jobb. Fel namn ber ingen sluta.
  const avbrott = async (id: string): Promise<unknown> => (await jobbrad(v, id)).cancel_requested_at;
  await admin.query('ALTER TABLE studio.jobs DISABLE TRIGGER target_only_active_person');
  const [sent, grannens] = [await nyttJobb(studio, A, 1, true), await nyttJobb(studio, B, 1, true)];
  await assert.rejects(radera(studio, A, { namn: B.namn }), personFel('fel_namn'));
  assert.equal(await avbrott(sent), null);
  assert.deepEqual(await radera(studio, A, { ...gammalt, nu: efter(5) }), { jobbId, ny: false });
  assert.deepEqual([await avbrott(sent), await avbrott(jobbId), await avbrott(grannens)], [efter(5), null, null]);

  await gor(arbetare, (tx) => klart(tx, raderingen, { lage: 'misslyckat', kod: 'okant', omtag: false }, NU));
  assert.deepEqual(await jobbet(), [jobbId, 'failed', 'okant']);
  const senare = await nyttJobb(studio, A, 2, true);
  const nytt = await radera(studio, A, { ...gammalt, nu: efter(9) });
  assert.deepEqual([nytt.ny, nytt.jobbId === jobbId], [true, false]);
  assert.deepEqual(await jobbet(), [nytt.jobbId, 'queued', null], 'det senaste');
  assert.deepEqual([await avbrott(senare), await avbrott(sent)], [efter(9), efter(5)], 'den första begäran gäller');
});

test('ett jobb med bara dealern i målet nekas medan personen raderas, och syns i planen om det kom först', async (t) => {
  const { admin, studio } = await medDealrar(t);
  let svar: Promise<unknown> | undefined;
  const { kvitto } = await raderingsfoljd(studio, A.id);
  /** Det första håller sina lås tills det andra väntar på dem. Svaret är det andras. */
  const samtidigt = async (forst: Parameters<typeof medan>[1], sedan: () => Promise<unknown>): Promise<unknown> => {
    await medan(studio, forst, async (slapp) => {
      svar = sedan();
      svar.catch(() => {});
      await iKo(admin);
      slapp();
    });
    return svar;
  };
  await assert.rejects(samtidigt((tx) => koaPaDealern(tx, A, 1), () => radera(studio, A, { kvitto })), personFel('andrad_plan'));
  const nu = await raderingsfoljd(studio, A.id);
  assert.deepEqual([nu.lage, nu.jobb], ['active', 1], 'jobbet kom in och inget raderas');

  const trycket: Raderingsval = { personId: A.id, namn: A.namn, kvitto: nu.kvitto, kontoId: KONTO, nu: NU };
  await assert.rejects(samtidigt((tx) => borjaRadera(tx, trycket), () => nyttJobb(studio, A, 2, true)), felkod('person_raderas'));
  await assert.rejects(nyttJobb(studio, A, 3, true), felkod('person_raderas'));
  assert.equal((await raderingsfoljd(studio, A.id)).jobb, 1, 'inget nytt jobb att vänta in');
  await nyttJobb(studio, B, 1, true);
});

test('svaret skiljer på tillstånd som gäller och köp som leverantören inte har raderat', async (t) => {
  const v = await medDealrar(t);
  const { admin, studio, arbetare } = v;
  // Personen har ett tillstånd och två köp, och grannen har två tillstånd och ett köp.
  for (const [p, nr, tillstand, kop] of [[A, 380, 1, 2], [B, 390, 2, 1]] as const) {
    const jobbId = await nyttJobb(studio, p, 1);
    for (let ett = 0; ett < kop; ett += 1) {
      await laggIn(admin, 'studio.purchases', {
        id: nyttId(nr + ett), job_id: jobbId, step: `steg-${ett}`, dealer_id: p.dealer, person_id: p.id, provider: 'leverantor-1', credits_max: 1, credits_charged: 1, approved_by: KONTO,
        state: 'succeeded', provider_task_id: `uppgift-${nr + ett}`, finished_at: NU,
      });
    }
    await admin.query("UPDATE studio.jobs SET status = 'cancelled', last_error = 'avbruten', finished_at = $2 WHERE id = $1", [jobbId, NU]);
    for (let ett = 5; ett < 5 + tillstand; ett += 1) {
      const id = nyttId(nr + ett);
      await laggIn(admin, 'studio.upload_permits', {
        id, path: `personer/${id}/${'ab'.repeat(32)}.pdf`, kind: 'personer', person_id: p.id, sha256: 'ab'.repeat(32), bytes: 4, content_type: 'application/pdf',
        created_by: KONTO, expires_at: new Date(Date.now() + 3_600_000),
      });
    }
  }
  const { jobbId } = await radera(studio, A);
  await ta(arbetare, 'radera-person');
  assert.deepEqual(await kor(arbetare, A, jobbId), kvar({ filer: 3, tillstand: 1, kop: 2 }));
  // Leverantören har raderat det ena köpet.
  await admin.query("UPDATE studio.purchases SET provider_erased_at = $2, provider_erasure = '{}' WHERE id = $1", [nyttId(380), efter(5)]);
  assert.deepEqual(await kor(arbetare, A, jobbId), kvar({ filer: 3, tillstand: 1, kop: 1 }));
});

test('en fil som en låst scen visar begärs också bort, och grannens fil i samma läge står kvar', async (t) => {
  const { admin, studio, arbetare } = await medDealrar(t);
  const bilder = [nyttId(355), nyttId(356)] as const;
  for (const [nr, p] of [A, B].entries()) {
    await nyFil(admin, bilder[nr]!, 'scener', p.id);
    await kopiera(admin, 'studio.scene_versions', `r.scene_id = '${ID.scener.scen1}' AND r.version = 1`, {
      version: 11 + nr, dealer_kind: 'stillbild', dealer_id: null, dealer_version: null, bake_version: null, schedule_id: null, schedule_version: null,
      still_asset_id: bilder[nr],
    });
  }
  await assert.rejects(gor(studio, (tx) => begarRadering(tx, { ids: [bilder[0]] })), felkod('anvands'));
  const { jobbId } = await radera(studio, A);
  await ta(arbetare, 'radera-person');
  assert.deepEqual(await kor(arbetare, A, jobbId), kvar({ filer: 4 }));
  const { rows } = await admin.query('SELECT id FROM studio.assets WHERE delete_requested_at IS NOT NULL ORDER BY id');
  assert.deepEqual(rows.map(({ id }) => id), [A.bevis, A.docka, A.dator, bilder[0]].sort());
});

test('fel jobb, någon annans jobb och en person som inte raderas nekas, och inget begärs bort', async (t) => {
  const { admin, studio, arbetare } = await medDealrar(t);
  const { jobbId } = await radera(studio, A);
  const fel = databasNej('23514', 'erase_person_job');
  await assert.rejects(kor(arbetare, A, jobbId), fel, 'jobbet är inte hämtat');
  await ta(arbetare, 'radera-person');
  const fore = await rader(admin);
  await assert.rejects(kor(arbetare, B, jobbId), fel);
  await assert.rejects(kor(arbetare, A, nyttId(399)), fel);
  await assert.rejects(kor(arbetare, { ...A, id: 'x' }, jobbId), personFel('felformad', 'personId'));
  await assert.rejects(kor(arbetare, A, 'x'), personFel('felformad', 'jobbId'));
  assert.deepEqual(await rader(admin), fore);
});
