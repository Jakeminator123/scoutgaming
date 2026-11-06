import {backgroundPanFields,BACKGROUND_PAN_LIMITS,type BackgroundPan,type BackgroundPanFields as Fields} from '../../../packages/presentation/contracts/background-pan.mjs';

type Props={pan?:BackgroundPan;disabled?:boolean;onChange:(fields:Partial<Omit<Fields,'zoom'>>)=>void};
const decimal=(value:number,digits=2)=>value.toLocaleString('sv-SE',{minimumFractionDigits:digits,maximumFractionDigits:digits});
const percent=(share:number)=>Math.round(share*1000)/10;

/** Panorering of one background: on/off, Räckvidd on computer and phone, and Återcentrering. The zoom is shown, not edited. */
export function BackgroundPanFields({pan,disabled=false,onChange}:Props){
  const fields=backgroundPanFields(pan),off=disabled||!fields.enabled;
  const number=(key:'desktopPercent'|'mobilePercent'|'recenterSeconds')=>(event:{target:{valueAsNumber:number}})=>onChange({[key]:event.target.valueAsNumber});
  return <fieldset className="studio-detail-panel grid gap-3" disabled={disabled} data-background-pan="">
    <legend>Panorering</legend>
    <p>Spelaren kan dra bakgrunden i sidled bakom bordet. Bord, dealer och kort står still.</p>
    <label className="flex items-center gap-2"><input type="checkbox" checked={fields.enabled} onChange={event=>onChange({enabled:event.target.checked})}/>Aktiverad</label>
    <div className="grid grid-cols-2 gap-2">
      <label className="studio-field">Räckvidd på dator, %<input type="number" min={percent(BACKGROUND_PAN_LIMITS.rangeDesktop[0])} max={percent(BACKGROUND_PAN_LIMITS.rangeDesktop[1])} step=".5"
        value={fields.desktopPercent} disabled={off} onChange={number('desktopPercent')}/></label>
      <label className="studio-field">Räckvidd i mobil, %<input type="number" min={percent(BACKGROUND_PAN_LIMITS.rangeMobile[0])} max={percent(BACKGROUND_PAN_LIMITS.rangeMobile[1])} step="1"
        value={fields.mobilePercent} disabled={off} onChange={number('mobilePercent')}/></label>
    </div>
    <label className="studio-field">Återcentrering, sekunder<input type="number" min="0" max={BACKGROUND_PAN_LIMITS.recenterMs[1]/1000} step="1"
      value={fields.recenterSeconds} disabled={off} onChange={number('recenterSeconds')}/></label>
    <p>Räckvidden är hur långt bilden flyttas åt varje håll, som andel av bredden. Släpper spelaren bilden fjädrar den tillbaka direkt; återcentreringen gäller piltangenterna. Vid 0 sekunder stannar bilden där spelaren släpper den.
      Bilden förstoras {decimal(fields.zoom)} gånger så att den räcker till panoreringen.</p>
  </fieldset>;
}
