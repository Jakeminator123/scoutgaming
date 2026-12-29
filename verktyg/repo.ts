// Vad som får ligga i Git. Proven som kör reglerna mot repot står i repo.test.ts.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

export type Fil = { sokvag: string; byte: number };

const STORSTA_FIL = 1024 * 1024;

// Repot är publikt: dockor, spår, bilder, film och ljud ligger i Blob.
const FORBJUDNA_FILSLUT = new Set(
  [
    '.glb .gltf .fbx .obj .blend .bvh .vrm .usd .usdz .dae .stl .ply .bin .npy .npz',
    '.png .jpg .jpeg .webp .gif .avif .bmp .tif .tiff .ico .heic',
    '.mp4 .mov .webm .mkv .avi .m4v .wav .mp3 .m4a .ogg .oga .opus .flac .aac',
  ].flatMap((rad) => rad.split(' ')),
);

// Ett spår är liten JSON, så JSON i innehall/ kräver en rad här.
const JSON_I_INNEHALL = [
  /^innehall\/[^/]+\/(package|tsconfig)\.json$/,
  /^innehall\/rigg\/(leder|mimik|handprofiler)\.json$/,
];

// JavaScript bara där ett verktyg kräver filformen: sökväg och skäl.
export const TILLATEN_JAVASCRIPT = new Map<string, string>([]);

const undantagen = (sokvag: string): boolean => sokvag.startsWith('nystart/');

function git(rot: string, argument: string[], indata?: string): string {
  return execFileSync('git', argument, {
    cwd: rot,
    input: indata,
    encoding: 'utf8',
    stdio: 'pipe',
    maxBuffer: 256 * 1024 * 1024,
  });
}

/** Alla filer som är spårade eller skulle bli det vid nästa git add. */
export function repotsFiler(rot: string): Fil[] {
  const namn = git(rot, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);
  return [...new Set(namn)].flatMap((sokvag) => {
    const post = lstatSync(join(rot, sokvag), { throwIfNoEntry: false });
    return post && !post.isDirectory() ? [{ sokvag, byte: post.size }] : [];
  });
}

/** Regel 1: storlek och filtyp. */
export function provaFil({ sokvag, byte }: Fil): string[] {
  if (undantagen(sokvag)) return [];
  const fel: string[] = [];
  const filslut = posix.extname(sokvag).toLowerCase();
  if (byte > STORSTA_FIL) fel.push(`${sokvag} är ${(byte / STORSTA_FIL).toFixed(2)} MB. Gränsen är 1 MB.`);
  if (FORBJUDNA_FILSLUT.has(filslut)) fel.push(`${sokvag}: ${filslut} får inte ligga i Git. Lägg filen i Blob.`);
  if (filslut === '.json' && sokvag.startsWith('innehall/') && !JSON_I_INNEHALL.some((monster) => monster.test(sokvag))) {
    fel.push(`${sokvag}: JSON i innehall/ kan vara ett spår. Lägg den i Blob, eller i listan i verktyg/repo.ts.`);
  }
  return fel;
}

/** Regel 2: relativa länkar i Markdown leder till en fil eller en mapp i repot. */
export function brutnaLankar(rot: string, filer: Fil[]): string[] {
  const finns = new Set(['.']);
  for (const { sokvag } of filer) {
    for (let del = sokvag; del !== '.'; del = posix.dirname(del)) finns.add(del);
  }
  return filer.filter(({ sokvag }) => sokvag.toLowerCase().endsWith('.md')).flatMap(({ sokvag }) => {
    const text = readFileSync(join(rot, sokvag), 'utf8')
      .replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1/gm, '')
      .replace(/(`+)[^\n]*?\1/g, '');
    const mal = [
      ...text.matchAll(/\]\(\s*(?:<([^>\n]+)>|((?:[^\s()]|\([^\s()]*\))+))/g),
      ...text.matchAll(/^ {0,3}\[[^\]\n]+\]:\s*(?:<([^>\n]+)>|(\S+))/gm),
    ].map((traff) => traff[1] ?? traff[2] ?? '');
    return mal
      .filter((lank) => !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(lank))
      .filter((lank) => {
        const vag = lank.replace(/[?#].*$/, '').replace(/(?:%[\da-f]{2})+/gi, (kod) => Buffer.from(kod.replaceAll('%', ''), 'hex').toString());
        return !finns.has(posix.join(posix.dirname(sokvag), vag).replace(/\/$/, ''));
      })
      .map((lank) => `${sokvag}: länken ${lank} leder ingenstans.`);
  });
}

/** Regel 3: ingen ny JavaScript. */
export function nyJavascript(filer: Fil[], tillaten: ReadonlyMap<string, string> = TILLATEN_JAVASCRIPT): string[] {
  return filer
    .filter(({ sokvag }) => /\.(?:js|mjs|cjs|jsx)$/i.test(sokvag) && !undantagen(sokvag) && !tillaten.has(sokvag))
    .map(({ sokvag }) => `${sokvag}: skriv filen i TypeScript, eller ge ett skäl i listan i verktyg/repo.ts.`);
}

/** Regel 4: varje version av varje fil som en commit efter basen har lagt till eller ändrat. */
export function filerICommits(rot: string, bas: string): Fil[] {
  if (git(rot, ['rev-parse', '--is-shallow-repository']).trim() === 'true') {
    throw new Error('Historiken är avkortad. Hämta alla commits i PR:en (fetch-depth: 0).');
  }
  // -c visar för en merge bara det som skiljer sig från alla föräldrar, alltså inte det som kom från basen.
  const logg = git(rot, [
    '-c', 'log.showRoot=true',
    'log', '--format=', '--raw', '-c', '-z', '--no-renames', '--no-abbrev', `${bas}..HEAD`, '--',
  ]).split('\0');
  const versioner: { sokvag: string; objekt: string }[] = [];
  for (let i = 0; i < logg.length; i++) {
    // En rad är :läge läge objekt objekt status, med ett kolon och ett läge till per extra förälder.
    const rad = /^\s*(:+)(.+)$/.exec(logg[i] ?? '');
    if (!rad?.[1] || !rad[2]) continue;
    const foraldrar = rad[1].length;
    const falt = rad[2].split(' ');
    const sokvag = logg[++i];
    const objekt = falt[2 * foraldrar + 1];
    if (!sokvag || !objekt) throw new Error(`Kunde inte läsa raden ${logg[i - 1]} från git log.`);
    const arFil = falt[foraldrar]?.startsWith('1') && falt[foraldrar] !== '160000';
    if (arFil) versioner.push({ sokvag, objekt });
  }
  if (versioner.length === 0) return [];
  const storlekar = git(rot, ['cat-file', '--batch-check=%(objectsize)'], versioner.map((v) => `${v.objekt}\n`).join(''))
    .trim().split('\n').map(Number);
  return versioner.map(({ sokvag }, i) => {
    const byte = storlekar[i];
    if (byte === undefined || Number.isNaN(byte)) throw new Error(`Kunde inte läsa storleken på ${sokvag}.`);
    return { sokvag, byte };
  });
}
