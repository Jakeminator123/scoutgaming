// Ändrar fönstret storlek mitt i ett sidbyte hoppar webbläsaren över rörelsen. Sidan är redan bytt och allt fungerar. React tiger om
// det, men känner inte igen Chromes nyare mening och rapporterar den som ett fel. Källa: customizeViewTransitionError i react-dom 19.3.

const BRUTET = /^Transition was aborted because of invalid state\b/;

/** Om felet bara säger att rörelsen uteblev. En mening som inte känns igen är ett riktigt fel. */
export const arBrutetByte = (fel: unknown): boolean => fel instanceof DOMException && fel.name === 'InvalidStateError' && BRUTET.test(fel.message);

/** Svaret slutar lyssna. */
export function tigOmBrutnaByten(): () => void {
  const lyssna = (h: ErrorEvent): void => {
    if (arBrutetByte(h.error)) h.preventDefault();
  };
  addEventListener('error', lyssna);
  return () => removeEventListener('error', lyssna);
}
