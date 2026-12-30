type Handelse = { preventDefault(): void };

/**
 * När en dialog får stängas. Medan något pågår händer inget: inte med Escape, inte med ett tryck bredvid och inte med en knapp.
 * Bara onOpenChange stänger, och de andra två stoppar den. Då anropas onStang en gång, hur man än stänger.
 */
export function stangning(arbetar: boolean, onStang: () => void) {
  const stoppa = (handelse: Handelse): void => {
    if (arbetar) handelse.preventDefault();
  };
  return {
    onOpenChange: (oppen: boolean): void => {
      if (!oppen && !arbetar) onStang();
    },
    onEscapeKeyDown: stoppa,
    onInteractOutside: stoppa,
  };
}
