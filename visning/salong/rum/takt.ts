// Takten: hur skarp bilden är och hur ofta den ritas, så att rummet flyter på varje maskin. Mäter tiden mellan bilderna och går ned
// ett steg när den är för lång. Ren räkning, utan webbläsare.

export type Takt = {
  /** Bildpunkter per CSS-punkt just nu. */
  readonly tathet: number;
  /** Maskinen hinner inte ens den suddigaste bilden. Rummet ska då bara ritas när något ändras. */
  readonly trott: boolean;
  /** Tiden sedan förra bilden, i sekunder. Svarar om tätheten ska ändras. */
  bild(sekunder: number): boolean;
};

const STEG = [2, 1.5, 1.25, 1, 0.8, 0.6] as const;
/** Under 40 bilder i sekunden syns det att det hackar. */
const FOR_LANGSAMT = 1 / 40;
/** Så långsamt att inget steg hjälper. */
const HOPPLOST = 1 / 12;
const GOTT_OM_TID = 1 / 56;
/** Så många bilder mäts innan något ändras. De första efter ett byte är alltid långsamma. */
const MATNING = 14;
const LUGNT = 240;

/** `hogsta` är skärmens egen täthet. Med `redanTrott` ritas den suddigaste bilden från början, för grafik som räknas på processorn. */
export function skapaTakt(hogsta: number, redanTrott = false): Takt {
  let steg = redanTrott ? STEG.length - 1 : STEG.findIndex((s) => s <= hogsta);
  if (steg < 0) steg = STEG.length - 1;
  const forsta = steg;
  /** Steget som maskinen inte klarade. Dit går den aldrig tillbaka. */
  let tak = forsta - 1;
  let snitt = 1 / 60;
  let antal = 0;
  let trott = redanTrott;
  return {
    get tathet() {
      return Math.min(hogsta, STEG[steg]!);
    },
    get trott() {
      return trott;
    },
    bild(sekunder) {
      // En lång paus är en flik i bakgrunden, inte en långsam maskin.
      if (trott || sekunder > 1) return false;
      antal++;
      if (antal <= 3) return false;
      snitt += (sekunder - snitt) * 0.12;
      if (antal < MATNING) return false;
      if (snitt > FOR_LANGSAMT) {
        if (steg === STEG.length - 1) {
          trott = snitt > HOPPLOST;
          return false;
        }
        tak = steg;
        // Är det riktigt illa hoppar den till sist med en gång.
        steg = snitt > HOPPLOST ? STEG.length - 1 : steg + 1;
        antal = 0;
        snitt = 1 / 60;
        return true;
      }
      if (snitt < GOTT_OM_TID && antal > LUGNT && steg - 1 > tak) {
        steg--;
        antal = 0;
        return true;
      }
      return false;
    },
  };
}
