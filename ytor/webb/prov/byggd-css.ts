// Körs sist i bygget. Tailwind letar inte själv i visning/utseende eller i spelens klienter: tappar stil.css en rad @source
// ser sidan trasig ut utan att något annat säger till. Därför ska klasser som bara finns där också finnas i den byggda stilfilen.
import { globSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const webben = join(import.meta.dirname, '..');
const roten = join(webben, '../..');
const byggt = join(webben, '.next/static');

// Bara klasser med ett villkor, som hover:bg-upphojd. De går inte att blanda ihop med annan text i koden. Ett eget värde, som i
// top-[11%], hoppas över: det skrivs om i stilfilen.
const KLASS =
  /(?<![\w:-])(?:(?:not-|group-)?(?:hover|active|focus|focus-visible|disabled|aria-[a-z]+|motion-[a-z]+|before|after|(?:max-|min-)?(?:sm|md|lg|\[\d+px\])):)+-?[a-z][\w./-]*(?![\w./[(:-])/g;

function lasAlla(mapp: string, slut: RegExp): string {
  return readdirSync(mapp, { recursive: true, encoding: 'utf8' })
    .filter((namn) => slut.test(namn) && !/(?:^|[\\/])(?:node_modules|\.next|prov)[\\/]/.test(namn))
    .map((namn) => readFileSync(join(mapp, namn), 'utf8'))
    .join('\n');
}

const klasser = (text: string): ReadonlySet<string> => new Set(text.match(KLASS));
const iWebben = klasser(lasAlla(webben, /\.tsx?$/));
const iUtseendet = klasser(lasAlla(join(roten, 'visning/utseende'), /\.tsx?$/));
const iKlienterna = klasser(globSync('spel/*/klient/*.tsx', { cwd: roten }).map((fil) => readFileSync(join(roten, fil), 'utf8')).join('\n'));
// I stilfilen står hover:bg-upphojd som .hover\:bg-upphojd.
const iStilfilen = new Set(
  [...lasAlla(byggt, /\.css$/).matchAll(/\.((?:\\.|[\w-])+)/g)].map((traff) => traff[1]?.replaceAll('\\', '')),
);

/** Klasserna som bara den mappen har. De kommer med i bygget bara genom dess rad i stil.css. */
const EGNA: readonly (readonly [mapp: string, klasser: readonly string[]])[] = [
  ['visning/utseende', [...iUtseendet].filter((klass) => !iWebben.has(klass) && !iKlienterna.has(klass))],
  ['spel/*/klient', [...iKlienterna].filter((klass) => !iWebben.has(klass) && !iUtseendet.has(klass))],
];

for (const [mapp, bara] of EGNA) {
  const saknas = bara.filter((klass) => !iStilfilen.has(klass));
  if (bara.length > 0 && saknas.length === 0) {
    console.log(`${relative(process.cwd(), byggt)}: alla ${bara.length} klasser som bara finns i ${mapp} är med.`);
    continue;
  }
  console.error(
    saknas.length > 0
      ? `Den byggda stilfilen saknar ${saknas.length} av ${bara.length} klasser ur ${mapp}: ${saknas.join(', ')}.\nFinns @source kvar i stil.css, och är klasserna rätt stavade?`
      : `Hittade ingen klass som bara finns i ${mapp}, så bygget går inte att pröva.`,
  );
  process.exitCode = 1;
}
