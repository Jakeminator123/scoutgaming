// En dealers egen rörelse: filens rad, filen och rörelsens rader, ett steg i taget, och vad som nekas. Databasen i processen och ett
// lager i en tillfällig mapp. Det som kräver två anslutningar står i egna-samtidigt.test.ts. Personen och rörelserna är påhittade.
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import { type Databaspool, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering, FilFel, filsokvag, markeraRaderad, type PrivatLager, registreraFil } from '@scout/grund-filer';
import { borjaRadera, lamnaSamtycke, raderingsfoljd, skapaPerson } from '@scout/innehall-personer/lagring';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import type { GjordUr, Rorelse } from '../format.ts';
import { baklanges } from '../harled.ts';
import { type Egenrad, type Egenrorelse, laggEgenfil, lasEgenfil, lasEgna, sparaEgen, sparaRorelse, STORSTA_EGENFIL } from '../lagring.ts';
import { Paketfel } from '../paket/las.ts';
import { oppnaLagring } from './lagret-hjalp.ts';
import { helGiv, kallkort, markerUt } from './provspar.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000b${nr}`;
const PERSON = { id: nyttId(101), namn: 'Provperson A' };
const [BEVIS, MED] = [nyttId(102), nyttId(103)];
const NYCKEL = nyttId(201);

async function varld(t: TestContext) {
  const lagring = await oppnaLagring(t);
  const { admin, som, filer, lager } = lagring;
  await laggInFixtur(admin);
  mkdirSync(join(filer, 'private'));
  const studio = som('studio');
  const rader = async (sql: string, ...varden: unknown[]): Promise<Rad[]> => (await admin.query(sql, varden)).rows.map((rad) => ({ ...rad }));
  const idt = async (tabell: string, slug: string): Promise<string> => (await rader(`SELECT id FROM studio.${tabell} WHERE slug = $1`, slug))[0]!['id'] as string;
  const gor = <T>(arbete: (tx: Tx) => Promise<T>, pool: Databaspool = studio): Promise<T> => transaktion(pool, arbete);

  await gor(async (tx) => {
    await skapaPerson(tx, { ...PERSON, kontoId: ID.konton.scout, nu: NU });
    const [sha256, contentType] = ['ab'.repeat(32), 'application/pdf'];
    await registreraFil(tx, { id: BEVIS, slag: 'personer', store: 'blob', path: filsokvag('personer', BEVIS, sha256, contentType), sha256, bytes: 4, contentType, personId: PERSON.id });
    await lamnaSamtycke(tx, { personId: PERSON.id, samtycke: 'bygga-och-visa', textversion: 'text-1', satt: 'papper', bevisFilId: BEVIS, kontoId: ID.konton.scout, nu: NU });
  });
  await admin.query("INSERT INTO studio.dealers (id, slug, label, person_id) VALUES ($1, 'prov-med', 'Provdealer', $2)", [MED, PERSON.id]);

  const [en, annan, paketets] = [await idt('dealers', 'dealer-1'), await idt('dealers', 'dealer-2'), await idt('motions', 'kort-1')];
  const gjord = (ur: GjordUr): Rorelse => ({ ...helGiv(kallkort('P2H1C1')), gjordUr: ur });
  const rorelse = gjord({ rorelse: paketets, version: 1, satt: 'flyttat kort' });
  type Andrat = Partial<Parameters<typeof laggEgenfil>[1]> & { lager?: Partial<PrivatLager>; pool?: Databaspool };
  /** Steg 1 och 2. Utan annat för den första dealern, som saknar person. */
  const lagg = ({ lager: byt, pool = studio, ...andrat }: Andrat = {}, avbryt?: AbortSignal): Promise<Egenrorelse> =>
    laggEgenfil({ pool, lager: { ...lager, ...byt } }, { nyckel: NYCKEL, dealerId: en, personId: null, rorelse, nu: NU, ...andrat }, avbryt);
  const spara = (egen: Egenrorelse): Promise<'ny' | 'fanns'> => gor((tx) => sparaEgen(tx, egen, NU));
  return {
    admin, som, studio, lager, gor, rader, lagg, spara, en, annan, paketets, rorelse, gjord,
    /** Alla filer i det privata lagret, med sökvägen som i registret. */
    lagrade: (): string[] => readdirSync(join(filer, 'private'), { recursive: true, encoding: 'utf8' }).filter((fil) => fil.endsWith('.json')).map((fil) => fil.replaceAll('\\', '/')),
    plats: (path: string): string => join(filer, 'private', path),
    egnaFiler: () => rader("SELECT id, path, person_id, content_type FROM studio.assets WHERE path LIKE 'rorelser/%' ORDER BY id"),
    egnaRorelser: () => rader('SELECT * FROM studio.motions WHERE dealer_id IS NOT NULL ORDER BY id'),
    lasFilen: async ({ id, dealerId }: Egenrorelse): Promise<Rorelse> => {
      const arbetare = som('dealerworker');
      const [rad] = await lasEgna(arbetare, { dealerId, ids: [id] });
      const { rows: [fil] } = await arbetare.query<{ path: string; sha256: string; bytes: number; contentType: string }>(
        'SELECT path, sha256, bytes, content_type AS "contentType" FROM studio.assets WHERE id = $1', [rad!.filId]);
      return lager.medProvadFil({ store: 'blob', ...fil! }, async (oppen) => lasEgenfil(await oppen.readFile(), rad!));
    },
  };
}

const nej = (kod: string) => (fel: unknown): boolean => {
  assert.ok(fel instanceof SakertFel, inspect(fel));
  assert.equal(fel.kod, kod);
  return true;
};

test('samma nyckel två gånger ger en fil och en rörelse, som jobbet läser tillbaka hel', async (t) => {
  const v = await varld(t);
  for (const [dealerId, personId, nyckel] of [[v.en, null, NYCKEL], [MED, PERSON.id, nyttId(202)]] as const) {
    const egen = await v.lagg({ dealerId, personId, nyckel });
    assert.equal(await v.spara(egen), 'ny');
    // Fälten i en annan ordning är samma rörelse.
    const omkastad = Object.fromEntries(Object.entries(v.rorelse).toReversed()) as unknown as Rorelse;
    assert.deepEqual(await v.lagg({ dealerId, personId, nyckel, rorelse: omkastad }), egen);
    assert.equal(await v.spara(egen), 'fanns');

    const { id, filId } = egen;
    const [fil] = (await v.egnaFiler()).filter((en) => en['id'] === filId);
    assert.deepEqual([fil!['person_id'], fil!['content_type']], [personId, 'application/json']);
    assert.ok(v.lagrade().includes(fil!['path'] as string));
    assert.deepEqual(await v.lasFilen(egen), { ...v.rorelse, id, version: 1, namn: 'Egen rörelse' });
    const [rad] = await v.rader('SELECT slug, label, dealer_id FROM studio.motions WHERE id = $1', id);
    assert.deepEqual(rad, { slug: `egen-${id}`, label: 'Egen rörelse', dealer_id: dealerId });
  }
  assert.deepEqual([(await v.egnaRorelser()).length, (await v.egnaFiler()).length, v.lagrade().length], [2, 2, 2]);
});

test('samma nyckel med annat innehåll eller en annan dealer nekas, och det som är sparat står kvar', async (t) => {
  const v = await varld(t);
  const egen = await v.lagg();
  await v.spara(egen);
  const fore = [await v.egnaRorelser(), await v.egnaFiler(), v.lagrade()];
  const annat = { ...v.rorelse, spar: { ...v.rorelse.spar, hip: [0, 0, 0] } };
  await assert.rejects(v.lagg({ rorelse: annat }), nej('inaktuell'), 'annat innehåll');
  await assert.rejects(v.lagg({ dealerId: v.annan }), nej('inaktuell'), 'en annan dealer');
  await assert.rejects(v.lagg({ dealerId: MED, personId: PERSON.id }), nej('inaktuell'), 'en dealer med person');
  await assert.rejects(v.spara({ ...egen, dealerId: v.annan }), nej('inaktuell'), 'en annan dealer i sista steget');
  assert.deepEqual([await v.egnaRorelser(), await v.egnaFiler(), v.lagrade()], fore);
});

test('en rörelse görs bara ur paketets och dealerns egna, också när ingen av dealrarna har en person', async (t) => {
  const v = await varld(t);
  const min = await v.lagg();
  await v.spara(min);
  const ur = v.gjord({ rorelse: min.id, version: 1, satt: 'flyttat kort' });
  const fore = await v.egnaFiler();
  await assert.rejects(v.lagg({ nyckel: nyttId(203), dealerId: v.annan, rorelse: ur }), nej('saknas'), 'en annan dealers');
  await assert.rejects(v.lagg({ nyckel: nyttId(203), rorelse: v.gjord({ rorelse: min.id, version: 2, satt: 'flyttat kort' }) }), nej('saknas'), 'okänd version');
  assert.deepEqual(await v.egnaFiler(), fore, 'nejet kommer före filen');
  const egen = await v.lagg({ nyckel: nyttId(203), rorelse: ur });
  await assert.rejects(v.spara({ ...egen, dealerId: v.annan }), nej('saknas'), 'i sista steget');
  assert.equal(await v.spara(egen), 'ny');
});

test('de tre sätten får databasens ord, och källans ursprung och rättighet ärvs', async (t) => {
  const v = await varld(t);
  const kalla = { rorelse: v.paketets, version: 1 };
  const fallen: readonly (readonly [Rorelse, string])[] = [
    [v.rorelse, 'flyttat-kort'],
    [{ ...baklanges(markerUt(3), { id: 'prov-in', version: 1, namn: 'In' }), gjordUr: { ...kalla, satt: 'baklänges' } }, 'baklanges'],
    [v.gjord({ ...kalla, satt: 'justerad', andringar: [{ del: 'blick', sida: null, tid: 1, varar: 0.5, flytt: [0.1, 0, 0], huvud: true }] }), 'justerad'],
  ];
  for (const [nr, [rorelse, satt]] of fallen.entries()) {
    const egen = await v.lagg({ nyckel: nyttId(210 + nr), rorelse });
    assert.equal(await v.spara(egen), 'ny');
    const [rad] = await v.rader(
      `SELECT m.action, m.seat, m.card, m.direction, v.frames, v.derived_motion_id AS ur, v.derived_motion_version AS version, v.derived_by AS satt, v.source, v.rights
      FROM studio.motions m JOIN studio.motion_versions v ON v.motion_id = m.id WHERE m.id = $1`, egen.id);
    assert.deepEqual(rad, {
      action: rorelse.handling, seat: rorelse.plats, card: rorelse.kort, direction: rorelse.riktning, frames: rorelse.spar.frames.length,
      ur: v.paketets, version: 1, satt, source: 'drawn', rights: 'cleared',
    });
    assert.deepEqual((await v.lasFilen(egen)).gjordUr, rorelse.gjordUr);
  }
});

test('läsningen ger bara dealerns egna, i senaste version, och aldrig en vars fil är begärd bort', async (t) => {
  const v = await varld(t);
  const [min, borta] = [await v.lagg(), await v.lagg({ nyckel: nyttId(204) })];
  const annans = await v.lagg({ nyckel: nyttId(205), dealerId: v.annan });
  for (const egen of [min, borta, annans]) await v.spara(egen);
  await v.gor((tx) => begarRadering(tx, { ids: [borta.filId] }));
  const ids = [min.id, borta.id, annans.id, v.paketets, nyttId(999), 'inte-ett-id'];
  const las = (dealerId: string, valda: readonly string[] = ids): Promise<readonly Egenrad[]> => lasEgna(v.som('dealerworker'), { dealerId, ids: valda });
  const versionerna = async (dealerId: string) => (await las(dealerId)).map(({ id, version }) => [id, version]);
  assert.deepEqual([await versionerna(v.en), await versionerna(v.annan), await versionerna(MED)], [[[min.id, 1]], [[annans.id, 1]], []]);
  assert.deepEqual(await las(v.en, []), []);
  await v.admin.query(
    `INSERT INTO studio.motion_versions SELECT (jsonb_populate_record(r, '{"version": 2}')).* FROM studio.motion_versions r WHERE r.motion_id = $1`, [min.id]);
  assert.deepEqual(await versionerna(v.en), [[min.id, 2]]);
});

test('ett avbrott efter raden eller efter filen går att köra om, och inget går att välja emellan', async (t) => {
  const v = await varld(t);
  const ids = async (): Promise<number> => (await v.egnaRorelser()).length;
  const avbrott = { spara: () => Promise.reject(new FilFel('lagring')) };
  await assert.rejects(v.lagg({ lager: avbrott }), nej('lagring'));
  assert.deepEqual([(await v.egnaFiler()).length, v.lagrade().length, await ids()], [1, 0, 0], 'raden är sparad, men inte filen');
  await v.lagg();
  assert.deepEqual([(await v.egnaFiler()).length, v.lagrade().length, await ids()], [1, 1, 0], 'filen är sparad, men inte rörelsen');
  // Någon annan hinner före mellan frågan och skrivningen. Filen prövas en gång till och skrivs aldrig över.
  let fragor = 0;
  const egen = await v.lagg({ lager: { provaMetadata: async (post) => (fragor++ === 0 ? 404 : v.lager.provaMetadata(post)) } });
  assert.equal(await v.spara(egen), 'ny');
  assert.deepEqual([fragor, v.lagrade().length, await ids()], [2, 1, 1]);
});

test('en halv fil och ett lager som inte svarar ger fel, och filen rörs inte', async (t) => {
  const v = await varld(t);
  await v.lagg();
  const [path] = v.lagrade();
  writeFileSync(v.plats(path!), 'halv');
  const skrivs = { spara: () => assert.fail('filen skrevs över'), taBort: () => assert.fail('filen togs bort') };
  await assert.rejects(v.lagg({ lager: skrivs }), nej('inaktuell'));
  await assert.rejects(v.lagg({ lager: { ...skrivs, provaMetadata: async () => 503 } }), nej('lagring'));
  assert.deepEqual(await v.egnaRorelser(), []);
  await v.spara(await v.lagg({ nyckel: nyttId(206) }));
});

test('tas personens ja tillbaka mellan stegen sparas inget, och raderingen hittar filen ändå', async (t) => {
  const v = await varld(t);
  const egen = await v.lagg({ dealerId: MED, personId: PERSON.id });
  const { kvitto } = await raderingsfoljd(v.studio, PERSON.id);
  await v.gor((tx) => borjaRadera(tx, { personId: PERSON.id, namn: PERSON.namn, kvitto, kontoId: ID.konton.scout, nu: NU }));
  await assert.rejects(v.spara(egen), nej('person_raderas'));
  await assert.rejects(v.lagg({ dealerId: MED, personId: PERSON.id }), nej('person_raderas'));
  assert.deepEqual(await v.egnaRorelser(), []);
  const filerna = (await v.rader('SELECT asset_id FROM studio.person_files WHERE person_id = $1', PERSON.id)).map((rad) => rad['asset_id']);
  assert.ok(filerna.includes(egen.filId));
});

test('blir filens rad borta medan filen läggs upp ligger ingen fil kvar, men ett ja som tas tillbaka rör den inte', async (t) => {
  const v = await varld(t);
  // Raderingen tog en fil som inte fanns än och märkte raden som borta. Hela raderingen prövas bredvid jobbet, i dealerworkern.
  const radera = async (): Promise<void> => {
    const ids = (await v.egnaFiler()).map((rad) => rad['id'] as string);
    await v.gor(async (tx) => {
      await begarRadering(tx, { ids });
      for (const id of ids) await markeraRaderad(tx, id, new Date());
    }, v.admin);
  };
  const gerUpp = new AbortController();
  const fallen: readonly (readonly [string, Partial<PrivatLager>, AbortSignal?])[] = [
    ['filen hann upp', { spara: async (post, innehall) => (await radera(), v.lager.spara(post, innehall)) }],
    ['filen hann upp, men svaret blev ett fel', {
      spara: async (post, innehall) => {
        await radera();
        await v.lager.spara(post, innehall);
        gerUpp.abort();
        throw new FilFel('lagring');
      },
    }, gerUpp.signal],
  ];
  for (const [nr, [vad, lager, avbryt]] of fallen.entries()) {
    await assert.rejects(v.lagg({ nyckel: nyttId(220 + nr), lager }, avbryt), nej('saknas'), vad);
    assert.deepEqual([(await v.egnaFiler()).length, v.lagrade()], [nr + 1, []], vad);
  }

  const taTillbaka: Partial<PrivatLager> = {
    spara: async (post, innehall) => {
      await v.admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [PERSON.id]);
      return v.lager.spara(post, innehall);
    },
  };
  const egen = await v.lagg({ nyckel: nyttId(222), dealerId: MED, personId: PERSON.id, lager: taTillbaka });
  assert.equal(v.lagrade().length, 1);
  await assert.rejects(v.spara(egen), nej('samtycke_saknas'));
});

test('fel person, fel rörelse, fel roll och ett anrop i en transaktion nekas innan något är sparat', async (t) => {
  const v = await varld(t);
  const fore = [await v.egnaFiler(), await v.egnaRorelser()];
  const sista = v.rorelse.spar.frames.at(-1)!;
  const sa = Math.ceil(STORSTA_EGENFIL / JSON.stringify(sista).length);
  const jattelang = { ...v.rorelse, spar: { ...v.rorelse.spar, frames: [...v.rorelse.spar.frames, ...Array.from({ length: sa }, () => sista)] } };
  const fallen: readonly (readonly [string, string, Parameters<typeof v.lagg>[0]])[] = [
    ['dealerns person glömdes', 'annan_person', { dealerId: MED }],
    ['en dealer utan person', 'annan_person', { personId: PERSON.id }],
    ['okänd dealer', 'saknas', { dealerId: nyttId(998) }],
    ['utan ursprung', 'ogiltigt', { rorelse: { ...v.rorelse, gjordUr: null } }],
    ['en källa utan id i databasen', 'ogiltigt', { rorelse: v.gjord({ rorelse: 'prov-hel-giv', version: 1, satt: 'flyttat kort' }) }],
    ['ett trasigt spår', 'ogiltigt', { rorelse: { ...v.rorelse, landning: 9 } }],
    ['en nyckel med fel form', 'ogiltigt', { nyckel: 'nyckel' }],
    ['för stor', 'for_stor', { rorelse: jattelang }],
    ['dealerworkern', 'otillganglig', { pool: v.som('dealerworker') }],
  ];
  for (const [vad, kod, andrat] of fallen) await assert.rejects(v.lagg({ nyckel: nyttId(207), ...andrat }), nej(kod), vad);
  await assert.rejects(v.gor(() => v.lagg()), nej('ogiltig_transaktion'));
  assert.deepEqual([await v.egnaFiler(), await v.egnaRorelser()], fore);
});

test('en delning från en annan hand sparas med sin källa och läses tillbaka, och den närmaste sparas alltid utan', async (t) => {
  const v = await varld(t);
  const delning = { ...v.rorelse, handling: 'dela', hand: 3 } as const;
  const fallen = [['utan källa', undefined, undefined], ['närmast före', 2, undefined], ['en annan hand', 1, 1]] as const;
  for (const [nr, [vad, franHand, sparad]] of fallen.entries()) {
    const egen = await v.lagg({ nyckel: nyttId(230 + nr), rorelse: { ...delning, ...(franHand && { franHand }) } });
    assert.equal(await v.spara(egen), 'ny', vad);
    assert.equal(await v.spara(egen), 'fanns', vad);
    const [rad] = await lasEgna(v.studio, { dealerId: v.en, ids: [egen.id] });
    assert.deepEqual([rad?.franHand, egen.rorelse.franHand], [sparad, sparad], vad);
    assert.equal(Object.hasOwn(rad!, 'franHand'), sparad !== undefined, 'fältet saknas, det är inte tomt');
    const fil = Buffer.from(JSON.stringify({ form: 1, rorelse: egen.rorelse }));
    assert.deepEqual(lasEgenfil(fil, rad!), egen.rorelse, vad);
    // Raden för delningen från en annan hand godtar aldrig filen från den närmaste, och tvärtom.
    const { franHand: _ur, ...utan } = egen.rorelse;
    const bytt = Buffer.from(JSON.stringify({ form: 1, rorelse: sparad ? utan : { ...egen.rorelse, franHand: 1 } }));
    assert.throws(() => lasEgenfil(bytt, rad!), /annan rörelse/, vad);
  }
  // Samma beställning med en annan källa är ett annat innehåll.
  await assert.rejects(v.lagg({ nyckel: nyttId(230), rorelse: { ...delning, franHand: 1 } }), nej('inaktuell'));

  const fore = [await v.egnaFiler(), await v.egnaRorelser()];
  const fel = [['samma hand', { franHand: 3 }], ['närmast på ett kort', { handling: 'ge-kort', franHand: 2 }], ['ett kort', { handling: 'ge-kort', franHand: 1 }]] as const;
  for (const [vad, andrat] of fel) await assert.rejects(v.lagg({ nyckel: nyttId(239), rorelse: { ...delning, ...andrat } }), nej('ogiltigt'), vad);
  const paketets = (mal: object, handling = 'dela'): Parameters<typeof sparaRorelse>[1] => ({
    id: nyttId(210), slug: 'prov-delning', namn: 'Delning', version: 1, filId: nyttId(211), handling, mal: { plats: 2, hand: 3, ...mal },
    fran: v.rorelse.fran, till: v.rorelse.till, bilderPerSekund: 30, rutor: 9, handbyte: null, bordsform: v.rorelse.bordsform, kalla: 'film', rattighet: 'cleared',
  });
  for (const mal of [{ franHand: 3 }, { franHand: 0 }, { franHand: 1.5 }]) await assert.rejects(v.gor((tx) => sparaRorelse(tx, paketets(mal))), nej('ogiltigt'), JSON.stringify(mal));
  await assert.rejects(v.gor((tx) => sparaRorelse(tx, paketets({ franHand: 1 }, 'ge-kort'))), nej('ogiltigt'));
  await assert.rejects(v.gor((tx) => sparaRorelse(tx, paketets({ franHand: 1 }))), nej('saknas'), 'en rätt källa går vidare till filen, som inte finns');
  assert.deepEqual([await v.egnaFiler(), await v.egnaRorelser()], fore);
});

test('en fil med fel form, en för stor och en annan rads nekas, och felet bär ingen text ur filen', async (t) => {
  const v = await varld(t);
  const [egen, annan] = [await v.lagg(), await v.lagg({ nyckel: nyttId(208) })];
  for (const en of [egen, annan]) await v.spara(en);
  const [rad] = await lasEgna(v.studio, { dealerId: v.en, ids: [egen.id] });
  const fil = (andrat: object = {}, form: unknown = 1): Buffer => Buffer.from(JSON.stringify({ form, rorelse: { ...egen.rorelse, ...andrat } }));
  assert.deepEqual(lasEgenfil(fil(), rad!), egen.rorelse);

  const HEMLIGT = 'hemligt-ur-filen';
  const { rorelse } = egen;
  const fallen: readonly (readonly [string, Uint8Array])[] = [
    ['inte JSON', Buffer.from(`{"${HEMLIGT}`)],
    ['inte en post', Buffer.from(`["${HEMLIGT}"]`)],
    ['ett annat format', fil({}, HEMLIGT)],
    ['ett fält till överst', Buffer.from(JSON.stringify({ form: 1, rorelse, [HEMLIGT]: 1 }))],
    ['ett fält till i rörelsen', fil({ [HEMLIGT]: 1 })],
    ['ett icke-tal', fil({ spar: { ...rorelse.spar, hip: [HEMLIGT, 0, 0] } })],
    ['för stor', Buffer.alloc(STORSTA_EGENFIL + 1, HEMLIGT)],
    ['en annan rörelse', fil({ id: annan.id })],
    ['en annan version', fil({ version: 2 })],
    ['ett annat kort', fil({ kort: 2 })],
    ['en annan ställning', fil({ fran: { namn: HEMLIGT, version: HEMLIGT } })],
    ['färre rutor', fil({ spar: { ...rorelse.spar, frames: rorelse.spar.frames.slice(0, -1) } })],
  ];
  for (const [vad, innehall] of fallen) {
    assert.throws(() => lasEgenfil(innehall, rad!), (fel: unknown) => {
      assert.ok(fel instanceof Paketfel, vad);
      assert.ok(!inspect(fel, { depth: 9, showHidden: true }).includes(HEMLIGT), vad);
      return true;
    }, vad);
  }
});
