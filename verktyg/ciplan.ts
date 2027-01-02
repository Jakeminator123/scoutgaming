// Vilka jobb i CI som ändringen behöver: node verktyg/ciplan.ts
// Jobbet plan i ci.yml kör programmet först, utan npm ci. De andra jobben startar bara om de står i svaret, och slutjobbet
// CI godkänner ett överhoppat jobb bara om det inte gör det. Jobbet kod körs alltid.
//
// Urvalet räknas ur koden, inte ur en lista över sökvägar. Från jobbets provfiler följs varje sträng som namnger en fil, en
// mapp eller ett paket i repot: importer, new URL(), join() och program som startas. Ett paket som nås räknas helt, med
// sina dependencies i alla led. Jobbet behövs när en ändrad fil ligger i något av det.
// Undantaget är pythonkedjan, som har en egen lista: se PYTHONKEDJAN.
//
// Allt körs för hand, i en PR mot en annan gren än main, på main när pushen inte är precis en sammanslagning, när en ändrad
// fil inte hör till något paket och inte är ett dokument, och vid ett fel här.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import process from 'node:process';
import { lasImporter } from './granser.ts';
import { hittaProv, valdaProv, valjDel } from './prov.ts';
import { repotsFiler } from './repo.ts';

const DATABASKORAREN = 'prov/databas/kor.ts';
const DATABASDELAR = 4;

/** Jobben som planen väljer bland, och det de kör. ci.test.ts kräver att ci.yml har precis de här, med samma kommandon. */
export const JOBB: Readonly<Record<string, string>> = {
  bygg: 'npm run bygg',
  ...Object.fromEntries(Array.from({ length: DATABASDELAR }, (_, i) => [`databas-${i + 1}`, `node ${DATABASKORAREN} --del ${i + 1}/${DATABASDELAR}`])),
  'klick-bordet-1': 'node verktyg/prov.ts prov/klick/startat/bordet --del 1/2',
  'klick-bordet-2': 'node verktyg/prov.ts prov/klick/startat/bordet --del 2/2',
  'klick-sidan-1': 'node verktyg/prov.ts prov/klick/startat/sidan --del 1/5',
  'klick-sidan-2': 'node verktyg/prov.ts prov/klick/startat/sidan --del 2/5',
  'klick-sidan-3': 'node verktyg/prov.ts prov/klick/startat/sidan --del 3/5',
  'klick-sidan-4': 'node verktyg/prov.ts prov/klick/startat/sidan --del 4/5',
  'klick-sidan-5': 'node verktyg/prov.ts prov/klick/startat/sidan --del 5/5',
  // Filerna räknas upp: studion, gra-studion, dealern och egna-filer startar var sitt av allt, och med --del hade en ny fil kunnat flytta ihop dem.
  'klick-studion-1': 'node verktyg/prov.ts prov/klick/startat/studion/studion.test.ts',
  'klick-studion-2': 'node verktyg/prov.ts prov/klick/startat/studion/gra-studion.test.ts prov/klick/startat/studion/klippvalen.test.ts prov/klick/startat/studion/scenrutterna.test.ts prov/klick/startat/studion/tagningsplanen.test.ts prov/klick/startat/studion/uppladdningen.test.ts',
  'klick-studion-3': 'node verktyg/prov.ts prov/klick/startat/studion/dealern.test.ts',
  'klick-studion-4': 'node verktyg/prov.ts prov/klick/startat/studion/egna-filer.test.ts',
  'klick-film': 'node verktyg/prov.ts prov/klick/startat/film',
  spelserver: 'node verktyg/avbild.ts',
  dealerworker: 'node tjanster/dealerworker/prov/avbild.ts',
  pythonkedjan: 'node tjanster/dealerworker/python/prov/kedjan.ts',
};
/**
 * Det enda som ger jobbet pythonkedjan: kedjan, containern, och det som kedjan läser utanför sin mapp. Resten av dealerworkern
 * provar jobbet dealerworker i samma avbild. ci.test.ts läser kedjans filer och fäller en som saknas här.
 */
export const PYTHONKEDJAN = [
  'tjanster/dealerworker/python', 'tjanster/dealerworker/Dockerfile', 'tjanster/dealerworker/Dockerfile.dockerignore', 'tjanster/dealerworker/som-node.sh',
  'tjanster/dealerworker/steg.ts', 'tjanster/dealerworker/utanfor-git.ts', 'innehall/rigg/leder.json', 'innehall/rigg/standard.json', 'innehall/rigg/mimik.json',
];
/** Prövar dokumenten, gränserna och all kod som inte behöver databas, Chrome eller docker. Körs alltid. */
export const ALLTID = 'kod';

/** Planer, kvitton och körfiler. Bara jobbet kod läser dem. */
const DOKUMENT = 'nystart/';
/**
 * Bara en PR mot den här grenen riktas, och bara pushar till den. En PR mot en annan gren kan senare byta bas hit, och då
 * följer den andra grenens kod med.
 */
const HUVUDGREN = 'main';
const LASFILEN = 'package-lock.json';
/**
 * Filer utanför paketen som inget program läser av sig självt: den som läser dem skriver namnet i sin kod, och då syns det
 * här. Alla andra filer utanför paketen, som package.json, tsconfig.json och verktyg/prov.ts, kan ändra vad som helst.
 */
const lasesVidNamn = (fil: string): boolean => fil === 'granser.json' || fil === LASFILEN || fil.endsWith('.md');

export type Plan = {
  /** Jobben som ska köras, alltid med kod. */
  jobb: string[];
  /** Mapparna som databasjobben kör. Tom betyder alla. */
  databasmappar: string[];
  /** Filen eller orsaken som avgjorde, per jobb. */
  skal: Record<string, string>;
};

const allt = (orsak: string): Plan => ({
  jobb: [ALLTID, ...Object.keys(JOBB)],
  databasmappar: [],
  skal: Object.fromEntries(Object.keys(JOBB).map((id) => [id, orsak])),
});

// ---------------------------------------------------------------------------------------------------------------
// Repot: paketen, och vad varje fil namnger

const KOD = /\.(?:[cm]?[jt]s|[jt]sx)$/;
type Paket = { namn: string; beroenden: string[]; bygg: boolean; dorrar: Readonly<Record<string, unknown>> };
/**
 * Det som en fil namnger: filer, mappar och paketens mappar. rot är sant när den går upp ur sitt paket utan att säga vart. dorrar är
 * filerna bakom en dörr i ett paket i prov/ som bara har egna dörrar: '@scout/prov-klick/provdocka' är dockan, inte hela prov/klick.
 */
type Namngivet = { filer: string[]; mappar: string[]; paket: string[]; dorrar: string[]; rot: boolean };

export type Repo = {
  rot: string;
  finns: ReadonlySet<string>;
  paket: ReadonlyMap<string, Paket>;
  /** Filerna i varje paket. Ett paket inne i ett annat har sina egna. */
  filerI: ReadonlyMap<string, string[]>;
  namnger: (fil: string) => Namngivet;
  /** Provfilerna som prov/databas/kor.ts kör utan mappar. */
  databasproven: () => readonly string[];
  /** Det som redan är följt, per kommando eller provfil. Det beror bara på repot, inte på vad som är ändrat. */
  foljt: Map<string, Last>;
};

/** Paketets mapp, den närmaste med en package.json, eller null för en fil utanför paketen. */
const agare = (paket: ReadonlyMap<string, unknown>, fil: string): string | null => {
  let mapp = posix.dirname(fil);
  while (mapp !== '.' && !paket.has(mapp)) mapp = posix.dirname(mapp);
  return mapp === '.' ? null : mapp;
};

/** Ett paket som någon annan läser släpper aldrig ut sina prov, se regel 1 i granser.ts. */
const arProv = (paket: string, fil: string): boolean => /\.test\.tsx?$/.test(fil) || /(?:^|\/)prov\//.test(fil.slice(paket.length + 1));

export function lasRepot(rot: string, filer: readonly string[] = repotsFiler(rot).map(({ sokvag }) => sokvag)): Repo {
  const finns = new Set(filer.filter((fil) => !fil.startsWith(DOKUMENT)));
  const mappar = new Set<string>();
  for (const fil of finns) for (let mapp = posix.dirname(fil); mapp !== '.'; mapp = posix.dirname(mapp)) mappar.add(mapp);

  const paket = new Map<string, Paket>();
  for (const fil of finns) {
    if (posix.basename(fil) !== 'package.json' || fil === 'package.json') continue;
    const data = JSON.parse(readFileSync(join(rot, fil), 'utf8')) as { name?: string; exports?: Record<string, unknown>; dependencies?: object; scripts?: Record<string, string> };
    paket.set(posix.dirname(fil), { namn: String(data.name), beroenden: Object.keys(data.dependencies ?? {}), bygg: data.scripts?.['bygg'] !== undefined, dorrar: data.exports ?? {} });
  }
  const mappFor = new Map([...paket].map(([mapp, { namn }]) => [namn, mapp]));
  const filerI = new Map<string, string[]>([...paket.keys()].map((mapp) => [mapp, []]));
  for (const fil of finns) filerI.get(agare(paket, fil) ?? '')?.push(fil);

  const lasta = new Map<string, Namngivet>();
  const namnger = (fil: string): Namngivet => {
    const redan = lasta.get(fil);
    if (redan) return redan;
    const svar: Namngivet = { filer: [], mappar: [], paket: [], dorrar: [], rot: false };
    lasta.set(fil, svar);
    if (!KOD.test(fil)) return svar;
    const eget = agare(paket, fil);
    const { strangar, mask, importer } = lasImporter(readFileSync(join(rot, fil), 'utf8'));
    // Filens egen mapp kan läsas utan ett namn: readdirSync(import.meta.dirname) och new URL('.', import.meta.url).
    if (/\bimport\s*\.\s*meta\s*\.\s*dirname\b(?!\s*,\s*['"`])/.test(mask) || importer.some(({ url, mal }) => url && mal === '.')) svar.mappar.push(posix.dirname(fil));
    for (const { text } of strangar) {
      // Resten av en mall räknas ut när koden körs. Då gäller hela mappen före den.
      const hal = text.indexOf('${');
      const ord = hal < 0 ? text : text.slice(0, text.lastIndexOf('/', hal) + 1);
      const annat = /^@[^/]+\/[^/]+/.exec(ord)?.[0];
      const hos = mappFor.get(annat ?? '');
      if (annat !== undefined && hos !== undefined) {
        const { dorrar } = paket.get(hos)!;
        const dorr = hos.startsWith('prov/') && dorrar['.'] === undefined ? dorrar[`.${ord.slice(annat.length)}`] : undefined;
        const bakom = typeof dorr === 'string' ? posix.join(hos, dorr) : '';
        // En dörr som inte hittas räknar hela paketet.
        if (finns.has(bakom)) svar.dorrar.push(bakom, `${hos}/package.json`);
        else svar.paket.push(hos);
      }
      if (!/^[\w.@[\]()-][\w.@[\]()/-]*$/.test(ord) || ord === '.') continue;
      const fran = posix.dirname(fil);
      // Med ./ eller ../ gäller sökvägen filens mapp. Annars kan den gälla filens mapp, paketet eller roten.
      const relativ = /^\.\.?(?:\/|$)/.test(ord);
      for (const bas of new Set(relativ ? [fran] : [fran, eget ?? '.', '.'])) {
        const mal = posix.join(bas, ord).replace(/\/$/, '');
        const iEget = eget !== null && (mal === eget || mal.startsWith(`${eget}/`));
        if (relativ && /^[./]+$/.test(ord) && !iEget) svar.rot = true;
        else if (finns.has(mal)) svar.filer.push(mal);
        // Ett ensamt ord är oftast bara ett ord. En mapp skrivs med snedstreck.
        else if (mappar.has(mal) && ord.includes('/') && (relativ || mal.includes('/'))) svar.mappar.push(mal);
      }
    }
    return svar;
  };
  let databasprov: readonly string[] | undefined;
  return { rot, finns, paket, filerI, namnger, databasproven: () => (databasprov ??= hittaProv(rot).egna), foljt: new Map() };
}

// ---------------------------------------------------------------------------------------------------------------
// Vad ett jobb läser

export type Last = {
  /** Filerna som nås en i taget, också de i roten. */
  filer: ReadonlySet<string>;
  /** Paketen som nås, med alla filer utom proven. */
  paket: ReadonlySet<string>;
  /** Paketen som jobbets egna prov ligger i. */
  egna: ReadonlySet<string>;
  /** Filer och mappar. Finns listan är det bara de som ger jobbet, och inget annat följs. */
  bara?: readonly string[];
};
type Start = { filer: readonly string[]; paket: readonly string[]; bara?: readonly string[] };

/** Det som ett kommando i JOBB börjar i. Kastar för ett kommando som inte känns igen. */
export function starten(repo: Repo, kommando: string): Start {
  if (kommando === 'npm run bygg') return { filer: [], paket: [...repo.paket].filter(([, { bygg }]) => bygg).map(([mapp]) => mapp) };
  if (kommando === 'node verktyg/avbild.ts') return { filer: ['verktyg/avbild.ts'], paket: [] };
  // Paketet ger också de andra som containerfilen kopierar in: avbild.test.ts där kräver att de är dess dependencies, i alla led.
  if (kommando === 'node tjanster/dealerworker/prov/avbild.ts') return { filer: ['tjanster/dealerworker/prov/avbild.ts'], paket: ['tjanster/dealerworker'] };
  if (kommando === 'node tjanster/dealerworker/python/prov/kedjan.ts') return { filer: ['tjanster/dealerworker/python/prov/kedjan.ts'], paket: [], bara: PYTHONKEDJAN };
  const [, program, valt = '', del] = /^node (\S+)((?: (?!--)\S+)*)(?: --del (\S+))?$/.exec(kommando) ?? [];
  const valda = valt.split(' ').slice(1);
  const alla = program === DATABASKORAREN && valda.length === 0 ? repo.databasproven() : program === 'verktyg/prov.ts' && valda.length > 0 ? valdaProv(repo.rot, valda).filer : [];
  const filer = del === undefined ? alla : (valjDel(alla, del) ?? []);
  if (filer.length === 0) throw new Error(`Planen vet inte vilka prov det här kör: ${kommando}`);
  return { filer: program === DATABASKORAREN ? [...filer, DATABASKORAREN] : filer, paket: [] };
}

/** Allt som nås från starten, i alla led. */
function folj(repo: Repo, start: Start): Last {
  if (start.bara) return { filer: new Set(start.filer), paket: new Set(), egna: new Set(), bara: start.bara };
  const filer = new Set<string>();
  const paket = new Set<string>();
  const kvar: string[] = [];
  const taFil = (fil: string): void => {
    if (!filer.has(fil)) kvar.push(fil);
    filer.add(fil);
  };
  const taPaket = (mapp: string): void => {
    if (paket.has(mapp)) return;
    paket.add(mapp);
    for (const fil of repo.filerI.get(mapp)!) if (!arProv(mapp, fil)) taFil(fil);
    for (const [annat, { namn }] of repo.paket) if (repo.paket.get(mapp)!.beroenden.includes(namn)) taPaket(annat);
  };
  for (const mapp of start.paket) taPaket(mapp);
  for (const fil of start.filer) taFil(fil);
  for (let fil = kvar.pop(); fil !== undefined; fil = kvar.pop()) {
    const eget = agare(repo.paket, fil);
    const ta = (mal: string): void => {
      const annat = agare(repo.paket, mal);
      if (annat !== null && annat !== eget) taPaket(annat);
      taFil(mal);
    };
    const { filer: namngivna, mappar, paket: andra, dorrar } = repo.namnger(fil);
    for (const mal of dorrar) taFil(mal);
    for (const mapp of andra) if (mapp !== eget) taPaket(mapp);
    for (const mal of namngivna) ta(mal);
    for (const mapp of mappar) {
      for (const mal of repo.finns) {
        if (!mal.startsWith(`${mapp}/`)) continue;
        // Den som läser en mapp ovanför proven menar koden, inte proven.
        const hos = agare(repo.paket, mal);
        if (hos === null || !arProv(hos, mal) || arProv(hos, `${mapp}/`)) ta(mal);
      }
    }
  }
  return { filer, paket, egna: new Set([...start.paket, ...start.filer.flatMap((fil) => agare(repo.paket, fil) ?? [])]) };
}

const foljdEnGang = (repo: Repo, nyckel: string, start: () => Start): Last => {
  const last = repo.foljt.get(nyckel) ?? folj(repo, start());
  repo.foljt.set(nyckel, last);
  return last;
};
/** Det som jobbet med kommandot läser. */
export const jobbetLaser = (repo: Repo, kommando: string): Last => foljdEnGang(repo, kommando, () => starten(repo, kommando));
/** Det som ett enda databasprov läser, med köraren. */
const databasprovetLaser = (repo: Repo, prov: string): Last => foljdEnGang(repo, prov, () => ({ filer: [prov, DATABASKORAREN], paket: [] }));

/** Sant när den ändrade filen kan ändra vad jobbet gör. */
function beror(repo: Repo, last: Last, fil: string): boolean {
  if (last.bara) return last.bara.some((del) => fil === del || fil.startsWith(`${del}/`));
  if (last.filer.has(fil)) return true;
  const mapp = agare(repo.paket, fil);
  if (mapp === null) return false;
  if (last.paket.has(mapp) && !arProv(mapp, fil)) return true;
  // Jobbets egna paket räknas helt. Paketen i prov/ delas av flera jobb: där räknas inte den kod och de dokument som finns
  // kvar men som jobbets prov inte når.
  return last.egna.has(mapp) && !(mapp.startsWith('prov/') && /\.(?:tsx?|md)$/.test(fil) && repo.finns.has(fil));
}

// ---------------------------------------------------------------------------------------------------------------
// Planen

/**
 * Paketen vars rader i låsfilen är ändrade, eller null när något annat är det: ett paket utifrån, roten eller formen. Ett
 * nytt beroende mellan två av våra egna paket ändrar bara deras egna rader, och når då bara den som läser dem.
 */
export function lasfilensPaket(fore: string, efter: string): string[] | null {
  type Post = { link?: boolean; resolved?: string };
  const [a, b] = [fore, efter].map((text) => JSON.parse(text) as { packages: Record<string, Post> }) as [{ packages: Record<string, Post> }, { packages: Record<string, Post> }];
  const lika = (x: unknown, y: unknown): boolean => JSON.stringify(x) === JSON.stringify(y);
  if (!lika({ ...a, packages: 0 }, { ...b, packages: 0 })) return null;
  const mappar = new Set<string>();
  for (const plats of new Set([...Object.keys(a.packages), ...Object.keys(b.packages)])) {
    const poster = [a.packages[plats], b.packages[plats]];
    if (lika(poster[0], poster[1])) continue;
    for (const post of poster) {
      if (post === undefined) continue;
      const egen = post.link === true ? post.resolved : /(?:^|\/)node_modules\//.test(plats) ? undefined : plats;
      if (!egen) return null;
      mappar.add(egen);
    }
  }
  return [...mappar].sort();
}

/**
 * Mapparna med de databasprov som ändringen berör, och filerna som körs när körarna får mapparna. Tomma mappar betyder
 * alla: när mer än hälften berörs, eller när en mapp inte går att skicka vidare som den är.
 */
function databasurval(repo: Repo, andrade: readonly string[]): { mappar: string[]; filer: readonly string[]; skal: string } {
  const alla = repo.databasproven();
  const berorda = new Map<string, string>();
  for (const prov of alla) {
    const last = databasprovetLaser(repo, prov);
    const orsak = andrade.find((fil) => beror(repo, last, fil));
    if (orsak !== undefined) berorda.set(prov, orsak);
  }
  const skal = [...berorda.values()][0] ?? '';
  const mappar = [...new Set([...berorda.keys()].map((prov) => posix.dirname(prov)))].sort().filter((mapp, _, lista) => !lista.some((annan) => mapp.startsWith(`${annan}/`)));
  const under = (fil: string): boolean => mappar.some((mapp) => fil.startsWith(`${mapp}/`));
  // Körarens mappar går in i andra paket. Ligger ett prov därunder som inte är ett databasprov körs alla i stället.
  const andra = [...repo.finns].some((fil) => fil.endsWith('.test.ts') && under(fil) && !alla.includes(fil));
  if (berorda.size * 2 > alla.length || andra || mappar.some((mapp) => !/^\w[\w./-]*$/.test(mapp))) return { mappar: [], filer: alla, skal };
  return { mappar, filer: alla.filter(under), skal };
}

/** Jobben för en lista över ändrade filer. lasfilen är paketen ur lasfilensPaket, eller null. */
export function valjJobb(repo: Repo, andrade: readonly string[], lasfilen: readonly string[] | null = null): Plan {
  if (andrade.length === 0) return allt('ingen ändrad fil hittades');
  const filer = andrade.filter((fil) => !fil.startsWith(DOKUMENT));
  if (filer.includes(LASFILEN)) {
    if (lasfilen === null) return allt(`${LASFILEN} ändrar mer än våra egna paket`);
    filer.push(...lasfilen.map((mapp) => `${mapp}/package.json`));
  }
  const utanfor = filer.find((fil) => agare(repo.paket, fil) === null && !lasesVidNamn(fil));
  if (utanfor !== undefined) return allt(`${utanfor} hör inte till något paket`);

  const skal: Record<string, string> = {};
  const databas = filer.length === 0 ? { mappar: [], filer: [], skal: '' } : databasurval(repo, filer);
  for (const [id, kommando] of Object.entries(JOBB)) {
    const del = new RegExp(`^node ${DATABASKORAREN} --del (\\S+)$`).exec(kommando)?.[1];
    if (del !== undefined) {
      if ((valjDel(databas.filer, del) ?? []).length > 0) skal[id] = databas.skal;
      continue;
    }
    const last = jobbetLaser(repo, kommando);
    const orsak = filer.find((fil) => beror(repo, last, fil));
    if (orsak !== undefined) skal[id] = orsak;
  }
  return { jobb: [ALLTID, ...Object.keys(JOBB).filter((id) => skal[id] !== undefined)], databasmappar: databas.mappar, skal };
}

// ---------------------------------------------------------------------------------------------------------------
// Ändringen, ur Git

function git(rot: string, ...argument: string[]): string | null {
  const svar = spawnSync('git', argument, { cwd: rot, encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
  return svar.status === 0 ? svar.stdout : null;
}

export type Handelse = { namn: string | undefined; bas: string | undefined; gren: string | undefined; fore: string | undefined };

/**
 * Filerna som ändras, eller null när det inte går att veta. I en PR står CI på GitHubs sammanslagning av PR:en och
 * basgrenen, och på main på den mergade PR:en: en commit med två föräldrar, där den första är main före ändringen.
 * På main ska den vara precis det som pushades: med fler commits i samma push saknas de andra i skillnaden.
 * Flyttar räknas som en borttagen och en ny fil, och en ändrad undermodul räknas alltid.
 */
export function andradeFiler(rot: string, { namn, bas, gren, fore }: Handelse): string[] | null {
  const [, forsta, andra, ...fler] = git(rot, 'rev-list', '--parents', '-n', '1', 'HEAD')?.trim().split(' ') ?? [];
  if (forsta === undefined || andra === undefined || fler.length > 0) return null;
  const pr = namn === 'pull_request' && bas === HUVUDGREN;
  const mergad = namn === 'push' && gren === `refs/heads/${HUVUDGREN}` && fore === forsta;
  if (!pr && !mergad) return null;
  const filer = git(rot, 'diff', '--name-only', '--no-renames', '--ignore-submodules=none', '-z', 'HEAD^1', 'HEAD');
  return filer === null ? null : filer.split('\0').filter((fil) => fil !== '');
}

/** Planen för commiten som är utcheckad. Ett fel ger allt, och står i skälet. */
export function planera(rot: string, handelse: () => Handelse): Plan {
  try {
    const andrade = andradeFiler(rot, handelse());
    if (andrade === null) return allt('inte en PR mot main eller en mergad PR på main');
    const [fore, efter] = andrade.includes(LASFILEN) ? ['HEAD^1', 'HEAD'].map((commit) => git(rot, 'show', `${commit}:${LASFILEN}`)) : [];
    return valjJobb(lasRepot(rot), andrade, fore && efter ? lasfilensPaket(fore, efter) : null);
  } catch (fel) {
    return allt(`fel i planen: ${fel instanceof Error ? fel.message : String(fel)}`);
  }
}

if (import.meta.main) {
  const miljo = process.env;
  const plan = planera(process.cwd(), () => ({
    namn: miljo.GITHUB_EVENT_NAME,
    bas: miljo.GITHUB_BASE_REF,
    gren: miljo.GITHUB_REF,
    fore: miljo.GITHUB_EVENT_PATH ? (JSON.parse(readFileSync(miljo.GITHUB_EVENT_PATH, 'utf8')) as { before?: string }).before : undefined,
  }));
  console.log(`${ALLTID}: körs alltid`);
  for (const id of Object.keys(JOBB)) console.log(`${id}: ${plan.jobb.includes(id) ? `körs, ${plan.skal[id]}` : 'behövs inte'}`);
  if (plan.databasmappar.length > 0) console.log(`Databasproven i: ${plan.databasmappar.join(' ')}`);
  const svar = `jobb=${JSON.stringify(plan.jobb)}\ndatabasmappar=${plan.databasmappar.join(' ')}\n`;
  if (miljo.GITHUB_OUTPUT) appendFileSync(miljo.GITHUB_OUTPUT, svar);
  else console.log(svar);
}
