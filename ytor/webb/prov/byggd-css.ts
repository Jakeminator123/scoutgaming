// Körs sist i bygget. Tailwind letar inte själv i visning/utseende: tappar stil.css sin rad @source ser sidan trasig ut
// utan att något annat säger till. Därför ska klasser som bara finns där också finnas i den byggda stilfilen.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const webben = join(import.meta.dirname, '..');
const utseendet = join(webben, '../../visning/utseende');
const byggt = join(webben, '.next/static');

// Bara klasser med ett villkor, som hover:bg-upphojd. De går inte att blanda ihop med annan text i koden.
const KLASS =
  /(?<![\w:-])(?:(?:not-|group-)?(?:hover|active|focus|focus-visible|disabled|aria-[a-z]+|motion-[a-z]+|after|sm|md|lg):)+[a-z][\w./-]*/g;

function lasAlla(mapp: string, slut: RegExp): string {
  return readdirSync(mapp, { recursive: true, encoding: 'utf8' })
    .filter((namn) => slut.test(namn) && !/(?:^|[\\/])(?:node_modules|\.next|prov)[\\/]/.test(namn))
    .map((namn) => readFileSync(join(mapp, namn), 'utf8'))
    .join('\n');
}

const iWebben = new Set(lasAlla(webben, /\.tsx?$/).match(KLASS));
const baraIUtseendet = [...new Set(lasAlla(utseendet, /\.tsx?$/).match(KLASS))].filter((klass) => !iWebben.has(klass));
// I stilfilen står hover:bg-upphojd som .hover\:bg-upphojd.
const iStilfilen = new Set(
  [...lasAlla(byggt, /\.css$/).matchAll(/\.((?:\\.|[\w-])+)/g)].map((traff) => traff[1]?.replaceAll('\\', '')),
);
const saknas = baraIUtseendet.filter((klass) => !iStilfilen.has(klass));

if (baraIUtseendet.length === 0 || saknas.length > 0) {
  console.error(
    saknas.length > 0
      ? `Den byggda stilfilen saknar ${saknas.length} av ${baraIUtseendet.length} klasser ur visning/utseende: ${saknas.join(', ')}.\nFinns @source kvar i stil.css, och är klasserna rätt stavade?`
      : 'Hittade ingen klass som bara finns i visning/utseende, så bygget går inte att pröva.',
  );
  process.exitCode = 1;
} else {
  console.log(`${relative(process.cwd(), byggt)}: alla ${baraIUtseendet.length} klasser som bara finns i visning/utseende är med.`);
}
