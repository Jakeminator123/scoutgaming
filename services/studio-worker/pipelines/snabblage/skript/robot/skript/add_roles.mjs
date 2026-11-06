// Lägger produktens ord på klippkartan: role "variant" på vila-beteenden (behaviour:true), role "standard" på allt annat
// (grundloop, giv, sko, hålkort, vändning, tyst gest/talfack). Produkten: line.variants[] med baselineVariantId (standard),
// idle-policyn base[] (grundloop) + variants[] (variation); packages/presentation/contracts/frozen-dealer-playback.mjs,
// apps/studio/lib/dealers/dealer-media-library.mjs (mediaUsage). Körs efter build_klippkarta*.mjs.
// node add_roles.mjs <klippkarta.json>
import { readFileSync, writeFileSync } from 'node:fs';
const path = process.argv[2];
if (!path) { console.error('node add_roles.mjs <klippkarta.json>'); process.exit(2); }
const k = JSON.parse(readFileSync(path, 'utf8'));
const role = c => (c.behaviour ? 'variant' : 'standard');
for (const c of k.clips ?? []) c.role = role(c);
for (const rows of Object.values(k.bySlot ?? {})) for (const r of rows) r.role = role(r);
if (k.gesture) k.gesture.role = 'standard';
for (const s of k.speechSlots ?? []) s.role = s.classification?.role ?? 'standard';
k.roles = {
  note: 'role följer produkten: "standard" = fackets standardklipp (line.baselineVariantId; för idle.ready/ idle-policyns base[] = grundloop), '
    + '"variant" = variation (line.variants[] utöver standarden; för idle.ready/ idle-policyns variants[]). behaviour:true är ett extra fält för vila-beteenden.',
  standard: (k.clips ?? []).filter(c => c.role === 'standard').length + (k.gesture ? 1 : 0),
  variant: (k.clips ?? []).filter(c => c.role === 'variant').map(c => (c.folder ? `${c.folder}/${c.file}` : c.file)),
};
writeFileSync(path, JSON.stringify(k, null, 2) + '\n', 'utf8');
const idle = (k.bySlot?.['idle.ready/'] ?? []).map(r => `${r.file}=${r.role}`).join(', ');
console.log(`${path}: ${k.clips?.length ?? 0} klipp; standard ${k.roles.standard} (inkl. gest: ${Boolean(k.gesture)}), variant ${k.roles.variant.length}; idle.ready/: ${idle}`);
