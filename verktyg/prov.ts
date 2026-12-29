// Kör alla provfiler: node verktyg/prov.ts [mapp]
// Noll provfiler är ett fel, och det är också en mapp vars prov/ saknar provfil.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';

const HOPPA_OVER = new Set(['node_modules', '.next', 'dist', '.git', '.vercel', '.claude']);

export function hittaProv(rot: string, start = '.'): { filer: string[]; fel: string[] } {
  const filer: string[] = [];
  const fel: string[] = [];
  const las = (mapp: string): void => {
    const fore = filer.length;
    for (const post of readdirSync(posix.join(rot, mapp), { withFileTypes: true })) {
      const sokvag = posix.join(mapp, post.name);
      if (post.isDirectory()) {
        if (!HOPPA_OVER.has(post.name) && sokvag !== 'nystart') las(sokvag);
      } else if (post.name.endsWith('.test.ts')) filer.push(sokvag);
    }
    if (posix.basename(mapp) === 'prov' && filer.length === fore) {
      fel.push(`${mapp}/ har ingen provfil. En provfil slutar på .test.ts.`);
    }
  };
  las(posix.normalize(start));
  if (filer.length === 0) fel.push(`Hittade inga provfiler i ${start}.`);
  return { filer: filer.sort(), fel };
}

if (import.meta.main) {
  const start = (process.argv[2] ?? '.').replaceAll('\\', '/').replace(/\/+$/, '');
  if (!existsSync(start)) {
    console.error(`Mappen ${start} finns inte.`);
    process.exit(1);
  }
  const { filer, fel } = hittaProv(process.cwd().replaceAll('\\', '/'), start);
  if (fel.length > 0) {
    console.error(fel.join('\n'));
    process.exit(1);
  }
  // Node läser argumenten som sökmönster. Utan skyddet hoppas ett prov i en mapp som [bord] över utan fel.
  const ordagrant = filer.map((fil) => fil.replace(/[?*()[\]]/g, '[$&]'));
  process.exit(spawnSync(process.execPath, ['--test', ...ordagrant], { stdio: 'inherit' }).status ?? 1);
}
