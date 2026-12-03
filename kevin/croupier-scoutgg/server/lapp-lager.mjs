// The kept mouths of the dealer's recorded calls (Emil 6 Nov: "Too many" lagged: on staging a slow worker made one line at a
// time, so a call waited 2-3 s behind her answer for its mouth). A call said over the same take at the same tempo has the
// same map every time (shared-table.mjs alignCall), so its mouth pieces are kept here by their key (rorlig-lipsync.mjs
// cacheKey) and sent again at once: no worker, no queue. One file per key beside the table database: a JSON line with each
// piece's meta and length, then the pieces' bytes. The newest are also held in memory; at most maxBytes on disk (the
// oldest files go first).
import { mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, unlinkSync, renameSync } from 'node:fs';
import path from 'node:path';

export function createLappLager(dir, { wants = () => false, maxBytes = 400 * 1024 * 1024, inMemory = 300, log = console.log } = {}) {
  mkdirSync(dir, { recursive: true });
  const mem = new Map();
  const file = (key) => path.join(dir, `${key}.lapp`);
  let bytes = 0;
  try { for (const f of readdirSync(dir)) bytes += statSync(path.join(dir, f)).size; } catch {}
  const hold = (key, pieces) => { mem.delete(key); mem.set(key, pieces); if (mem.size > inMemory) mem.delete(mem.keys().next().value); };
  function trim() {
    if (bytes <= maxBytes) return;
    const files = readdirSync(dir).map((f) => { const p = path.join(dir, f), st = statSync(p); return { p, at: st.mtimeMs, size: st.size }; }).sort((a, b) => a.at - b.at);
    for (const f of files) { if (bytes <= maxBytes * 0.9) break; try { unlinkSync(f.p); bytes -= f.size; } catch {} }
  }
  return {
    wants,
    has: (key) => mem.has(key) || (() => { try { statSync(file(key)); return true; } catch { return false; } })(),
    get(key) {
      if (mem.has(key)) { const p = mem.get(key); hold(key, p); return p; }
      try {
        const buf = readFileSync(file(key)), nl = buf.indexOf(10), head = JSON.parse(buf.subarray(0, nl).toString('utf8'));
        let at = nl + 1;
        const pieces = head.map(({ meta, len }) => { const b = buf.subarray(at, at + len); at += len; return { meta, bytes: Buffer.from(b) }; });
        hold(key, pieces);
        return pieces;
      } catch { return null; }
    },
    put(key, pieces) {
      if (!pieces?.length) return;
      const clean = pieces.map((p) => ({ meta: { ...p.meta, ver: undefined }, bytes: p.bytes }));
      hold(key, clean);
      try {
        const head = Buffer.from(JSON.stringify(clean.map((p) => ({ meta: p.meta, len: p.bytes.length }))) + '\n');
        const out = Buffer.concat([head, ...clean.map((p) => p.bytes)]), tmp = `${file(key)}.tmp`;
        writeFileSync(tmp, out); renameSync(tmp, file(key));
        bytes += out.length; trim();
      } catch (e) { log(`läppsynk: lagret kunde inte spara (${e.message})`); }
    },
    size: () => ({ filer: (() => { try { return readdirSync(dir).length; } catch { return 0; } })(), bytes }),
  };
}
