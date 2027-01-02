// Dörren @scout/grund-planbok/bokkontroll: svaret om den senaste bokföringskontrollen, från spelservern till webben. Ren kod.

/** Tiderna är millisekunder sedan 1970. Svaret säger aldrig vilken spelare, runda eller summa en avvikelse gäller. */
export type Bokkontroll = Readonly<{
  /**
   * Den senaste kontrollen som gick att göra, och hur många avvikelser den hittade. null: ingen än. En kontroll som avbröts
   * av ett fel står här bara när den redan hade hittat fler än den före. Då är antalet det minsta det kan vara.
   */
  senast: Readonly<{ vid: number; avvikelser: number }> | null;
  /** När det senaste försöket gjordes, om det inte gick. null när det senaste försöket lyckades. */
  misslyckad: number | null;
}>;

const arTal = (varde: unknown): varde is number => Number.isSafeInteger(varde) && (varde as number) >= 0;
const arPost = (varde: unknown): varde is Readonly<Record<string, unknown>> => typeof varde === 'object' && varde !== null;

/** null för allt som inte är ett helt svar, så att ett trasigt svar aldrig läses som att bokföringen stämmer. */
export function tolkaBokkontroll(varde: unknown): Bokkontroll | null {
  if (!arPost(varde)) return null;
  const { senast, misslyckad } = varde;
  if (misslyckad !== null && !arTal(misslyckad)) return null;
  if (senast === null) return { senast, misslyckad };
  if (!arPost(senast) || !arTal(senast['vid']) || !arTal(senast['avvikelser'])) return null;
  return { senast: { vid: senast['vid'], avvikelser: senast['avvikelser'] }, misslyckad };
}
