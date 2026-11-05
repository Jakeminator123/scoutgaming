// Genereringens förval i studion: valt lager, valt block i tidslinjen och vald rad i "Var korten
// landar" → GenerationPanel-props (recept, referenser, fack, plats, bord, dealer, vy, variant).
// Ren och webbläsarsäker, så att provet kan läsa samma regler som studion.
//
//   bakgrund → background-image (stilbild = nuvarande bakgrund), eller background-loop (bilden själv)
//   bord     → table-image med bordets id och vyn (kortmålen ritas ur bordets platser)
//   stol     → chair-image med stolens bild som stolsreferens
//   dealer   → dealerklipp (video till video eller bild till video). Facket kommer från valt block,
//              platsen från vald rad: ett givblock för en spelarplats byts mot samma giv till vald plats.
//              Nyckelbilderna väljs efter poskedjan (VILA = reference, REDO = redoReference).
import { seatSlot, slotById } from '../lib/clipmap/slots.mjs';
import { dealerKeyframes, keyframeReferences, variantPoses } from '../lib/runway/recipes.mjs';
import { seatPositionName } from './geometry.mjs';

const DEALER_RECIPES = Object.freeze({ v2v: 'dealer-clip-v2v', i2v: 'dealer-clip-i2v' });
const DEFAULT_SLOT = Object.freeze({ 'dealer-clip-v2v': 'block', 'dealer-clip-i2v': 'idle.ready/' });
const VIEW = Object.freeze({ desktop: 'dator', mobile: 'mobil' });
const POSE_FIELD = Object.freeze({ VILA: 'reference', REDO: 'redoReference' });

/** Plats (rad i "Var korten landar", 0-baserad) → dealerns position "1"–"7" för vyn. */
export function seatTarget(seat, seatCount) {
  if (!Number.isInteger(seat) || seat < 0 || !Number.isInteger(seatCount) || seat >= seatCount) return null;
  return seatPositionName(seat, seatCount);
}

/** Facket och platsen för ett dealerklipp ur valt block och vald plats. */
export function dealerSlotFor({ block = null, seat = null, seatCount = 0 } = {}) {
  const target = seatTarget(seat, seatCount);
  const blockSlot = block?.slot && slotById(block.slot) ? block.slot : null;
  const kind = blockSlot ? slotById(blockSlot).kind : null;
  const playerDeal = blockSlot ? Number.isInteger(slotById(blockSlot).seat) : false;
  if (blockSlot && playerDeal && target) return { slot: seatSlot(Number(target)), target, source: 'block-and-seat' };
  if (blockSlot) return { slot: blockSlot, target: kind === 'deal' || kind === 'reveal' ? String(slotById(blockSlot).seat) : null, source: 'block' };
  if (target) return { slot: seatSlot(Number(target)), target, source: 'seat' };
  return { slot: null, target: null, source: null };
}

/**
 * Hela förvalet. `block` är tidslinjens valda item ({ slot, variant, label }), `seat` vald rad.
 * Returnerar { kind, title, detail, recipeId, props, keyframes, notes }, där props går direkt till panelen.
 */
export function dockContext({ selection, layout = 'desktop', background = null, table = null, chair = null, dealer = null, block = null, seat = null, bgMode = 'image', dealerMethod = 'v2v' }) {
  const view = VIEW[layout] ?? layout, notes = [];
  if (selection === 'background') {
    const image = background?.renderer === 'image' && background.media?.path ? background.media.path : null;
    const loop = bgMode === 'loop';
    if (!background) notes.push({ tone: 'warn', text: 'Ingen bakgrund är vald; receptet startar tomt.' });
    else if (!image) notes.push({ tone: 'warn', text: '3D-rummet har ingen bild att utgå från; välj en bild själv.' });
    return {
      kind: 'background', title: background?.label ?? background?.id ?? 'Ny bakgrund', detail: `${loop ? 'Bakgrundsloop ur bilden' : 'Bakgrund 1920×1080'}${image ? ` · ${image}` : ''}`,
      recipeId: loop ? 'background-loop' : 'background-image', keyframes: null, notes,
      props: { recipeId: loop ? 'background-loop' : 'background-image', references: image ? (loop ? { image: [image] } : { style: [image] }) : {} },
    };
  }
  if (selection === 'table') {
    if (!table) notes.push({ tone: 'warn', text: 'Inget bord är valt; välj en layoutbild eller en bordsfil i receptet.' });
    return {
      kind: 'table', title: table?.label ?? table?.id ?? 'Nytt bord', detail: table ? `${table.id} · ${view} · ${table.layouts?.[layout]?.anchors?.seats?.length ?? 0} kortmål + dealerns kort` : view,
      recipeId: 'table-image', keyframes: null, notes,
      props: { recipeId: 'table-image', ...(table ? { tableId: table.id } : {}), view: layout, references: {} },
    };
  }
  if (selection === 'chair') {
    const image = chair?.media?.path ?? null;
    if (!image) notes.push({ tone: 'warn', text: 'Ingen stol är vald; receptet kräver en stolsreferens.' });
    return {
      kind: 'chair', title: chair?.label ?? chair?.id ?? 'Ny stol', detail: image ? `Stolsreferens · ${image}` : 'Stolsreferens saknas',
      recipeId: 'chair-image', keyframes: null, notes, props: { recipeId: 'chair-image', references: image ? { chair: [image] } : {} },
    };
  }
  // Dealer.
  const recipeId = DEALER_RECIPES[dealerMethod] ?? DEALER_RECIPES.v2v;
  const seatCount = table?.layouts?.[layout]?.anchors?.seats?.length ?? 0;
  const chosen = dealerSlotFor({ block, seat, seatCount });
  const slot = chosen.slot ?? DEFAULT_SLOT[recipeId];
  const wanted = block?.variant && block.variant !== null ? block.variant : 'base';
  const variant = slot !== 'block' && variantPoses(slot, wanted) ? wanted : 'base';
  const keyframes = dealer ? dealerKeyframes(dealer, slot, variant) : null;
  if (!dealer) notes.push({ tone: 'warn', text: 'Ingen dealer är vald; nyckelbilder och Använd kräver en dealerfil.' });
  for (const pose of keyframes?.missing ?? []) {
    notes.push({ tone: 'warn', text: `${pose}-bild saknas: coordinates/dealers/${dealer.id}.json har ingen ${POSE_FIELD[pose]}. ${keyframes.poses.start === pose ? 'Första' : 'Sista'} bildrutan (${pose}) blir tom; välj en bild själv eller skapa ${pose}-referensen först.` });
  }
  if (chosen.source === 'block-and-seat') notes.push({ tone: 'info', text: `Blockets giv flyttad till vald plats (position ${chosen.target}).` });
  if (slot === 'block') notes.push({ tone: 'info', text: 'Inget fack valt: hela blocket genereras och delas upp efteråt. Välj ett block i tidslinjen för att generera ett fack.' });
  const slotRow = slot === 'block' ? null : slotById(slot);
  const poses = slot === 'block' ? null : variantPoses(slot, variant);
  return {
    kind: 'dealer', title: dealer?.label ?? dealer?.id ?? 'Dealerklipp',
    detail: `${slotRow ? slotRow.label : 'Helt block'}${slotRow?.variants.length ? ` · ${variant === 'base' ? 'bas' : `-${variant}`}` : ''}${poses ? ` · ${poses.start}→${poses.end}` : ''}${chosen.source ? ` · från ${chosen.source === 'seat' ? 'vald plats' : chosen.source === 'block' ? 'tidslinjen' : 'tidslinjen och vald plats'}` : ''}`,
    recipeId, keyframes, notes, slot, variant,
    props: {
      recipeId, slot, ...(chosen.target ? { target: chosen.target } : {}), ...(dealer ? { dealerId: dealer.id } : {}), ...(table ? { tableId: table.id } : {}),
      view: layout, variant, references: keyframes ? keyframeReferences(recipeId, keyframes) : {},
      ...(dealer ? { poseImages: { VILA: dealer.reference?.path ?? null, REDO: dealer.redoReference?.path ?? null } } : {}),
    },
  };
}
