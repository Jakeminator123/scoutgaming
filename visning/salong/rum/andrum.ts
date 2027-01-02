// Pauserna i bygget av rummet. Bygget låser sidan korta stunder, och medan en sida byts mot en annan får det vänta: på en långsam dator
// tar det annars så lång tid att webbläsaren avbryter bytet.

/** Väntar tills sidan har bytts klart. Utan ett byte, och i en webbläsare som inte säger om det pågår ett, går det genast. */
export async function sidbytetSlut(): Promise<void> {
  const byte = globalThis.document?.activeViewTransition;
  if (!byte) return;
  await byte.finished.catch(() => undefined);
  // Ett nytt byte kan ha börjat när det förra tog slut. Samma byte en gång till betyder att webbläsaren inte har hunnit städa.
  if (document.activeViewTransition !== byte) await sidbytetSlut();
}

/** Låter sidan hinna med annat mellan två tunga delar. */
export async function andas(): Promise<void> {
  await new Promise((klar) => void setTimeout(klar));
  await sidbytetSlut();
}
