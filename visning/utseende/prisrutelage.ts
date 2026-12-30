/** Ett pris i hela cent. liten är en rad i liten text, till exempel krediterna. */
export type Prisrad = { namn: string; cent: number; liten?: string };

export type Prisuppgifter = {
  vantat: Prisrad;
  hogst: Prisrad;
  /** Kvar av dagens tak. */
  kvar: Prisrad;
  /** Vad som skickas, och till vem. */
  rader: readonly { namn: string; varde: string }[];
  /** En rad med prislistans datum. */
  prislista: string;
};

export type Kopval =
  | {
      /** Planens avtryck, det som köpet skickar med. Syns inte. Samma ord och pris kan gälla en annan dealer eller andra bilder. */
      plan: string;
      ja: string;
      knapp: string;
      onKop: () => void;
      laddar?: boolean;
      /** Skälet till att det inte går att köpa just nu, i ord. */
      last?: string;
    }
  | { avstangt: string };

/** Det ett ja gäller för: planen och allt som visas, men inte laddar och last. */
export function avtryck({ vantat, hogst, kvar, rader, prislista }: Prisuppgifter, kop: Kopval): string {
  return JSON.stringify([
    [vantat, hogst, kvar].map(({ namn, cent, liten }) => [namn, cent, liten]),
    rader.map(({ namn, varde }) => [namn, varde]),
    prislista,
    'avstangt' in kop ? [kop.avstangt] : [kop.plan, kop.ja, kop.knapp],
  ]);
}

/** Om krysset syns, och om krysset och knappen är låsta. jaFor är avtrycket av det som godkändes, eller null. */
export function koplage(pris: Prisuppgifter, kop: Kopval, jaFor: string | null): { kryssat: boolean; kryssLast: boolean; knappLast: boolean } {
  if ('avstangt' in kop) return { kryssat: false, kryssLast: true, knappLast: true };
  // Knappen stoppar själv trycket medan den laddar. Vore den avstängd skulle den tappa fokus.
  if (kop.laddar) return { kryssat: true, kryssLast: true, knappLast: false };
  const lasbart = [pris.vantat, pris.hogst, pris.kvar].every(({ cent }) => Number.isSafeInteger(cent));
  const stoppat = kop.last !== undefined || !lasbart;
  const kryssat = jaFor === avtryck(pris, kop);
  return { kryssat, kryssLast: stoppat, knappLast: stoppat || !kryssat };
}
