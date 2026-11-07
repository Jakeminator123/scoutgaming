// En rad JSON per händelse till stdout (Renders logg). Bara fasta fält med korta, säkra värden:
// händelsen, jobbets id, typ, försök, status och felkod. Payload, nycklar, adresser och
// leverantörstext loggas aldrig; ett okänt fält tas bort.
const FIELDS = Object.freeze(['jobId', 'kind', 'kinds', 'attempt', 'status', 'code', 'state', 'database', 'cpus', 'cpuQuota', 'memoryMb', 'stepThreads', 'stepCpus']);
const SAFE = /^[A-Za-z0-9._:,-]{0,200}$/;

/**
 * Stackens ramar för ett ohanterat fel (main.mjs worker_crashed_stack): felets typ och högst 12 rader "at …" med
 * funktion och fil:rad:kolumn. Felets meddelande tas aldrig med (det kan bära leverantörstext eller adresser), och en
 * adress i en ram (data:, http) kortas bort.
 */
export function crashFrames(error) {
  const name = typeof error?.name === 'string' && /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : typeof error;
  const frames = String(error?.stack ?? '').split('\n').map(line => line.trim()).filter(line => line.startsWith('at '))
    .slice(0, 12).map(line => line.replace(/(?:https?|data|blob):[^\s)]*/g, '…').slice(0, 300));
  return [name, ...frames];
}

export function createWorkerLog({ write = line => process.stdout.write(line), now = () => new Date() } = {}) {
  return (event, fields = {}) => {
    const entry = { at: now().toISOString(), event: SAFE.test(String(event)) ? String(event) : 'unknown_event' };
    for (const key of FIELDS) {
      const value = fields[key];
      if (value === undefined || value === null) continue;
      if (typeof value === 'number' && Number.isSafeInteger(value)) entry[key] = value;
      else if (typeof value === 'string' && SAFE.test(value)) entry[key] = value;
    }
    write(`${JSON.stringify(entry)}\n`);
  };
}
