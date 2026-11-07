import {stageGeometry,backgroundRect,tableRect,detailPasses,railLine} from '../compositor/geometry.js';
import {defaultCompositionSettings,sceneForComposition} from '../contracts/composition-settings.mjs';

// One still of an environment for a computer screen (1920 x 1080): the same reference plane and draw
// order as the compositor (compositor.js render) and Admin's scene preview (CompositionPreview). The
// background is cover-fitted with its saved transform, the table uses its saved placement and the dealer's
// 16:9 actor plane sits on the stage. Rects are pixels [x, y, width, height] and may reach outside the frame.
// Pure: used by the server export of a miljöbild (sharp) and by Admin's scene cards (CSS percentages).
export const SCENE_STILL_SIZE = Object.freeze({width:1920,height:1080});
const DEALER_ASPECT = 16/9;
const size = value => value && Number.isFinite(value.width) && Number.isFinite(value.height) && value.width > 0 && value.height > 0;

/** Layers in draw order for `composition` (a lane's saved composition, or the defaults) on a computer screen.
 * `background` and `table` are the chosen images' sizes ({width, height}) or null; `dealer` adds the actor plane.
 * `details` maps a detail kind of the composition (composition.details) to its image's size; a kind without one is left out.
 * `tableId` is the table graphic in view: its row's contour (the rail) is where a detail behind the dealer is cut, as in the game.
 * `backgroundPan` (the background's enabled experience.pan, activeBackgroundPan) zooms the background like the
 * game at rest: a still never looks aside, so its look is always the centre. */
export function desktopSceneStill({composition, background = null, table = null, dealer = false, details = {}, tableId = null, backgroundPan = null} = {}) {
  const scene = sceneForComposition(composition ?? defaultCompositionSettings(), 'desktop', {}, {}, {tableId: tableId ?? undefined});
  const geometry = stageGeometry(scene), {dims, s, y} = geometry;
  const layers = [];
  const view = backgroundPan?.enabled ? {pan:backgroundPan, lookX:0, lookY:0} : null;
  if (size(background)) layers.push({role:'background', rect:backgroundRect(scene, background, dims, view)});
  const tableLayer = size(table) ? {role:'table', rect:tableRect(scene, table, geometry)} : null;
  const dealerLayer = dealer ? {role:'dealer', rect:[(dims[0]-1920*s*DEALER_ASPECT)/2+scene.stage.desktop.x*dims[0], y, 1920*s*DEALER_ASPECT, 1920*s]} : null;
  // tableFront draws the dealer first; otherwise the dealer's hands pass over the table. A saved dealerSplit
  // splits her at the contact row like the compositor: `rows` is the band of her actor plane (fractions of its
  // height from the top) in that layer, the body above it behind the table and the hands below it in front.
  // Details (the shoe) stand on the dealer plane after the table, as in the compositor; one behind the dealer (detailPasses)
  // is whole before her and again below the rail after the table: `rail`, the table's contour across it (railLine, still px)
  // or, without one, her straight contact row.
  const split = dealerLayer && tableLayer && !scene.tableFront && scene.layerMode === 'split';
  const plane = [geometry.x, y, 1080*s, 1920*s], passes = detailPasses(scene);
  const detailLayer = row => { const image = details?.[row.kind];
    return size(image) ? {role:'detail', kind:row.kind, rect:[plane[0]+row.x*plane[2], y+row.y*plane[3], row.width*plane[2], row.width*plane[2]*image.height/image.width]} : null; };
  const behind = passes.beforeDealer.map(detailLayer);
  const onTable = passes.afterTable.map(({row, below}) => { const layer = detailLayer(row);
    return layer && below ? {...layer, rail:railLine(scene, tableLayer?.rect ?? null, plane, layer.rect)} : layer; });
  const order = scene.tableFront ? [dealerLayer, tableLayer, ...onTable]
    : split ? [...behind, {...dealerLayer, rows:[0, scene.splitY]}, tableLayer, ...onTable, {...dealerLayer, rows:[scene.splitY, 1]}]
      : [...behind, tableLayer, ...onTable, dealerLayer];
  for (const layer of order) if (layer) layers.push(layer);
  return {width:dims[0], height:dims[1], layers};
}

/** The same rect as percentages of the frame, for CSS absolute positioning. */
export function stillRectPercent([x, y, width, height], frame = SCENE_STILL_SIZE) {
  return {left:x/frame.width*100, top:y/frame.height*100, width:width/frame.width*100, height:height/frame.height*100};
}
