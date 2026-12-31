// Hjälpen till proven av spelservern och kanalen i start.test.ts och spelaren.test.ts: ett handslag, en anslutning och bordets id.
// Filen har inga egna prov.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { type IncomingMessage, request } from 'node:http';
import type { Databaspool } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';

/** Ett öppet bord hos Bolag A. Det finns först efter laggUtSpelen. */
export const ANNANS_BORD = ID.bord.oppet;

/** Bordet i ett publicerat spel, med bolagets och spelets adresser i lobbyn. */
export async function bordetFor(pool: Databaspool, slug: string, spel: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT t.id FROM play.tables t JOIN publish.game_addresses a ON a.game_id = t.game_id JOIN identity.operators o ON o.id = a.operator_id
     WHERE o.slug = $1 AND a.address = $2 AND a.state = 'current'`,
    [slug, spel],
  );
  if (rows.length !== 1) throw new Error(`Spelet ${spel} har ${rows.length} bord, inte ett.`);
  return rows[0]!.id;
}

const bordsvag = (bord: string): string => `/shared-room/${bord}`;

/** Statusen som en anslutning får: 101, eller nejet. En webbläsares WebSocket säger bara att det inte gick. */
export async function handslag(adress: string, bord: string, huvuden: Record<string, string>): Promise<number> {
  const fraga = request(`${adress}${bordsvag(bord)}`, {
    agent: false,
    headers: {
      connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': randomBytes(16).toString('base64'), ...huvuden,
    },
  });
  fraga.on('upgrade', (svar, uttag) => {
    uttag.destroy();
    fraga.emit('response', svar);
  }).end();
  const [svar] = (await once(fraga, 'response', { signal: AbortSignal.timeout(15_000) })) as [IncomingMessage];
  svar.resume();
  return svar.statusCode!;
}

export type Anslutning = {
  /** Den första ramen, som JSON. Faller när anslutningen stängs före den. */
  forsta: Promise<Record<string, unknown>>;
  stangd: Promise<{ kod: number; skal: string }>;
  stang(): void;
};

/** En riktig anslutning, från samma ursprung som sidan. */
export function anslut(adress: string, bord: string, cookie: string): Anslutning {
  // Nodes egen tar huvuden, till skillnad från webbläsarens.
  const ws = new WebSocket(`${adress.replace('http:', 'ws:')}${bordsvag(bord)}`, { headers: { cookie, origin: adress } });
  const stangd = new Promise<{ kod: number; skal: string }>((klar) =>
    ws.addEventListener('close', ({ code, reason }) => klar({ kod: code, skal: reason }), { once: true }));
  const forsta = new Promise<Record<string, unknown>>((klar, avbruten) => {
    ws.addEventListener('message', ({ data }) => klar(JSON.parse(String(data)) as Record<string, unknown>), { once: true });
    void stangd.then(({ kod, skal }) => avbruten(new Error(`Anslutningen stängdes före den första ramen: ${kod} ${skal}`)));
  });
  // Den som bara väntar på stängningen läser aldrig den här.
  forsta.catch(() => {});
  return { forsta, stangd, stang: () => ws.close() };
}
