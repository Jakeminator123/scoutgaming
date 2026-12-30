export type Skala = { min: number; max: number; steg: number };

/**
 * Värdet på närmaste steg inom gränserna, och hur långt reglaget är fyllt: 0 till 1.
 * Stegen räknas från min, som i webbläsaren. Ligger max inte på ett steg är det högsta värdet steget före.
 * En skala som inte går att använda ger min och 0, aldrig NaN.
 */
export function reglagelage(varde: number, { min, max, steg }: Skala): { varde: number; andel: number } {
  const langd = max - min;
  if (!Number.isFinite(langd) || !Number.isFinite(steg) || langd <= 0 || steg <= 0) {
    return { varde: Number.isFinite(min) ? min : 0, andel: 0 };
  }
  // 0,3 / 0,1 blir 2,9999999999999996. Utan tillägget försvinner det sista steget.
  const sista = Math.floor(langd / steg + 1e-9);
  const narmast = Number.isNaN(varde) ? 0 : Math.round((varde - min) / steg);
  const nummer = Math.min(sista, Math.max(0, narmast));
  // 3 * 0,1 blir 0,30000000000000004. Talet får lika många decimaler som steget och min.
  const pasteg = Number((min + nummer * steg).toFixed(Math.max(decimaler(min), decimaler(steg))));
  return { varde: pasteg, andel: (pasteg - min) / langd };
}

function decimaler(tal: number): number {
  // Ett litet tal skrivs 1e-7 eller 1.5e-7.
  const [siffror = '', potens = '0'] = String(tal).split('e');
  return Math.min(100, Math.max(0, (siffror.split('.')[1]?.length ?? 0) - Number(potens)));
}
