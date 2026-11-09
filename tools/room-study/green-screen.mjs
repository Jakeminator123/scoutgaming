import * as T from './vendor/three.module.js';

// Local rendering adaptation of the repository's compositor key: green
// dominance, dark-cloth protection, soft matte and spill suppression.
// Original video bytes are neither transcoded nor changed.
export function addGreenScreen(material) {
  const enabled={value:0},propMask={value:0},pixel={value:new T.Vector2(1/1080,1/1920)};
  const cardRect={value:new T.Vector4(0,0,0,0)},cardCut={value:0};
  const previous=material.onBeforeCompile;
  material.onBeforeCompile=shader=>{
    previous(shader);
    Object.assign(shader.uniforms,{studyGreen:enabled,studyProp:propMask,studyPixel:pixel,studyCardRect:cardRect,studyCardCut:cardCut});
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_pars_fragment>',`
      #include <map_pars_fragment>
      uniform float studyGreen, studyProp;
      uniform vec2 studyPixel;
      uniform vec4 studyCardRect;
      uniform float studyCardCut;
      float studyMatte(vec2 p) {
        vec3 c=texture2D(map,p).rgb;
        // Protect the dark vest above the table. Below it, dark green table
        // shading must become transparent instead of leaving triangular scraps.
        float darkProtection=mix(1.,smoothstep(.18,.32,c.g),smoothstep(.48,.52,p.y));
        float green=smoothstep(.23,.38,(c.g-max(c.r,c.b))/max(c.g,.001))*darkProtection;
        return clamp((1.-green-.04)/.92,0.,1.);
      }
    `);
    const sample='vec4 sampledDiffuseColor = texture2D( map, vMapUv );';
    const mapChunk=T.ShaderChunk.map_fragment.replace(sample,`${sample}
      #ifdef DECODE_VIDEO_TEXTURE
      if(studyGreen>.5) {
        vec2 d=studyPixel*1.5;
        float a=.4*studyMatte(vMapUv)+.15*(studyMatte(vMapUv+vec2(d.x,0.))+studyMatte(vMapUv-vec2(d.x,0.))+studyMatte(vMapUv+vec2(0.,d.y))+studyMatte(vMapUv-vec2(0.,d.y)));
        float edge=1.-smoothstep(.75,1.,a);
        sampledDiffuseColor.g=min(sampledDiffuseColor.g,mix(max(sampledDiffuseColor.r,sampledDiffuseColor.b)+.02,(sampledDiffuseColor.r+sampledDiffuseColor.b)*.5,edge));
        // The selected idle has an immobile black card-shoe insert outside the
        // hands. Mask only its measured source rectangle in this comparison.
        vec2 source=vec2(vMapUv.x,1.-vMapUv.y);
        if(studyProp>.5&&source.x>.744&&source.x<.875&&source.y>.407&&source.y<.467)a=0.;
        // Enabled only after visually checked hand clearance in the selected
        // Arga clip. This removes its settled prop card, never the moving hand.
        if(studyCardCut>.5&&source.x>studyCardRect.x&&source.y>studyCardRect.y&&source.x<studyCardRect.z&&source.y<studyCardRect.w){
          vec3 raw=texture2D(map,vMapUv).rgb;
          float hi=max(raw.r,max(raw.g,raw.b)),lo=min(raw.r,min(raw.g,raw.b));
          // Neutral paper / dark card only; retain adjoining skin-colored fingers.
          float paper=smoothstep(.48,.62,lo)*(1.-smoothstep(.14,.24,hi-lo));
          float dark=1.-smoothstep(.30,.46,hi);
          a*=1.-(studyCardCut>2.5?1.:studyCardCut>1.5?dark:paper);
        }
        sampledDiffuseColor.a*=a;
      }
      #endif
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',mapChunk);
  };
  material.customProgramCacheKey=()=> 'room-study-green-key-and-shade-v1';
  material.needsUpdate=true;
  return {set(active,width=1080,height=1920,maskProp=false){enabled.value=active?1:0;propMask.value=maskProp?1:0;pixel.value.set(1/width,1/height);},cardMask(mask){cardCut.value=mask?(mask.allColors?3:mask.dark?2:1):0;if(mask)cardRect.value.fromArray(mask.rect);}};
}
