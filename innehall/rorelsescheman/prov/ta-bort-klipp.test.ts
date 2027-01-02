// Dra tillbaka och radera ett klipp, i en riktig PostgreSQL: förvalet som följer efter, det som är slutgiltigt och det låsta.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { inspect } from 'node:util';
import { type Databaspool, Lagringsfel, type Rad } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import type { Aterstalld, Borttagen, Klippfoljd, Klippref, Schemarad, Valrad } from '../format.ts';
import { lasKlippval } from '../lagring.ts';
import { eftertradaren } from '../urval.ts';
import {
  ANNAN_DOCKA, aterstall, type Bort, DOCKA, egen, film, FILMDEALER, frys, HEL_FILM, INAKTUELL, KEDJAN, kortet, laggIn, laggInLista, laggInSpelbarLista, lasKartan, nyttId,
  OGILTIGT, paketets, rader, SAKNAS, skrivDirektiv, SPELBARA, taBort, valj, type Varld, varld,
} from './klippval-hjalp.ts';

const LAGEN = ['tillbakadragen', 'raderad'] as const;
const KONTO = ID.konton.scout;
const KORTET = kortet(KEDJAN);
/** Ett andra kort med samma mål och ankare. */
const VINKA: Schemarad = { ...KEDJAN, handling: 'vinka' };
const TOMMA = { hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null } as const;

type Varlden = Varld & { readonly webb: Databaspool };
async function start(t: TestContext): Promise<Varlden> {
  const { admin, som } = await nyProvdatabas(t);
  return { ...await varld(admin, som('studio')), webb: som('webb') };
}
const raden = async ({ studio }: Varld, klipp: Klippref, dealerId: string = DOCKA): Promise<Valrad | null> =>
  (await lasKlippval(studio, dealerId)).val.find((rad) => rad.klipp.id === klipp.id) ?? null;
const satt = (v: Varld, klipp: Klippref, kolumner: string): Promise<unknown> =>
  v.admin.query(`UPDATE studio.clip_choices SET ${kolumner} WHERE coalesce(motion_id, clip_id) = $1`, [klipp.id]);
/** När och av vem, som det står i databasen. */
async function tiderna(v: Varld, klipp: Klippref): Promise<Rad> {
  const { rows } = await v.admin.query('SELECT withdrawn_at, withdrawn_by, removed_at, removed_by FROM studio.clip_choices WHERE coalesce(motion_id, clip_id) = $1', [klipp.id]);
  assert.equal(rows.length, 1);
  return rows[0]!;
}
const tarOver = (klipp: Klippref): Klippfoljd => ({ slag: 'tar-over', klipp });

/**
 * Förkontrollen, trycket och kartan efteråt. Det som visas före är det som händer, svaret är raderna som de står, och kortet har
 * ett förval just när följden säger det.
 */
async function bort(v: Varld, klipp: Klippref, lage: Bort['lage'], dealerId: string = klipp.slag === 'film' ? FILMDEALER : DOCKA): Promise<Borttagen> {
  const fore = await lasKartan(v, v.studio, dealerId);
  const visad = fore.find((ett) => ett.klipp.id === klipp.id);
  const vantad = eftertradaren(fore, klipp);
  const innan = await raden(v, klipp, dealerId);
  const svar = await taBort(v, { dealerId, klipp, revision: innan?.revision ?? null, lage, vantad });
  assert.deepEqual([svar.utfall, svar.foljd], ['sparat', vantad]);
  assert.deepEqual(svar.andrade[0]!.fore, innan, 'klippet först');
  for (const { fore: gammal, efter } of svar.andrade) {
    assert.deepEqual(await raden(v, efter.klipp, dealerId), efter, 'svaret är raden som den står i databasen');
    assert.equal(efter.revision, (gammal?.revision ?? 0) + 1);
  }
  if (visad?.val === 'forval') {
    const forval = (await lasKartan(v, v.studio, dealerId)).filter(({ val, kort }) => val === 'forval' && inspect(kort) === inspect(visad.kort));
    assert.deepEqual(forval.map((ett) => ett.klipp), vantad.slag === 'tar-over' ? [vantad.klipp] : []);
  }
  return svar;
}
/** Begäran nekas, och inte en enda rad är ändrad. */
async function nekas(v: Varld, arbete: () => Promise<unknown>, fel: (fel: unknown) => boolean, vad: string): Promise<void> {
  const fore = await rader(v.admin);
  await assert.rejects(arbete(), fel, vad);
  assert.deepEqual(await rader(v.admin), fore, vad);
}

test('den första godkända varianten tar över förvalet i samma ändring, och bara kortets direktiv har kvar sin text', async (t) => {
  for (const lage of LAGEN) {
    await t.test(lage, async (t2) => {
      const v = await start(t2);
      await laggInLista(v, []);
      const klippen = [201, 202, 203, 204, 205, 206].map((nr) => egen(v, nr, KEDJAN));
      const [forval, bortvald, sparrad, forsta, andra, ny] = await Promise.all(klippen) as [Klippref, Klippref, Klippref, Klippref, Klippref, Klippref];
      await valj(v, { klipp: bortvald, revision: null, val: 'bortvald' });
      await valj(v, { klipp: andra, revision: null, val: 'variant' });
      await valj(v, { klipp: forsta, revision: null, val: 'variant', hurOfta: 'ofta', slutord: 'nick', beskrivning: 'Följer med' });
      await valj(v, { klipp: sparrad, revision: null, val: 'variant' });
      await v.admin.query("UPDATE studio.motion_versions SET rights = 'blocked' WHERE motion_id = $1", [sparrad.id]);
      await valj(v, { klipp: forval, revision: null, val: 'forval', styrs: true, beskrivning: 'Klippets', stamning: 'varm' });
      const { andrad: direktivet } = await skrivDirektiv(v, { kort: KORTET, beskrivning: 'Kortets', stamning: 'glad', lugn: true });

      const { foljd, andrade } = await bort(v, forval, lage);
      assert.deepEqual(foljd, tarOver(forsta));
      const texterna = lage === 'raderad' ? { beskrivning: null, stamning: null } : { beskrivning: 'Klippets', stamning: 'varm' };
      assert.deepEqual(andrade.map(({ efter }) => efter), [
        { ...andrade[0]!.fore!, ...texterna, val: 'variant', lage, revision: 2 },
        { ...andrade[1]!.fore!, hurOfta: null, slutord: null, val: 'forval', revision: 2 },
      ]);
      assert.equal(andrade[1]!.efter.beskrivning, 'Följer med');
      const { withdrawn_at, withdrawn_by, removed_at, removed_by } = await tiderna(v, forval);
      assert.deepEqual([withdrawn_by, removed_by], lage === 'raderad' ? [null, KONTO] : [KONTO, null]);
      assert.deepEqual([withdrawn_at !== null, removed_at !== null], [lage !== 'raderad', lage === 'raderad']);
      assert.deepEqual((await lasKlippval(v.studio, DOCKA)).kort, [direktivet.efter], 'direktivet hör till kortet');

      // Sedan den andra, och till sist finns ingen kvar som får ta över.
      assert.deepEqual((await bort(v, forsta, lage)).foljd, tarOver(andra));
      assert.deepEqual((await bort(v, andra, lage)).foljd, { slag: 'hal' });
      for (const klipp of [bortvald, sparrad, ny]) assert.deepEqual((await bort(v, klipp, lage)).foljd, { slag: 'inget' });
    });
  }
});

test('listans förval kommer tillbaka utan rad, och med en egen rad som gäller är det en variant som andra', async (t) => {
  const v = await start(t);
  const [listans, variant] = [await paketets(v, 301, KEDJAN), await egen(v, 201, KEDJAN)];
  await laggInLista(v, [[listans, KEDJAN]]);
  await valj(v, { klipp: variant, revision: null, val: 'variant' });
  const nytt = async (nr: number): Promise<Klippref> => {
    const klipp = await egen(v, nr, KEDJAN);
    await valj(v, { klipp, revision: null, val: 'forval' });
    return klipp;
  };
  const utanRad = await bort(v, await nytt(202), 'raderad');
  assert.deepEqual([utanRad.foljd, utanRad.andrade.length, await raden(v, listans)], [tarOver(listans), 1, null]);

  // Raden gäller en källa som är utbytt: då räknas den inte, och listans val gäller.
  await valj(v, { klipp: listans, revision: null, val: 'variant' });
  const { avtryck } = (await raden(v, listans))!;
  await satt(v, listans, `sha256 = '${'c'.repeat(64)}'`);
  const utbytt = await bort(v, await nytt(203), 'tillbakadragen');
  assert.deepEqual([utbytt.foljd, utbytt.andrade.length], [tarOver(listans), 1]);

  await satt(v, listans, `sha256 = '${avtryck}'`);
  const medRad = await bort(v, await nytt(204), 'raderad');
  assert.deepEqual([medRad.foljd, medRad.andrade.map(({ efter }) => efter.klipp.id)], [tarOver(listans), [nyttId(204), listans.id]]);

  // Och när listans försvinner tar varianten över.
  assert.deepEqual((await bort(v, listans, 'raderad')).foljd, tarOver(variant));
});

test('ett klipp utan rad får den i samma ändring, på kortet och med valet som kartan visar', async (t) => {
  const v = await start(t);
  const [listans, ensam, variant, ny] = [await paketets(v, 301, KEDJAN), await paketets(v, 302, HEL_FILM), await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN)];
  await laggInLista(v, [[listans, KEDJAN], [ensam, HEL_FILM]]);
  await valj(v, { klipp: variant, revision: null, val: 'variant' });
  const nya = async (klipp: Klippref, foljd: Klippfoljd): Promise<Valrad> => {
    const svar = await bort(v, klipp, 'raderad');
    assert.deepEqual([svar.foljd, svar.andrade[0]!.fore], [foljd, null]);
    assert.equal((await tiderna(v, klipp)).removed_by, KONTO);
    return svar.andrade[0]!.efter;
  };
  const raderad = { ...TOMMA, vilande: false, lage: 'raderad', revision: 1 };
  const { avtryck, ...listansRad } = await nya(listans, tarOver(variant));
  assert.match(avtryck, /^[0-9a-f]{64}$/);
  assert.deepEqual(listansRad, { ...raderad, klipp: listans, kort: KORTET, val: 'variant' });
  assert.deepEqual((({ kort, val }) => [kort, val])(await nya(ensam, { slag: 'hal' })), [kortet(HEL_FILM), 'variant']);
  assert.deepEqual((({ kort, val }) => [kort, val])(await nya(ny, { slag: 'inget' })), [KORTET, 'bortvald']);

  // Listans egen variant utan rad kan också ta över, och då får den sin rad.
  const [eget, annan] = [await egen(v, 203, HEL_FILM), await paketets(v, 303, HEL_FILM)];
  await v.admin.query("INSERT INTO studio.motion_schedule_items SELECT (jsonb_populate_record(i, jsonb_build_object('position', 9, 'motion_id', $1::text, 'choice', 'variant'))).* FROM studio.motion_schedule_items i WHERE motion_id = $2", [annan.id, ensam.id]);
  await valj(v, { klipp: eget, revision: null, val: 'forval' });
  const { foljd, andrade } = await bort(v, eget, 'tillbakadragen');
  assert.deepEqual([foljd, andrade[1]!.fore, andrade[1]!.efter.val], [tarOver(annan), null, 'forval']);
});

test('en vilande rad som håller förvalets plats lämnar den, och rader som inte spelas går att ta bort', async (t) => {
  const v = await start(t);
  const [listans, vilar, variant] = [await paketets(v, 301, KEDJAN), await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN)];
  await laggInLista(v, [[listans, KEDJAN]]);
  await valj(v, { klipp: vilar, revision: null, val: 'forval' });
  await valj(v, { klipp: variant, revision: null, val: 'variant' });
  await satt(v, vilar, 'resting = true');
  const { foljd, andrade } = await bort(v, listans, 'tillbakadragen');
  assert.deepEqual(foljd, tarOver(variant));
  assert.deepEqual(andrade.map(({ efter }) => [efter.klipp.id, efter.val, efter.vilande]), [[listans.id, 'variant', false], [vilar.id, 'variant', true], [variant.id, 'forval', false]]);
  assert.deepEqual((await bort(v, vilar, 'raderad')).andrade.map(({ efter }) => [efter.vilande, efter.lage]), [[true, 'raderad']]);

  // Ett förval som vilar eller har en utbytt källa är inte kartans förval, men raden får ändå inte hålla platsen.
  for (const [nr, kolumner] of ['resting = true', `sha256 = '${'c'.repeat(64)}'`].entries()) {
    const klipp = await egen(v, 210 + nr, VINKA);
    await valj(v, { klipp, revision: null, val: 'forval' });
    await satt(v, klipp, kolumner);
    const svar = await bort(v, klipp, 'tillbakadragen');
    assert.deepEqual([svar.foljd, svar.andrade.map(({ efter }) => efter.val)], [{ slag: 'inget' }, ['variant']], kolumner);
  }
  const utanPlats = await egen(v, 220, VINKA);
  await laggIn(v.admin, 'studio.clip_choices', { dealer_id: DOCKA, motion_id: utanPlats.id, motion_version: 1, sha256: 'c'.repeat(64), choice: 'bortvald' });
  assert.equal((await bort(v, utanPlats, 'raderad')).andrade[0]!.efter.kort, null);
});

test('samma begäran en gång till ändrar inget, och det tillbakadragna går att radera', async (t) => {
  const v = await start(t);
  await laggInLista(v, []);
  const [klipp, variant] = [await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN)];
  await valj(v, { klipp: variant, revision: null, val: 'variant' });
  await valj(v, { klipp, revision: null, val: 'forval', beskrivning: 'Klippets' });
  const igen = async (lage: Bort['lage']): Promise<void> => {
    const [fore, rad] = [await rader(v.admin), await raden(v, klipp)];
    for (const revision of [1, rad!.revision, null]) {
      const svar = await taBort(v, { klipp, revision, lage, vantad: tarOver(variant) });
      assert.deepEqual(svar, { utfall: 'oforandrat', andrade: [{ fore: rad, efter: rad }], foljd: { slag: 'inget' } });
    }
    assert.deepEqual(await rader(v.admin), fore, 'samma tid, samma konto och samma revision');
  };
  await bort(v, klipp, 'tillbakadragen');
  await igen('tillbakadragen');
  const tillbakadragen = await tiderna(v, klipp);
  const { efter } = (await bort(v, klipp, 'raderad')).andrade[0]!;
  assert.deepEqual([efter.beskrivning, efter.revision], [null, 3]);
  await igen('raderad');
  const { withdrawn_at, withdrawn_by } = await tiderna(v, klipp);
  assert.deepEqual([withdrawn_at, withdrawn_by], [tillbakadragen.withdrawn_at, KONTO], 'när det drogs tillbaka står kvar');
});

test('en gammal revision, en annan följd och ett klipp som kartan inte visar ger inaktuell, och inget skrivs', async (t) => {
  const v = await start(t);
  await laggInLista(v, []);
  const [klipp, variant, utanRad] = [await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN), await egen(v, 203, VINKA)];
  await valj(v, { klipp: variant, revision: null, val: 'variant' });
  await valj(v, { klipp, revision: null, val: 'forval' });
  await valj(v, { klipp, revision: 1, beskrivning: 'Ändrad i en annan flik' });
  const gammal = await paketets(v, 302, VINKA);
  for (const lage of LAGEN) {
    for (const revision of [1, 3, null]) await nekas(v, () => taBort(v, { klipp, revision, lage }), INAKTUELL, `${lage}, ${revision}`);
    await nekas(v, () => taBort(v, { klipp: utanRad, revision: 1, lage }), INAKTUELL, 'klippet har ingen rad');
    for (const vantad of [{ slag: 'inget' }, { slag: 'hal' }, tarOver(klipp), tarOver({ slag: 'rorelse', id: variant.id, version: 2 })] as const) {
      await nekas(v, () => taBort(v, { klipp, revision: 2, lage, vantad }), INAKTUELL, `${lage}, ${inspect(vantad)}`);
    }
    await nekas(v, () => taBort(v, { klipp: gammal, revision: null, lage }), INAKTUELL, 'paketets rörelse står inte i listan');
  }
  assert.equal((await taBort(v, { klipp, revision: 2, lage: 'raderad' })).utfall, 'sparat', 'utan vantad prövas följden inte');
});

test('ett raderat klipp går inte att välja, flytta, ångra fram eller dra tillbaka', async (t) => {
  const v = await start(t);
  const lista = await laggInSpelbarLista(v);
  const klippen = [await egen(v, 201, KEDJAN), lista.titta];
  for (const [nr, klipp] of klippen.entries()) {
    const [valet] = (await bort(v, klipp, nr === 0 ? 'tillbakadragen' : 'raderad')).andrade;
    if (nr === 0) await bort(v, klipp, 'raderad');
    const { kort, revision } = (await raden(v, klipp))!;
    for (const val of ['forval', 'variant', 'bortvald', null] as const) await nekas(v, () => valj(v, { klipp, revision, val }), INAKTUELL, `val ${val}`);
    await nekas(v, () => valj(v, { klipp, revision, val: 'variant', kort: kortet(SPELBARA.vila) }), INAKTUELL, 'flytten');
    for (const val of ['forval', 'variant', 'bortvald'] as const) {
      const begaran: Aterstalld = { klipp, revision, kort: kort!, val, ...TOMMA };
      await nekas(v, () => aterstall(v, [begaran]), INAKTUELL, `Ångra ${val}`);
    }
    await nekas(v, () => taBort(v, { klipp, revision, lage: 'tillbakadragen' }), INAKTUELL, 'dra tillbaka');
    assert.equal(valet!.efter.klipp.id, klipp.id);
  }
});

test('ett låst schema är lika före och efter, och nästa tar aldrig med klippet', async (t) => {
  const v = await start(t);
  const lista = await laggInSpelbarLista(v);
  const klipp = await egen(v, 201, SPELBARA.ettan);
  await valj(v, { klipp, revision: null, val: 'forval', beskrivning: 'Klippets' });
  const lasta = async (): Promise<readonly { schema: string; rad: string }[]> => (await v.admin.query<{ schema: string; rad: string }>(
    "SELECT schedule_id || ' ' || schedule_version AS schema, to_jsonb(i)::text AS rad FROM studio.motion_schedule_items i ORDER BY 1, 2",
  )).rows;
  const medKlippet = await frys(v);
  assert.ok(medKlippet.utfall === 'klar');
  const fore = await lasta();
  const i = (rad: string, { id }: Klippref): boolean => rad.includes(id);
  assert.ok(fore.some(({ rad }) => i(rad, klipp) && rad.includes('Klippets')));

  await valj(v, { klipp: lista.ettan, revision: null, val: 'variant' });
  assert.deepEqual((await bort(v, klipp, 'raderad')).foljd, tarOver(lista.ettan));
  assert.deepEqual(await lasta(), fore);
  // Direktivet gör att det blir en ny version och inte listan.
  await skrivDirektiv(v, { kort: kortet(SPELBARA.ettan), beskrivning: 'Kortets' });
  const utan = await frys(v);
  assert.ok(utan.utfall === 'klar');
  assert.notDeepEqual(utan.schema, medKlippet.schema);
  const [nu, gamla] = [await lasta(), new Set(fore.map(({ schema }) => schema))];
  assert.deepEqual(nu.filter(({ schema }) => gamla.has(schema)), fore);
  const nya = nu.filter(({ schema }) => !gamla.has(schema));
  assert.ok(nya.length > 0 && !nya.some(({ rad }) => i(rad, klipp)));

  // Försvinner också listans blir kortet ett hål, och då går inget att låsa.
  assert.deepEqual((await bort(v, lista.ettan, 'raderad')).foljd, { slag: 'hal' });
  const { handling, mal } = SPELBARA.ettan;
  assert.deepEqual(await frys(v), { utfall: 'brister', brister: [{ slag: 'utan-klipp', uppgift: { handling, mal } }] });
});

test('ett avbrott mellan skrivningarna ändrar inget, och nästa försök går', async (t) => {
  const v = await start(t);
  await laggInLista(v, []);
  const [klipp, variant] = [await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN)];
  await valj(v, { klipp: variant, revision: null, val: 'variant' });
  await valj(v, { klipp, revision: null, val: 'forval', beskrivning: 'Klippets' });
  // Bryter när efterträdaren skrivs, men bara om klippet redan är raderat.
  await v.admin.query(`CREATE FUNCTION studio.prov_avbrott() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF EXISTS (SELECT FROM studio.clip_choices WHERE motion_id = '${klipp.id}' AND removed_at IS NOT NULL) THEN RAISE 'avbrott'; END IF;
    RETURN NEW;
  END $$`);
  await v.admin.query(`CREATE TRIGGER prov_avbrott BEFORE UPDATE ON studio.clip_choices FOR EACH ROW WHEN (NEW.motion_id = '${variant.id}') EXECUTE FUNCTION studio.prov_avbrott()`);
  await nekas(v, () => taBort(v, { klipp, revision: 1, lage: 'raderad' }), (fel) => fel instanceof Lagringsfel, 'avbrott');
  await v.admin.query('DROP TRIGGER prov_avbrott ON studio.clip_choices');
  assert.deepEqual((await bort(v, klipp, 'raderad')).foljd, tarOver(variant));
});

test('en annan dealers klipp är som ett okänt, fel form är ogiltig och rollen webb nekas', async (t) => {
  const v = await start(t);
  await laggInLista(v, []);
  const [eget, grannens, filmen] = [await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN, { dealerId: ANNAN_DOCKA }), await film(v, 203, KEDJAN)];
  await valj(v, { klipp: grannens, dealerId: ANNAN_DOCKA, revision: null, val: 'forval' });
  // En rad som har gått förbi dörren: dockan har valt grannens rörelse.
  await laggIn(v.admin, 'studio.clip_choices', { dealer_id: DOCKA, motion_id: grannens.id, motion_version: 1, sha256: 'c'.repeat(64), choice: 'bortvald' });
  const okant: Klippref = { slag: 'rorelse', id: nyttId(299), version: 1 };
  const saknas: readonly Partial<Bort>[] = [
    { klipp: grannens }, { klipp: grannens, revision: 1 }, { klipp: okant }, { klipp: { ...okant, id: eget.id, version: 2 } }, { klipp: filmen, dealerId: DOCKA },
    { klipp: eget, dealerId: FILMDEALER }, { klipp: eget, dealerId: nyttId(199) },
  ];
  const ogiltiga: readonly Partial<Bort>[] = [
    { dealerId: 'x' }, { av: 'x' }, { revision: 0 }, { klipp: { slag: 'film', id: 'x' } }, { klipp: { ...okant, version: 0 } }, { lage: 'kvar' as Bort['lage'] },
  ];
  const med = (val: Partial<Bort>, pa: Varld = v) => () => taBort(pa, { klipp: eget, revision: null, lage: 'raderad', ...val });
  for (const val of saknas) for (const lage of LAGEN) await nekas(v, med({ ...val, lage }), SAKNAS, inspect(val));
  for (const val of ogiltiga) await nekas(v, med(val), OGILTIGT, inspect(val));
  await nekas(v, med({}, { ...v, studio: v.webb }), (fel) => fel instanceof Lagringsfel, 'webb');
});

test('filmdealerns klipp går samma väg, också när kartan inte längre visar det', async (t) => {
  const v = await start(t);
  const [klipp, variant, ny] = [await film(v, 201, KEDJAN), await film(v, 202, KEDJAN), await film(v, 203, KEDJAN)];
  await valj(v, { klipp, revision: null, val: 'forval', stamning: 'varm' });
  await valj(v, { klipp: variant, revision: null, val: 'variant' });
  assert.deepEqual((await bort(v, klipp, 'tillbakadragen')).foljd, tarOver(variant));
  const { foljd, andrade } = await bort(v, klipp, 'raderad');
  assert.deepEqual([foljd, andrade.length, andrade[0]!.efter.stamning], [{ slag: 'inget' }, 1, null]);
  assert.equal((await bort(v, ny, 'raderad')).andrade[0]!.efter.avtryck, v.filmer.get(ny.id)!.avtryck);
  await nekas(v, () => valj(v, { klipp, revision: 3, val: 'variant' }), INAKTUELL, 'raderad');
});
