// Mottagaren i minnet, för proven av leverans och omsändning. Bort i steg 8 med utkorgen.
// I drift håller grund/spelbord/mottagare.ts ordningen, i databasen.
export function skapaVisningsgrind() {
  const sist = new Map<string, number>();
  return {
    ta({ roomId, ver }: { roomId: string; ver: number }): 'ny' | 'samma' | 'gammal' {
      const fore = sist.get(roomId) ?? 0;
      if (ver === fore) return 'samma';
      if (!(ver > fore)) return 'gammal';
      sist.set(roomId, ver);
      return 'ny';
    },
    senast: (roomId: string): number => sist.get(roomId) ?? 0,
  };
}
