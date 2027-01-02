// Ett låtsasrum: skriver upp vad dealern blir ombedd att göra. `hall` håller kvar allt tills någon släpper, som en giv som pågår.
import type { Kort } from '@scout/visning-salong/typer';
import type { Salong } from '@scout/visning-salong';

const ord = (kort: Kort | null): string => (kort ? `${kort.r}${kort.s}` : 'dolt');

export function lotsasrum({ hall = false }: { hall?: boolean } = {}) {
  const gjort: string[] = [];
  const vantar = new Set<(fel: Error) => void>();
  const gor = async (vad: string): Promise<void> => {
    gjort.push(vad);
    if (hall) await new Promise<void>((_, nej) => void vantar.add(nej));
  };
  const kortet = (kort: Kort | null) => ({
    objekt: { visible: false },
    motiv() {},
    till: async () => void gjort.push(`ligger ${ord(kort)}`),
    vand: async () => {},
    bort: () => void gjort.push(`bort ${ord(kort)}`),
  });
  const salong = {
    kort: { nytt: kortet },
    marker: {
      lagg: async (stapel: string, belopp: number) => void gjort.push(`lägg ${stapel} ${belopp}`),
      flytta: async (stapel: string) => void gjort.push(`tillbaka ${stapel}`),
    },
    giv: {
      get upptagen() {
        return vantar.size > 0;
      },
      dela: async (_lage: unknown, kort: Kort | null) => (await gor(`dela ${ord(kort)}`), kortet(kort)),
      vand: (_kortet: unknown, kort: Kort) => gor(`vänd ${ord(kort)}`),
      hamta: (staplar: readonly string[], till: string) => gor(`hämta ${staplar.join(' ')} till ${till}`),
      betala: (stapel: string, belopp: number) => gor(`betala ${stapel} ${belopp}`),
      samla: () => gor('samla'),
      vila: () => gor('vila'),
      vanta: () => gor('vänta'),
      bjudIn: () => gor('bjud in'),
      avbryt(stada = false) {
        gjort.push(stada ? 'avbryt och töm' : 'avbryt');
        for (const nej of vantar) nej(new Error('Given avbröts.'));
        vantar.clear();
      },
    },
  } as unknown as Salong;
  return { salong, gjort };
}
