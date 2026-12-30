// Bakgrundens format: det som syns bakom bordet. Bara typer.

/**
 * Det scenen behöver för att visa bakgrunden.
 *
 * `farg` är en enda färg (#rrggbb), också den gröna. `studio` är den grå studion, som är byggd i kod. `rum` är en bild runt
 * hela scenen (dubbelt så bred som hög) och `platt` en vanlig bild bakom dealern.
 *
 * Ett rum går att vrida och spegla, så att rätt del hamnar bakom dealern. Vid `vridning` 0 är det bildens mitt. Plus för in
 * det som annars syns till höger i bild. `speglad` byter höger och vänster i bilden, före vridningen. En platt bild vrids och
 * speglas i stället innan den läggs in.
 */
export type Bakgrundsvisning =
  | { readonly slag: 'farg'; readonly farg: string }
  | { readonly slag: 'studio' }
  | (Bild & { readonly slag: 'rum'; readonly vridning: number; readonly speglad: boolean })
  | (Bild & { readonly slag: 'platt' });

type Bild = {
  readonly bild: string;
  /** Samma bild i mindre storlek, eller null när den inte är gjord än. */
  readonly telefonbild: string | null;
  /** Hur många grader bildens horisont höjs för att möta kamerans. Minus sänker den. */
  readonly horisont: number;
  /** 1 är bilden som den är, och lägre är mörkare. */
  readonly ljusstyrka: number;
  /** Hur suddig bilden visas, i punkter i kamerans bild (se `Kamera` i innehall/bord). 0 är skarp. */
  readonly oskarpa: number;
  /** Ljuset som bilden ger bordet och dealern, eller null för studions vanliga ljus. */
  readonly ljus: Bildljus | null;
};

/** Visningen utan bildernas adresser, som den är innan filerna har fått någon. */
export type UtanFiler<V> = V extends unknown ? Omit<V, 'bild' | 'telefonbild'> : never;

/** Ljuset i en bild, mätt i bilden som den visas, alltså efter vridning och spegling. */
export type Bildljus = {
  /** Från bordet mot det starkaste ljuset, med längden 1. x mot bildens höger, y uppåt och z mot spelarna. */
  readonly riktning: readonly [x: number, y: number, z: number];
  /** Hur stor del av allt ljus som kommer därifrån, 0 till 1. */
  readonly andel: number;
  /** Ljuset bakom dealern delat med ljuset framför. */
  readonly bakom: number;
  /** Allt ljus jämfört med studions vanliga ljus, som är 1. */
  readonly niva: number;
};

/** Varifrån en bild kommer och vad som ger rätt att visa den. Följer aldrig med ut till spelaren. */
export type Ursprung = { readonly kalla: string; readonly licens: string };

/** En bakgrund i biblioteket. En bild har alltid ett ursprung. Färg och studio har inget. */
export type Bakgrund = {
  readonly id: string;
  readonly namn: string;
  readonly visning: Bakgrundsvisning;
  readonly ursprung: Ursprung | null;
};
