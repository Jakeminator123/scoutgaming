// Husets fördel i blackjack: uträknad ur varje följd av kort som kan komma, och sedan prövad mot spelet självt.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Drag, dra, FORDEL, LEKAR, mojliga, start, synligt } from '../blackjack/index.ts';
import { froslump } from '../motor/index.ts';

// Grundstrategin: det bästa draget för varje hand mot dealerns öppna kort. En rad för varje summa, och en spalt för vart och ett av
// 2 till 9, tio och ess. K är ett kort till, S är stanna och D är dubbla. Under raderna tas alltid kort, och över dem stannar man.
const HARD: Readonly<Record<number, string>> = {
  9: 'KDDDDKKKKK', 10: 'DDDDDDDDKK', 11: 'DDDDDDDDDK', 12: 'KKSSSKKKKK', 13: 'SSSSSKKKKK', 14: 'SSSSSKKKKK', 15: 'SSSSSKKKKK', 16: 'SSSSSKKKKK',
};
const MJUK: Readonly<Record<number, string>> = {
  13: 'KKKDDKKKKK', 14: 'KKKDDKKKKK', 15: 'KKDDDKKKKK', 16: 'KKDDDKKKKK', 17: 'KDDDDKKKKK', 18: 'SDDDDSSKKK',
};

/** `oppet` är värdet på dealerns öppna kort, med 1 för ess. */
function valj(summa: number, mjuk: boolean, oppet: number, farDubbla: boolean): Drag {
  const val = (mjuk ? MJUK : HARD)[summa]?.[(oppet + 8) % 10] ?? (summa < 17 ? 'K' : 'S');
  if (val === 'D' && farDubbla) return 'dubbla';
  // Går det inte att dubbla tas ett kort, utom på mjuk 18, som är bra nog att stanna på.
  return val === 'S' || (mjuk && summa === 18 && val === 'D') ? 'stanna' : 'kort';
}

// Uträkningen. Plats 1 är essen som är kvar i skon, och plats 10 är alla kort som är värda tio.
const kvar = Array.from({ length: 11 }, (_, varde) => (varde === 0 ? 0 : varde === 10 ? 16 * LEKAR : 4 * LEKAR));
let antalKvar = 52 * LEKAR;

/** Provar varje kort som kan komma härnäst, och väger svaren efter hur troligt kortet är. */
function varjeKort(sedan: (varde: number) => number): number {
  let medel = 0;
  for (let varde = 1; varde <= 10; varde++) {
    const antal = kvar[varde]!;
    const sannolikt = antal / antalKvar;
    kvar[varde] = antal - 1;
    antalKvar--;
    medel += sannolikt * sedan(varde);
    kvar[varde] = antal;
    antalKvar++;
  }
  return medel;
}

const arBlackjack = (ett: number, annat: number): boolean => ett + annat === 11 && (ett === 1 || annat === 1);
/** `hard` är summan med varje ess som ett. */
const summan = (hard: number, ess: boolean): number => (ess && hard <= 11 ? hard + 10 : hard);

/** Spelarens netto när dealern tar sina kort: 1 är en vunnen insats och -1 en förlorad. */
function dealernTar(spelarens: number, hard: number, ess: boolean): number {
  const summa = summan(hard, ess);
  if (summa < 17) return varjeKort((varde) => dealernTar(spelarens, hard + varde, ess || varde === 1));
  return summa > 21 ? 1 : Math.sign(spelarens - summa);
}

/** Svaren från spelarenKlar. Samma kort i en annan ordning ger samma svar, så varje uppsättning räknas bara en gång. */
const raknat = new Map<string, number>();

/** Netto när spelaren är klar. Dealerns dolda kort dras först här, eftersom ordningen inte ändrar hur troligt något är. */
function spelarenKlar(spelarens: number, oppet: number, insats: number): number {
  const uppsattning = `${insats} ${oppet} ${kvar.join()}`;
  const netto = raknat.get(uppsattning) ?? varjeKort((dolt) => {
    if (arBlackjack(oppet, dolt)) return -1;
    return spelarens > 21 ? -insats : insats * dealernTar(spelarens, oppet + dolt, oppet === 1 || dolt === 1);
  });
  raknat.set(uppsattning, netto);
  return netto;
}

function spelarenTar(hard: number, ess: boolean, tvaKort: boolean, oppet: number): number {
  const summa = summan(hard, ess);
  if (summa > 21) return -1;
  const drag = summa === 21 ? 'stanna' : valj(summa, ess && hard <= 11, oppet, tvaKort);
  if (drag === 'stanna') return spelarenKlar(summa, oppet, 1);
  if (drag === 'dubbla') return varjeKort((varde) => spelarenKlar(summan(hard + varde, ess || varde === 1), oppet, 2));
  return varjeKort((varde) => spelarenTar(hard + varde, ess || varde === 1, false, oppet));
}

function rundan(forsta: number, oppet: number, andra: number): number {
  if (arBlackjack(forsta, andra)) return varjeKort((dolt) => (arBlackjack(oppet, dolt) ? 0 : 1.5));
  return spelarenTar(forsta + andra, forsta === 1 || andra === 1, true, oppet);
}

test('FORDEL är det uträknade talet, och spelet självt ger samma sak', () => {
  const fordel = -100 * varjeKort((forsta) => varjeKort((oppet) => varjeKort((andra) => rundan(forsta, oppet, andra))));
  assert.ok(Math.abs(fordel - FORDEL) < 0.005, `uträknat blev det ${fordel.toFixed(4)} procent`);

  // Det riktiga spelet med samma strategi. Fröet är fast, så provet ger samma svar varje gång.
  const slump = froslump(21);
  const rundor = 100_000;
  let netto = 0;
  let kvadrater = 0;
  for (let nr = 0; nr < rundor; nr++) {
    let { lage } = start(100, slump);
    while (lage.fas === 'spelare') {
      const { spelare, dealer } = synligt(lage);
      const oppet = dealer.mjuk ? 1 : dealer.summa;
      ({ lage } = dra(lage, valj(spelare.summa, spelare.mjuk, oppet, mojliga(lage).includes('dubbla'))));
    }
    const ett = (lage.utbetalt - lage.insats) / 100;
    netto += ett;
    kvadrater += ett ** 2;
  }
  const iSpelet = (-100 * netto) / rundor;
  const osakerhet = (100 * Math.sqrt(kvadrater / rundor)) / Math.sqrt(rundor);
  assert.ok(Math.abs(iSpelet - fordel) < 3 * osakerhet, `spelet gav ${iSpelet.toFixed(2)} procent, med osäkerheten ${osakerhet.toFixed(2)}`);
});
