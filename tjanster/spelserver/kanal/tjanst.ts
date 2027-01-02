// Bordens kanal: livslängden, kommandona, notiserna efter commit, hälsan och stängningen.
//
// Ett kommando sparas av koordinatorns egen enhet, aldrig i en yttre transaktion. Före dess COMMIT är ett fel ett fel. Efter
// den är kommandot gjort, vad som än händer: varje fel blir då bordet_otillgangligt, 503, och samma commandId ger det
// sparade svaret. Ett nej hade sagt till klienten att pengarna inte rördes.
import { AsyncLocalStorage } from 'node:async_hooks';
import { type Databaspool, SakertFel } from '@scout/grund-databas';
import type { BolagsAktor, Kanal, SpelarAktor } from '@scout/grund-konton/kanal';
import { lasVersionensDealer } from '@scout/grund-publicering';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import {
  type Bordskorning, BordskorningsFel, type Bordslager, type Korningsdelar, type Lasplan, lasBord, lasSkounderlag, skapaBordskorning,
  skapaGlomskeko,
} from '@scout/grund-spelbord';
import type { Bordskommando, Felkod, Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Skobevissvar } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { type Bokval, skapaBokforingskontroll } from '../bokkontroll.ts';
import { type Bildtider, skapaBordsbilder } from '../bordsbild/bordsbilder.ts';
import { skapaGlomskan } from '../glomska/glomskan.ts';
import { type Glomskesvar, tolkaGlomska } from '../glomska/kommandot.ts';
import type { Sandartider } from '../glomska/sandaren.ts';
import { felkod } from '../logg.ts';
import type { Kanaltjanst, Klocka, Logga, Speltyp, Spritesval } from '../typer.ts';
import { type Anslutningstak, skapaAnslutning } from './anslutning.ts';
import { arBolagetsBord } from './bolagsbord.ts';
import { type Kanaltider, skapaBordskanal } from './bordskanal.ts';
import { behorig, gallerFortfarande, type Kommandobevis, provaBindning, TilltradeFel } from './tilltrade.ts';

/** Bara prov: låtsade portar och egna tider. Ingen tjänst får använda det. */
export type Kanaldelar = Readonly<{
  skapaKorning: typeof skapaBordskorning;
  /** Körningens eget andra argument. */
  korningsdelar: Korningsdelar;
  skapaAnslutning: typeof skapaAnslutning;
  skapaBordskanal: typeof skapaBordskanal;
  provaBindning: typeof provaBindning;
  gallerFortfarande: typeof gallerFortfarande;
  lasSkounderlag: typeof lasSkounderlag;
  arBolagetsBord: typeof arBolagetsBord;
  tak: Partial<Anslutningstak>;
  tider: Partial<Kanaltider>;
  bokval: Partial<Bokval>;
  skapaBordsbilder: typeof skapaBordsbilder;
  lasVersionensDealer: typeof lasVersionensDealer;
  bildtider: Partial<Bildtider>;
  skapaGlomskeko: typeof skapaGlomskeko;
  glomsketider: Partial<Sandartider>;
}>;

const DELAR: Kanaldelar = {
  skapaKorning: skapaBordskorning, korningsdelar: {}, skapaAnslutning, skapaBordskanal, provaBindning, gallerFortfarande, lasSkounderlag,
  arBolagetsBord, tak: {}, tider: {}, bokval: {}, skapaBordsbilder, lasVersionensDealer, bildtider: {},
  skapaGlomskeko, glomsketider: {},
};

/**
 * Ett varv som har pågått så här länge räknas som hängt. Ett friskt varv tar millisekunder, och väntar det på ett lås ger
 * databasen upp efter 5 s. Poolen bryter en fråga utan svar först efter 18 s, och till dess har varvet varken lyckats eller fallit.
 */
const LANGSTA_VARV_MS = 10_000;
/** Läsningar av skobevis som får vänta på sin tur. Sedan 503. */
const SKOBEVIS_I_KO = 8;

/** Kommandot som koden står i, och om det är sparat. */
const kommandot = new AsyncLocalStorage<{ sparat: boolean }>();

/** Samma lager, som märker kommandot när enheten har gjort COMMIT. Svaret läses efteråt, och bara märket skiljer felen åt. */
function medMarke(lager: Bordslager): Bordslager {
  const runLocked = lager.runLocked as (plan: Lasplan, slag: string, gor: (enhet: never) => Promise<unknown>) => Promise<unknown>;
  const markt: typeof runLocked = async (plan, slag, gor) => {
    const svar = await runLocked(plan, slag, gor);
    const steg = kommandot.getStore();
    if (steg && slag === 'kommando') steg.sparat = true;
    return svar;
  };
  return { ...lager, runLocked: markt as Bordslager['runLocked'] };
}

/** En paus gäller alla spelarens bord. Listan stannar på servern. */
function bordenI(resultat: unknown): readonly string[] {
  const { rooms } = Object(resultat) as { rooms?: unknown };
  return Array.isArray(rooms) ? rooms.filter((bordId) => typeof bordId === 'string') : [];
}

/** Öppnar ingen port och stänger aldrig poolen. */
export function skapaKanaltjanst(
  val: {
    kanal: Kanal;
    pool: Databaspool;
    typ: Speltyp;
    slump: RandomPort;
    klocka: Klocka;
    logga: Logga;
    commit: string | null;
    karnsumma: string | null;
    /** Utan den byggs ingen bordsbild, ingen glömska skickas, och inget läses för dem. */
    sprites?: Spritesval | null;
  },
  delar: Partial<Kanaldelar> = {},
): Kanaltjanst {
  const { kanal, pool, typ, slump, klocka, commit, karnsumma } = val;
  const del: Kanaldelar = { ...DELAR, ...delar };
  /** En mätning får aldrig ändra ett sparat kommando. */
  const logga: Logga = (handelse) => {
    try {
      val.logga(handelse);
    } catch {
      // Raden är borta. Svaret och klockan påverkas inte.
    }
  };

  let lage: 'ny' | 'startar' | 'igang' | 'stangd' = 'ny';
  let startar: Promise<void> | null = null;
  let stangs: Promise<void> | null = null;
  const livet = new AbortController();
  const pagar = new Set<Promise<void>>();

  /** Stängningen väntar in allt som går mot databasen, också det som anroparen har gett upp: poolen stängs efteråt. */
  function folj<T>(arbete: () => Promise<T>): Promise<T> {
    const lofte = arbete();
    const klart: Promise<void> = lofte.then(() => {}, () => {}).then(() => void pagar.delete(klart));
    pagar.add(klart);
    return lofte;
  }
  /**
   * En läsning åt kanalen. Den avbryts när tjänsten stängs, och ett svar som kommer efter det släpps aldrig ut.
   *
   * Att klockan har fallit stoppar den inte, till skillnad från kravOppet(). Den som redan är inne ser det sparade, nekas så
   * fort tillträdet är borta och räknas som närvarande. Annars hade ett kort databasfel stängt anslutningarna. Efter två
   * minuter hade klockan dessutom sett alla som borta: händerna stannar då av sig själva, och platserna släpps.
   */
  function lasning<T>(avbryt: AbortSignal, las: () => Promise<T>): Promise<T> {
    const prova = (): void => {
      livet.signal.throwIfAborted();
      avbryt.throwIfAborted();
    };
    return folj(async () => {
      prova();
      const svar = await las();
      prova();
      return svar;
    });
  }

  // Notiserna ------------------------------------------------------------------------------------------------------------
  // En notis är bara en vink: lyssnaren läser själv det som är sparat, i bakgrunden och med kanalens egen tidsgräns. Klockan
  // väntar på det som vidCommit och vidFel lämnar tillbaka, så de svarar direkt och lämnar aldrig tillbaka ett löfte.

  function sagTill(vad: () => void): void {
    if (lage !== 'igang') return;
    try {
      vad();
    } catch (fel) {
      logga({ slag: 'korning_fel', kod: 'notis_fel', bordId: null, orsak: felkod(fel) });
    }
  }
  /** Efter commit, aldrig vid ett omförsök. En anmäld väntan syns inte i något läge. */
  function sagTillOm(op: Bordskommando['op'], bordId: string, lasta: readonly string[], resultat: unknown, presentationVer?: number): void {
    if (op === 'wait') return;
    sagTill(() => {
      // Är presentationen ny väntar kanalen på observationen, som kommer i samma varv som leveransen.
      bordskanal.sparat(bordId, { presentationVer });
      bordskanal.spelareAndrad(lasta, { utom: bordId });
      if (op === 'pause') for (const annat of bordenI(resultat)) if (annat !== bordId) bordskanal.sparat(annat);
    });
    // Ett annat bord som en paus ändrade syns i varvets observation.
    sagTill(() => bordsbilder?.andrat(bordId));
  }

  /** Borden där klockan har ändrat något under varvet. De läses om när varvet har levererat presentationen. */
  const tickade = new Set<string>();
  /** Bordens versioner vid det förra varvet. */
  const sedda = new Map<string, number>();
  /** Lagrets läsning, som koordinatorn får den: saldot läses där läget läser det. */
  let bordslasning: Bordslager['read'] | undefined;
  const korning: Bordskorning = del.skapaKorning({
    pool, klocka, slump, behorig,
    skapaKoordinator: (beroenden) => {
      bordslasning = beroenden.store.read;
      return typ.skapaKoordinator({ ...beroenden, store: medMarke(beroenden.store) });
    },
    oversatt: typ.oversattPresentation,
    harLyssnare: (bordId) => bordskanal.harLyssnare(bordId),
    vidCommit({ bordId, spelare }) {
      tickade.add(bordId);
      sagTill(() => bordskanal.spelareAndrad(spelare, { utom: bordId }));
    },
    // Ser också det som en annan server har sparat. Versionen är från varvets början, före klockans egna händelser.
    vidObservation({ bordId, version, presentationVer }) {
      const tickad = tickade.delete(bordId);
      const andrat = sedda.get(bordId) !== version;
      sagTill(() => {
        sedda.set(bordId, version);
        bordskanal.observerat({ bordId, version, presentationVer });
        if (tickad) bordskanal.sparat(bordId);
        // En annan server säger bara till sina egna lyssnare. Spelarna vid bordet kan lyssna här vid andra bord, och varje
        // ändring av ett saldo sparas tillsammans med en ny version av ett bord.
        if (andrat) bordskanal.annatBordAndrat(bordId);
      });
      sagTill(() => (andrat || tickad ? bordsbilder?.andrat(bordId) : bordsbilder?.observerat(bordId)));
    },
    vidFel({ kod, bordId, fel }) {
      logga({ slag: 'korning_fel', kod, bordId, orsak: felkod(fel) });
    },
  }, del.korningsdelar);

  // Bilden till Sprites ------------------------------------------------------------------------------------------------------
  // Den ser samma urval som spelarna, aldrig ett rått läge, och ingen väntar på den.

  const forBilden = <T>(las: () => Promise<T>): Promise<T> => lasning(livet.signal, las);
  const synligtFor = (bordId: string, spelareId: string) => forBilden(async () => typ.synligtLage(await korning.lage(bordId, spelareId), { bordId, spelareId }));
  const dealernVid = (bordId: string, spelversion: number) => forBilden(async () => {
    const bord = await lasBord(pool, bordId);
    if (!bord) throw new SakertFel('saknas', 404);
    return { bolagId: bord.bolagId, dealerId: await del.lasVersionensDealer(pool, bord.spelId, spelversion) };
  });
  function skapaSpritesdelarna(sprites: Spritesval) {
    const ko = del.skapaGlomskeko(pool);
    const bilderna = del.skapaBordsbilder({
      sprites, klocka, logga, lage: synligtFor, dealern: dealernVid,
      medlemmar: (bordId) => forBilden(async () => (await bordslasning?.members(bordId, { activeOnly: true }) ?? []).map(({ actorId }) => actorId)),
      presentation: (bordId) => forBilden(async () => typ.synligPresentation(await korning.presentation(bordId), bordId)),
      glomda: () => forBilden(() => ko.nya()),
    }, del.bildtider);
    const glomskan = skapaGlomskan({
      sprites, klocka, logga, ko, bilderna,
      // Bolaget och dealern kommer ur bordet, aldrig ur begäran.
      async dealern(aktor, bordId) {
        await del.provaBindning(pool, aktor, bordId, typ.slag);
        const { owners, configVersion } = await synligtFor(bordId, aktor.kontoId);
        if (!owners.includes(aktor.kontoId)) throw new SakertFel('NOT_SEATED', typ.felkoder.NOT_SEATED);
        const { bolagId: bolag, dealerId: dealer } = await dealernVid(bordId, configVersion);
        return dealer === null ? null : { bolag, dealer };
      },
    }, del.glomsketider);
    return { bordsbilder: bilderna, glomskan };
  }
  const { bordsbilder, glomskan } = val.sprites ? skapaSpritesdelarna(val.sprites) : { bordsbilder: null, glomskan: null };

  // Kanalen ----------------------------------------------------------------------------------------------------------------

  const bordskanal = del.skapaBordskanal({
    klocka, logga,
    galler: (bindning, avbryt) => lasning(avbryt, () => del.gallerFortfarande(pool, bindning, typ.slag)),
    las: ({ bordId, aktor: { kontoId: spelareId } }, avbryt) => lasning(avbryt, async () => {
      const [ratt, presentation] = await Promise.all([
        folj(() => korning.lage(bordId, spelareId)), folj(() => korning.presentation(bordId)),
      ]);
      return { lage: typ.synligtLage(ratt, { bordId, spelareId }), presentation: typ.synligPresentation(presentation, bordId) };
    }),
    narvarande: ({ bordId, aktor }) => lasning(livet.signal, () => korning.narvarande(bordId, aktor.kontoId)),
    saldo: ({ aktor }, avbryt) => lasning(avbryt, async () => {
      if (!bordslasning) throw new BordskorningsFel('inte_igang');
      return bordslasning.available(aktor.kontoId);
    }),
  }, del.tider);

  const anslutning = del.skapaAnslutning({
    kanal, klocka, logga,
    prova: (aktor, bordId, avbryt) => lasning(avbryt, async () => {
      kravOppet();
      return del.provaBindning(pool, aktor, bordId, typ.slag);
    }),
    koppla(ws, bindning, anslutningId) {
      bordskanal.anslut(ws, bindning, anslutningId);
      sagTill(() => bordsbilder?.heter(bindning.aktor));
      // När alla bord vilar och ingen lyssnar går varven glest.
      korning.vack();
    },
  }, del.tak);

  // Antagningen och hälsan --------------------------------------------------------------------------------------------------

  function klar(): boolean {
    const { lage: korningens, failed, varvSedan } = korning.halsa();
    if (lage !== 'igang' || korningens !== 'running' || failed) return false;
    // Ett varv som väntar på databasen har inte fallit än. Under tiden avräknas ingen runda, så inga insatser tas emot.
    return varvSedan === null || klocka.nu() - varvSedan < LANGSTA_VARV_MS;
  }
  /** Stängd före start, under stopp, och när klockan har fallit eller hänger, tills ett varv har lyckats. Då är inget gjort. */
  function kravOppet(): void {
    if (!klar()) throw new BordskorningsFel('inte_igang');
  }

  async function kommando(aktor: SpelarAktor, bordId: string, kropp: unknown, avbryt: AbortSignal): Promise<Kommandosvar> {
    kravOppet();
    const indata = typ.tolkaKommando(bordId, kropp);
    const { op } = indata;
    const { kontoId: spelareId } = aktor;
    const steg = { sparat: false };
    let bevis: Kommandobevis | null = null;
    let ratt: Awaited<ReturnType<Bordskorning['kommando']>> | null = null;
    const borjan = performance.now();
    try {
      const bindning = await del.provaBindning(pool, aktor, bordId, typ.slag);
      avbryt.throwIfAborted();
      sagTill(() => bordsbilder?.heter(aktor));
      const provad = performance.now();
      const authority: Kommandobevis = { bindning, slag: typ.slag, avbryt, lasta: [], nekad: null };
      bevis = authority;
      ratt = await kommandot.run(steg, () => korning.kommando({ spelareId, authority }, indata));
      const svar = typ.synligtSvar(ratt, { bordId, spelareId });
      if (!svar.replay) sagTillOm(op, bordId, bevis.lasta, ratt.result, svar.snapshot.presentationVer);
      logga({
        slag: 'kommando', op, provaMs: Math.round(provad - borjan), transaktionMs: Math.round(performance.now() - provad),
        omforsok: svar.replay,
      });
      return svar;
    } catch (fel) {
      if (steg.sparat) {
        // Den som skickade får inget svar, men de andra ska se det som är sparat. Körningen såg bara felet och väcktes inte.
        if (!ratt?.replay) {
          korning.vack();
          sagTillOm(op, bordId, bevis?.lasta ?? [], ratt?.result);
        }
        logga({ slag: 'kommando_fel', op, kod: felkod(fel), status: 503, efterCommit: true });
        throw new SakertFel('bordet_otillgangligt', 503, { orsak: fel });
      }
      // Koordinatorn säger bara AUTHORITY_REJECTED. Skälet är detsamma som vid den första prövningen.
      const nej = bevis?.nekad ?? fel;
      const kod = felkod(nej);
      const status = nej instanceof TilltradeFel ? nej.status : Object.hasOwn(typ.felkoder, kod) ? typ.felkoder[kod as Felkod] : 503;
      // Ett nej till spelaren loggas inte: då hade många nej kunnat tränga undan raderna om serverns egna fel.
      if (status >= 500 && !avbryt.aborted) logga({ slag: 'kommando_fel', op, kod, status, efterCommit: false });
      throw nej;
    }
  }

  /** Rör aldrig rundan eller saldot, så klockans hälsa prövas inte. */
  async function glom(aktor: SpelarAktor, bordId: string, kropp: unknown): Promise<Glomskesvar> {
    const vad = tolkaGlomska(kropp);
    if (!glomskan) return { op: 'glom', utfall: 'avstangd' };
    if (lage !== 'igang') throw new BordskorningsFel('inte_igang');
    try {
      return await glomskan.begar(aktor, vad, bordId);
    } catch (fel) {
      // Ett nej till spelaren loggas inte, som för de andra kommandona.
      const { status = 503 } = Object(fel) as { status?: number };
      if (status >= 500) logga({ slag: 'glomska_fel', orsak: 'begaran', kod: felkod(fel), form: vad === 'dealern' ? 'hos_dealern' : 'helt' });
      throw fel;
    }
  }

  let skobevisen = 0;
  let forraSkobeviset: Promise<unknown> = Promise.resolve();
  /**
   * Ett skobevis åt gången i hela processen, chefens och bolagens tillsammans. Underlaget bär alla bords kedja och är tungt.
   * Utan kön hade ett bolags läsare kunnat ta poolens alla anslutningar från spelarnas kommandon och bordens klocka.
   */
  function iTur<T>(las: () => Promise<T>): Promise<T> {
    if (skobevisen > SKOBEVIS_I_KO) return Promise.reject(new SakertFel('bordet_otillgangligt', 503));
    skobevisen += 1;
    const svar = forraSkobeviset.then(las).finally(() => void (skobevisen -= 1));
    forraSkobeviset = svar.catch(() => {});
    return svar;
  }

  /** Bara utfallet av prövningen och skornas rader. Kedjan, som bär alla bord, lämnar aldrig servern. */
  function skobevis(bordId: string, skoId: string | null): Promise<Skobevissvar | null> {
    return iTur(async () => {
      // Prövas när turen har kommit: stängs tjänsten under väntan läses inget.
      if (lage !== 'igang') throw new BordskorningsFel('inte_igang');
      const underlag = await del.lasSkounderlag(pool, bordId, skoId ?? undefined);
      if (!underlag) return null;
      return {
        skor: underlag.skor.map(({ shoeId, commitment, openedAt, closedAt }) => ({ skoId: shoeId, commitment, oppnad: openedAt, stangd: closedAt })),
        vald: underlag.vald ? typ.provaSkobevis(underlag, bordId) : null,
      };
    });
  }

  /**
   * Gränsen först: vid ett nej läses ingen sko, och svaret är detsamma som för ett bord som inte finns. Den prövas före kön,
   * så den som nekas tar aldrig någons plats.
   */
  async function bolagsbevis(aktor: BolagsAktor, bordId: string, skoId: string | null): Promise<Skobevissvar | null> {
    if (lage !== 'igang') throw new BordskorningsFel('inte_igang');
    return (await del.arBolagetsBord(pool, aktor, bordId)) ? skobevis(bordId, skoId) : null;
  }

  const bokforingen = skapaBokforingskontroll({ pool, klocka, logga }, del.bokval);

  // Livslängden ------------------------------------------------------------------------------------------------------------

  /** En gång. Faller starten, eller stängs tjänsten under tiden, är den stängd för gott. */
  function starta(): Promise<void> {
    if (startar && lage !== 'stangd') return startar;
    if (lage !== 'ny') return Promise.reject(new Error('Tjänsten startar bara en gång.'));
    lage = 'startar';
    startar = (async () => {
      try {
        await korning.starta();
        if (lage !== 'startar') throw new Error('Tjänsten stängdes under starten.');
        lage = 'igang';
        bokforingen.starta();
        glomskan?.starta();
      } catch (fel) {
        // Ett fel i stängningen får inte dölja varför starten föll.
        await stang().catch(() => {});
        throw fel;
      }
    })();
    return startar;
  }

  /**
   * Antagningen stängs och anslutningarna får 1012 innan anropet är tillbaka. Sedan väntas kommandona och läsningarna in, och
   * sist stannar klockan. Ett påbörjat kommando går klart. Ett fel i en del hindrar inte de andra.
   */
  function stang(): Promise<void> {
    if (stangs) return stangs;
    lage = 'stangd';
    livet.abort(new DOMException('Tjänsten stängs.', 'AbortError'));
    const delarna = [
      async () => bordskanal.stang(),
      async () => anslutning.stang(),
      async () => bokforingen.stang(),
      async () => bordsbilder?.stang(),
      async () => glomskan?.stang(),
      async () => {
        while (pagar.size > 0) await Promise.all(pagar);
        await korning.stoppa();
      },
    ];
    stangs = Promise.allSettled(delarna.map((stangDelen) => stangDelen())).then((utfall) => {
      const fel = utfall.flatMap((ett) => (ett.status === 'rejected' ? [ett.reason as unknown] : []));
      if (fel.length > 0) throw new AggregateError(fel, 'Tjänsten stängdes med fel.');
    });
    return stangs;
  }

  return Object.freeze({
    kanal, starta, stang,
    halsa: () => Object.freeze({ lever: lage !== 'stangd', klar: klar(), commit, coreSha: karnsumma }),
    uppgradera: (...arg: Parameters<Kanaltjanst['uppgradera']>) => anslutning.uppgradera(...arg),
    kommando: (...arg: Parameters<Kanaltjanst['kommando']>) => folj(() => kommando(...arg)),
    glom: (...arg: Parameters<Kanaltjanst['glom']>) => folj(() => glom(...arg)),
    skobevis: (...arg: Parameters<Kanaltjanst['skobevis']>) => folj(() => skobevis(...arg)),
    bolagsbevis: (...arg: Parameters<Kanaltjanst['bolagsbevis']>) => folj(() => bolagsbevis(...arg)),
    bokforing: () => bokforingen.utfall(),
  });
}
