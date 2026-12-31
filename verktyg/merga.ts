// Mergar en PR när allt är klart: node verktyg/merga.ts <nr> <hela commit-id:t>
// Väntar på de obligatoriska checkarna och på den automatiska granskningen av just den commiten, och mergar sedan
// exakt den. Programmet går aldrig förbi något: saknas en check eller granskningen väntar det, och är något rött
// eller har granskaren olösta fynd slutar det utan att merga.
// Slutkod 0: mergad. 1: stopp (röd check, ny commit, krock, stängd PR). 2: granskaren har olösta fynd. 3: tiden tog slut.
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { setTimeout as vila } from 'node:timers/promises';

/** Checkarna som regeln på main kräver. */
export const CHECKAR = ['CI', 'Foreign branch guard'];
/** Kontot som den automatiska granskaren skriver från. Ett namn som slutar på [bot] kan bara en GitHub-app ha. */
export const GRANSKARE = 'chatgpt-codex-connector[bot]';
/** Kommentaren som ber granskaren om en granskning av PR:ens senaste commit. */
export const BEGARAN = '@codex review';

export interface Check {
  /** GitHubs löpnummer. Körs en check om finns den flera gånger på samma commit, och den med högst nummer gäller. */
  id: number;
  namn: string;
  klar: boolean;
  utfall: string | null;
}

export interface Kommentar {
  konto: string;
  bot: boolean;
  text: string;
  andrad: string;
}

/** Ett av granskarens två led. `status` är null när ledet inte är påslaget. */
export interface Led {
  commit: string | null;
  status: string | null;
  olosta: boolean | null;
}

export interface Granskning {
  kod: Led;
  sakerhet: Led;
  andrad: string;
}

export interface Lage {
  /** Commiten som ska mergas, den som ledaren har provat. */
  commit: string;
  pr: { oppen: boolean; mergad: boolean; utkast: boolean; head: string; mergebar: boolean | null; lage: string };
  checkar: readonly Check[];
  kommentarer: readonly Kommentar[];
  /** När commiten kom till GitHub. Null tills GitHub har hunnit skapa den första checksviten. */
  pushad: string | null;
}

export type Beslut =
  | { gor: 'merga' }
  | { gor: 'klar'; skal: string }
  | { gor: 'vanta'; pa: string; saknarGranskning: boolean }
  | { gor: 'stopp'; kod: 1 | 2; skal: string };

function led(varde: unknown): Led | null {
  if (typeof varde !== 'object' || varde === null) return null;
  const { commit_sha: commit, status, has_unresolved_findings: olosta } = varde as Record<string, unknown>;
  const text = (v: unknown): v is string | null => v === null || typeof v === 'string';
  if (!text(commit) || !text(status) || !(olosta === null || typeof olosta === 'boolean')) return null;
  return { commit, status, olosta };
}

/**
 * Granskarens senaste läge. Granskaren håller en kommentar med en maskinläsbar rad om vilken commit som är granskad och
 * om fynd är olösta. Bara granskarens eget konto räknas, och en rad som inte går att läsa räknas som ingen granskning.
 */
export function granskning(kommentarer: readonly Kommentar[]): Granskning | null {
  let senast: Granskning | null = null;
  for (const { konto, bot, text, andrad } of kommentarer) {
    if (!bot || konto !== GRANSKARE) continue;
    const rad = /<!-- codex-review-state:v1 (\{.*\}) -->/.exec(text)?.[1];
    if (rad === undefined) continue;
    let json: unknown;
    try {
      json = JSON.parse(rad);
    } catch {
      continue;
    }
    if (typeof json !== 'object' || json === null) continue;
    const kod = led((json as Record<string, unknown>).code_review);
    const sakerhet = led((json as Record<string, unknown>).security_review) ?? { commit: null, status: null, olosta: null };
    if (kod === null) continue;
    if (senast === null || andrad > senast.andrad) senast = { kod, sakerhet, andrad };
  }
  return senast;
}

/** Vad ett led säger om commiten: klart, väntar eller fynd. Ett led som inte är påslaget är klart. */
function ledet(namn: string, l: Led, commit: string, kravs: boolean): 'klart' | { vanta: string } | { fynd: string } {
  if (l.status === null && !kravs) return 'klart';
  if (l.commit !== commit) return { vanta: `${namn} av den här commiten` };
  if (l.status !== 'completed') return { vanta: `att ${namn} blir klar` };
  // Bara ett uttryckligt nej räknas som inga fynd: ett tomt värde betyder att granskaren inte har sagt något.
  if (l.olosta !== false) return { fynd: `${namn} har olösta fynd.` };
  return 'klart';
}

/** Avgör vad som ska hända nu. Ordningen är: PR:en själv, checkarna, granskningen, och sist om GitHub kan merga. */
export function avgor({ commit, pr, checkar, kommentarer }: Lage): Beslut {
  if (pr.mergad) return { gor: 'klar', skal: 'PR:en är redan mergad.' };
  if (!pr.oppen) return { gor: 'stopp', kod: 1, skal: 'PR:en är stängd.' };
  if (pr.head !== commit) return { gor: 'stopp', kod: 1, skal: `PR:en har en annan senaste commit: ${pr.head}.` };
  if (pr.utkast) return { gor: 'stopp', kod: 1, skal: 'PR:en är ett utkast.' };

  let vantar: string | null = null;
  for (const namn of CHECKAR) {
    const check = checkar.filter((c) => c.namn === namn).reduce<Check | undefined>((a, b) => (a === undefined || b.id > a.id ? b : a), undefined);
    if (check === undefined || !check.klar) vantar ??= `checken ${namn}`;
    else if (check.utfall !== 'success') return { gor: 'stopp', kod: 1, skal: `Checken ${namn} är inte grön: ${check.utfall ?? 'okänt utfall'}.` };
  }

  const g = granskning(kommentarer);
  let saknarGranskning = false;
  if (g === null) {
    saknarGranskning = true;
    vantar ??= 'granskningen';
  } else {
    for (const svar of [ledet('granskningen', g.kod, commit, true), ledet('säkerhetsgranskningen', g.sakerhet, commit, false)]) {
      if (svar === 'klart') continue;
      if ('fynd' in svar) return { gor: 'stopp', kod: 2, skal: svar.fynd };
      saknarGranskning ||= g.kod.commit !== commit;
      vantar ??= svar.vanta;
    }
  }
  if (vantar !== null) return { gor: 'vanta', pa: vantar, saknarGranskning };

  if (pr.mergebar === false || pr.lage === 'dirty') return { gor: 'stopp', kod: 1, skal: 'PR:en krockar med main.' };
  if (pr.mergebar !== true || pr.lage !== 'clean') return { gor: 'vanta', pa: `att GitHub säger att PR:en går att merga (nu: ${pr.lage})`, saknarGranskning: false };
  return { gor: 'merga' };
}

/**
 * Sant när ingen har bett om en granskning sedan commiten pushades. En äldre begäran gäller en äldre commit, även om
 * den aldrig fick svar. `bett` är sant när den här körningen redan har bett: då räcker det, också innan GitHub visar
 * kommentaren.
 */
export function bordeBe({ kommentarer, pushad }: Pick<Lage, 'kommentarer' | 'pushad'>, bett: boolean): boolean {
  if (bett || pushad === null) return false;
  return !kommentarer.some((k) => !k.bot && k.text.trim() === BEGARAN && k.andrad > pushad);
}

function gh(...argument: string[]): string {
  const svar = spawnSync('gh', argument, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (svar.status !== 0) throw new Error(`gh ${argument.slice(0, 3).join(' ')}: ${(svar.stderr || svar.error?.message || 'okänt fel').trim()}`);
  return svar.stdout;
}

/** En rad per svar, så att flera sidor från GitHub går att läsa i ett svep. */
const rader = <T>(text: string): T[] => text.split('\n').filter((rad) => rad.trim() !== '').map((rad) => JSON.parse(rad) as T);

function las(nr: string, commit: string): Lage {
  const [pr] = rader<{ state: string; merged: boolean; draft: boolean; sha: string; mergeable: boolean | null; mergeable_state: string }>(
    gh('api', `repos/{owner}/{repo}/pulls/${nr}`, '--jq', '{state, merged, draft, sha: .head.sha, mergeable, mergeable_state} | @json'),
  );
  if (pr === undefined) throw new Error('GitHub svarade inte om PR:en.');
  const checkar = rader<{ id: number; name: string; status: string; conclusion: string | null }>(
    gh('api', '--paginate', `repos/{owner}/{repo}/commits/${commit}/check-runs?per_page=100`, '--jq', '.check_runs[] | {id, name, status, conclusion} | @json'),
  );
  // En commits datum säger när den skrevs, inte när den pushades. GitHub skapar de första checksviterna vid pushen, och
  // tiden står kvar när en check körs om.
  const sviter = rader<string>(
    gh('api', '--paginate', `repos/{owner}/{repo}/commits/${commit}/check-suites?per_page=100`, '--jq', '.check_suites[].created_at | strings | @json'),
  );
  const kommentarer = rader<{ konto: string; typ: string; text: string; andrad: string }>(
    gh('api', '--paginate', `repos/{owner}/{repo}/issues/${nr}/comments?per_page=100`, '--jq', '.[] | {konto: .user.login, typ: .user.type, text: .body, andrad: .updated_at} | @json'),
  );
  return {
    commit,
    pr: { oppen: pr.state === 'open', mergad: pr.merged, utkast: pr.draft, head: pr.sha, mergebar: pr.mergeable, lage: pr.mergeable_state },
    checkar: checkar.map((c) => ({ id: c.id, namn: c.name, klar: c.status === 'completed', utfall: c.conclusion })),
    kommentarer: kommentarer.map((k) => ({ konto: k.konto, bot: k.typ === 'Bot', text: k.text ?? '', andrad: k.andrad })),
    pushad: sviter.toSorted()[0] ?? null,
  };
}

const MINUT = 60_000;
/** Så länge väntar programmet som mest, så länge väntar det innan det själv ber om en granskning, och så ofta läser det. */
const TAK = 30 * MINUT;
// Granskningen begärs tidigt, samtidigt som checkarna går: granskaren behöver inte vänta på dem.
const BE_EFTER = 45_000;
const PAUS = 20_000;

async function main([nr = '', commit = '', ...fler]: string[]): Promise<number> {
  if (!/^[1-9]\d*$/.test(nr) || !/^[\da-f]{40}$/.test(commit) || fler.length > 0) {
    console.error('Skriv: node verktyg/merga.ts <PR:ens nummer> <hela commit-id:t som ska mergas>');
    return 1;
  }
  const start = Date.now();
  let bett = false;
  let forra = '';
  let lasfel = 0;
  for (;;) {
    let lage: Lage;
    try {
      lage = las(nr, commit);
      lasfel = 0;
    } catch (fel) {
      // Ett enstaka avbrott mot GitHub ska inte fälla en lång väntan, men fem i rad är ett fel.
      lasfel += 1;
      if (lasfel >= 5) throw fel;
      await vila(PAUS);
      continue;
    }
    const beslut = avgor(lage);
    if (beslut.gor === 'klar') {
      console.log(beslut.skal);
      return 0;
    }
    if (beslut.gor === 'stopp') {
      console.error(`Mergar inte #${nr}: ${beslut.skal}`);
      return beslut.kod;
    }
    if (beslut.gor === 'merga') {
      gh('pr', 'merge', nr, '--merge', '--match-head-commit', commit);
      console.log(`#${nr} är mergad på ${commit}.`);
      return 0;
    }
    if (beslut.pa !== forra) console.log(`Väntar på ${beslut.pa}.`);
    forra = beslut.pa;
    if (beslut.saknarGranskning && Date.now() - start >= BE_EFTER && bordeBe(lage, bett)) {
      gh('pr', 'comment', nr, '--body', BEGARAN);
      console.log(`Bad om en granskning av ${commit}: ${BEGARAN}`);
      bett = true;
    }
    if (Date.now() - start >= TAK) {
      console.error(`Mergar inte #${nr}: tiden tog slut i väntan på ${beslut.pa}.`);
      return 3;
    }
    await vila(PAUS);
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2)).catch((fel: unknown) => {
    console.error(fel instanceof Error ? fel.message : String(fel));
    return 1;
  });
}
