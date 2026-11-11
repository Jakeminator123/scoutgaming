// Scenstandarden (Jakob 7 Nov 2026: "scenen ska bli bättre i 2.5D"): one place for how a scene is framed, where its
// empty wall stands, how the pan moves its layers and whether the dealer casts a contact shadow. No imports: the game,
// Admin, the video studio and /snabb all read it. The table, its seats, rail, contour and the details' places are
// Bordsstandarden (TABLE_STANDARD in table-standard.mjs), not repeated here.
//
// - frame: the scene with headroom. A standard background is 1920 × 1440 (4:3). Its lower 1920 × 1080 is the 16:9 band
//   the table, dealer, details and cards stand in, exactly where they stood before (anchored at the bottom). A taller
//   window shows more room above the dealer instead of black bands; a wider one is letterboxed as before. A 16:9
//   background has no headroom and works exactly as before; any other shape than 4:3 or 16:9 keeps its old centring.
//   compositor/geometry.js (served alone beside the compositor, so without imports) repeats the 4:3 and tests hold it equal.
//   A background wider than 16:9 (a panorama, 3840 × 1080 or wider) is cut centred at the band's height and panned
//   across its whole extra width (geometry.js panoramaExcess). Admin takes any picture at least the band's size
//   (backgroundFitsBand); a smaller one is scaled up and blurred, so it is marked and cannot be chosen.
// - wall: the empty wall behind the dealer's head and shoulders, above the table's back edge, in px of the band
//   [x0, y0, x1, y1]. Nothing busy may stand there (hair and clothes need contrast). wallInFrame() gives it in frame px.
// - booth: the booth is painted into the background picture, not a layer of its own. The parallax lies between the
//   background (with the booth) and the table plane (table, dealer, details, cards). No booth role in a composition.
// - depth: how far each layer follows the background when the scene is panned (1 = as far as the background). The booth's
//   0.8 is where it should stand in the picture's own depth; it has no layer to move. Stored per pan as pan.depth (v56).
// - pan: the pan a background profile starts with (background-pan.mjs BACKGROUND_PAN_DEFAULTS), depth included.
// - contactShadow: a soft shadow on the table where the dealer meets the rail, following the table's contour
//   (compositor.js). from/to: the dealer plane's width it spans (fractions of the 1080-wide plane); offset/thickness/blur:
//   fractions of the plane's height below the rail; opacity of its darkest part. enabled false turns it off everywhere.
//   Off by default (the lead's decision, 7 Nov 2026): turning it on changes every published scene at the next deploy, so it
//   stays off until someone has looked at it in the game.
// - backdrop: Bakgrundens djup (Jakob 11 Nov 2026: "förstora bilden mycket samtidigt som man blurrar bakgrunden", "vinkla
//   upp bakgrunden så att varken taket eller ljusen syns"). A still background is drawn enlarged by `zoom` about a point
//   of the picture itself (anchorX, anchorY: fractions of its width and height), softened by `blur` and darkened by `dim`
//   (the share of a near-black tone laid over it), so the dealer and the table stand sharp in front of a room with depth.
//   The lead chose zoom 1.3 about the middle of the row three quarters down (11 Nov 2026, against the game's Takvåningen,
//   Kasinohallen, Skogen and Vegas on a computer and a phone; Jakob: "kanske bara en liten del av ljusen"): 1.5 about the
//   bottom edge left Vegas and Skogen almost only floor and took Takvåningen's view of the city. Of the 1920 × 1440 frame
//   the middle 10/13 of the width shows (x 222–1698), and its height from 17 % (a 4:3 window, all the headroom) or 37 %
//   (16:9) down to 94 %: most of the ceiling is outside, a window taller than 16:9 keeps a little of its lamps, and the
//   lowest 6 % of the floor goes below the scene. blur is a Gaussian sigma
//   in px of the enlarged picture as the computer scene draws it (6 px across a 1920 px wide scene; a phone draws the
//   same picture softened alike). sweep: the share of the width the zoom adds on each side that a pan may look into (1:
//   all of it; the table plane moves as before). Nothing else moves: only the background's rect and pixels read these
//   (compositor/geometry.js backdropRect, runtime/background-backdrop.mjs). The standard holds the values; a user of the
//   compositor asks for the backdrop (the shared table does, shared-room-app.mjs). Admin's previews, its placement
//   tools and the video studio draw backgrounds as before.
const freeze = Object.freeze;
export const SCENE_STANDARD = freeze({
  frame: freeze({ width: 1920, height: 1440, band: freeze({ width: 1920, height: 1080, anchor: 'bottom' }) }),
  wall: freeze([760, 60, 1160, 415]),
  booth: freeze({ layer: 'background', depth: .8 }),
  depth: freeze({ background: 1, booth: .8, table: .6, dealer: .6, details: .6, cards: .6 }),
  pan: freeze({ enabled: true, rangeDesktop: .09, rangeMobile: .72, recenterMs: 6000, zoom: 1.2, depth: .6 }),
  contactShadow: freeze({ enabled: false, opacity: .32, from: .26, to: .74, offset: .002, thickness: .024, blur: .012 }),
  backdrop: freeze({ zoom: 1.3, anchorX: .5, anchorY: .75, blur: 6, dim: .1, sweep: 1 }),
  table: 'TABLE_STANDARD (table-standard.mjs)',
});
/** Frame px above the band: 360 for the standard frame. */
export const SCENE_HEADROOM = SCENE_STANDARD.frame.height - SCENE_STANDARD.frame.band.height;
/** The empty wall in px of the 1920 × 1440 frame. */
export function wallInFrame() {
  const [x0, y0, x1, y1] = SCENE_STANDARD.wall;
  return [x0, y0 + SCENE_HEADROOM, x1, y1 + SCENE_HEADROOM];
}
/** True for a background picture at least the band's size (1920 × 1080) both ways: a 16:9 picture, the 4:3 frame or a wider panorama. */
export function backgroundFitsBand(asset) {
  const { width, height } = SCENE_STANDARD.frame.band;
  return Number.isFinite(asset?.width) && Number.isFinite(asset?.height) && asset.width >= width && asset.height >= height;
}
/** The contact shadow's parameters, or null when the standard has it off. */
export function contactShadowStandard() {
  return SCENE_STANDARD.contactShadow.enabled ? SCENE_STANDARD.contactShadow : null;
}
