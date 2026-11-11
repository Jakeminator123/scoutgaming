// Ta bort flera material på en gång (Jakobs beslut Q7: ett steg, ingen papperskorg, konsekvensen först). Varje fil går
// genom samma serverkontroll som ett enskilt kort (POST /admin-app/api/layer-assets/delete-check) och samma radering med
// kontrollens planHash (components/admin/lib/deletion.mjs). Här finns ingen ny raderingsväg: bara ordningen och texterna.
//
// Kontrollen binder sig till projektets revision, och varje radering höjer den. Därför tas filerna bort en i taget: den
// första med kontrollen som visades, varje följande efter en ny kontroll mot den nya revisionen. Säger den nya kontrollen
// något annat än den som visades (fler scener, spelbord eller ett nytt stopp) avbryts resten, och dialogen ber om en ny
// kontroll i stället för att radera något användaren inte sett.
import { deletionView } from './lib/deletion.mjs';

// Samma ordning används för dealerpapperskorgen (Töm papperskorgen, kind 'dealer'): `kind` och `noun` säger vad som tas bort.
const KIND = 'material', NOUN = Object.freeze(['fil', 'filer']);
const list = value => Array.isArray(value) ? value : [];
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const message = error => error instanceof Error && error.message ? error.message : 'Kontrollen misslyckades.';

/**
 * Serverns kontroll för varje fil, en i taget. Ett fel stoppar inte de andra: raden bär felet. En rad kan ha sin egen
 * `kind`: Ta bort allt som inte används tar också dealernas sparade material ('dealer-material') och rader vars dealer
 * inte finns ('dealer-profile'), med dealerns egen kontroll.
 */
export async function checkMaterials(client, entries, { kind = KIND } = {}) {
  const rows = [];
  for (const entry of entries) {
    try { rows.push({ ...entry, check: await client.check(entry.kind ?? kind, entry.target), error: '' }); }
    catch (error) { rows.push({ ...entry, check: null, error: message(error) }); }
  }
  return rows;
}

// Det som avgör om en ny kontroll säger samma sak som den användaren såg: vad som påverkas och vad som stoppar.
const ids = rows => list(rows).map(row => `${row?.id}:${row?.published === true}:${row?.packageRevision ?? ''}:${row?.operatorId ?? ''}`).sort().join(',');
// En sparad scen i Arkivet: vilken scen hos vilken dealer och vad som händer med den. Profilens revision ingår inte: den
// höjs när en tidigare fil i samma bekräftelse tar bort eller ändrar samma dealers sparade scener.
const scene = row => `${row?.dealerId ?? ''}:${row?.versionId ?? ''}`;
// Ett dealermaterial som ett eget bord tog med sig (affects.archive med materialId): samma post längre ned i Ta bort allt
// är redan borta och ska inte stoppa resten med "Materialet finns inte längre".
const material = (dealerId, materialId) => `material:${dealerId ?? ''}:${materialId ?? ''}`;
/**
 * Nyckeln för det som påverkas och stoppar. `gone` är de sparade scener (scene-nycklar) som en tidigare fil i samma
 * bekräftelse redan tog bort: de syns inte i en ny kontroll och räknas därför inte i den som visades.
 */
export function consequenceKey(check, { gone = new Set() } = {}) {
  const affects = check?.affects ?? {};
  return JSON.stringify([check?.allowed === true, list(check?.requires).map(row => row.code).sort(), ids(affects.compositions), ids(affects.rooms),
    ids(affects.operators), ids(affects.versions), list(affects.archive).filter(row => !gone.has(scene(row))).map(row => `${scene(row)}:${row?.action}`).sort().join(','),
    affects.clips ?? '', affects.coverage ?? '']);
}

/**
 * Det dialogen visar för flera filer: det som påverkas (serverns sektioner, sammanslagna), det som stoppar, det som
 * finns kvar och om filerna raderas senare. `blocked` är kort som inte går att ta bort härifrån (ersätt först) och
 * `remaining` det som blir kvar av samma sak; båda listas så att konsekvensen syns innan något bekräftas.
 */
export function bulkRemovalView(rows, { blocked = [], remaining = [], kind = KIND, noun = NOUN } = {}) {
  const views = rows.map(row => ({ row, view: row.check ? deletionView(row.kind ?? kind, row.check, { target: row.target }) : null }));
  const ready = views.filter(({ view }) => view?.ready).map(({ row }) => row);
  const stopped = [...views.filter(({ view }) => !view?.ready).map(({ row, view }) => ({ name: row.name,
    text: row.error || view?.requires.map(item => item.text).join(' ') || 'Kontrollen godkände inte borttagningen.' })),
  ...blocked.map(row => ({ name: row.name, text: row.reason }))];
  const merged = new Map();
  for (const { view } of views) for (const section of view?.ready ? view.sections : []) {
    const current = merged.get(section.label) ?? { label: section.label, items: [], note: section.note };
    for (const item of section.items) if (!current.items.includes(item)) current.items.push(item);
    merged.set(section.label, current);
  }
  const keeps = [...new Set(views.flatMap(({ view }) => view?.keeps ?? []))];
  const cleanup = views.some(({ view }) => view?.ready && view.cleanupPending);
  const coverage = views.find(({ view }) => view?.ready && view.coverage)?.view.coverage ?? '';
  const summary = !rows.length ? 'Inget att ta bort.' : ready.length === rows.length
    ? `${plural(ready.length, ...noun)} tas bort när du bekräftar. Det går inte att ångra.`
    : ready.length ? `${plural(ready.length, ...noun)} av ${rows.length} kan tas bort. De andra står kvar.` : 'Inget av det valda kan tas bort ännu.';
  return { ready, summary, sections: [...merged.values()], stopped, remaining: remaining.map(row => row.name ?? row),
    keepsText: keeps.length ? `Raderas aldrig: ${keeps.length > 1 ? `${keeps.slice(0, -1).join(', ')} och ${keeps.at(-1)}` : keeps[0]}.` : '',
    cleanupText: cleanup ? 'Filerna raderas senare, när inget annat längre pekar på dem.' : '', coverage };
}

/**
 * Tar bort de godkända filerna en i taget. `readRevision` läser projektets revision efter varje radering. En ny kontroll
 * som säger något annat, eller ett fel, stoppar resten: `removed` är det som togs bort, `stopped` varför resten står kvar.
 */
export async function removeMaterials(client, rows, { readRevision, onProgress = () => {}, kind = KIND } = {}) {
  const removed = [], gone = new Set();
  for (const [index, row] of rows.entries()) {
    onProgress({ done: index, total: rows.length, name: row.name });
    try {
      let { target, check } = row;
      const own = row.kind ?? kind;
      if (own === 'dealer-material' && gone.has(material(target.dealerId, target.materialId))) {
        removed.push({ name: row.name, cleanupPending: false });
        continue;
      }
      if (index > 0) {
        // Projektets revision binder bibliotekets och dealerns kontroll; dealermaterialets binder sig till dealerns profil.
        if (!['dealer-material', 'dealer-profile'].includes(own)) target = { ...target, expectedRevision: await readRevision() };
        check = await client.check(own, target);
        if (consequenceKey(check) !== consequenceKey(row.check, { gone }))
          return { removed, stopped: { name: row.name, text: `Något har ändrats för ${row.name} sedan kontrollen. Kontrollera igen innan du tar bort resten.` }, rest: rows.slice(index).map(item => item.name) };
      }
      const receipt = await client.remove(own, target, check);
      for (const use of list(check?.affects?.archive)) if (use?.action === 'remove') {
        gone.add(scene(use));
        if (use.materialId) gone.add(material(use.dealerId, use.materialId));
      }
      removed.push({ name: row.name, cleanupPending: receipt?.cleanupPending === true || check?.cleanupPending === true });
    } catch (error) {
      return { removed, stopped: { name: row.name, text: message(error) }, rest: rows.slice(index).map(item => item.name) };
    }
  }
  onProgress({ done: rows.length, total: rows.length, name: '' });
  return { removed, stopped: null, rest: [] };
}

/** Raden efteråt: hur många som togs bort och, om något stoppade, varför resten står kvar. */
export function bulkRemovalNotice({ removed, stopped, rest }, { noun = NOUN } = {}) {
  const done = removed.length ? `${plural(removed.length, ...noun)} har tagits bort.` : 'Inget togs bort.';
  const later = removed.some(row => row.cleanupPending) ? ' Filerna raderas senare, när inget annat pekar på dem.' : '';
  return `${done}${later}${stopped ? ` ${stopped.text}${rest.length > 1 ? ` (${plural(rest.length, ...noun)} står kvar.)` : ''}` : ''}`;
}
