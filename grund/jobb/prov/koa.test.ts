// Beställningen, köandet, avbrottet och läsningen som rollen studio. PGlite har en enda session: lås provas i tva-klick.test.ts.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import { innehallshash, Lagringsfel, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { ID, NU } from '@scout/prov-fixtur';
import { bestall, type Bestallningsval } from '../bestall.ts';
import { JobbFel } from '../fel.ts';
import { begarAvbrott, koa, type Kovarde } from '../koa.ts';
import { lasBestallningar, lasJobb, lasPayload } from '../las.ts';
import type { Jobbtyp } from '../typer.ts';
import {
  begarForbi, bevis, DEALER, efter, flyttaJobb, laggInBestallning, laggInJobb, laggInKop, laggInUnderlag, malet, medKod, nyttId, PERSON, radenFor, SKAPARE,
} from './hjalp.ts';

// Proven delar databas, och varje prov har egna nycklar och mål.
const { pool: admin, som } = await nyPglite({ after } as unknown as TestContext);
await laggInUnderlag(admin);
const studio = som('studio');
const skriv = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete);

const ANNAT_KONTO = ID.konton.aAdmin;
const OKANT = nyttId(899);
const bestallningen = (nr: number, andrat: Partial<Bestallningsval> = {}): Bestallningsval => ({
  nyckel: nyttId(nr), dealerId: DEALER.utanPerson, metod: 'gor-klar', recept: { version: 1 }, notering: null, person: null, skapadAv: SKAPARE, nu: NU, ...andrat,
});
const jobbet = (mal: string, andrat: Partial<Kovarde> = {}): Kovarde => ({
  typ: 'baka-rorelser', payload: { version: 1 }, bestallning: null, mal, person: null, efter: null, skapadAv: SKAPARE, nu: NU, ...andrat,
});
const antalMed = async (mal: string): Promise<unknown> => (await admin.query('SELECT count(*) AS n FROM studio.jobs WHERE target_key = $1', [mal])).rows[0]!.n;

// Beställningen --------------------------------------------------------------------------------------------------

test('samma nyckel ger samma beställning, och avtrycket bär inte noteringen', async () => {
  const val = bestallningen(820, { recept: { version: 2, handling: 'ge-kort' }, notering: 'Till fredag' });
  const ett = await skriv((tx) => bestall(tx, val));
  const { id, nummer, ...ovrigt } = ett.bestallning;
  assert.equal(ett.ny, true);
  assert.ok(Number.isSafeInteger(nummer));
  assert.deepEqual(ovrigt, { dealerId: DEALER.utanPerson, personId: null, metod: 'gor-klar', recept: val.recept, notering: 'Till fredag', skapadAv: SKAPARE, skapad: NU });

  // Nycklarnas ordning i receptet och tiden för klicket spelar ingen roll.
  const tva = await skriv((tx) => bestall(tx, { ...val, recept: { handling: 'ge-kort', version: 2 }, nu: efter(NU, 60) }));
  assert.deepEqual(tva, { bestallning: ett.bestallning, ny: false });
  const { rows } = await admin.query('SELECT plan_hash FROM studio.orders WHERE id = $1', [id]);
  assert.equal(rows[0]!.plan_hash, innehallshash({ dealerId: val.dealerId, metod: val.metod, recept: val.recept }));
});

test('samma nyckel med något ändrat ger annan_bestallning', async () => {
  const val = bestallningen(821, { notering: 'Först' });
  await skriv((tx) => bestall(tx, val));
  const andrade: Partial<Bestallningsval>[] = [
    { recept: { version: 2 } }, { metod: 'rakna-fram' }, { notering: 'Sedan' }, { notering: null }, { skapadAv: ANNAT_KONTO },
  ];
  for (const andrat of andrade) {
    await assert.rejects(skriv((tx) => bestall(tx, { ...val, ...andrat })), medKod('annan_bestallning'), JSON.stringify(andrat));
  }
  // En annan dealer, med den dealerns person. Utan den hade databasen svarat fel_person.
  await assert.rejects(skriv((tx) => bestall(tx, { ...val, dealerId: DEALER.medPersonA, person: bevis(tx) })), medKod('annan_bestallning'));
});

test('beställningen nekar fel form, namn i receptet, fel bevis och okänd dealer', async () => {
  const nej = async (kod: Parameters<typeof medKod>[0], andrat: Partial<Bestallningsval>): Promise<void> =>
    assert.rejects(skriv((tx) => bestall(tx, bestallningen(822, andrat))), medKod(kod), JSON.stringify(andrat));
  await nej('felformad', { nyckel: 'x' });
  await nej('felformad', { metod: 'annat' as 'gor-klar' });
  await nej('felformad', { recept: { namn: 'Person A' } });
  for (const notering of ['', 'a'.repeat(501), 'a\0b']) await nej('felformad', { notering });
  await nej('saknas', { dealerId: OKANT });
  await nej('fel_person', { person: {} as Bestallningsval['person'] });
  await assert.rejects(skriv((tx) => bestall(tx, bestallningen(822, { person: bevis(tx, PERSON.a, 'radera') }))), medKod('fel_person'));

  const { bestallning } = await skriv((tx) => bestall(tx, bestallningen(822, { dealerId: DEALER.medPersonA, person: bevis(tx), notering: '\u{1F600}'.repeat(500) })));
  assert.equal(bestallning.personId, PERSON.a);
});

test('ett nej ur databasen bär aldrig noteringen, varken i texten, i JSON eller i orsaken', async () => {
  // Koden räknar 1e300 som fem tecken. Databasen skriver ut alla 301 och nekar raden.
  const recept = { tal: Array.from({ length: 60 }, () => 1e300) };
  await assert.rejects(skriv((tx) => bestall(tx, bestallningen(823, { recept, notering: 'Fornamn Efternamn' }))), (fel: unknown) => {
    assert.ok(fel instanceof Lagringsfel);
    assert.equal(fel.kod, 'ogiltig_data');
    for (const text of [String(fel.stack), JSON.stringify(fel), inspect(fel, { depth: null, showHidden: true })]) assert.ok(!text.includes('Fornamn'), text);
    return true;
  });
});

test('en beställning med fel eller glömd person ger fel_person, och inget sparas', async () => {
  const antal = async (): Promise<unknown> => (await admin.query('SELECT count(*) AS n FROM studio.orders')).rows[0]!.n;
  const fore = await antal();
  const med = (dealerId: string, person: (tx: Tx) => Bestallningsval['person']) =>
    skriv((tx) => bestall(tx, bestallningen(824, { dealerId, person: person(tx) })));
  await assert.rejects(med(DEALER.medPersonA, () => null), medKod('fel_person'), 'personen är glömd');
  await assert.rejects(med(DEALER.medPersonA, (tx) => bevis(tx, PERSON.b)), medKod('fel_person'), 'en annan person');
  await assert.rejects(med(DEALER.utanPerson, (tx) => bevis(tx)), medKod('fel_person'), 'dealern har ingen person');
  assert.equal(await antal(), fore);

  // Nyckeln är ledig efter ett nej, så samma ruta går att skicka igen med rätt person.
  const { bestallning, ny } = await med(DEALER.medPersonA, (tx) => bevis(tx));
  assert.deepEqual([bestallning.personId, ny, await antal()], [PERSON.a, true, Number(fore) + 1]);
});

// Köandet --------------------------------------------------------------------------------------------------------

test('ett nytt jobb får typens försök och lease, och tiden som skickas in', async () => {
  const nu = efter(NU, 5);
  const { jobb, ny } = await skriv((tx) => koa(tx, jobbet(malet(701), { nu, payload: { steg: 'baka', version: 3 } })));
  assert.equal(ny, true);
  const { id, ...ovrigt } = jobb;
  assert.deepEqual(ovrigt, {
    typ: 'baka-rorelser', lage: 'queued', mal: malet(701), bestallningId: null, personId: null, forsok: 0, hogstForsok: 3, framsteg: null, fel: null,
    avbrottBegart: null, skapadAv: SKAPARE, skapad: nu, tidigast: nu, startad: null, slut: null,
  });
  const rad = await radenFor(admin, id);
  assert.deepEqual([rad.payload, rad.lease_seconds, rad.after_job_id], [{ steg: 'baka', version: 3 }, 300, null]);

  const nasta = await skriv((tx) => koa(tx, jobbet(malet(701), { typ: 'latta-varianter', efter: id })));
  assert.equal(nasta.ny, true, 'en annan typ får ha samma mål');
  assert.equal((await radenFor(admin, nasta.jobb.id)).after_job_id, id);
});

test('utan beställning ger ett andra klick jobbet som pågår, och ett nytt när det är klart', async () => {
  const val = jobbet(malet(702));
  const { jobb } = await skriv((tx) => koa(tx, val));
  assert.deepEqual(await skriv((tx) => koa(tx, val)), { jobb, ny: false });
  await flyttaJobb(admin, jobb.id, 'running');
  const igen = await skriv((tx) => koa(tx, val));
  assert.deepEqual([igen.jobb.id, igen.jobb.lage, igen.ny], [jobb.id, 'running', false]);

  await flyttaJobb(admin, jobb.id, 'succeeded');
  const nytt = await skriv((tx) => koa(tx, val));
  assert.equal(nytt.ny, true);
  assert.notEqual(nytt.jobb.id, jobb.id);
});

test('ett sent klick på samma beställning kör inte om jobbet, hur det än slutade', async () => {
  for (const [nr, lage] of (['succeeded', 'failed', 'cancelled'] as const).entries()) {
    const val = jobbet(malet(720 + nr), { bestallning: await laggInBestallning(admin, 830 + nr) });
    const { jobb } = await skriv((tx) => koa(tx, val));
    await flyttaJobb(admin, jobb.id, 'running');
    await flyttaJobb(admin, jobb.id, lage);
    const igen = await skriv((tx) => koa(tx, val));
    assert.deepEqual([igen.jobb.id, igen.jobb.lage, igen.ny], [jobb.id, lage, false]);
    assert.equal(await antalMed(val.mal), 1);
  }
});

test('ett jobb som gör något annat eller gäller en annan person ges aldrig tillbaka', async () => {
  const val = jobbet(malet(730), { payload: { rorelseId: nyttId(901), version: 1 } });
  const forA = (tx: Tx): Kovarde => ({ ...val, person: bevis(tx) });
  const { jobb } = await skriv((tx) => koa(tx, val));
  await assert.rejects(skriv((tx) => koa(tx, { ...val, payload: { rorelseId: nyttId(902), version: 1 } })), medKod('pagar_redan'));
  await assert.rejects(skriv((tx) => koa(tx, forA(tx))), medKod('pagar_redan'), 'jobbet saknar person');
  // Fältens ordning spelar ingen roll.
  assert.deepEqual(await skriv((tx) => koa(tx, { ...val, payload: { version: 1, rorelseId: nyttId(901) } })), { jobb, ny: false });

  await flyttaJobb(admin, jobb.id, 'cancelled');
  const { jobb: medA } = await skriv((tx) => koa(tx, forA(tx)));
  await assert.rejects(skriv((tx) => koa(tx, { ...val, person: bevis(tx, PERSON.b) })), medKod('pagar_redan'), 'en annan person');
  await assert.rejects(skriv((tx) => koa(tx, val)), medKod('pagar_redan'), 'utan person');
  assert.deepEqual(await skriv((tx) => koa(tx, forA(tx))), { jobb: medA, ny: false });
  assert.equal(await antalMed(val.mal), 2);
});

test('ett jobb som väntar på ett annat jobb än det som köas ges aldrig tillbaka', async () => {
  const [ettan, tvaan] = [await laggInJobb(admin, 841), await laggInJobb(admin, 842)];
  for (const [nr, forst, sedan] of [[732, null, ettan], [733, ettan, null], [734, ettan, tvaan]] as const) {
    const val = jobbet(malet(nr), { efter: forst });
    const { jobb } = await skriv((tx) => koa(tx, val));
    await assert.rejects(skriv((tx) => koa(tx, { ...val, efter: sedan })), medKod('pagar_redan'), val.mal);
    assert.deepEqual(await skriv((tx) => koa(tx, val)), { jobb, ny: false });
    assert.equal(await antalMed(val.mal), 1);
  }
});

test('beställningens eget jobb jämförs bara på payloaden, inte på personen eller jobbet före', async () => {
  const bestallning = await laggInBestallning(admin, 839, { dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  const fore = await laggInJobb(admin, 843);
  const val = jobbet(malet(735), { bestallning });
  const { jobb } = await skriv((tx) => koa(tx, { ...val, person: bevis(tx) }));
  assert.deepEqual(await skriv((tx) => koa(tx, { ...val, person: bevis(tx, PERSON.b) })), { jobb, ny: false });
  assert.deepEqual(await skriv((tx) => koa(tx, { ...val, person: bevis(tx), efter: fore })), { jobb, ny: false });
});

test('samma beställning och mål med en annan payload nekas, också när jobbet är klart', async () => {
  const val = jobbet(malet(731), { bestallning: await laggInBestallning(admin, 838) });
  const { jobb } = await skriv((tx) => koa(tx, val));
  const annat = () => skriv((tx) => koa(tx, { ...val, payload: { version: 2 } }));
  await assert.rejects(annat(), medKod('annan_bestallning'));
  await flyttaJobb(admin, jobb.id, 'running');
  await flyttaJobb(admin, jobb.id, 'succeeded');
  await assert.rejects(annat(), medKod('annan_bestallning'));
  assert.equal(await antalMed(val.mal), 1);
});

test('en annan beställning på samma mål nekas och sparas inte, men får målet när det är ledigt', async () => {
  const mal = malet(703);
  const { jobb } = await skriv((tx) => koa(tx, jobbet(mal)));
  const bada = (tx: Tx) => bestall(tx, bestallningen(835)).then(({ bestallning }) => koa(tx, jobbet(mal, { bestallning: bestallning.id })));
  await assert.rejects(skriv(bada), medKod('pagar_redan'));
  assert.equal((await admin.query('SELECT FROM studio.orders WHERE request_key = $1', [nyttId(835)])).rows.length, 0);

  await flyttaJobb(admin, jobb.id, 'cancelled');
  assert.equal((await skriv(bada)).ny, true);
  // Och tvärtom: utan beställning ges beställningens jobb tillbaka.
  assert.equal((await skriv((tx) => koa(tx, jobbet(mal)))).ny, false);
});

test('ett jobb som håller på att avbrytas ges aldrig tillbaka som det nya', async () => {
  const mal = malet(704);
  const bestallning = await laggInBestallning(admin, 836);
  const { jobb } = await skriv((tx) => koa(tx, jobbet(mal, { bestallning })));
  await begarForbi(admin, jobb.id);
  await assert.rejects(skriv((tx) => koa(tx, jobbet(mal))), medKod('avbryts'));
  const annan = await laggInBestallning(admin, 837);
  await assert.rejects(skriv((tx) => koa(tx, jobbet(mal, { bestallning: annan }))), medKod('avbryts'));
  // Beställningens eget klick får sitt jobb och ser att det är begärt avbrutet.
  const eget = await skriv((tx) => koa(tx, jobbet(mal, { bestallning })));
  assert.deepEqual([eget.jobb.id, eget.jobb.avbrottBegart, eget.ny], [jobb.id, NU, false]);
});

test('köandet nekar fel form, namn i payload, fel bevis och det som inte finns', async () => {
  const nej = async (kod: Parameters<typeof medKod>[0], andrat: Partial<Kovarde>): Promise<void> =>
    assert.rejects(skriv((tx) => koa(tx, jobbet(malet(705), andrat))), medKod(kod), JSON.stringify(andrat));
  await nej('felformad', { typ: 'okand-typ' as Jobbtyp });
  for (const mal of ['', 'två ord', 'Fornamn-Efternamn']) await nej('felformad', { mal });
  await nej('felformad', { payload: { namn: 'Person A' } });
  await nej('saknas', { bestallning: OKANT });
  await nej('saknas', { efter: OKANT });
  assert.equal(await antalMed(malet(705)), 0);
});

test('jobbets person är beställningens dealers, och bara ett bevis för radering duger till raderingen', async () => {
  const bestallning = await laggInBestallning(admin, 840, { dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  const med = (person: (tx: Tx) => Kovarde['person'], andrat: Partial<Kovarde> = {}) =>
    skriv((tx) => koa(tx, jobbet(malet(706), { bestallning, person: person(tx), ...andrat })));
  await assert.rejects(med(() => null), medKod('fel_person'));
  await assert.rejects(med((tx) => bevis(tx, PERSON.b)), medKod('fel_person'));
  await assert.rejects(med((tx) => bevis(tx, PERSON.a, 'radera')), medKod('fel_person'));
  assert.equal((await med((tx) => bevis(tx))).jobb.personId, PERSON.a);

  const radera = { typ: 'radera-person', mal: malet(707), bestallning: null } as const;
  await assert.rejects(med(() => null, radera), medKod('fel_person'));
  await assert.rejects(med((tx) => bevis(tx), radera), medKod('fel_person'));
  const { jobb } = await med((tx) => bevis(tx, PERSON.a, 'radera'), radera);
  assert.deepEqual([jobb.personId, jobb.hogstForsok], [PERSON.a, 20]);
});

test('en person som raderas eller är raderad får varken beställning eller jobb, och nejet bär inget ur databasen', async () => {
  const [person, dealerId] = [nyttId(805), nyttId(815)];
  await admin.query("INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, 'person-e', 'Person E', $2)", [person, SKAPARE]);
  await admin.query("INSERT INTO studio.dealers (id, slug, label, person_id) VALUES ($1, 'dealer-815', 'Dealer 5', $2)", [dealerId, person]);
  const bestallE = (nr: number) => skriv((tx) => bestall(tx, bestallningen(nr, { dealerId, person: bevis(tx, person), notering: 'Fornamn Efternamn' })));
  const koaE = (mal: string, bestallning: string | null) => skriv((tx) => koa(tx, jobbet(mal, { bestallning, person: bevis(tx, person) })));
  const { bestallning } = await bestallE(828);
  const antal = async (): Promise<unknown> => (await admin.query(
    'SELECT (SELECT count(*) FROM studio.orders) AS bestallningar, (SELECT count(*) FROM studio.jobs) AS jobb')).rows;
  const fore = await antal();

  for (const lage of ["status = 'erasing'", "status = 'erased', erased_at = now()"]) {
    await admin.query(`UPDATE studio.persons SET ${lage} WHERE id = $1`, [person]);
    // En ny nyckel, nyckeln som redan har en beställning, beställningens jobb och ett jobb utan beställning.
    for (const [vad, gor] of Object.entries({
      ny: () => bestallE(829), samma: () => bestallE(828), jobb: () => koaE(malet(715), bestallning.id), utan: () => koaE(malet(716), null),
    })) {
      await assert.rejects(gor(), (fel: unknown) => {
        assert.ok(fel instanceof JobbFel, `${vad}, ${lage}: ${String(fel)}`);
        assert.deepEqual([fel.kod, fel.status, fel.message, fel.falt], ['person_raderas', 409, 'person_raderas', undefined]);
        const text = `${String(fel.stack)}${JSON.stringify(fel)}${inspect(fel, { depth: null, showHidden: true })}`;
        for (const ord of ['Personen raderas', 'only_active_person', 'Fornamn', person, dealerId]) assert.ok(!text.includes(ord), `${vad}: ${ord}`);
        return true;
      });
    }
    assert.deepEqual(await antal(), fore, lage);
  }
});

// Avbrottet ------------------------------------------------------------------------------------------------------

const avbryt = (jobbId: string, nu = NU, kontoId: string = SKAPARE) => skriv((tx) => begarAvbrott(tx, { jobbId, kontoId, nu }));
const begaran = async (id: string): Promise<unknown[]> => {
  const { status, cancel_requested_at, cancel_requested_by } = await radenFor(admin, id);
  return [status, cancel_requested_at, cancel_requested_by];
};

test('avbrott på ett köat och ett pågående jobb begärs en gång, och den första begäran gäller', async () => {
  const [koat, pagar] = [await laggInJobb(admin, 850), await laggInJobb(admin, 851)];
  await flyttaJobb(admin, pagar, 'running');
  // Ett köp som bara är godkänt är inte skickat.
  await laggInKop(admin, 880, pagar, 'approved');
  for (const [id, lage] of [[koat, 'queued'], [pagar, 'running']] as const) {
    assert.equal(await avbryt(id), 'begart');
    assert.equal(await avbryt(id, efter(NU, 60), ANNAT_KONTO), 'begart');
    assert.deepEqual(await begaran(id), [lage, NU, SKAPARE], 'studion ändrar aldrig läget');
  }
});

test('avbrott på ett avslutat jobb, en radering, ett skickat köp och ett okänt jobb ändrar inget', async () => {
  for (const [nr, lage] of (['succeeded', 'failed', 'cancelled'] as const).entries()) {
    const id = await laggInJobb(admin, 852 + nr);
    await flyttaJobb(admin, id, 'running');
    await flyttaJobb(admin, id, lage);
    assert.equal(await avbryt(id), 'redan_klart');
    assert.deepEqual(await begaran(id), [lage, null, null]);
  }
  const radering = await laggInJobb(admin, 855, { kind: 'radera-person', person_id: PERSON.b });
  assert.equal(await avbryt(radering), 'gar_inte');
  assert.deepEqual(await begaran(radering), ['queued', null, null]);
  for (const [nr, lage] of (['submitted', 'unknown', 'succeeded', 'failed'] as const).entries()) {
    const id = await laggInJobb(admin, 856 + nr, { kind: 'okand-typ' });
    await flyttaJobb(admin, id, 'running');
    await laggInKop(admin, 881 + nr, id, lage);
    assert.equal(await avbryt(id), 'gar_inte', lage);
    assert.deepEqual(await begaran(id), ['running', null, null]);
  }
  await assert.rejects(avbryt(OKANT), medKod('saknas'));
  await assert.rejects(avbryt('x'), medKod('felformad'));
});

// Läsningen ------------------------------------------------------------------------------------------------------

test('lasJobb hittar på id, beställning, mål och person, också genom beställningens dealer', async () => {
  // En egen person: person B har jobb ur andra prov.
  const person_id = nyttId(803);
  await admin.query("INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, 'person-c', 'Person C', $2)", [person_id, SKAPARE]);
  const utan = await laggInBestallning(admin, 860);
  const ids = {
    egen: await laggInJobb(admin, 861, { person_id }),
    // Skrivet innan dealern fick sin person: bara beställningen leder dit.
    genomDealern: await laggInJobb(admin, 862, { order_id: utan, created_at: efter(NU, 1) }),
    okand: await laggInJobb(admin, 863, { kind: 'framtida-typ', person_id, target_key: 'mal/las', created_at: efter(NU, 2) }),
    klart: await laggInJobb(admin, 864, { person_id }),
    annan: await laggInJobb(admin, 865),
    radering: await laggInJobb(admin, 866, { kind: 'radera-person', person_id, created_at: efter(NU, 3) }),
  };
  await flyttaJobb(admin, ids.okand, 'running');
  await flyttaJobb(admin, ids.klart, 'running');
  await flyttaJobb(admin, ids.klart, 'succeeded');
  const las = async (urval: Parameters<typeof lasJobb>[1]) => (await lasJobb(studio, urval)).map(({ id }) => id);

  assert.deepEqual(await las({ id: ids.klart }), [ids.klart]);
  assert.deepEqual(await las({ id: OKANT }), []);
  assert.deepEqual(await las({ bestallningId: utan }), [ids.genomDealern]);
  assert.deepEqual(await las({ typ: 'framtida-typ', mal: 'mal/las' }), [ids.okand]);
  assert.equal((await lasJobb(studio, { id: ids.okand }))[0]!.typ, 'framtida-typ');
  const { rows: [rad] } = await admin.query<{ payload: unknown }>('SELECT payload FROM studio.jobs WHERE id = $1', [ids.klart]);
  assert.deepEqual([await lasPayload(studio, ids.klart), await lasPayload(studio, OKANT)], [rad!.payload, null]);

  assert.deepEqual(await las({ personId: person_id, dealerIds: [] }), [ids.egen, ids.okand, ids.radering]);
  const medDealer = await las({ personId: person_id, dealerIds: [DEALER.utanPerson] });
  assert.ok(medDealer.includes(ids.genomDealern));
  assert.ok(!medDealer.includes(ids.klart) && !medDealer.includes(ids.annan));
  await assert.rejects(lasJobb(studio, { personId: person_id, dealerIds: ['x'] }), medKod('felformad'));
});

test('raderingens urval hittar ett jobb utan person och beställning bara genom målet', async () => {
  const [personId, dealerId] = [nyttId(804), nyttId(818)];
  await admin.query("INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, 'person-d', 'Person D', $2)", [personId, SKAPARE]);
  await admin.query("INSERT INTO studio.dealers (id, slug, label, person_id) VALUES ($1, 'dealer-818', 'Dealer 8', $2)", [dealerId, personId]);
  const koat = async (typ: Jobbtyp, mal: string) => (await skriv((tx) => koa(tx, jobbet(mal, { typ })))).jobb.id;
  const ids = [await koat('ta-emot-docka', `dealer/${dealerId}/1`), await koat('tvatta-bild', `person:${personId}`)];
  const las = async (dealerIds: string[]) => (await lasJobb(studio, { personId, dealerIds })).map(({ id }) => id).sort();
  assert.deepEqual(await las([dealerId]), ids.toSorted());
  assert.deepEqual(await las([]), [ids[1]]);
});

test('ett jobb utan person och beställning nekas när målet inte säger vem det gäller, för då hittar raderingen det aldrig', async () => {
  const id = nyttId(905);
  const mal = [`fil/${id}`, `rorelse:${id}:1`, id, 'dealer', 'person/3', `dealer/1/${id}`, `${id}/dealer`, `fil/${id}/person`, `dealer/${'ab'.repeat(32)}`];
  for (const ett of mal) {
    await assert.rejects(skriv((tx) => koa(tx, jobbet(ett))), (fel: unknown) => medKod('felformad')(fel) && (fel as JobbFel).falt === 'mal', ett);
    assert.equal(await antalMed(ett), 0, ett);
  }
  // Med ett bevis eller en beställning leder jobbet till personen, vad målet än är. Ordet får också stå längre in i målet.
  const bestallning = await laggInBestallning(admin, 844);
  assert.equal((await skriv((tx) => koa(tx, { ...jobbet(`fil/${id}`), person: bevis(tx) }))).ny, true);
  assert.equal((await skriv((tx) => koa(tx, jobbet(`rorelse/${id}`, { bestallning })))).ny, true);
  assert.equal((await skriv((tx) => koa(tx, jobbet(`fil:${id}:dealer:${DEALER.utanPerson}`)))).ny, true);
});

test('lasBestallningar ger de nyaste först, med jobben, och går att bläddra i', async () => {
  const dealerId = nyttId(819);
  await admin.query("INSERT INTO studio.dealers (id, slug, label) VALUES ($1, 'dealer-819', 'Dealer 9')", [dealerId]);
  const ids = [await laggInBestallning(admin, 870, { dealer_id: dealerId }), await laggInBestallning(admin, 871, { dealer_id: dealerId }), await laggInBestallning(admin, 872, { dealer_id: dealerId })];
  const jobb = [await laggInJobb(admin, 873, { order_id: ids[1], created_at: efter(NU, 1) }), await laggInJobb(admin, 874, { order_id: ids[1] })];

  const [ny, mitten] = await lasBestallningar(studio, { dealerId, hogst: 2 });
  assert.deepEqual([ny!.id, ny!.jobb, mitten!.id, mitten!.jobb.map(({ id }) => id)], [ids[2], [], ids[1], [jobb[1], jobb[0]]]);
  assert.deepEqual((await lasBestallningar(studio, { dealerId, foreNummer: mitten!.nummer, hogst: 2 })).map(({ id }) => id), [ids[0]]);
  assert.deepEqual(await lasBestallningar(studio, { id: ids[1]! }), [mitten]);
  assert.deepEqual(await lasBestallningar(studio, { id: OKANT }), []);
  assert.equal((await lasBestallningar(studio, { hogst: 1 }))[0]!.id, ids[2], 'utan dealer kommer alla');
  for (const hogst of [0, 101, 1.5]) await assert.rejects(lasBestallningar(studio, { hogst }), medKod('felformad'));
});
