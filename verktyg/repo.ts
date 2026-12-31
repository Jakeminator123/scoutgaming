// Vad som får ligga i Git: node verktyg/repo.ts, som hooken kör. I CI kör repo.test.ts samma regler, också mot varje commit i PR:en.
import { execFileSync } from 'node:child_process';
import { closeSync, lstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { join, posix } from 'node:path';

export type Fil = { sokvag: string; byte: number; binar?: boolean };

const STORSTA_FIL = 1024 * 1024;
// Ett spår är cirka 0,1 MB, och det blir inte kod av att heta .ts.
const STORSTA_FIL_I_INNEHALL = 100 * 1024;

// Repot är publikt: dockor, spår, bilder, film och ljud ligger i Blob.
export const FORBJUDNA_FILSLUT = new Set(
  [
    '.glb .gltf .fbx .obj .blend .bvh .vrm .usd .usdz .dae .stl .ply .bin .npy .npz',
    '.png .jpg .jpeg .webp .gif .avif .bmp .tif .tiff .ico .heic',
    '.mp4 .mov .webm .mkv .avi .m4v .wav .mp3 .m4a .ogg .oga .opus .flac .aac',
    '.hdr .exr .ktx2 .psd .pdf .c3d .pkl .zip .gz .7z',
  ].flatMap((rad) => rad.split(' ')),
);

// Samma namn står i .gitignore och .cursorignore.
export const NYCKELFIL = /^(?:\.env.*|.+\.env|.+\.(?:pem|p12|pfx|key|jks|keystore)|id_(?:rsa|dsa|ecdsa|ed25519).*|\.npmrc|\.netrc|\.pgpass)$/i;

// En stjärna i ett mönster står för ett helt namn i sökvägen.
export const passar = (sokvag: string, monster: string): boolean => {
  const [a, b] = [sokvag.split('/'), monster.split('/')];
  return a.length === b.length && b.every((del, i) => del === '*' || del === a[i]);
};

/** Ett spår är en liten textfil, så i innehall/ får bara kod och dokument ligga, och JSON som står i json_i_innehall i granser.json. */
export const otillatenIInnehall = (sokvag: string, tillatna: string[]): boolean =>
  sokvag.startsWith('innehall/') &&
  !/\.(?:ts|md)$/.test(sokvag) &&
  !['innehall/*/package.json', ...tillatna].some((monster) => passar(sokvag, monster));
export const FEL_I_INNEHALL = 'filen kan vara ett spår. I innehall/ får bara .ts, .md och raderna i json_i_innehall i granser.json ligga. Lägg den i Blob.';

const JSON_I_INNEHALL = (
  JSON.parse(readFileSync(join(import.meta.dirname, '..', 'granser.json'), 'utf8')) as { json_i_innehall: string[] }
).json_i_innehall;

// JavaScript bara där ett verktyg kräver filformen: sökväg och skäl.
export const TILLATEN_JAVASCRIPT = new Map<string, string>([]);

const undantagen = (sokvag: string): boolean => sokvag.startsWith('nystart/');

function gitByte(rot: string, argument: string[], indata?: string): Buffer {
  return execFileSync('git', argument, { cwd: rot, input: indata, stdio: 'pipe', maxBuffer: 512 * 1024 * 1024 });
}
const git = (rot: string, argument: string[], indata?: string): string => gitByte(rot, argument, indata).toString('utf8');

/** Samma sätt som Git känner igen en binär fil på: en nollbyte bland de första 8 000. */
const arBinar = (innehall: Buffer): boolean => innehall.subarray(0, 8000).includes(0);

function borjan(sokvag: string): Buffer {
  const fil = openSync(sokvag, 'r');
  try {
    const plats = Buffer.alloc(8000);
    return plats.subarray(0, readSync(fil, plats));
  } finally {
    closeSync(fil);
  }
}

/** Alla filer som är spårade eller skulle bli det vid nästa git add. */
export function repotsFiler(rot: string): Fil[] {
  const namn = git(rot, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);
  return [...new Set(namn)].flatMap((sokvag) => {
    const post = lstatSync(join(rot, sokvag), { throwIfNoEntry: false });
    return post && !post.isDirectory() ? [{ sokvag, byte: post.size, binar: post.isFile() && arBinar(borjan(join(rot, sokvag))) }] : [];
  });
}

/** Regel 1: storlek och filtyp. En nyckelfil fälls också i nystart/. */
export function provaFil({ sokvag, byte, binar }: Fil): string[] {
  if (NYCKELFIL.test(posix.basename(sokvag))) return [`${sokvag}: filen kan ha hemligheter och får inte ligga i Git.`];
  if (undantagen(sokvag)) return [];
  const fel: string[] = [];
  const filslut = posix.extname(sokvag).toLowerCase();
  if (byte > STORSTA_FIL) fel.push(`${sokvag} är ${(byte / STORSTA_FIL).toFixed(2)} MB. Gränsen är 1 MB.`);
  if (FORBJUDNA_FILSLUT.has(filslut)) fel.push(`${sokvag}: ${filslut} får inte ligga i Git. Lägg filen i Blob.`);
  else if (binar) fel.push(`${sokvag}: binära filer får inte ligga i Git. Lägg filen i Blob.`);
  else if (otillatenIInnehall(sokvag, JSON_I_INNEHALL)) fel.push(`${sokvag}: ${FEL_I_INNEHALL}`);
  else if (sokvag.startsWith('innehall/') && filslut === '.ts' && byte > STORSTA_FIL_I_INNEHALL) {
    fel.push(`${sokvag} är ${Math.ceil(byte / 1024)} kB. Gränsen för kod i innehall/ är 100 kB, eftersom ett spår kan ligga i en .ts-fil.`);
  }
  return fel;
}

/** Regel 2: länkar i Markdown, också i HTML-taggar, leder till en fil eller en mapp i repot. Ett snedstreck först är repots rot. */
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
      ...text.matchAll(/<[a-z][^<>]*?\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi),
    ].map((traff) => traff[1] ?? traff[2] ?? '');
    return mal
      .filter((lank) => !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(lank))
      .filter((lank) => {
        const vag = lank.replace(/[?#].*$/, '').replace(/(?:%[\da-f]{2})+/gi, (kod) => Buffer.from(kod.replaceAll('%', ''), 'hex').toString());
        return !finns.has(posix.join(vag.startsWith('/') ? '.' : posix.dirname(sokvag), vag).replace(/^\/|\/$/g, '') || '.');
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
  const fraga = (lage: string, objekt: string[]) => gitByte(rot, ['cat-file', `--${lage}=%(objectsize)`], objekt.map((o) => `${o}\n`).join(''));
  const storlekar = fraga('batch-check', versioner.map((v) => v.objekt)).toString().trim().split('\n').map(Number);
  const filer = versioner.map(({ sokvag, objekt }, i) => {
    const byte = storlekar[i];
    if (byte === undefined || Number.isNaN(byte)) throw new Error(`Kunde inte läsa storleken på ${sokvag}.`);
    return { sokvag, byte, objekt };
  });
  // Innehållet läses bara där det avgör något. Svaret är storleken, en radbrytning, innehållet och en radbrytning, om och om igen.
  const las = [...new Map(filer.filter((f) => !undantagen(f.sokvag) && f.byte <= STORSTA_FIL).map((f) => [f.objekt, f.byte]))];
  const svar = las.length > 0 ? fraga('batch', las.map(([objekt]) => objekt)) : Buffer.alloc(0);
  const binara = new Set<string>();
  let plats = 0;
  for (const [objekt, byte] of las) {
    const start = svar.indexOf('\n', plats) + 1;
    if (Number(svar.subarray(plats, start)) !== byte) throw new Error(`Kunde inte läsa innehållet i ${objekt}.`);
    if (arBinar(svar.subarray(start, start + byte))) binara.add(objekt);
    plats = start + byte + 1;
  }
  return filer.map(({ sokvag, byte, objekt }) => ({ sokvag, byte, binar: binara.has(objekt) }));
}

if (import.meta.main) {
  const rot = process.cwd();
  const filer = repotsFiler(rot);
  const fel = [...filer.flatMap(provaFil), ...brutnaLankar(rot, filer), ...nyJavascript(filer)];
  if (fel.length > 0) {
    console.error(fel.join('\n'));
    process.exitCode = 1;
  }
}
