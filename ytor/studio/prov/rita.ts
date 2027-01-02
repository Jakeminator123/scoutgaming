// Ritar en sida till text utan webbläsare. Node kör ingen .tsx, så de filerna görs om med Nexts egen kompilator. Kroken
// gäller hela processen från det att filen är läst: hämta därför varje .tsx med import() efteråt.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Tx } from '@scout/grund-databas';
import type { AktorFor } from '@scout/grund-konton';
import { loadBindings, transformSync } from 'next/dist/build/swc/index.js';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime.js';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const JSX = { jsc: { parser: { syntax: 'typescript', tsx: true }, target: 'es2022', transform: { react: { runtime: 'automatic' } } }, module: { type: 'es6' } };
const SIDA = new URL('../sida.ts', import.meta.url).href;
/** Skyddet prövas i sida.test.ts. Här är sidan de två funktioner som den lämnar dit. */
const OPPEN = 'export const skyddadSida = (_vag, rita, las) => ({ rita, las });';

/** Node ger Nexts bild som ett helt paket, och Next själv bara komponenten. Länken kräver Nexts byggare, så här är den en vanlig länk. */
const PAKET = {
  '/next/image.js': "import paketet from 'next/dist/shared/lib/image-external.js'; export default paketet.default;",
  '/next/link.js': "import { createElement } from 'react'; export default ({ prefetch, transitionTypes, ...resten }) => createElement('a', resten);",
} as const;

await loadBindings();
registerHooks({
  // Nexts paket saknar exports, så Node vill ha filslutet.
  resolve: (namn, sammanhang, nasta) => nasta(/^next\/[a-z]+$/.test(namn) ? `${namn}.js` : namn, sammanhang),
  load: (adress, sammanhang, nasta) => {
    if (adress === SIDA) return { format: 'module', source: OPPEN, shortCircuit: true };
    const paket = Object.entries(PAKET).find(([fil]) => adress.endsWith(fil));
    if (paket) return { format: 'module', source: paket[1], shortCircuit: true };
    // Utseendet syns inte i texten.
    if (adress.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (!adress.endsWith('.tsx')) return nasta(adress, sammanhang);
    const { code } = transformSync(readFileSync(fileURLToPath(adress), 'utf8'), JSX) as { code: string };
    return { format: 'module', source: code, shortCircuit: true };
  },
});

const ROUTER = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} } as unknown as AppRouterInstance;
/** Det som servern skickar, innan någon kod har körts i webbläsaren. */
export const rita = (del: ReactNode): string => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: ROUTER }, del));

type Oppensida<T> = { las(tx: Tx, aktor: AktorFor<'scout'>, sok: URLSearchParams): Promise<T>; rita(val: { aktor: AktorFor<'scout'>; data: T }): ReactNode };
const UTVECKLARE = { slag: 'scout', namn: 'Prov', roll: 'developer', vy: 'utvecklare' } as unknown as AktorFor<'scout'>;

/** Sidans fil, som en funktion: det som den läser för en adress, och hur det ritas. aktor är den som är inloggad, annars en utvecklare. */
export async function oppnaSida<T>(fil: URL, db: Tx, aktor: AktorFor<'scout'> = UTVECKLARE): Promise<(sok: string) => Promise<{ data: T; html: string }>> {
  const { default: sida } = (await import(fil.href)) as { default: Oppensida<T> };
  return async (sok) => {
    const data = await sida.las(db, aktor, new URLSearchParams(sok));
    return { data, html: rita(await sida.rita({ aktor, data })) };
  };
}
