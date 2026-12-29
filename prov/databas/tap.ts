// Räknar utfallet ur Nodes TAP-rapport. Bara en körning där varje prov kördes och blev grönt räknas.

export interface Utfall {
  tests: number;
  pass: number;
  fail: number;
  cancelled: number;
  skipped: number;
  todo: number;
}

const FALT = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'] as const;

/** Ett tal som saknas i rapporten blir NaN, och då är körningen inte hel. */
export function raknaTap(tap: string): Utfall {
  const tal = (namn: string): number => Number(new RegExp(`^# ${namn} (\\d+)\\r?$`, 'm').exec(tap)?.[1] ?? Number.NaN);
  return Object.fromEntries(FALT.map((namn) => [namn, tal(namn)])) as unknown as Utfall;
}

/** Filer som laddades men inte hade något prov. Node räknar en sådan fil som ett grönt prov med filens namn. */
export function filerUtanProv(tap: string, filer: readonly string[]): string[] {
  const namn = new Set([...tap.matchAll(/^ok \d+ - (.*?)\r?$/gm)].map(([, text]) => jamna(text!)));
  return filer.filter((fil) => namn.has(jamna(fil)));
}
const jamna = (sokvag: string): string => sokvag.replace(/[\\/]+/g, '/');

export function kravHelKorning(utfall: Utfall): Utfall {
  const { tests, pass, fail, cancelled, skipped, todo } = utfall;
  const hel = FALT.every((namn) => Number.isSafeInteger(utfall[namn])) && tests > 0 && pass === tests;
  if (!hel || fail || cancelled || skipped || todo) {
    throw new Error(`Körningen är inte hel. Noll prov, överhoppat, todo och avbrutet räknas som fel: ${JSON.stringify(utfall)}`);
  }
  return utfall;
}
