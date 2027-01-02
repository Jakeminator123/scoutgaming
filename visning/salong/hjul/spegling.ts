// Studion som lack och stål speglar: mjuka ljuslådor i samma riktningar som rummets lampor, målade på en karta runt hjulet.
// Rummets egen spegling är gjord för en dealer som står upp. Ett hjul som ligger ned speglar mest taket, och behöver ljus där.
import { CanvasTexture, EquirectangularReflectionMapping, SRGBColorSpace } from 'three';

const BREDD = 1024;
const HOJD = 512;
/** Kartan rymmer bara vitt som starkast. Materialen lyser upp den så här många gånger. */
export const SPEGELSTYRKA = 5;

/** En ljuslåda. Riktningen är grader medurs uppifrån från bildens höger, och grader över horisonten. */
type Ljuslada = {
  readonly mot: number; readonly over: number;
  readonly bredd: number; readonly hojd: number; readonly mjuk: number;
  readonly farg: string;
};
const LADOR: readonly Ljuslada[] = [
  // Taket: en lång, svag panel över bordet och en smalare, starkare strimma bakom det.
  { mot: -90, over: 74, bredd: 300, hojd: 16, mjuk: 34, farg: 'rgb(100 100 101)' },
  { mot: -96, over: 52, bredd: 96, hojd: 7, mjuk: 16, farg: 'rgb(206 210 214)' },
  // Nyckeln, varm framifrån vänster, en svagare till höger om kameran och en låg strimma som ritar ut skålens sida.
  { mot: 128, over: 46, bredd: 52, hojd: 17, mjuk: 12, farg: 'rgb(255 240 222)' },
  { mot: 58, over: 52, bredd: 26, hojd: 10, mjuk: 16, farg: 'rgb(150 146 140)' },
  { mot: 96, over: 15, bredd: 120, hojd: 4, mjuk: 9, farg: 'rgb(96 96 98)' },
  // Kallt bakifrån vänster och lime bakifrån höger.
  { mot: -160, over: 24, bredd: 16, hojd: 46, mjuk: 12, farg: 'rgb(160 182 218)' },
  { mot: -36, over: 24, bredd: 9, hojd: 50, mjuk: 10, farg: 'rgb(178 216 38)' },
];
/** Rummet runt lådorna, uppifrån och ned. Ridån är ljusast strax över horisonten, och under den ligger filten. */
const RUMMET = [[0, '#1a1c1e'], [0.3, '#17191b'], [0.43, '#333739'], [0.5, '#1f2121'], [0.56, '#171716'], [1, '#0b0b0b']] as const;

export function malaSpegling(): CanvasTexture {
  const duk = document.createElement('canvas');
  duk.width = BREDD;
  duk.height = HOJD;
  const pensel = duk.getContext('2d');
  if (!pensel) throw new Error('Webbläsaren kan inte måla hjulets spegling.');
  const rummet = pensel.createLinearGradient(0, 0, 0, HOJD);
  for (const [plats, ton] of RUMMET) rummet.addColorStop(plats, ton);
  pensel.fillStyle = rummet;
  pensel.fillRect(0, 0, BREDD, HOJD);

  pensel.globalCompositeOperation = 'lighter';
  pensel.fillStyle = '#000';
  const perGrad = BREDD / 360;
  for (const { mot, over, bredd, hojd, mjuk, farg } of LADOR) {
    const y = (0.5 - over / 180) * HOJD;
    // Lådan ritas som sin egen skugga: då blir kanten mjuk i alla webbläsare. Tre varv, så att skarven runt om stämmer.
    pensel.shadowColor = farg;
    pensel.shadowBlur = mjuk * perGrad;
    for (const varv of [-1, 0, 1]) {
      const x = (((mot + 540) % 360) / 360 + varv) * BREDD;
      pensel.shadowOffsetX = BREDD * 4;
      pensel.fillRect(x - (bredd / 2) * perGrad - BREDD * 4, y - (hojd / 2) * perGrad, bredd * perGrad, hojd * perGrad);
    }
  }
  const karta = new CanvasTexture(duk);
  karta.mapping = EquirectangularReflectionMapping;
  karta.colorSpace = SRGBColorSpace;
  return karta;
}
