// Egen rapportor för node --test: en JSON-rad per prov och en rad med summan.
export default async function* (source) {
  const rad = o => JSON.stringify(o) + '\n';
  let sista = null;
  for await (const { type, data } of source) {
    if (type === 'test:pass' || type === 'test:fail') {
      const e = data.details?.error, c = e?.cause ?? e;
      yield rad({ prov: data.name, niva: data.nesting, typ: data.details?.type ?? 'test',
        utfall: data.skip !== undefined && data.skip !== false ? 'hoppad' : data.todo !== undefined && data.todo !== false ? 'todo' : type === 'test:pass' ? 'grön' : 'röd',
        ms: Math.round(data.details?.duration_ms ?? 0),
        ...(typeof data.skip === 'string' ? { skal: data.skip } : {}),
        ...(type === 'test:fail' ? { fel: String(c?.message ?? c ?? '').slice(0, 1500), kod: e?.failureType ?? null } : {}) });
    } else if (type === 'test:summary' && data.file === undefined) sista = data;
  }
  if (sista) yield rad({ summa: sista.counts, lyckades: sista.success, ms: Math.round(sista.duration_ms) });
}
