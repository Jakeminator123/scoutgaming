// Mäter minnet och tiden för de lätta varianterna av en tung docka:
//   node tjanster/dealerworker/prov/minne.ts <fil.glb>
//
// Gör två varianter efter varandra i samma process, som jobbet gör. Svaret är Minnesmatt som en rad JSON. CI kör den i
// containern, där bara körberoendena finns: här läses därför bara lattaDocka och Nodes egna moduler.
import { readFile } from 'node:fs/promises';
import { lattaDocka } from '@scout/innehall-dockor/latt';

export type Minnesmatt = {
  byteIn: number;
  varianter: readonly { bild: number; byte: number; trianglar: number; ms: number }[];
  /** Processens högsta minne i byte. */
  processen: number;
  /** Containerns högsta minne i byte, med filerna som kärnan har i minnet. null utanför en container. */
  containern: number | null;
  /** Från att processen startade. */
  ms: number;
};

/** Färgbildens längsta sida i de två varianterna. */
const BILDER = [2048, 1024] as const;

/** Talet finns i cgroup v2. Det är det som gränsen räknas på. */
async function containernsHogsta(): Promise<number | null> {
  const text = await readFile('/sys/fs/cgroup/memory.peak', 'utf8').catch(() => null);
  return text === null ? null : Number(text);
}

async function mat(vag: string): Promise<Minnesmatt> {
  const fil = await readFile(vag);
  const varianter: Minnesmatt['varianter'][number][] = [];
  for (const bild of BILDER) {
    const start = performance.now();
    const { matt } = await lattaDocka(fil, { lage: 'person', bild });
    varianter.push({ bild, byte: matt.byte, trianglar: matt.trianglar, ms: Math.round(performance.now() - start) });
  }
  return {
    byteIn: fil.byteLength,
    varianter,
    // Node ger talet i kibibyte på alla system.
    processen: process.resourceUsage().maxRSS * 1024,
    containern: await containernsHogsta(),
    ms: Math.round(performance.now()),
  };
}

if (import.meta.main) {
  try {
    const [fil] = process.argv.slice(2);
    if (!fil) throw new Error('Skriv: node tjanster/dealerworker/prov/minne.ts <fil.glb>');
    console.log(JSON.stringify(await mat(fil)));
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    process.exitCode = 1;
  }
}
