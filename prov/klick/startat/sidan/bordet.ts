// Hjälpen till klickproven av bordet i spelarens-rundor.test.ts: lägger skon, noterar när något blir synligt och mäter rutorna. Filen har
// inga egna prov.
import { type Databaspool, transaktion } from '@scout/grund-databas';
import type { Page } from 'playwright-core';

/** Lägger korten överst i skon, i den ordning de dras, som i prov/hand/delat-bord.test.ts. Bordet måste vara öppnat. */
export async function laggSko(pool: Databaspool, bordId: string, kort: readonly string[]): Promise<void> {
  await transaktion(pool, async (tx) => {
    const { rows: [bord] } = await tx.query<{ state: { game: { shoe: { cards: object[] } } } }>(
      'SELECT state FROM play.tables WHERE id = $1 FOR UPDATE', [bordId],
    );
    const overst = kort.map((ett, nr) => ({ r: ett.slice(0, -1), s: ett.slice(-1), serial: 900 + nr }));
    bord!.state.game.shoe.cards.splice(-overst.length, overst.length, ...overst.toReversed());
    await tx.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [bordId, JSON.stringify(bord!.state)]);
  });
}

type Del = {
  textContent: string | null;
  getAttribute(namn: string): string | null;
  hasAttribute(namn: string): boolean;
  closest(vad: string): Del | null;
  querySelectorAll(vad: string): Iterable<Del>;
  getBoundingClientRect(): { x: number; y: number; width: number; height: number };
  checkVisibility(val: object): boolean;
};
type Fonster = {
  document: Pick<Del, 'querySelectorAll'> & { documentElement: { scrollWidth: number; clientWidth: number } };
  MutationObserver: new (gor: () => void) => { observe(vad: object, val: object): void };
  sedda: Record<string, number>;
};

/**
 * Noterar första gången varje kort, summa och rad finns på sidan, i millisekunder på datorns klocka, som servern också har.
 * Räknas så snart de står i sidan, också om de är gömda: ett kort får inte ligga där före sin tid. Ropa före sidan öppnas.
 */
export async function noteraNar(sida: Page): Promise<void> {
  await sida.addInitScript(() => {
    const { document, MutationObserver } = globalThis as unknown as Fonster;
    const sedda: Record<string, number> = ((globalThis as unknown as Fonster).sedda = {});
    const notera = (): void => {
      const nu = Date.now();
      for (const en of document.querySelectorAll('[data-kort], [data-summa], output')) {
        const text = (en.textContent ?? '').trim();
        const vad = en.hasAttribute('data-kort') ? `kort ${en.getAttribute('aria-label')}` : `${en.hasAttribute('data-summa') ? 'summa' : 'rad'} ${text}`;
        const plats = vad.startsWith('rad') ? '' : en.closest('[data-dealer]') ? 'dealern: ' : 'handen: ';
        sedda[plats + vad] ??= nu;
      }
    };
    new MutationObserver(notera).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}
export const sedda = (sida: Page): Promise<Readonly<Record<string, number>>> =>
  sida.evaluate(() => (globalThis as unknown as Fonster).sedda);

/** Det som syns just nu, i spelarnas händer och hos dealern: korten och summorna. */
export const syns = (sida: Page): Promise<{ handen: string[]; dealern: string[] }> => sida.evaluate(() => {
  const { document } = globalThis as unknown as Fonster;
  const alla = [...document.querySelectorAll('[data-kort], [data-summa]')].filter((en) => en.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  const text = (en: Del): string => (en.hasAttribute('data-kort') ? en.getAttribute('aria-label') ?? '' : (en.textContent ?? '').trim());
  const hos = (dealern: boolean): string[] => alla.filter((en) => (en.closest('[data-dealer]') !== null) === dealern).map(text).sort();
  return { handen: hos(false), dealern: hos(true) };
});

/** Det som är fel med rutorna i den bredd sidan har, och hur många rutor varje rad har. */
export const matRutorna = (sida: Page): Promise<{ fel: string[]; rader: number[] }> => sida.evaluate(() => {
  const { document } = globalThis as unknown as Fonster;
  const { scrollWidth, clientWidth } = document.documentElement;
  const rutor = [...document.querySelectorAll('[data-ruta]')].filter((en) => en.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    .map((en) => ({ namn: en.getAttribute('data-ruta')!, ...(({ x, y, width, height }) => ({ x, y, width, height }))(en.getBoundingClientRect()) }));
  const fel: string[] = [];
  const nummer = rutor.map(({ namn }) => namn).sort().join('');
  if (nummer !== '0123456') fel.push(`Rutorna som syns är ${nummer}`);
  if (scrollWidth > clientWidth) fel.push(`Sidan är ${scrollWidth} bred i ett fönster på ${clientWidth}`);
  for (const [nr, a] of rutor.entries()) {
    if (Math.min(a.width, a.height) < 43.99) fel.push(`Ruta ${a.namn} är ${a.width} x ${a.height}`);
    if (a.x < 0 || a.x + a.width > clientWidth) fel.push(`Ruta ${a.namn} sticker ut`);
    for (const b of rutor.slice(nr + 1)) {
      const [bredd, hojd] = [Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x), Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)];
      if (bredd > 0.5 && hojd > 0.5) fel.push(`Ruta ${a.namn} och ${b.namn} ligger på varandra`);
    }
  }
  const hojder = Map.groupBy(rutor, ({ y }) => Math.round(y));
  return { fel, rader: [...hojder].sort(([a], [b]) => a - b).map(([, rad]) => rad.length) };
});
