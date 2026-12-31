// Ordningen när processen stängs: körningen och HTTP, sedan databasen. Varje steg har en längsta tid.
import type { Server } from 'node:http';
import type { Socket } from 'node:net';

/** Millisekunder per steg. */
export type Stangningstider = Readonly<{ korningMs: number; httpMs: number; databasMs: number }>;
/** fastnade är steget som inte hann klart. Hinner körningen inte klart stängs inte databasen under den. */
export type Stangningsutfall = Readonly<{ klar: true } | { klar: false; fastnade: 'korning' | 'http' | 'databas' }>;

/** Körningen och HTTP går samtidigt, så det längsta stoppet är drygt 70 s. Värden bryter processen efter 90. */
export const TIDER: Stangningstider = Object.freeze({ korningMs: 60_000, httpMs: 5_000, databasMs: 10_000 });

/** Förbindelserna per server. Node räknar inte längre en uppgraderad till sina egna, så closeAllConnections når den inte. */
const OPPNA = new WeakMap<Server, Set<Socket>>();

/** Anropas när servern skapas. Utan den bryts inte de uppgraderade förbindelserna vid stopp. */
export function foljForbindelser(server: Server): void {
  const oppna = new Set<Socket>();
  OPPNA.set(server, oppna);
  server.on('connection', (uttag: Socket) => {
    oppna.add(uttag);
    uttag.once('close', () => oppna.delete(uttag));
  });
}

function brytAlla(server: Server): void {
  server.closeAllConnections();
  for (const uttag of OPPNA.get(server) ?? []) uttag.destroy();
}

/** Tar inte emot något nytt. Klar när varje förbindelse är borta, också på en server som aldrig har lyssnat. */
async function slutaLyssna(server: Server): Promise<void> {
  // En förbindelse som blir ledig medan servern stänger lever annars kvar i sina 120 sekunder.
  const lediga = setInterval(() => server.closeIdleConnections(), 50);
  try {
    await new Promise<void>((klar) => server.close(() => klar()));
  } finally {
    clearInterval(lediga);
  }
}

/** Stänger servern. Det som står kvar efter tidMs bryts. */
export async function stangServern(server: Server, tidMs: number): Promise<void> {
  const klocka = setTimeout(() => brytAlla(server), tidMs);
  try {
    await slutaLyssna(server);
  } finally {
    clearTimeout(klocka);
  }
}

/** Kastar aldrig. Ett arbete som inte hann klart fortsätter, men ingen väntar på det. */
async function hinner(gor: () => Promise<void>, ms: number): Promise<'klar' | 'fel' | 'sent'> {
  let klocka: NodeJS.Timeout | undefined;
  const sent = new Promise<'sent'>((klar) => (klocka = setTimeout(klar, ms, 'sent')));
  const arbete = (async () => gor())().then(() => 'klar' as const, () => 'fel' as const);
  try {
    return await Promise.race([arbete, sent]);
  } finally {
    clearTimeout(klocka);
  }
}

/**
 * Körningen och HTTP på samma gång, sedan databasen. Vanliga anrop bryts efter httpMs, men en uppgraderad förbindelse får
 * stå kvar tills körningen är klar: kanalen stänger den själv med sin egen kod. Varje steg körs en gång, också efter ett fel.
 */
export async function stangIOrdning(
  val: { stangKorning(): Promise<void>; server: Server; stangDatabas(): Promise<void> },
  tider: Partial<Stangningstider> = {},
): Promise<Stangningsutfall> {
  const { korningMs, httpMs, databasMs } = { ...TIDER, ...tider };
  const { server } = val;

  let klocka: NodeJS.Timeout | undefined;
  const httpTiden = new Promise<void>((klar) => {
    klocka = setTimeout(() => {
      server.closeAllConnections();
      klar();
    }, httpMs);
  });
  const lyssnaren = slutaLyssna(server);
  const korning = await hinner(val.stangKorning, korningMs);
  await Promise.race([lyssnaren, httpTiden]);
  clearTimeout(klocka);
  brytAlla(server);
  const http = await hinner(() => lyssnaren, 1_000);

  // Under en körning som inte är klar är databasen det sista den kan spara i.
  if (korning === 'sent') return { klar: false, fastnade: 'korning' };
  const databas = await hinner(val.stangDatabas, databasMs);
  if (korning !== 'klar') return { klar: false, fastnade: 'korning' };
  if (http !== 'klar') return { klar: false, fastnade: 'http' };
  return databas === 'klar' ? { klar: true } : { klar: false, fastnade: 'databas' };
}
