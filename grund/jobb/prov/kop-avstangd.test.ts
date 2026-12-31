// Köpspärren är stängd med tre lås, och här prövas vart och ett: genom dörren och mot en nyinstallerad databas. Faller ett av
// proven har någon öppnat spärren mot en riktig leverantör. Läs Öppna spärren i LAS-MIG.md innan provet ändras.
// Filen läser aldrig hjalp-kop.ts, för den lägger en påhittad leverantör i listorna.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { type Roll, transaktion } from '@scout/grund-databas';
import * as dorren from '@scout/grund-jobb';
import { nyPglite } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { REGLER } from '../jobbtyper.ts';
import { PRISLISTOR } from '../leverantorer.ts';
import { DEALER, laggInBestallning, laggInUnderlag, medKod, SKAPARE } from './hjalp.ts';

const { pool: admin, som } = await nyPglite({ after } as unknown as TestContext);
/** Läst innan provet lägger in något. */
const { rows: takFranInstallationen } = await admin.query('SELECT * FROM studio.purchase_limits');
await laggInUnderlag(admin);
const studio = som('studio');

const godkann = (bestallningId: string, typ: dorren.Jobbtyp) => transaktion(studio, (tx) => dorren.godkannKop(tx, {
  bestallningId, leverantor: 'leverantor-1', typ, payload: { version: 1 }, mal: `dealer/${DEALER.utanPerson}/1`, efter: null, visat: 'ab'.repeat(32),
  person: null, kontoId: SKAPARE, nu: NU,
}));

test('första låset: ingen leverantör har en prislista, så inget har ett pris', () => {
  assert.deepEqual(Object.keys(PRISLISTOR), []);
  for (const typ of dorren.JOBBTYPER) {
    assert.throws(() => dorren.planera({ leverantor: 'leverantor-1', typ, recept: { version: 1 } }), medKod('kop_avstangt'), typ);
  }
});

test('andra låset: ingen jobbtyp är betald, så ett godkännande nekas också med ett tak, och dörren har ingen väg förbi', async () => {
  assert.deepEqual(Object.entries(REGLER).filter(([, regel]) => regel.betald).map(([typ]) => typ), []);
  // Bara namnen som får finnas. Med koaBetalt eller markeraSkickat ute går det att köa eller skicka utan spärren.
  assert.deepEqual(Object.keys(dorren).filter((namn) => /kop|betal|skicka|pris|planera|regler|redut/i.test(namn)).sort(),
    ['KOPLAGEN', 'avslutaKop', 'godkannKop', 'kopLage', 'lasKop', 'planera', 'redUt', 'skickaKop']);
  const id = await laggInBestallning(admin, 820);
  try {
    await admin.query("INSERT INTO studio.purchase_limits (provider, per_purchase, per_day, approver_id) VALUES ('leverantor-1', 100, 100, $1)", [SKAPARE]);
    for (const typ of dorren.JOBBTYPER) await assert.rejects(godkann(id, typ), medKod('felformad'), typ);
    assert.equal((await dorren.kopLage(studio, { leverantor: 'leverantor-1', nu: NU })).avstangt, true, 'ett tak räcker inte');
  } finally {
    await admin.query('DELETE FROM studio.purchase_limits');
  }
});

test('tredje låset: en ny databas har inget tak, ingen roll kan skriva ett, och utan det nekas köpet', async () => {
  assert.deepEqual(takFranInstallationen, []);
  for (const roll of ['studio', 'dealerworker', 'webb', 'spelserver'] satisfies Roll[]) {
    await assert.rejects(som(roll).query(
      `INSERT INTO studio.purchase_limits (provider, per_purchase, per_day, approver_id) VALUES ('leverantor-1', 1, 1, '${SKAPARE}')`), { code: '42501' }, roll);
  }
  await assert.rejects(godkann(await laggInBestallning(admin, 821), 'baka-rorelser'), medKod('kop_avstangt'));
  assert.deepEqual(await dorren.kopLage(studio, { leverantor: 'leverantor-1', nu: NU }), { avstangt: true, perKop: 0, perDygn: 0, anvant: 0, kvar: 0, kvarCent: 0 });
  const { rows } = await admin.query('SELECT (SELECT count(*) FROM studio.jobs) AS jobb, (SELECT count(*) FROM studio.purchases) AS kop');
  assert.deepEqual(rows, [{ jobb: 0, kop: 0 }]);
});
