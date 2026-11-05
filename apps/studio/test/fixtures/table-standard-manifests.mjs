// V3 table manifests with the PAOW bank's measured placements (2026-11-05), the same values as the
// recovery folder's examples (<återställningsmappen>/2026-11-05/ny-dealer/material/33-bord-3d-v2/
// manifest.v3.placements.json and olive-blackjack-v1.manifest.v3.placements.json). Sources: bord-3d-v2's
// coordinates (apps/video-studio/coordinates/tables/bord-3d-v2.json in the VIDEO worktree; landings
// RMS 0,003 px) with T2's marker adjustment, and robot/placering-v3.json (variant olive-blackjack, Vera's values).
import {MEDIA_STANDARD_V3} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';

export const PAOW_BANK='kevin-paow-c7138759';
const identity=()=>({scale:1,x:0,y:0});
const seats=rows=>rows.map(([x,card,bet])=>({card:{x,y:card},bet:{x,y:bet}}));
const auto=adjust=>({landing:true,cardSize:true,chips:true,...(adjust?{adjust:{chips:{dx:0,dy:-.021123,scale:1}}}:{})});

const T2_SEATS=[[.374026,.533854,.573669],[.415917,.559896,.599711],[.457813,.575521,.615336],[.5,.580729,.620544],
  [.542188,.575521,.615336],[.584083,.559896,.599711],[.625979,.533854,.573669]];
const t2Layout=rows=>({cardWidth:.022852,dealer:{x:.5,y:.466146},seats:seats(rows),autoScale:auto(true)});
export const T2_PLACEMENT=Object.freeze({filmBank:PAOW_BANK,
  desktop:{table:{width:1,x:0,y:0},dealer:identity()},mobile:{table:{width:3.160494,x:0,y:0},dealer:identity()},
  geometry:{desktop:t2Layout(T2_SEATS),mobile:t2Layout(T2_SEATS.slice(2,5))},
  dealerSplit:{y:.381},contactY:.384375,measuredAt:'2026-11-05',method:'uppmätt',
  note:'Robotens landningar (PAOW) mot bordets bild: RMS 0,003 px på dator och 0,001 px i mobil. Markerna flyttas upp som T2:s insatsrutor. Ingen visuell acceptans.'});
export const T2_V2_MANIFEST=Object.freeze({schemaVersion:1,standard:{...MEDIA_STANDARD_V3},kind:'table',assetVersion:'bord-3d-v2-c917dcd3b17b',
  sha256:'c917dcd3b17b708abed9062b43390f70f67a64245a975e4e573c4128c6f4ae1c',size:1076789,contentType:'image/png',width:1920,height:1080,
  binding:{sceneCanvas:{width:1920,height:1080}},provenance:{recipeId:'three-render-table',recipeVersion:1},placements:[T2_PLACEMENT]});

const OLIVE_DESKTOP=[[.400806,.417938,.489911],[.433794,.448696,.520669],[.466781,.467151,.539124],[.5,.473302,.545276],
  [.533219,.467151,.539124],[.566206,.448696,.520669],[.599194,.417938,.489911]];
const OLIVE_MOBILE=[[.460199,.517266,.603501],[.5,.524636,.610872],[.539801,.517266,.603501]];
export const OLIVE_PLACEMENT=Object.freeze({filmBank:PAOW_BANK,
  desktop:{table:{width:1.27,x:0,y:.18},dealer:identity()},mobile:{table:{width:3.35,x:0,y:.21},dealer:identity()},
  geometry:{desktop:{cardWidth:.02,dealer:{x:.5,y:.337968},seats:seats(OLIVE_DESKTOP),autoScale:auto(false)},
    mobile:{cardWidth:.021559,dealer:{x:.5,y:.362484},seats:seats(OLIVE_MOBILE),autoScale:auto(false)}},
  measuredAt:'2026-11-05',method:'uppmätt',
  note:'Veras värden; robotens landningar ger samma rad. Stäng inte av autoScale: cardWidth är kontraktets minsta. Ingen visuell acceptans.'});
export const OLIVE_MANIFEST=Object.freeze({schemaVersion:1,standard:{...MEDIA_STANDARD_V3},kind:'table',assetVersion:'olive-blackjack-v1-4dca31a10e29',
  sha256:'4dca31a10e2940648c51571cfa11c4cc0633b25056cc120c5b6390ab28f33f33',size:229550,contentType:'image/webp',width:2048,height:768,
  binding:{sceneCanvas:{width:1920,height:1080}},placements:[OLIVE_PLACEMENT]});

/** The uploaded table graphic (project.layerAssets) with a manifest's exact bytes. */
export function tableAssetFor(manifest,id,label='Bordsgrafik'){
  const extension={'image/png':'png','image/webp':'webp'}[manifest.contentType];
  return {schemaVersion:1,id,role:'table',label,sha256:manifest.sha256,size:manifest.size,contentType:manifest.contentType,
    pathname:`croupier/media/tables/${id}/${manifest.sha256}.${extension}`,width:manifest.width,height:manifest.height,game:'blackjack'};
}
