// En persons namn står i bibliotekets rader när personen raderas: raderna sparades innan personen fanns. Efter hela raderingen står
// namnet varken i radens namn, källan eller licensen, och inte på bordsraden som Lägg ut räknade fram. Grannens rader och rader
// utan namnet är orörda, och spärrarna nekar varje annan ändring. Sparas en rad medan personen raderas väntar raderingen in den.
// Riktig PostgreSQL, genom dörrarna. Kräver databasfil 074.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, type Rad, SakertFel, transaktion } from '@scout/grund-databas';
import { sattLicens, sparaEgenBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { sparaBord, sparaEgetBord } from '@scout/innehall-bord/lagring';
import { MATT } from '@scout/innehall-bord/matt';
import { borjaRadera, korRadering, raderingsfoljd, skapaPerson } from '@scout/innehall-personer/lagring';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { kravUtanPerson, lasBiblioteket, lasPublikScen, sparaScenversion } from '../lagring.ts';
import { bordMedFil, sparaVal } from '../rader.ts';
import { laggInUtkast, SCEN, sparaUtkastet as spara, utlagd, VALEN, versionerna } from './hjalp-utlagt.ts';
import { baraPublikt, laggIn, nyFil, nyttId } from './hjalp.ts';
import { iKo, osparad, utfor } from './samtidigt.ts';

const kontoId = ID.konton.scout;
const [A, B] = [{ personId: nyttId(3001), namn: 'Provperson A' }, { personId: nyttId(3002), namn: 'Provperson B' }];
/** A:s dealer heter längre än personen. */
const DEALER = { id: nyttId(3003), namn: 'Provperson A i studion' };
const VISNING = { slag: 'rum', horisont: -5, ljusstyrka: 0.5, oskarpa: 4, ljus: null, vridning: 90, speglad: true } as const;
const FARGERNA = { form: MATT.form, filt: '#123456', tryck: '#abcdef', tra: '#654321' };
const FAST = { code: '23514', constraint: 'append_only' };
const SLUTLIG = { code: '23514', constraint: 'background_licence_is_final' };
/** A har en dealer till, med prickar i namnet. I bibliotekets texter står det med lösa accenttecken (NFD), som ur en inklistrad text. */
const PRICKAR = { id: nyttId(3004), namn: 'Åsa Östprov', losa: 'A\u030asa O\u0308stprov' };
/** A:s hela namn, också i genitiv, men inte som början på ett längre ord. Och dealern med prickar, hur tecknen än är skrivna. */
const NAMNET = /provperson\W+as?(?![a-zåäö])|(?:å|a\u030a)sa\W+(?:ö|o\u0308)stprov/i;

type Texter = { label: string; source: string; licence: string | null };
type Rader = Record<string, Rad>;

/** En egen bakgrund med en bild för dator och en för telefon, sparad av studion. */
async function egenBakgrund(admin: Databaspool, studio: Databaspool, nr: number, { label, source, licence }: Texter): Promise<string> {
  const [id, bild, telefonbild] = [nyttId(nr), nyttId(nr + 1), nyttId(nr + 2)];
  await nyFil(admin, bild, 'bakgrunder', `prov/${nr}-dator.webp`, 'public');
  await nyFil(admin, telefonbild, 'bakgrunder', `prov/${nr}-telefon.webp`, 'public');
  const ny = { id, namn: label, visning: VISNING, ursprung: { kalla: source, licens: licence }, filer: { bild, telefonbild }, skapadAv: kontoId };
  assert.equal(await transaktion(studio, (tx) => sparaEgenBakgrund(tx, ny)), 'ny');
  return id;
}
/** Ett eget bord utan egen 3D-fil, sparat av studion. */
async function egetBord(studio: Databaspool, nr: number, namn: string): Promise<string> {
  await transaktion(studio, (tx) => sparaEgetBord(tx, { id: nyttId(nr), namn, ...FARGERNA }, { fil: null, skapadAv: kontoId }));
  return nyttId(nr);
}
/** Varje bakgrund och varje bord, hela raden. */
const lasRader = async (admin: Databaspool): Promise<Rader> => Object.fromEntries((await admin.query<{ rad: string; varde: Rad }>(
  `SELECT 'bakgrund ' || b.id AS rad, to_jsonb(b) AS varde FROM studio.backgrounds b
   UNION ALL SELECT 'bord ' || t.id, to_jsonb(t) FROM studio.table_designs t`)).rows.map(({ rad, varde }) => [rad, varde]));
const satt = (admin: Databaspool, tabell: 'backgrounds' | 'table_designs', id: string, varden: Rad): Promise<unknown> =>
  admin.query(`UPDATE studio.${tabell} SET ${Object.keys(varden).map((kolumn, nr) => `${kolumn} = $${nr + 2}`).join(', ')} WHERE id = $1`, [id, ...Object.values(varden)]);

test('en hel radering tar personens namn ur bibliotekets rader, och bara det', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInFixtur(admin);
  const [webb, studio, arbetare] = [som('webb'), som('studio'), som('dealerworker')];
  await laggInUtkast(admin, studio);
  // Startinnehållets bord har en gemensam 3D-fil, så att ett eget bord utan fil får en framräknad rad vid Lägg ut.
  const fil = nyttId(3300);
  await nyFil(admin, fil, 'bord', 'prov/3300.glb', 'public');
  await transaktion(studio, async (tx) => {
    for (const bord of BORDEN) await sparaBord(tx, { ...bord, id: bordMedFil(bord.id, fil) }, { fil });
  });

  // Namnet bland andra ord i alla tre texterna.
  const rum = await egenBakgrund(admin, studio, 3100, { label: `Rummet hos ${A.namn}`, source: `Foto: ${A.namn}, 2026`, licence: `Ja från ${A.namn} i mejl` });
  // Hela texten är namnet: som det står, i versaler och i genitiv.
  const helt = await egenBakgrund(admin, studio, 3110, { label: A.namn, source: A.namn.toUpperCase(), licence: `${A.namn}s` });
  // Bara källan bär ett namn, och det är dealerns. Licensen saknas.
  const dealerns = await egenBakgrund(admin, studio, 3120, { label: 'Salongen', source: `Filmad med ${DEALER.namn}`, licence: null });
  const grannens = await egenBakgrund(admin, studio, 3130, { label: `Rummet hos ${B.namn}`, source: `Foto: ${B.namn}, 2026`, licence: `Ja från ${B.namn} i mejl` });
  await egenBakgrund(admin, studio, 3140, { label: 'Verandan', source: 'Fotad i provet', licence: 'Egen provbild' });
  // Lösa accenttecken i källan, och i versaler och genitiv i licensen. Dörren sparar texten som den kom.
  const losa = await egenBakgrund(admin, studio, 3160, { label: 'Hallen', source: `Foto: ${PRICKAR.losa}, 2026`, licence: `Ja från ${PRICKAR.losa.toUpperCase()}S ombud` });
  // Ett annat ord emellan, ett längre ord och fel ordning är inte namnet.
  await egenBakgrund(admin, studio, 3150, { label: 'Provperson och A', source: 'Provperson Anna', licence: 'A Provperson' });
  const [bordA, bordB] = [await egetBord(studio, 3200, `${A.namn}s bord`), await egetBord(studio, 3210, `${B.namn}s bord`)];
  await egetBord(studio, 3220, 'Salongsbordet');

  // Lägg ut med grannens bord och sedan med A:s bord och bakgrund: varje bord får en framräknad rad, utan created_by.
  await spara(studio, 1, { ...VALEN, bord: bordB });
  await utlagd(studio, 2);
  await spara(studio, 2, { ...VALEN, bakgrund: rum, bord: bordA });
  await utlagd(studio, 3);
  const [raknatA, raknatB] = [bordMedFil(bordA, fil), bordMedFil(bordB, fil)];
  assert.deepEqual((await versionerna(admin)).map((version) => [version['background_id'], version['table_design_id']]).at(-1), [rum, raknatA]);
  const visad = await lasPublikScen(webb, SCEN, 2, baraPublikt);
  assert.deepEqual(visad?.bord, { id: raknatA, namn: `${A.namn}s bord`, ...FARGERNA });

  for (const { personId, namn } of [A, B]) await transaktion(studio, (tx) => skapaPerson(tx, { id: personId, namn, kontoId, nu: NU }));
  await laggIn(admin, 'studio.dealers', { id: DEALER.id, kind: 'film', slug: 'filmdealer-a', label: DEALER.namn, person_id: A.personId, status: 'ready' });
  await laggIn(admin, 'studio.dealers', { id: PRICKAR.id, kind: 'film', slug: 'filmdealer-a2', label: PRICKAR.namn, person_id: A.personId, status: 'ready' });

  const fore = await lasRader(admin);
  assert.deepEqual([fore[`bord ${raknatA}`]?.['label'], fore[`bord ${raknatA}`]?.['created_by']], [`${A.namn}s bord`, null]);
  const tvattat: Record<string, Partial<Texter>> = {
    [`bakgrund ${rum}`]: { label: 'Raderad bakgrund', source: 'Foto: , 2026', licence: 'Ja från i mejl' },
    [`bakgrund ${helt}`]: { label: 'Raderad bakgrund', source: 'Raderad källa', licence: 'Raderad licens' },
    [`bakgrund ${dealerns}`]: { source: 'Filmad med' },
    [`bakgrund ${losa}`]: { source: 'Foto: , 2026', licence: 'Ja från ombud' },
    [`bord ${bordA}`]: { label: 'Raderat bord' },
    [`bord ${raknatA}`]: { label: 'Raderat bord' },
  };
  const bararNamnet = (rader: Rader): string[] => Object.keys(rader).filter((rad) => NAMNET.test(JSON.stringify(rader[rad]))).sort();
  assert.deepEqual(bararNamnet(fore), Object.keys(tvattat).sort());

  /** Varje annan ändring av samma kolumner nekas, också just tvätten av en person som inte raderas. Ingen rad ändras. */
  const nekas = async (skede: string): Promise<void> => {
    const innan = await lasRader(admin);
    // En del av tvätten är en ändring så länge raden bär namnet. Efteråt ändrar den ingenting.
    const halva = innan[`bakgrund ${rum}`]?.['label'] === 'Raderad bakgrund' ? [] : [{ label: 'Raderad bakgrund' }, { source: 'Foto: , 2026' }];
    const delvis = [{ label: 'Nytt namn' }, { source: 'Ny källa' }, { label: `Hos ${A.namn}`, source: 'Foto:' }, ...halva];
    for (const varden of delvis) await assert.rejects(satt(admin, 'backgrounds', rum, varden), FAST, `${skede}: ${JSON.stringify(varden)}`);
    for (const licence of ['Ny licens', 'Raderad licens', null]) await assert.rejects(satt(admin, 'backgrounds', rum, { licence }), SLUTLIG, `${skede}: licensen ${String(licence)}`);
    for (const id of [bordA, raknatA, bordB, raknatB]) {
      for (const label of ['Nytt namn', 'Raderat  bord']) await assert.rejects(satt(admin, 'table_designs', id, { label }), FAST, `${skede}: ${id} ${label}`);
    }
    // Grannen raderas inte, så inte ens tvätten av grannens namn går.
    await assert.rejects(satt(admin, 'backgrounds', grannens, { label: 'Raderad bakgrund', source: 'Foto: , 2026', licence: 'Ja från i mejl' }), FAST, skede);
    for (const id of [bordB, raknatB]) await assert.rejects(satt(admin, 'table_designs', id, { label: 'Raderat bord' }), FAST, `${skede}: ${id}`);
    await assert.rejects(admin.query('DELETE FROM studio.backgrounds WHERE id = $1', [rum]), FAST, skede);
    await assert.rejects(admin.query('DELETE FROM studio.table_designs WHERE id = $1', [raknatA]), FAST, skede);
    assert.deepEqual(await lasRader(admin), innan, skede);
  };
  await nekas('före raderingen');
  // Ingen raderas än, så tvätten själv nekas också.
  await assert.rejects(satt(admin, 'backgrounds', rum, tvattat[`bakgrund ${rum}`]!), FAST);
  await assert.rejects(satt(admin, 'table_designs', bordA, { label: 'Raderat bord' }), FAST);

  const { kvitto } = await raderingsfoljd(studio, A.personId);
  const { jobbId } = await transaktion(studio, (tx) => borjaRadera(tx, { ...A, kvitto, kontoId, nu: NU }));
  await nekas('medan personen raderas');
  // En ny text med personens eller dealerns namn nekas av dörren ända tills raderingen är sparad.
  for (const namn of [A.namn, DEALER.namn]) {
    await assert.rejects(transaktion(studio, (tx) => kravUtanPerson(tx, { texter: [`Ja från ${namn}`], nu: NU })), (fel) => fel instanceof SakertFel && fel.kod === 'personens_namn');
  }
  // Så som kön lämnar jobbet till dealerworkern.
  await admin.query(
    "UPDATE studio.jobs SET status = 'running', started_at = now(), heartbeat_at = now(), worker_id = 'arbetare-1', attempts = 1 WHERE id = $1", [jobbId]);
  assert.equal((await transaktion(arbetare, (tx) => korRadering(tx, { personId: A.personId, jobbId }))).klar, true);

  const efter = await lasRader(admin);
  assert.deepEqual(efter, Object.fromEntries(Object.entries(fore).map(([rad, varde]) => [rad, { ...varde, ...tvattat[rad] }])));
  assert.deepEqual(bararNamnet(efter), []);
  assert.deepEqual((await admin.query('SELECT id, status, label FROM studio.persons WHERE id = ANY ($1::uuid[]) ORDER BY id', [[A.personId, B.personId]])).rows, [
    { id: A.personId, status: 'erased', label: 'Raderad person' }, { id: B.personId, status: 'active', label: B.namn },
  ]);
  assert.ok(!NAMNET.test(JSON.stringify(await lasBiblioteket(studio, baraPublikt))));
  // De neutrala namnen är inga personers: en ny rad får bära orden.
  await transaktion(studio, (tx) => kravUtanPerson(tx, { texter: ['Raderad person', 'Raderad dealer'], nu: NU }));
  // Den låsta versionen pekar på samma rader, och spelaren ser det tvättade namnet.
  assert.deepEqual(await lasPublikScen(webb, SCEN, 2, baraPublikt), { ...visad, bord: { ...visad!.bord, namn: 'Raderat bord' } });
  await nekas('efter raderingen');

  // Raderingen en gång till ändrar ingenting, och är fortfarande klar.
  assert.equal((await transaktion(arbetare, (tx) => korRadering(tx, { personId: A.personId, jobbId }))).klar, true);
  assert.deepEqual(await lasRader(admin), efter);

  // Biblioteket går att använda som förut: Lägg ut känner igen den framräknade raden, och licensen som saknades fylls i en gång.
  const igen = await utlagd(studio, 3);
  assert.deepEqual([igen.utfall, igen.version], ['oforandrad', 2]);
  assert.equal(await transaktion(studio, (tx) => sattLicens(tx, { id: dealerns, licens: 'Egen provbild' })), 'sparat');
  assert.deepEqual(await lasRader(admin), { ...efter, [`bakgrund ${dealerns}`]: { ...efter[`bakgrund ${dealerns}`], licence: 'Egen provbild' } });
});

test('en rad som Lägg ut räknar fram och en licens som fylls i medan personen raderas bär inte namnet efteråt, vem som än hinner först', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInFixtur(admin);
  const [studio, arbetare] = [som('studio', { max: 4 }), som('dealerworker')];
  await laggInUtkast(admin, studio);
  const fil = nyttId(3300);
  await nyFil(admin, fil, 'bord', 'prov/3300.glb', 'public');
  await transaktion(studio, async (tx) => {
    for (const bord of BORDEN) await sparaBord(tx, { ...bord, id: bordMedFil(bord.id, fil) }, { fil });
  });
  // Raderna sparades innan personerna fanns: ett eget bord var, och en bakgrund som saknar licens.
  const utanLicens = await egenBakgrund(admin, studio, 3100, { label: 'Salongen', source: 'Fotad i provet', licence: null });
  const [bordA, bordB] = [await egetBord(studio, 3200, `${A.namn}s bord`), await egetBord(studio, 3210, `${B.namn}s bord`)];
  await spara(studio, 1, { ...VALEN, bord: bordA });
  const borja = async ({ personId, namn }: typeof A): Promise<string> => {
    await transaktion(studio, (tx) => skapaPerson(tx, { id: personId, namn, kontoId, nu: NU }));
    const { kvitto } = await raderingsfoljd(studio, personId);
    const { jobbId } = await transaktion(studio, (tx) => borjaRadera(tx, { personId, namn, kvitto, kontoId, nu: NU }));
    await admin.query(
      "UPDATE studio.jobs SET status = 'running', started_at = now(), heartbeat_at = now(), worker_id = 'arbetare-1', attempts = 1 WHERE id = $1", [jobbId]);
    return jobbId;
  };
  const bararNamn = async (): Promise<string[]> => Object.entries(await lasRader(admin)).filter(([, rad]) => /provperson/i.test(JSON.stringify(rad))).map(([rad]) => rad).sort();

  // Studion först. Lägg ut har räknat fram bordets rad och licensen är ifylld, men inget är sparat. Personen läggs till och raderas
  // under tiden, så ingen av dem kunde neka namnet.
  const licens = `Ja från ${A.namn} i mejl`;
  const utfallen: string[] = [];
  const laggUt = await osparad(studio, async (tx) => {
    utfallen.push((await sparaScenversion(tx, { sceneId: SCEN, expectedRevision: 2, skapadAv: kontoId, nu: NU })).utfall);
  });
  assert.deepEqual(utfallen, ['ny']);
  const licensen = await osparad(studio, async (tx) => {
    await kravUtanPerson(tx, { texter: [licens], nu: NU });
    await sattLicens(tx, { id: utanLicens, licens });
  });
  const jobbA = await borja(A);
  const raderingen = utfor(arbetare, (tx) => korRadering(tx, { personId: A.personId, jobbId: jobbA }));
  // Raderingen ser ingen av de två raderna än. Den väntar på tabellerna tills båda är sparade.
  await Promise.race([iKo(admin, 1), raderingen]);
  laggUt.slapp();
  await laggUt.klar;
  await Promise.race([iKo(admin, 1), raderingen]);
  licensen.slapp();
  await licensen.klar;
  assert.equal((await raderingen).klar, true);
  const efterA = await lasRader(admin);
  assert.deepEqual([efterA[`bord ${bordA}`]?.['label'], efterA[`bord ${bordMedFil(bordA, fil)}`]?.['label'], efterA[`bakgrund ${utanLicens}`]?.['licence']],
    ['Raderat bord', 'Raderat bord', 'Ja från i mejl']);
  assert.deepEqual(await bararNamn(), [`bord ${bordB}`]);

  // Raderingen först. Den som räknar fram bordets rad har läst namnet, väntar på tabellen och får sedan nej: kopian sparas inte.
  const jobbB = await borja(B);
  const tomning = await osparad(arbetare, (tx) => korRadering(tx, { personId: B.personId, jobbId: jobbB }));
  const kopian = utfor(studio, (tx) => sparaVal(tx, { ...VALEN, bord: bordB }, fil));
  const utfall = kopian.then(() => 'sparad', (fel: unknown) => (fel instanceof SakertFel ? fel.kod : fel));
  await Promise.race([iKo(admin, 1), utfall]);
  tomning.slapp();
  await tomning.klar;
  assert.equal(await utfall, 'inaktuell');
  assert.deepEqual(await bararNamn(), []);
  // Nästa försök läser det tvättade namnet, och Lägg ut går igenom.
  await spara(studio, 2, { ...VALEN, bord: bordB });
  await utlagd(studio, 3);
  assert.equal((await lasRader(admin))[`bord ${bordMedFil(bordB, fil)}`]?.['label'], 'Raderat bord');
  assert.deepEqual(await bararNamn(), []);
});
