// Kör alla provfiler: node verktyg/prov.ts [mapp eller provfiler] [--del 1/2]
// Med --del körs varannan (eller var n:te) fil i mappen, så att CI kan dela en mapp på flera jobb. Med provfiler körs just de.
// Utan mapp hoppas paketen med en egen körare över, se harEgenKorare.
// Prov räknas, inte bara filer: en provfil utan ett enda kört prov är ett fel, och det är också ett prov som hoppas över.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';
import { lasImporter } from './granser.ts';

const HOPPA_OVER = new Set(['node_modules', '.next', 'dist', '.git', '.vercel', '.claude']);
const KOD = /\.(?:[cm]?[jt]s|[jt]sx)$/i;

/**
 * Längsta tid för hela körningen. Node avbryter annars aldrig en fil som väntar på något som inte kommer. I CI är den
 * kortare än taket för jobbet som kör den, så att filen som hänger får ett namn och varje rött prov skrivs ut: åtta
 * minuter utan mapp (jobbet kod, med taket tio) och fyra med mapp (klickjobben, med taket fem). Ett jobb som GitHub
 * avbryter skriver varken ut filen som hängde eller proven efter den. På en egen dator går flera arbetskopior ofta
 * samtidigt, och samma prov tar då flera gånger så lång tid.
 */
export function langstaTid(ci: boolean, medMapp: boolean): number {
  if (!ci) return 1_500_000;
  return medMapp ? 240_000 : 480_000;
}

/**
 * Paket som inte körs utan mapp, eftersom något annat kör dem i npm run kontroll och i CI. Provet i prov.test.ts visar
 * att varje provfil i repot har precis en körare.
 */
function harEgenKorare(rot: string, mapp: string): boolean {
  const paket = JSON.parse(readFileSync(posix.join(rot, mapp, 'package.json'), 'utf8')) as Record<string, object | undefined>;
  // prov/databas/kor.ts: ett gemensamt kluster för allt som använder provdatabasen. Här hade varje fil startat ett eget.
  const provdatabas = '@scout/prov-databas';
  return String(paket.name) === provdatabas || provdatabas in { ...paket.dependencies, ...paket.devDependencies };
}

/** Prov som får hoppas över: fil och namn, med skälet i en kommentar. */
const FAR_HOPPAS_OVER = new Set([
  // Utan basgren, alltså lokalt och på main, finns ingen PR att läsa.
  'verktyg/repo.test.ts: repot: storlek och filtyper i varje commit i PR:en',
]);

/** Mappar vars prov bara körs när en mapp anges. Formen prövas alltid, också där. */
const BARA_MED_MAPP = [
  // Proven öppnar en startad sida i datorns Chrome, och den finns inte överallt där hela körningen går.
  { mapp: 'prov/klick/startat/', kors: 'node verktyg/prov.ts prov/klick' },
];

/** Sant om filen hämtar något som skapar prov. En hjälpfil får hämta till exempel after. */
const skaparProv = (kod: string): boolean =>
  lasImporter(kod).importer.some(
    ({ mal, typ, namn }) => mal === 'node:test' && !typ && (!namn || namn.some((n) => ['test', 'it', 'describe', 'suite', 'default'].includes(n))),
  );

/** Provfilerna som ska köras, de som har en egen körare och felen. Felen letas i alla mappar, vem som än kör proven. */
export function hittaProv(rot: string, start?: string): { filer: string[]; egna: string[]; fel: string[] } {
  const filer: string[] = [];
  const egna: string[] = [];
  const fel: string[] = [];
  const las = (mapp: string, egenOvan = false): void => {
    // Ett paket inne i ett annat, som klienten i en speltyp, svarar för sig.
    const paket = start === undefined && existsSync(posix.join(rot, mapp, 'package.json'));
    const egen = paket ? harEgenKorare(rot, mapp) : egenOvan;
    const fore = filer.length + egna.length;
    for (const post of readdirSync(posix.join(rot, mapp), { withFileTypes: true })) {
      const sokvag = posix.join(mapp, post.name);
      if (post.isDirectory()) {
        if (!HOPPA_OVER.has(post.name) && sokvag !== 'nystart') las(sokvag, egen);
      } else if (post.name.endsWith('.test.ts')) (egen ? egna : filer).push(sokvag);
      else if (KOD.test(post.name) && skaparProv(readFileSync(posix.join(rot, sokvag), 'utf8'))) {
        fel.push(`${sokvag} har prov men körs inte. En provfil slutar på .test.ts.`);
      }
    }
    if (posix.basename(mapp) === 'prov' && filer.length + egna.length === fore) {
      fel.push(`${mapp}/ har ingen provfil. En provfil slutar på .test.ts.`);
    }
  };
  las(posix.normalize(start ?? '.'));
  if (filer.length === 0) fel.push(`Hittade inga provfiler i ${start ?? 'repot'}.`);
  return { filer: filer.sort(), egna: egna.sort(), fel };
}

/**
 * Provfilerna i ett anrop: en mapp, eller en eller flera provfiler med hela sökvägen. Ett jobb i CI som räknar upp sina filer har
 * samma filer också när mappen får en till. ci.test.ts kräver att varje provfil ändå har ett jobb.
 */
export function valdaProv(rot: string, valda: readonly string[]): ReturnType<typeof hittaProv> {
  if (valda.length < 2 && !valda[0]?.endsWith('.test.ts')) return hittaProv(rot, valda[0]);
  const filer = [...new Set(valda.map((fil) => posix.normalize(fil)))].sort();
  const fel = filer.filter((fil) => !fil.endsWith('.test.ts') || !existsSync(posix.join(rot, fil)));
  return { filer, egna: [], fel: fel.map((fil) => `${fil} är ingen provfil som finns. Ange högst en mapp, eller bara provfiler.`) };
}

/**
 * Del i av n: var n:te fil ur den sorterade listan, från plats i. Delarna 1 till n tar tillsammans varje fil precis en
 * gång. Null för en del som inte går att läsa.
 */
export function valjDel(filer: readonly string[], del: string): string[] | null {
  const [, i, n] = /^([1-9]\d?)\/([1-9]\d?)$/.exec(del)?.map(Number) ?? [];
  if (i === undefined || n === undefined || i > n) return null;
  return filer.filter((_, plats) => plats % n === i - 1);
}

/** Kör filerna, var och en i en egen process, och ger alla skäl till att körningen inte är godkänd. */
export async function korProv(filer: string[], tid = langstaTid(Boolean(process.env.CI), false)): Promise<string[]> {
  const fel: string[] = [];
  const korda = new Map(filer.map((fil) => [resolve(fil), 0]));
  const strom = run({ files: [...korda.keys()], concurrency: true, signal: AbortSignal.timeout(tid) });
  for (const handelse of ['test:pass', 'test:fail'] as const) {
    strom.on(handelse, ({ name, file = '', skip, todo, details }) => {
      const fil = resolve(file);
      const plats = `${relative('.', fil).replaceAll('\\', '/')}: ${name}`;
      if (skip !== undefined || todo !== undefined) {
        if (!FAR_HOPPAS_OVER.has(plats)) fel.push(`${plats}: provet hoppas över. Kör det eller ta bort det.`);
      } else if (handelse === 'test:fail') fel.push(`${plats}: rött.`);
      // Node lägger till ett eget prov med filens namn när filen inte kör något.
      else if (details.type !== 'suite' && resolve(name) !== fil) korda.set(fil, (korda.get(fil) ?? 0) + 1);
    });
  }
  strom.compose(spec).pipe(process.stdout);
  await new Promise((klar, avbruten) => strom.once('end', klar).once('error', avbruten));
  for (const [fil, antal] of korda) {
    if (antal === 0) fel.push(`${relative('.', fil).replaceAll('\\', '/')}: inget prov gick igenom. Filen saknar prov, eller så avslutas den för tidigt.`);
  }
  return fel;
}

if (import.meta.main) {
  const argument = process.argv.slice(2);
  const flagga = argument.indexOf('--del');
  const [, del, ...fler] = flagga < 0 ? [] : argument.slice(flagga);
  const valda = (flagga < 0 ? argument : argument.slice(0, flagga)).map((vald) => vald.replaceAll('\\', '/').replace(/\/+$/, ''));
  if (fler.length > 0 || (flagga >= 0 && (valda.length === 0 || del === undefined)) || valda.some((vald) => vald.startsWith('--'))) {
    console.error('Ange högst en mapp, eller provfiler, och efter det högst --del 1/2. Utan mapp körs alla prov.');
    process.exit(1);
  }
  const saknas = valda.find((vald) => !existsSync(vald));
  if (saknas !== undefined) {
    console.error(`${saknas} finns inte.`);
    process.exit(1);
  }
  const { filer, egna, fel } = valdaProv(process.cwd().replaceAll('\\', '/'), valda);
  if (egna.length > 0) console.log(`${egna.length} provfiler med databas körs inte här. De körs med: node prov/databas/kor.ts`);
  let attKora = filer;
  for (const { mapp, kors } of valda.length === 0 ? BARA_MED_MAPP : []) {
    const antal = attKora.filter((fil) => fil.startsWith(mapp)).length;
    if (antal === 0) continue;
    console.log(`Provfiler i ${mapp} som inte körs här: ${antal}. De körs med: ${kors}`);
    attKora = attKora.filter((fil) => !fil.startsWith(mapp));
    if (attKora.length === 0) fel.push('Hittade inga andra provfiler.');
  }
  if (del !== undefined && fel.length === 0) {
    const delens = valjDel(attKora, del);
    if (delens === null || delens.length === 0) fel.push(delens === null ? `Ogiltig del: ${del}. Skriv till exempel --del 1/2.` : `Del ${del} har inga provfiler.`);
    else console.log(`Del ${del}: ${delens.length} av ${attKora.length} provfiler.`);
    attKora = delens ?? [];
  }
  if (fel.length === 0) fel.push(...(await korProv(attKora, langstaTid(Boolean(process.env.CI), valda.length > 0))));
  if (fel.length > 0) {
    console.error(`\n${fel.join('\n')}`);
    process.exitCode = 1;
  }
}
