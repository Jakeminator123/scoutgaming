// Ett annat program som tar spelserverns port mitt i starten. Bara till proven i spelservern.test.ts och start.test.ts.
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as vila } from 'node:timers/promises';
import { taPort } from '../provsida.ts';

const NAMN = ['TEMP', 'TMP', 'TMPDIR'] as const;

/** Under gor läggs varje ny tillfällig mapp i plats. Ett annat startprogram på datorn delar annars den vanliga. */
export async function medEgenPlats(gor: (plats: string) => Promise<void>): Promise<void> {
  const plats = await mkdtemp(join(tmpdir(), 'scout-prov-'));
  const vanliga = NAMN.map((namn) => [namn, process.env[namn]] as const);
  for (const namn of NAMN) process.env[namn] = plats;
  try {
    if (tmpdir() !== plats) throw new Error('Den tillfälliga mappen gick inte att byta.');
    await gor(plats);
  } finally {
    for (const [namn, varde] of vanliga) {
      if (varde === undefined) delete process.env[namn];
      else process.env[namn] = varde;
    }
    await rm(plats, { recursive: true, force: true });
  }
}

/**
 * Tar porten när spelserverns mapp finns i plats: då är porten vald och släppt, men spelservern har inte tagit den än.
 * Svarar som ett annat startprograms spelserver: hälsan är klar, och en signatur med en annan hemlighet får 421.
 */
export async function taPortenUnderStarten(plats: string, port: number): Promise<{ stang(): Promise<void> }> {
  const senast = performance.now() + 15_000;
  while ((await readdir(plats)).length === 0) {
    if (performance.now() > senast) throw new Error('Spelservern började aldrig starta.');
    await vila(5);
  }
  return taPort((fraga, svar) => {
    if (fraga.url === '/halsa') svar.writeHead(200, { 'content-type': 'application/json' }).end('{"klar":true}');
    else svar.writeHead(421).end();
  }, ['127.0.0.1'], [port]);
}
