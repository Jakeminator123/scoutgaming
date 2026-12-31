// Bordskörningen: klockans varv, väckning, vila per bord, hälsa och stopp. Den äger bara schemat, aldrig poolen.
//
// Fyra slags fel. Inget av dem lämnar sin text i hälsan:
// - driftfel (databasen, schemat, klockan eller ett fel utan bord) fäller varvet, och failed gäller tills ett varv lyckas
// - trängsel (väntan på lås, dödläge) räknas men säger inget om bordet: det hoppas över resten av varvet, utan vila
// - bordsfel ger bara det bordet vila, och efter tre i rad är det spärrat för kommandon tills ett varv lyckas
// - utkorgsfel skjuter bara upp det bordets leverans. Det stoppar aldrig klockan eller ett kommando
import { AsyncLocalStorage } from 'node:async_hooks';
import { type Databaspool, kravSchema } from '@scout/grund-databas';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import { skapaBordslager } from './enhet.ts';
import { BordskorningsFel } from './fel.ts';
import { arDriftfel, arTrangsel } from './felklass.ts';
import { skapaMottagare } from './mottagare.ts';
import type {
  Behorig, Bordsfelsvy, Bordskorning, Bordslager, Koordinator, Korningsdelar, Korningshalsa, Korningskod, Utkorgsrad,
} from './typer.ts';

const INTERVALL_MS = 250;
/** Så glest går varven när inget bord har något att göra och ingen lyssnar. */
const LUGNT_MS = 5_000;
const LANGSTA_VILA_MS = 30_000;
const SPARR_EFTER = 3;
/** Trängsel larmas högst så här ofta per bord. Den räknas varje gång. */
const TRANGSELLARM_MS = 10_000;
const LANGSTA_TIMER_MS = 2_147_483_647;

type Vila = { fel: number; sedan: number; nastaForsok: number };

/**
 * Ett fel i vidFel, vidCommit eller vidObservation ändrar inget utfall.
 *
 * Varvet och stoppa() väntar på det som vidCommit och vidFel lämnar tillbaka, utan tidsgräns. Ett löfte som aldrig blir klart
 * stannar klockan för alla bord, och hälsan visar det inte. Svara därför direkt: starta ett längre arbete utan att lämna
 * tillbaka löftet, och fånga dess fel själv. vidObservation väntas aldrig in.
 */
export function skapaBordskorning(
  val: {
    pool: Databaspool;
    klocka: { nu(): number };
    slump: RandomPort;
    behorig: Behorig;
    skapaKoordinator: (b: { store: Bordslager; clock: () => number; random: RandomPort }) => Koordinator;
    /** Bort i steg 8. */
    oversatt: (rad: Utkorgsrad) => unknown;
    harLyssnare: (bordId: string) => boolean;
    /** Bara klockans händelser. Den som skickar ett kommando får svaret direkt. */
    vidCommit?: (h: { bordId: string; spelare: readonly string[] }) => void;
    vidObservation?: (h: { bordId: string; version: number; presentationVer: number; spelversion: number }) => void;
    /** fel är det fel som låg bakom. Det kan bära text ur databasen: den som tar emot larmet skriver aldrig ut det till en klient. */
    vidFel?: (h: { kod: Korningskod; bordId: string | null; fel: unknown }) => void;
    /** 250 om inget sägs. */
    intervallMs?: number;
  },
  delar: Korningsdelar = {},
): Bordskorning {
  const { pool, vidObservation, intervallMs = INTERVALL_MS } = val;
  // En timer utanför gränserna hade Node gjort om till 1 ms.
  if (!Number.isInteger(intervallMs) || intervallMs < 1 || intervallMs > LANGSTA_TIMER_MS) {
    throw new TypeError('intervallMs ska vara ett positivt heltal som en timer klarar.');
  }
  const vidCommit = val.vidCommit ?? (() => {});
  // Förvalet skriver aldrig ut felet.
  const vidFel = val.vidFel ?? (({ kod, bordId }) => process.emitWarning(bordId === null ? kod : `${kod}: ${bordId}`));
  const provaSchema = delar.provaSchema ?? (() => kravSchema(pool, [1, 32, 40]));
  const setTimer = delar.setTimer ?? setTimeout;
  const clearTimer = delar.clearTimer ?? ((timer: unknown) => clearTimeout(timer as NodeJS.Timeout));
  // Varken klockan eller pumpa får ärva transaktionen som den som anropar råkar stå i. Varje senare varv hade ärvt den
  // också, och vidCommit hade sagt att en händelse är sparad innan den är det.
  const utanTransaktion = AsyncLocalStorage.snapshot();

  const nu = (): number => {
    const vid = val.klocka.nu();
    if (!Number.isSafeInteger(vid) || vid < 0) throw new TypeError('Klockan gav ingen giltig tid.');
    return vid;
  };
  const store = delar.store ?? skapaBordslager({ pool, behorig: val.behorig });
  const koordinator = val.skapaKoordinator({ store, clock: nu, random: val.slump });
  const mottagare = skapaMottagare({ pool, oversatt: val.oversatt });

  let lage: Korningshalsa['lage'] = 'stopped';
  let timer: unknown = null;
  let startar: Promise<void> | null = null;
  let stoppar: Promise<void> | null = null;
  let varvet: Promise<void> | null = null;
  let varvSedan: number | null = null;
  let bakgrund: Promise<void> | null = null;
  let allaVilar = false;
  let vackt = false;
  let failed = false;
  let senastLyckad: number | null = null;
  let senasteFel: number | null = null;
  let trangsel = 0;
  /** Borden som det senaste varvet såg. */
  let kandaBord: readonly string[] = [];
  const bordsvila = new Map<string, Vila>();
  const utkorgsvila = new Map<string, Vila>();
  const larmadTrangsel = new Map<string, number>();

  const vy = (bordId: string, vila: Vila, sparrat: boolean): Bordsfelsvy => Object.freeze({ bordId, ...vila, sparrat });
  const bordsvy = (bordId: string, vila: Vila): Bordsfelsvy => vy(bordId, vila, vila.fel >= SPARR_EFTER);
  const lista = (vilor: Map<string, Vila>, tillVy: (bordId: string, vila: Vila) => Bordsfelsvy): readonly Bordsfelsvy[] =>
    Object.freeze([...vilor].sort(([a], [b]) => (a < b ? -1 : 1)).map(([bordId, vila]) => tillVy(bordId, vila)));
  const bordshalsa = (bordId: string): Bordsfelsvy | null => {
    const vila = bordsvila.get(bordId);
    return vila ? bordsvy(bordId, vila) : null;
  };

  const halsotid = (): number | null => {
    try {
      return nu();
    } catch {
      return null; // En trasig klocka får inte dölja det första felet.
    }
  };
  const noteraFel = (): void => {
    failed = true;
    senasteFel = halsotid();
  };
  async function larma(kod: Korningskod, bordId: string | null, fel: unknown): Promise<void> {
    try {
      await (vidFel({ kod, bordId, fel }) as unknown);
    } catch {
      // Den som tar emot larmet kan aldrig ändra ett utfall.
    }
  }
  function oka(vilor: Map<string, Vila>, bordId: string, vid: number): void {
    const fore = vilor.get(bordId);
    const fel = (fore?.fel ?? 0) + 1;
    const vila = Math.min(LANGSTA_VILA_MS, intervallMs * 2 ** Math.min(fel - 1, 30));
    vilor.set(bordId, { fel, sedan: fore?.sedan ?? vid, nastaForsok: vid + vila });
  }

  async function korVarv(): Promise<void> {
    const vid = nu();
    const driftfel: unknown[] = [];
    // Bordets första fel under varvet, till larmet.
    const fallnaBord = new Map<string, unknown>();
    const fallenUtkorg = new Map<string, unknown>();
    const trangda = new Map<string, unknown>();
    const bordMedDriftfel = new Set<string>();
    const vilar = (vilor: Map<string, Vila>, bordId: string): boolean => (vilor.get(bordId)?.nastaForsok ?? 0) > vid;

    /** Falskt för ett driftfel, som anroparen låter fälla varvet. Annars är felet bokfört på bordet. */
    const bokfor = (bordId: unknown, fel: unknown, vilor: Map<string, Vila>, fallna: Map<string, unknown>): boolean => {
      const kant = typeof bordId === 'string' && bordId !== '';
      if (!kant || arDriftfel(fel)) {
        if (kant) bordMedDriftfel.add(bordId);
        return false;
      }
      const trangt = arTrangsel(fel);
      // Ett bord som vilar är redan bokfört. Prövningen av vad som är i tur upprepar bara det kända felet.
      if (!trangt && vilar(vilor, bordId)) return true;
      const bland = trangt ? trangda : fallna;
      if (!bland.has(bordId)) bland.set(bordId, fel);
      return true;
    };

    // Varje varv läser alla bords sparade versioner. Så når ett commit i en annan process den här processens lyssnare.
    const sedda = new Map<string, Readonly<{ bordId: string; version: number; presentationVer: number; spelversion: number }>>();
    const iTur = await koordinator.dueTicks(vid, {
      onIdle: (alla) => {
        allaVilar = alla;
      },
      onRoomError: (bordId, fel) => {
        if (!bokfor(bordId, fel, bordsvila, fallnaBord)) throw fel;
      },
      observeRoom: (bordId, { version, presentationVer, spelversion }) => {
        sedda.set(bordId, Object.freeze({ bordId, version, presentationVer, spelversion }));
      },
    });
    kandaBord = [...sedda.keys()];

    // Ett försök per händelse. Det som faller är i tur igen i ett senare varv.
    for (const handelse of iTur) {
      const { roomId: bordId } = handelse;
      if (vilar(bordsvila, bordId) || fallnaBord.has(bordId) || trangda.has(bordId)) continue;
      let spelare: readonly string[] | undefined;
      let svar: Awaited<ReturnType<Koordinator['tick']>>;
      try {
        svar = await koordinator.tick(handelse, {
          captureActors: (vilka) => {
            spelare = vilka;
          },
        });
      } catch (fel) {
        if (!bokfor(bordId, fel, bordsvila, fallnaBord)) driftfel.push(fel);
        continue;
      }
      if (svar.outcome !== 'applied' || svar.replay) continue;
      try {
        if (!spelare) throw new Error('Händelsen lämnade inga spelare.');
        await (vidCommit(Object.freeze({ bordId, spelare })) as unknown);
      } catch (fel) {
        // Händelsen är sparad. Ett fel hos lyssnaren är bara ett larm.
        await larma('shared_table_commit_observer_failed', bordId, fel);
      }
    }

    let levererat = false;
    try {
      await koordinator.deliverOutbox(mottagare.mottag, {
        // Bara vilan hoppar över. En senare rad för ett bord som just föll ska ändå prövas: når den fram blir den trasiga
        // raden inaktuell. Annars hade en enda rad som aldrig går att översätta stoppat bordets visning för alltid.
        skipRoom: (bordId) => vilar(utkorgsvila, bordId),
        onRoomError: (bordId, fel) => {
          if (!bokfor(bordId, fel, utkorgsvila, fallenUtkorg)) driftfel.push(fel);
        },
      });
      levererat = true;
    } catch (fel) {
      driftfel.push(fel);
    }
    // Efter varvets egna händelser och leverans, så att presentationen redan finns när lyssnaren frågar.
    if (vidObservation) {
      for (const sedd of sedda.values()) {
        try {
          Promise.resolve(vidObservation(sedd) as unknown).catch(() => {});
        } catch {
          // En observation är bara en vink.
        }
      }
    }

    // Bokföringen görs också när samma varv har ett driftfel.
    for (const [bordId, fel] of fallnaBord) {
      oka(bordsvila, bordId, vid);
      await larma('shared_table_room_failed', bordId, fel);
    }
    for (const [bordId, fel] of fallenUtkorg) {
      oka(utkorgsvila, bordId, vid);
      await larma('shared_table_outbox_failed', bordId, fel);
    }
    for (const [bordId, fel] of trangda) {
      trangsel += 1;
      if (vid - (larmadTrangsel.get(bordId) ?? -Infinity) < TRANGSELLARM_MS) continue;
      larmadTrangsel.set(bordId, vid);
      await larma('shared_table_room_contention', bordId, fel);
    }
    for (const [bordId, larmad] of larmadTrangsel) if (vid - larmad >= TRANGSELLARM_MS) larmadTrangsel.delete(bordId);
    // Ett bord som fick försöka och inte föll är friskt. Trängsel och driftfel bevisar inget åt något håll.
    const friskna = (vilor: Map<string, Vila>, fallna: ReadonlyMap<string, unknown>): void => {
      for (const bordId of vilor.keys()) {
        if (!vilar(vilor, bordId) && !fallna.has(bordId) && !trangda.has(bordId) && !bordMedDriftfel.has(bordId)) vilor.delete(bordId);
      }
    };
    friskna(bordsvila, fallnaBord);
    if (levererat) friskna(utkorgsvila, fallenUtkorg);

    if (driftfel.length === 1) throw driftfel[0];
    if (driftfel.length > 1) throw new AggregateError(driftfel, 'Bordens varv föll.');
  }

  /** Varvet sparar alltid för sig. Den som väntar på det i en egen transaktion får inte hålla ett lås som varvet behöver. */
  function pumpa(): Promise<void> {
    if (lage !== 'running') return Promise.reject(new BordskorningsFel('inte_igang'));
    varvet ??= utanTransaktion(() => {
      varvSedan = halsotid();
      return Promise.resolve()
        .then(korVarv)
        .then(
          () => {
            senastLyckad = halsotid();
            failed = false;
          },
          (fel: unknown) => {
            noteraFel();
            throw fel;
          },
        )
        .finally(() => {
          varvet = null;
          varvSedan = null;
        });
    });
    return varvet;
  }

  function nagonLyssnar(): boolean {
    try {
      return kandaBord.some((bordId) => val.harLyssnare(bordId));
    } catch {
      return true; // Ett fel här får aldrig stanna eller sakta ner klockan.
    }
  }

  function schemalagg(ms: number): void {
    if (lage !== 'running') return;
    timer = setTimer(() => utanTransaktion(korIBakgrunden), ms);
    (timer as { unref?: () => void } | null)?.unref?.();
  }
  function korIBakgrunden(): void {
    timer = null;
    // Pågår redan ett varv kan det ha läst borden före väckningen. Då gäller väckningen nästa varv.
    vackt = vackt && varvet !== null;
    bakgrund = pumpa()
      .catch((fel: unknown) => larma('shared_table_system_failed', null, fel))
      .finally(() => {
        bakgrund = null;
        const lugnt = allaVilar && !failed && utkorgsvila.size === 0 && !nagonLyssnar();
        schemalagg(vackt ? 0 : lugnt ? Math.max(intervallMs, LUGNT_MS) : intervallMs);
      });
  }

  /** Varvet går alltid igenom alla bord, så bordId behövs inte. */
  function vack(): void {
    if (lage !== 'running' || vackt) return;
    vackt = true;
    if (bakgrund) return; // Nästa varv läggs när det här är klart.
    if (timer !== null) clearTimer(timer);
    schemalagg(0);
  }

  function starta(): Promise<void> {
    if (lage === 'running') return Promise.resolve();
    if (lage === 'stopping') return Promise.reject(new Error('Vänta på stoppa() innan körningen startas igen.'));
    if (startar) return startar;
    lage = 'starting';
    startar = (async () => {
      try {
        await provaSchema();
        if (lage !== 'starting') return; // Ett stopp under prövningen får inte starta någon timer.
        lage = 'running';
        vackt = false;
        schemalagg(0);
      } catch (fel) {
        noteraFel();
        if (lage === 'starting') lage = 'stopped';
        throw fel;
      }
    })().finally(() => {
      startar = null;
    });
    return startar;
  }

  function stoppa(): Promise<void> {
    if (stoppar) return stoppar;
    if (lage === 'stopped') return Promise.resolve();
    lage = 'stopping';
    if (timer !== null) clearTimer(timer);
    timer = null;
    stoppar = Promise.allSettled([startar, varvet, bakgrund])
      .then(() => {
        lage = 'stopped';
      })
      .finally(() => {
        stoppar = null;
      });
    return stoppar;
  }

  return {
    starta,
    stoppa,
    pumpa,
    vack,
    // Läser varken databasen eller klockan.
    halsa: () =>
      Object.freeze({
        lage,
        failed,
        senastLyckad,
        senasteFel,
        varvSedan,
        bord: lista(bordsvila, bordsvy),
        utkorg: lista(utkorgsvila, (bordId, vila) => vy(bordId, vila, false)),
        trangsel,
      }),
    bordshalsa,
    async kommando({ spelareId, authority }, kommando) {
      if (lage !== 'running') throw new BordskorningsFel('inte_igang');
      const bordId = (kommando as { roomId?: unknown } | null | undefined)?.roomId;
      if (typeof bordId === 'string' && bordshalsa(bordId)?.sparrat) throw new BordskorningsFel('bordet_vilar');
      const svar = await koordinator.command({ actorId: spelareId, authority }, kommando);
      if (!svar.replay) vack();
      return svar;
    },
    lage: (bordId, spelareId) => koordinator.snapshot(bordId, spelareId),
    narvarande: (bordId, spelareId) => koordinator.seen(bordId, spelareId),
    presentation: (bordId) => mottagare.aktuell(bordId),
  };
}
