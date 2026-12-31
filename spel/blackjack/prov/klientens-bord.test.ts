// Klientens bord mot den riktiga koordinatorn: en hel runda med kort, delning och dealerns extrakort. Vid varje händelse
// ansluter en ny klient och ska visa samma bord som den som har suttit med från början. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bordsvy, type Bordsbild, type Lagesram, nastaAndring, taEmot, type Underlag } from '@scout/spel-blackjack-klient';
import { synligPresentation } from '../kontrakt/handelser.ts';
import { type Atgard, type Bordslage, synligtLage } from '../kontrakt/lage.ts';
import { oversattPresentation } from '../spelbord/oversattare.ts';
import { BORD, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva, tre } = SPELARE;
const se = (underlag: Underlag, nu: number): Bordsbild => bordsvy(underlag, nu, { ruta: null });

/** Det kanalen skickar: läget och presentationen med samma nummer, genom samma urval och som JSON. */
async function ramen(bord: Provbord, vem: string): Promise<Lagesram> {
  const lage = synligtLage(JSON.parse(JSON.stringify(await bord.lage(vem))), { bordId: BORD, spelareId: vem });
  const rad = bord.kontroll.outbox().find(({ ver }) => ver === lage.presentationVer);
  const presentation = synligPresentation(rad ? JSON.parse(JSON.stringify(oversattPresentation(rad))) : null, BORD);
  assert.equal(presentation?.ver ?? 0, lage.presentationVer);
  return { lage, presentation, ny: true, forsta: false, mottaget: lage.serverNow };
}

/** Bilden på varje tid då något kan ändras, och strax före, tills inget mer händer utan servern. */
function genomTiden(underlag: Underlag): [number, Bordsbild][] {
  const ut: [number, Bordsbild][] = [];
  for (let nu: number | null = underlag.lage.serverNow; nu !== null && ut.length < 200; nu = nastaAndring(underlag, nu)) {
    if (nu > underlag.lage.serverNow) ut.push([nu - 1, se(underlag, nu - 1)]);
    ut.push([nu, se(underlag, nu)]);
  }
  return ut;
}

test('den som ansluter vid vilken händelse som helst ser samma bord som den som satt med från början', async () => {
  const bord = nyttBord();
  const vilka = [ett, tva, tre];
  const suttit = new Map<string, Underlag>();
  let jamforda = 0;
  /** Alla får läget. handelse säger var provet är om det faller. */
  async function handelse(namn: string): Promise<Bordslage> {
    for (const vem of vilka) {
      const ram = await ramen(bord, vem);
      const kvar = taEmot(suttit.get(vem) ?? null, ram);
      suttit.set(vem, kvar);
      // Händernas belopp mot läget. Jämförelsen under är mellan två bilder ur samma funktion och ser inte ett fel i båda.
      const belopp = se(kvar, ram.lage.serverNow).rutor.flatMap(({ ruta, hander }) => hander.map((h) => [ruta, h.handNr, h.insats, h.forsakring, h.dubblad]));
      const hander = [...(kvar.lage.round?.hands ?? [])].sort((a, b) => a.box - b.box || b.handNr - a.handNr);
      assert.deepEqual(belopp, hander.map((h) => [h.box, h.handNr, h.stake, h.insured, h.doubled]), namn);
      if (namn === 'split') assert.deepEqual(belopp.map(([, , insats]) => insats), [1000, 1000, 1000], 'delningen la en insats till');
      const [satt, ny] = [genomTiden(kvar), genomTiden(taEmot(null, { ...ram, forsta: true }))];
      if (ram.lage.phase === 'settled') {
        // Servern har tagit bort den betalda rundan. Den som var med får sina händer och dealerns kort ur kvittot, också när han
        // ansluter efteråt. Bara andras händer skiljer, och för den som tittar också dealerns kort.
        const varMed = ram.lage.me.lastSettlement !== null;
        const utanAndras = (bild: Bordsbild) => ({
          ...bild, dealer: varMed ? bild.dealer : null, rutor: bild.rutor.map((ruta) => (ruta.agare === 'jag' ? ruta : { ...ruta, hander: null })),
        });
        assert.deepEqual(satt.map(([nu, bild]) => [nu, utanAndras(bild)]), ny.map(([nu, bild]) => [nu, utanAndras(bild)]), namn);
        for (const [, bild] of ny) {
          assert.deepEqual(bild.rutor.filter(({ hander }) => hander.length > 0).map(({ agare }) => agare), varMed ? ['jag'] : [], namn);
          assert.equal(bild.dealer.kort.length, varMed ? 4 : 0, namn);
        }
      } else assert.deepEqual(satt, ny, namn);
      jamforda += satt.length;
    }
    return suttit.get(ett)!.lage;
  }
  const mittIBilden = (vem: string): Bordsbild => se(suttit.get(vem)!, bord.tid);

  await handelse('oöppnat');
  for (const [vem, plats] of [[ett, 2], [tva, 5]] as const) {
    await bord.anslut(vem, [plats]);
    await handelse('plats');
    await bord.satsa(vem, plats, 1000);
    await handelse('insats');
  }
  // Plats 5 får kort först. Sedan delningens två kort, ett kort till på hand 2, ett till plats 2 och dealerns två extrakort.
  bord.laggSko(['8', '5', '10', '8', '6', '2', '10', '3', '9', '7', '2', '3']);
  for (const vem of [ett, tva]) {
    await bord.klar(vem);
    await handelse('redo');
  }
  const drag: Atgard[] = ['split', 'hit', 'stand', 'stand', 'hit', 'stand'];
  for (const action of drag) {
    const { round, owners } = await bord.lage();
    await bord.gor(owners[round!.hands[round!.active]!.box]!, action);
    await handelse(action);
  }

  // Dealerns tur: korten vänds i planen, men inget resultat finns någonstans förrän rundan är betald.
  const { plan, round } = suttit.get(ett)!.lage;
  assert.deepEqual([round!.phase, round!.dealer.length], ['dealer', 1]);
  const dealern = (nu: number) => se(suttit.get(ett)!, nu).dealer;
  assert.deepEqual([dealern(plan!.startAt).summa, dealern(plan!.startAt).kort.at(-1)!.kort], ['10', null]);
  assert.deepEqual([dealern(plan!.endAt - 1).summa, dealern(plan!.endAt).summa], ['14', '17']);
  assert.equal(se(suttit.get(ett)!, plan!.endAt + 60_000).avgjord, null);

  bord.tidigast(plan!.endAt);
  await bord.tomKlockan();
  const betald = await handelse('avräkning');
  assert.equal(betald.phase, 'settled');
  // Den som satt med har kvar händerna och dealerns kort när servern har tagit bort rundan.
  for (const vem of vilka) {
    const bild = mittIBilden(vem);
    assert.deepEqual([bild.fas, bild.dealer.summa, bild.dealer.kort.length], ['avgjord', '17', 4]);
    assert.deepEqual(bild.rutor.map(({ hander }) => hander.map(({ handNr, summa }) => `${handNr}:${summa}`)), [[], [], ['1:18'], [], [], ['2:20', '1:18'], []]);
  }
  assert.deepEqual(vilka.map((vem) => mittIBilden(vem).avgjord!.netto?.netto), [1000, 2000, undefined]);
  // Varje egen hand har sitt utfall ur kvittot, också för den som ansluter nu. Andras händer får aldrig något.
  for (const [vem, vantat] of [[ett, ['2:1:18 vinst']], [tva, ['5:2:20 vinst', '5:1:18 vinst']], [tre, []]] as const) {
    const nykommen = se(taEmot(null, { ...(await ramen(bord, vem)), forsta: true }), bord.tid);
    for (const bild of [mittIBilden(vem), nykommen]) {
      const med = bild.rutor.flatMap(({ ruta, hander }) => hander.flatMap(({ handNr, summa, utfall }) => (utfall ? `${ruta}:${handNr}:${summa} ${utfall}` : [])));
      assert.deepEqual(med, vantat);
    }
    assert.equal(nykommen.dealer.summa, vantat.length > 0 ? '17' : '');
  }
  assert.deepEqual(mittIBilden(ett).avgjord!.platser, [{ box: 2, insats: 1000, ater: 2000, utfall: 'vinst' }]);

  await bord.nasta(ett);
  await handelse('nästa fönster');
  assert.ok(vilka.every((vem) => mittIBilden(vem).rutor.every(({ hander }) => hander.length === 0)), 'händerna är borta i nästa fönster');
  assert.ok(jamforda > 300, `bara ${jamforda} bilder jämfördes`);
});

test('försäkring och sidoinsats: beloppet i frågan är det servern drar, och raden följer hela rundans netto', async () => {
  const bord = nyttBord();
  const bilden = async (vem: string): Promise<Bordsbild> => se(taEmot(null, { ...(await ramen(bord, vem)), forsta: true }), bord.tid);
  await bord.anslut(ett, [2, 4]);
  await bord.satsa(ett, 2, 1000);
  await bord.satsa(ett, 4, 1000);
  await bord.satsa(ett, 4, 1000);
  await bord.satsa(ett, 2, 1000, { field: 'pp' });
  await bord.anslut(tva, [5]);
  await bord.satsa(tva, 5, 1000);
  // Plats 5, 4 och 2, dealerns ess, ett varv till och kungen som ligger vänd.
  bord.laggSko(['8', '10', '10', 'A', '5', '7', '9', 'K']);
  for (const vem of [ett, tva]) await bord.klar(vem);
  bord.tidigast((await bord.lage()).plan!.turnAt);

  const fore = await bilden(ett), belopp = fore.konsol.forsakra!.belopp!;
  assert.deepEqual([fore.fas, fore.konsol.forsakra], ['forsakring', { belopp: 1500, ja: true }]);
  await bord.forsakra(ett, true);
  const efter = await bilden(ett);
  assert.equal(fore.saldo - efter.saldo, belopp, 'servern reserverade precis det som stod i frågan');
  assert.deepEqual([efter.fas, efter.konsol.forsakra, (await bilden(tva)).fas, (await bilden(tre)).fas], ['forsakring_andra', null, 'forsakring', 'annans_tur']);

  await bord.forsakra(tva, false);
  bord.tidigast((await bord.lage()).plan!.endAt);
  await bord.tomKlockan();
  const { avgjord, saldo } = await bilden(ett);
  // 40 kr och 15 kr försäkring drogs. Dealerns blackjack ger 45 kr för försäkringen, och resten är förlorat.
  assert.deepEqual([avgjord!.netto?.insats, avgjord!.netto?.ater, avgjord!.netto?.netto, avgjord!.netto?.utfall], [5500, 4500, -1000, 'forlust']);
  assert.deepEqual(avgjord!.platser.map(({ box, utfall }) => [box, utfall]), [[2, 'forlust'], [4, 'forlust']]);
  assert.deepEqual(avgjord!.sido, [{ box: 2, falt: 'pp', insats: 1000, ater: 0, utfall: 'forlust' }]);
  assert.equal(saldo, efter.saldo + 4500, 'saldot är serverns');
});

type Post = Record<string, unknown>;
/** Fälten som spelservern får sakna: den rullas ut för hand, och webben av sig själv. */
const NYA: ReadonlySet<string> = new Set(['kanAngra', 'insurance', 'insuranceReturn']);
const utanNya = <T>(varde: T): T => JSON.parse(JSON.stringify(varde, (namn, del: unknown) => (NYA.has(namn) ? undefined : del))) as T;
/** Varje värde som skiljer två bilder åt, med vägen dit. */
function skillnader(fran: unknown, till: unknown, vag: readonly string[] = []): string[] {
  if (typeof fran !== 'object' || typeof till !== 'object' || fran === null || till === null) return fran === till ? [] : [`${vag.join('.')}: ${fran} blir ${till}`];
  return Object.keys({ ...fran, ...till }).flatMap((namn) => skillnader((fran as Post)[namn], (till as Post)[namn], [...vag, namn]));
}

test('två versioner samtidigt: utan de nya fälten är bilden som förut, och med dem är varje gammalt fält oförändrat', async () => {
  const bord = nyttBord();
  const suttit = new Map<string, { ny: Underlag; gammal: Underlag }>();
  /** Var i rundan bilden blir en annan med fälten än utan, och för vem. Allt annat ska vara lika, vid varje tid. */
  const andrat: Record<string, string[]> = {};
  async function handelse(namn: string): Promise<void> {
    for (const vem of [ett, tva, tre]) {
      const ram = await ramen(bord, vem), ratt = JSON.parse(JSON.stringify(await bord.lage(vem))) as Bordslage;
      const gammal = { ...ram, lage: synligtLage(utanNya(ratt), { bordId: BORD, spelareId: vem }) };
      // Den gamla fliken: tolken skriver av samma värden som när spelservern var äldre.
      assert.deepEqual(utanNya(ram.lage), gammal.lage, namn);
      assert.equal(typeof ram.lage.me.kanAngra, 'boolean', `${namn}: spelservern säger alltid om det går att ångra`);
      const forra = suttit.get(vem);
      const satt = { ny: taEmot(forra?.ny ?? null, ram), gammal: taEmot(forra?.gammal ?? null, gammal) };
      suttit.set(vem, satt);
      for (const [ny, utan] of [[satt.ny, satt.gammal], [taEmot(null, { ...ram, forsta: true }), taEmot(null, { ...gammal, forsta: true })]] as const) {
        const skilda = [...new Set(skillnader(genomTiden(utan), genomTiden(ny)).map((rad) => rad.replace(/^\d+\.1\./, '')))];
        if (skilda.length > 0) andrat[`${namn}, ${vem === ett ? 'ett' : vem === tva ? 'två' : 'tre'}`] = skilda;
      }
    }
  }
  /** Bilden för den första spelaren mot en äldre spelserver. */
  const forut = (rensat: string | null = null): Bordsbild => bordsvy(suttit.get(ett)!.gammal, bord.tid, { ruta: null, rensat });

  await handelse('oöppnat');
  await bord.anslut(ett, [2]);
  await bord.satsa(ett, 2, 1000);
  await bord.satsa(ett, 2, 1000, { field: 'pp' });
  await handelse('insats');
  const { windowId } = await bord.lage();
  await bord.skicka(ett, 'clear', { windowId });
  await handelse('rensa');
  // Klientens eget minne är kvar som reserv, för den som inte har laddat om.
  assert.deepEqual([forut().konsol.angra, forut(windowId).konsol.angra], [false, true]);
  await bord.skicka(ett, 'undo', { windowId });
  await handelse('ångra');
  assert.deepEqual(forut().rutor[2]!.insats, { main: 1000, pp: 1000, tp: 0 });

  await bord.anslut(tva, [5]);
  await bord.satsa(tva, 5, 1000);
  // Plats 5 och 2, dealerns ess, ett varv till och kungen som ligger vänd.
  bord.laggSko(['8', '10', 'A', '7', '9', 'K']);
  for (const vem of [ett, tva]) {
    await bord.klar(vem);
    await handelse('redo');
  }
  await bord.forsakra(ett, true);
  await handelse('försäkrat');
  await bord.forsakra(tva, false);
  await handelse('alla har svarat');
  bord.tidigast((await bord.lage()).plan!.endAt);
  await bord.tomKlockan();
  await handelse('avräkning');
  // Reservens regel, tre gånger försäkringen, ger samma delar som serverns belopp.
  const { platser, forsakring } = forut().avgjord!;
  assert.deepEqual([platser, forsakring], [[{ box: 2, insats: 1000, ater: 0, utfall: 'forlust' }], [{ box: 2, insats: 500, ater: 1500, utfall: 'vinst' }]]);
  await bord.nasta(tva);
  await handelse('nästa fönster');

  assert.deepEqual(andrat, { 'rensa, ett': ['konsol.angra: false blir true'], 'försäkrat, ett': ['rutor.2.hander.0.forsakring: 0 blir 500'] });
});
