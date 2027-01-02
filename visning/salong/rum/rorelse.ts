// Rörelser som går med scenens egen klocka. Inget här använder setTimeout: en flik i bakgrunden står still, och ett prov kan stega.

export type Rorelser = {
  /**
   * Kör `steg` med 0 till 1 under så många sekunder, och svarar när den är framme. 1 körs alltid sist. Med samma `nyckel` tar den nya
   * över: den förra stannar där den var, och dess löfte är klart genast. Noll sekunder är klart direkt, utan att vänta på en bild.
   */
  kor(nyckel: unknown, sekunder: number, steg: (t: number) => void): Promise<void>;
  /** Stannar en rörelse där den är. Löftet är klart. */
  stanna(nyckel: unknown): void;
  /** Alla rörelser går till sitt slut i samma anrop. För den som har bett om mindre rörelse, och när allt ska stängas. */
  hoppa(): void;
  gar(): boolean;
  tick(dt: number): void;
};

type Rorelse = { gatt: number; readonly langd: number; readonly steg: (t: number) => void; readonly klar: () => void };

export function skapaRorelser(): Rorelser {
  const igang = new Map<unknown, Rorelse>();
  const avsluta = (nyckel: unknown, rorelse: Rorelse): void => {
    if (igang.get(nyckel) === rorelse) igang.delete(nyckel);
    rorelse.klar();
  };
  const stanna = (nyckel: unknown): void => {
    const forra = igang.get(nyckel);
    if (forra) avsluta(nyckel, forra);
  };
  return {
    kor(nyckel, sekunder, steg) {
      stanna(nyckel);
      if (!(sekunder > 0)) {
        steg(1);
        return Promise.resolve();
      }
      return new Promise((klar) => igang.set(nyckel, { gatt: 0, langd: sekunder, steg, klar }));
    },
    stanna,
    hoppa() {
      // En rörelse får starta en ny i sitt sista steg. Den går då också till slutet, men aldrig i all evighet.
      for (let varv = 0; igang.size > 0 && varv < 50; varv++) {
        for (const [nyckel, rorelse] of Array.from(igang)) {
          rorelse.steg(1);
          avsluta(nyckel, rorelse);
        }
      }
    },
    gar: () => igang.size > 0,
    tick(dt) {
      if (igang.size === 0) return;
      // Kopian: en rörelse som startas av en annan börjar i nästa bild.
      for (const [nyckel, rorelse] of Array.from(igang)) {
        if (igang.get(nyckel) !== rorelse) continue;
        rorelse.gatt += dt;
        const t = Math.min(1, rorelse.gatt / rorelse.langd);
        rorelse.steg(t);
        if (t === 1) avsluta(nyckel, rorelse);
      }
    },
  };
}
