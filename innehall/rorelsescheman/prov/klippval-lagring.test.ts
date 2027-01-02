// Klippvalen och direktiven mot tabellerna, i PGlite: förvalen, korten, avtrycken, revisionerna och det frysta schemat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect, isDeepStrictEqual } from 'node:util';
import { MATT } from '@scout/innehall-bord/matt';
import { ID } from '@scout/prov-fixtur';
import { BORDETS_TIDER, STANDARD_1 } from '../blackjack/standard-1.ts';
import type { Besked, Klippkort, Klippref, Schemarad, Visatforval } from '../format.ts';
import { frysSchema, lasKlippval, sparaKlippval } from '../lagring.ts';
import {
  andrade, ANNAN_DOCKA, arLagringsfel, avtrycket, BORTVALD, DOCKA, egen, film, FILMDEALER, gor, HEL_FILM, INAKTUELL, KEDJAN, kortet, laggInLista, lasKartan, medGammalFilm, nyttId, OGILTIGT,
  paketets, raden, rader, SAKNAS, skrivDirektiv, start, valen, valj,
} from './klippval-hjalp.ts';

const LAGE = "SET withdrawn_at = now(), withdrawn_by = '" + ID.konton.scout + "'";

test('ett nytt förval gör det gamla till variant, också när det vilar eller är tillbakadraget', async (t) => {
  const v = await start(t);
  const klippen = [await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN), await egen(v, 203, KEDJAN), await egen(v, 204, KEDJAN)] as const;
  const [forsta, andra, tredje, fjarde] = klippen;
  assert.deepEqual(andrade(await valj(v, { klipp: forsta, revision: null, val: 'forval' })).map(({ fore, efter }) => [fore, efter.val]), [[null, 'forval']]);
  const bytet = andrade(await valj(v, { klipp: andra, revision: null, val: 'forval' }));
  assert.deepEqual(bytet.map(({ fore, efter }) => [efter.klipp, fore?.val ?? null, efter.val, efter.revision]), [[andra, null, 'forval', 1], [forsta, 'forval', 'variant', 2]]);
  assert.deepEqual((await lasKlippval(v.studio, DOCKA)).val.length, 2);

  await v.admin.query('UPDATE studio.clip_choices SET resting = true WHERE motion_id = $1', [andra.id]);
  await valj(v, { klipp: tredje, revision: null, val: 'forval' });
  assert.deepEqual(await valen(v), { [forsta.id]: 'variant', [andra.id]: 'variant, vilande', [tredje.id]: 'forval' });
  await v.admin.query(`UPDATE studio.clip_choices ${LAGE} WHERE motion_id = $1`, [tredje.id]);
  await valj(v, { klipp: fjarde, revision: null, val: 'forval' });
  assert.deepEqual(await valen(v), { [forsta.id]: 'variant', [andra.id]: 'variant, vilande', [tredje.id]: 'variant', [fjarde.id]: 'forval' });
});

test('två nya förval samtidigt ger ändå ett', async (t) => {
  const v = await start(t);
  const klippen = [await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN)];
  await Promise.all(klippen.map((klipp) => valj(v, { klipp, revision: null, val: 'forval' })));
  assert.deepEqual(Object.values(await valen(v)).sort(), ['forval', 'variant']);
});

test('hur ofta och slutordet töms när varianten blir förval, och står annars kvar när fältet utelämnas', async (t) => {
  const v = await start(t);
  const klipp = await egen(v, 201, KEDJAN);
  const variant = { hurOfta: 'ibland', slutord: 'tappa-kort', styrs: true, beskrivning: 'Tappar kortet', stamning: 'glad' } as const;
  await valj(v, { klipp, revision: null, val: 'variant', ...variant });
  const [andrad] = andrade(await valj(v, { klipp, revision: 1, stamning: null }));
  const { hurOfta, slutord, styrs, beskrivning, stamning, val } = andrad!.efter;
  assert.deepEqual({ val, hurOfta, slutord, styrs, beskrivning, stamning }, { val: 'variant', ...variant, stamning: null });
  for (const falt of [{ hurOfta: 'ofta' }, { slutord: 'tappa-kort' }] as const) await assert.rejects(valj(v, { klipp, revision: 2, val: 'forval', ...falt }), OGILTIGT);
  const [forval] = andrade(await valj(v, { klipp, revision: 2, val: 'forval' }));
  assert.deepEqual([forval!.efter.hurOfta, forval!.efter.slutord, forval!.efter.beskrivning], [null, null, variant.beskrivning]);
  assert.deepEqual((await lasKlippval(v.studio, DOCKA)).val, [forval!.efter], 'svaret är raden som den står i databasen');
});

test('direktivet står kvar på sitt kort när varje klipp på det har fått ett nytt avtryck', async (t) => {
  const v = await start(t);
  const kort = kortet(KEDJAN);
  const gammalt = await egen(v, 201, KEDJAN);
  await valj(v, { klipp: gammalt, revision: null, val: 'forval' });
  const { andrad } = await skrivDirektiv(v, { kort, beskrivning: 'Ser på spelaren', stamning: 'varm', lugn: true });
  assert.deepEqual(andrad, { fore: null, efter: { kort, beskrivning: 'Ser på spelaren', stamning: 'varm', lugn: true, revision: 1 } });

  // Filerna är gjorda om: det gamla klippet är raderat, och ett nytt med ett annat avtryck ligger på kortet.
  await v.admin.query(`UPDATE studio.clip_choices SET removed_at = now(), removed_by = '${ID.konton.scout}' WHERE motion_id = $1`, [gammalt.id]);
  await valj(v, { klipp: await egen(v, 202, KEDJAN), revision: null, val: 'forval' });
  const nu = await lasKlippval(v.studio, DOCKA);
  assert.deepEqual(nu.kort, [andrad.efter]);
  assert.deepEqual(Object.fromEntries(nu.val.map(({ avtryck, lage }) => [lage, avtryck])), { raderad: avtrycket(nyttId(501)), kvar: avtrycket(nyttId(502)) });
  assert.deepEqual(await lasKlippval(v.studio, ANNAN_DOCKA), { kort: [], val: [] }, 'bara den egna dealerns');
});

test('ett påhittat namn i kortets handling eller ankare nekas och når aldrig databasen', async (t) => {
  const v = await start(t);
  const [klipp, filmen] = [await egen(v, 201, KEDJAN), await film(v, 202, KEDJAN)];
  await valj(v, { klipp, revision: null, val: 'forval' });
  const [kant, fore] = [kortet(KEDJAN), await rader(v.admin)];
  const NAMN = 'Provfigur Gamma';
  const falska: readonly Klippkort[] = [
    { ...kant, handling: NAMN }, { ...kant, fran: NAMN }, { ...kant, till: NAMN }, { ...kant, mal: { ...kant.mal, kort: 47 } }, { ...kant, mal: { ...kant.mal, riktning: 'ut' } },
  ];
  for (const kort of falska) {
    const nej = (fel: unknown): boolean => SAKNAS(fel) && !inspect(fel, { showHidden: true }).includes(NAMN);
    for (const val of ['forval', 'variant', 'bortvald'] as const) {
      await assert.rejects(valj(v, { klipp, revision: 1, kort, val }), nej, `${val} ${inspect(kort)}`);
      await assert.rejects(valj(v, { klipp: filmen, revision: null, kort, val }), nej, `film, ${val}`);
    }
    await assert.rejects(skrivDirektiv(v, { kort, beskrivning: 'Lugn' }), nej, inspect(kort));
  }
  assert.deepEqual(await rader(v.admin), fore);
});

test('ett kort utanför listan går bra när det är klippets eget eller när dealern redan har en rad där', async (t) => {
  const v = await start(t);
  const eget = { handling: 'vinka', mal: {}, fran: KEDJAN.fran, till: KEDJAN.fran };
  await assert.rejects(skrivDirektiv(v, { kort: kortet(eget) }), SAKNAS);
  await valj(v, { klipp: await egen(v, 201, eget), revision: null, val: 'forval' });
  assert.equal((await skrivDirektiv(v, { kort: kortet(eget), lugn: true })).utfall, 'sparat');
  assert.equal((await skrivDirektiv(v, { kort: kortet(eget), lugn: false, revision: 1 })).andrad.efter.revision, 2);
  await assert.rejects(skrivDirektiv(v, { kort: kortet(eget), dealerId: ANNAN_DOCKA }), SAKNAS, 'raden är en annan dealers');
});

test('ett hål i kartan tar ett direktiv och ett klipp som passar, och ett mål som handlingen inte har nekas', async (t) => {
  const v = await start(t);
  const giv = kortet(raden(({ handling, mal, fran, till }) => handling === 'ge-kort' && mal.hand === 1 && fran.namn === till.namn));
  const vantan: Klippkort = { handling: 'vanta-vid-skon', mal: {}, fran: giv.fran, till: giv.fran };
  const halen: readonly Klippkort[] = [{ ...giv, mal: { ...giv.mal, hand: 3 } }, vantan, { ...vantan, handling: 'marker', mal: { plats: 7, riktning: 'in' } }];
  for (const kort of halen) {
    assert.ok(!STANDARD_1.some((rad) => isDeepStrictEqual(kortet(rad), kort)), `${inspect(kort)} är inget hål längre`);
    assert.deepEqual((await skrivDirektiv(v, { kort, beskrivning: 'Väntar' })).andrad.efter.kort, kort);
  }
  const fel: readonly Klippkort[] = [
    { ...giv, mal: {} }, { ...giv, mal: { ...giv.mal, kort: 22 } }, { ...giv, mal: { hand: 3, kort: 2 } }, { ...vantan, mal: { plats: 1 } }, { ...vantan, handling: 'toString' },
  ];
  for (const kort of fel) await assert.rejects(skrivDirektiv(v, { kort }), SAKNAS, inspect(kort));

  // Utan direktiv, hos en annan dealer: dockans rörelse med samma mål och ankare flyttas till hålet.
  const vid = { handling: 'vinka', mal: {}, fran: raden(({ till }) => till.namn === giv.fran).till };
  const klipp = await egen(v, 201, { ...vid, till: vid.fran }, { dealerId: ANNAN_DOCKA });
  const [flyttat] = andrade(await valj(v, { klipp, dealerId: ANNAN_DOCKA, revision: null, kort: vantan, val: 'forval' }));
  assert.deepEqual([flyttat!.efter.kort, flyttat!.efter.val], [vantan, 'forval']);
});

test('fel revision nekas, och samma begäran en gång till ändrar inget', async (t) => {
  const v = await start(t);
  const [klipp, gammalt] = [await egen(v, 201, KEDJAN), await egen(v, 202, KEDJAN)];
  await valj(v, { klipp: gammalt, revision: null, val: 'forval' });
  await assert.rejects(valj(v, { klipp, revision: 1, val: 'forval' }), INAKTUELL, 'raden finns inte');
  const begaran = { klipp, revision: null, val: 'forval', beskrivning: 'Första' } as const;
  await valj(v, begaran);
  const fore = await rader(v.admin);
  const igen = await valj(v, begaran);
  assert.equal(igen.utfall, 'oforandrat');
  assert.deepEqual(andrade(igen).map(({ fore: var_, efter }) => [var_?.revision, efter.revision, efter.val]), [[1, 1, 'forval']]);
  for (const revision of [null, 2]) await assert.rejects(valj(v, { klipp, revision, val: 'forval', beskrivning: 'Andra' }), INAKTUELL, String(revision));

  const direktiv = { kort: kortet(KEDJAN), beskrivning: 'Första' };
  assert.equal((await skrivDirektiv(v, direktiv)).utfall, 'sparat');
  assert.deepEqual((await skrivDirektiv(v, direktiv)).utfall, 'oforandrat');
  for (const revision of [null, 2]) await assert.rejects(skrivDirektiv(v, { ...direktiv, revision, beskrivning: 'Andra' }), INAKTUELL, String(revision));
  assert.deepEqual((await rader(v.admin)).filter((rad) => rad.startsWith('clip_choices')), fore);
});

test('en flytt byter kort, tar platsen som förval och får med sig fälten', async (t) => {
  const v = await start(t);
  // Dockans klipp får kortets handling, så två kort med samma mål och ankare räcker.
  const annat: Schemarad = { ...KEDJAN, handling: 'vinka' };
  const [klipp, pa] = [await egen(v, 201, KEDJAN), await egen(v, 202, annat)];
  await valj(v, { klipp, revision: null, val: 'forval', beskrivning: 'Följer med' });
  await valj(v, { klipp: pa, revision: null, val: 'forval' });
  const svar = andrade(await valj(v, { klipp, revision: 1, kort: kortet(annat), val: 'forval' }));
  assert.deepEqual(svar.map(({ fore, efter }) => [efter.klipp.id, fore?.kort, efter.kort, efter.val, efter.beskrivning]), [
    [klipp.id, kortet(KEDJAN), kortet(annat), 'forval', 'Följer med'], [pa.id, kortet(annat), kortet(annat), 'variant', null],
  ]);
  assert.deepEqual(new Set((await lasKlippval(v.studio, DOCKA)).val.map(({ kort }) => kort?.handling)), new Set(['vinka']));

  // Ett filmklipp visar sin handling, och passar bara på ett kort med samma.
  const [filmen, filmvinken] = [await film(v, 203, KEDJAN), await film(v, 204, annat)];
  await valj(v, { klipp: filmvinken, revision: null, val: 'forval' });
  assert.deepEqual(await valj(v, { klipp: filmen, revision: null, kort: kortet(annat), val: 'variant' }), { utfall: 'passar_inte', besked: ['fel_handling'] });
});

test('förvalet som skärmen visade ska gälla än, för ett val och för en flytt', async (t) => {
  const v = await start(t);
  const vinka: Schemarad = { ...KEDJAN, handling: 'vinka' };
  const [forval, listans, annat, klipp] = [await egen(v, 201, KEDJAN), await paketets(v, 202, KEDJAN), await egen(v, 203, KEDJAN), await egen(v, 204, vinka)];
  const visat = (dess: Klippref, revision: number | null): Visatforval => ({ klipp: dess, revision });
  await valj(v, { klipp: forval, revision: null, val: 'forval' });
  await valj(v, { klipp: annat, revision: null, val: 'variant' });
  const nekas = async (falska: readonly (Visatforval | null)[]): Promise<void> => {
    const fore = await rader(v.admin);
    for (const visatForval of falska) {
      await assert.rejects(valj(v, { klipp: annat, revision: 1, val: 'forval', visatForval }), INAKTUELL, `val, ${inspect(visatForval)}`);
      // Det som klippet blir spelar ingen roll: skärmen är gammal.
      for (const val of ['forval', 'variant'] as const) {
        await assert.rejects(valj(v, { klipp, revision: null, kort: kortet(KEDJAN), val, visatForval }), INAKTUELL, `flytt till ${val}, ${inspect(visatForval)}`);
      }
    }
    assert.deepEqual(await rader(v.admin), fore);
  };
  // Inget, ett annat klipp, klippet självt, en gammal revision och ett förval som sägs vara listans.
  await nekas([null, visat(listans, null), visat(annat, 1), visat(forval, 2), visat(forval, null)]);
  // En krock sägs före ett klipp som inte passar.
  const langt = await egen(v, 205, KEDJAN, { rutor: 9_999 });
  await assert.rejects(valj(v, { klipp: langt, revision: null, val: 'forval', visatForval: null }), INAKTUELL);
  assert.equal((await valj(v, { klipp: langt, revision: null, val: 'forval', visatForval: visat(forval, 1) })).utfall, 'passar_inte');

  const flytten = { klipp, revision: null, kort: kortet(KEDJAN), val: 'forval', visatForval: visat(forval, 1) } as const;
  assert.deepEqual(andrade(await valj(v, flytten)).map(({ efter }) => [efter.klipp.id, efter.val]), [[klipp.id, 'forval'], [forval.id, 'variant']]);
  const efter = await rader(v.admin);
  assert.equal((await valj(v, flytten)).utfall, 'oforandrat', 'samma flytt igen, fast skärmen nu är gammal');
  assert.deepEqual(await rader(v.admin), efter);
  // Klippet självt är aldrig ett annat förval.
  assert.equal((await valj(v, { klipp, revision: 1, beskrivning: 'Ler', visatForval: null })).utfall, 'sparat');

  // Listans förval har ingen rad förrän någon väljer det.
  await valj(v, { klipp, revision: 2, val: 'bortvald' });
  await nekas([visat(listans, 1)]);
  assert.equal((await valj(v, { klipp: annat, revision: 1, val: 'forval', visatForval: visat(listans, null) })).utfall, 'sparat');
  await valj(v, { klipp: annat, revision: 2, val: 'variant' });
  await valj(v, { klipp: listans, revision: null, val: 'bortvald' });
  await assert.rejects(valj(v, { klipp: annat, revision: 3, val: 'forval', visatForval: visat(listans, null) }), INAKTUELL, 'nu har det en rad');
});

test('ett förval som inte spelas låser inte kortet: källan är utbytt, eller så kan filmen aldrig spelas', async (t) => {
  const v = await start(t);
  const [gammalt, listans, nytt] = [await egen(v, 201, KEDJAN), await paketets(v, 202, KEDJAN), await egen(v, 203, KEDJAN)];
  const ledigt = { revision: null, val: 'forval', visatForval: null } as const;
  await valj(v, { klipp: gammalt, revision: null, val: 'forval' });
  await assert.rejects(valj(v, { klipp: nytt, ...ledigt }), INAKTUELL);
  await v.admin.query('UPDATE studio.clip_choices SET sha256 = $1', ['c'.repeat(64)]);
  // Utan val gäller listans igen, för det gamla förvalet spelas inte.
  assert.deepEqual(andrade(await valj(v, { klipp: listans, revision: null, val: null })).map(({ efter }) => efter.val), ['forval', 'variant']);
  await v.admin.query('UPDATE studio.clip_choices SET sha256 = $1', ['c'.repeat(64)]);
  assert.equal(andrade(await valj(v, { klipp: nytt, ...ledigt })).length, 2);

  const [film1, film2] = [await film(v, 204, KEDJAN), await film(v, 205, KEDJAN, { kamera: 'kamera-2' })];
  await valj(v, { klipp: film1, revision: null, val: 'forval' });
  await assert.rejects(valj(v, { klipp: film2, ...ledigt }), INAKTUELL);
  v.filmer.set(film1.id, { ...v.filmer.get(film1.id)!, kanSpelas: false });
  assert.equal(andrade(await valj(v, { klipp: film2, ...ledigt })).length, 2, 'och ställer inget krav på kameran');
});

test('utan val gäller listans, och variant när kortet har ett annat förval', async (t) => {
  const v = await start(t);
  const [klipp, bortvald, eget] = [await paketets(v, 201, KEDJAN), await paketets(v, 202, BORTVALD), await egen(v, 203, KEDJAN)];
  const taBort = async (dess: Klippref, revision: number | null): Promise<unknown> => {
    const [andrad] = andrade(await valj(v, { klipp: dess, revision, val: null }));
    return [andrad!.efter.val, andrad!.efter.kort];
  };
  await valj(v, { klipp, revision: null, val: 'variant', hurOfta: 'ofta' });
  assert.deepEqual(await taBort(klipp, 1), ['forval', kortet(KEDJAN)]);
  assert.deepEqual(await taBort(bortvald, null), ['bortvald', kortet(BORTVALD)]);
  assert.deepEqual(await taBort(eget, null), ['bortvald', kortet(KEDJAN)]);
  await valj(v, { klipp: eget, revision: 1, val: 'forval' });
  await valj(v, { klipp, revision: 3, val: 'bortvald' });
  assert.deepEqual(await taBort(klipp, 4), ['variant', kortet(KEDJAN)]);
  assert.deepEqual(await valen(v), { [klipp.id]: 'variant', [bortvald.id]: 'bortvald', [eget.id]: 'forval' });
});

test('ett bytt förval går också att ångra med två begäranden ur svaret, som steg 3 och 4 gör', async (t) => {
  const v = await start(t);
  const [gammalt, nytt] = [await paketets(v, 201, KEDJAN), await egen(v, 202, KEDJAN)];
  await valj(v, { klipp: gammalt, revision: null, val: 'forval', beskrivning: 'Som förut' });
  await valj(v, { klipp: nytt, revision: null, val: 'variant', hurOfta: 'sallan', slutord: 'nick' });
  const utanRevision = async (): Promise<unknown> => (await lasKlippval(v.studio, DOCKA)).val.map((rad) => ({ ...rad, revision: null }));
  const fore = await utanRevision();
  const svar = andrade(await valj(v, { klipp: nytt, revision: 1, val: 'forval' }));
  assert.equal(svar.length, 2);
  for (const { fore: var_, efter } of svar) {
    const { klipp, val, hurOfta, slutord, styrs, beskrivning, stamning } = var_!;
    await valj(v, { klipp, revision: efter.revision, val, hurOfta, slutord, styrs, beskrivning, stamning });
  }
  assert.deepEqual(await utanRevision(), fore);
});

test('avtrycket är källans: filens, filmens i paketet eller räknat ur kedjans bitar', async (t) => {
  const v = await start(t);
  const nu = async (klipp: Klippref): Promise<string> => andrade(await valj(v, { klipp, revision: null, val: 'bortvald' }))[0]!.efter.avtryck;
  assert.equal(await nu(await egen(v, 201, KEDJAN)), avtrycket(nyttId(501)));
  assert.equal(await nu(await film(v, 202, KEDJAN)), avtrycket(nyttId(502)));
  assert.equal(await nu(await paketets(v, 203, HEL_FILM)), HEL_FILM.kedja[0]!.avtryck);
  const bitar = KEDJAN.kedja.map(({ avtryck, start: fran, rutor }) => `{"avtryck":"${avtryck}","rutor":${rutor},"start":${fran}}`);
  assert.equal(await nu(await paketets(v, 204, KEDJAN)), avtrycket(`[${bitar.join(',')}]`));
  const { rows } = await v.admin.query('SELECT FROM studio.clip_choices c JOIN studio.assets a USING (sha256) WHERE a.store = $1', ['repo']);
  assert.equal(rows.length, 0, 'aldrig listfilens');

  // Ett klipp som har fått en annan fil under samma id.
  v.filmer.set(nyttId(202), { ...v.filmer.get(nyttId(202))!, avtryck: avtrycket('en annan film') });
  await assert.rejects(valj(v, { klipp: { slag: 'film', id: nyttId(202) }, revision: 1, val: 'forval' }), INAKTUELL);
});

test('en rörelse vars film är utbytt går inte att välja, fast den ligger på samma kort och är lika lång som listans', async (t) => {
  const v = await start(t);
  const raderna = [HEL_FILM, KEDJAN] as const;
  const gamla = [await paketets(v, 201, medGammalFilm(HEL_FILM)), await paketets(v, 202, medGammalFilm(KEDJAN))];
  // Den låsta listan är från före bytet.
  await laggInLista(v, gamla.map((klipp, nr) => [klipp, raderna[nr]!] as const));
  for (const [nr, klipp] of gamla.entries()) {
    for (const val of ['forval', 'variant', 'bortvald', null] as const) await assert.rejects(valj(v, { klipp, revision: null, val }), INAKTUELL, String(val));
    await assert.rejects(valj(v, { klipp, revision: null, val: 'variant', kort: { ...kortet(raderna[nr]!), handling: 'vinka' } }), INAKTUELL, 'flytten');
  }
  assert.deepEqual(await rader(v.admin), []);

  // Listans egen rörelse på samma kort går att välja som förut, och kartan säger samma sak om båda.
  const nya = [await paketets(v, 203, HEL_FILM), await paketets(v, 204, KEDJAN)];
  for (const klipp of nya) assert.equal((await valj(v, { klipp, revision: null, val: 'forval' })).utfall, 'sparat');
  const karta = await lasKartan(v, v.studio);
  const gar = ({ id }: Klippref): boolean | undefined => karta.find(({ klipp }) => klipp.id === id)?.garAttValja;
  assert.deepEqual([gamla.map(gar), nya.map(gar)], [[false, false], [true, true]]);
});

test('det som inte passar skrivs inte, men går att välja bort', async (t) => {
  const v = await start(t);
  const nyVersion = { ...KEDJAN, fran: { ...KEDJAN.fran, version: 'en-annan' } };
  const LANGT = Math.ceil((BORDETS_TIDER.kortMs * 30) / 1000) + 1;
  const langt = await egen(v, 201, KEDJAN, { rutor: LANGT });
  const fall = [
    [langt, 'for_langt'], [await egen(v, 202, nyVersion), 'fel_ankarversion'], [await egen(v, 203, KEDJAN, { rattighet: 'blocked' }), 'sparrad'],
    [await film(v, 204, KEDJAN, { bordsform: 'ett annat bord' }), 'fel_bordsform'],
  ] as const satisfies readonly (readonly [Klippref, Besked])[];
  for (const [klipp, besked] of fall) {
    for (const val of ['forval', 'variant'] as const) assert.deepEqual(await valj(v, { klipp, revision: null, val }), { utfall: 'passar_inte', besked: [besked] });
  }
  assert.deepEqual(await rader(v.admin), []);
  for (const [klipp] of fall) assert.equal((await valj(v, { klipp, revision: null, val: 'bortvald' })).utfall, 'sparat', klipp.id);

  // Filmens ankare och kamera följer kortets förval. Utan ett förval som gäller finns inget krav.
  const [forval, kamera, ankare] = [await film(v, 205, nyVersion), await film(v, 206, nyVersion, { kamera: 'kamera-2' }), await film(v, 207, KEDJAN)];
  await valj(v, { klipp: forval, revision: null, val: 'forval' });
  assert.deepEqual(await valj(v, { klipp: kamera, revision: null, val: 'variant' }), { utfall: 'passar_inte', besked: ['fel_kamera'] });
  assert.deepEqual(await valj(v, { klipp: ankare, revision: null, val: 'forval' }), { utfall: 'passar_inte', besked: ['fel_ankarversion'] });
  await v.admin.query('UPDATE studio.clip_choices SET resting = true WHERE clip_id = $1', [forval.id]);
  assert.equal((await valj(v, { klipp: ankare, revision: null, val: 'forval' })).utfall, 'sparat');
});

test('ett underkänt filmklipp går bara att välja bort, och ställer inga krav på det som väljs efter', async (t) => {
  const v = await start(t);
  const [klipp, annan] = [await film(v, 201, KEDJAN), await film(v, 202, KEDJAN, { kamera: 'kamera-2' })];
  await valj(v, { klipp, revision: null, val: 'forval' });
  v.filmer.set(klipp.id, { ...v.filmer.get(klipp.id)!, underkant: true, kanSpelas: false });
  const fore = await rader(v.admin);
  // Också när raden redan är det som begärs, och när bara en text ändras.
  for (const ny of [{ val: 'forval' }, { val: 'variant' }, { beskrivning: 'Ny text' }] as const) await assert.rejects(valj(v, { klipp, revision: 1, ...ny }), INAKTUELL, inspect(ny));
  assert.deepEqual(await rader(v.admin), fore);
  assert.equal((await valj(v, { klipp: annan, revision: null, val: 'forval' })).utfall, 'sparat');
  assert.equal((await valj(v, { klipp, revision: 2, val: 'bortvald' })).utfall, 'sparat');
  assert.deepEqual(await valen(v, FILMDEALER), { [klipp.id]: 'bortvald', [annan.id]: 'forval' });
});

test('ett sparat val väcker en vilande rad, och en tillbakadragen eller raderad rad är fast', async (t) => {
  const v = await start(t);
  const klipp = await egen(v, 201, KEDJAN);
  await valj(v, { klipp, revision: null, val: 'forval' });
  await v.admin.query('UPDATE studio.clip_choices SET resting = true');
  assert.equal((await valj(v, { klipp, revision: 1, val: 'forval' })).utfall, 'sparat');
  assert.deepEqual(await valen(v), { [klipp.id]: 'forval' });
  for (const [satt, lage] of [[LAGE, 'tillbakadragen'], [`SET removed_at = now(), removed_by = '${ID.konton.scout}'`, 'raderad']] as const) {
    await v.admin.query(`UPDATE studio.clip_choices ${satt}`);
    for (const val of ['forval', 'bortvald', null] as const) await assert.rejects(valj(v, { klipp, revision: 2, val }), INAKTUELL, `${lage} ${val}`);
    assert.equal((await lasKlippval(v.studio, DOCKA)).val[0]!.lage, lage);
  }
});

test('dockan väljer rörelser och filmdealern filmklipp, och fel form nekas före databasen', async (t) => {
  const v = await start(t);
  const [klipp, filmen] = [await egen(v, 201, KEDJAN), await film(v, 202, KEDJAN)];
  const val = 'bortvald';
  await assert.rejects(valj(v, { klipp, dealerId: FILMDEALER, revision: null, val }), SAKNAS);
  await assert.rejects(valj(v, { klipp: await paketets(v, 203, KEDJAN), dealerId: FILMDEALER, revision: null, val }), SAKNAS);
  await assert.rejects(valj(v, { klipp: filmen, dealerId: DOCKA, revision: null, val }), SAKNAS);
  await assert.rejects(valj(v, { klipp: { slag: 'rorelse', id: klipp.id, version: 9 }, revision: null, val }), SAKNAS);
  await assert.rejects(valj(v, { klipp, dealerId: nyttId(199), revision: null, val }), SAKNAS);
  const fel: readonly Partial<Parameters<typeof valj>[1]>[] = [
    { dealerId: 'x' }, { klipp: { slag: 'film', id: 'x' } }, { klipp: { slag: 'rorelse', id: klipp.id, version: 0 } }, { revision: 0 }, { val: undefined },
    { val: null, kort: kortet(KEDJAN) }, { visatForval: { klipp: { slag: 'film', id: 'x' }, revision: 1 } }, { visatForval: { klipp, revision: 0 } }, { slutord: 'Tappa kort' }, { beskrivning: ' ' }, { beskrivning: 'å'.repeat(501) }, { stamning: 'å'.repeat(41) },
  ];
  for (const andrat of fel) await assert.rejects(valj(v, { klipp, revision: null, val, ...andrat }), OGILTIGT, inspect(andrat));
  for (const andrat of [{ dealerId: 'x' }, { revision: 0 }, { beskrivning: '' }, { stamning: 'å'.repeat(41) }]) {
    await assert.rejects(skrivDirektiv(v, { kort: kortet(KEDJAN), ...andrat }), OGILTIGT, inspect(andrat));
  }
  assert.deepEqual(await rader(v.admin), []);
});

test('databasens nej bär aldrig texten ur raden', async (t) => {
  const v = await start(t);
  const klipp = await egen(v, 201, KEDJAN);
  const HEMLIGT = 'Provfigur Gamma ler';
  const sakert = (fel: unknown): boolean => arLagringsfel(fel) && !inspect(fel, { showHidden: true }).includes('Gamma');
  await assert.rejects(valj(v, { klipp, revision: null, val: 'variant', hurOfta: 'jamt' as 'ofta', beskrivning: HEMLIGT }), sakert);
  await assert.rejects(gor(v.studio, (tx) => sparaKlippval(tx, { dealerId: FILMDEALER, klipp: { slag: 'film', id: nyttId(202) }, revision: null, val: 'forval' }, async () => {
    throw Object.assign(new Error(HEMLIGT), { code: '23514', detail: HEMLIGT });
  })), sakert);
});

test('nivå 5 och lugn fryses med schemat och läses tillbaka', async (t) => {
  const v = await start(t);
  const vilan = STANDARD_1.find(({ handling, val }) => handling === 'vila' && val === 'forval')!;
  const { id } = await paketets(v, 201, vilan);
  const frys = (rad: Schemarad, version: number): Promise<string> => gor(v.studio, (tx) => frysSchema(tx, {
    id: nyttId(301), version, namn: 'Provschemat', bordsform: MATT.form, tider: BORDETS_TIDER, rader: [{ rad, rorelse: { id, version: 1 } }],
  }));
  assert.equal(await frys({ ...vilan, niva: 5, lugn: true }, 1), 'ny');
  assert.equal(await frys(vilan, 2), 'ny');
  const { rows } = await v.admin.query('SELECT schedule_version AS version, level, calm FROM studio.motion_schedule_items WHERE schedule_id = $1 ORDER BY 1', [nyttId(301)]);
  assert.deepEqual(rows, [{ version: 1, level: 5, calm: true }, { version: 2, level: vilan.niva, calm: false }]);
  assert.equal(await frys({ ...vilan, niva: 5, lugn: true }, 1), 'fanns');
  await assert.rejects(frys({ ...vilan, niva: 5 }, 1), INAKTUELL);
  assert.equal(await frys({ ...vilan, lugn: false }, 2), 'fanns', 'utelämnat är nej');
});
