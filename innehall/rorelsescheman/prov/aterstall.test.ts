// Ångra som allt eller inget, i en riktig PostgreSQL: raderna ur ett svar blir som de var, eller så ändras ingen.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { inspect } from 'node:util';
import { type Databaspool, Lagringsfel } from '@scout/grund-databas';
import { MATT } from '@scout/innehall-bord/matt';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { BORDETS_TIDER } from '../blackjack/standard-1.ts';
import type { Aterstalld, Klippkort, Klippref, Schemarad, Valrad, Valsvar } from '../format.ts';
import { frysSchema, lasDealernsRorelser, lasKlippval } from '../lagring.ts';
import {
  andrade, ANNAN_DOCKA, aterstall, DOCKA, egen, film, FILMDEALER, gor, INAKTUELL, KEDJAN, kortet, laggInLista, nyttId, OGILTIGT, paketets, PROVLISTAN, raden, rader,
  SAKNAS, tillbaka, valj, type Varld, varld,
} from './klippval-hjalp.ts';

/** Ett andra kort med samma mål och ankare, som dockans klipp kan flyttas till. */
const VINKA: Schemarad = { ...KEDJAN, handling: 'vinka' };
const [HEMMA, BORTA] = [kortet(KEDJAN), kortet(VINKA)];

type Varlden = Varld & { readonly webb: Databaspool };
async function start(t: TestContext): Promise<Varlden> {
  const { admin, som } = await nyProvdatabas(t);
  return { ...await varld(admin, som('studio')), webb: som('webb') };
}
const utanRevision = async ({ studio }: Varld, dealerId: string = DOCKA): Promise<unknown> =>
  (await lasKlippval(studio, dealerId)).val.map((rad) => ({ ...rad, revision: null })).toSorted((a, b) => (a.klipp.id < b.klipp.id ? -1 : 1));
const radenFor = async ({ studio }: Varld, klipp: Klippref, dealerId: string = DOCKA): Promise<Valrad | undefined> =>
  (await lasKlippval(studio, dealerId)).val.find((rad) => rad.klipp.id === klipp.id);
/** Två klipp som är förval på var sitt kort, och svaret när det första tog det andras plats. */
async function medFlytt(v: Varld): Promise<{ flyttat: Klippref; gammalt: Klippref; fore: unknown; svar: Valsvar }> {
  const [flyttat, gammalt] = [await egen(v, 201, KEDJAN), await egen(v, 202, VINKA)];
  await valj(v, { klipp: flyttat, revision: null, val: 'forval', beskrivning: 'Följer med', styrs: true });
  await valj(v, { klipp: gammalt, revision: null, val: 'forval', stamning: 'varm' });
  const fore = await utanRevision(v);
  const svar = await valj(v, { klipp: flyttat, revision: 1, kort: BORTA, val: 'forval' });
  assert.equal(andrade(svar).length, 2);
  return { flyttat, gammalt, fore, svar };
}
/** Begäran nekas, och inte en enda rad är ändrad. */
async function nekas(v: Varld, begarda: readonly Aterstalld[], fel: (fel: unknown) => boolean, vad: string, dealerId?: string): Promise<void> {
  const fore = await rader(v.admin);
  await assert.rejects(aterstall(v, begarda, dealerId), fel, vad);
  assert.deepEqual(await rader(v.admin), fore, vad);
}

test('en flytt som tog ett förvals plats ångras helt, och en gång till ändrar inget', async (t) => {
  const v = await start(t);
  const vilan = raden(({ handling, val }) => handling === 'vila' && val === 'forval');
  const { id } = await paketets(v, 203, vilan);
  const schema = { id: DOCKA, version: 1, namn: 'Dealerns egna val', bordsform: MATT.form, tider: BORDETS_TIDER };
  await gor(v.studio, (tx) => frysSchema(tx, { ...schema, rader: [{ rad: vilan, rorelse: { id, version: 1 } }] }));
  const lasta = async (): Promise<unknown> => Promise.all(['motion_schedules', 'motion_schedule_items', 'scene_versions'].map(async (tabell) => {
    const { rows } = await v.admin.query(`SELECT to_jsonb(r)::text AS rad FROM studio.${tabell} r ORDER BY 1`);
    assert.ok(rows.length > 0, tabell);
    return rows;
  }));
  const last = await lasta();

  const { flyttat, gammalt, fore, svar } = await medFlytt(v);
  // Två tryck samtidigt ger en ändring.
  const svaren = await Promise.all([aterstall(v, tillbaka(svar)), aterstall(v, tillbaka(svar))]);
  assert.deepEqual(svaren.map(({ utfall }) => utfall).sort(), ['oforandrat', 'sparat']);
  assert.deepEqual(await utanRevision(v), fore);
  const sparat = andrade(svaren.find(({ utfall }) => utfall === 'sparat')!);
  assert.deepEqual(sparat.map((rad) => [rad.efter.klipp.id, rad.fore?.revision, rad.efter.revision]), [[flyttat.id, 2, 3], [gammalt.id, 2, 3]], 'i begärans ordning');
  assert.deepEqual(sparat.map(({ efter }) => efter), [await radenFor(v, flyttat), await radenFor(v, gammalt)], 'svaret är raderna som de står i databasen');

  const efter = await rader(v.admin);
  const igen = await aterstall(v, tillbaka(svar).toReversed());
  assert.equal(igen.utfall, 'oforandrat');
  assert.deepEqual(andrade(igen).map(({ efter: rad }) => [rad.klipp.id, rad.revision]), [[gammalt.id, 3], [flyttat.id, 3]]);
  assert.deepEqual(await rader(v.admin), efter);
  assert.deepEqual(await lasta(), last, 'inget låst har ändrats');
});

test('den första flytten av ett klipp ångras med kortet och valet som kartan visade', async (t) => {
  const v = await start(t);
  const [listans, gammalt] = [await paketets(v, 203, KEDJAN), await egen(v, 202, VINKA)];
  const nytt = await egen(v, 204, KEDJAN);
  await laggInLista(v, [[listans, KEDJAN]]);
  await valj(v, { klipp: gammalt, revision: null, val: 'forval', beskrivning: 'Ler' });
  const kartan = () => lasDealernsRorelser(v.studio, { dealerId: DOCKA, lista: PROVLISTAN });
  const visas = async (): Promise<unknown> => (await kartan()).map(({ klipp, kort, val, foljerMed }) => [klipp.id, kort, val, foljerMed]);
  const fore = await visas();
  for (const [{ id }, val, granskning] of [[listans, 'forval', ['godkand', 'godkand']], [nytt, 'bortvald', ['ny', 'underkand']]] as const) {
    const klippet = async () => (await kartan()).find(({ klipp }) => klipp.id === id)!;
    const visad = await klippet();
    assert.deepEqual([visad.rad, visad.val, visad.kort], [null, val, HEMMA]);
    const svar = await valj(v, { klipp: visad.klipp, revision: null, kort: BORTA, val: 'forval' });
    assert.deepEqual(andrade(svar).map((rad) => [rad.efter.klipp.id, rad.fore === null]), [[visad.klipp.id, true], [gammalt.id, false]]);
    assert.equal((await aterstall(v, tillbaka(svar, visad))).utfall, 'sparat');
    assert.deepEqual(await visas(), fore);
    assert.equal((await aterstall(v, tillbaka(svar, visad))).utfall, 'oforandrat');
    // Raden finns kvar: ett ogranskat klipp blir bortvalt, aldrig ogranskat igen.
    assert.deepEqual([visad.granskning, (await klippet()).granskning], granskning);
  }
});

test('ett avbrott mellan de två skrivningarna ändrar inget', async (t) => {
  const v = await start(t);
  const { flyttat, gammalt, fore, svar } = await medFlytt(v);
  const innan = await rader(v.admin);
  // Bryter när den ena raden skrivs, men bara om den andra redan är skriven.
  await v.admin.query(`CREATE FUNCTION studio.prov_avbrott() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF EXISTS (SELECT FROM studio.clip_choices WHERE motion_id = '${flyttat.id}' AND revision = 3) THEN RAISE 'avbrott'; END IF;
    RETURN NEW;
  END $$`);
  await v.admin.query(`CREATE TRIGGER prov_avbrott BEFORE UPDATE ON studio.clip_choices FOR EACH ROW WHEN (NEW.motion_id = '${gammalt.id}') EXECUTE FUNCTION studio.prov_avbrott()`);
  await assert.rejects(aterstall(v, tillbaka(svar)), Lagringsfel);
  assert.deepEqual(await rader(v.admin), innan);
  await v.admin.query('DROP TRIGGER prov_avbrott ON studio.clip_choices');
  assert.equal((await aterstall(v, tillbaka(svar))).utfall, 'sparat', 'nästa försök går');
  assert.deepEqual(await utanRevision(v), fore);
});

test('en gammal revision på den ena raden, eller ett nyare förval på kortet, ändrar ingen av dem', async (t) => {
  const v = await start(t);
  const { flyttat, gammalt, svar } = await medFlytt(v);
  const [forsta, andra] = tillbaka(svar) as [Aterstalld, Aterstalld];
  await valj(v, { klipp: gammalt, revision: 2, beskrivning: 'Ändrad i en annan flik' });
  for (const begarda of [[forsta, andra], [andra, forsta]]) await nekas(v, begarda, INAKTUELL, 'den andra raden har ändrats');

  // Ett tredje klipp är förval på kortet som flytten lämnade tomt, och det är inte med i begäran.
  const nyast = await egen(v, 203, KEDJAN);
  await valj(v, { klipp: nyast, revision: null, val: 'forval' });
  const dagens = [forsta, { ...andra, revision: 3 }];
  await nekas(v, dagens, INAKTUELL, 'ett nyare förval');
  await v.admin.query('UPDATE studio.clip_choices SET resting = true WHERE motion_id = $1', [nyast.id]);
  await nekas(v, dagens, INAKTUELL, 'också när det vilar: det rörs aldrig');
  await valj(v, { klipp: nyast, revision: 1, val: 'variant' });
  assert.equal((await aterstall(v, dagens.toReversed())).utfall, 'sparat', 'ordningen i begäran spelar ingen roll');
  assert.deepEqual([await radenFor(v, flyttat), await radenFor(v, gammalt)].map((rad) => [rad?.kort, rad?.val]), [[HEMMA, 'forval'], [BORTA, 'forval']]);
});

test('ett förval som inte spelades får tillbaka sin plats men väcks aldrig, och en raderad rad är fast', async (t) => {
  const v = await start(t);
  const KONTO = ID.konton.scout;
  const lagen = {
    vilar: 'resting = true', tillbakadragen: `withdrawn_at = now(), withdrawn_by = '${KONTO}'`, 'utbytt källa': `sha256 = '${'c'.repeat(64)}'`,
  };
  for (const [nr, [lage, satt]] of Object.entries(lagen).entries()) {
    const [sover, nytt] = [await egen(v, 210 + nr, KEDJAN), await egen(v, 220 + nr, KEDJAN)];
    await valj(v, { klipp: nytt, revision: null, val: 'variant' });
    await valj(v, { klipp: sover, revision: null, val: 'forval', beskrivning: 'Sover' });
    await v.admin.query(`UPDATE studio.clip_choices SET ${satt} WHERE motion_id = $1`, [sover.id]);
    const fore = await utanRevision(v);
    const svar = await valj(v, { klipp: nytt, revision: 1, val: 'forval' });
    const [nya, gamla] = tillbaka(svar) as [Aterstalld, Aterstalld];
    // Raden får bara tillbaka förvalet, och bara tillsammans med raden som tog det.
    const annat: readonly Partial<Aterstalld>[] = [{ beskrivning: 'Annan text' }, { kort: { ...HEMMA, mal: { ...HEMMA.mal, hand: 3 } } }, { val: 'bortvald' }, { styrs: true }];
    for (const andrat of annat) await nekas(v, [nya, { ...gamla, ...andrat }], INAKTUELL, `${lage}, ${inspect(andrat)}`);
    await nekas(v, [gamla], INAKTUELL, `${lage}, ensam`);
    await nekas(v, [{ ...gamla, val: 'bortvald' }], INAKTUELL, `${lage}, ensam och bortvald`);
    assert.equal((await aterstall(v, [nya, gamla])).utfall, 'sparat', lage);
    assert.deepEqual(await utanRevision(v), fore, lage);
    assert.equal((await aterstall(v, [nya, gamla])).utfall, 'oforandrat', lage);
    await v.admin.query("UPDATE studio.clip_choices SET choice = 'bortvald', frequency = NULL, suffix = NULL");
  }

  const [borta, nytt] = [await egen(v, 231, KEDJAN), await egen(v, 232, KEDJAN)];
  await valj(v, { klipp: borta, revision: null, val: 'forval' });
  const svar = await valj(v, { klipp: nytt, revision: null, val: 'forval' });
  await v.admin.query(`UPDATE studio.clip_choices SET removed_at = now(), removed_by = '${KONTO}' WHERE motion_id = $1`, [borta.id]);
  const [, { efter }] = andrade(svar) as [unknown, { efter: Valrad }];
  const { klipp, hurOfta, slutord, styrs, beskrivning, stamning } = efter;
  const gamla: Aterstalld = { klipp, kort: HEMMA, val: 'forval', revision: 2, hurOfta, slutord, styrs, beskrivning, stamning };
  await nekas(v, [{ ...gamla, klipp: nytt, revision: 1, val: 'bortvald' }, gamla], INAKTUELL, 'raderad');
  await nekas(v, [{ ...gamla, val: 'variant' }], INAKTUELL, 'raderad, också när raden redan är som begärt');
});

test('ett klipp som inte längre passar, eller är underkänt, stoppar båda raderna', async (t) => {
  const v = await start(t);
  const { flyttat, svar } = await medFlytt(v);
  await v.admin.query("UPDATE studio.motion_versions SET rights = 'blocked' WHERE motion_id = $1", [flyttat.id]);
  const fore = await rader(v.admin);
  assert.deepEqual(await aterstall(v, tillbaka(svar)), { utfall: 'passar_inte', besked: ['sparrad'] });
  assert.deepEqual(await rader(v.admin), fore);
  const [sparrat, gamla] = tillbaka(svar) as [Aterstalld, Aterstalld];
  assert.equal((await aterstall(v, [{ ...sparrat, val: 'bortvald' }, gamla])).utfall, 'sparat', 'bortvalt går alltid');

  // Filmens krav kommer ur kortets förval, så som kortet blir.
  const [forval, annan] = [await film(v, 301, KEDJAN), await film(v, 302, KEDJAN, { kamera: 'kamera-2' })];
  await valj(v, { klipp: annan, revision: null, val: 'variant' });
  await valj(v, { klipp: annan, revision: 1, val: 'bortvald' });
  await valj(v, { klipp: forval, revision: null, val: 'forval' });
  const falt = { kort: HEMMA, hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null } as const;
  const varianten = { ...falt, klipp: annan, revision: 2, val: 'variant' } as const;
  assert.deepEqual(await aterstall(v, [varianten], FILMDEALER), { utfall: 'passar_inte', besked: ['fel_kamera'] });
  const bort = { ...falt, klipp: forval, revision: 1, val: 'bortvald' } as const;
  assert.equal((await aterstall(v, [varianten, bort], FILMDEALER)).utfall, 'sparat', 'utan förvalet finns inget krav');
  v.filmer.set(annan.id, { ...v.filmer.get(annan.id)!, underkant: true, kanSpelas: false });
  await nekas(v, [{ ...varianten, revision: 3, val: 'forval' }], INAKTUELL, 'underkänt', FILMDEALER);
  assert.equal((await aterstall(v, [{ ...varianten, revision: 3, val: 'bortvald' }], FILMDEALER)).utfall, 'sparat');
});

test('en annan dealers klipp och kort nås aldrig, och det som inte kan komma ur ett tryck nekas', async (t) => {
  const v = await start(t);
  const { svar } = await medFlytt(v);
  const [flyttat, gammalt] = tillbaka(svar) as [Aterstalld, Aterstalld];
  const grannens = await egen(v, 203, KEDJAN, { dealerId: ANNAN_DOCKA });
  const GRANNKORT: Klippkort = { ...HEMMA, handling: 'nicka' };
  await valj(v, { klipp: await egen(v, 204, { ...KEDJAN, handling: 'nicka' }, { dealerId: ANNAN_DOCKA }), dealerId: ANNAN_DOCKA, revision: null, val: 'forval' });
  await valj(v, { klipp: grannens, dealerId: ANNAN_DOCKA, revision: null, val: 'forval' });
  await nekas(v, [flyttat, { ...gammalt, klipp: grannens, revision: 1 }], SAKNAS, 'grannens klipp');
  await nekas(v, [flyttat, { ...gammalt, kort: GRANNKORT }], SAKNAS, 'grannens kort');
  await nekas(v, [flyttat, { ...gammalt, kort: { ...BORTA, handling: 'Provfigur Gamma' } }], SAKNAS, 'ett påhittat kort');
  await nekas(v, [flyttat, gammalt], SAKNAS, 'raderna hos en annan dealer', ANNAN_DOCKA);
  await nekas(v, [flyttat, gammalt], SAKNAS, 'en okänd dealer', nyttId(199));
  await nekas(v, [{ ...flyttat, klipp: await egen(v, 205, KEDJAN) }], INAKTUELL, 'ett klipp utan rad');

  const fel: Readonly<Record<string, readonly Aterstalld[]>> = {
    'inga rader': [], 'tre rader': [flyttat, gammalt, { ...gammalt, klipp: grannens }], 'samma klipp två gånger': [flyttat, { ...flyttat, val: 'variant' }],
    'två förval på ett kort': [{ ...flyttat, kort: BORTA }, gammalt], 'hur ofta på ett förval': [flyttat, { ...gammalt, hurOfta: 'ofta' }],
    'slutord på ett bortval': [flyttat, { ...gammalt, val: 'bortvald', slutord: 'nick' }], 'fel revision': [flyttat, { ...gammalt, revision: 0 }],
    'för lång text': [flyttat, { ...gammalt, beskrivning: 'å'.repeat(501) }], 'fel id': [{ ...flyttat, klipp: { slag: 'film', id: 'x' } }],
  };
  for (const [vad, begarda] of Object.entries(fel)) await nekas(v, begarda, OGILTIGT, vad);
  await nekas(v, [flyttat, gammalt], OGILTIGT, 'fel dealer', 'x');
  // Två förval som byter plats går inte att skriva i någon ordning.
  await aterstall(v, [flyttat, gammalt]);
  await nekas(v, [{ ...flyttat, revision: 3, kort: BORTA }, { ...gammalt, revision: 3, kort: HEMMA }], OGILTIGT, 'byter plats');
});

test('rollen webb nekas', async (t) => {
  const v = await start(t);
  const { svar } = await medFlytt(v);
  await nekas({ ...v, studio: v.webb }, tillbaka(svar), (fel) => fel instanceof Lagringsfel, 'webb');
});
