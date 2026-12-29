// Miljön för varje process som riggen startar: databasprogrammen, köraren och barnprocesserna.
// Det är en lista över vad som får följa med. En adress, en nyckel eller ett undantag från TLS står inte där.
import process from 'node:process';

const FAR_FOLJA_MED = new Set([
  'PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE',
  'NUMBER_OF_PROCESSORS', 'CI', 'NO_COLOR', 'FORCE_COLOR',
]);

export function rensadMiljo(fran: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const miljo: Record<string, string> = {};
  // Windows skriver Path och SystemRoot. Där skiljer namnen inte på stora och små bokstäver.
  for (const [namn, varde] of Object.entries(fran)) {
    if (varde !== undefined && FAR_FOLJA_MED.has(namn.toUpperCase())) miljo[namn] = varde;
  }
  return miljo;
}
