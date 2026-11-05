// En rad JSON per händelse till stdout (Renders logg). Bara fasta fält med korta, säkra värden:
// händelsen, jobbets id, typ, försök, status och felkod. Payload, nycklar, adresser och
// leverantörstext loggas aldrig; ett okänt fält tas bort.
const FIELDS = Object.freeze(['jobId', 'kind', 'kinds', 'attempt', 'status', 'code', 'state', 'database']);
const SAFE = /^[A-Za-z0-9._:,-]{0,200}$/;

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
