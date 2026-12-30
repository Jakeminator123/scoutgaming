// Avbrott och tidsgränser. AbortSignal.any och AbortSignal.timeout saknas i äldre Safari, så båda är skrivna här.

/** Timern skickas in, så att proven styr tiden själva. */
export type Tidtagare = Readonly<{ satt(gor: () => void, ms: number): unknown; rensa(id: unknown): void }>;
type Signaler = readonly (AbortSignal | null | undefined)[];

function koppla(signaler: Signaler) {
  const styr = new AbortController();
  const kallor = [...new Set(signaler.filter((signal) => signal != null))];
  const slapp = () => { for (const kalla of kallor) kalla.removeEventListener('abort', vidAvbrott); };
  const avbryt = (skal: unknown) => { slapp(); styr.abort(skal); };
  function vidAvbrott(this: AbortSignal) { avbryt(this.reason); }
  const redan = kallor.find((kalla) => kalla.aborted);
  if (redan) avbryt(redan.reason);
  else for (const kalla of kallor) kalla.addEventListener('abort', vidAvbrott);
  return { signal: styr.signal, slapp, avbryt };
}

/** Avbryts med den första källans skäl. Då släpps lyssnarna på alla källor. */
export function slaIhopSignaler(signaler: Signaler): AbortSignal {
  return koppla(signaler).signal;
}

/** Som slaIhopSignaler, men avbryts också när tiden har gått. Den som är klar i tid anropar slapp. */
export function medTidsgrans(signaler: Signaler, ms: number, tid: Tidtagare): { signal: AbortSignal; slapp(): void } {
  const { signal, slapp, avbryt } = koppla(signaler);
  if (signal.aborted) return { signal, slapp };
  const timer = tid.satt(() => avbryt(new DOMException('Tiden tog slut.', 'TimeoutError')), ms);
  const rensa = () => tid.rensa(timer);
  signal.addEventListener('abort', rensa, { once: true });
  return { signal, slapp: () => { signal.removeEventListener('abort', rensa); rensa(); slapp(); } };
}
