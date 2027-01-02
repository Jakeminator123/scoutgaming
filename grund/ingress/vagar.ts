// Vägarna som ingressen känner igen. Strängen jämförs som den kom, utan avkodning.

export type Signerad = 'kommando' | 'skobevis' | 'bolagsbevis' | 'bocker' | 'anslutning';

/** Små bokstäver, oavsett version. Databasen tar emot alla versioner. */
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const BORDS_ID = new RegExp(`^${UUID}$`);
const ANSLUTNING = new RegExp(`^/shared-room/(${UUID})$`);

/** De enda vägarna som når spelet. En ny väg är en ny rad här, aldrig ett bredare mönster. */
const SIGNERADE: readonly Readonly<{ slag: Signerad; metod: string; vag: RegExp }>[] = [
  { slag: 'kommando', metod: 'POST', vag: new RegExp(`^/api/shared-room/${UUID}/command$`) },
  { slag: 'skobevis', metod: 'GET', vag: new RegExp(`^/api/shared-room/${UUID}/skobevis\\?sko=${UUID}$`) },
  // Utan fråga: bara listan över bordets skor.
  { slag: 'skobevis', metod: 'GET', vag: new RegExp(`^/api/shared-room/${UUID}/skobevis$`) },
  // Samma svar för bolagets egna bord. En egen väg, för en rutt läser bara sin egen ytas kaka.
  { slag: 'bolagsbevis', metod: 'GET', vag: new RegExp(`^/api/shared-room/${UUID}/bolagsbevis$`) },
  { slag: 'bolagsbevis', metod: 'GET', vag: new RegExp(`^/api/shared-room/${UUID}/bolagsbevis\\?sko=${UUID}$`) },
  // Frågas bara av webbens server, för chefens driftrad. Gäller alla bord, så vägen har inget id.
  { slag: 'bocker', metod: 'GET', vag: /^\/api\/drift\/bocker$/ },
  { slag: 'anslutning', metod: 'GET', vag: ANSLUTNING },
];

/** Öppna utan signatur, men bara på spelserverns egen värd. */
const OPPNA: readonly Readonly<{ slag: 'halsa' | 'version'; metoder: readonly string[]; vag: string }>[] = [
  { slag: 'halsa', metoder: ['GET'], vag: '/halsa' },
  { slag: 'version', metoder: ['GET', 'HEAD'], vag: '/version' },
];

export function arBordsId(varde: unknown): varde is string {
  return typeof varde === 'string' && BORDS_ID.test(varde);
}

/** Bordets id ur exakt /shared-room/<uuid>, annars null: ingen fråga, kodning eller avslutande snedstreck. */
export function bordUrVag(rav: unknown): string | null {
  return typeof rav === 'string' ? (ANSLUTNING.exec(rav)?.[1] ?? null) : null;
}

export function signeradVag(metod: string, rav: string): Signerad | null {
  const vag = hittaSignerad(rav);
  return vag?.metod === metod ? vag.slag : null;
}

/** Vägen oavsett metod, så att prova.ts kan skilja fel metod från fel väg. */
export const hittaSignerad = (rav: string): (typeof SIGNERADE)[number] | undefined => SIGNERADE.find(({ vag }) => vag.test(rav));
export const hittaOppen = (rav: string): (typeof OPPNA)[number] | undefined => OPPNA.find(({ vag }) => vag === rav);
