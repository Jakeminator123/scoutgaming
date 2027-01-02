// Hjälpen till klickprovet av hela spelet i spelaren.test.ts. Först det riktiga bordet: sidoinsatsen under Fler val, Mer och
// pausfrågan. Sedan delade händer och försäkring, i ramar som provet skriver på väg till sidan: en riktig giv tar minst 14,7
// sekunder. Att servern och klienten är överens om dem prövas i prov/hand. Filen har inga egna prov. Kräver laggUtSpelen.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Databaspool } from '@scout/grund-databas';
import type { Bordshand, Bordslage, Bordsrunda, Kort } from '@scout/spel-blackjack/kontrakt/lage';
import type { Locator, Page } from 'playwright-core';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { type Igang, PROVSPEL } from '../../startprogram/spelen.ts';
import { type OppenSida, utanSidbytet } from '../../webblasare.ts';
import { tabbaTill } from './gra-studio.ts';
import { bokfort, enter, fokus, harLamnat, iMer, knappen, matKonsolen, peka, raden, rutan, upptagna } from './handen.ts';
import { brister, loggaInSpelaren } from './lobbyn.ts';
import { STARTKREDIT } from './registreringen.ts';
import { bordetFor } from './spelet.ts';

const [{ adress: BORDET }] = PROVSPEL;
const [NAMN, RUTA, FEMTIO] = ['hela.spelet', 3, 'Lägg 50,00 kr'];

// Ramarna --------------------------------------------------------------------------------------------------------

type Ram = { type: string; snapshot: Bordslage };
/** Ramarna till sidan. Ropa före sidan öppnas. */
async function styrRamarna(sida: Page): Promise<{ senaste(): Bordslage; visa(lage: Bordslage): void }> {
  let sista: { ram: Ram; skicka(text: string): void } | undefined;
  let skrivna = 0;
  await sida.routeWebSocket(/\/shared-room\//, (sidans) => {
    sidans.connectToServer().onMessage((data) => {
      const ram = JSON.parse(String(data)) as Ram;
      if (ram.type === 'shared-room-state') sista = { ram, skicka: (text) => sidans.send(text) };
      sidans.send(data);
    });
  });
  return {
    senaste: () => sista!.ram.snapshot,
    // Ett högre nummer än bordets egna, så att en ram från servern aldrig byter ut den.
    visa: (lage) => sista!.skicka(JSON.stringify({ ...sista!.ram, snapshot: { ...lage, version: 1_000_000 + ++skrivna } })),
  };
}

const korten = (...alla: string[]): Kort[] => alla.map((ett, nr) => ({ r: ett.slice(0, -1), s: ett.slice(-1), shoeDraw: 1_000 + nr }) as Kort);
const handen = (handNr: Bordshand['handNr'], kort: string[], val: Partial<Bordshand> = {}): Bordshand => ({
  box: RUTA, splitFrom: null, handNr, stake: 5_000, pp: 0, tp: 0, cards: korten(...kort), done: false, doubled: false, insured: 0, result: null,
  sideReturn: 0, sideLabels: [], ...val,
});
/** Ett läge där spelaren sitter, med en runda där det är spelarens tur sedan nyss. */
function medRunda(lage: Bordslage, round: Pick<Bordsrunda, 'hands' | 'dealer' | 'phase' | 'legalActions'>, insuranceDue = false): Bordslage {
  const nu = Date.now();
  return {
    ...lage, phase: 'round', roundId: 'provrunda', serverNow: nu, deadline: null, actionDeadline: nu + 60_000,
    plan: { id: 'provplan', startAt: nu - 2, endAt: nu - 1, turnAt: nu - 1 },
    // Sista handen är i tur, som i spelet: rutans högsta nummer spelas först.
    round: { ...round, boxes: round.hands.slice(0, 1), active: round.hands.length - 1, holeDraw: 2_000 }, me: { ...lage.me, insuranceDue },
  };
}

// Måtten ----------------------------------------------------------------------------------------------------------

/** Fyra bredder med vanlig och med dubbel text, och en ram runt varje knapp när färgerna är tvingade och fyllningen försvinner. */
async function provaVyn(sida: Page, vad: string, mat: () => Promise<readonly string[]>, knappar: Locator): Promise<void> {
  for (const text of ['100%', '200%']) {
    await sida.evaluate(`document.documentElement.style.fontSize = '${text}'`);
    for (const width of [320, 390, 860, 1280]) {
      await sida.setViewportSize({ width, height: 844 });
      assert.deepEqual(await mat(), [], `${vad} i ${width} med texten ${text}`);
    }
  }
  await sida.evaluate("document.documentElement.style.fontSize = ''");
  await sida.emulateMedia({ forcedColors: 'active' });
  const ramar = await knappar.evaluateAll((alla) => alla.map((en) => `${en.textContent}: ${en.ownerDocument.defaultView!.getComputedStyle(en).borderLeftWidth}`));
  assert.ok(ramar.length >= 2, `${vad}: ${ramar.length} knappar`);
  assert.deepEqual(ramar.filter((rad) => rad.endsWith(': 0px')), [], `${vad} med tvingade färger`);
  await sida.emulateMedia({ forcedColors: 'none' });
}

// Stegen ----------------------------------------------------------------------------------------------------------

/** Från ett tomt bord tillbaka till ett tomt bord. Ett eget konto, så att antalet kommandon är känt. */
export async function provaHelaSpelet({ sida, fel }: OppenSida, igang: Igang, pool: Databaspool): Promise<void> {
  const { adress } = igang, konto = { namn: NAMN, losenord: randomBytes(18).toString('base64url') };
  const skapat = await fetch(`${adress}/api/konto/registrera?bolag=${PROVBOLAG.slug}`, {
    method: 'POST', headers: { origin: adress, 'content-type': 'application/json' }, body: JSON.stringify(konto),
  });
  assert.equal(skapat.status, 200);
  await skapat.body?.cancel();
  await loggaInSpelaren(sida, igang, konto);
  const bord = await bordetFor(pool, PROVBOLAG.slug, BORDET), ramarna = await styrRamarna(sida);
  /** Antalet kommandon som bordet har tagit emot, och det som är reserverat. Inget här ändrar saldot. */
  const sparat = async (): Promise<[kommandon: number, reserverat: number]> => {
    const { saldo, kvitton, reserverat, rorelser } = await bokfort(pool, bord, NAMN);
    assert.deepEqual([saldo, rorelser], [STARTKREDIT, []]);
    return [kvitton, reserverat];
  };
  const dialogen = (namn: string, roll: 'dialog' | 'alertdialog' = 'dialog'): Locator => sida.getByRole(roll, { name: namn });
  const iFokus = (en: Locator): Promise<void> => en.and(sida.locator(':focus')).waitFor();
  const [fler, mer] = [knappen(sida, 'Fler val'), knappen(sida, 'Mer')];

  // Med mindre rörelse. Dialogerna är framme direkt, så att inget mäts på väg in.
  await sida.emulateMedia({ reducedMotion: 'reduce' });
  await sida.setViewportSize({ width: 390, height: 844 });
  await sida.goto(`${adress}/${PROVBOLAG.slug}/blackjack/${BORDET}`);
  // Peka, med sin väntan, behövs bara där en knapp hamnar på en annans plats och strax efter att en dialog har öppnats.
  await rutan(sida, RUTA).click();
  await knappen(sida, FEMTIO).waitFor();
  assert.equal(await fler.count(), 0, 'utan en huvudinsats finns ingen sidoinsats');
  await knappen(sida, FEMTIO).click();

  // Sidoinsatserna. Bordet tar högst 50 kronor på var sida, så ett dubbeltryck lägger bara en.
  await fler.click();
  const valen = dialogen('Fler val'), marken = valen.getByRole('button', { name: FEMTIO });
  await peka(sida, marken, true);
  await valen.getByRole('radio', { name: 'Perfekta par 50,00 kr' }).waitFor();
  await valen.getByRole('radio', { name: '21+3' }).click();
  await marken.click();
  await valen.getByRole('radio', { name: '21+3 50,00 kr' }).waitFor();
  assert.deepEqual(await sparat(), [4, 15_000], 'platsen, insatsen och två sidoinsatser');
  const { animationDuration } = await valen.evaluate((en) => en.ownerDocument.defaultView!.getComputedStyle(en));
  assert.ok(Number.parseFloat(animationDuration) < 0.001, `mindre rörelse: ${animationDuration}`);
  await provaVyn(sida, 'Fler val', () => brister(sida), valen.getByRole('button'));
  const sittande = ramarna.senaste();
  assert.deepEqual([sittande.me.seats, sittande.bets[RUTA]], [[RUTA], { main: 5_000, pp: 5_000, tp: 5_000 }]);
  // Rensa tar allt, och då finns inget kvar att välja.
  await valen.getByRole('button', { name: 'Rensa' }).click();
  await valen.waitFor({ state: 'detached' });
  assert.deepEqual(await sparat(), [5, 0]);

  // Mer och pausfrågan med tangentbordet. Ett andra Enter på samma ställe träffar inget val, och frågan börjar på Avbryt.
  await enter(sida, mer, 'Mer');
  const mera = dialogen('Mer'), fragan = dialogen('Pausa spelet i 24 timmar?', 'alertdialog');
  await mera.waitFor();
  await sida.keyboard.press('Enter');
  await provaVyn(sida, 'Mer', () => brister(sida), mera.getByRole('button'));
  await enter(sida, iMer(sida, 'Pausa i 24 timmar'), 'Pausa i 24 timmar');
  await iFokus(fragan.getByRole('button', { name: 'Avbryt' }));
  await provaVyn(sida, 'Pausfrågan', () => brister(sida), fragan.getByRole('button'));
  await sida.keyboard.press('Enter');
  await fragan.waitFor({ state: 'detached' });
  await iFokus(mer);
  await sida.keyboard.press('Enter');
  const lamna = iMer(sida, 'Lämna bordet');
  await lamna.waitFor();
  assert.deepEqual(await sparat(), [5, 0], 'Avbryt pausar inget, och frågan skickar inget');
  await tabbaTill(sida, lamna, 'Lämna bordet');
  await sida.keyboard.press('Enter');
  await mera.waitFor({ state: 'detached' });
  await harLamnat(sida);
  assert.deepEqual([await upptagna(pool, bord), await sparat()], [[], [6, 0]]);

  // Tre delade händer med allt som kan stå vid en ruta, och alla fyra dragen.
  const delade = [
    handen(1, ['8♠', '3♦', '4♣'], { pp: 5_000, tp: 5_000, insured: 2_500 }), handen(2, ['8♥', '2♠', '2♥', '3♣', '4♦'], { insured: 2_500 }),
    handen(3, ['8♦', '8♣'], { insured: 2_500 }),
  ];
  ramarna.visa(medRunda(sittande, { hands: delade, dealer: korten('A♠'), phase: 'decisions', legalActions: ['hit', 'stand', 'double', 'split'] }));
  await raden(sida).getByText('Din tur', { exact: true }).waitFor();
  const synliga = (vad: string): Promise<number> => sida.locator(vad).filter({ visible: true }).count();
  await provaVyn(sida, 'Delade händer', async () => {
    const iRaden = await synliga('[data-delning] [data-hand]'), iRutan = await synliga(`[data-ruta="${RUTA}"] [data-hand]`);
    // Telefonen har händerna i raden vid den stora handen, och datorn vid rutan.
    return [...(Math.max(iRaden, iRutan) === 3 ? [] : [`${iRaden} händer i raden och ${iRutan} vid rutan`]),
      ...await matKonsolen(sida, ['Ta kort', 'Stanna', 'Dubbla', 'Dela', 'Mer'])];
  }, sida.locator('[data-konsol] button'));

  // Försäkringen. Ta kort hade fokus och försvinner. Då får Nej det, aldrig Ja.
  await tabbaTill(sida, knappen(sida, 'Ta kort'), 'Ta kort');
  ramarna.visa(medRunda(sittande, { hands: [handen(1, ['10♠', '9♦'])], dealer: korten('A♠'), phase: 'insurance', legalActions: [] }, true));
  await raden(sida).getByText('Vill du försäkra handen?').waitFor();
  await sida.locator('[data-konsol]').getByText(/^Det kostar 25,00\skr\. /).waitFor();
  assert.equal(await fokus(sida), 'nej');
  await provaVyn(sida, 'Försäkringen', () => matKonsolen(sida, ['Ja', 'Nej', 'Mer']), sida.locator('[data-konsol] button'));

  assert.deepEqual(await sparat(), [6, 0], 'de skrivna ramarna skickar inget');
  assert.deepEqual(utanSidbytet(fel), []);
}
