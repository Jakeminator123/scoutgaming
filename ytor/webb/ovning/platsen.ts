// Knappen "Sätt dig vid bordet" står i en del av sidan och bordet i en annan. Här säger knappen till bordet.
const lyssnare = new Set<() => void>();

/** Någon vill sätta sig. Bordet delar ut en giv så fort det syns. */
export const sattDig = (): void => {
  for (const gor of lyssnare) gor();
};

export const narNagonSatterSig = (gor: () => void): (() => void) => {
  lyssnare.add(gor);
  return () => void lyssnare.delete(gor);
};
