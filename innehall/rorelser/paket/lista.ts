// Paketets lista med rätt typ. ta-in.ts skriver lista.json.
import type { Lista } from './format.ts';
import lista from './lista.json' with { type: 'json' };

export const LISTA: Lista = lista as unknown as Lista;
