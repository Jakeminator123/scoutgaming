// Bordets fil, rummens bilder, dockan med hennes rörelser och den publika lagringens filer på den egna datorn, framför
// fördelaren. De riktiga ligger aldrig i Git: de läses ur tre mappar som den som startar pekar ut. Utan mapparna används
// provbordet, ritade provrum och provdockan.
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import type { RequestListener } from 'node:http';
import { crc32, deflateSync } from 'node:zlib';
import { FILTYPER, lasFilsokvag } from '@scout/grund-filer/format';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { oppnaDockmapp } from '../dockmappen.ts';
import { inneIMappen, lasUtpekad } from '../paketet.ts';
import { provfiler, provsparen } from '../provbakning.ts';
import { provbord, provdocka } from '../provdocka/index.ts';

const ROT = '/lokala-filer';
/**
 * Studion får de här tre. Ett rums bild är RUMSBILDER och rummets id. En rörelse är DOCKFILER och dess namn, se rorelsenamn.ts.
 * Provdockan har också det som Justera räknar ur: 3D-filen som `figur.glb`, och varje rörelses spår som dess namn och `.spar`.
 */
export const BORDSFIL = `${ROT}/bord.glb`;
export const RUMSBILDER = `${ROT}/rum/`;
export const DOCKFILER = `${ROT}/docka/`;
const SPAR = '.spar';
/** Webben får den här som FILVAG, och lägger till filens sökväg i det publika lagret. */
export const PUBLIKT = `${ROT}/publikt`;

export type Filmappar = {
  /** Mappen med bord.glb. */
  filer?: string | undefined;
  /** Mappen med rummens originalbilder. */
  bilder?: string | undefined;
  /** Mappen med den lätta dockan och de bakade rörelserna, samma som provsidan tar. Studions karta och Dealerbordet visar henne. */
  docka?: string | undefined;
};
export type LokalaFiler = {
  /** Allt som lämnas ut utom rörelserna under DOCKFILER, efter hela adressen. Filer läggs bara till, också medan servern går. */
  svar: Map<string, { typ: string; innehall: Uint8Array }>;
  /** Dockans rörelser till studions karta, och provdockans spår, efter hela adressen. Provdockans görs först när de hämtas. */
  rorelser: ReadonlyMap<string, () => Promise<Uint8Array | null>>;
  /** Namnen på rörelserna som har ett spår, utan `.spar`. Studion får dem, så att Justera bara går att öppna där. */
  spar: readonly string[];
  provbord: boolean;
  provrum: boolean;
  provdocka: boolean;
};

export async function oppnaMapp(mapp: string, flagga: string): Promise<string> {
  const rot = await realpath(mapp).catch(() => null);
  if (rot === null) throw new Error(`Mappen i ${flagga} finns inte.`);
  return rot;
}

async function lasBordet(mapp: string): Promise<Uint8Array> {
  const fil = await inneIMappen(await oppnaMapp(mapp, '--filer'), 'bord.glb');
  const bytes = fil === null ? null : await readFile(fil).catch(() => null);
  if (bytes === null) throw new Error('Mappen i --filer har ingen bord.glb som går att läsa.');
  if (bytes.toString('latin1', 0, 4) !== 'glTF') throw new Error('bord.glb i --filer är ingen 3D-fil.');
  return bytes;
}

type Rorelsefil = readonly [namn: string, fil: () => Promise<Uint8Array | null>];

/** Provdockans spår. Avtrycket säger vilken 3D-fil de hör till. */
function sparfilerna(docka: Uint8Array): Rorelsefil[] {
  const avtryck = createHash('sha256').update(docka).digest('hex');
  return [...provsparen()].map(([namn, rorelse]) => [namn + SPAR, async () => Buffer.from(JSON.stringify({ docka: avtryck, rorelse: rorelse() }))]);
}

/** Dockans 3D-filer, och hennes rörelser efter sina namn. Felen säger aldrig vad mappen eller en fil i den heter. */
async function oppnaDockan(mapp: string | undefined): Promise<{ dockor: Record<string, Uint8Array>; rorelser: Iterable<Rorelsefil> }> {
  if (mapp === undefined) {
    const docka = provdocka();
    return { dockor: { 'docka.glb': docka, 'figur.glb': docka }, rorelser: [...provfiler(), ...sparfilerna(docka)] };
  }
  const { docka, nummer, bakad } = await oppnaDockmapp(mapp);
  return { dockor: { 'docka.glb': await docka() }, rorelser: [...nummer].map(([namn, nr]) => [namn, () => bakad(nr)] as const) };
}

/** Läser allt innan något startas. En fil som saknas eller har fel innehåll ger ett fel som går att visa. */
export async function oppnaFiler({ filer, bilder, docka: dockmapp }: Filmappar = {}, rummen: readonly Pick<(typeof RUMMEN)[number], 'id' | 'fil' | 'sha256'>[] = RUMMEN): Promise<LokalaFiler> {
  const bord = filer === undefined ? provbord() : await lasBordet(filer);
  const rot = bilder === undefined ? null : await oppnaMapp(bilder, '--bilder');
  const { dockor, rorelser } = await oppnaDockan(dockmapp);
  const modeller = [[BORDSFIL, bord] as const, ...Object.entries(dockor).map(([namn, docka]) => [DOCKFILER + namn, docka] as const)];
  const svar = new Map<string, { typ: string; innehall: Uint8Array }>(modeller.map(([vag, innehall]) => [vag, { typ: 'model/gltf-binary', innehall }]));
  for (const [plats, { id, fil, sha256 }] of rummen.entries()) {
    svar.set(RUMSBILDER + id, rot === null
      ? { typ: 'image/png', innehall: ritaProvrum(plats, rummen.length) }
      : { typ: 'image/jpeg', innehall: await lasUtpekad(rot, fil, sha256, { vad: `Bilden ${fil}`, plats: 'mappen i --bilder', sedan: 'listan över rummen gjordes' }) });
  }
  const efterNamn = new Map(rorelser);
  return {
    svar, rorelser: new Map([...efterNamn].map(([namn, fil]) => [DOCKFILER + namn, fil])),
    spar: [...efterNamn.keys()].filter((namn) => namn.endsWith(SPAR)).map((namn) => namn.slice(0, -SPAR.length)),
    provbord: filer === undefined, provrum: rot === null, provdocka: dockmapp === undefined,
  };
}

/** Lämnar ut filer ur det publika lagret, efter sökvägen där. En sökväg som lagret inte kan ha gett stoppar utläggningen. */
export function laggTillPublika({ svar }: Pick<LokalaFiler, 'svar'>, filer: Iterable<readonly [path: string, innehall: Uint8Array]>): void {
  for (const [path, innehall] of filer) {
    const slut = lasFilsokvag(path)?.filslut;
    const typ = Object.keys(FILTYPER).find((ett) => FILTYPER[ett] === slut);
    if (typ === undefined) throw new Error('En fil i det publika lagret har en sökväg som inte är lagrets.');
    svar.set(`${PUBLIKT}/${path}`, { typ, innehall });
  }
}

/** Svarar på de fasta adresserna och ger 404 på allt annat under dem. Resten går vidare. Adressen blir aldrig ett filnamn. */
export function medFiler(vidare: RequestListener, { svar, rorelser }: Pick<LokalaFiler, 'svar' | 'rorelser'>): RequestListener {
  const lasRorelse = async (vag: string): Promise<{ typ: string; innehall: Uint8Array } | undefined> => {
    const innehall = await rorelser.get(vag)?.().catch(() => null);
    return innehall ? { typ: vag.endsWith(SPAR) ? 'application/json; charset=utf-8' : 'application/octet-stream', innehall } : undefined;
  };
  return async (fraga, ut) => {
    const [vag = ''] = (fraga.url ?? '').split('?', 1);
    if (vag !== ROT && !vag.startsWith(`${ROT}/`)) return vidare(fraga, ut);
    const hittat = fraga.method === 'GET' ? svar.get(vag) ?? await lasRorelse(vag) : undefined;
    ut.writeHead(hittat ? 200 : 404, {
      'content-type': hittat?.typ ?? 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    }).end(hittat?.innehall ?? 'Filen finns inte.');
  };
}

// Provrummen -----------------------------------------------------------------------------------------------------

const BREDD = 512;
const HOJD = 256;

/**
 * Ett rum runt om: en vägg i rummets egen färg, ett mörkare golv från horisonten och ljusa pelare. Pelarna är olika breda,
 * så att det syns åt vilket håll rummet är vänt.
 */
function ritaProvrum(plats: number, antal: number): Uint8Array {
  const farg = [0, 1, 2].map((kanal) => 120 + 90 * Math.cos(2 * Math.PI * (plats / antal - kanal / 3)));
  const rad = (ljus: number): Uint8Array => {
    const punkter = new Uint8Array(1 + BREDD * 3); // Första byten är radens filter: inget.
    for (let x = 0; x < BREDD; x++) {
      const nr = Math.floor(x / 64);
      const pelare = x % 64 < 6 + nr * 4 ? 1.2 : 0.8;
      for (const [kanal, varde] of farg.entries()) punkter[1 + x * 3 + kanal] = Math.min(255, varde * ljus * pelare);
    }
    return punkter;
  };
  const [vagg, golv] = [rad(1), rad(0.4)];
  return skrivPng(Buffer.concat(Array.from({ length: HOJD }, (_, y) => (y < HOJD / 2 ? vagg : golv))));
}

function skrivPng(rader: Uint8Array): Uint8Array {
  const del = (typ: string, data: Uint8Array): Buffer => {
    const kropp = Buffer.concat([Buffer.from(typ, 'latin1'), data]);
    const [langd, summa] = [Buffer.alloc(4), Buffer.alloc(4)];
    langd.writeUInt32BE(data.length);
    summa.writeUInt32BE(crc32(kropp));
    return Buffer.concat([langd, kropp, summa]);
  };
  const huvud = Buffer.alloc(13);
  huvud.writeUInt32BE(BREDD, 0);
  huvud.writeUInt32BE(HOJD, 4);
  huvud.set([8, 2], 8); // Åtta bitar per färg, rött, grönt och blått.
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    del('IHDR', huvud), del('IDAT', deflateSync(rader)), del('IEND', new Uint8Array()),
  ]);
}
