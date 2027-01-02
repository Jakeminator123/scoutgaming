// Varje rutt mot sin rad, kropparna som rutterna tar emot och vilken fil som får lämnas ut. Rutterna mot en riktig databas provas i
// prov/klick/startat/studion/uppladdningen.test.ts.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { Las } from '@scout/grund-databas';
import { FILTYPER, filsokvag, type Slag, STORSTA_FIL } from '@scout/grund-filer/format';
import type { Personlage } from '@scout/innehall-personer/format';
import { PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import { lasPlanfraga } from '../app/api/bestallningar/indata.ts';
import { lasDealerlage, lasKnytning, lasNyDealer, lasTomKropp } from '../app/api/dealrar/indata.ts';
import { lasDockfraga } from '../app/api/dockor/indata.ts';
import { lasKlarfraga } from '../app/api/filer/[tillstand]/klar/indata.ts';
import { lasTillstandsfraga } from '../app/api/filer/tillstand/indata.ts';
import { lasUtlamnad } from '../app/api/filregler.ts';
import { lasKlippvalsbegaran } from '../app/api/klippval/indata.ts';
import { lasNyPerson, lasRadering, lasSamtycke } from '../app/api/personer/indata.ts';
import { provrundan } from '../app/api/provrunda/indata.ts';
import type { Ruttrad } from '../app/api/ruttrad.ts';
import { lasForkontroll, lasLage, lasLaggut, lasNyScen, lasSparning } from '../app/api/scener/indata.ts';
import { lasKlippfraga } from '../app/api/tagningar/indata.ts';
import { TILLATNA } from '../filrutter.ts';

const APP = join(import.meta.dirname, '../app');
const filer = readdirSync(APP, { recursive: true, encoding: 'utf8' });
const mappar = (namn: RegExp) => filer.filter((fil) => namn.test(fil)).map(dirname).sort();
const RUTTER = mappar(/(?:^|[\\/])route\.[jt]sx?$/);

test('varje rutt har sin egen rad med samma väg, metod och skydd som koden', async () => {
  assert.ok(RUTTER.length >= 19);
  assert.deepEqual(mappar(/(?:^|[\\/])rutt\.ts$/), RUTTER);
  for (const mapp of RUTTER) {
    const { RUTT } = (await import(pathToFileURL(join(APP, mapp, 'rutt.ts')).href)) as { RUTT: Ruttrad };
    const led = mapp.split(/[\\/]/).filter((del) => !/^\(.*\)$/.test(del));
    assert.equal(RUTT.vag, `/${led.join('/')}`);
    assert.ok(existsSync(join(APP, mapp, 'route.ts')), `${mapp}: rutten heter route.ts`);
    const kod = readFileSync(join(APP, mapp, 'route.ts'), 'utf8');
    const metoder = [...kod.matchAll(/^export const ([A-Z]+) = skyddad\(\s*ruttapp\(\),\s*\{\s*slag: '(las|skriv)', yta: '([^']*)', vy: '([^']*)', ratt: '([^']*)'/gm)];
    assert.equal(metoder.length, [...kod.matchAll(/^export /gm)].length, `${RUTT.vag}: varje export är en skyddad metod`);
    assert.deepEqual(metoder.map(([, metod]) => metod), RUTT.metod === 'GET' ? ['GET', 'HEAD'] : [RUTT.metod], RUTT.vag);
    for (const [, metod, slag, yta, vy, ratt] of metoder) {
      assert.deepEqual({ yta, vy, ratt }, RUTT.skydd, `${metod} ${RUTT.vag}`);
      assert.equal(slag, RUTT.metod === 'GET' ? 'las' : 'skriv', `${metod} ${RUTT.vag}`);
    }
  }
});

const PERSON = '00000000-0000-4000-8000-000000000001';
const RATT = { slag: 'dockor', person: null, sha256: 'a'.repeat(64), bytes: 5, typ: 'model/gltf-binary' };

test('kroppen till tillståndet har exakt fem fält, och bara det som står i tabellen går igenom', () => {
  assert.deepEqual(lasTillstandsfraga(RATT), RATT);
  assert.deepEqual(lasTillstandsfraga({ ...RATT, person: PERSON }), { ...RATT, person: PERSON });
  const { person: _, ...utanPerson } = RATT;
  const trasiga: unknown[] = [
    null, [], {}, utanPerson, { ...RATT, namn: 'x' }, { ...RATT, slag: 'bakgrunder' }, { ...RATT, slag: 'toString' }, { ...RATT, slag: ['dockor'] },
    { ...RATT, person: '' }, { ...RATT, person: undefined }, { ...RATT, person: PERSON.replace('8000', 'A000') }, { ...RATT, person: [PERSON] },
    { ...RATT, sha256: 'A'.repeat(64) }, { ...RATT, sha256: 'a'.repeat(63) }, { ...RATT, bytes: 0 }, { ...RATT, bytes: 1.5 }, { ...RATT, bytes: '5' }, { ...RATT, typ: null },
  ];
  for (const ra of trasiga) assert.equal(lasTillstandsfraga(ra), null, JSON.stringify(ra));
  // Annars gick grinden att gå runt.
  for (const slag of ['personer', 'bevis']) {
    assert.throws(() => lasTillstandsfraga({ ...RATT, slag, typ: 'image/png' }), { kod: 'felformad' }, slag);
    assert.equal(lasTillstandsfraga({ ...RATT, slag, typ: 'image/png', person: PERSON })?.slag, slag);
  }
  for (const typ of ['image/svg+xml', 'text/html', 'image/png', 'toString', '']) assert.throws(() => lasTillstandsfraga({ ...RATT, typ }), { kod: 'fel_typ' }, typ);
  assert.throws(() => lasTillstandsfraga({ ...RATT, bytes: TILLATNA.dockor.hogst + 1 }), { kod: 'for_stor' });
  assert.ok(lasTillstandsfraga({ ...RATT, bytes: TILLATNA.dockor.hogst }));
});

test('kropparna för en person har exakt sina fält, och namnet kommer ut rensat', () => {
  assert.deepEqual(lasNyPerson({ namn: '  Provperson   A ', id: PERSON }), { id: PERSON, namn: 'Provperson A' });
  const ny = { id: PERSON, namn: 'Provperson A' };
  const trasiga: unknown[] = [
    null, [], {}, { id: PERSON }, { namn: ny.namn }, { ...ny, kontoId: PERSON }, { ...ny, id: PERSON.replace('8000', 'A000') }, { ...ny, id: `${PERSON} ` },
    { ...ny, id: [PERSON] }, { ...ny, namn: '' }, { ...ny, namn: ' ' }, { ...ny, namn: 'a'.repeat(121) }, { ...ny, namn: 'Prov\u200bperson' }, { ...ny, namn: null }, { ...ny, namn: [ny.namn] },
  ];
  for (const ra of trasiga) assert.equal(lasNyPerson(ra), null, JSON.stringify(ra));

  assert.deepEqual(lasSamtycke({ textversion: 'utkast-1' }), { textversion: 'utkast-1' });
  // Rutten säger sättet, ändamålet och beviset, aldrig kroppen.
  const samtycken: unknown[] = [
    null, [], {}, { textversion: '' }, { textversion: 'Utkast 1' }, { textversion: 1 }, { textversion: ['utkast-1'] },
    { textversion: 'utkast-1', satt: 'papper' }, { textversion: 'utkast-1', samtycke: 'leverantor' }, { textversion: 'utkast-1', bevisFilId: PERSON },
  ];
  for (const ra of samtycken) assert.equal(lasSamtycke(ra), null, JSON.stringify(ra));
});

test('kroppen till en radering har bara namnet och kvittot, och ett kvitto med fel form nekas', () => {
  const kvitto = 'b'.repeat(64);
  assert.deepEqual(lasRadering({ namn: ' Provperson  A', kvitto }), { namn: 'Provperson A', kvitto });
  const ratt = { namn: 'Provperson A', kvitto };
  const trasiga: unknown[] = [
    null, [], {}, { namn: ratt.namn }, { kvitto }, { ...ratt, spel: [] }, { ...ratt, personId: PERSON }, { ...ratt, namn: '' }, { ...ratt, namn: null },
    { ...ratt, kvitto: '' }, { ...ratt, kvitto: kvitto.toUpperCase() }, { ...ratt, kvitto: `${kvitto}b` }, { ...ratt, kvitto: [kvitto] }, { ...ratt, kvitto: null },
  ];
  for (const ra of trasiga) assert.equal(lasRadering(ra), null, JSON.stringify(ra));
});

test('kroppen för en ny dealer har exakt tre fält, slaget är film och namnet kommer ut rensat', () => {
  const ny = { id: PERSON, namn: 'Provdealer 1', slag: 'film' };
  assert.deepEqual(lasNyDealer({ slag: 'film', namn: '  Provdealer   1 ', id: PERSON }), ny);
  assert.deepEqual(lasNyDealer({ ...ny, namn: 'å'.repeat(120) }), { ...ny, namn: 'å'.repeat(120) });
  const { slag: _, ...utanSlag } = ny;
  const trasiga: unknown[] = [
    null, [], {}, 'film', utanSlag, { ...ny, person: null }, { ...ny, person: PERSON }, { ...ny, agare: 'scout' }, { ...ny, slag: 'docka' }, { ...ny, slag: ['film'] },
    { ...ny, id: PERSON.replace('8000', 'A000') }, { ...ny, id: `${PERSON} ` }, { ...ny, id: [PERSON] }, { ...ny, id: null },
    { ...ny, namn: '' }, { ...ny, namn: ' ' }, { ...ny, namn: 'å'.repeat(121) }, { ...ny, namn: 'Prov\u200bdealer' }, { ...ny, namn: null }, { ...ny, namn: [ny.namn] },
  ];
  for (const ra of trasiga) assert.equal(lasNyDealer(ra), null, JSON.stringify(ra));
});

test('kroppen till slutanropet är tom eller bär ett bevis med textens version, och inget annat', () => {
  assert.deepEqual(lasKlarfraga({}), {});
  const bevis = { textversion: 'text-1' };
  assert.deepEqual(lasKlarfraga({ bevis }), { bevis });
  const trasiga: unknown[] = [
    null, [], 'bevis', { bevis: null }, { bevis: undefined }, { bevis: {} }, { bevis: [bevis] }, { bevis: 'text-1' }, { bevis: { textversion: 'Text 1' } },
    { bevis: { ...bevis, person: PERSON } }, { bevis, person: PERSON }, { textversion: 'text-1' },
  ];
  for (const ra of trasiga) assert.equal(lasKlarfraga(ra), null, JSON.stringify(ra));
});

test('kroppen för en egen docka har exakt sex fält, och bilder kräver en person', () => {
  const ID = (nr: number): string => `${PERSON.slice(0, -1)}${nr}`;
  const utan = { id: ID(2), namn: 'Provdocka 1', fil: ID(3), person: null, bilder: [], handprofil: null };
  const med = { ...utan, person: PERSON, bilder: [ID(4), ID(5), ID(6)], handprofil: 'kvinna' };
  for (const ny of [utan, med, { ...med, bilder: [] }]) assert.deepEqual(lasDockfraga({ ...ny, namn: '  Provdocka   1 ' }), ny);
  const { handprofil: _, ...utanProfil } = utan;
  const trasiga: unknown[] = [
    null, [], {}, utanProfil, { ...utan, slag: 'docka' }, { ...utan, id: 'x' }, { ...utan, id: null }, { ...utan, fil: null }, { ...utan, fil: [ID(3)] }, { ...utan, namn: ' ' },
    { ...utan, person: '' }, { ...utan, person: undefined }, { ...utan, handprofil: 'stor' }, { ...utan, handprofil: ['man'] }, { ...utan, handprofil: undefined },
    { ...utan, bilder: [ID(4)] }, { ...med, bilder: null }, { ...med, bilder: { length: 0 } }, { ...med, bilder: ['x'] }, { ...med, bilder: [ID(4), ID(4)] },
    { ...med, bilder: [ID(4), ID(5), ID(6), ID(7)] },
  ];
  for (const ra of trasiga) assert.equal(lasDockfraga(ra), null, JSON.stringify(ra));

  assert.deepEqual(lasKnytning({ person: PERSON }), { person: PERSON });
  for (const ra of [null, [], {}, { person: null }, { person: 'x' }, { person: [PERSON] }, { person: PERSON, dealer: ID(2) }]) assert.equal(lasKnytning(ra), null, JSON.stringify(ra));
});

test('kropparna för en scen har exakt sina fält, och namnet kommer ut rensat', () => {
  const utkast = { dealer: 'docka', bakgrund: 'farg-1a2b3c', bord: 'grafit', sko: 'sko', slask: 'slask' };
  const [ny, sparning] = [{ id: PERSON, namn: 'Provscen 1', utkast }, { namn: 'Provscen 1', utkast, revision: 3 }];
  assert.deepEqual(lasNyScen({ ...ny, namn: '  Provscen   1 ' }), ny);
  assert.deepEqual(lasSparning({ ...sparning, namn: ' Provscen  1', utkast: { ...utkast, dealer: PERSON } }), { ...sparning, utkast: { ...utkast, dealer: PERSON } });
  const { slask: _, ...utanSlask } = utkast;
  const trasiga: object[] = [
    ...['', ' ', 'å'.repeat(121), 'Prov\u200bscen', null, ['Provscen 1']].map((namn) => ({ namn })),
    ...[null, [], {}, utanSlask, { ...utkast, utlagt: utkast }, { ...utkast, bord: 'Provscen 1' }, { ...utkast, dealer: 'annat' }].map((ett) => ({ utkast: ett })),
    { namn: undefined }, { kontoId: PERSON }, { undanlagd: true },
  ];
  for (const fel of trasiga) assert.deepEqual([lasNyScen({ ...ny, ...fel }), lasSparning({ ...sparning, ...fel })], [null, null], JSON.stringify(fel));
  for (const ra of [null, [], {}, 'x']) assert.deepEqual([lasNyScen(ra), lasSparning(ra), lasLage(ra)], [null, null, null], JSON.stringify(ra));
  for (const id of ['x', PERSON.replace('8000', 'A000'), `${PERSON} `, [PERSON], null]) assert.equal(lasNyScen({ ...ny, id }), null, JSON.stringify(id));
  assert.equal(lasNyScen({ ...ny, revision: 1 }), null);
  for (const revision of [0, -1, 1.5, '3', null, 2 ** 53]) assert.equal(lasSparning({ ...sparning, revision }), null, String(revision));
  for (const undanlagd of [true, false]) assert.deepEqual(lasLage({ undanlagd }), { undanlagd });
  for (const ra of [{ undanlagd: 'true' }, { undanlagd: null }, { undanlagd: true, id: PERSON }]) assert.equal(lasLage(ra), null, JSON.stringify(ra));
});

test('kropparna för förkontrollen och Lägg ut har exakt sina fält, och varje bolag står en gång', () => {
  const ANNAT = PERSON.replace(/1$/, '2');
  const trycket = { nyckel: PERSON, revision: 3, bolag: [PERSON, ANNAT], aterkallade: {} };
  assert.deepEqual(lasForkontroll({ revision: 3 }), { revision: 3 });
  // En tom lista lägger ut till spelen som redan visar scenen.
  for (const ratt of [trycket, { ...trycket, bolag: [] }, { ...trycket, aterkallade: { [ANNAT]: 'tiden' } }]) assert.deepEqual(lasLaggut(ratt), ratt);
  for (const ra of [null, [], {}, 'x', { ...trycket, scout: true }]) assert.deepEqual([lasForkontroll(ra), lasLaggut(ra)], [null, null], JSON.stringify(ra));
  for (const revision of [0, -1, 1.5, '3', null, 2 ** 53]) assert.deepEqual([lasForkontroll({ revision }), lasLaggut({ ...trycket, revision })], [null, null], String(revision));
  for (const id of ['x', PERSON.replace('8000', 'A000'), `${PERSON} `, [PERSON], null]) {
    assert.deepEqual([lasLaggut({ ...trycket, nyckel: id }), lasLaggut({ ...trycket, bolag: [id] })], [null, null], JSON.stringify(id));
  }
  for (const bolag of [PERSON, null, { 0: PERSON }, [PERSON, PERSON]]) assert.equal(lasLaggut({ ...trycket, bolag }), null, JSON.stringify(bolag));
  // Bara valda bolag har en tid, och en sida från före fältet får samma nej.
  for (const aterkallade of [undefined, null, [PERSON], { [PERSON.replace(/1$/, '3')]: 'tiden' }, { [ANNAT]: null }]) {
    assert.equal(lasLaggut(JSON.parse(JSON.stringify({ ...trycket, aterkallade }))), null, JSON.stringify(aterkallade));
  }
});

test('kroppen till klippen har bara dealern och versionen på skärmen', () => {
  const fraga = { dealer: PERSON, sedd: 3 };
  assert.deepEqual(lasKlippfraga(fraga), fraga);
  const trasiga: unknown[] = [
    null, [], {}, { dealer: PERSON }, { sedd: 3 }, { ...fraga, strecken: [0, 9] }, { ...fraga, tagning: PERSON }, { ...fraga, led: [1] }, { ...fraga, dealer: 'x' },
    { ...fraga, dealer: [PERSON] }, ...[0, -1, 1.5, '3', null, 2 ** 53].map((sedd) => ({ ...fraga, sedd })),
  ];
  for (const ra of trasiga) assert.equal(lasKlippfraga(ra), null, JSON.stringify(ra));
});

test('tabellen har bara typer som lagret tar emot', () => {
  for (const [slag, { typer, hogst }] of Object.entries(TILLATNA)) {
    assert.ok(typer.length > 0 && hogst <= STORSTA_FIL, slag);
    for (const typ of typer) assert.ok(Object.hasOwn(FILTYPER, typ), `${slag} ${typ}`);
  }
});

test('bara fyra slag i det privata lagret lämnas ut, och allt annat ger samma saknas', async () => {
  const ID = '00000000-0000-4000-8000-000000000002';
  const TYP: Partial<Record<Slag, string>> = { dockor: 'model/gltf-binary', rorelser: 'model/gltf-binary', filmklipp: 'video/mp4' };
  const med = (slag: Slag, { store = 'blob', lage = null as Personlage | null, typ = TYP[slag] ?? 'image/png' } = {}): Las => {
    const content_type = typ;
    const rad = { id: ID, kind: slag, store, path: filsokvag(slag, ID, RATT.sha256, content_type), sha256: RATT.sha256, bytes: 5, content_type, person_id: null };
    const query = async (sql: string) => ({
      rows: sql.includes('FROM studio.assets WHERE id') ? [rad] : sql.includes('FROM studio.person_files') && lage !== null ? [{ lage }] : [],
    });
    return { query } as unknown as Las;
  };
  for (const slag of ['dockor', 'rorelser', 'filmklipp'] as const) assert.equal((await lasUtlamnad(med(slag), ID)).sha256, RATT.sha256, slag);
  assert.equal((await lasUtlamnad(med('personer', { lage: 'active' }), ID)).store, 'blob');

  const saknas = { kod: 'saknas', status: 404 };
  for (const slag of ['bord', 'bakgrunder', 'scener'] as const) await assert.rejects(lasUtlamnad(med(slag), ID), saknas, slag);
  await assert.rejects(lasUtlamnad(med('dockor', { store: 'public' }), ID), saknas);
  // Rörelsepaketets spår och filmer ligger under samma slag. Bara en uppladdad rörelse och en bakad lämnas ut.
  const BAKAD = 'application/gzip';
  for (const typ of Object.keys(FILTYPER)) {
    if (typ !== TYP.rorelser && typ !== BAKAD) await assert.rejects(lasUtlamnad(med('rorelser', { typ }), ID), saknas, typ);
  }
  // Munnens förval till bygget av en docka är JSON under samma slag, i det privata lagret och utan person. De lämnas aldrig ut.
  await assert.rejects(lasUtlamnad(med('rorelser', { typ: 'application/json' }), ID), saknas, 'munnens förval');
  assert.equal((await lasUtlamnad(med('rorelser', { typ: BAKAD }), ID)).contentType, BAKAD);
  // Den bakade gäller bara det slaget och det privata lagret, följer personens läge och går aldrig att ladda upp.
  for (const slag of ['bord', 'bakgrunder', 'scener'] as const) await assert.rejects(lasUtlamnad(med(slag, { typ: BAKAD }), ID), saknas, slag);
  await assert.rejects(lasUtlamnad(med('rorelser', { typ: BAKAD, store: 'public' }), ID), saknas);
  for (const lage of ['erasing', 'erased'] as const) await assert.rejects(lasUtlamnad(med('rorelser', { typ: BAKAD, lage }), ID), saknas, lage);
  assert.throws(() => lasTillstandsfraga({ ...RATT, slag: 'rorelser', typ: BAKAD }), { kod: 'fel_typ' });
  // Filerna saknar personens märke. Det är läget i databasens lista som nekar.
  for (const lage of ['erasing', 'erased'] as const) {
    for (const slag of ['personer', 'dockor'] as const) await assert.rejects(lasUtlamnad(med(slag, { lage }), ID), saknas, `${slag} ${lage}`);
  }
  // Fel form och okänt id.
  for (const id of ['', 'x', ID.toUpperCase().replace('8', 'A')]) await assert.rejects(lasUtlamnad(med('dockor'), id), saknas, id);
  await assert.rejects(lasUtlamnad({ query: async () => ({ rows: [] }) } as unknown as Las, ID), saknas);
});

test('kroppen till provrundan har exakt en hand som finns och ett steg som handen har', () => {
  for (const { id: hand, antalSteg } of PROVHANDER) {
    for (let steg = 1; steg <= antalSteg; steg++) assert.deepEqual(provrundan({ steg, hand }), { hand, steg });
    for (const steg of [0, -1, antalSteg + 1, 1.5, NaN, Infinity, '1', null, [1]]) assert.equal(provrundan({ hand, steg }), null, `${hand} ${String(steg)}`);
  }
  const ratt = { hand: PROVHANDER[0]!.id, steg: 1 };
  const trasiga: unknown[] = [
    null, [], {}, 'vinst', { hand: ratt.hand }, { steg: 1 }, { ...ratt, startAt: 0 }, { ...ratt, kort: 'A' }, { ...ratt, hand: '' }, { ...ratt, hand: null },
    { ...ratt, hand: [ratt.hand] }, { ...ratt, hand: 'constructor' }, { ...ratt, hand: PROVHANDER[0]!.namn }, { ...ratt, hand: `${ratt.hand} ` },
  ];
  for (const ra of trasiga) assert.equal(provrundan(ra), null, JSON.stringify(ra));
});

test('kroppen till en dealers läge har bara urListan, och den till raderingen är tom', () => {
  for (const urListan of [true, false]) assert.deepEqual(lasDealerlage({ urListan }), { urListan });
  for (const ra of [null, [], {}, true, { urListan: 'true' }, { urListan: null }, { urListan: [true] }, { urListan: true, id: PERSON }, { undanlagd: true }]) {
    assert.equal(lasDealerlage(ra), null, JSON.stringify(ra));
  }
  assert.equal(lasTomKropp({}), true);
  for (const ra of [null, [], 'x', { id: PERSON }, { filer: 0 }]) assert.equal(lasTomKropp(ra), null, JSON.stringify(ra));
});

test('ett val och en beställning gäller hand 1 till 4. Ett val kan säga handen som en delning tar kortet från, men ingen beställning kan det än', () => {
  const flytt = (mal: object) => ({
    slag: 'flytt', dealerId: PERSON, klipp: { slag: 'film', id: PERSON }, revision: null, val: 'forval', kort: { handling: 'dela', mal, fran: 'A', till: 'B' },
  });
  for (const hand of [1, 2, 3, 4]) {
    const med = flytt({ plats: 4, hand });
    assert.ok(lasKlippvalsbegaran(med), String(hand));
    assert.ok(lasPlanfraga({ dealerId: PERSON, kort: med.kort }), String(hand));
  }
  const ettan = flytt({ plats: 4, hand: 3, franHand: 1 });
  assert.deepEqual([lasKlippvalsbegaran(ettan), lasPlanfraga({ dealerId: PERSON, kort: ettan.kort })], [ettan, null]);
  for (const mal of [{ plats: 4, hand: 5 }, { plats: 4, hand: 3, franHand: 0 }, { plats: 4, hand: 4, franHand: 4 }, { plats: 4, hand: 3, franHand: '1' }, { plats: 4, hand: 3, franHand: null }]) {
    const med = flytt(mal);
    assert.deepEqual([lasKlippvalsbegaran(med), lasPlanfraga({ dealerId: PERSON, kort: med.kort })], [null, null], JSON.stringify(mal));
  }
});
