// Figurens material. Rummets lampor lyser på dem som på allt annat, och det jämna studioljuset ur sken.ts får här en egen form: en stor mjuk
// lampa framifrån vänster, kantljus bakifrån och skuggorna ur ljusbadet. Annars hade det jämna ljuset plattat till skulpturen. Sömmar, hårets
// slingor, naglar och blicken graveras per bildpunkt, så att de är skarpa på nära håll utan att kosta trianglar.
import { Color, MeshPhysicalMaterial, MeshStandardMaterial, Vector2, Vector3, type IUniform } from 'three';
import { LIME } from '../../rum/tal.ts';
import type { Skenets } from '../sken.ts';
import type { Niva } from '../../typer.ts';
import type { Slag } from './bit.ts';
import { SLINGOR } from './har.ts';
import { HUVUDMITT, OGA } from './huvud.ts';
import { LAMPOR } from './ljusbad.ts';
import { ARMSKALA, ARMSTART } from './arm.ts';
import { VILOARM } from './benen.ts';
import { ARMHAL } from './kavaj.ts';

/** Det som alla material delar. `uBlick` är vart ögonen ser, i huvudets egna riktningar, `uRak` hur mycket vecken i vänster och höger
 * armbåge öppnar sig, 0 som i vila och 1 släta, och `uBryn` hur lyfta brynens inre ändar är: 0 i vila och 1 när huvudet är böjt. */
export type Delat = { readonly uAccent: IUniform<Color>; readonly uBlick: IUniform<Vector3>; readonly uGlodstyrka: IUniform<number>; readonly uRak: IUniform<Vector2>; readonly uBryn: IUniform<number> };
export const nyttDelat = (): Delat => ({ uAccent: { value: new Color(LIME) }, uBlick: { value: new Vector3(0, 0, 1) }, uGlodstyrka: { value: 1 }, uRak: { value: new Vector2() }, uBryn: { value: 0 } });

export type Figurmaterial = { readonly material: MeshStandardMaterial; readonly farg: Color; readonly andra: Color };

/** Ytans egenskaper: strävhet och lack för rummets lampor, och för studioljuset hur samlad glansen är, hur stark, och hur mycket kanten tar. */
const YTOR: Record<Slag, { readonly strav: number; readonly lack: number; readonly blank: number; readonly glans: number; readonly kant: number }> = {
  hud: { strav: 0.4, lack: 0.4, blank: 14, glans: 0.15, kant: 1 },
  tyg: { strav: 0.85, lack: 0, blank: 5, glans: 0.02, kant: 0.6 },
  har: { strav: 0.42, lack: 0.2, blank: 40, glans: 0.1, kant: 1.15 },
  oga: { strav: 0.14, lack: 1, blank: 150, glans: 1.1, kant: 0.2 },
};

const vek = (x: number, y: number, z: number): string => `vec3(${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)})`;
const vektor = ({ x, y, z }: Vector3): string => vek(x, y, z);
const tal = (x: number): string => x.toFixed(4);

const HORN = `
attribute vec4 linjer;attribute vec2 ton;attribute vec4 ljus;
varying vec4 vLinjer;varying vec2 vTon;centroid varying vec4 vLjus;varying vec3 vVila;`;

/** Brynen: en huggen båge som smalnar utåt. `brynet` är avståndet till dess kant i millimeter. */
const BRYNEN = `
  hp=(vVila-${vektor(HUVUDMITT)})*1000.;
  float bx=abs(hp.x),bt=(bx-13.)/42.,bh=29.+3.5*smoothstep(0.,.72,bt)-4.3*smoothstep(.65,1.14,bt)+uBryn*mix(3.4,-2.2,clamp(bt,0.,1.));
  brynet=length(vec2(max(0.,15.6-bx),hp.y-bh))-mix(2.7,-3.,smoothstep(.5,1.5,bt))+4.*smoothstep(.98,1.2,bt);
  float bf=max(.45,fwidth(brynet));
  diffuseColor.rgb*=mix(1.,.24,(1.-smoothstep(-bf,bf,brynet))*step(20.,hp.z));`;

/** Normalen läses inuti triangeln. Annars räknas den utanför de smalaste, vid en fåll eller i konturen, och blir till svarta prickar. */
const NORMALEN = '\ncentroid varying vec3 vNormal;';

/** Ut ur armvecket bakåt, och utåt från kroppen, i ärmens viloläge på vänster sida. */
const UR_VECKET = VILOARM.armbage.clone().multiplyScalar(2).sub(VILOARM.skuldra).sub(VILOARM.handled).normalize();
/** Armvecket är hugget med böjd arm. När armen sträcks fylls det ut, annars blir det ett jack i ärmen. */
const ARMVECKET = {
  normal: `
float fylls=ton.y<-.9?(position.x>0.?uRak.x:uRak.y):0.,franVecket=(linjer.z-${tal(ARMSTART)})/${tal(ARMSKALA)}-1.,runtArmen=ton.y+2.;
vec3 sidan=vec3(sign(position.x),1.,1.);
objectNormal=normalize(mix(objectNormal,sidan*(${vektor(UR_VECKET)}*runtArmen+${vektor(VILOARM.normal)}*linjer.x),fylls*exp(-franVecket*franVecket/.04)*smoothstep(.45,-.05,runtArmen)));`,
  plats: `
transformed+=sidan*${vektor(UR_VECKET)}*min(0.,runtArmen)*.036*fylls*exp(-franVecket*franVecket/.0225);`,
} as const;

/** Hårets riktningar, vridna med huvudet. */
const HARHORN = '\nvarying vec3 vLangs,vBena;';

const PUNKT = `
varying vec4 vLinjer;varying vec2 vTon;centroid varying vec4 vLjus;varying vec3 vVila;
uniform vec3 uAndra,uAccent,uBlick;uniform float uGlodstyrka,uBryn;uniform vec2 uRak;
// En linje med jämn bredd i millimeter, aldrig smalare än en bildpunkt.
float linje(float mm,float halv){float f=fwidth(mm)*.75;return 1.-smoothstep(max(halv,f)-f,max(halv,f)+f,abs(mm));}
// Ljuset som en av rummets lampor bakom figuren ger en yta. Platserna och styrkan är desamma som i rum/grund.ts.
vec3 bakom(vec3 plats,vec3 mot,vec3 farg,vec3 n,vec3 har){
  vec3 t=plats-har;float d=length(t);t/=d;
  return farg*(9.*pow(d,-1.6)*max(0.,dot(n,t))*smoothstep(.913,1.,dot(t,normalize(plats-mot))));
}
// Åt vilket håll ett värde växer längs ytan, per millimeter.
vec3 okning(vec3 n,float v){
  vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),r1=cross(sy,n),r2=cross(n,sx);
  float det=dot(sx,r1);
  vec3 g=abs(det)<1e-14?vec3(0.):(dFdx(v)*r1+dFdy(v)*r2)/det*.001;
  return g/max(1.,length(g)*.5);
}`;

/** Det som graveras i normalen. Det fyller också i \`fara\`, hur djupt nere i en söm eller dal punkten ligger. */
const GRAVYR: Record<Slag, string> = {
  hud: `
    // Nageln: en smal fåra runt om, och en yta som buktar.
    float nag=vTon.y,nb=max(.38,fwidth(nag)),nf=exp(-nag*nag/(nb*nb));
    normal=normalize(normal-okning(normal,nag)*(nag/nb)*nf*.5);
    fara=max(fara,nf*.38);handen=1.-smoothstep(10.,15.,nag);
    // Brynet står en halv millimeter ut från pannan och går ihop med den i spetsen.
    float bu=clamp((1.4-brynet)/3.,0.,1.);
    normal=normalize(normal+okning(normal,brynet)*bu*(1.-bu)*.9*(1.-handen)*(1.-smoothstep(.75,1.,bt)));`,
  tyg: `
    // Två sömmar: den mellan krage och slag ligger i hörnen, och axelsömmen räknas här, för ur hörnen blir den en sicksack.
    float sd=vLinjer.z,som=abs(vVila.x)*1000.-${tal(ARMHAL.ut)}-${tal(ARMHAL.axel)}*pow(clamp((vVila.y*1000.-${tal(ARMHAL.hojd)})/${tal(ARMHAL.upp)},0.,1.),${tal(ARMHAL.kurva)});
    float db=max(1.1,fwidth(sd)),sb=max(1.1,fwidth(som)),df=exp(-sd*sd/(db*db))*vLinjer.w,sf=exp(-som*som/(sb*sb))*vLinjer.w;
    normal=normalize(normal-(okning(normal,sd)*(sd/db)*df+okning(normal,som)*(som/sb)*sf)*.9);
    fara=max(fara,max(df,sf)*.55);
    if(vTon.y<-.9&&sd>${tal(ARMSTART + 40)}){
      // Ärmen nedanför axelsömmen. Längden ligger i sömmens kanal, och var runt armen i de två andra.
      float l=(sd-${tal(ARMSTART)})/${tal(ARMSKALA)},c=vTon.y+2.,s=vLinjer.x,e=.05,rak=vVila.x>0.?uRak.x:uRak.y;
      float dl=(veck(l+.004,c,s,rak)-veck(l-.004,c,s,rak))/.008,dr=(veck(l,c*cos(e)-s*sin(e),s*cos(e)+c*sin(e),rak)-veck(l,c*cos(e)+s*sin(e),s*cos(e)-c*sin(e),rak))/(2.*e);
      normal=normalize(normal-okning(normal,l)*dl-(okning(normal,s)*c-okning(normal,c)*s)*dr);
      fara=max(fara,clamp(-veck(l,c,s,rak)*.22,0.,.5));
      // Skuggan i armvecket är badad med böjd arm. Den släpper när armen sträcks.
      tradar=vec2(atan(s,c)*46.,sd);
      float slapper=min(1.,rak*1.3)*exp(-(l-1.)*(l-1.)/.09)*smoothstep(1.,.25,c);
      badat=mix(badat,max(badat,vec4(.92,.85,.8,.8)),slapper);
    }
    // Slaget och kragen är av siden.
    siden=(1.-vTon.x)*clamp(1.-abs(vTon.y)*3.,0.,1.)*step(-.05,vLinjer.y);
    if(vTon.x>.5){
      // Polon och manschetterna är ribbstickade.
      float u=abs(vVila.x)>.13?0.:atan(vVila.x,vVila.z+1.70)*25.,fu=fwidth(u),syns=1.-smoothstep(.22,.5,fu);
      if(syns>0.)normal=normalize(normal-okning(normal,u)*cos(u*6.2832)*1.1*syns);
      fara=max(fara,(.5-.5*sin(u*6.2832))*.5*syns);
    }
    if(vTon.y>.5){
      // Bröstfickan, bara på dealerns vänstra sida, och insnittet i midjan. Måtten är millimeter.
      vec2 f=(vVila.xy-vec2(.1235,.191))*1000.;f=vec2(f.x+f.y*.09,f.y-f.x*.09);
      vec2 q=abs(f)-vec2(23.,6.5);float fd=length(max(q,0.))+min(max(q.x,q.y),0.);
      float fb=max(.9,fwidth(fd)),ff=exp(-fd*fd/(fb*fb))*step(0.,vVila.x)*step(-1.70,vVila.z);
      float id=abs(vVila.x)*1000.-84.-10.*smoothstep(.02,.16,vVila.y),ib=max(1.1,fwidth(id));
      float jf=exp(-id*id/(ib*ib))*smoothstep(.17,.13,vVila.y)*step(-1.70,vVila.z)*.7;
      normal=normalize(normal-okning(normal,fd)*(fd/fb)*ff*.9-okning(normal,id)*(id/ib)*jf*.8);
      fara=max(fara,max(ff*.6,jf*.45));
      // Veck som drar från knappen, lite olika på sidorna.
      vec2 kn=vec2(abs(vVila.x)*1000.,vVila.y*1000.-55.);float kr=length(kn),ka=atan(kn.y,kn.x+.01)+.05*sign(vVila.x);
      float drar=smoothstep(14.,56.,kr)*(1.-smoothstep(60.,142.,kr))*step(-1.70,vVila.z)*(1.3*asen((ka-.24)/.19)+.9*asen((ka+.30)/.21));
      normal=normalize(normal-okning(normal,drar));
      fara=max(fara,clamp(-drar*.25,0.,.4));
      tradar=vVila.xy*1000.;
    }`,
  har: `
    hp=(vVila-${vektor(HUVUDMITT)})*1000.;
    float bena=dot(hp,${vek(...SLINGOR.bena)})+${tal(SLINGOR.benanPlats)},s=dot(hp,${vek(...SLINGOR.langs)})-min(0.,bena);
    // Håret följer huvudet stelt, så riktningarna tvärs över slingorna och benan kommer färdiga från hörnen.
    vec3 tvars=vLangs-vBena*step(bena,0.),over=vBena;
    tvars-=normal*dot(tvars,normal);over-=normal*dot(over,normal);
    // Längst ut i konturen slätas slingorna ut, annars gnistrar kantljuset i dem.
    float fs=fwidth(s),grovt=1.-smoothstep(3.,8.,fs);
    // Lutningen är medelvärdet över bildpunkten, så att dalarna inte flimrar på håll.
    float bakat=mix(.2,1.,smoothstep(-45.,35.,hp.z)),sf=max(.15,fs*.8);
    float lut=(slinga(s+sf,fs)-slinga(s-sf,fs))/(2.*sf)*vTon.y*grovt*bakat*smoothstep(.02,.4,abs(dot(normal,normalize(vViewPosition))));
    // Benan: en smal dal som tonar ut mot hjässan.
    float bd=exp(-bena*bena/9.)*smoothstep(-40.,20.,hp.z)*vTon.y;
    strand=normalize(cross(normal,tvars)+1e-5);
    normal=normalize(normal-tvars*lut-over*(bena/3.)*bd*.8);
    strand=normalize(strand+normal*sin(s*.43)*.12);
    fara=max(bd*.8,vTon.y*grovt*bakat*(1.-kam(s/15.+.28*sin(s*.071+1.3)))*.6);`,
  oga: '',
};
const TYGETS = `
float asen(float x){return exp(-x*x)-.6*exp(-(x-1.6)*(x-1.6));}
float korn(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);}
float brus(vec2 p){vec2 i=floor(p),f=fract(p);f*=f*(3.-2.*f);return mix(mix(korn(i),korn(i+vec2(1.,0.)),f.x),mix(korn(i+vec2(0.,1.)),korn(i+1.),f.x),f.y);}
// Tygets veck på ärmen i millimeter: hopskjutet på var sida om armvecket, draget från armhålan och staplat ovanför manschetten.
float veck(float l,float c,float s,float rak){
  float r=acos(clamp(-c,-1.,1.)),p=pow(max(0.,.35-c)/1.35,1.2),h;
  h=p*(3.6*asen((.885-l+.05*r*r)/.050)+3.*asen((.745-l+.075*r*r+.02*s)/.055)+1.8*asen((.60-l+.10*r*r-.03*s)/.06));
  h+=p*(3.4*asen((l-1.115+.05*r*r)/.050)+2.6*asen((l-1.245+.07*r*r+.02*s)/.055)+1.3*asen((l-1.39+.09*r*r)/.06));
  h*=1.-.7*rak;
  h+=1.7*smoothstep(.1,.24,l)*(1.-smoothstep(.5,.72,l))*(asen((l-.27-.10*s+.05*c)/.055)+.8*asen((l-.43+.08*s-.06*c)/.06));
  h+=1.5*smoothstep(1.42,1.56,l)*(1.-smoothstep(1.8,1.87,l))*(asen((l-1.57+.05*s-.03*c)/.045)+.8*asen((l-1.71-.04*s+.03*c)/.04));
  return h;
}`;
const HARETS = `
float kam(float u){return 1.-pow(abs(2.*fract(u)-1.),2.2);}
float kast(float n){return fract(sin(n*127.1+3.7)*43758.5);}
// Hårets höjd tvärs över slingorna i millimeter: stora slingor, mindre i dem, och fina strån som försvinner på håll.
float slinga(float s,float f){
  float a=s/15.+.28*sin(s*.071+1.3),b=s/4.7+.3*sin(s*.19);
  return 1.9*(.55+.75*kast(floor(a)))*kam(a)+.13*(.35+kast(floor(b)+7.))*kam(b)*(1.-smoothstep(1.2,3.,f))+.02*sin(s*6.8)*(1.-smoothstep(.2,.5,f));
}`;

/** Studioljuset räknat per bildpunkt, i linjär färg. Lampan har en plats, så ljuset faller av från ansiktet ned mot bordet. */
const studio = (slag: Slag): string => {
  const y = YTOR[slag], { mot } = LAMPOR.nyckel, plats = HUVUDMITT.clone().addScaledVector(mot, 1.05);
  return `
  vec3 sV=normalize(cameraPosition-vVarld),till=${vektor(plats)}-vVarld;
  float langt=length(till),fall=min(1.2,pow(1.05/langt,${slag === 'tyg' ? '2.7' : '1.9'}));
  vec3 lV=till/langt,ytan=diffuseColor.rgb;${slag === 'tyg' ? `
  // Sidenet är en aning ljusare än ullen. Den är vävd av trådar på var ledd med ojämn färg, som försvinner på håll.
  float tf=max(fwidth(tradar.x),fwidth(tradar.y));
  ytan*=mix(.95,1.03,siden);
  ytan*=1.+.09*(brus(tradar*vec2(.95,.13))+brus(tradar*vec2(.13,.95)+40.)-1.)*(1.-smoothstep(.4,1.3,tf))*step(.001,abs(tradar.y));` : ''}
  float motet=clamp(dot(nV,sV),0.,1.),himmel=.5+.5*nV.y,skugga=pow(badat.x,${slag === 'hud' ? '1.1' : '1.6'})*(1.-fara*.6)*(1.-under*.55);
  vec3 form=ytan*mix(vec3(.10,.088,.076),vec3(.27,.30,.35),himmel)*skugga;
  // Studsen från filten lyfter ögonhålorna och undersidan av hakan.
  form+=ytan*vec3(1.,.94,.86)*${slag === 'hud' || slag === 'oga' ? '.17' : '.07'}*clamp(dot(nV,vec3(0.,-.36,.93))*.75+.25,0.,1.)*badat.x;
  float ny=clamp((dot(nV,lV)+.16)/1.16,0.,1.)*badat.y*(1.-fara*.35)*(1.-under*.6)*fall;
  form+=ytan*vec3(1.,.955,.89)*ny*${slag === 'hud' || slag === 'oga' ? '1.3' : '.98'};
  vec3 halv=normalize(lV+sV);
  ${slag === 'har'
    ? `vec3 strW=inverseTransformDirection(strand,viewMatrix);float th=dot(strW,halv);
  form+=vec3(1.,.97,.93)*(pow(sqrt(max(0.,1.-th*th)),70.)*.13*clamp(dot(nV,lV)*1.6+.3,0.,1.)+pow(clamp(dot(nV,halv),0.,1.),14.)*.05)*badat.y*(1.-fara);
  // En svagare lampa rakt framifrån visar slingorna på sidorna, som annars blir två svarta plattor.
  float tf=dot(strW,normalize(sV+vec3(0.,.1,1.)));
  form+=vec3(.84,.92,1.)*pow(sqrt(max(0.,1.-tf*tf)),22.)*.05*clamp(nV.z+.45,0.,1.)*badat.x*(1.-fara);`
    : `float gl=clamp(dot(nV,halv),0.,1.);${slag === 'hud' ? `
  // Pudrat under näsan, där en blänkande yta bara ser våt ut, och lite på pannan, så att blicken får vara ljusast.
  float puder=1.-(.85*exp(-hp.x*hp.x/260.-(hp.y+51.)*(hp.y+51.)/110.)+.5*smoothstep(28.,50.,hp.y))*(1.-handen);` : ' const float puder=1.;'}
  form+=vec3(1.,.97,.93)*(pow(gl,${tal(y.blank)})+${slag === 'hud' ? '.55*smoothstep(.945,.985,gl)' : '0.'})*${tal(y.glans)}*badat.y*fall*puder;`}
  ${slag === 'tyg' ? 'form+=vec3(1.,.97,.93)*siden*(pow(gl,11.)*.16*badat.y*fall+pow(1.-motet,3.)*.03*badat.x)*(1.-fara);\n  ' : ''}float kant=pow(1.-motet,${slag === 'hud' ? '4.5' : '2.8'});
  kh*=smoothstep(0.,.8,dot(nV,${vektor(LAMPOR.hoger.mot)}));kv*=smoothstep(0.,.8,dot(nV,${vektor(LAMPOR.vanster.mot)}));
  form+=vec3(.672,1.,.042)*kh*(.05+1.5*kant)*${tal(y.kant)}*.42+vec3(.80,.89,1.)*kv*(.05+${slag === 'hud' ? '3.4' : '1.4'}*kant)*${tal(y.kant)}*.38;`;
};

const OGATS = `
  vec3 op=(vVila-${vektor(HUVUDMITT)})*1000.,od=normalize(op-vec3(sign(op.x)*${tal(OGA.mitt[0])},${tal(OGA.mitt[1])},${tal(OGA.mitt[2])}));
  float vinkel=acos(clamp(dot(od,uBlick),-1.,1.));
  // Ögat är som på en staty: lite ljusare sten, en mörk iris utan skarp pupill, och ett svagt sken djupt inne.
  float iris=1.-smoothstep(.45,.53,vinkel),ned=smoothstep(.12,-.3,od.y-uBlick.y);
  vec3 ljust=mix(vec3(.90,.95,.88),uAccent,.35);
  diffuseColor.rgb*=mix(1.,.07,iris);
  // Skenet ligger som en skära nedtill i iris, där ljuset uppifrån samlas i ett riktigt öga, och lampan speglas överst.
  float skara=exp(-pow((vinkel-.27)/.11,2.))*(.25+.75*ned),prick=1.-smoothstep(.065,.105,acos(clamp(dot(od,normalize(uBlick+vec3(-.17,.17,0.))),-1.,1.)));
  ogonljus=(ljust*iris*skara*.075+vec3(1.,.97,.93)*prick*.5)*uGlodstyrka;`;

/** Ett material för ett slag av ytor. Alla går genom \`lagg\`, så att skannern och hologrammet gäller hela figuren. */
export function skapaMaterial(slag: Slag, niva: Niva, sken: Skenets, delat: Delat): Figurmaterial {
  const y = YTOR[slag];
  const material = niva === 'full' && slag !== 'tyg'
    ? new MeshPhysicalMaterial({ roughness: y.strav, clearcoat: y.lack, clearcoatRoughness: 0.3 })
    : new MeshStandardMaterial({ roughness: y.strav });
  const andra = new Color();
  sken.lagg(material);
  const skenets = material.onBeforeCompile;
  material.onBeforeCompile = (program, ritare) => {
    skenets.call(material, program, ritare);
    Object.assign(program.uniforms, { uAndra: { value: andra }, ...delat });
    program.vertexShader = program.vertexShader
      .replace('#include <common>', `#include <common>${HORN}${slag === 'har' ? HARHORN : slag === 'tyg' ? '\nuniform vec2 uRak;' : ''}`)
      .replace('#include <normal_pars_vertex>', NORMALEN)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>${slag === 'tyg' ? ARMVECKET.normal : ''}`)
      .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>${slag === 'har' ? `\nvLangs=normalMatrix*(skinMatrix*vec4(${vek(...SLINGOR.langs)},0.)).xyz;vBena=normalMatrix*(skinMatrix*vec4(${vek(...SLINGOR.bena)},0.)).xyz;` : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLinjer=linjer;vTon=ton;vLjus=ljus;vVila=position;${slag === 'tyg' ? ARMVECKET.plats : ''}`);
    program.fragmentShader = program.fragmentShader
      .replace('#include <common>', `#include <common>${PUNKT}${slag === 'har' ? HARHORN + HARETS : slag === 'tyg' ? TYGETS : ''}`)
      .replace('#include <normal_pars_fragment>', NORMALEN)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fara=0.,handen=0.,siden=0.,brynet=9.;vec2 tradar=vec2(0.);vec4 badat=vLjus;vec3 strand=vec3(1.,0.,0.),ogonljus=vec3(0.),hp=vec3(0.);
        diffuseColor.rgb=mix(diffuseColor.rgb,uAndra,clamp(vTon.x,0.,1.));
        // Linjen tonar bort där ytan vänder sig undan, så att den aldrig ritar en kontur runt ansiktet.
        float rakt=smoothstep(.06,.4,abs(dot(normalize(vNormal),normalize(vViewPosition))))*max(0.,vLinjer.y);
        // Ett minus betyder skuggan från kanten som ligger ovanpå.
        // Den är mjuk, och närmast kanten ett streck som aldrig är smalare än en bildpunkt.
        float fl=max(2.,fwidth(vLinjer.x)*1.5),under=max(0.,-vLinjer.y);
        under=max(under*exp(-max(0.,vLinjer.x)/7.),min(1.,under*2.)*(1.-smoothstep(0.,fl,vLinjer.x-2.))*min(1.,2.4/fl));
        float lyser=linje(vLinjer.x,.38)*rakt,gloria=exp(-abs(vLinjer.x)*.45)*rakt*(1.-.7*smoothstep(.4,1.6,fwidth(vLinjer.x)));${slag === 'oga' ? OGATS : slag === 'hud' ? BRYNEN : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${GRAVYR[slag]}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=uAccent*(lyser*1.3+gloria*.07)*uGlodstyrka+ogonljus;')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        vec3 nV=inverseTransformDirection(normal,viewMatrix);
        // Så mycket ser ytan av lamporna bakom. Hårets insida ser dem aldrig, och på händerna och mitt i ansiktet blir de bara fläckar.
        float innerst=${slag === 'har' ? 'smoothstep(0.,.12,vTon.y)' : slag === 'hud' ? '1.-(1.-handen)*smoothstep(42.,24.,abs(hp.x))*smoothstep(44.,62.,hp.z)' : '1.'},kh=badat.z*innerst*(1.-.85*handen),kv=badat.w*innerst*${slag === 'hud' ? '.35' : '1.'};${slag === 'hud' ? `
        // På huden ritar de en linje längs konturen och inget mer.
        float runt=smoothstep(.78,.2,abs(dot(nV,normalize(cameraPosition-vVarld))));kh*=runt;kv*=runt;` : ''}
        // I rummet lyser de rakt igenom figuren. Ljusbadet vet var de är skymda, och där räknas deras del bort.
        vec3 limes=bakom(vec3(.82,.12,-3.2),vec3(.02,.5,-1.68),vec3(.672,1.,.042),nV,vVarld),kallas=bakom(vec3(-1.15,.12,-2.95),vec3(0.,.5,-1.68),vec3(.658,.761,1.),nV,vVarld);
        vec3 framme=vec3(1.,.93,.85)*(2.4*max(0.,dot(nV,${vektor(LAMPOR.nyckel.mot)}))*badat.y+.8*max(0.,dot(nV,vec3(0.,-.268,.963)))+.05)+limes*kh+kallas*kv;
        reflectedLight.directDiffuse*=framme/(framme+limes*(1.-kh)+kallas*(1.-kv))*mix(.3,1.,smoothstep(0.,.75,badat.x))*(1.-fara*.5)*(1.-under*.6)${slag === 'tyg' ? '*mix(.62,1.,smoothstep(-.06,.36,vVarld.y))' : ''};
        float glanser=mix(.3,1.,badat.x)*(1.-fara*.7)*mix(${slag === 'tyg' ? '.2' : '0.'},1.,max(kh,kv))*(1.-.6*handen)${slag === 'hud' ? '*(1.-smoothstep(25.,35.,vTon.y))' : ''};
        reflectedLight.directSpecular*=glanser;
        // Rummets speglade lampor får inte heller färga näsan.
        reflectedLight.indirectDiffuse*=badat.x;reflectedLight.indirectSpecular*=badat.x*mix(.2,1.,innerst);
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect*=glanser;clearcoatSpecularIndirect*=badat.x*badat.x*mix(.2,1.,innerst);
        #endif`)
      .replace('#include <dithering_fragment>', `${studio(slag)}
        form+=ogonljus;
        form=mix(form,uAccent*(.5+.4*uGlodstyrka),lyser)+uAccent*gloria*.05*uGlodstyrka;
        // Mjuk axel: det ljusaste trycks ihop i stället för att klippas.
        form=form/(1.+max(vec3(0.),form-.5)*.7);
        if(uHolo>.001){
          // Ett hologram ska visa formen även på en mörk yta. Kornet är samma som i sken.ts.
          float k=fract(sin(dot(floor(vVarld.xy*260.),vec2(12.9,78.2)))*43758.5);
          vec3 lera=form*(.42/max(.05,max(ytan.r,max(ytan.g,ytan.b))));
          vec3 ljusare=linearToOutputTexel(vec4(mix(lera,uAccent,lyser),1.)).rgb;
          float h=step(k,uHolo*1.02);
          gl_FragColor.rgb=mix(gl_FragColor.rgb,ljusare,h);form=mix(form,lera,h);
        }
        diffuseColor.rgb=form;
        #include <dithering_fragment>`);
  };
  material.customProgramCacheKey = () => `salong-skulptur-${slag}`;
  return { material, farg: material.color, andra };
}
