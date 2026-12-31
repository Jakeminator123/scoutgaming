// En annan spelare vid bordet: node prov/klick/medspelaren.ts http://localhost:<port>/<bolag>/<spel>/<spelbord>
// Går genom samma dörrar som en webbläsare: registreringen, bordets sida, kommandona och kanalen. Spelar en runda i taget till
// Ctrl+C. Bara mot den egna datorn. Lösenordet finns bara i minnet och skrivs aldrig ut.
import { randomBytes, randomUUID } from 'node:crypto';
import process from 'node:process';
import { setTimeout as vila } from 'node:timers/promises';
import type { Bordskommando, Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';

type Utan<T> = T extends unknown ? Omit<T, 'roomId' | 'commandId'> : never;
export type Medspelare = {
  bordId: string;
  /** Tar en ledig ruta, helst mitt på bordet. */
  taPlats(): Promise<Bordslage>;
  /** Väntar på att insatserna öppnar och lägger en av bordets marker. */
  satsa(): Promise<Bordslage>;
  /** Klar när rundan har börjat. */
  redo(): Promise<Bordslage>;
  /** Nej till försäkring, och stannar när turen kommer. Klar när dealern spelar. lage är rundan som redo gav. */
  stanna(lage: Bordslage): Promise<Bordslage>;
  lamna(): Promise<void>;
};

const MITTEN_FORST = [3, 2, 4, 1, 5, 0, 6];
const FLEST_FORSOK = 3;
const LANGSTA_VANTAN_MS = 120_000;
/** Så länge insatsen syns innan medspelaren säger Redo. */
const VISA_INSATSEN_MS = 3_000;

/** Nekar allt utom startprogrammets egen adress. */
function provaAdressen(bordsadress: string): URL {
  const adress = URL.parse(bordsadress);
  if (adress?.protocol !== 'http:' || adress.hostname !== 'localhost') {
    throw new Error('Medspelaren spelar bara på den egna datorn. Skriv bordets hela adress, som börjar med http://localhost.');
  }
  return adress;
}

/** Det nyaste läget, ur kanalens ramar och kommandonas svar. */
function foljBordet(origin: string, bordId: string, cookie: string) {
  // Nodes egen tar huvuden, till skillnad från webbläsarens.
  const ws = new WebSocket(`${origin.replace('http:', 'ws:')}/shared-room/${bordId}`, { headers: { cookie, origin } });
  const vantande = new Set<() => void>();
  let nyast: Bordslage | undefined;
  let skillnad = 0;
  let stangd: Error | undefined;
  const vack = (): void => {
    for (const en of vantande) en();
  };
  function taEmot(lage: Bordslage): void {
    if (nyast && lage.version < nyast.version) return;
    nyast = lage;
    skillnad = lage.serverNow - performance.now();
    vack();
  }
  ws.addEventListener('message', ({ data }) => {
    const ram = JSON.parse(String(data)) as { type: string; snapshot: Bordslage };
    if (ram.type === 'shared-room-state') taEmot(ram.snapshot);
  });
  ws.addEventListener('close', ({ code, reason }) => {
    stangd = new Error(`Bordet stängde anslutningen: ${code} ${reason}`);
    vack();
  });
  return {
    taEmot,
    stang: () => ws.close(),
    /** Det första läget som duger, också det som redan har kommit. */
    nar: (duger: (lage: Bordslage) => boolean): Promise<Bordslage> => new Promise((klar, avbruten) => {
      const sluta = (): void => {
        clearTimeout(klocka);
        vantande.delete(prova);
      };
      const klocka = setTimeout(() => {
        sluta();
        avbruten(new Error('Medspelaren väntade för länge på bordet.'));
      }, LANGSTA_VANTAN_MS);
      function prova(): void {
        if (nyast && duger(nyast)) klar(nyast);
        else if (stangd) avbruten(stangd);
        else return;
        sluta();
      }
      vantande.add(prova);
      prova();
    }),
    /** Till en tid på serverns klocka. Läget har varit på väg en stund, så det blir aldrig för tidigt. */
    till: (vid: number): Promise<void> => vila(Math.max(0, Math.ceil(vid - performance.now() - skillnad) + 5)),
  };
}

/** Ett nytt konto hos bordets bolag, med startkredit, och en öppen anslutning till bordet. */
export async function nyMedspelare(bordsadress: string): Promise<Medspelare> {
  const { origin, pathname } = provaAdressen(bordsadress);
  const huvuden = { origin, 'content-type': 'application/json' };
  const inne = await fetch(`${origin}/api/konto/registrera?${new URLSearchParams({ bolag: pathname.split('/')[1]! })}`, {
    method: 'POST', redirect: 'manual', headers: huvuden,
    body: JSON.stringify({ namn: `medspelare.${randomBytes(4).toString('hex')}`, losenord: randomBytes(18).toString('base64url') }),
  });
  if (inne.status !== 200) throw new Error(`Medspelaren fick inget konto: svaret var ${inne.status}.`);
  const cookie = inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');
  const sidan = await fetch(`${origin}${pathname}`, { redirect: 'manual', headers: { cookie } });
  const bordId = /data-bord="([0-9a-f-]{36})"/.exec(await sidan.text())?.[1];
  if (bordId === undefined) throw new Error(`Det finns inget spelbord på adressen: svaret var ${sidan.status}.`);
  const bordet = foljBordet(origin, bordId, cookie);

  /** Uteblir svaret, eller är det serverns fel, skickas samma byte igen. Samma commandId händer aldrig två gånger. */
  async function skicka(avsikt: Utan<Bordskommando>): Promise<Bordslage> {
    const body = JSON.stringify({ ...avsikt, commandId: randomUUID() });
    for (let forsok = 1; ; forsok++) {
      const svaret = await fetch(`${origin}/api/shared-room/${bordId}/command`, {
        method: 'POST', redirect: 'manual', headers: { ...huvuden, cookie }, body, signal: AbortSignal.timeout(20_000),
      }).then(async (svar) => ({ status: svar.status, kropp: (await svar.json()) as Kommandosvar & { kod?: string } }), () => null).catch(() => null);
      if (svaret?.status === 200) {
        bordet.taEmot(svaret.kropp.snapshot);
        return svaret.kropp.snapshot;
      }
      if ((svaret && svaret.status < 500) || forsok === FLEST_FORSOK) {
        throw new Error(`Bordet sade nej till ${avsikt.op}: ${svaret ? `${svaret.status} ${svaret.kropp.kod}` : 'inget svar'}.`);
      }
      await vila(500);
    }
  }

  return {
    bordId,
    async taPlats() {
      const { owners, seatGen, me } = await bordet.nar(() => true);
      const ruta = MITTEN_FORST.find((en) => owners[en] === null);
      if (ruta === undefined) throw new Error('Spelbordet är fullt.');
      return skicka({ op: 'join', memberGen: me.memberGen, seats: [ruta], seatGens: { [ruta]: seatGen[ruta]! } });
    },
    async satsa() {
      const { windowId, me, settings: { chips, limits, refill } } = await bordet.nar(({ phase }) => phase === 'bets');
      const chip = chips.find((marke) => marke >= limits.min && marke <= limits.max);
      if (chip === undefined) throw new Error('Ingen av bordets marker räcker till en insats.');
      if (me.available < chip && refill > 0) await skicka({ op: 'refill' });
      return skicka({ op: 'bet', windowId, seat: me.seats[0]!, field: 'main', chip });
    },
    async redo() {
      const { windowId } = await bordet.nar(({ phase }) => phase === 'bets');
      await skicka({ op: 'ready', windowId });
      return bordet.nar(({ phase }) => phase === 'round');
    },
    async stanna({ roundId }) {
      const min = ({ round, owners, me }: Bordslage): boolean => round?.phase === 'decisions' && owners[round.hands[round.active]!.box] === me.id;
      const slut = (nu: Bordslage): boolean => nu.roundId !== roundId || nu.phase !== 'round' || nu.round?.phase === 'dealer';
      for (;;) {
        const nu = await bordet.nar((lage) => slut(lage) || lage.me.insuranceDue || min(lage));
        if (slut(nu)) return nu;
        await bordet.till(nu.plan!.turnAt);
        const { round, turnSeq } = nu;
        if (nu.me.insuranceDue) await skicka({ op: 'insurance', roundId: roundId!, phase: 'insurance', take: false });
        else {
          const { box } = round!.hands[round!.active]!;
          await skicka({ op: 'act', roundId: roundId!, turnSeq, box, handIndex: round!.active, action: 'stand' });
        }
      }
    },
    async lamna() {
      const { me } = await bordet.nar(() => true);
      if (me.active) await skicka({ op: 'leave', memberGen: me.memberGen });
      bordet.stang();
    },
  };
}

/** En runda i taget. Insatserna öppnar av sig själva när den förra har visats klart. */
async function spelaVidare(spelare: Medspelare): Promise<never> {
  await spelare.taPlats();
  console.log('Medspelaren sitter vid spelbordet. Stäng med Ctrl+C.');
  for (let runda = 1; ; runda++) {
    await spelare.satsa();
    await vila(VISA_INSATSEN_MS);
    const given = await spelare.redo();
    console.log(`Runda ${runda}: korten delas ut.`);
    await spelare.stanna(given);
    console.log(`Runda ${runda}: medspelaren har stannat, och dealern spelar.`);
  }
}

if (import.meta.main) {
  const avbrutet = new Promise<void>((klar) => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => klar());
  });
  try {
    const spelare = await nyMedspelare(process.argv[2] ?? '');
    await Promise.race([spelaVidare(spelare), avbrutet]);
    await spelare.lamna();
    process.exit(0);
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    process.exit(1);
  }
}
