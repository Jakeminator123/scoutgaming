// V3 table manifests with the standard bank's measured placements, the same values as the recovery folder's
// manifests (<återställningsmappen>/2026-11-05/ny-dealer/material/). bord-3d-v2 (2026-11-05, 33-bord-3d-v2/
// manifest.v3.placements.json): bord-3d-v2's coordinates (the former coordinates/tables/bord-3d-v2.json of the
// manual video studio, removed 2026-11-07, in the VIDEO worktree; landings RMS 0,003 px) with T2's marker adjustment and a contact row. The deep wide
// tables J3 (2026-11-06, 41-djupt-brett-bord/djupt-olivbord-J3.png.v3.json and djupt-nordiskt-bord-J3.png.v3.json,
// 43-djupt-bord-tryckt/A-oliv-tryckt.png.v3.json): the printed, olive and Nordic tables share geometry, alpha and
// placement. Its contact row is the rail's lower edge on the felt: everything of the dealer above it stands behind the table.
// Bord A (A-oliv-tryckt.png) is the one standard table; the others stay here as tables outside the standard.
// Bordsstandarden (2026-11-07): the manifests here write seven phone seats, as new manifests do; the measured ones in the
// recovery folder have three (boxes 2–4), which stay valid and give the same seven (J3_PLACEMENT_THREE_SEATS).
import {MEDIA_STANDARD_V3} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';
import {blackjackLayoutSeats} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {TABLE_STANDARD} from '../../../../packages/presentation/contracts/table-standard.mjs';

export const STANDARD_BANK='kevin-paow-c7138759';
const identity=()=>({scale:1,x:0,y:0});
const seats=rows=>rows.map(([x,card,bet])=>({card:{x,y:card},bet:{x,y:bet}}));
const auto=adjust=>({landing:true,cardSize:true,chips:true,...(adjust?{adjust:{chips:{dx:0,dy:-.021123,scale:1}}}:{})});

const T2_SEATS=[[.374026,.533854,.573669],[.415917,.559896,.599711],[.457813,.575521,.615336],[.5,.580729,.620544],
  [.542188,.575521,.615336],[.584083,.559896,.599711],[.625979,.533854,.573669]];
const t2Layout=rows=>({cardWidth:.022852,dealer:{x:.5,y:.466146},seats:seats(rows),autoScale:auto(true)});
// The seven phone seats of a geometry measured with three.
const sevenOnPhone=geometry=>({...geometry,mobile:{...geometry.mobile,seats:blackjackLayoutSeats(geometry,'mobile')}});
export const T2_PLACEMENT=Object.freeze({filmBank:STANDARD_BANK,
  desktop:{table:{width:1,x:0,y:0},dealer:identity()},mobile:{table:{width:3.160494,x:0,y:0},dealer:identity()},
  geometry:{desktop:t2Layout(T2_SEATS),mobile:t2Layout(T2_SEATS)},
  dealerSplit:{y:.381},contactY:.384375,measuredAt:'2026-11-05',method:'uppmätt',
  note:'Robotens landningar (PAOW) mot bordets bild: RMS 0,003 px på dator och 0,001 px i mobil. Markerna flyttas upp som T2:s insatsrutor. Ingen visuell acceptans.'});
export const T2_V2_MANIFEST=Object.freeze({schemaVersion:1,standard:{...MEDIA_STANDARD_V3},kind:'table',assetVersion:'bord-3d-v2-c917dcd3b17b',
  sha256:'c917dcd3b17b708abed9062b43390f70f67a64245a975e4e573c4128c6f4ae1c',size:1076789,contentType:'image/png',width:1920,height:1080,
  binding:{sceneCanvas:{width:1920,height:1080}},provenance:{recipeId:'three-render-table',recipeVersion:1},placements:[T2_PLACEMENT]});

const J3_DESKTOP=[[.352581,.415856,.501815],[.401606,.453686,.539645],[.450632,.476384,.562343],[.5,.483951,.569909],
  [.549368,.476384,.562343],[.598394,.453686,.539645],[.647419,.415856,.501815]];
const J3_MOBILE=[[.460199,.428082,.499449],[.5,.434182,.505549],[.539801,.428082,.499449]];
/** J3 as measured 2026-11-06: three phone seats (boxes 2–4), as the manifests in the recovery folder have them. */
export const J3_PLACEMENT_THREE_SEATS=Object.freeze({filmBank:STANDARD_BANK,
  desktop:{table:{width:.94,x:0,y:.3276},dealer:{scale:1.1,x:0,y:.105256}},mobile:{table:{width:3.35,x:0,y:.21},dealer:identity()},
  geometry:{desktop:{cardWidth:.02,dealer:{x:.5,y:.317498},seats:seats(J3_DESKTOP),autoScale:{...auto(false),adjust:{spread:TABLE_STANDARD.spread}}},
    mobile:{cardWidth:.021559,dealer:{x:.5,y:.299987},seats:seats(J3_MOBILE),autoScale:auto(false)}},
  dealerSplit:{y:TABLE_STANDARD.contactRow},contactY:.197198,measuredAt:'2026-11-06',method:'uppmätt',
  note:'J3: dealern låst vid kontaktraden (rad 183), landningar ur PAOW (Vera = Orbit). Delningen 0,3925 är relingens underkant mot filten. Spridning 1,7 på dator. Ingen visuell acceptans i spelet.'});
export const J3_PLACEMENT=Object.freeze({...J3_PLACEMENT_THREE_SEATS,geometry:sevenOnPhone(J3_PLACEMENT_THREE_SEATS.geometry)});
const J3_SOURCE='e1f8913655734cc854e62887947f63f14d968809cf98a5d306c4904fd52748f0';
const j3Manifest=(assetVersion,sha256,size,recipeId,sourceSha256=J3_SOURCE)=>Object.freeze({schemaVersion:1,standard:{...MEDIA_STANDARD_V3},kind:'table',assetVersion,
  sha256,size,contentType:'image/png',width:2048,height:928,binding:{sceneCanvas:{width:1920,height:1080}},
  provenance:{recipeId,recipeVersion:1,sourceSha256},placements:[J3_PLACEMENT]});
export const OLIVE_J3_MANIFEST=j3Manifest('djupt-olivbord-j3-k2-6501728786a6','6501728786a68b1e1ab0b968edac3abcec7acea81f4be8452cf735aa8e340406',2098848,'djup-bord-k16');
export const NORDIC_J3_MANIFEST=j3Manifest('djupt-nordiskt-bord-j3-k2-89f65828e76e','89f65828e76e46ba082b31d85394ec5e893598d0c4d40d60ca249f1032a65abf',1699464,'djup-bord-k16-nordisk-ek');
/** Bord A K1 (2026-11-07, evening): the printed olive J3 with a whole low rail, no brass end caps and outward legs; same frame and placement. */
export const BORD_A_K1_MANIFEST=j3Manifest('bord-a-K1-9b5cd5453870','9b5cd545387065a3a13559eaf41d90aba30963a805b5bc1b48753b07dd0ac0c8',2061395,'djup-bord-k16-tryck',OLIVE_J3_MANIFEST.sha256);
/** The standard bank's one standard table (Jakob 2026-11-07): bord A (K1), the printed olive J3, without a chip tray. */
export const STANDARD_J3_MANIFEST=BORD_A_K1_MANIFEST;

/** The uploaded table graphic (project.layerAssets) with a manifest's exact bytes. */
export function tableAssetFor(manifest,id,label='Bordsgrafik'){
  const extension={'image/png':'png','image/webp':'webp'}[manifest.contentType];
  return {schemaVersion:1,id,role:'table',label,sha256:manifest.sha256,size:manifest.size,contentType:manifest.contentType,
    pathname:`croupier/media/tables/${id}/${manifest.sha256}.${extension}`,width:manifest.width,height:manifest.height,game:'blackjack'};
}
