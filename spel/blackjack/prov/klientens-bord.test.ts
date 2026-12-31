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
        // Undantaget: servern har tagit bort den betalda rundan, så bara händerna och dealerns kort skiljer.
        const utanKort = (bild: Bordsbild) => ({ ...bild, dealer: null, rutor: bild.rutor.map((ruta) => ({ ...ruta, hander: null })) });
        assert.deepEqual(satt.map(([nu, bild]) => [nu, utanKort(bild)]), ny.map(([nu, bild]) => [nu, utanKort(bild)]), namn);
        assert.ok(ny.every(([, bild]) => bild.dealer.kort.length === 0 && bild.rutor.every(({ hander }) => hander.length === 0)));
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
  assert.deepEqual([mittIBilden(ett).avgjord!.platser, mittIBilden(ett).avgjord!.sido], [[], []], 'läget säger inget om varje hand');

  await bord.nasta(ett);
  await handelse('nästa fönster');
  assert.ok(vilka.every((vem) => mittIBilden(vem).rutor.every(({ hander }) => hander.length === 0)), 'händerna är borta i nästa fönster');
  assert.ok(jamforda > 300, `bara ${jamforda} bilder jämfördes`);
});
