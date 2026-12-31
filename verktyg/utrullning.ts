// Rullar ut spelservern på Render, låst till en commit på main:
//   node verktyg/utrullning.ts --tjanst spelserver --commit <40 hex> --produktion [--prova] [--vanta] [--rensa-cache]
//
// Allt som kan neka prövas före det enda anropet som skriver, i den ordning som rullaUt visar.
// Slutkod 2 är nekat, 1 är fel. Nyckeln, id:n, adressen och databasens mål kommer ur miljön (se FORMER) och skrivs aldrig ut.
// Kontrollen av databasen startar grund/databas/installera.ts, som läser sin egen adress ur SCOUT_MIGRATOR_ADRESS.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as vanta } from 'node:timers/promises';
import { parseArgs } from 'node:util';

export type Miljo = Readonly<Record<string, string | undefined>>;
export type Git = {
  /** Enda gången Git når nätet. */
  hamtaMain(): Promise<void>;
  liggerPaMain(commit: string): Promise<boolean>;
  /** Ur git remote, så att adressen inte står i koden. */
  repoadress(): Promise<string>;
  /** Sant om grund/databas i arbetskopian är den som commiten har. */
  sammaDatabasfiler(commit: string): Promise<boolean>;
};
/** Den databas som spelservern använder. */
export type Databasmal = { vard: string; databas: string };
export type Kommando = { commit: string; vanta: boolean; prova: boolean; rensaCache: boolean };
export type Utfall = { resultat: 'prova' | 'skapad' | 'lever'; commit: string; utrullning: string | null };
export type Omvarld = {
  miljo: Miljo;
  hamta: typeof fetch;
  git: Git;
  databasenKlar: (mal: Databasmal) => Promise<boolean>;
  vantaMs: (ms: number) => Promise<void>;
  nu: () => number;
  logga: (rad: string) => void;
};
/** Kör ett program och ger slutkoden, eller null när det inte startade eller avbröts. */
export type Kor = (argument: readonly string[]) => Promise<{ kod: number | null; ut: string }>;

export const FRAGA_VAR_MS = 30_000;
export const VANTA_HOGST_MS = 25 * 60_000;
export const TALDA_FEL = 3;
export const VERSIONSFORSOK = 10;

const API = 'https://api.render.com/v1';
const ANVANDNING =
  'Så här: node verktyg/utrullning.ts --tjanst spelserver --commit <40 hex> --produktion [--prova] [--vanta] [--rensa-cache]';
const COMMIT = /^[a-f0-9]{40}$/;
const UTRULLNING = /^dep-[a-z0-9]{20}$/;
const MISSLYCKADE = new Set<unknown>(['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled', 'deactivated']);
const ROT = join(import.meta.dirname, '..');
const DATABASFILER = 'grund/databas';
/**
 * Så heter tjänsten hos Render. Id:t kommer ur miljön och kan peka fel, och arbetsyta, repo och gren är lika för flera
 * tjänster. Namnet och typen är det som skiljer spelservern från dem.
 */
const TJANSTENS_NAMN = 'spelserver';
/** Bara det program som behöver en av dem får se den. */
const HEMLIGA = ['RENDER_API_KEY', 'SCOUT_MIGRATOR_ADRESS', 'SPELSERVER_DATABAS_URL', 'INGRESS_HEMLIGHET'];

/** Texten bär aldrig ett värde ur miljön, en adress eller något ur en svarskropp. */
export class UtrullningsFel extends Error {
  readonly kod: string;
  /** 2: nekat innan något skrevs. 1: något gick fel. */
  readonly slutkod: 1 | 2;

  constructor(kod: string, slutkod: 1 | 2, text: string) {
    super(text);
    this.name = 'UtrullningsFel';
    this.kod = kod;
    this.slutkod = slutkod;
  }
}
const neka = (kod: string, text: string): never => {
  throw new UtrullningsFel(kod, 2, text);
};
const fall = (kod: string, text: string): never => {
  throw new UtrullningsFel(kod, 1, text);
};

export function tolkaKommando(argument: readonly string[]): Kommando {
  const varden = lasFlaggor(argument);
  if (varden.tjanst !== TJANSTENS_NAMN) return neka('okand_tjanst', 'Bara tjänsten spelserver kan rullas ut.');
  if (!COMMIT.test(varden.commit ?? '')) return neka('ogiltig_commit', 'Commiten skrivs hel: 40 hexsiffror med små bokstäver.');
  if (!varden.produktion) return neka('produktion_saknas', 'Spelservern är produktion. Skriv ut --produktion.');
  return { commit: varden.commit!, vanta: varden.vanta, prova: varden.prova, rensaCache: varden['rensa-cache'] };
}

function lasFlaggor(argument: readonly string[]) {
  const av = { type: 'boolean', default: false } as const;
  try {
    return parseArgs({
      args: [...argument],
      options: { tjanst: { type: 'string' }, commit: { type: 'string' }, produktion: av, prova: av, vanta: av, 'rensa-cache': av },
    }).values;
  } catch {
    // Nodes egen text upprepar argumentet.
    return neka('ogiltiga_argument', ANVANDNING);
  }
}

/** Samma krav som ingressen har på sina adresser. */
function arAdress(varde: string): boolean {
  if (!URL.canParse(varde)) return false;
  const { protocol, origin, hostname } = new URL(varde);
  return protocol === 'https:' && origin === varde && !['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

const FORMER = {
  RENDER_API_KEY: (varde: string) => /^[A-Za-z0-9_-]{16,256}$/.test(varde),
  RENDER_ARBETSYTA_ID: (varde: string) => /^tea-[a-z0-9]{20}$/.test(varde),
  RENDER_SPELSERVER_ID: (varde: string) => /^srv-[a-z0-9]{20}$/.test(varde),
  SPELSERVER_ADRESS: arAdress,
  SPELSERVER_DATABAS_VARD: (varde: string) => /^[a-z\d][a-z\d.-]{0,252}$/.test(varde),
  SPELSERVER_DATABAS_NAMN: (varde: string) => /^[a-z_][\w-]{0,62}$/i.test(varde),
};

function lasMiljo(miljo: Miljo): Record<keyof typeof FORMER, string> {
  const las = (namn: keyof typeof FORMER): string => {
    const varde = miljo[namn];
    if (!varde) return neka('variabel_saknas', `Miljövariabeln ${namn} saknas.`);
    return FORMER[namn](varde) ? varde : neka('variabel_ogiltig', `Miljövariabeln ${namn} har fel form.`);
  };
  return {
    RENDER_API_KEY: las('RENDER_API_KEY'),
    RENDER_ARBETSYTA_ID: las('RENDER_ARBETSYTA_ID'),
    RENDER_SPELSERVER_ID: las('RENDER_SPELSERVER_ID'),
    SPELSERVER_ADRESS: las('SPELSERVER_ADRESS'),
    SPELSERVER_DATABAS_VARD: las('SPELSERVER_DATABAS_VARD'),
    SPELSERVER_DATABAS_NAMN: las('SPELSERVER_DATABAS_NAMN'),
  };
}

/** Git har ofta ssh-formen och Render https-formen av samma repo. */
function repoNyckel(adress: unknown): string | null {
  if (typeof adress !== 'string') return null;
  const traff = /^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)([a-z\d.-]+)[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/*$/i.exec(adress);
  return traff ? `${traff[1]}/${traff[2]}`.toLowerCase() : null;
}

/** Det som läses av en utrullning. Allt är okänt tills det är prövat. */
type Post = { id?: unknown; status?: unknown; commit?: { id?: unknown } | null } | null | undefined;
type Tjanstfalt = 'id' | 'name' | 'type' | 'ownerId' | 'repo' | 'branch' | 'suspended' | 'autoDeploy' | 'autoDeployTrigger';
type Tjanst = Partial<Record<Tjanstfalt, unknown>> | null;

const utrullningsId = (post: Post): string | null => (typeof post?.id === 'string' && UTRULLNING.test(post.id) ? post.id : null);
/** Statusen kommer ur en svarskropp, så bara Renders egen form skrivs ut. */
const visaStatus = (status: unknown): string => (typeof status === 'string' && /^[a-z_]{1,40}$/.test(status) ? status : 'okänd');

function skapaRender(hamta: typeof fetch, nyckel: string, tjanst: string) {
  const anropa = async (vag: string, kropp?: object): Promise<unknown> => {
    // Efter ett försök att skriva kan utrullningen finnas fast svaret uteblev. Därför skickas det aldrig om.
    const oklart = (kod: string, text: string): never =>
      kropp
        ? fall('utrullning_obekraftad', 'Render bekräftade inte utrullningen, men den kan vara skapad. Se efter hos Render innan du kör igen.')
        : fall(kod, text);
    let svar: Response;
    try {
      svar = await hamta(`${API}/services/${tjanst}${vag}`, {
        method: kropp ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: { Authorization: `Bearer ${nyckel}`, Accept: 'application/json', ...(kropp && { 'Content-Type': 'application/json' }) },
        ...(kropp && { body: JSON.stringify(kropp) }),
      });
    } catch {
      return oklart('render_nas_inte', 'Render gick inte att nå.');
    }
    // Kroppen läses aldrig vid fel: den kan upprepa det som skickades.
    if (svar.status >= 500) return oklart('render_tillfalligt_fel', `Render svarade ${svar.status}.`);
    if (svar.status === 429) return fall('render_tillfalligt_fel', 'Render svarade 429.');
    if (![200, 201, 202].includes(svar.status)) return fall('render_svarade_fel', `Render svarade ${svar.status}.`);
    if (svar.status === 202) return null;
    try {
      return await svar.json();
    } catch {
      return oklart('render_svar_olasligt', 'Svaret från Render gick inte att läsa.');
    }
  };
  return {
    tjanst: async () => (await anropa('')) as Tjanst,
    utrullning: async (id: string) => (await anropa(`/deploys/${id}`)) as Post,
    senaste: async (): Promise<Post[]> => {
      const rader = await anropa('/deploys?limit=20');
      if (!Array.isArray(rader)) return fall('render_svar_olasligt', 'Listan över utrullningar gick inte att läsa.');
      return rader.map((rad: { deploy?: Post } | null) => rad?.deploy);
    },
    skapa: async (commitId: string, rensaCache: boolean) =>
      (await anropa('/deploys', { commitId, clearCache: rensaCache ? 'clear' : 'do_not_clear' })) as Post,
  };
}

const arTillfalligt = (fel: unknown): fel is UtrullningsFel =>
  fel instanceof UtrullningsFel && ['render_nas_inte', 'render_tillfalligt_fel'].includes(fel.kod);

function provaTjanst(post: Tjanst, vantad: { id: string; arbetsyta: string; repo: string | null }): void {
  const skiljer = [
    post?.id !== vantad.id && 'id',
    post?.name !== TJANSTENS_NAMN && 'namn',
    post?.type !== 'web_service' && 'typ',
    post?.ownerId !== vantad.arbetsyta && 'arbetsyta',
    (vantad.repo === null || repoNyckel(post?.repo) !== vantad.repo) && 'repo',
    post?.branch !== 'main' && 'gren',
  ].filter(Boolean);
  if (skiljer.length > 0) neka('fel_tjanst', `Tjänsten hos Render stämmer inte: ${skiljer.join(', ')}.`);
  if (post?.suspended !== 'not_suspended') neka('tjansten_pausad', 'Tjänsten är pausad hos Render.');
  // Render har två fält för samma sak. Det nyare skiljer på varje commit och gröna checkar.
  if (post?.autoDeploy !== 'no' || (post.autoDeployTrigger ?? 'off') !== 'off') {
    neka('rullar_ut_sig_sjalv', 'Tjänsten rullar ut sig själv. Stäng av automatisk utrullning hos Render först.');
  }
}

export async function rullaUt(argument: readonly string[], omvarld: Omvarld): Promise<Utfall> {
  const { hamta, git, logga, vantaMs, nu } = omvarld;
  // 1 och 2. Argumenten och miljön.
  const { commit, ...val } = tolkaKommando(argument);
  const miljo = lasMiljo(omvarld.miljo);

  // 3. Commiten ligger på main.
  await git.hamtaMain();
  if (!(await git.liggerPaMain(commit))) neka('inte_pa_main', 'Commiten ligger inte på main.');
  logga(`Commit ${commit} ligger på main.`);

  // 4. Tjänsten hos Render är den väntade.
  const render = skapaRender(hamta, miljo.RENDER_API_KEY, miljo.RENDER_SPELSERVER_ID);
  const repo = repoNyckel(await git.repoadress());
  provaTjanst(await render.tjanst(), { id: miljo.RENDER_SPELSERVER_ID, arbetsyta: miljo.RENDER_ARBETSYTA_ID, repo });
  logga('Tjänsten hos Render stämmer.');

  // 5. Samma commit rullas inte redan ut, till exempel efter ett obekräftat försök.
  const fore = await render.senaste();
  if (fore.some((post) => post?.commit?.id === commit && post.status !== 'live' && !MISSLYCKADE.has(post.status))) {
    neka('pagar_redan', 'En utrullning av samma commit pågår.');
  }

  // 6. Spelserverns databas är klar. Först filerna, annars jämförs databasen med en annan commits filer.
  if (!(await git.sammaDatabasfiler(commit))) {
    neka('andra_databasfiler', `${DATABASFILER} i arbetskopian är inte som i commiten. Checka ut commiten först.`);
  }
  if (!(await omvarld.databasenKlar({ vard: miljo.SPELSERVER_DATABAS_VARD, databas: miljo.SPELSERVER_DATABAS_NAMN }))) {
    const kommando = `node ${DATABASFILER}/installera.ts med --vard, --databas och --roll migrator`;
    neka('databasen_inte_klar', `Databasen är inte klar för commiten, eller en annan än den som miljön anger. Kör ${kommando} och se skälet.`);
  }
  logga('Databasen som miljön anger är klar för commiten.');

  // 7. Hit når --prova.
  if (val.prova) {
    logga(`Prov: skulle rulla ut commit ${commit}${val.rensaCache ? ' med rensad cache' : ''}. Inget är skrivet.`);
    return { resultat: 'prova', commit, utrullning: null };
  }

  // 8. Det enda anropet som skriver.
  const senast = nu() + VANTA_HOGST_MS;
  const skapad = await render.skapa(commit, val.rensaCache);
  const provaCommit = (post: Post) => {
    if (post?.commit?.id !== commit) fall('fel_commit', 'Render rullar ut en annan commit än den som begärdes.');
  };
  if (skapad?.commit?.id) provaCommit(skapad);
  let id = utrullningsId(skapad);
  logga(id ? `Utrullning ${id} är skapad.` : 'Utrullningen är mottagen och står i kö.');
  if (!val.vanta) return { resultat: 'skapad', commit, utrullning: id };

  // 9. Vänta tills den lever.
  const kanda = new Set(fore.map(utrullningsId));
  let status = skapad?.status;
  let felIRad = 0;
  while (status !== 'live') {
    if (nu() >= senast) fall('tog_for_lang_tid', `Utrullningen var inte klar i tid. Senaste status: ${visaStatus(status)}.`);
    await vantaMs(FRAGA_VAR_MS);
    let post: Post;
    try {
      // En utrullning i kö saknar id. Det är den av samma commit som inte fanns i listan före anropet.
      id ??= utrullningsId((await render.senaste()).find((rad) => rad?.commit?.id === commit && !kanda.has(utrullningsId(rad))));
      post = id ? await render.utrullning(id) : undefined;
      felIRad = 0;
    } catch (fel) {
      // Ett avbrott i frågan säger inget om utrullningen.
      if (!arTillfalligt(fel) || ++felIRad > TALDA_FEL) throw fel;
      logga(`${fel.message} Frågar igen.`);
      continue;
    }
    if (!id) continue;
    provaCommit(post);
    if (post?.status !== status) logga(`Utrullning ${id}: ${visaStatus(post?.status)}.`);
    status = post?.status;
    if (MISSLYCKADE.has(status)) fall('utrullningen_foll', `Utrullningen föll: ${visaStatus(status)}.`);
  }

  // 10. Den gamla och den nya processen kan svara om vartannat en stund.
  for (let forsok = 1; ; forsok++) {
    const { version, halsa, klar } = await fragaSpelservern(hamta, miljo.SPELSERVER_ADRESS);
    // Hälsan är 200 också när bordens klocka står stilla. Då tas inga kommandon emot, så klar ska vara sann.
    if (version === commit && halsa === 200 && klar) break;
    if (forsok === VERSIONSFORSOK) {
      const svarat = `Version: ${version ?? 'inget svar'}. Hälsa: ${halsa ?? 'inget svar'}. Klar: ${klar ? 'ja' : 'nej'}.`;
      fall('svarar_inte_ratt', `Render säger att utrullningen lever, men spelservern svarar inte med commiten eller är inte klar. ${svarat}`);
    }
    await vantaMs(FRAGA_VAR_MS);
  }
  logga('Spelservern svarar med commiten och är klar.');
  return { resultat: 'lever', commit, utrullning: id };
}

async function fragaSpelservern(hamta: typeof fetch, adress: string): Promise<{ version: string | null; halsa: number | null; klar: boolean }> {
  const fraga = (vag: string) =>
    hamta(`${adress}${vag}`, { redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/json' } }).catch(() => null);
  let version: string | null = null;
  const versionssvar = await fraga('/version');
  if (versionssvar?.status === 200) {
    const innehall = (await versionssvar.json().catch(() => null)) as { commitSha?: unknown } | null;
    const varde = String(innehall?.commitSha ?? '').toLowerCase();
    if (COMMIT.test(varde)) version = varde;
  } else await versionssvar?.body?.cancel().catch(() => {});
  const halsosvar = await fraga('/halsa');
  let klar = false;
  if (halsosvar?.status === 200) {
    const innehall = (await halsosvar.json().catch(() => null)) as { klar?: unknown } | null;
    klar = innehall?.klar === true;
  } else await halsosvar?.body?.cancel().catch(() => {});
  return { version, halsa: halsosvar?.status ?? null, klar };
}

/** Git i arbetskopian. Gits egen text visas aldrig, eftersom den kan bära repots adress. */
export function skapaGit(kor: Kor): Git {
  const oklart = (vad: string): never => fall('git_foll', `Git kunde inte ${vad}.`);
  return {
    async hamtaMain() {
      const { kod } = await kor(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
      if (kod !== 0) oklart('hämta main');
    },
    async liggerPaMain(commit) {
      if ((await kor(['cat-file', '-e', `${commit}^{commit}`])).kod !== 0) return false;
      const { kod } = await kor(['merge-base', '--is-ancestor', commit, 'refs/remotes/origin/main']);
      return kod === 0 || (kod === 1 ? false : oklart('jämföra commiten med main'));
    },
    async repoadress() {
      const { kod, ut } = await kor(['remote', 'get-url', 'origin']);
      return kod === 0 ? ut.trim() : oklart('läsa repots adress');
    },
    async sammaDatabasfiler(commit) {
      const { kod } = await kor(['diff', '--quiet', '--no-ext-diff', commit, '--', DATABASFILER]);
      if (kod === 1) return false;
      // En ny fil som inte är tillagd syns inte i git diff.
      const nya = await kor(['ls-files', '--others', '--exclude-standard', '--', DATABASFILER]);
      if (kod !== 0 || nya.kod !== 0) oklart('jämföra databasens filer');
      return nya.ut.trim() === '';
    },
  };
}

/** Utan --kor läser installera.ts bara. Det slutar med 0 när inget återstår och databasen är precis den som anges. */
export function skapaDatabasfraga(fil: string, finns: (fil: string) => boolean, kor: Kor): Omvarld['databasenKlar'] {
  return async ({ vard, databas }) =>
    finns(fil) && (await kor([fil, '--vard', vard, '--databas', databas, '--roll', 'migrator'])).kod === 0;
}

/** Programmet får miljön utan hemligheterna, utom den som anges i far. Git startar i sin tur inloggningshjälpare, ssh och krokar. */
export function skapaKor(program: string, miljo: Miljo, far?: string): Kor {
  // Windows skiljer inte på stora och små bokstäver i namnen.
  const synlig = ([namn]: [string, unknown]) => namn.toUpperCase() === far || !HEMLIGA.includes(namn.toUpperCase());
  const env = { ...Object.fromEntries(Object.entries(miljo).filter(synlig)), GIT_TERMINAL_PROMPT: '0' };
  return (argument) =>
    new Promise((klar) => {
      const barn = execFile(program, [...argument], { cwd: ROT, env, windowsHide: true, timeout: 180_000 }, (_fel, ut) =>
        klar({ kod: barn.pid === undefined ? null : barn.exitCode, ut }),
      );
    });
}

/** Raden som skrivs när något gick fel. Ett oväntat fel kan bära vad som helst, så dess text visas inte. */
export const felrad = (fel: unknown): string =>
  fel instanceof UtrullningsFel
    ? `Utrullning ${fel.slutkod === 2 ? 'nekad' : 'misslyckad'} (${fel.kod}): ${fel.message}`
    : 'Utrullning misslyckad (ovantat_fel).';

if (import.meta.main) {
  const databasen = skapaKor(process.execPath, process.env, 'SCOUT_MIGRATOR_ADRESS');
  try {
    const utfall = await rullaUt(process.argv.slice(2), {
      miljo: process.env,
      hamta: fetch,
      git: skapaGit(skapaKor('git', process.env)),
      databasenKlar: skapaDatabasfraga(join(ROT, DATABASFILER, 'installera.ts'), existsSync, databasen),
      vantaMs: (ms) => vanta(ms),
      nu: Date.now,
      logga: (rad) => console.log(rad),
    });
    console.log(JSON.stringify(utfall));
  } catch (fel) {
    console.error(felrad(fel));
    process.exitCode = fel instanceof UtrullningsFel ? fel.slutkod : 1;
  }
}
