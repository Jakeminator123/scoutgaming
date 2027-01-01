// Det scenen ska visa för en ram: korten som ligger vid en tid, dealerns led, och rutan som hon ska stå på. Ren kod.
//
// Tiderna är korttiders, samma som bordsvy.ts har, så att scenen och bordets egna kort aldrig säger olika. Valet av rörelser görs ur
// scenens alla rader, aldrig ur dem som har hunnit fram: då ser alla vid bordet samma.
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import type { Scenrorelse } from '@scout/innehall-scener/format';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { type Bordsbild, type Bordskort, KAST_MS, valjKlipp } from '@scout/visning-klippvaljare';
import type { Dockled } from '@scout/visning-scen3d';
import type { Scenram } from './bordslage.ts';
import { medKvittot } from './bordsvy.ts';
import { korttider } from './klocka.ts';
import { type Sak, sakerUr, VILAN } from './moment.ts';
import { type Steg, valjRorelser } from './valj-rorelse.ts';
import { vilosignal, viloslump } from './vilosignal.ts';

/** Dockans rutor per sekund. Ruta 0 är planens början. */
export const RUTOR_PER_SEKUND = 30;
/**
 * Rörelserna som byter ett kort på bordet. Filerna säger inte i vilken ruta det byts, och då hade kortet varit borta hela
 * rörelsen. De väljs därför inte: kortet ligger kvar och byts på sin tid. Ta bort undantaget när filen bär rutan.
 */
const BYTER_KORT: ReadonlySet<string> = new Set(['vand-kort', 'titta', 'dela']);

export type Scenplan = {
  /** Samma nyckel är samma plan. Då börjar dealern inte om. */
  readonly nyckel: string;
  readonly roundId: string | null;
  /** Korten som ligger på serverns tid `nu`. Medan korten samlas in är de redan borta, som på bordet. */
  kort(nu: number): readonly Bordskort[];
  /** Rutan för nu, med decimaler. Aldrig under 0. Den som spelar stannar i slutet. */
  ruta(nu: number): number;
  /** `bord` är korten före planen, och `steg` dealerns led. Kan kasta: lägg då korten direkt. */
  leden(rader: readonly Scenrorelse[]): { readonly bord: Bordsbild; readonly steg: readonly Steg<Scenrorelse>[] };
  /** Tiderna då ett kort ska ligga, turen öppnar och planen är slut, i ordning. */
  readonly tider: readonly number[];
  readonly borjan: number;
  /** Då ska allt ligga, vad dealern än har hunnit. Null när ingen väntar på henne. */
  readonly slut: number | null;
};

function korten(bord: readonly Bordskort[], saker: readonly Sak[], nu: number): readonly Bordskort[] {
  const pa = new Map(bord.map((ett) => [ett.id, ett]));
  // Bara korten har en tid. En delad hand syns direkt, som på bordet. Titten rör inte ett kort som inte är givet än.
  for (const { lagger, tar = [], syns = -Infinity } of saker) {
    if (!lagger || syns > nu || tar.some((id) => !pa.has(id))) continue;
    for (const id of tar) pa.delete(id);
    pa.set(lagger.id, lagger);
  }
  return [...pa.values()];
}

/** Ett läge utan plan: korten ligger. Den som kommer när rundan är bokförd ser dem ur kvittot, från samma tid som utfallet. */
function stilla(lage: Bordslage): Scenplan {
  const kort = (nu: number): readonly Bordskort[] =>
    sakerUr({ roomId: '', ver: 0, kind: 'plan', windowId: '', configVersion: 0, startAt: 0, endAt: 0, events: [] }, medKvittot({ lage, plan: null }, nu).lage).bord;
  return {
    nyckel: `stilla ${lage.phase} ${lage.roundId}`, roundId: lage.roundId, kort, ruta: () => 0, leden: () => ({ bord: { kort: kort(Infinity) }, steg: [] }),
    tider: lage.plan ? [lage.plan.endAt] : [], borjan: 0, slut: null,
  };
}

/**
 * Planen för ramen. `forra` är den som gällde före, och den gäller vidare när ramen inte bär en ny: avräkningen har en egen
 * presentation utan kort. Ett nytt insatsfönster samlar in det som ligger.
 */
export function scenplanen({ lage, presentation }: Scenram, forra: Scenplan | null): Scenplan {
  const oppnas = lage.phase === 'bets' && presentation?.kind === 'window';
  if (!presentation || !(oppnas || (lage.phase === 'round' && lage.round && presentation.kind === 'plan'))) {
    return forra?.slut != null && lage.phase !== 'bets' && forra.roundId === lage.roundId ? forra : stilla(lage);
  }
  const nyckel = `${presentation.kind} ${presentation.ver}`;
  if (forra?.nyckel === nyckel) return forra;
  const { startAt, endAt } = presentation;
  const ligger = oppnas ? (forra?.kort(Infinity) ?? []) : [];
  const { bord, saker } = sakerUr(presentation, lage, ligger);
  const tider = oppnas ? [] : [...korttider(presentation).map(({ syns }) => syns), lage.plan?.turnAt ?? endAt, endAt];
  return {
    nyckel, roundId: lage.roundId,
    kort: (nu) => (oppnas ? [] : korten(bord, saker, nu)),
    ruta: (nu) => Math.max(0, ((nu - startAt) * RUTOR_PER_SEKUND) / 1000),
    leden: (rader) => valjRorelser({ presentation, lage, rader: rader.filter(({ handling }) => !BYTER_KORT.has(handling)), ligger }),
    tider: [...new Set(tider)].sort((a, b) => a - b), borjan: startAt, slut: oppnas ? null : endAt,
  };
}

/** Så länge går hon från en ställning till en annan när två rörelser inte möts, i ms. Samma tid som i visning/scen3d. */
const OVERGANG_MS = 600;
/** Vägen till ett kort. Den görs precis före kortet. */
export const VAGEN_DIT: ReadonlySet<string> = new Set(['till-skon', 'dra-kort']);

/**
 * Stegen med sina filer, och `ligger`: rutan då allt som planen ändrar på bordet är gjort. En rörelse som inte kom fram är null,
 * och då glider kortet dit utan henne.
 *
 * Bara filen vet när kortet landar, så tiderna sätts här. Ett kort landar när bordets summa ändras, aldrig före: annars hade
 * bilden visat kortet eller utfallet i förväg. Hinner hon inte allt efter det landar det lite tidigare, aldrig senare. Så är det
 * när ett kort och vändningen har samma tid: då ligger kortet så länge före som handen är på väg tillbaka.
 */
export function dockleden(steg: readonly Steg<Scenrorelse>[], bakningen: (fil: string) => Bakning | null): { readonly led: readonly Dockled[]; readonly ligger: number } {
  // Var hon står när planen börjar är okänt: hon kan vara mitt i vilan.
  let star: Bakning['huvud']['till'] | null = null;
  const leden = steg.map(({ klipp, moment, lagger, tar, kast: kastas, tidigast, fart, syns }) => {
    const bakning = klipp && bakningen(klipp.fil);
    const kast = kastas || (klipp !== null && !bakning && moment.some(({ handling }) => handling === 'ge-kort'));
    if (!bakning) {
      const langd = kast && lagger ? KAST_MS / fart : 0;
      return { bakning, lagger, tar, kast, tidigast, fart, syns, vag: 0, langd, landar: langd, vagenDit: false };
    }
    const { fran, till, tider, landning, bilderPerSekund } = bakning.huvud;
    const efter = (tid: number): number => ((tid - tider[0]!) * 1000) / bilderPerSekund / fart;
    const vag = star?.namn === fran.namn && star.version === fran.version ? 0 : OVERGANG_MS, langd = efter(tider.at(-1)!);
    star = till;
    return { bakning, lagger, tar, kast, tidigast, fart, syns, vag, langd, landar: landning === null ? langd : efter(landning), vagenDit: moment.every(({ handling }) => VAGEN_DIT.has(handling)) };
  });

  // Bakifrån: `sist` är när ledet måste börja för att dess kort och alla efter det ska ligga i tid.
  let nasta = Infinity;
  const led = leden.toReversed().map(({ vag, langd, landar, syns, vagenDit, tidigast, ...resten }) => {
    // En ms till godo, så att en avrundning aldrig gör kortet sent.
    const sist = Math.min(syns === null ? Infinity : syns - landar - 1, nasta - langd);
    nasta = sist - vag;
    // Ett kort börjar så sent det går, och vägen dit precis före kortet. Annat börjar när planen säger.
    const borjar = syns !== null || (vagenDit && sist < Infinity) ? sist : Math.min(tidigast, sist);
    return { ...resten, tidigast: Math.max(0, Math.floor(borjar)) };
  }).toReversed();

  let [nu, ligger] = [0, 0];
  for (const [i, { vag, langd, landar, lagger, tar }] of leden.entries()) {
    nu = Math.max(nu + vag, led[i]!.tidigast);
    if (lagger || tar.length > 0) ligger = nu + (lagger ? landar : langd);
    nu += langd;
  }
  return { led, ligger: Math.ceil((ligger * RUTOR_PER_SEKUND) / 1000) + 1 };
}

/**
 * Vilan som passar nu. Mellan rundor får hon variera. Medan någon satsar eller väljer, och när en hand är klar, står hon i
 * förvalet, så att inget drar blicken från bordet. Null när scenen inte har någon vila.
 */
export function vilan(rader: readonly Scenrorelse[], lage: Bordslage, nu: number): Scenrorelse | null {
  const signal = vilosignal(lage, nu);
  const bland = signal === 'ledig' || signal === 'lang' ? rader : rader.filter(({ val }) => val === 'forval');
  const moment = { nr: 0, handling: 'vila', mal: {}, fran: VILAN, till: VILAN, tidigast: nu, klar: nu };
  return valjKlipp([moment], bland, viloslump(lage, nu))[0]?.klipp ?? null;
}
