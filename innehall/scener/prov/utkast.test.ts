// Studions utkast som rollen studio: att skapa, spara, lista och lägga undan en scen. Två som sparar samtidigt provas i
// utkast-samtidigt.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, SakertFel, transaktion } from '@scout/grund-databas';
import { lasTilldelade } from '@scout/grund-publicering';
import { ID, NU } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import type { Scenpost, Scenutkast } from '../format.ts';
import { lasAllaScener, lasBolagsval, lasPublikScen, lasScenposter, sattScenlage, skapaUtkast, sparaUtkast } from '../lagring.ts';
import { adress, aterkalla, FILMDEALER, fixturdocka, laggIn, laggInFilm, medScener, nyScen, nyttId, raden, somFilm } from './hjalp.ts';

const { scen1, scen2 } = ID.scener;
const SCEN = '00000000-0000-4000-8000-0000000019ab';
const skapadAv = ID.konton.scout;
const VALEN: Scenutkast = { dealer: 'docka', bakgrund: 'gron', bord: 'grafit', sko: 'sko-svart', slask: 'slask-svart' };
const ANDRA: Scenutkast = { ...VALEN, bakgrund: 'farg-1a2b3c', bord: 'vinrod' };

type Ny = Parameters<typeof skapaUtkast>[1];
type Sparning = Parameters<typeof sparaUtkast>[1];
const skapa = (pool: Databaspool, ny: Partial<Ny> = {}) =>
  transaktion(pool, (tx) => skapaUtkast(tx, { sceneId: SCEN, namn: 'Provscen', utkast: VALEN, skapadAv, nu: NU, ...ny }));
const spara = (pool: Databaspool, val: Partial<Sparning> = {}) =>
  transaktion(pool, (tx) => sparaUtkast(tx, { sceneId: SCEN, namn: 'Provscen', utkast: VALEN, expectedRevision: 1, nu: NU, ...val }));
const lagg = (pool: Databaspool, sceneId: string, undanlagd: boolean) => transaktion(pool, (tx) => sattScenlage(tx, { sceneId, undanlagd }));
const scenen = (pool: Databaspool, id = SCEN) => raden(pool, 'studio.scenes', `id = '${id}'`);
const posten = async (pool: Databaspool, id: string): Promise<Scenpost> => {
  const [post, ...fler] = await lasScenposter(pool, [id]);
  assert.ok(post && fler.length === 0);
  return post;
};
/** Felet bär koden och inget av det som skickades. */
const nej = (kod: string, status: number, hemligt = 'Provscen') => (fel: unknown): boolean => {
  assert.ok(fel instanceof SakertFel, String(fel));
  assert.deepEqual([fel.kod, fel.status], [kod, status]);
  assert.ok(!`${fel.stack} ${JSON.stringify(fel)}`.includes(hemligt), 'namnet står i felet');
  return true;
};
/** Som raderingen lämnar scenen. */
const radera = (pool: Databaspool, id: string): Promise<unknown> =>
  pool.query("UPDATE studio.scenes SET label = 'Raderad scen', draft = '{}', status = 'retired', erased_at = now(), revision = revision + 1 WHERE id = $1", [id]);
const nyPerson = (pool: Databaspool, id: string, namn: string): Promise<void> =>
  laggIn(pool, 'studio.persons', { id, slug: `person-${id.slice(-4)}`, label: namn, created_by: skapadAv });
const personlage = (pool: Databaspool, id: string, lage: 'erasing' | 'erased'): Promise<unknown> => pool.query(
  lage === 'erasing' ? "UPDATE studio.persons SET status = 'erasing' WHERE id = $1"
    : "UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1",
  [id],
);

test('en ny scen sparas en gång, och ett id som finns ger det sparade', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = { id: SCEN, namn: 'Provscen', utkast: VALEN, revision: 1 };
  assert.deepEqual(await skapa(studio, { namn: '  Provscen ' }), { utfall: 'sparat', scen });
  const rad = await scenen(pool);
  assert.deepEqual([rad.label, rad.draft, rad.status, rad.created_by, rad.created_at], ['Provscen', VALEN, 'active', skapadAv, NU]);
  assert.deepEqual(await skapa(studio), { utfall: 'oforandrat', scen });
  for (const andrat of [{ namn: 'Ett annat' }, { utkast: ANDRA }]) assert.deepEqual(await skapa(studio, andrat), { utfall: 'krock', scen });
  assert.deepEqual(await scenen(pool), rad);
  await radera(pool, SCEN);
  await assert.rejects(skapa(studio), nej('saknas', 404));
});

test('fel revision ger krock med det sparade och rör inte raden, och samma sak igen ger oforandrat', async (t) => {
  const { pool, studio } = await medScener(t);
  await skapa(studio);
  const nytt = { id: SCEN, namn: 'Nytt namn', utkast: ANDRA, revision: 2 };
  assert.deepEqual(await spara(studio, { namn: nytt.namn, utkast: ANDRA }), { utfall: 'sparat', scen: nytt });
  const rad = await scenen(pool);
  assert.deepEqual([rad.label, rad.draft, rad.revision], [nytt.namn, ANDRA, 2]);

  for (const expectedRevision of [1, 3]) {
    assert.deepEqual(await spara(studio, { expectedRevision }), { utfall: 'krock', scen: nytt });
    // Bara ett av de fem valen, eller bara namnet, räcker för att det ska vara något annat.
    for (const val of Object.keys(ANDRA)) {
      assert.equal((await spara(studio, { namn: nytt.namn, utkast: { ...ANDRA, [val]: 'film' }, expectedRevision })).utfall, 'krock', val);
    }
    assert.equal((await spara(studio, { utkast: ANDRA, expectedRevision })).utfall, 'krock');
  }
  // Ett tappat svar: samma tryck en gång till bär den gamla revisionen.
  for (const expectedRevision of [1, 2]) {
    assert.deepEqual(await spara(studio, { namn: nytt.namn, utkast: ANDRA, expectedRevision }), { utfall: 'oforandrat', scen: nytt });
  }
  assert.deepEqual(await scenen(pool), rad);
});

test('en sparning av en utlagd scen ändrar bara utkastet: chefen och bolaget ser samma scen och namn, och läget blir andrad', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const laget = async () => (await posten(studio, scen1)).lage;
  const { aktor } = await provaktor({ som: () => webb }, 'aAdmin');
  // Nytt spel hos bolaget föreslår namnet ur lasTilldelade.
  const bolagets = async () => ({
    versioner: (await pool.query('SELECT * FROM studio.scene_versions ORDER BY scene_id, version')).rows,
    val: await lasBolagsval(webb, ID.bolag.a, adress), scen: await lasPublikScen(webb, scen1, 2, adress), chefens: await lasAllaScener(webb, adress),
    tilldelade: await transaktion(webb, (tx) => lasTilldelade(tx, aktor, ID.bolag.a), { lage: 'las' }),
  });
  const fore = await bolagets();
  assert.ok(fore.val.dealers.length === 1 && fore.scen);
  assert.deepEqual([fore.tilldelade[0]?.namn, fore.chefens.find(({ sceneId }) => sceneId === scen1)?.namn], ['scen-1', 'scen-1']);
  await pool.query('UPDATE studio.scenes SET draft = $2 WHERE id = $1', [scen1, { ...VALEN, utlagt: VALEN }]);
  assert.equal(await laget(), 'utlagd');

  // Bara namnet, sedan också valen, och sedan valen med det gamla namnet.
  const nytt = { sceneId: scen1, namn: 'Nytt namn' };
  const scen = { id: scen1, namn: nytt.namn, utkast: VALEN, revision: 2 };
  assert.deepEqual(await spara(studio, nytt), { utfall: 'sparat', scen });
  assert.deepEqual(await spara(studio, nytt), { utfall: 'oforandrat', scen });
  assert.deepEqual((await scenen(pool, scen1)).draft, { ...VALEN, utlagt: VALEN, namn: nytt.namn });
  assert.deepEqual([await laget(), await bolagets()], ['andrad', fore]);
  const val = { sceneId: scen1, namn: 'scen-1' };
  for (const [revision, ett] of [[2, nytt], [3, val]] as const) {
    assert.equal((await spara(studio, { ...ett, utkast: ANDRA, expectedRevision: revision })).utfall, 'sparat');
    assert.deepEqual((await scenen(pool, scen1)).draft, { ...ANDRA, utlagt: VALEN, ...(ett === nytt && { namn: nytt.namn }) });
    assert.deepEqual([await laget(), await bolagets()], ['andrad', fore]);
  }

  // Tillbaka till det som lades ut.
  assert.equal((await spara(studio, { ...val, expectedRevision: 4 })).utfall, 'sparat');
  assert.equal(await laget(), 'utlagd');
  // Scen 2 låstes utanför studion. Det första utkastet är en ändring.
  assert.equal((await posten(studio, scen2)).lage, 'utlagd');
  await spara(studio, { ...val, sceneId: scen2 });
  assert.equal((await posten(studio, scen2)).lage, 'andrad');
});

test('ett tomt eller för långt namn, ett trasigt utkast och en okänd scen nekas, och inget skrivs', async (t) => {
  const { pool, studio } = await medScener(t);
  await skapa(studio, { namn: 'å'.repeat(120) });
  const alla = async () => (await pool.query('SELECT * FROM studio.scenes ORDER BY id')).rows;
  const fore = await alla();
  const { slask: _, ...utanSlask } = VALEN;
  const trasiga: readonly unknown[] = [
    null, {}, utanSlask, { ...VALEN, utlagt: VALEN }, { ...VALEN, namn: 'Provscen' }, { ...VALEN, bord: '' }, { ...VALEN, bord: 'Provscen' }, { ...VALEN, sko: null },
    { ...VALEN, bakgrund: 'a'.repeat(81) }, { ...VALEN, dealer: 'stillbild' }, { ...VALEN, dealer: FILMDEALER.replace('8000', 'A000') }, { ...VALEN, dealer: ['docka'] },
  ];
  const fel = [
    ...['', ' ', 'å'.repeat(121), 'Prov\u200bscen', 'Prov\0scen'].map((namn) => ({ namn })), ...trasiga.map((utkast) => ({ utkast: utkast as Scenutkast })),
  ];
  for (const ett of fel) {
    await assert.rejects(skapa(studio, { sceneId: nyttId(1901), ...ett }), nej('ogiltigt', 422), JSON.stringify(ett));
    await assert.rejects(spara(studio, ett), nej('ogiltigt', 422), JSON.stringify(ett));
  }
  for (const sceneId of ['', 'x', SCEN.toUpperCase()]) await assert.rejects(skapa(studio, { sceneId }), nej('ogiltigt', 422), sceneId);
  for (const sceneId of ['', 'x', nyttId(1901)]) {
    await assert.rejects(spara(studio, { sceneId }), nej('saknas', 404), sceneId);
    await assert.rejects(lagg(studio, sceneId, true), nej('saknas', 404), sceneId);
  }
  assert.deepEqual(await alla(), fore);
});

test('bara en filmdealer som går att välja sparas: inte en okänd, en docka, en pensionerad eller en vars person raderas', async (t) => {
  const { pool, studio } = await medScener(t);
  const person = nyttId(1910);
  await nyPerson(pool, person, 'Provperson A');
  const [fri, knuten, pensionerad] = [nyttId(1911), nyttId(1912), nyttId(1913)];
  for (const [id, andrat] of [[fri, {}], [knuten, { person_id: person }], [pensionerad, { status: 'retired' }]] as const) {
    await laggIn(pool, 'studio.dealers', { id, kind: 'film', slug: `filmdealer-${id.slice(-4)}`, label: `Filmdealer ${id.slice(-4)}`, ...andrat });
  }
  await skapa(studio);
  const med = (dealer: string): Scenutkast => ({ ...VALEN, dealer });
  assert.equal((await spara(studio, { utkast: med(fri) })).utfall, 'sparat');
  assert.equal((await spara(studio, { utkast: med(knuten), expectedRevision: 2 })).utfall, 'sparat');
  assert.equal((await spara(studio, { utkast: med('film'), expectedRevision: 3 })).utfall, 'sparat');

  const fore = await scenen(pool);
  const nekas = async (dealer: string, vad: string): Promise<void> => {
    await assert.rejects(spara(studio, { utkast: med(dealer), expectedRevision: 4 }), nej('ogiltigt', 422), vad);
    await assert.rejects(skapa(studio, { sceneId: nyttId(1902), utkast: med(dealer) }), nej('ogiltigt', 422), vad);
  };
  await nekas(nyttId(1919), 'okänd');
  await nekas(await fixturdocka(pool, 1), 'docka');
  await nekas(pensionerad, 'pensionerad');
  for (const lage of ['erasing', 'erased'] as const) {
    await personlage(pool, person, lage);
    await nekas(knuten, lage);
  }
  assert.deepEqual(await scenen(pool), fore);
  assert.deepEqual(await lasScenposter(studio, [nyttId(1902)]), []);
});

test('en scen får inte heta som en person i listan, men som en som är raderad', async (t) => {
  const { pool, studio } = await medScener(t);
  const person = nyttId(1920);
  await nyPerson(pool, person, 'Provperson Å');
  await skapa(studio);
  const fore = await scenen(pool);
  const nekas = async (): Promise<void> => {
    for (const namn of ['Provperson Å', ' provperson   å ', 'PROVPERSON A\u030a']) {
      await assert.rejects(spara(studio, { namn }), nej('personens_namn', 409, namn), namn);
      await assert.rejects(skapa(studio, { sceneId: nyttId(1903), namn }), nej('personens_namn', 409, namn), namn);
    }
  };
  await nekas();
  await personlage(pool, person, 'erasing');
  await nekas();
  assert.deepEqual(await scenen(pool), fore);
  assert.equal((await spara(studio, { namn: 'Provperson Å vid bordet' })).utfall, 'sparat');
  await personlage(pool, person, 'erased');
  assert.equal((await spara(studio, { namn: 'Provperson Å', expectedRevision: 2 })).utfall, 'sparat');
});

test('listan har den senast sparade först, med undanlagda och utan raderade, och säger vad den låsta versionen visar', async (t) => {
  const { pool, studio } = await medScener(t);
  await laggInFilm(pool, 1);
  const [film, raderad] = [nyttId(1931), nyttId(1932)];
  await nyScen(pool, film, 'Filmscen', somFilm(1));
  await skapa(studio);
  await skapa(studio, { sceneId: raderad });
  await radera(pool, raderad);
  const tid = (sekund: number): Date => new Date(NU.getTime() + sekund * 1_000);
  for (const [id, sekund] of [[SCEN, 3], [film, 2], [scen1, 1], [scen2, 0]] as const) {
    await pool.query('UPDATE studio.scenes SET saved_at = $2 WHERE id = $1', [id, tid(sekund)]);
  }
  await lagg(studio, scen2, true);

  const docka = { slag: 'docka', dealer: null, bord: 'Bord 1', bakgrund: 'Bakgrund 2', bild: 'prov/scen-1.webp' } as const;
  const bas = { utkast: null, revision: 1, undanlagd: false };
  const egen: Scenpost = { ...bas, id: SCEN, namn: 'Provscen', utkast: VALEN, lage: 'utkast', sparad: tid(3), last: null };
  const facit: readonly Scenpost[] = [
    egen,
    // Filmscenen har en låst version, men inget bolag har den.
    { ...bas, id: film, namn: 'Filmscen', lage: 'utkast', sparad: tid(2), last: { slag: 'film', dealer: FILMDEALER, bord: 'Bord 1', bakgrund: 'Bakgrund 1', bild: 'prov/scen-1.webp' } },
    { ...bas, id: scen1, namn: 'scen-1', lage: 'utlagd', sparad: tid(1), last: docka },
    { ...bas, id: scen2, namn: 'scen-2', lage: 'utlagd', undanlagd: true, sparad: tid(0), last: { ...docka, bild: 'prov/scen-2.webp' } },
  ];
  assert.deepEqual(await lasScenposter(studio), facit);
  assert.deepEqual(await lasScenposter(studio, [raderad, SCEN]), [egen]);
  assert.deepEqual(await lasScenposter(studio, []), []);
  // Det sista bolaget blev av med scen 2. Ett utkast med fel form räknas som inget.
  await aterkalla(pool, ID.bolag.b, scen2);
  await pool.query(`UPDATE studio.scenes SET draft = '{"dealer": "docka"}' WHERE id = $1`, [scen2]);
  assert.deepEqual(await posten(studio, scen2), { ...facit[3], lage: 'utkast' });
});

test('bara en sparning flyttar scenen överst: inte samma innehåll igen, en krock eller Lägg undan', async (t) => {
  const { pool, studio } = await medScener(t);
  const [forst, sist] = [nyttId(1941), nyttId(1942)];
  // Skapade och sparade i samma transaktion har de samma tid, och då avgör id:t. Den sista skrivs först.
  const tiden = await transaktion(studio, async (tx) => {
    for (const sceneId of [sist, forst]) await skapaUtkast(tx, { sceneId, namn: 'Provscen', utkast: VALEN, skapadAv, nu: NU });
    return (await tx.query<{ nu: Date }>('SELECT now() AS nu')).rows[0]!.nu;
  });
  const listan = async () => (await lasScenposter(studio, [forst, sist])).map(({ id, sparad }) => [id, sparad]);
  assert.deepEqual(await listan(), [[forst, tiden], [sist, tiden]]);

  // Långt tillbaka, så att en tid som flyttas alltid syns.
  const gammal = new Date('2020-01-01T12:00:00Z');
  await pool.query('UPDATE studio.scenes SET saved_at = $2 WHERE id = ANY ($1)', [[forst, sist], gammal]);
  const orort = [[forst, gammal], [sist, gammal]];
  const sparSist = (val: Partial<Sparning>) => spara(studio, { sceneId: sist, ...val });
  assert.equal((await skapa(studio, { sceneId: sist })).utfall, 'oforandrat');
  assert.equal((await skapa(studio, { sceneId: sist, utkast: ANDRA })).utfall, 'krock');
  assert.equal((await sparSist({})).utfall, 'oforandrat');
  assert.equal((await sparSist({ utkast: ANDRA, expectedRevision: 2 })).utfall, 'krock');
  for (const undanlagd of [true, false]) assert.equal(await lagg(studio, sist, undanlagd), 'sparat');
  assert.deepEqual(await listan(), orort);

  assert.equal((await sparSist({ utkast: ANDRA })).utfall, 'sparat');
  const [overst, under] = await listan();
  assert.deepEqual([overst?.[0], under], [sist, orort[0]]);
  assert.ok((overst?.[1] as Date) >= tiden, 'sparningen har databasens tid');
});

test('en undanlagd scen går inte att välja för bolaget förrän den tas tillbaka, och webben kommer inte åt något av det', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const antalVal = async () => (await lasBolagsval(webb, ID.bolag.a, adress)).dealers.length;
  const fore = await scenen(pool, scen1);
  assert.deepEqual([await lagg(studio, scen1, false), await lagg(studio, scen1, true), await lagg(studio, scen1, true)], ['oforandrat', 'sparat', 'oforandrat']);
  assert.equal(await antalVal(), 0);
  assert.ok(await lasPublikScen(webb, scen1, 2, adress), 'ett spel som visar scenen fortsätter');
  assert.deepEqual(await scenen(pool, scen1), { ...fore, status: 'retired' });
  assert.equal(await lagg(studio, scen1, false), 'sparat');
  assert.equal(await antalVal(), 1);
  assert.deepEqual(await scenen(pool, scen1), fore);

  await assert.rejects(lasScenposter(webb), { code: '42501' });
  for (const nekad of [skapa(webb), spara(webb, { sceneId: scen1 }), lagg(webb, scen1, true)]) await assert.rejects(nekad, nej('otillganglig', 503));
  assert.deepEqual(await scenen(pool, scen1), fore);
  await radera(pool, scen1);
  await assert.rejects(lagg(studio, scen1, false), nej('saknas', 404));
  await assert.rejects(spara(studio, { sceneId: scen1, expectedRevision: 2 }), nej('saknas', 404));
});
