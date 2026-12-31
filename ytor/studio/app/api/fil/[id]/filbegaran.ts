// Sömmen till Next: anropet från skyddad() bär inte huvudena, och en film spelas upp i delar.
import { headers } from 'next/headers.js';

const HUVUDEN = ['range', 'if-range', 'if-none-match'] as const;

/** Bara de tre huvudena följer med till utlämningen. skyddad() har redan prövat resten. Utanför Next finns inga, och då ges hela filen. */
export async function filbegaran(metod: 'GET' | 'HEAD', hamta: () => Promise<Headers> = headers): Promise<Request> {
  let inkomna: Headers | null = null;
  try {
    inkomna = await hamta();
  } catch {
    // Ingen begäran från Next.
  }
  const egna = HUVUDEN.flatMap((namn): [string, string][] => {
    const varde = inkomna?.get(namn);
    return varde ? [[namn, varde]] : [];
  });
  return new Request('http://localhost/', { method: metod, headers: egna });
}
