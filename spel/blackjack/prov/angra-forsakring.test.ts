// Fälten me.kanAngra, me.insurance och handens insuranceReturn ur det riktiga bordet, råa och genom urvalet. Urvalets egna
// regler prövas i lage.test.ts. Belopp är hela ören och skrivna för hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Atgard, Bordslage, Valor } from '../kontrakt/lage.ts';
import { synligtLage } from '../kontrakt/lage.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, kommandoId, nekas, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva, tre, fyra } = SPELARE;
const SALDO = 100_000;

const synligt = async (bord: Provbord, vem: string): Promise<Bordslage> => synligtLage(await bord.lage(vem), { bordId: BORD, spelareId: vem });
const kanAngra = async (bord: Provbord, vem: string = ett): Promise<boolean | undefined> => {
  const [ratt, urval] = [(await bord.lage(vem)).me.kanAngra, (await synligt(bord, vem)).me.kanAngra];
  assert.equal(urval, ratt, 'urvalet lämnar samma svar');
  return ratt;
};
/** Saldot, det som är ledigt, insatserna på bordet och varje öppen reservation. gen är reservationens version och räknas inte. */
const pengarna = async (bord: Provbord, vem: string = ett) => {
  const { bets, me } = await bord.lage(vem);
  const reservationer = bord.kontroll.reservations().filter(({ amount }) => amount > 0).map(({ gen: _gen, ...resten }) => resten);
  return { bets, available: me.available, saldo: bord.kontroll.balance(vem), reservationer };
};
const angra = async (bord: Provbord, vem: string, nr?: number) =>
  bord.skicka(vem, 'undo', { windowId: (await bord.lage(vem)).windowId }, nr === undefined ? {} : { commandId: kommandoId(nr) });
const rensa = async (bord: Provbord, vem: string) => bord.skicka(vem, 'clear', { windowId: (await bord.lage(vem)).windowId });

// Ångra -----------------------------------------------------------------------------------------------------------

test('Ångra går efter Rensa och en ny process: insats, saldo och reservation är som förut, och samma nummer igen ändrar inget', async () => {
  const bord = nyttBord();
  assert.equal(await kanAngra(bord), false, 'ett oöppnat bord');
  await bord.anslut(ett, [2, 3]);
  assert.equal(await kanAngra(bord), false, 'platser utan insats');
  await bord.satsa(ett, 3, 2500);
  await bord.satsa(ett, 3, 500, { field: 'pp' });
  await bord.satsa(ett, 2, 1000);
  const fore = await pengarna(bord);
  assert.deepEqual([fore.available, fore.saldo, fore.reservationer.map(({ amount }) => amount)], [SALDO - 4000, SALDO, [4000]]);
  await rensa(bord, ett);
  assert.deepEqual([(await pengarna(bord)).available, (await pengarna(bord)).reservationer], [SALDO, []]);

  bord.starta();
  assert.equal(await kanAngra(bord), true, 'en omladdning möter en ny process');
  assert.equal((await angra(bord, ett, 70_001)).replay, false);
  assert.deepEqual(await pengarna(bord), fore);
  const lagret = await bord.helaLagret();
  for (let varv = 0; varv < 2; varv++) {
    assert.equal((await angra(bord, ett, 70_001)).replay, true);
    assert.deepEqual(await bord.helaLagret(), lagret, 'dubbeltrycket och omförsöket skriver inget');
    bord.starta();
  }

  // Stegen bakåt till ett tomt bord. Sedan finns inget kvar, och ett tryck till ändrar inget.
  for (const kvar of [3000, 2500, 0]) {
    assert.equal(await kanAngra(bord), true);
    await angra(bord, ett);
    assert.equal((await pengarna(bord)).available, SALDO - kvar);
  }
  assert.equal(await kanAngra(bord), false, 'allt är ångrat');
  const tomt = await pengarna(bord);
  await angra(bord, ett);
  assert.deepEqual(await pengarna(bord), tomt);

  await bord.satsa(ett, 3, 1000);
  assert.equal(await kanAngra(bord), true);
  bord.laggSko(['10', '9', '9', '8']);
  await bord.klar(ett);
  assert.deepEqual([(await bord.lage()).phase, await kanAngra(bord)], ['round', false], 'rundan har börjat');
  await bord.spelaKlart();
  assert.equal(await kanAngra(bord), false, 'rundan är bokförd');
  await bord.nasta(ett);
  assert.deepEqual([(await bord.lage()).phase, await kanAngra(bord)], ['bets', false], 'ett nytt fönster börjar om');
});

test('Ångra gäller bara det egna: en annans insats, en ruta som en annan tog och en paus ger inget att ta tillbaka', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await rensa(bord, ett); // ett steg som bär hela bordets insatser, alla tomma
  await bord.satsa(tva, 4, 1000);
  assert.deepEqual([await kanAngra(bord, ett), await kanAngra(bord, tva)], [false, true], 'bara den andras ruta har ändrats');
  assert.equal(await kanAngra(bord, tre), false, 'en åskådare');

  await bord.satsa(ett, 3, 2500);
  await rensa(bord, ett);
  assert.equal(await kanAngra(bord, ett), true);
  await bord.anslut(tva, [3, 4]);
  assert.equal(await kanAngra(bord, ett), false, 'rutan är den andras');
  await bord.anslut(ett, [2]);
  assert.equal(await kanAngra(bord, ett), false, 'också med en ny ruta');
  const fore = await pengarna(bord);
  await angra(bord, ett);
  assert.deepEqual(await pengarna(bord), fore, 'ett tryck ger verkligen inget tillbaka');

  await bord.satsa(ett, 2, 1000);
  assert.equal(await kanAngra(bord, ett), true);
  await bord.skicka(ett, 'pause');
  assert.equal(await kanAngra(bord, ett), false, 'pausen tog insatsen och stegen');
  assert.equal((await pengarna(bord)).available, SALDO);
  assert.equal(await kanAngra(bord, tva), true, 'den andra har kvar sitt');
});

// Försäkringen ----------------------------------------------------------------------------------------------------

/** ett har plats 2 med 1000 och plats 3 med 2500, tva plats 5 med 1000 och tre plats 6 med 1000. Dealern visar ett ess men har 18. */
async function fragan(): Promise<Provbord> {
  const bord = nyttBord();
  await bord.anslut(ett, [2, 3]);
  await bord.anslut(tva, [5]);
  await bord.anslut(tre, [6]);
  await bord.satsa(ett, 2, 1000);
  await bord.satsa(ett, 3, 2500);
  await bord.satsa(tva, 5, 1000);
  await bord.satsa(tre, 6, 1000);
  bord.laggSko(['10', '10', '9', '9', 'A', '9', '9', '9', '8', '7']);
  for (const vem of [ett, tva, tre]) await bord.klar(vem);
  const { plan, round } = await bord.lage();
  assert.equal(round!.phase, 'insurance');
  bord.tidigast(plan!.turnAt);
  return bord;
}
const MITT_SVAR = [{ box: 2, insats: 500 }, { box: 3, insats: 1250 }];
const forsakringar = (bord: Provbord) => bord.kontroll.reservations().filter(({ kind }) => kind === 'insurance').map(({ playerId, amount }) => [playerId, amount]);
const svara = async (bord: Provbord, vem: string, take: boolean, nr: number) =>
  bord.skicka(vem, 'insurance', { roundId: (await bord.lage(vem)).roundId, phase: 'insurance', take }, { commandId: kommandoId(nr) });

test('svaret om försäkring står i mitt läge direkt, är exakt det som reserverades, och syns inte för någon annan', async () => {
  const bord = await fragan();
  for (const vem of [ett, tva, tre, fyra]) assert.ok(!Object.hasOwn((await bord.lage(vem)).me, 'insurance'), 'ingen har svarat');
  const andra = () => Promise.all([tva, fyra].map(async (vem) => {
    const { version: _version, ...resten } = await bord.lage(vem);
    return resten;
  }));
  const [ledigt, andrasFore] = [(await bord.lage()).me.available, await andra()];

  assert.equal((await svara(bord, ett, true, 71_001)).replay, false);
  await svara(bord, tre, false, 71_002);
  const mitt = await bord.lage();
  assert.deepEqual(mitt.me.insurance, MITT_SVAR);
  assert.deepEqual((await synligt(bord, ett)).me.insurance, MITT_SVAR);
  assert.deepEqual(forsakringar(bord), [[ett, 1750]]);
  assert.equal(ledigt - mitt.me.available, 1750, 'saldot sjönk med samma summa');
  assert.ok(mitt.round!.hands.every(({ insured }) => insured === 0), 'handen bär det först när alla har svarat');
  assert.deepEqual([(await bord.lage(tre)).me.insurance, (await synligt(bord, tre)).me.insurance], [[], []], 'nej är en tom lista');
  assert.deepEqual(await andra(), andrasFore, 'den som väntar och en åskådare ser samma läge som före svaren');

  const lagret = await bord.helaLagret();
  for (let varv = 0; varv < 2; varv++) {
    assert.equal((await svara(bord, ett, true, 71_001)).replay, true);
    await nekas(svara(bord, ett, true, 71_003), 'INSURANCE_UNAVAILABLE');
    assert.deepEqual(await bord.helaLagret(), lagret, 'en enda reservation');
    bord.starta();
    assert.deepEqual((await bord.lage()).me.insurance, MITT_SVAR, 'svaret finns kvar i en ny process');
  }
});

for (const [namn, sist] of [
  ['den sista svarar', async (bord: Provbord) => void (await bord.forsakra(tva, false))],
  ['klockan svarar', async (bord: Provbord) => {
    bord.tid = (await bord.lage()).actionDeadline!;
    await bord.tomKlockan();
  }],
  ['den som väntade lämnar', async (bord: Provbord) => {
    await bord.skicka(tva, 'leave', { memberGen: (await bord.lage(tva)).me.memberGen });
    await bord.tomKlockan();
  }],
] as const) {
  test(`mitt svar byts mot handens belopp, som alla ser, när ${namn}`, async () => {
    const bord = await fragan();
    await bord.forsakra(ett, true);
    await bord.forsakra(tre, false);
    assert.deepEqual((await bord.lage()).me.insurance, MITT_SVAR);
    await sist(bord);
    for (const vem of [ett, tva, tre, fyra]) {
      const { me, round } = await synligt(bord, vem);
      assert.equal(round!.phase, 'decisions');
      assert.ok(!Object.hasOwn(me, 'insurance'), 'aldrig på två ställen');
      assert.deepEqual(round!.hands.map(({ box, insured }) => [box, insured]), [[2, 500], [3, 1250], [5, 0], [6, 0]]);
    }
    assert.deepEqual(bord.kontroll.ledger().filter(({ slag }) => slag === 'insurance').map(({ spelarId, belopp }) => [spelarId, belopp]), [[ett, -1750]]);
    assert.deepEqual(forsakringar(bord), []);
  });
}

// Försäkringens del av utfallet ------------------------------------------------------------------------------------

/** Spelar till dess att rundan är avgjord men inte bokförd. ett tar försäkring på alla sina platser, tva aldrig. */
async function avgjord(insatser: readonly (readonly [string, number, number])[], kort: readonly Valor[], atgarder: readonly Atgard[] = []): Promise<Provbord> {
  const bord = nyttBord();
  const spelare = [...new Set(insatser.map(([vem]) => vem))];
  for (const vem of spelare) await bord.anslut(vem, insatser.filter(([agare]) => agare === vem).map(([, plats]) => plats));
  for (const [vem, plats, marker] of insatser) await bord.satsa(vem, plats, marker);
  bord.laggSko(kort);
  for (const vem of spelare) await bord.klar(vem);
  for (const vem of spelare) await bord.forsakra(vem, vem === ett);
  const kvar = [...atgarder];
  for (let steg = 0; steg < 20; steg++) {
    const ratt = await bord.lage();
    const { owners, round } = ratt;
    if (round!.phase === 'settled') {
      assert.equal(ratt.phase, 'round');
      assert.ok(!JSON.stringify(await synligt(bord, ett)).includes('insuranceReturn'), 'beloppet säger att dealern har blackjack');
      return bord;
    }
    assert.ok(round!.hands.every((hand) => !Object.hasOwn(hand, 'insuranceReturn')), 'fältet finns först när rundan är avgjord');
    await bord.gor(owners[round!.hands[round!.active]!.box]!, kvar.shift() ?? 'stand');
  }
  throw new Error('Rundan blev aldrig avgjord.');
}
/** Bokför rundan. En rad per egen hand ur kvittot: plats, försäkring, det handen gav och försäkringens del. */
async function bokford(bord: Provbord, vem: string = ett): Promise<{ rader: unknown[]; insats: number; ater: number; saldo: number }> {
  bord.tidigast((await bord.lage()).plan!.endAt);
  await bord.tomKlockan();
  const { insats, ater, hands } = (await synligt(bord, vem)).me.lastSettlement!;
  return { rader: hands!.map(({ box, insured, result, insuranceReturn }) => [box, insured, result, insuranceReturn]), insats, ater, saldo: bord.kontroll.balance(vem) };
}
/** Plats 2 får blackjack och plats 3 arton. Dealern visar ett ess, och det dolda kortet avgör. */
const TVA_PLATSER = [[ett, 2, 1000], [ett, 3, 2500], [tva, 4, 1000]] as const;
const kortMed = (dolt: Valor): Valor[] => ['9', '9', 'K', 'A', '9', '9', 'A', dolt];

test('kvittot säger försäkringens del för en vunnen, en förlorad, en utan och en delad hand, och result är samma tal som förut', async () => {
  const vunnen = await avgjord(TVA_PLATSER, kortMed('K'));
  assert.deepEqual(await bokford(vunnen), { rader: [[2, 500, 2500, 1500], [3, 1250, 3750, 3750]], insats: 5250, ater: 6250, saldo: SALDO + 1000 });
  assert.deepEqual(await bokford(vunnen, tva), { rader: [[4, 0, 0, 0]], insats: 1000, ater: 0, saldo: SALDO - 1000 });
  const forlorad = await avgjord(TVA_PLATSER, kortMed('6'));
  assert.deepEqual(await bokford(forlorad), { rader: [[2, 500, 2500, 0], [3, 1250, 5000, 0]], insats: 5250, ater: 7500, saldo: SALDO + 2250 });
  const delad = await avgjord([[ett, 3, 1000]], ['8', 'A', '8', '6', '10', '10'], ['split']);
  assert.deepEqual(await bokford(delad), { rader: [[3, 500, 2000, 0], [3, 0, 2000, 0]], insats: 2500, ater: 4000, saldo: SALDO + 1500 });
});

test('en runda som en äldre spelserver avgjorde ger samma pengar, och ett kvitto utan fältet', async () => {
  const [ny, gammal] = [await avgjord(TVA_PLATSER, kortMed('K')), await avgjord(TVA_PLATSER, kortMed('K'))];
  gammal.kontroll.mutateRoom(BORD, (rad) => {
    const { boxes, hands } = (rad as unknown as Bordstillstand).game.round!;
    assert.ok(hands.every((hand) => Object.hasOwn(hand, 'insuranceReturn')));
    for (const hand of [...boxes, ...hands]) delete hand.insuranceReturn;
  });
  gammal.starta();
  const [medFalt, utan] = [await bokford(ny), await bokford(gammal)];
  assert.deepEqual(utan, { ...medFalt, rader: [[2, 500, 2500, undefined], [3, 1250, 3750, undefined]] });
  for (const hand of (await gammal.lage()).me.lastSettlement!.hands!) assert.ok(!Object.hasOwn(hand, 'insuranceReturn'));
  const bokforing = ({ kontroll }: Provbord) => [
    kontroll.ledger().map(({ spelarId, slag, belopp }) => [spelarId, slag, belopp]), kontroll.settlements().map(({ spelarId, insats, ater }) => [spelarId, insats, ater]),
  ];
  assert.deepEqual(bokforing(gammal), bokforing(ny));
});
