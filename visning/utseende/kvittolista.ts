/** Utan ton gick det bra. sak är det kvittot handlar om: ett nytt om samma sak ersätter det förra, så att två aldrig säger emot varandra. */
export type Kvittoval = { ton?: 'godkant' | 'fel'; text: string; rad?: string; sak?: string };
/** tid är hur länge kvittot syns, i millisekunder. null: det ligger kvar tills man stänger det. */
export type Kvittorad = Required<Pick<Kvittoval, 'ton' | 'text'>> & Pick<Kvittoval, 'rad' | 'sak'> & { id: number; tid: number | null };

const HOGST = 3;
const TID = 5000;

/** Lägger det nya sist, i stället för ett godkänt om samma sak. Ett fel ligger kvar. Blir de fler än tre går det äldsta godkända bort, och först därefter det äldsta felet. */
export function laggTill(lista: readonly Kvittorad[], nytt: Kvittoval, id: number): readonly Kvittorad[] {
  const ton = nytt.ton ?? 'godkant';
  const kvar = lista.filter((rad) => rad.ton === 'fel' || rad.sak === undefined || rad.sak !== nytt.sak);
  const alla = [...kvar, { ...nytt, ton, id, tid: ton === 'fel' ? null : TID }];
  if (alla.length <= HOGST) return alla;
  const bort = alla.find((rad) => rad.ton === 'godkant') ?? alla[0];
  return alla.filter((rad) => rad !== bort);
}
