// Biblioteket i scenerna: lasBiblioteket, namnen, och en egen bakgrund eller ett eget bord i utkastet och i Lägg ut. Att spara raderna
// provas i innehall/bakgrunder och innehall/bord, och databasens spärrar i grund/databas.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, SakertFel, transaktion } from '@scout/grund-databas';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import { type EgenBakgrund, sattLicens, sparaEgenBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Bord } from '@scout/innehall-bord/format';
import { sparaBord, sparaEgetBord } from '@scout/innehall-bord/lagring';
import { MATT } from '@scout/innehall-bord/matt';
import { ID, NU } from '@scout/prov-fixtur';
import { personhinder } from '../biblioteket.ts';
import { frysStillbild, kravBiblioteksnamn, kravUtanPerson, lasBiblioteket, lasBolagsval, lasPublikScen, lasStudioval } from '../lagring.ts';
import { bakgrundsId, bordMedFil, sparaVal, valbrister } from '../rader.ts';
import { allt, lagg, medUtkast, SCEN, sparaUtkastet as spara, utlagd, VALEN, versionerna } from './hjalp-utlagt.ts';
import { baraPublikt, laggIn, laggInDelar, medScener, nyFil, nyttBord, nyttId, raden, taBortFil, tilldela } from './hjalp.ts';

const skapadAv = ID.konton.scout;
const { a, b } = ID.bolag;
const [KALLA, LICENS] = ['Fotad i provet', 'Egen provbild'];
const URSPRUNG = { bakgrund: { kalla: KALLA, licens: LICENS }, bord: null };
const PERSON = 'Provperson A';
const VISNING = { slag: 'rum', horisont: -5, ljusstyrka: 0.5, oskarpa: 4, ljus: null, vridning: 90, speglad: true } as const satisfies EgenBakgrund['visning'];
const FARGERNA = { form: MATT.form, filt: '#123456', tryck: '#abcdef', tra: '#654321' };

/** En egen bakgrund med en bild för dator och en för telefon: `prov/<nr>-dator.webp` och `-telefon`. */
async function egenBakgrund(pool: Databaspool, studio: Databaspool, nr: number, namn: string, licens: string | null = LICENS): Promise<string> {
  const [id, bild, telefonbild] = [nyttId(nr), nyttId(nr + 1), nyttId(nr + 2)];
  await nyFil(pool, bild, 'bakgrunder', `prov/${nr}-dator.webp`, 'public');
  await nyFil(pool, telefonbild, 'bakgrunder', `prov/${nr}-telefon.webp`, 'public');
  await transaktion(studio, (tx) => sparaEgenBakgrund(tx, { id, namn, visning: VISNING, ursprung: { kalla: KALLA, licens }, filer: { bild, telefonbild }, skapadAv }));
  return id;
}
/** Det som syns av bakgrunden med det numret. */
const visningen = (nr: number): Bakgrundsvisning => ({ ...VISNING, bild: `/public/prov/${nr}-dator.webp`, telefonbild: `/public/prov/${nr}-telefon.webp` });

/** Ett eget bord, med 3D-filen `prov/<nr>.glb` eller utan. */
async function egetBord(pool: Databaspool, studio: Databaspool, nr: number, namn: string, medFil: boolean): Promise<Bord> {
  const [bord, fil] = [{ id: nyttId(nr), namn, ...FARGERNA }, medFil ? nyttId(nr + 1) : null];
  if (fil !== null) await nyFil(pool, fil, 'bord', `prov/${nr}.glb`, 'public');
  await transaktion(studio, (tx) => sparaEgetBord(tx, bord, { fil, skapadAv }));
  return bord;
}

/** Startinnehållets fyra bord med en 3D-fil, `prov/<nr>.glb`. Ger filens id. */
async function startbordsfil(pool: Databaspool, studio: Databaspool, nr: number): Promise<string> {
  const fil = nyttId(nr);
  await nyFil(pool, fil, 'bord', `prov/${nr}.glb`, 'public');
  await transaktion(studio, async (tx) => {
    for (const bord of BORDEN) await sparaBord(tx, { ...bord, id: bordMedFil(bord.id, fil) }, { fil });
  });
  return fil;
}

const nyPerson = (pool: Databaspool, nr: number, label: string): Promise<void> =>
  laggIn(pool, 'studio.persons', { id: nyttId(nr), slug: `person-${nr}`, label, created_by: skapadAv });
/** Felet med koden, och utan något namn i sig. */
const utanNamn = (kod: string, status: number) => (fel: unknown): boolean =>
  fel instanceof SakertFel && fel.kod === kod && fel.status === status && !/provperson|salong/i.test(`${fel.message} ${JSON.stringify(fel)} ${String(fel.cause)}`);

test('en bild utan licens går att välja men inte att lägga ut, och databasen nekar den också när koden hoppas över', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  const bakgrund = await egenBakgrund(pool, studio, 2400, 'Salongen', null);
  await spara(studio, 1, { ...VALEN, bakgrund });
  const delar = await laggInDelar(pool);
  const fore = await allt(pool);
  assert.deepEqual((await lagg(studio, 2)).brister, ['Bakgrunden Salongen saknar licens. Lägg till den i biblioteket.']);
  assert.deepEqual(await allt(pool), fore);

  // frysStillbild prövar inte licensen själv, så här är det databasen som säger nej.
  const forbi = transaktion(studio, (tx) => frysStillbild(tx, { sceneId: SCEN, version: 1, ...delar, bakgrund, stol: null, stillbild: null, skapadAv }));
  await assert.rejects(forbi, { code: '23514', constraint: 'scene_background_has_licence' });
  assert.deepEqual(await allt(pool), fore);

  assert.equal(await transaktion(studio, (tx) => sattLicens(tx, { id: bakgrund, licens: LICENS })), 'sparat');
  const svar = await utlagd(studio, 2);
  assert.deepEqual([svar.utfall, svar.version], ['ny', 1]);
  assert.equal((await versionerna(pool))[0]?.background_id, bakgrund);
  assert.deepEqual((await lasPublikScen(webb, SCEN, 1, baraPublikt))?.bakgrund, visningen(2400));
  assert.equal((await utlagd(studio, 2)).utfall, 'oforandrad');
});

test('ett eget bord med fil byter aldrig fil i någon annans scen, och en låst version är orörd av nya rader', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  const fil = await startbordsfil(pool, studio, 2410);
  await utlagd(studio);
  const [last] = await versionerna(pool);
  const visad = await lasPublikScen(webb, SCEN, 1, baraPublikt);
  assert.deepEqual([last?.table_design_id, visad?.filer.bord], [bordMedFil('grafit', fil), '/public/prov/2410.glb']);

  const eget = await egetBord(pool, studio, 2420, 'Salongsbordet', true);
  const bakgrund = await egenBakgrund(pool, studio, 2430, 'Salongen');
  const { rows: [senaste] } = await pool.query('SELECT id FROM studio.table_designs WHERE asset_id IS NOT NULL ORDER BY created_at DESC, id LIMIT 1');
  assert.equal(senaste?.id, eget.id, 'det egna bordet är det senast sparade med en fil');
  // Samma scen med Grafit en gång till: samma fil och samma version.
  const igen = await utlagd(studio);
  assert.deepEqual([igen.utfall, igen.version], ['oforandrad', 1]);

  // När det egna bordet självt läggs ut, och sedan ett annat ur listan, gäller fortfarande startinnehållets fil.
  await spara(studio, 1, { ...VALEN, bakgrund, bord: eget.id });
  await utlagd(studio, 2);
  await spara(studio, 2, { ...VALEN, bord: 'vinrod' });
  await utlagd(studio, 3);
  const [ett, tva, tre] = await versionerna(pool);
  assert.deepEqual([tva?.table_design_id, tre?.table_design_id], [eget.id, bordMedFil('vinrod', fil)]);
  assert.deepEqual(ett, last);
  assert.deepEqual(await lasPublikScen(webb, SCEN, 1, baraPublikt), visad);
});

test('ett eget bord med fil används som det är, och ett utan får den gemensamma filen på en egen rad', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  const [med, utan] = [await egetBord(pool, studio, 2440, 'Bord med fil', true), await egetBord(pool, studio, 2450, 'Bord utan fil', false)];
  const antal = async () => (await pool.query('SELECT FROM studio.table_designs')).rows.length;
  const fore = await antal();
  const lagd = async (revision: number, bord: string) => {
    await spara(studio, revision, { ...VALEN, bord });
    const { version, harBordsfil } = await utlagd(studio, revision + 1);
    const { table_design_id: rad } = (await versionerna(pool)).at(-1)!;
    const scen = await lasPublikScen(webb, SCEN, version, baraPublikt);
    return { rad, harBordsfil, bord: scen?.bord, fil: scen?.filer.bord };
  };
  // Ingen gemensam fil finns än.
  assert.deepEqual(await lagd(1, med.id), { rad: med.id, harBordsfil: true, bord: med, fil: '/public/prov/2440.glb' });
  assert.deepEqual(await lagd(2, utan.id), { rad: utan.id, harBordsfil: false, bord: utan, fil: null });
  assert.equal(await antal(), fore);

  const id = bordMedFil(utan.id, await startbordsfil(pool, studio, 2460));
  const [{ version: nasta }, igen] = [await utlagd(studio, 3), await utlagd(studio, 3)];
  assert.deepEqual([nasta, igen.utfall, igen.harBordsfil], [3, 'oforandrad', true]);
  assert.equal((await versionerna(pool)).at(-1)?.table_design_id, id);
  const scen = await lasPublikScen(webb, SCEN, 3, baraPublikt);
  assert.deepEqual([scen?.bord, scen?.filer.bord], [{ ...utan, id }, '/public/prov/2460.glb']);
  // Den framräknade raden är ingens, så den står inte i biblioteket.
  assert.equal((await raden(pool, 'studio.table_designs', `id = '${id}'`)).created_by, null);
  assert.deepEqual((await lasBiblioteket(studio, baraPublikt)).bord.map(({ bord }) => bord.id), [med.id, utan.id]);
  // Ett eget bord med fil behåller sin egen, också när det finns en gemensam.
  assert.equal((await lagd(3, med.id)).fil, '/public/prov/2440.glb');
});

test('det som hindrar en rad ur biblioteket sägs i ord, en sak i taget', async (t) => {
  const { pool, studio } = await medScener(t);
  for (const nr of [2470, 2480]) await egenBakgrund(pool, studio, nr, `Salong ${nr}`);
  const hel = await egenBakgrund(pool, studio, 2490, 'Salong 2490');
  const [borta, helt] = [await egetBord(pool, studio, 2500, 'Bord 2500', true), await egetBord(pool, studio, 2510, 'Bord 2510', true)];
  for (const fil of ['2470-dator.webp', '2480-telefon.webp', '2500.glb']) await taBortFil(pool, `prov/${fil}`);
  const andraMatt = await nyttBord(pool, 2520, { measures: { ...MATT, version: 'bord-0' } });
  const farg = nyttId(2530);
  await laggIn(pool, 'studio.backgrounds', { id: farg, label: 'En färg', kind: 'farg', colour: GRONT });

  const brister = (andrat: object): Promise<string[]> => valbrister(studio, { ...VALEN, ...andrat });
  assert.deepEqual(await brister({ bakgrund: hel, bord: helt.id }), []);
  assert.deepEqual(await brister({ bakgrund: nyttId(2470) }), ['Bilden till bakgrunden Salong 2470 är borta.']);
  assert.deepEqual(await brister({ bakgrund: nyttId(2480) }), ['Bilden till bakgrunden Salong 2480 är borta.']);
  assert.deepEqual(await brister({ bord: borta.id }), ['Filen till bordet Bord 2500 är borta.']);
  for (const okand of [nyttId(2599), farg, helt.id]) assert.deepEqual(await brister({ bakgrund: okand }), ['Bakgrunden går inte att välja längre.'], okand);
  for (const okant of [nyttId(2599), andraMatt, hel]) assert.deepEqual(await brister({ bord: okant }), ['Bordet går inte att välja längre.'], okant);

  for (const okand of [{ bakgrund: nyttId(2599) }, { bord: nyttId(2599) }]) {
    await assert.rejects(transaktion(studio, (tx) => sparaVal(tx, { ...VALEN, ...okand }, null)), { kod: 'ogiltigt', status: 422 });
  }
});

test('bolaget ser en egen bakgrund och ett eget bord först när en tilldelad, låst scen har dem, och ett annat bolag aldrig', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  const [bakgrund, bord] = [await egenBakgrund(pool, studio, 2600, 'Salongen'), await egetBord(pool, studio, 2610, 'Salongsbordet', true)];
  const ser = async (bolag: string) => {
    const val = await lasBolagsval(webb, bolag, baraPublikt);
    assert.ok(![KALLA, LICENS, skapadAv].some((hemligt) => JSON.stringify(val).includes(hemligt)));
    return { bakgrund: val.bakgrunder.find(({ id }) => id === bakgrund), bord: val.bord.find((ett) => ett.bord.id === bord.id)?.bord };
  };
  const inget = { bakgrund: undefined, bord: undefined };
  await spara(studio, 1, { ...VALEN, bakgrund, bord: bord.id });
  await tilldela(pool, a, SCEN, 1);
  assert.deepEqual([await ser(a), await ser(b)], [inget, inget], 'sparad och tilldelad, men inte låst');
  await utlagd(studio, 2);
  const visning = visningen(2600);
  assert.deepEqual(await ser(a), { bakgrund: { id: bakgrund, namn: 'Salongen', bild: '/public/prov/2600-telefon.webp', visning }, bord });
  assert.deepEqual(await ser(b), inget);
});

test('en rad som heter som en person nekas när den sparas och vid Lägg ut, före bristerna och utan namnet i felet', async (t) => {
  const { pool, studio } = await medUtkast(t);
  // Raderna finns före personen. Bakgrunden saknar dessutom licens, och den bristen hade skrivit ut namnet.
  const bakgrund = await egenBakgrund(pool, studio, 2620, PERSON, null);
  const bord = await egetBord(pool, studio, 2630, 'provperson a', false);
  await nyPerson(pool, 2640, PERSON);
  let revision = 1;
  for (const val of [{ bakgrund }, { bord: bord.id }]) {
    await spara(studio, revision++, { ...VALEN, ...val });
    const fore = await allt(pool);
    await assert.rejects(lagg(studio, revision), utanNamn('personens_namn', 409));
    assert.deepEqual(await allt(pool), fore);
  }
  for (const slag of ['bakgrund', 'bord'] as const) {
    for (const namn of [PERSON, 'PROVPERSON a']) {
      await assert.rejects(transaktion(studio, (tx) => kravBiblioteksnamn(tx, { slag, id: nyttId(2650), namn, ursprung: URSPRUNG[slag], nu: NU })), utanNamn('personens_namn', 409), `${slag} ${namn}`);
    }
  }
});

test('hela namnet bland andra ord känns igen med databasens ordgränser', () => {
  const personer = ['Provperson A', 'Åsa-Prov Östprov', 'Q', null].map((namn, nr) => ({ id: nyttId(nr), namn, lage: 'klar' as const }));
  const nekas = (text: string): boolean => personhinder(personer, ['Salongen', text]) !== null;
  for (const text of ['Rummet hos Provperson A', 'Provperson As bord', 'foto: PROVPERSON\u00a0a, 2026', 'provperson-a.example', 'Åsa Prov-Östprovs sal', 'A\u030asa Prov O\u0308stprov', 'q']) {
    assert.ok(nekas(text), text);
  }
  // Bara en del av namnet, ett längre ord, fel ordning, ett annat ord emellan, och ett namn på ett tecken bland andra ord.
  for (const text of ['Provperson', 'Provperson Anna', 'Enprovperson A', 'A Provperson', 'Provperson och A', 'Asa Prov Ostprov', 'Sal Q', '']) {
    assert.ok(!nekas(text), text);
  }
});

test('en persons namn bland andra ord nekas i radens namn, källan och licensen, och vid Lägg ut', async (t) => {
  const { pool, studio } = await medUtkast(t);
  // Raderna finns före personen. Källan når aldrig bolaget, så den hindrar inte Lägg ut.
  const bakgrund = await egenBakgrund(pool, studio, 2840, `Rummet hos ${PERSON}`);
  const bord = await egetBord(pool, studio, 2850, `${PERSON}s bord`, false);
  await nyPerson(pool, 2860, PERSON);
  let revision = 1;
  for (const val of [{ bakgrund }, { bord: bord.id }]) {
    await spara(studio, revision++, { ...VALEN, ...val });
    const fore = await allt(pool);
    await assert.rejects(lagg(studio, revision), utanNamn('personens_namn', 409));
    assert.deepEqual(await allt(pool), fore);
  }

  const prova = (slag: 'bakgrund' | 'bord', namn: string, ursprung: EgenBakgrund['ursprung'] | null): Promise<void> =>
    transaktion(studio, (tx) => kravBiblioteksnamn(tx, { slag, id: nyttId(2870), namn, ursprung, nu: NU }));
  const nekad = utanNamn('personens_namn', 409);
  await assert.rejects(prova('bakgrund', `Rummet hos ${PERSON}`, URSPRUNG.bakgrund), nekad);
  await assert.rejects(prova('bord', `${PERSON}s bord`, null), nekad);
  await assert.rejects(prova('bakgrund', 'Salongen', { kalla: `Foto: ${PERSON}`, licens: null }), nekad);
  await assert.rejects(prova('bakgrund', 'Salongen', { kalla: KALLA, licens: `Ja från ${PERSON}` }), nekad);
  await prova('bakgrund', 'Salongen', { kalla: KALLA, licens: null });
  // Licensen som fylls i efteråt, före sattLicens.
  await assert.rejects(transaktion(studio, (tx) => kravUtanPerson(tx, { texter: [`Ja från ${PERSON}`], nu: NU })), nekad);
  await transaktion(studio, (tx) => kravUtanPerson(tx, { texter: [LICENS], nu: NU }));
  // En bakgrund utan ursprung, och ett bord med, är ett fel i anropet.
  await assert.rejects(prova('bakgrund', 'Salongen', null), utanNamn('ogiltigt', 422));
  await assert.rejects(prova('bord', 'Salongsbordet', URSPRUNG.bakgrund), utanNamn('ogiltigt', 422));
});

test('namnet på en persons dealer nekas som personens eget, också vid Lägg ut, men inte namnet på en dealer utan person', async (t) => {
  const { pool, studio } = await medUtkast(t);
  // Bordet finns före dealern. Raderingen av personen tvättar dealerns namn ur det (databasfil 074).
  const bord = await egetBord(pool, studio, 2900, 'Provdealer Etts bord', false);
  await nyPerson(pool, 2910, PERSON);
  const dealer = (nr: number, label: string, person: string | null): Promise<void> =>
    laggIn(pool, 'studio.dealers', { id: nyttId(nr), kind: 'film', slug: `filmdealer-${nr}`, label, person_id: person, status: 'ready' });
  await dealer(2911, 'Provdealer Ett', nyttId(2910));
  await dealer(2912, 'Provdealer Två', null);

  const nekad = (fel: unknown): boolean => utanNamn('personens_namn', 409)(fel) && !/provdealer/i.test(`${(fel as Error).message} ${JSON.stringify(fel)}`);
  const prova = (slag: 'bakgrund' | 'bord', namn: string, ursprung: EgenBakgrund['ursprung'] | null): Promise<void> =>
    transaktion(studio, (tx) => kravBiblioteksnamn(tx, { slag, id: nyttId(2920), namn, ursprung, nu: NU }));
  await assert.rejects(prova('bakgrund', 'Rummet hos Provdealer Ett', URSPRUNG.bakgrund), nekad);
  await assert.rejects(prova('bord', 'PROVDEALER ETTS bord', null), nekad);
  await assert.rejects(prova('bakgrund', 'Hallen', { kalla: 'Filmad med Provdealer\u00a0Ett', licens: null }), nekad);
  await assert.rejects(prova('bakgrund', 'Hallen', { kalla: KALLA, licens: 'Ja från Provdealer Ett' }), nekad);
  await assert.rejects(transaktion(studio, (tx) => kravUtanPerson(tx, { texter: ['Ja från Provdealer Ett'], nu: NU })), nekad);
  // En del av namnet, och en dealer utan person: den raderas aldrig.
  await prova('bakgrund', 'Rummet hos Provdealer', URSPRUNG.bakgrund);
  await prova('bakgrund', 'Rummet hos Provdealer Två', { kalla: 'Filmad med Provdealer Två', licens: 'Ja från Provdealer Två' });
  await transaktion(studio, (tx) => kravUtanPerson(tx, { texter: ['Ja från Provdealer Två'], nu: NU }));

  await spara(studio, 1, { ...VALEN, bord: bord.id });
  const fore = await allt(pool);
  await assert.rejects(lagg(studio, 2), nekad);
  assert.deepEqual(await allt(pool), fore);
});

test('ett namn finns en gång i sin lista, och raden själv räknas inte', async (t) => {
  const { pool, studio } = await medScener(t);
  const bakgrund = await egenBakgrund(pool, studio, 2660, 'Salongen');
  const bord = await egetBord(pool, studio, 2670, 'Salongsbordet', false);
  const nytt = nyttId(2680);
  const prova = (slag: 'bakgrund' | 'bord', namn: string, id = nytt): Promise<void> => 
    transaktion(studio, (tx) => kravBiblioteksnamn(tx, { slag, id, namn, ursprung: URSPRUNG[slag], nu: NU }));
  for (const namn of ['Grön', 'Studio', 'Venedig', 'Egen färg', 'Salongen', 'salongen', 'VENEDIG']) {
    await assert.rejects(prova('bakgrund', namn), utanNamn('namnet_finns', 409), namn);
  }
  for (const namn of ['Grafit', 'Nattblå', 'Salongsbordet', 'SALONGSBORDET']) await assert.rejects(prova('bord', namn), utanNamn('namnet_finns', 409), namn);
  // Samma rad en gång till, ett namn i den andra listan, och ett som bara startinnehållets eller en framräknad rad har.
  await prova('bakgrund', 'Salongen', bakgrund);
  await prova('bord', 'Salongsbordet', bord.id);
  await prova('bakgrund', 'Grafit');
  await prova('bord', 'Venedig');
  await prova('bord', 'Bord 1');
  for (const namn of ['', ' Salong', 'Salong  två', 'Salong\u200b']) await assert.rejects(prova('bord', namn), utanNamn('ogiltigt', 422), JSON.stringify(namn));
  for (const id of ['', 'grafit']) await assert.rejects(prova('bord', 'Salong två', id), utanNamn('ogiltigt', 422), id);
});

test('lasBiblioteket ger bara utvecklarens egna rader, i namnens ordning och utan källa, licens och konto', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  assert.deepEqual(await lasBiblioteket(studio, baraPublikt), { bakgrunder: [], bord: [] });
  await startbordsfil(pool, studio, 2700);
  const [tio, nio] = [await egenBakgrund(pool, studio, 2710, 'Sal 10'), await egenBakgrund(pool, studio, 2720, 'Sal 9', null)];
  const [utanStor, utanTelefon] = [await egenBakgrund(pool, studio, 2730, 'Sal 11'), await egenBakgrund(pool, studio, 2740, 'Sal 12')];
  const [bord10, bord9] = [await egetBord(pool, studio, 2750, 'Eget 10', true), await egetBord(pool, studio, 2760, 'Eget 9', false)];
  const utanFil = await egetBord(pool, studio, 2770, 'Eget 11', true);
  for (const fil of ['2730-dator.webp', '2740-telefon.webp', '2770.glb']) await taBortFil(pool, `prov/${fil}`);

  // Hela svaret jämförs, så att en källa, en licens eller ett konto som följer med fäller provet.
  assert.deepEqual(await lasBiblioteket(studio, baraPublikt), {
    bakgrunder: [
      { id: nio, namn: 'Sal 9', visning: visningen(2720), saknarLicens: true }, { id: tio, namn: 'Sal 10', visning: visningen(2710), saknarLicens: false },
      { id: utanStor, namn: 'Sal 11', visning: null, saknarLicens: false }, { id: utanTelefon, namn: 'Sal 12', visning: null, saknarLicens: false },
    ],
    bord: [
      { bord: bord9, egenFil: false, fil: null }, { bord: bord10, egenFil: true, fil: '/public/prov/2750.glb' }, { bord: utanFil, egenFil: true, fil: null },
    ],
  });
  await assert.rejects(lasBiblioteket(webb, baraPublikt), { code: '42501' });
});

test('Lägg ut, studions val och spelarens läsning går i en databas där created_by inte finns än', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  const fil = await startbordsfil(pool, studio, 2800);
  const [bakgrund, bord] = [await egenBakgrund(pool, studio, 2810, 'Salongen'), await egetBord(pool, studio, 2820, 'Salongsbordet', false)];
  for (const tabell of ['backgrounds', 'table_designs']) await pool.query(`ALTER TABLE studio.${tabell} DROP COLUMN created_by`);
  await assert.rejects(lasBiblioteket(studio, baraPublikt), { code: '42703' });

  await utlagd(studio);
  await spara(studio, 1, { ...VALEN, bakgrund: 'farg-1a2b3c', bord: 'vinrod' });
  await utlagd(studio, 2);
  await spara(studio, 2, { ...VALEN, bakgrund, bord: bord.id });
  await utlagd(studio, 3);
  const sedda = await Promise.all([1, 2, 3].map(async (version) => (await lasPublikScen(webb, SCEN, version, baraPublikt))?.bord.id));
  assert.deepEqual(sedda, [bordMedFil('grafit', fil), bordMedFil('vinrod', fil), bordMedFil(bord.id, fil)]);
  assert.equal((await versionerna(pool))[1]?.background_id, bakgrundsId('farg-1a2b3c'));
  assert.ok((await lasStudioval(studio, baraPublikt)).bakgrunder.some(({ id }) => id === bakgrund));
});
