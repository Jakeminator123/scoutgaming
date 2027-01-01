// Den lokala brevlådan: länken till ett nytt lösenord, som webbens process lämnar till startprogrammet i stället för att
// mejla den. Filen skriver aldrig ut något själv. Det gör bara visa, och proven ger ingen: då stannar länken i minnet.

/** Samma form som i ytor/webb/mejl.ts. Webben är inget paket, så den står en gång till här. */
export type LokaltBrev = { typ: 'lokalt-brev'; till: string; adress: string };
export type Brevlada = { breven: readonly LokaltBrev[]; taEmot(ra: unknown): void };

const FALT = ['adress', 'till', 'typ'];
/** Hela adressen, så att inget annat än länken kan hamna i utskriften. Nyckeln är 32 byte som base64url. */
const LANKEN = /^http:\/\/localhost(?::\d{1,5})?\/logga-in\/valj-losenord\?t=[A-Za-z0-9_-]{43}$/;
/** En enda adress utan blanktecken. Terminalen ska inte kunna styras av ett styrtecken. */
const MOTTAGAREN = /^[!-~]{1,64}@[!-~]{1,189}$/;

function arBrev(ra: unknown): ra is LokaltBrev {
  if (typeof ra !== 'object' || ra === null || Object.keys(ra).sort().join() !== FALT.join()) return false;
  const { typ, till, adress } = ra as Record<string, unknown>;
  return typ === 'lokalt-brev' && typeof till === 'string' && MOTTAGAREN.test(till) && typeof adress === 'string' && LANKEN.test(adress);
}

/** taEmot får varje meddelande från webbens process. Allt som inte är exakt ett brev släpps, utan ett ord. */
export function skapaBrevlada(visa?: (brev: LokaltBrev) => void): Brevlada {
  const breven: LokaltBrev[] = [];
  return {
    breven,
    taEmot(ra) {
      if (!arBrev(ra)) return;
      breven.push(ra);
      visa?.(ra);
    },
  };
}

/** Det som står i startprogrammets fönster. Länken står ensam på sin rad, så att den går att markera. */
export const brevtext = ({ till, adress }: LokaltBrev): string =>
  `\nLänk för att välja nytt lösenord, till ${till}:\n${adress}\nDen gäller i 2 timmar och en gång. Inget mejl har skickats.`;
