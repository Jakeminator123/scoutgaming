// Spelkonsolens utseende i spelvyn (Jakob 7 november 2026): bolagets val av bottenpanelens tema och markernas
// utseende (packages/presentation/contracts/table-look.mjs) blir två attribut på <html>, som table-console.css läser.
// Valet är bara visuellt: inga valörer, gränser eller regler läses eller ändras här.
import { resolveTableLook } from '../../../packages/presentation/contracts/table-look.mjs';

/** The page's own published branding (data-game-branding), or null when it is absent or unreadable. */
export function documentBranding(document) {
  const raw = document?.documentElement?.dataset?.gameBranding;
  if (typeof raw !== 'string' || raw.length > 200000) return null;
  try { const value = JSON.parse(raw); return value && typeof value === 'object' && !Array.isArray(value) ? value : null; }
  catch { return null; }
}

/**
 * Paints the table's look: `data-console-theme` and `data-chip-skin` on <html>, the default for an unknown or missing
 * choice. Returns a function that puts the previous attributes back (a republished package mounts the table anew).
 */
export function applyTableLook(document, branding) {
  const dataset = document?.documentElement?.dataset;
  if (!dataset) return () => {};
  const look = resolveTableLook(branding), before = { console: dataset.consoleTheme, chips: dataset.chipSkin };
  dataset.consoleTheme = look.console; dataset.chipSkin = look.chips;
  return () => {
    for (const [key, value] of [['consoleTheme', before.console], ['chipSkin', before.chips]]) {
      if (value === undefined) delete dataset[key]; else dataset[key] = value;
    }
  };
}
