// En egen process, för prov som dödar något mitt i en transaktion.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import process from 'node:process';
import { createInterface } from 'node:readline';
import type { TestContext } from 'node:test';
import { rensadMiljo } from './miljo.ts';
import type { Barn } from './typer.ts';

/** Startar en fil med Node, i rensad miljö. Barnet dödas när provet är slut. */
export function startaBarn(t: TestContext, fil: string, val: { env?: Record<string, string> } = {}): Barn {
  const barn = spawn(process.execPath, [fil], {
    env: { ...rensadMiljo(), ...val.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const rader: string[] = [];
  const vantande = new Set<() => void>();
  const vack = (): void => vantande.forEach((prova) => prova());
  let slut: string | undefined;
  for (const strom of [barn.stdout, barn.stderr]) {
    createInterface({ input: strom }).on('line', (rad) => {
      rader.push(rad);
      vack();
    });
  }
  // close kommer först när all utdata är läst, så en sista rad hinner med.
  const stangt = once(barn, 'close').then(
    ([kod, signal]) => (slut = `avslutades (${signal ?? kod})`),
    () => (slut = 'gick inte att starta'),
  ).then(vack);

  /** Värdena i env kan vara adresser med lösenord och ska inte ut i ett felmeddelande. */
  const utanVarden = (text: string): string =>
    Object.values(val.env ?? {}).reduce((rest, varde) => (varde.length >= 8 ? rest.replaceAll(varde, '***') : rest), text);

  const doda = async (): Promise<void> => {
    barn.kill('SIGKILL');
    await stangt;
  };
  t.after(doda);

  return {
    doda,
    rad: (monster, valMs = 10_000) =>
      new Promise((klar, fel) => {
        const avsluta = (): void => {
          clearTimeout(klocka);
          vantande.delete(prova);
        };
        const misslyckas = (varfor: string): void => {
          avsluta();
          fel(new Error(utanVarden(`Barnet ${varfor} utan raden ${monster}. Sista utdata:\n${rader.slice(-20).join('\n')}`)));
        };
        const prova = (): void => {
          const traff = rader.find((rad) => rad.search(monster) >= 0);
          if (traff !== undefined) {
            avsluta();
            klar(traff);
          } else if (slut !== undefined) misslyckas(slut);
        };
        const klocka = setTimeout(() => misslyckas(`gav inget svar på ${valMs} ms`), valMs);
        vantande.add(prova);
        prova();
      }),
  };
}
