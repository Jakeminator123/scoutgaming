// Filernas form: slag, filtyper, största storlek och sökvägar. Ren kod som också webbläsaren får läsa, så den importerar inget.

/** Samma lista som spärren på studio.assets.kind. rigg ligger i repot och laddas aldrig upp. */
export type Slag = 'personer' | 'dockor' | 'rorelser' | 'rigg' | 'bord' | 'bakgrunder' | 'scener' | 'filmklipp';

/** blob är det privata lagret. */
export type Filpost = { store: 'blob' | 'public'; path: string; sha256: string; bytes: number; contentType: string };

export const SLAG: readonly Slag[] = Object.freeze([
  'personer',
  'dockor',
  'rorelser',
  'rigg',
  'bord',
  'bakgrunder',
  'scener',
  'filmklipp',
] as const);

/** 1 GiB. Samma tal som spärren på studio.upload_permits.bytes. */
export const STORSTA_FIL = 1_073_741_824;

/** Dit webbläsaren skickar filen. Det är inte lagrets egen värd. */
export const UPPLADDNINGSADRESS = 'https://vercel.com/api/blob/';

/** Innehållstyp till filslut. SVG kan bära skript och står aldrig här. */
export const FILTYPER: Readonly<Record<string, string>> = Object.freeze({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'model/gltf-binary': 'glb',
  'model/gltf+json': 'gltf',
  'application/json': 'json',
  'application/pdf': 'pdf',
  'application/gzip': 'gz',
});

const FILSLUT: ReadonlySet<string> = new Set(Object.values(FILTYPER));
const SOKVAG = /^([a-z]+)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/([0-9a-f]{64})\.([a-z0-9]+)$/;
const PUBLIK_VARD = /^[a-z0-9]+(?:-[a-z0-9]+)*\.public\.blob\.vercel-storage\.com$/;
const MED_TECKENKODNING: readonly string[] = ['application/json', 'model/gltf+json'];

const arSlag = (varde: string): varde is Slag => (SLAG as readonly string[]).includes(varde);

/** Delarna i en sökväg som filsokvag har gett, annars null. */
export function lasFilsokvag(path: string): { slag: Slag; id: string; sha256: string; filslut: string } | null {
  const [, slag = '', id = '', sha256 = '', filslut = ''] = SOKVAG.exec(path) ?? [];
  return arSlag(slag) && slag !== 'rigg' && FILSLUT.has(filslut) ? { slag, id, sha256, filslut } : null;
}

/** `<slag>/<id>/<sha256>.<filslut>`, där id är filens id i registret. Kastar RangeError vid fel värde. */
export function filsokvag(slag: Slag, id: string, sha256: string, contentType: string): string {
  const filslut = Object.hasOwn(FILTYPER, contentType) ? FILTYPER[contentType] : undefined;
  const path = `${slag}/${id}/${sha256}.${filslut ?? ''}`;
  if (!lasFilsokvag(path)) throw new RangeError('Slaget, id:t, avtrycket eller filtypen ger ingen sökväg.');
  return path;
}

/**
 * En ny post med exakt de fem fälten, eller null när posten inte stämmer med sig själv. Andra fält följer inte med,
 * så en Fil ur registret går att skicka rakt in.
 */
export function provaFilpost(varde: unknown): Filpost | null {
  if (typeof varde !== 'object' || varde === null) return null;
  const { store, path, sha256, bytes, contentType } = varde as Record<string, unknown>;
  if ((store !== 'blob' && store !== 'public') || typeof path !== 'string' || typeof contentType !== 'string') return null;
  const delar = lasFilsokvag(path);
  if (!delar || delar.sha256 !== sha256) return null;
  if (!Object.hasOwn(FILTYPER, contentType) || FILTYPER[contentType] !== delar.filslut) return null;
  if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > STORSTA_FIL) return null;
  // En persons fil får aldrig nå det publika lagret. Databasen har samma spärr: assets_person_private.
  if (store === 'public' && delar.slag === 'personer') return null;
  return { store, path, sha256: delar.sha256, bytes, contentType };
}

/** Lagret får lägga till charset=utf-8, men bara för JSON och glTF. */
export function sammaFiltyp(faktisk: string, vantad: string): boolean {
  const [typ, ...tillagg] = faktisk.split(';').map((del) => del.trim().toLowerCase());
  if (typ !== vantad.toLowerCase()) return false;
  if (tillagg.length === 0) return true;
  return MED_TECKENKODNING.includes(typ) && tillagg.length === 1 && /^charset\s*=\s*(?:utf-8|"utf-8")$/.test(tillagg[0] ?? '');
}

/** Adressen i det publika lagret. Värden kommer ur tjänstens miljö. Kastar RangeError vid fel värde. */
export function publikAdress(sokvag: string, vard: string): string {
  const delar = lasFilsokvag(sokvag);
  if (!delar || delar.slag === 'personer') throw new RangeError('Sökvägen har ingen publik adress.');
  if (!PUBLIK_VARD.test(vard)) throw new RangeError('Värden är inte ett publikt lager.');
  return `https://${vard}/${sokvag}`;
}
