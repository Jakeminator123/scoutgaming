// Rundorna vid bordet, och det som räknas ur dem: node verktyg/prov.ts prov/klick/startat/sidan/spelarens-rundor.test.ts
// En annans runda, en hel hand, historiken och bolagets rapport. Fallen bygger på varandra: historiken och rapporten läser händerna
// som är spelade ovan. Lobbyn, registreringen och resten av bordet står i spelaren.test.ts, som startar sitt eget. Filens namn kommer
// direkt efter dess i bokstavsordning, så att de hamnar i var sitt jobb i CI. Lösenorden finns bara i minnet, och inget fel får visa dem.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { before, test } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import type { Locator, Page } from 'playwright-core';
import { nyMedspelare } from '../../medspelaren.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { adressFor } from '../../startprogram/matris.ts';
import { laggUtSpelen, PROVSPEL } from '../../startprogram/spelen.ts';
import type { OppenSida } from '../../webblasare.ts';
import { BORDSSIDAN, enRad, extra, fyllOchSkicka, kaknamn, riktiga, startaProvet } from './allt.ts';
import { laggSko, matRutorna, noteraNar, sedda, syns } from './bordet.ts';
import {
  bokfort, enter, fokus, harLamnat, iMer, knappen, matKonsolen, noteraUtfall, peka, raden, rundansSlut, rutan, sammaPunkt, styrNatet, upptagna, utanNat,
  utfallen,
} from './handen.ts';
import { brister } from './lobbyn.ts';
import { provaRapporten } from './rapporten.ts';
import { STARTKREDIT } from './registreringen.ts';
import { provaHistoriken, provaProfilen } from './spelaren.ts';
import { bordetFor } from './spelet.ts';

/** Egna portar, så att de andra filerna som startar allt kan köra samtidigt. Fem arbetskopior får plats. */
const PORTAR = [4590, 4595, 4600, 4605, 4610];
const { igang, adress, scout, pool, skicka, iChrome, framme } = await startaProvet({ port: PORTAR });
before(() => laggUtSpelen(igang));

const [KVALLSBORDET] = PROVSPEL;
const BORDSVAG = adressFor(BORDSSIDAN);
/** Lösenordet till de nya spelarna. Det finns bara i minnet, som de andra. */
const nyttLosenord = randomBytes(18).toString('base64url');
/** Ett nytt konto. Vad rutten svarar och sparar prövas i spelaren.test.ts. */
const registrera = async (namn: string, losenord: string, sok = ''): Promise<{ status: number }> => {
  const svaret = await skicka(`/api/konto/registrera${sok}`, { namn, losenord });
  await svaret.body?.cancel();
  return svaret;
};

/**
 * Den tidigaste tiden för rundans kort nr i en plan med antal kort, som kontraktet säger: planens längd delas som rörelsernas
 * tider. 0 är vändningen, som kommer före dealerns extrakort. Skriven en gång till här, med talen ur kontrakt/tider.ts.
 */
const korttid = ({ startAt, endAt }: { startAt: number; endAt: number }, nr: number, antal: number): number =>
  startAt + Math.ceil(((4_700 + nr * 2_500) * (endAt - startAt)) / (4_700 + antal * 2_500));
/** Chromes klocka och Nodes är samma dators, men läses var för sig. Mellan två kort går det omkring hundra gånger så lång tid. */
const KLOCKORNA = 15;

test('en runda som en annan spelare spelar: varje kort och summa på sin tid, också för den som öppnar sidan mitt i given', async (t) => {
  const medspelaren = await nyMedspelare(`${adress}${BORDSVAG}`);
  assert.equal(medspelaren.bordId, await bordetFor(pool, PROVBOLAG.slug, KVALLSBORDET.adress));
  /** Ett eget fönster med en inloggad spelare. Inloggningen leder tillbaka till sidan. */
  const askadare = async (vag: string): Promise<OppenSida> => {
    const oppen = await iChrome(t);
    await noteraNar(oppen.sida);
    await oppen.sida.goto(`${adress}/logga-in?${new URLSearchParams({ till: vag })}`);
    await fyllOchSkicka(oppen.sida, extra('spelare'), scout.losenord);
    await framme(oppen.sida, vag);
    return oppen;
  };
  const [forsta, andra] = [await askadare(BORDSVAG), await askadare(`/${PROVBOLAG.slug}`)];
  await forsta.sida.getByRole('status').getByText('Tryck på en ruta').waitFor();

  await medspelaren.taPlats();
  await medspelaren.satsa();
  await forsta.sida.getByText(/^50,00\skr$/).filter({ visible: true }).first().waitFor();
  // Medspelaren får 17. Dealern har 7 och 9 och drar 2: 18.
  await laggSko(pool, medspelaren.bordId, ['10♠', '7♣', '7♦', '9♥', '2♣']);
  const given = await medspelaren.redo();
  const [ett, tva, tre, fyra] = [1, 2, 3, 4].map((nr) => korttid(given.plan!, nr, 4)) as [number, number, number, number];
  /** Allt som får stå på sidan under rundan, och den tidigaste tiden för det. */
  const tidigast: Record<string, number> = {
    'handen: kort Spader 10': ett, 'handen: summa 10': ett, 'dealern: kort Klöver 7': tva, 'dealern: summa 7': tva,
    'handen: kort Ruter 7': tre, 'handen: summa 17': tre, 'dealern: kort Vänt kort': fyra,
  };
  assert.equal(fyra, given.plan!.endAt);

  await forsta.sida.locator('[data-dealer] [data-kort]').first().waitFor();
  await andra.sida.goto(`${adress}${BORDSVAG}`);
  const vidTuren = { handen: ['17', 'Ruter 7', 'Spader 10'], dealern: ['7', 'Klöver 7', 'Vänt kort'] };
  for (const { sida } of [forsta, andra]) {
    await sida.locator('[data-dealer] [data-kort]').nth(1).waitFor();
    assert.deepEqual(await syns(sida), vidTuren);
  }
  for (const [bredd, rader] of [[320, [4, 3]], [390, [7]], [860, [7]], [1280, null]] as const) {
    await andra.sida.setViewportSize({ width: bredd, height: 844 });
    const matt = await matRutorna(andra.sida);
    assert.deepEqual([...matt.fel, ...(await brister(andra.sida))], [], `i ${bredd}`);
    if (rader) assert.deepEqual(matt.rader, rader, `rutornas rader i ${bredd}`);
  }
  // Den som tar plats mitt i rundan har fokus på en ruta som slutar vara en knapp. Det väntar i konsolen, inte på sidan.
  await enter(forsta.sida, rutan(forsta.sida, 5), 'en ledig ruta');
  await rutan(forsta.sida, 5).waitFor({ state: 'detached' });
  assert.equal(await fokus(forsta.sida), 'konsolen');

  const { plan } = await medspelaren.stanna(given);
  const vands = korttid(plan!, 0, 1);
  Object.assign(tidigast, {
    'dealern: kort Hjärter 9': vands, 'dealern: summa 16': vands,
    'dealern: kort Klöver 2': plan!.endAt, 'dealern: summa 18': plan!.endAt, 'rad Rundan är klar': plan!.endAt,
  });
  for (const [namn, { sida, fel }] of Object.entries({ forsta, andra })) {
    await sida.getByRole('status').getByText('Rundan är klar').waitFor();
    assert.deepEqual((await syns(sida)).dealern, ['18', 'Hjärter 9', 'Klöver 2', 'Klöver 7'], namn);
    const nar = Object.entries(await sedda(sida)).filter(([vad]) => vad in tidigast || !vad.startsWith('rad'));
    const forTidigt = nar.filter(([vad, tid]) => tid < (tidigast[vad] ?? Infinity) - KLOCKORNA)
      .map(([vad, tid]) => `${vad}: ${tidigast[vad] === undefined ? 'hör inte till rundan' : `${tidigast[vad] - tid} ms för tidigt`}`);
    t.diagnostic(`${namn}, efter den tidigaste tiden: ${nar.map(([vad, tid]) => `${vad} ${tid - (tidigast[vad] ?? tid)} ms`).join(', ')}`);
    assert.deepEqual(forTidigt, [], `${namn}: det som syntes för tidigt, eller aldrig skulle synas`);
    // Den som kommer mitt i given kan ha hoppat över en summa på vägen, men aldrig ett kort.
    const saknas = Object.keys(tidigast).filter((vad) => (namn === 'forsta' || !vad.includes('summa')) && !nar.some(([sett]) => sett === vad));
    assert.deepEqual(saknas, [], `${namn}: det som aldrig kom`);
    assert.deepEqual(riktiga(fel), [], namn);
  }
  await medspelaren.lamna();

  // Insatserna öppnar av sig själva, och fokus går från konsolen till den första marken.
  const { sida } = forsta;
  const [marken, mer] = [knappen(sida, 'Lägg 50,00 kr'), knappen(sida, 'Mer')];
  await marken.waitFor();
  assert.equal(await fokus(sida), 'mark-5000');
  const insatsen = (kronor: number) => () => sida.locator('[data-bord]').getByText(new RegExp(`^(?:Insats )?${kronor},00\\skr$`)).filter({ visible: true }).first().waitFor();
  const utan = (): Promise<void> => knappen(sida, 'Redo').waitFor({ state: 'detached' });
  const reserverat = async (): Promise<number> => (await bokfort(pool, medspelaren.bordId, extra('spelare'))).reserverat;
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    await sida.setViewportSize({ width, height });
    await mer.scrollIntoViewIfNeeded();
    const ligger = () => Promise.all([marken, mer].map((en) => en.boundingBox()));
    const fore = await ligger();
    await sammaPunkt(sida, marken, [insatsen(50), insatsen(100)]);
    assert.equal(await reserverat(), 10_000, `två lika insatser i ${width}`);
    assert.deepEqual(await ligger(), fore, `inget flyttar sig när Ångra och Redo kommer i ${width}`);
    // Ett tryck för mycket träffar ingenting.
    await sammaPunkt(sida, knappen(sida, 'Ångra'), [insatsen(50), utan, () => sida.waitForTimeout(500)]);
    assert.deepEqual([await reserverat(), await ligger()], [0, fore], `efter Ångra i ${width}`);
  }
  await peka(sida, mer);
  await peka(sida, iMer(sida, 'Lämna bordet'));
  await harLamnat(sida);
  assert.deepEqual(await upptagna(pool, medspelaren.bordId), []);
  assert.deepEqual(riktiga(forsta.fel), []);
});

/** Så länge är datorns spelare utan nät mitt i rundan. */
const UTAN_NAT_MS = 10_000;

test('två spelare och en hel hand: med tryck på en telefon, och med bara tangentbordet på en dator som tappar nätet', async (t) => {
  const borjade = performance.now();
  const bord = await bordetFor(pool, PROVBOLAG.slug, KVALLSBORDET.adress);
  const [lobbyn, FORE] = [`/${PROVBOLAG.slug}`, /1 000,00 kr/];
  /** Ett nytt konto som loggar in, ser sitt saldo i lobbyns huvud och öppnar bordet. */
  const vidBordet = async (namn: string, width: number, height: number) => {
    assert.equal((await registrera(namn, nyttLosenord, `?bolag=${PROVBOLAG.slug}`)).status, 200);
    const { sida, fel } = await iChrome(t);
    await sida.setViewportSize({ width, height });
    const nat = await styrNatet(sida);
    await noteraUtfall(sida);
    await sida.goto(`${adress}/logga-in?${new URLSearchParams({ till: lobbyn })}`);
    await fyllOchSkicka(sida, namn, nyttLosenord);
    await framme(sida, lobbyn);
    assert.match(await enRad(sida.getByRole('banner')), FORE);
    await sida.goto(`${adress}${BORDSVAG}`);
    await raden(sida).getByText('Tryck på en ruta').waitFor();
    assert.match(await enRad(sida.locator('[data-bord]')), FORE);
    assert.deepEqual(await bokfort(pool, bord, namn), { saldo: STARTKREDIT, kvitton: 0, reserverat: 0, rorelser: [] });
    return { namn, sida, fel, nat, knapp: (text: string) => knappen(sida, text) };
  };
  const [telefonen, datorn] = await Promise.all([vidBordet('hand.telefon', 390, 844), vidBordet('hand.dator', 1280, 800)]);
  const [TELEFONENS, DATORNS, FEMTIO] = [4, 2, 'Lägg 50,00 kr'];
  const sparat = (vem: { namn: string }) => bokfort(pool, bord, vem.namn);
  const mattPaTelefonen = async (nar: string, minst: readonly string[]): Promise<void> => {
    for (const width of [320, 860, 1280, 390]) {
      await telefonen.sida.setViewportSize({ width, height: 844 });
      assert.deepEqual(await matKonsolen(telefonen.sida, minst), [], `${nar} i ${width}`);
    }
  };

  // Var sin ruta. Telefonens spelare får kort först och spelar först.
  await peka(telefonen.sida, rutan(telefonen.sida, TELEFONENS));
  await telefonen.knapp(FEMTIO).waitFor();
  await enter(datorn.sida, rutan(datorn.sida, DATORNS), 'en ledig ruta');
  await datorn.knapp(FEMTIO).waitFor();
  // Telefonen får 10 och 2 och drar 7: 19. Datorn får 5 och 6 och drar 5: 16. Dealern har 7 och 9 och drar 2: 18.
  await laggSko(pool, bord, ['10♠', '5♥', '7♠', '2♦', '6♦', '9♥', '7♣', '5♣', '2♣']);

  // Insatserna. Fokus ligger kvar på marken när svaret kommer, och när den andras insats ritar om bordet.
  await enter(datorn.sida, datorn.knapp(FEMTIO), 'en mark');
  await datorn.knapp('Redo').waitFor();
  await peka(telefonen.sida, telefonen.knapp('Lägg 100,00 kr'));
  await datorn.sida.locator(`[data-ruta="${TELEFONENS}"]`).getByText(/^100,00\skr$/).filter({ visible: true }).waitFor();
  assert.equal(await fokus(datorn.sida), 'mark-5000');
  await peka(telefonen.sida, telefonen.knapp('Ångra'));
  await telefonen.knapp('Redo').waitFor({ state: 'detached' });
  await peka(telefonen.sida, telefonen.knapp(FEMTIO), true);
  await telefonen.knapp('Redo').waitFor();
  await mattPaTelefonen('insatsfönstret', ['Lägg 50,00 kr', 'Lägg 100,00 kr', 'Ångra', 'Redo', 'Fler val', 'Mer']);
  // Platsen, hundra kronor, Ångra och ett dubbeltryck på femtio.
  assert.deepEqual(await sparat(telefonen), { saldo: STARTKREDIT, kvitton: 4, reserverat: 5_000, rorelser: [] });
  await peka(telefonen.sida, telefonen.knapp('Redo'));
  await enter(datorn.sida, datorn.knapp('Redo'), 'Redo');
  await raden(datorn.sida).getByText('Korten delas ut').waitFor();

  // Datorn tappar nätet medan korten delas ut, och är borta när telefonen drar sitt kort.
  const fore = datorn.nat.forsok;
  await datorn.nat.bryt();
  const brots = performance.now();
  await raden(datorn.sida).getByText('Kontakten med bordet bröts').waitFor();
  assert.equal(await datorn.sida.locator('[data-konsol] button').count(), 0, 'utan nät finns inget att trycka på');

  await raden(telefonen.sida).getByText('Din tur', { exact: true }).waitFor();
  await mattPaTelefonen('turen', ['Ta kort', 'Stanna']);
  const [korten, kvitton] = [await syns(telefonen.sida), await sparat(telefonen)];
  // Datorns 11 står vid dess ruta. Telefonens 12 står både vid rutan och vid den stora handen, som ensam visar korten.
  assert.deepEqual(korten, { handen: ['11', '12', '12', 'Ruter 2', 'Spader 10'], dealern: ['7', 'Spader 7', 'Vänt kort'] });
  const insatsen = telefonen.sida.locator('[data-bord]').getByText(/^Insats 50,00\skr$/).filter({ visible: true });
  await insatsen.waitFor();
  await telefonen.sida.reload();
  await telefonen.knapp('Ta kort').waitFor();
  await insatsen.waitFor();
  assert.deepEqual([await syns(telefonen.sida), await sparat(telefonen)], [korten, kvitton], 'omladdningen ändrar inget och skickar inget');
  await peka(telefonen.sida, telefonen.knapp('Ta kort'));
  await telefonen.sida.locator('[data-kort][aria-label="Klöver 7"]').filter({ visible: true }).waitFor();
  assert.equal(await datorn.sida.locator('[data-kort][aria-label="Klöver 7"]').count(), 0, 'datorn är fortfarande utan nät');

  await vila(Math.max(0, UTAN_NAT_MS - (performance.now() - brots)));
  assert.ok(datorn.nat.brutna === 1 && datorn.nat.forsok > fore, `${datorn.nat.brutna} bruten och ${datorn.nat.forsok - fore} nya försök`);
  await datorn.nat.tillbaka();
  await datorn.sida.locator('[data-kort][aria-label="Klöver 7"]').filter({ visible: true }).waitFor();
  await peka(telefonen.sida, telefonen.knapp('Stanna'));

  // Datorns tur. Fokus följer med till Ta kort, och ligger kvar där när kortet har kommit.
  await datorn.knapp('Ta kort').waitFor();
  assert.equal(await fokus(datorn.sida), 'hit');
  await datorn.sida.keyboard.press('Enter');
  await datorn.sida.locator('[data-kort][aria-label="Klöver 5"]').filter({ visible: true }).waitFor();
  await datorn.knapp('Ta kort').waitFor();
  assert.equal(await fokus(datorn.sida), 'hit');
  // Det skärmläsaren får höra om korten.
  assert.match(await datorn.sida.locator('[data-upplast]').innerText(), /^Du har 16\. Dealern har 7\.$/);
  await datorn.sida.keyboard.press('s');

  for (const [vem, utfall, rad, saldot, rorelser] of [
    [telefonen, 'vinst', /^Du vann 50,00 kr$/, 105_000, [['stake', -5_000], ['payout', 10_000]]],
    [datorn, 'forlust', /^Du förlorade 50,00 kr$/, 95_000, [['stake', -5_000]]],
  ] as const) {
    const { sida, namn } = vem;
    await sida.locator(`[data-utfall="${utfall}"]`).filter({ visible: true }).first().waitFor();
    assert.match(await enRad(raden(sida)), rad);
    const slut = await rundansSlut(pool, bord);
    const nar = await utfallen(sida);
    assert.deepEqual(Object.keys(nar).sort(), [`handen ${utfall}`, 'raden'], namn);
    for (const [vad, tid] of Object.entries(nar)) assert.ok(tid >= slut - KLOCKORNA, `${namn}, ${vad}: ${slut - tid} ms före rundans slut`);
    const kronor = new RegExp(saldot === 105_000 ? '1 050,00 kr' : '950,00 kr');
    assert.match(await enRad(sida.locator('[data-bord]')), kronor);
    const { kvitton: antal, ...pengar } = await sparat(vem);
    assert.deepEqual(pengar, { saldo: saldot, reserverat: 0, rorelser }, namn);
    // Telefonen: de fyra före rundan, Redo, Ta kort och Stanna. Datorn hade två före rundan.
    assert.equal(antal, vem === telefonen ? 7 : 5, `${namn}: ett kommando för varje tryck`);
  }

  // Båda lämnar bordet i nästa insatsfönster, och lobbyns huvud har samma saldo.
  for (const { knapp } of [telefonen, datorn]) await knapp(FEMTIO).waitFor();
  await peka(telefonen.sida, telefonen.knapp('Mer'));
  await peka(telefonen.sida, iMer(telefonen.sida, 'Lämna bordet'));
  await enter(datorn.sida, datorn.knapp('Mer'), 'Mer');
  await enter(datorn.sida, iMer(datorn.sida, 'Lämna bordet'), 'Lämna bordet');
  for (const { sida } of [telefonen, datorn]) await harLamnat(sida);
  assert.deepEqual(await upptagna(pool, bord), []);
  const tillLobbyn = (sida: Page): Locator => sida.locator('[data-bord]').getByRole('link', { name: 'Till lobbyn' });
  await tillLobbyn(telefonen.sida).click();
  await enter(datorn.sida, tillLobbyn(datorn.sida), 'Till lobbyn');
  for (const [{ sida }, saldot] of [[telefonen, /1 050,00 kr/], [datorn, / 950,00 kr/]] as const) {
    await framme(sida, lobbyn);
    assert.match(await enRad(sida.getByRole('banner')), saldot);
  }
  assert.deepEqual(riktiga(telefonen.fel), []);
  assert.deepEqual(riktiga(utanNat(datorn.fel)), []);
  t.diagnostic(`hela handen: ${Math.round(performance.now() - borjade)} ms, varav ${datorn.nat.forsok - fore} försök att ansluta utan nät`);
});

test('den som vann handen loggar in till sin historik, byter namn och språk i sin profil och loggar ut', async (t) => {
  const { sida, fel } = await iChrome(t);
  await sida.goto(`${adress}/historik`);
  await framme(sida, '/logga-in?till=%2Fhistorik');
  await fyllOchSkicka(sida, 'hand.telefon', nyttLosenord);
  await framme(sida, '/historik');
  await provaHistoriken(sida, adress);
  await provaProfilen(sida, adress);
  assert.deepEqual([await kaknamn(sida), riktiga(fel)], [[], []]);
});

test('händerna som är spelade ovan har samma tal i bolagets rapport och hos chefen', async (t) => provaRapporten(await iChrome(t), igang, pool));
