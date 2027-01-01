// Ett svar som aldrig kommer före en fast tid, så att tiden inte säger vad servern hittade.

/**
 * Ska räcka till allt arbete i databasen, också när den ligger långt bort. Det längsta är en begäran om en länk till ett konto som finns:
 * 12 anrop i följd, mot 5 för ett okänt namn. 1 500 räcker till omkring 120 millisekunder per anrop.
 */
const TID = 1500;

type Val = { vanta?: () => Promise<void>; logg?: (rad: string) => void };

/**
 * Gäller både ja och nej. Väntan börjar före arbetet, så att den aldrig läggs ovanpå.
 * Tar arbetet längre än tiden syns skillnaden igen. Då skrivs en rad i loggen, utan något om begäran.
 */
export async function jamnTid<T>(gor: () => Promise<T>, { vanta = enStund, logg = (rad) => console.error(rad) }: Val = {}): Promise<T> {
  let ute = false;
  const tiden = vanta().then(() => void (ute = true));
  try {
    return await gor();
  } finally {
    if (ute) logg(JSON.stringify({ handelse: 'fast_tid_rackte_inte', tid: TID }));
    await tiden;
  }
}

const enStund = (): Promise<void> => new Promise((klar) => void setTimeout(klar, TID));
