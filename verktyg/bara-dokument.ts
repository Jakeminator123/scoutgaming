// Svarar på om en PR bara ändrar dokument: node verktyg/bara-dokument.ts
// Slutkod 0 betyder ja, och då hoppar CI över de tunga proven: node verktyg/bara-dokument.ts || <proven>
// Allt annat ger slutkod 1, så att proven körs: en push till main, en körning för hand, en PR mot en annan gren än
// main, ett fel här och minsta tvekan.
import { spawnSync } from 'node:child_process';
import process from 'node:process';

/** Mappen med planer, kvitton och körfiler. Inget prov läser den: båda körarna hoppar över den. */
const DOKUMENT = 'nystart/';

/**
 * Bara en PR mot den här grenen får hoppa över proven. En PR mot en annan gren kan senare byta bas till main, och då
 * följer den andra grenens oprovade kod med medan den gröna körningen står kvar på samma commit.
 */
const BASGREN = 'main';

/** Sant bara när minst en fil är ändrad och alla ligger i dokumentmappen. */
export function baraDokument(filer: readonly string[]): boolean {
  return filer.length > 0 && filer.every((fil) => fil.startsWith(DOKUMENT) && !fil.includes('..'));
}

function git(...argument: string[]): string | null {
  const svar = spawnSync('git', argument, { encoding: 'utf8', windowsHide: true });
  return svar.status === 0 ? svar.stdout : null;
}

/**
 * Filerna som PR:en ändrar, eller null när det inte går att veta. I en PR står CI på GitHubs sammanslagning av PR:en
 * och basgrenen: en commit med två föräldrar, där den första är basgrenen. Skillnaden mot den är PR:ens ändring.
 * Flyttar räknas som en borttagen och en ny fil, så att en fil som flyttas ut ur dokumentmappen syns, och en ändrad
 * undermodul räknas alltid, vad repots inställning än säger.
 */
export function andradeFiler(handelse: string | undefined, bas: string | undefined): string[] | null {
  if (handelse !== 'pull_request' || bas !== BASGREN) return null;
  const foraldrar = git('rev-list', '--parents', '-n', '1', 'HEAD')?.trim().split(' ');
  if (foraldrar?.length !== 3) return null;
  const filer = git('diff', '--name-only', '--no-renames', '--ignore-submodules=none', '-z', 'HEAD^1', 'HEAD');
  return filer === null ? null : filer.split('\0').filter((fil) => fil !== '');
}

if (import.meta.main) {
  const filer = andradeFiler(process.env.GITHUB_EVENT_NAME, process.env.GITHUB_BASE_REF);
  if (filer !== null && baraDokument(filer)) {
    console.log(`PR:en ändrar bara dokument under ${DOKUMENT} (${filer.length} filer). De tunga proven körs inte.`);
  } else {
    process.exitCode = 1;
  }
}
