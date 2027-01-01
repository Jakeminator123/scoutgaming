// Hjälpen till klickprovet av dealern vid bordet i spelaren.test.ts, i telefonens bredd: utan dealerns fil är bordet platt och går
// att spela vid, och efter en omladdning mitt i given är scenens kort sidans egna och går att läsa i båda bredderna. Given står i
// ramar som provet skriver på väg till sidan: en riktig tar 14,7 sekunder. Filen har inga egna prov. Kräver laggUtSpelen.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordshand, Bordslage, Kort } from '@scout/spel-blackjack/kontrakt/lage';
import type { Page } from 'playwright-core';
import { DEALERBORDET, laggUtDealerbordet } from '../../startprogram/dealerbordet.ts';
import { PUBLIKT } from '../../startprogram/filerna.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import type { Startat } from '../../startprogram/typer.ts';
import { type OppenSida, utanSidbytet } from '../../webblasare.ts';
import { knappen, rutan } from './handen.ts';
import { loggaInSpelaren } from './lobbyn.ts';

const RUTA = 3;
type Ram = { type: string; snapshot: Bordslage; presentation: Presentation | null };

const kortet = (shoeDraw: number, r: Kort['r'], s: Kort['s']): Kort => ({ r, s, shoeDraw });
const [FORSTA, DEALERNS, ANDRA] = [kortet(1_001, '10', '♠'), kortet(1_002, '7', '♣'), kortet(1_003, '6', '♥')];
const DOLT = 1_004;
/** Två kort till spelaren och två till dealern, varav ett dolt, i den ordning de dras. */
const HANDELSER: Presentation['events'] = [
  ...[FORSTA, ANDRA].map((card) => ({ type: 'deal', to: 'player', box: RUTA, handIndex: 0, handNr: 1, card, faceDown: false, shoeDraw: card.shoeDraw! }) as const),
  { type: 'deal', to: 'dealer', box: null, handIndex: null, handNr: null, card: DEALERNS, faceDown: false, shoeDraw: DEALERNS.shoeDraw! } as const,
  { type: 'deal', to: 'dealer', box: null, handIndex: null, handNr: null, card: null, faceDown: true, shoeDraw: DOLT } as const,
].sort((a, b) => a.shoeDraw - b.shoeDraw);

/**
 * Given är hundra gånger längre än bordets egen och började för 980 sekunder sedan. Då ligger de två första korten, och det är fyra
 * minuter kvar till nästa. Varje väntan i provet ger upp långt före det, så svaret är detsamma hur långsam datorn än är.
 */
const [LANGD, GATT] = [1_470_000, 980_000];
export const LIGGER = ['DC1', 'P4H1C1'];

/** Bordets ram med given i. Numren är högre än bordets egna, så att en ram från servern aldrig byter ut den. */
function medGiven({ snapshot, ...ram }: Ram, nr: number, startAt: number): Ram {
  const { windowId, configVersion, roomId, me, owners } = snapshot, ver = 1_000_000, endAt = startAt + LANGD;
  const hand: Bordshand = {
    box: RUTA, splitFrom: null, handNr: 1, stake: 5_000, pp: 0, tp: 0, cards: [FORSTA, ANDRA], done: false, doubled: false, insured: 0, result: null,
    sideReturn: 0, sideLabels: [],
  };
  return {
    ...ram,
    presentation: { roomId, ver, kind: 'plan', windowId, configVersion, startAt, endAt, events: HANDELSER },
    snapshot: {
      ...snapshot, version: 1_000_000 + nr, presentationVer: ver, phase: 'round', roundId: 'provrunda', serverNow: Date.now(), deadline: null,
      actionDeadline: endAt + 15_000, plan: { id: 'provplan', startAt, endAt, turnAt: endAt },
      owners: owners.map((vem, ruta) => (ruta === RUTA ? me.id : vem)), me: { ...me, seats: [RUTA] },
      round: { boxes: [hand], hands: [hand], dealer: [DEALERNS], phase: 'decisions', active: 0, holeDraw: DOLT, legalActions: ['hit', 'stand'] },
    },
  };
}

/** Ropa före sidan öppnas. Från borja() bär varje ram till sidan given, också efter en omladdning. */
export async function styrGiven(sida: Page): Promise<{ borja(): void }> {
  let startAt: number | null = null, nr = 0;
  let sista: { ram: Ram; skicka(text: string): void } | undefined;
  const text = (ram: Ram): string => JSON.stringify(startAt === null ? ram : medGiven(ram, ++nr, startAt));
  await sida.routeWebSocket(/\/shared-room\//, (sidans) => {
    sidans.connectToServer().onMessage((data) => {
      const ram = JSON.parse(String(data)) as Ram;
      if (ram.type !== 'shared-room-state') return sidans.send(data);
      sista = { ram, skicka: (ny) => sidans.send(ny) };
      sidans.send(text(ram));
    });
  });
  return {
    borja() {
      startAt = Date.now() - GATT;
      sista!.skicka(text(sista!.ram));
    },
  };
}

/** Scenens lista över kort och korten som står i sidan, lästa i samma stund och med samma namn. Listan säger inte vad som är ritat. */
export const korten = (sida: Page): Promise<{ scenen: string[]; sidans: string[] }> => sida.evaluate(() => {
  type Del = { getAttribute(namn: string): string | null; querySelectorAll(vad: string): Iterable<Del> };
  const { document } = globalThis as unknown as { document: Del & { querySelector(vad: string): Del } };
  const namnen = (del: Del, forst: string): string[] => [...del.querySelectorAll('[data-kort]')].map((_, i) => `${forst}C${i + 1}`);
  const handerna = [...document.querySelectorAll('[data-ruta]')].flatMap((ruta) => [...ruta.querySelectorAll('[data-hand]')].flatMap((hand) =>
    // Ruta 6 är plats 1, närmast skon.
    namnen(hand, `P${7 - Number(ruta.getAttribute('data-ruta'))}H${hand.getAttribute('data-hand')}`)));
  return {
    scenen: document.querySelector('[data-bord]').getAttribute('data-scenkort')!.split(' ').filter(Boolean).sort(),
    sidans: [...namnen(document.querySelector('[data-dealer]'), 'D'), ...handerna].sort(),
  };
});

/** Så många av korten som går att läsa: de är stora nog, och hörnet med valören är inte bortklippt. */
const lasbara = (sida: Page, del: string): Promise<number> => sida.evaluate((vad) => {
  type Kort = { getBoundingClientRect(): { left: number; top: number; width: number; height: number }; contains(annat: unknown): boolean };
  const { document } = globalThis as unknown as { document: { querySelectorAll(vad: string): Iterable<Kort>; elementsFromPoint(x: number, y: number): readonly unknown[] } };
  return [...document.querySelectorAll(`${vad} [data-kort]`)].filter((kort) => {
    const { left, top, width, height } = kort.getBoundingClientRect();
    return width >= 30 && document.elementsFromPoint(left + width * 0.2, top + height * 0.2).some((del) => kort.contains(del));
  }).length;
}, del);

/** Skapar en spelare hos Provbolaget och loggar in den. Sidan står sedan på webbens egen adress. */
export async function nySpelare(sida: Page, igang: Startat, namn: string): Promise<void> {
  const { adress } = igang, konto = { namn, losenord: randomBytes(18).toString('base64url') };
  const skapat = await fetch(`${adress}/api/konto/registrera?bolag=${PROVBOLAG.slug}`, {
    method: 'POST', headers: { origin: adress, 'content-type': 'application/json' }, body: JSON.stringify(konto),
  });
  assert.equal(skapat.status, 200);
  await skapat.body?.cancel();
  await loggaInSpelaren(sida, igang, konto);
}

/** Ett eget konto och ett eget spelbord, så att inget annat prov märker något. Bordet läggs ut medan kontot loggar in. */
export async function provaDealern({ sida, fel }: OppenSida, igang: Startat): Promise<void> {
  const { adress } = igang;
  await Promise.all([laggUtDealerbordet(igang), nySpelare(sida, igang, 'dealerns.bord')]);
  await sida.setViewportSize({ width: 390, height: 844 });
  const given = await styrGiven(sida), scenen = (lage: string) => sida.locator(`[data-bord][data-scen="${lage}"]`);

  // Dealerns fil kommer aldrig fram. Då är bordet platt, en ruta går att ta som vanligt, och korten kommer ändå.
  const dockans = `**${PUBLIKT}/dockor/**`;
  await sida.route(dockans, (fraga) => fraga.abort());
  await sida.goto(`${adress}/${PROVBOLAG.slug}/blackjack/${DEALERBORDET.adress}`);
  await scenen('platt').waitFor();
  await rutan(sida, RUTA).click();
  await knappen(sida, 'Lägg 50,00 kr').waitFor();
  given.borja();
  await sida.locator('[data-dealer] [data-kort]').first().waitFor();
  assert.deepEqual(await korten(sida), { scenen: [], sidans: LIGGER });

  // En omladdning mitt i given, nu med filen: scenens lista har samma kort som sidan.
  await sida.unroute(dockans);
  await sida.reload();
  await scenen('dealer').waitFor();
  assert.deepEqual(await korten(sida), { scenen: LIGGER, sidans: LIGGER });
  // I bilden är korten små. Dealerns kort och den egna handen går ändå att läsa, på telefon och på dator.
  for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    await sida.setViewportSize({ width, height });
    assert.deepEqual([await lasbara(sida, '[data-dealer]'), await lasbara(sida, '[data-stor]')], [1, 1], `${width} punkter`);
  }

  const [stoppade, andra] = [true, false].map((ja) => utanSidbytet(fel).filter((rad) => rad.includes(`${PUBLIKT}/dockor/`) === ja));
  assert.ok(stoppade!.length > 0, 'det var dealerns fil som stoppades');
  assert.deepEqual(andra, [], 'konsolen är tom så när som på den stoppade filen');
}
