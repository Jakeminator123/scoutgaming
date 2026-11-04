// Styles and brief for "Skapa stol med AI": the mock-up's colours
// (filmed-chair-template.mjs) and the words the brief uses, one per preset in
// ai-image-contract.mjs. Pure data and text; nothing here calls a provider.
import {AI_IMAGE_PRESETS} from './ai-image-contract.mjs';

export const AI_CHAIR_STYLES = Object.freeze({
  'dark-luxury':Object.freeze({look:{frame:'#3a1e14',upholstery:['#2a2a30','#0d0d10'],highlight:'#b89a5a'},
    text:'Dark luxury: a high-back chair in black tufted leather with deep diamond stitching and soft specular highlights, a polished rosewood frame and a thin brushed-gold edge.'}),
  neon:Object.freeze({look:{frame:'#09090d',upholstery:['#1a1426','#07060c'],highlight:'#ff3df2'},
    text:'Aggressive neon: a glossy black high-back chair with a thin magenta light line along its outer edge, the glow reflected softly on the black leather.'}),
  casino:Object.freeze({look:{frame:'#3b1b0e',upholstery:['#5a1a1e','#1e0708'],highlight:'#d1aa55'},
    text:'Classic casino: a deep red velvet high-back chair with a polished mahogany frame and brass nail-head trim.'}),
  'dark-studio':Object.freeze({look:{frame:'#1d1f23',upholstery:['#40454d','#16181c'],highlight:'#a5aab2'},
    text:'A modern charcoal high-back chair in matte woven fabric with a slim black frame; calm studio light.'}),
  'warm-lounge':Object.freeze({look:{frame:'#3a2010',upholstery:['#6e2a33','#2a0d12'],highlight:'#d9a861'},
    text:'A burgundy velvet high-back lounge chair with a walnut frame and warm amber light falloff.'}),
  'light-studio':Object.freeze({look:{frame:'#b08a5f',upholstery:['#d8dde3','#9aa4af'],highlight:'#ffffff'},
    text:'A light grey fabric high-back chair with a pale oak frame, clean and bright under diffuse daylight.'}),
  free:Object.freeze({look:null,text:null}),
});

export function aiChairStyle(preset) {
  if (!AI_IMAGE_PRESETS.some(row=>row.id===preset)||!Object.hasOwn(AI_CHAIR_STYLES,preset)) throw Error('invalid_chair_style');
  return AI_CHAIR_STYLES[preset];
}

/** The brief for one chair proposal; the template and request decide every fixed number. */
export function aiChairBrief({preset,staff,inspiration,template,size,sceneTemplate,variation,forbidden}) {
  const style=aiChairStyle(preset);
  return ['MODE: the backrest of a premium high-back chair standing directly behind a filmed live dealer, seen straight from the front by the dealer camera at the dealer\'s eye height. The filmed dealer is composited in front of it and covers its middle; the table graphic covers everything below the table edge. Only the backrest\'s top and sides show around the dealer\'s head and shoulders.',
    `FRAME: the FIRST attached image is a rendered mock-up at ${size.width}x${size.height}: black is outside the chair and is cut away by the server along the chair\'s silhouette. Inside it: a frame band around a padded backrest, lit from the front and above.`,
    'EDIT the mock-up into a photorealistic chair backrest: keep its silhouette, size, frontal perspective and level camera exactly; replace the flat colours with real materials (upholstery with stitching or tufting, wood or metal frame), soft contact shadows and ambient occlusion inside the silhouette. Keep the middle calm and even, without buttons or ornaments, because the dealer stands in front of it.',
    `LOOK: ${style.text??'follow the staff description and the reference photo; choose rich, premium materials.'}`,
    'REFERENCE PRIORITY: the first image alone defines outline, camera and size. Any last reference photo supplies colours, textures and material finish only, never its outline, perspective, crop or furniture.',
    `FORBIDDEN: ${forbidden}; armrests, headrests or wings outside the silhouette, a seat seen from above, legs, wheels, tables, cushions or objects on the chair, any room or background inside the silhouette.`,
    staff,inspiration,
    `PLACEMENT: dealer ${template.dealerId}, filmed profile ${template.profileId}, placed for ${sceneTemplate?`scene template ${sceneTemplate.id}`:'the default composition'}.`,variation].filter(Boolean).join('\n');
}
