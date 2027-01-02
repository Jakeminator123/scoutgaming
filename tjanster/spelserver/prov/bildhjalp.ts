// Ett bord i minnet med bordsbilden på: den riktiga tjänsten, körningen och koordinatorn. Bara databasen, sessionen och vägen
// till Sprites är låtsade. Klockan, varven och timrarna går när provet säger det.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { FORSTA_VANTAN_MS, type Glomska, GLOMSKAN_SYNS_MS, type Glomskeko, type Glomskerad } from '@scout/grund-spelbord';
import type { Koordinator } from '@scout/grund-spelbord/portar';
import { ID } from '@scout/prov-fixtur';
import { provversion, skapaMinneslager } from '@scout/prov-fixtur/bordslager';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Atgard, Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { type Bordsbild, type Fas, type Kort, provaBordsbild } from '@scout/tjanster-sprites/kontrakt';
import { type Kanaldelar, skapaKanaltjanst } from '../kanal/tjanst.ts';
import { skapaLogg } from '../logg.ts';
import { speltyp } from '../spellista.ts';
import type { Glomskesvar } from '../glomska/kommandot.ts';
import type { Spritesval } from '../typer.ts';
import { bindningen, kommandoId, latsadTid, PUBLIK, spelaren, tills, varv } from './hjalp.ts';

export const SPRITES: Spritesval = {
  adress: 'https://sprites.example.test', nyckel: 'provnyckel-'.repeat(4), referenshemlighet: 'provhemlighet-'.repeat(3),
};
export const DEALERN = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d';
export const klart = (): Response => Response.json({ klart: true });

/** Det Sprites svarar på en bild. Ett löfte som aldrig blir klart är en mottagare som tiger. */
export type Svara = (bilden: Bordsbild) => Response | Promise<Response>;
/** Som fetch: anropet tar slut när det avbryts, vad mottagaren än gör. */
export const somFetch = (svar: Response | Promise<Response>, signal: AbortSignal): Promise<Response> =>
  Promise.race([svar, new Promise<never>((_, fall) => signal.addEventListener('abort', () => fall(signal.reason), { once: true }))]);

/** Bolaget bakom varje bord. De två borden hör till var sitt bolag och har samma dealer. */
export const BOLAGEN: Readonly<Record<string, string>> = { [ID.bord.oppet]: ID.bolag.a, [ID.bord.pausat]: ID.bolag.b };

/** Svarar på utkorgens mottagare och på frågan om bordets bolag, som är allt tjänsten frågar poolen om här. */
function minnespool(): Databaspool {
  const rader = new Map<unknown, Record<string, unknown>>();
  const query = async (sql: string, varden: readonly unknown[] = []) => {
    const [id, ver, fingerprint, body] = varden;
    if (sql.includes('INTO play.presentation_receiver')) rader.set(id, { ver, fingerprint, body });
    const rad = sql.startsWith('SELECT') && sql.includes('play.presentation_receiver') ? rader.get(id)
      : sql.includes('FROM play.tables') ? { bordId: id, spelId: ID.spel.oppet, bolagId: BOLAGEN[id as string] } : undefined;
    return { rows: rad ? [rad] : [], rowCount: null, command: sql };
  };
  return { query, connect: async () => ({ query, release: () => {} }), end: async () => {} } as unknown as Databaspool;
}

/** Kön i minnet. Den överlever tjänsten, så att provet kan starta en ny mot samma kö. Den riktiga provas i grund/spelbord. */
export function minnesko(nu: () => number) {
  type Korad = Glomskerad & { forsok: number; nasta: number | null; gjord: number | null };
  const rader = new Map<string, Korad>();
  const nyckel = ({ spelare, hos }: Glomska): string => JSON.stringify([spelare, hos]);
  const ko: Glomskeko = {
    async lagg({ spelare, hos }) {
      const forra = rader.get(nyckel({ spelare, hos }));
      const vantar = forra !== undefined && forra.nasta !== null;
      const rad = { spelare, hos, skriven: Math.max(nu(), (forra?.skriven ?? 0) + 1), forsok: vantar ? forra.forsok : 0, nasta: vantar ? forra.nasta : nu(), gjord: null };
      rader.set(nyckel(rad), rad);
      return { ...rad };
    },
    async ta() {
      const [rad] = [...rader.values()].filter(({ nasta }) => nasta !== null && nasta <= nu()).sort((a, b) => a.skriven - b.skriven);
      if (!rad) return null;
      rad.nasta = nu() + FORSTA_VANTAN_MS * 2 ** rad.forsok++;
      return { ...rad };
    },
    async klar(tagen) {
      const rad = rader.get(nyckel(tagen));
      if (rad?.skriven === tagen.skriven) Object.assign(rad, { nasta: null, gjord: nu() });
    },
    async vanta(tagen, ms) {
      const rad = rader.get(nyckel(tagen));
      if (rad && rad.nasta !== null) rad.nasta = nu() + ms;
    },
    nya: async () => [...rader.values()].filter(({ skriven }) => skriven > nu() - GLOMSKAN_SYNS_MS).map((rad) => ({ ...rad })),
    gjorda: async () => [...rader.values()].filter(({ gjord }) => gjord !== null && gjord > nu() - GLOMSKAN_SYNS_MS).map((rad) => ({ ...rad })),
    async stada() {
      for (const [en, { gjord }] of rader) if (gjord !== null && gjord <= nu() - GLOMSKAN_SYNS_MS) rader.delete(en);
    },
  };
  return { ko, rader: () => [...rader.values()], vantar: () => [...rader.values()].filter(({ nasta }) => nasta !== null).length };
}
export type Minnesko = ReturnType<typeof minnesko>;

export type Bildval = Readonly<{
  sprites?: Spritesval | null;
  /** Det Sprites svarar. Förval: bilden är mottagen. */
  svara?: Svara;
  lasVersionensDealer?: Kanaldelar['lasVersionensDealer'];
  /** Det Sprites svarar på en glömska. Förval: den är gjord. */
  glom?: (vag: string, kropp: unknown) => Response | Promise<Response>;
  /** Något som ändrar kön, för ett prov där databasen faller eller väntar. */
  medKo?: (ko: Glomskeko) => Glomskeko;
  /** En server till mot samma bord, kö och klocka: efter en omstart, eller bredvid den förra. */
  bredvid?: Readonly<{ tid: ReturnType<typeof latsadTid>; minnet: ReturnType<typeof skapaMinneslager>; kon: Minnesko }>;
  /** Visningsnamnet per konto. Förval: Provperson A, B och så vidare. */
  namn?: Readonly<Record<string, string>>;
}>;

export async function bildbord(t: TestContext, val: Bildval = {}) {
  const tid = val.bredvid?.tid ?? latsadTid(t);
  const minnet = val.bredvid?.minnet ?? skapaMinneslager({ bord: Object.keys(BOLAGEN).map((id) => ({ id, versioner: [provversion()] })) });
  /** Kropparna som de gick över dörren, och bilderna som de blir efter kontraktets prövning. */
  const kroppar: string[] = [];
  const bilder: Bordsbild[] = [];
  const logg: string[] = [];
  const kon = val.bredvid?.kon ?? minnesko(tid.nu);
  /** Glömskorna som de gick över dörren. */
  const glomskor: { vag: string; kropp: unknown; vid: number }[] = [];
  let timer: (() => void) | null = null;
  let koordinator: Koordinator | undefined;

  const hamta: typeof fetch = async (adress, init) => {
    const kropp = String(init!.body);
    const vag = String(adress).slice(SPRITES.adress.length);
    if (vag !== '/bordsbild') {
      glomskor.push({ vag, kropp: JSON.parse(kropp), vid: tid.nu() });
      return somFetch((val.glom ?? klart)(vag, JSON.parse(kropp)), init!.signal!);
    }
    kroppar.push(kropp);
    const bilden = provaBordsbild(JSON.parse(kropp));
    assert.ok(bilden.ok, bilden.ok ? '' : bilden.fel);
    assert.ok(bilden.varde.skickad <= tid.nu() && bilden.varde.synligFran <= tid.nu(), 'en bild skickas aldrig före det som den visar');
    bilder.push(bilden.varde);
    return somFetch((val.svara ?? klart)(bilden.varde), init!.signal!);
  };
  const typ = speltyp('blackjack');
  const pool = minnespool();
  const tjanst = skapaKanaltjanst({
    kanal: { pool, ursprung: PUBLIK }, pool, slump: deterministicRandom('bordsbilden'), klocka: tid, commit: null, karnsumma: null,
    typ: { ...typ, skapaKoordinator: (beroenden) => (koordinator = typ.skapaKoordinator(beroenden)) },
    logga: skapaLogg({ skriv: (rad) => logg.push(rad), nu: tid.nu }),
    sprites: val.sprites === undefined ? SPRITES : val.sprites,
  }, {
    provaBindning: async (_db, aktor, bordId) => bindningen({ aktor: aktor as ReturnType<typeof spelaren>, bordId }),
    gallerFortfarande: async () => {},
    skapaAnslutning: () => ({ uppgradera: () => assert.fail('ingen ansluter i provet'), stang: async () => {} }),
    korningsdelar: {
      store: minnet, provaSchema: async () => {}, clearTimer: () => (timer = null),
      setTimer: (gor) => (timer = gor),
    },
    lasVersionensDealer: val.lasVersionensDealer ?? (async () => DEALERN),
    bildtider: { hamta }, glomsketider: { hamta }, skapaGlomskeko: () => (val.medKo ?? ((ko) => ko))(kon.ko),
  });
  t.after(() => tjanst.stang());

  async function varvet(): Promise<void> {
    await tills(() => timer !== null, 'klockans nästa varv');
    const gor = timer!;
    timer = null;
    gor();
    await tills(() => timer !== null, 'varvets slut');
    await varv();
  }
  await tjanst.starta();
  await varvet();

  let nummer = 0;
  type Vid = { bordId?: string };
  const lage = async (vem: string, { bordId = ID.bord.oppet }: Vid = {}): Promise<Bordslage> =>
    typ.synligtLage(await koordinator!.snapshot(bordId, vem), { bordId, spelareId: vem });
  const heter = (vem: string): string => val.namn?.[vem] ?? `Provperson ${'ABCD'[Object.values(ID.spelare).indexOf(vem as never)] ?? 'X'}`;
  async function skicka(vem: string, op: string, falt: Record<string, unknown> = {}, { bordId = ID.bord.oppet }: Vid = {}): Promise<Kommandosvar> {
    const aktor = spelaren({ kontoId: vem, namn: heter(vem) });
    const svar = await tjanst.kommando(aktor, bordId, { op, commandId: kommandoId(++nummer), ...falt }, new AbortController().signal);
    await varv();
    return svar;
  }
  async function glom(vem: string, vad: string, { bordId = ID.bord.oppet, ...falt }: Vid & Record<string, unknown> = {}): Promise<Glomskesvar> {
    const svar = await tjanst.glom(spelaren({ kontoId: vem, namn: heter(vem) }), bordId, { op: 'glom', vad, ...falt });
    await varv();
    return svar;
  }
  /** Går fram i kvartssekunder, med ett varv efter varje. */
  async function ga(ms: number): Promise<void> {
    for (let gatt = 0; gatt < ms; gatt += 250) {
      tid.stega(250);
      await varvet();
    }
  }
  /** Går fram tills villkoret stämmer. */
  async function till(villkor: () => boolean | Promise<boolean>, vad = 'villkoret'): Promise<void> {
    for (let steg = 0; steg < 240; steg++) {
      if (await villkor()) return;
      await ga(250);
    }
    throw new Error(`${vad} uppfylldes aldrig.`);
  }

  return {
    tid, minnet, kroppar, bilder, logg, tjanst, kontroll: minnet.provkontroll, lage, skicka, varvet, ga, till, kon, glomskor, glom,
    /** Går fram tills den senaste bilden har fasen. */
    tillFasen: (fas: Fas): Promise<void> => till(() => bilder.at(-1)?.fas === fas, `bilden av ${fas}`),
    /** Spelaren tar platserna. */
    async satt(vem: string, platser: readonly number[], vid?: Vid): Promise<void> {
      const { seatGen, me } = await lage(vem, vid);
      await skicka(vem, 'join', { memberGen: me.memberGen, seats: platser, seatGens: Object.fromEntries(platser.map((plats) => [plats, seatGen[plats]])) }, vid);
    },
    async satsa(vem: string, plats: number, chip = 10_000, vid?: Vid): Promise<void> {
      await skicka(vem, 'bet', { windowId: (await lage(vem, vid)).windowId, seat: plats, field: 'main', chip }, vid);
    },
    async klar(vem: string, vid?: Vid): Promise<void> {
      await skicka(vem, 'ready', { windowId: (await lage(vem, vid)).windowId }, vid);
    },
    async gor(vem: string, action: Atgard, vid?: Vid): Promise<void> {
      const { round, roundId, turnSeq } = await lage(vem, vid);
      await skicka(vem, 'act', { roundId, turnSeq, box: round!.hands[round!.active]!.box, handIndex: round!.active, action }, vid);
    },
    async forsakra(vem: string, take: boolean): Promise<void> {
      await skicka(vem, 'insurance', { roundId: (await lage(vem)).roundId, phase: 'insurance', take });
    },
    /** Lägger korten överst i skon, i den ordning de dras: spelarens, dealerns öppna, spelarens, dealerns dolda och resten. */
    laggSko(korten: readonly Kort[], { bordId = ID.bord.oppet }: Vid = {}): void {
      minnet.provkontroll.mutateRoom(bordId, (rad) => {
        const { cards } = (rad as { game: { shoe: { cards: unknown[] } } }).game.shoe;
        cards.splice(-korten.length, korten.length, ...korten.map((kort, nr) => ({ r: kort.slice(0, -1), s: kort.at(-1), serial: 900 + nr })).reverse());
      });
    },
    senaste: (): Bordsbild => bilder.at(-1)!,
    faserna: (): string[] => bilder.map(({ fas }) => fas).filter((fas, nr, alla) => fas !== alla[nr - 1]),
  };
}
export type Bildbord = Awaited<ReturnType<typeof bildbord>>;
