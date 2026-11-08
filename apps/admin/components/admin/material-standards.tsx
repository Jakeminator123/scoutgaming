// Standarderna på sidan Material: rutan överst (standardbordet, scenramen och filmbanken för nya dealers, med det i
// biblioteket som avviker) och filtret Standarder (bordsstandarden, scenramen och filmbankerna). Server-komponenter.
import type { ReactNode } from 'react';
import { Badge, TechnicalDetails } from '../portal/ui';
import './material-gallery.css';

type Standard = { table: string; tableImage: string | null; tableInLibrary: boolean; tableSize: string; frame: string; band: string; bank: string; seats: number };
type Deviation = { label: string; items: string[] };
type Bank = { id: string; name: string; film: string | null; role: string; standard: boolean; dealers: string[] };

// Ordlistan ligger i repot (docs/TERMINOLOGI.md); Admin har ingen egen kopia av den.
export const GLOSSARY_HREF = 'https://github.com/Jakeminator123/scoutgaming/blob/main/docs/TERMINOLOGI.md#5-material';
const deviationCount = (rows: Deviation[]) => rows.reduce((sum, row) => sum + Math.max(1, row.items.length), 0);

export function StandardBox({ standard, deviations }: { standard: Standard; deviations: Deviation[] }) {
  const count = deviationCount(deviations);
  return <section className="material-standard" aria-labelledby="material-standard-title">
    <h2 id="material-standard-title" className="sr-only">Standarden</h2>
    <dl className="material-standard-facts">
      <div><dt>Standardbordet</dt><dd>{standard.table}</dd></div>
      <div><dt>Scenramen</dt><dd>{standard.frame}</dd></div>
      <div><dt>Filmbank för nya dealers</dt><dd>{standard.bank}</dd></div>
    </dl>
    <details className="material-standard-more">
      <summary>Vad betyder det?</summary>
      <ul>
        <li><strong>Standardbordet</strong> är bordet alla scener utgår från: {standard.table} i {standard.tableSize}, {standard.seats} platser och skon bakom dealern, ingen markerbricka. Ett annat bord är ett <strong>eget bord</strong>; det behöver måtten {standard.tableSize} för att passa platserna.</li>
        <li><strong>Scenramen</strong> är bakgrundens form: {standard.frame}, där de nedre {standard.band} är spelbilden med bord, dealer och kort. Det är det minsta, inte ett tak: en större bild i samma form, till exempel 3840 × 2880 (4K), går att ladda upp och blir skarpare, men tyngre att hämta (välj gärna WebP). En bakgrund i {standard.band} fungerar också, och en bredare bild panoreras. En mindre bild blir suddig.</li>
        <li><strong>Filmbanken</strong> är filmen dealerns händer och kort följer. Nya dealers görs av {standard.bank}.</li>
      </ul>
      <p className="small"><a href={GLOSSARY_HREF} target="_blank" rel="noreferrer">Hela ordlistan</a></p>
    </details>
    {count ? <TechnicalDetails title={`Avviker från standarden (${count})`} className="material-deviations">
      {deviations.map(row => <div key={row.label} className="material-deviation"><p className="strong small">{row.label}</p>
        {row.items.length ? <ul>{row.items.map(item => <li key={item} className="small">{item}</li>)}</ul> : null}</div>)}
    </TechnicalDetails> : <p className="small muted">Inget i biblioteket avviker från standarden.</p>}
  </section>;
}

/** Filtret Standarder: bordsstandarden, scenramen och filmbankerna med dealerna som använder dem. */
export function StandardCards({ standard, banks, own }: { standard: Standard; banks: Bank[]; own: string[] }) {
  const card = (key: string, title: string, lines: string[], thumb: ReactNode, badge?: ReactNode) => <li key={key}><div className="room-card material-card">
    {thumb}
    <div className="room-card-body"><div className="room-card-text"><span className="strong">{title}</span>{lines.map(line => <span key={line} className="small muted">{line}</span>)}</div>
      {badge ? <div className="room-card-chips">{badge}</div> : null}</div>
  </div></li>;
  const plate = (text: string) => <div className="scene-thumb material-thumb" aria-hidden="true"><span className="material-plate">{text}</span></div>;
  return <ul className="room-grid material-grid" aria-label="Standarder">
    {card('table', 'Bordsstandarden', [`${standard.table} · ${standard.tableSize}`, `${standard.seats} platser · skon bakom dealern · ingen markerbricka`,
      standard.tableInLibrary ? 'Finns i biblioteket' : 'Saknas i biblioteket'],
    standard.tableImage ? <div className="scene-thumb material-thumb see-through" aria-hidden="true"><img src={standard.tableImage} alt="" loading="lazy" decoding="async" className="layer whole" /></div> : plate('Bord'),
    <Badge tone="ok">Standardbord</Badge>)}
    {card('frame', 'Scenramen', [`Bakgrund ${standard.frame}`, `Spelbilden är de nedre ${standard.band}`, 'En bredare bild panoreras'], plate(standard.frame))}
    {banks.map(bank => card(bank.id, bank.name, [`${bank.role}${bank.film ? ` · filmad: ${bank.film}` : ''}`,
      bank.dealers.length ? `Dealers: ${bank.dealers.join(', ')}` : 'Ingen dealer bygger på den än'], plate('Filmbank'),
      bank.standard ? <Badge tone="ok">För nya dealers</Badge> : undefined))}
    {own.length ? card('own', 'Egen mätning', ['Dealers med egna landningar, utan filmbank', own.join(', ')], plate('Egen')) : null}
  </ul>;
}
