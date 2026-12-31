// Demokommandots flaggor, och vilken databas det gäller. Öppnar inget. Ett nej upprepar aldrig det som skrevs, för det kan
// vara ett lösenord eller en adress.
import { parseArgs } from 'node:util';
import { provaAdress } from '@scout/grund-databas';
import { taVarden } from '../startprogram/flaggor.ts';
import { Demostopp } from './utlaggning.ts';

/** egen: allt startas på den egna datorn. databas: en databas som redan finns, med webbens adress. */
export type Demoval = { mal: 'egen'; bygg: boolean; port?: number } | { mal: 'databas'; adress: string };

const SA_HAR = 'Flaggorna är --utan-bygge och --port <nr>, eller --vard <värd> och --databas <namn>, högst en gång var.\n'
  + 'Skriv aldrig ett lösenord efter kommandot. Det frågar efter dem.';

export function lasDemoval(argument: readonly string[], miljo: NodeJS.ProcessEnv): Demoval {
  const { utanBygge, port, vard, databas } = lasFlaggorna(argument);
  if (vard === undefined && databas === undefined) {
    return { mal: 'egen', bygg: !utanBygge, ...(port !== undefined && { port: lasPort(port) }) };
  }
  if (vard === undefined || databas === undefined) throw new Demostopp('--vard och --databas anges tillsammans.');
  if (utanBygge || port !== undefined) {
    throw new Demostopp('--utan-bygge och --port gäller bara den egna datorn, inte en databas som redan finns.');
  }
  return { mal: 'databas', adress: lasMalet(miljo['SCOUT_WEBB_ADRESS'], { vard, databas }) };
}

type Flaggor = Record<'port' | 'vard' | 'databas', string | undefined> & { utanBygge: boolean };

function lasFlaggorna(argument: readonly string[]): Flaggor {
  const text = { type: 'string', multiple: true } as const;
  try {
    const { values } = parseArgs({
      args: [...argument], options: { 'utan-bygge': { type: 'boolean' }, port: text, vard: text, databas: text },
    });
    const { port, vard, databas, 'utan-bygge': utanBygge = false } = values;
    if ([port, vard, databas].some((varden) => varden && varden.length > 1)) throw new Error();
    return { utanBygge, port: port?.[0], vard: vard?.[0], databas: databas?.[0] };
  } catch {
    // Nodes egen text upprepar argumentet.
    throw new Demostopp(SA_HAR);
  }
}

/** Samma gränser som i start.ts. */
function lasPort(port: string): number {
  try {
    return taVarden(['--port', port]).val.port!;
  } catch (fel) {
    throw new Demostopp((fel as Error).message);
  }
}

function lasMalet(adress: string | undefined, mal: { vard: string; databas: string }): string {
  if (!adress) throw new Demostopp('Miljövariabeln SCOUT_WEBB_ADRESS saknas.');
  let delar: ReturnType<typeof provaAdress>;
  try {
    delar = provaAdress(adress);
  } catch (fel) {
    // Texterna i provaAdress säger vad som är fel och bär aldrig adressen.
    throw new Demostopp((fel as Error).message);
  }
  if (delar.vard !== mal.vard) throw new Demostopp('Värden i SCOUT_WEBB_ADRESS är en annan än den efter --vard.');
  if (delar.databas !== mal.databas) throw new Demostopp('Databasen i SCOUT_WEBB_ADRESS är en annan än den efter --databas.');
  if (delar.roll !== 'webb') throw new Demostopp('Adressen i SCOUT_WEBB_ADRESS ska ha rollen webb.');
  return adress;
}
