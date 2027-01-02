// Speglar byggkedjans Pythonfiler ur en kopia av games.
//
//   node tjanster/dealerworker/python/ta-in.ts <mapp med games> --fran <commit>                                   visar bara
//   node tjanster/dealerworker/python/ta-in.ts <mapp med games> --fran <commit> --namnlista <fil> --skriv         skriver
//   node tjanster/dealerworker/python/ta-in.ts <mapp med games> --fran <commit> --namnlista <fil> --utanfor <mapp>
//                                                                                       skriver bara det som hålls utanför Git
//
// Slutkod: 0 lika eller skrivet, 1 skiljer, 2 nekat. Utan namnlista skrivs inget.
//
// Koden i games läses men körs aldrig. Kommentarer och dokumenttexter tas bort, och reglerna i regler.ts körs. Allt räknas ut
// i minnet, så ett fel lämnar inget halvt efter sig. Repot är publikt: ett personnamn visas aldrig, bara var det står.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { INTAG, type Intag, type Kallfil } from './regler.ts';
import { baraKod, Lasfel, rensa, texterna } from './rensa.ts';

export type Svar = { rader: string[]; skiljer: boolean };
type Texter = Map<string, string>;

/** Något är fel med källan, och felet är en mening som går att visa som den är. */
export class Kallfel extends Error {}

const HAR = import.meta.dirname;
export const KVITTOFIL = 'kvitto.ts';

const lf = (text: string): string => text.replaceAll('\r\n', '\n');
export const avtryck = (text: string): string => createHash('sha256').update(lf(text)).digest('hex');
/** Data kan inte bära en kommentar, så den får inget huvud. */
const arData = (fil: string): boolean => fil.endsWith('.json');
/** Filerna som speglas, och de som läses men hålls utanför Git. */
const alla = ({ filer, utanforGit }: Intag): readonly Kallfil[] => [...filer, ...utanforGit];
const huvud = ({ ur, gor }: Kallfil): string => `# ${gor}\n# Speglad ur games (${ur}) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.\n\n`;

// ---- Namnlistan ----

/**
 * Ett reguljärt uttryck per rad, utan skillnad på stora och små bokstäver, och ett till när raden ser annorlunda ut utan
 * prickar och accenter. Tomma rader och rader som börjar med # hoppas över.
 */
export function lasNamnlista(text: string): RegExp[] {
  const uttryck = text.replace(/^\uFEFF/, '').split(/\r?\n/).flatMap((hel, i) => {
    const rad = hel.trim();
    if (!rad || rad.startsWith('#')) return [];
    try {
      const former = [...new Set([rad, rad.normalize('NFD').replace(/\p{M}/gu, '')])].map((form) => new RegExp(form, 'i'));
      if (!former.some((ett) => ett.test(''))) return former;
    } catch {
      // Felet bär uttrycket, så det visas inte.
    }
    throw new Kallfel(`Rad ${i + 1} i namnlistan är inget uttryck som går att använda.`);
  });
  if (!uttryck.length) throw new Kallfel('Namnlistan är tom.');
  return uttryck;
}

/** Ställena där ett namn står, utan namnet. \b ser inte gränsen mellan ett ord och _ eller en siffra, så raden prövas också utan dem. */
function namnen(texter: Texter, uttryck: readonly RegExp[]): string[] {
  const traffar = (text: string): boolean => uttryck.some((ett) => ett.test(text) || ett.test(text.replace(/[\d_]+/g, ' ')));
  return [...texter].flatMap(([fil, text], nr) => [
    ...(traffar(fil) ? [`Namnlistan träffar namnet på fil ${nr + 1} i regler.ts.`] : []),
    ...text.split('\n').flatMap((rad, i) => (traffar(rad) ? [`Namnlistan träffar ${traffar(fil) ? `fil ${nr + 1}` : fil} rad ${i + 1}.`] : [])),
  ]);
}

// ---- Speglingen ----

/** Alla filer i games som kan vara ett syskon, kod och data, på filens namn. */
function gamesFiler(mapp: string): Set<string> {
  const filer = ['motor', 'tester'].flatMap((del) => (existsSync(join(mapp, del)) ? readdirSync(join(mapp, del), { recursive: true, encoding: 'utf8' }) : []));
  return new Set(filer.filter((fil) => fil.endsWith('.py') || arData(fil)).map((fil) => posix.basename(fil.replaceAll('\\', '/'))));
}

/** Det filen läser som varken speglas eller är tillåtet, och hänvisningar till filer i games som inte följer med. */
function okandaLasningar(till: string, kod: string, intag: Intag, egna: ReadonlySet<string>): string[] {
  const filer = new Set(alla(intag).map(({ till }) => posix.basename(till)));
  const speglade = new Set([...filer].map((fil) => posix.basename(fil, '.py')));
  const platser = new Set(alla(intag).map((fil) => fil.till));
  const platsernas = new Set([...platser].filter((plats) => plats.includes('/')).map((plats) => plats.split('/')[0]!));
  const far = (modul: string): boolean => {
    // .syskon ligger i samma mapp, och bygge.grundperson.glb går från python/. Då ska filen ligga just där.
    if (/^\.\w/.test(modul)) return platser.has(posix.join(posix.dirname(till), `${modul.slice(1).replaceAll('.', '/')}.py`));
    const [forst = '', ...fler] = modul.split('.');
    if (fler.length > 0 && platsernas.has(forst)) return platser.has(`${modul.replaceAll('.', '/')}.py`);
    // Annars räknas paketet: scipy.sparse hör till scipy.
    return speglade.has(forst) || intag.moduler.includes(forst) || intag.moduler.includes(modul);
  };
  const ren = baraKod(kod);
  const importer = [
    ...[...ren.matchAll(/^[ \t]*from[ \t]+([\w.]+)[ \t]+import\b(.*)$/gm)].flatMap(([, modul = '', namn = '']) =>
      (/^\.+$/.test(modul) ? namn.split(',').map((ett) => modul + (ett.trim().split(/\s+/)[0] ?? '')) : [modul])),
    ...[...ren.matchAll(/^[ \t]*import[ \t]+([\w., \t]+)$/gm)].flatMap((traff) => traff[1]!.split(',').map((del) => del.trim().split(/\s+/)[0]!)),
  ];
  const satser = [...ren.matchAll(/(?:^|[;:])[ \t]*(?:from|import)\b/gm)].length;
  const okanda = importer.filter((modul) => !far(modul)).map((modul) => `läser ${modul}`);
  // En import som inte gick att läsa ovan får inte slinka förbi, och inte heller en som räknas fram när koden körs.
  const lasta = [...ren.matchAll(/^[ \t]*(?:from[ \t]+[\w.]+[ \t]+import\b|import[ \t]+[\w., \t]+$)/gm)].length;
  if (satser !== lasta) okanda.push('har en import som inte går att läsa');
  // importlib.metadata läser bara ett pakets version.
  if (/\b(?:__import__|importlib(?!\.metadata import )|runpy)\b/.test(ren)) okanda.push('läser in en modul med ett namn som räknas fram');
  // Dokumenttexten är borttagen, så den är None här. Koden skulle stanna när den körs.
  if (/\b__doc__\s*[.[]/.test(ren)) okanda.push('läser sin egen dokumenttext');
  for (const text of texterna(kod)) {
    for (const [fil] of text.matchAll(/\w+\.(?:py|json)\b/g)) if (egna.has(fil) && !filer.has(fil)) okanda.push(`namnger ${fil}`);
  }
  return [...new Set(okanda)];
}

function provaData(fil: string, text: string): void {
  try {
    JSON.parse(text);
  } catch {
    throw new Kallfel(`${fil} är inte JSON efter reglerna.`);
  }
}

/** Alla filer i intaget, färdiga att skriva. Kastar ett fel om något inte går ihop. */
export function spegla(kalla: Texter, intag: Intag, egna: ReadonlySet<string> = new Set()): Texter {
  for (const { namn, fil } of intag.regler) if (!kalla.has(fil)) throw new Kallfel(`Regeln "${namn}" gäller ${fil}, som inte speglas.`);
  return new Map(alla(intag).map((fil) => {
    const { ur, till } = fil;
    try {
      let kod = arData(till) ? kalla.get(till)! : rensa(kalla.get(till)!);
      for (const { namn, traffar, sok, mot } of intag.regler.filter((regel) => regel.fil === till)) {
        const fick = [...kod.matchAll(sok)].length;
        if (fick !== traffar) throw new Kallfel(`Regeln "${namn}" ska träffa ${traffar} gånger i ${till} men träffar ${fick}. Rätta den i regler.ts.`);
        kod = kod.replace(sok, mot);
      }
      if (arData(till)) {
        provaData(till, kod);
        return [till, kod] as const;
      }
      if (rensa(kod) !== kod) throw new Kallfel(`En regel lämnade en kommentar eller tomma rader i ${till}.`);
      const okanda = okandaLasningar(till, kod, intag, egna);
      if (okanda.length) throw new Kallfel(`${ur} ${okanda.join(', ')}, som inte står i regler.ts.`);
      return [till, huvud(fil) + kod] as const;
    } catch (fel) {
      if (fel instanceof Lasfel) throw new Kallfel(`${ur} går inte att läsa. ${fel.message}`);
      throw fel;
    }
  }));
}

// ---- Kvittot ----

type Rad = { ur: string; fore: string; efter: string; varfor?: string };
type Kvitto = { fran: string; filer: Map<string, Rad> };

const kvittorader = (filer: Iterable<[string, Rad]>): string[] =>
  [...filer].flatMap(([till, { ur, fore, efter, varfor }]) => [
    `    '${till}': {`, `      ur: '${ur}',`, `      fore: '${fore}',`, `      efter: '${efter}',`, ...(varfor === undefined ? [] : [`      varfor: '${varfor}',`]), '    },',
  ]);

const kvittotext = ({ fran, filer, utanforGit }: Kvitto & { utanforGit: Map<string, Rad> }): string =>
  [
    '// Kvittot för speglingen ur games. ta-in.ts skriver det. Ändra det aldrig för hand.',
    '// `fore` är avtrycket (sha256) av filen i games och `efter` av vår. Båda räknas med radslutet LF.',
    'export const KVITTO: {',
    '  readonly fran: string;',
    '  readonly filer: Readonly<Record<string, { readonly ur: string; readonly fore: string; readonly efter: string }>>;',
    '  /** Ligger med avsikt inte i Git. Bara filen med avtrycket `efter` duger när kedjan körs. */',
    '  readonly utanforGit: Readonly<Record<string, { readonly ur: string; readonly fore: string; readonly efter: string; readonly varfor: string }>>;',
    '} = {',
    `  fran: '${fran}',`,
    '  filer: {',
    ...kvittorader(filer),
    '  },',
    '  utanforGit: {',
    ...kvittorader(utanforGit),
    '  },',
    '};',
    '',
  ].join('\n');

/** Båda delarna, för frågan om vad som inte längre står i intaget. */
function lasKvitto(text: string): Kvitto {
  const rader = text.matchAll(/^ {4}'(.+)': \{\n {6}ur: '(.+)',\n {6}fore: '(.+)',\n {6}efter: '(.+)',$/gm);
  return {
    fran: /^ {2}fran: '(.+)',$/m.exec(text)?.[1] ?? '',
    filer: new Map([...rader].map(([, till, ur, fore, efter]) => [till!, { ur: ur!, fore: fore!, efter: efter! }])),
  };
}

// ---- Kommandot ----

/** Är mappen en egen git-kopia ska den stå på den commit som sägs, utan egna ändringar. Annars ljuger kvittot. */
function provaCommit(mapp: string, fran: string): void {
  if (!/^[0-9a-f]{40}$/.test(fran)) throw new Kallfel('Efter --fran ska det stå vilken commit i games mappen är: hela avtrycket, 40 tecken.');
  if (!existsSync(join(mapp, '.git'))) return;
  const git = (...argument: string[]): string => {
    const { status, stdout } = spawnSync('git', ['-C', mapp, '-c', 'core.fsmonitor=false', ...argument], { encoding: 'utf8', windowsHide: true });
    if (status !== 0) throw new Kallfel('Git svarar inte i mappen med games.');
    return stdout.trim();
  };
  if (git('rev-parse', 'HEAD') !== fran) throw new Kallfel('Mappen med games står på en annan commit än den som står efter --fran.');
  if (git('status', '--porcelain', '--', 'motor', 'tester', 'gemensamt')) throw new Kallfel('Mappen med games har egna ändringar. Läs en ren kopia.');
}

/** Alla ord i namn och texter. Huvudet räknas inte. */
const orden = (texter: Iterable<string>): Set<string> =>
  new Set([...texter].flatMap((text) => text.replace(/^(?:#.*\n){2}/, '').match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? []));

const iGit = (mapp: string): boolean => existsSync(join(mapp, '.git')) || (dirname(mapp) !== mapp && iGit(dirname(mapp)));
const arLank = (vag: string): boolean => lstatSync(vag, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

/**
 * Mappens verkliga plats, också när de sista delarna inte finns än. En länk på vägen följs, precis som skrivningen följer den:
 * annars hade en länk in i ett repo sett ut att ligga utanför Git.
 */
function verkligMapp(mapp: string): string {
  const hel = resolve(mapp);
  try {
    return realpathSync(hel);
  } catch {
    if (arLank(hel)) throw new Kallfel('Mappen efter --utanfor är en länk som inte leder någonstans.');
    return dirname(hel) === hel ? hel : join(verkligMapp(dirname(hel)), basename(hel));
  }
}

type Val = {
  readonly skriv?: boolean;
  readonly mal?: string;
  readonly intag?: Intag;
  /** Listans text, inte dess sökväg. */
  readonly namnlista?: string;
  /** Mappen där filerna som hålls utanför Git skrivs, och inget annat. */
  readonly utanfor?: string;
};

/** Jämför med det som finns i `mal`, och skriver filerna och kvittot när `skriv` är satt. Svaret är raderna som visas. */
export function taIn(mapp: string, fran: string, { skriv = false, mal = HAR, intag = INTAG, namnlista, utanfor: onskad }: Val = {}): Svar {
  const utanfor = onskad === undefined ? undefined : verkligMapp(onskad);
  if (utanfor !== undefined && (skriv || iGit(utanfor))) throw new Kallfel('Mappen efter --utanfor ska ligga utanför Git, och --skriv körs för sig.');
  if ((skriv || utanfor !== undefined) && namnlista === undefined) throw new Kallfel('Ange --namnlista <fil utanför Git>. Utan den skrivs inget.');
  const uttryck = namnlista === undefined ? [] : lasNamnlista(namnlista);
  provaCommit(mapp, fran);
  const kalla: Texter = new Map(alla(intag).map(({ ur, till }) => {
    const fil = join(mapp, ur);
    if (!existsSync(fil)) throw new Kallfel(`Mappen är inte games: ${ur} saknas i den.`);
    return [till, lf(readFileSync(fil, 'utf8'))];
  }));
  const las = (fil: string): string => (existsSync(join(mal, fil)) ? lf(readFileSync(join(mal, fil), 'utf8')) : '');
  const gammalt = lasKvitto(las(KVITTOFIL));
  const texter = spegla(kalla, intag, gamesFiler(mapp));
  const rad = ({ ur, till }: Kallfil): Rad => ({ ur, fore: avtryck(kalla.get(till)!), efter: avtryck(texter.get(till)!) });
  const kvitto = kvittotext({
    fran, filer: new Map(intag.filer.map((en) => [en.till, rad(en)])), utanforGit: new Map(intag.utanforGit.map((en) => [en.till, { ...rad(en), varfor: en.varfor }])),
  });
  const traffar = namnen(new Map([...texter, [KVITTOFIL, kvitto]]), uttryck);
  if (traffar.length) throw new Kallfel([...traffar, 'Inget är skrivet.'].join('\n'));
  if (utanfor !== undefined) {
    mkdirSync(utanfor, { recursive: true });
    // Mappen prövas en gång till där den nu finns, och en fil som redan är en länk skrivs aldrig igenom.
    if (iGit(realpathSync(utanfor))) throw new Kallfel('Mappen efter --utanfor ska ligga utanför Git, och --skriv körs för sig.');
    const lankar = intag.utanforGit.filter(({ till }) => arLank(join(utanfor, till)));
    if (lankar.length) throw new Kallfel(`${lankar.map(({ till }) => till).join(', ')} är en länk i mappen efter --utanfor. Ta bort den först. Inget är skrivet.`);
    for (const { till } of intag.utanforGit) writeFileSync(join(utanfor, till), texter.get(till)!);
    return { rader: intag.utanforGit.map((en) => `${en.till} är skriven utanför Git. Avtryck: ${rad(en).efter}`), skiljer: false };
  }

  const nya: Texter = new Map(intag.filer.map(({ till }) => [till, texter.get(till)!]));
  const medAvsikt = intag.utanforGit.map(({ till, varfor }) => `${till} ligger med avsikt utanför Git. ${varfor}`);

  const har = new Map([...nya.keys()].map((fil) => [fil, las(fil)]));
  const rader = [...nya].flatMap(([fil, text]) => {
    const forr = har.get(fil)!;
    if (forr === text) return [];
    if (!forr) return [`${fil} är ny.`];
    const [a, b] = [forr.split('\n'), text.split('\n')];
    return [`${fil}: ${b.filter((rad) => !a.includes(rad)).length} rader är nya och ${a.filter((rad) => !b.includes(rad)).length} är borta.`];
  });
  for (const fil of gammalt.filer.keys()) if (!texter.has(fil)) rader.push(`${fil} speglas inte längre. Ta bort filen.`);
  const kanda = orden(har.values());
  const okanda = [...orden(nya.values())].filter((ord) => !kanda.has(ord)).toSorted();
  if (okanda.length) rader.push('', 'Nya ord i namn och texter. Läs dem: inget personnamn får följa med.', okanda.join(' '), '');
  if (kvitto !== las(KVITTOFIL)) rader.push(gammalt.fran === fran ? 'Kvittot skiljer.' : `Kvittot säger ${gammalt.fran || 'ingenting'}. Mappen är ${fran}.`);

  if (!rader.length) return { rader: [...medAvsikt, 'Inget skiljer.'], skiljer: false };
  rader.push(...medAvsikt);
  if (!skriv) return { rader: [...rader, 'Kör igen med --namnlista <fil> --skriv för att skriva filerna.'], skiljer: true };
  for (const [fil, text] of [...nya, [KVITTOFIL, kvitto] as const]) {
    mkdirSync(join(mal, posix.dirname(fil)), { recursive: true });
    writeFileSync(join(mal, fil), text);
  }
  return { rader: [...rader, `${nya.size} filer och kvittot är skrivna.`], skiljer: false };
}

/** Listans text. Felet bär varken sökvägen eller innehållet. */
function lasLista(fil: string): string {
  try {
    return readFileSync(fil, 'utf8');
  } catch {
    throw new Kallfel('Namnlistan gick inte att läsa.');
  }
}

if (import.meta.main) {
  const ord = process.argv.slice(2);
  const varde = (flagga: string): string | undefined => {
    const plats = ord.indexOf(flagga);
    return plats < 0 ? undefined : ord.splice(plats, 2)[1];
  };
  const [fran, lista, utanfor] = [varde('--fran'), varde('--namnlista'), varde('--utanfor')];
  const skriv = ord.includes('--skriv');
  const [mapp, ...fler] = ord.filter((o) => o !== '--skriv');
  try {
    if (!mapp || !fran || fler.length || mapp.startsWith('-')) {
      throw new Kallfel('Skriv vilken mapp games ligger i och vilken commit den är: node tjanster/dealerworker/python/ta-in.ts <mapp med games> --fran <commit> [--namnlista <fil> --skriv | --namnlista <fil> --utanfor <mapp>]');
    }
    const { rader, skiljer } = taIn(mapp, fran, { skriv, utanfor, namnlista: lista === undefined ? undefined : lasLista(lista) });
    console.log(rader.join('\n'));
    if (skiljer) process.exitCode = 1;
  } catch (fel) {
    if (!(fel instanceof Kallfel)) throw fel;
    console.error(fel.message);
    process.exitCode = 2;
  }
}
