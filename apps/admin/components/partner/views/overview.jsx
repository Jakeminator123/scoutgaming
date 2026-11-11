// Översikt: var bolaget är publicerat, hur det går, vad som väntar och vad bolaget får
// välja. Bara det som finns: siffror i en valuta i taget, inga platshållarkort.
import React, { useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Coins, Inbox, Spade, TrendingUp, Activity } from 'lucide-react';
import { workspaceSurfacePath } from '../../../../../packages/navigation/workspace-surfaces.mjs';
import { displayLabel } from '../../partner-preview-media.mjs';
import { Btn, Card, Badge, KV, Note, Page, Row, Rows, Stat, Tip, fmtDate, fmtInt } from '../../portal/ui.tsx';
import { Bars } from '../../portal/charts.tsx';
import { DayChart, Delta, Sparkline, StatTrend } from './overview-visuals.tsx';
import { SceneThumb } from './rooms.jsx';
import { amountIn, formatMoney, reportChange, reportCurrency, reportDay, reportDays, reportFigures, reportWidth, reportsTruncatedNotice } from './report-figures.mjs';

const PRESETS = { casual: 'Casual', prive: 'Privé', high: 'High' };
const GAMES = { blackjack: 'Blackjack', roulette: 'Roulette' };

export function CurrencySwitch({ currencies, value, onChange, label }) {
  if (currencies.length < 2) return null;
  return <div className="seg" role="group" aria-label={label}>{currencies.map(code => <button key={code} type="button" aria-pressed={value === code ? 'true' : 'false'} onClick={() => onChange(code)}>{code}</button>)}</div>;
}

export function PartnerOverview({ snapshot, copy, language = 'sv' }) {
  const en = language === 'en', t = (sv, english) => en ? english : sv;
  const path = view => workspaceSurfacePath('partner', view, snapshot.operator.slug);
  const revision = snapshot.packageRevision ?? snapshot.operator.packageRevision ?? '';
  const permissions = snapshot.permissions ?? [];
  // Snapshoten bär bara det rollen får läsa: utan tables.read finns inga spelbord
  // att räkna, utan presentations.read ingen tilldelning att visa.
  const canTables = permissions.includes('tables.read'), canPresentations = permissions.includes('presentations.read');
  const tables = snapshot.tables ?? [], live = tables.filter(room => room.state === 'live' || room.status === 'active');
  // Perioden: 7 dagar, eller 30 när aggregatet bär så många dagar. Förändringen visas bara när perioden före också finns.
  const [period, setPeriod] = useState(7);
  const width = reportWidth(snapshot.reports), span = width >= 30 ? period : 7;
  const figures = reportFigures(snapshot.reports, span);
  const [chosen, setChosen] = useState(null);
  const currency = reportCurrency(figures, chosen);
  const money = key => formatMoney(amountIn(figures, key, currency), currency, language);
  const days = figures ? reportDays(snapshot.reports, span, currency, language) : [];
  const change = figures ? reportChange(snapshot.reports, span, currency) : null;
  const versus = t(`mot ${span} dagar före`, `vs the ${span} days before`);
  // Diagrammets mått och den valda dagen (förval: den senaste dagen med rundor).
  const [metric, setMetric] = useState('rounds');
  const [pickedDay, setPickedDay] = useState(null);
  const playedDays = days.filter(row => row.rounds);
  const picked = days.some(row => row.day === pickedDay) ? pickedDay : playedDays.at(-1)?.day ?? null;
  const day = picked ? reportDay(snapshot.reports, picked, currency) : null;
  const longDay = key => new Intl.DateTimeFormat(en ? 'en-GB' : 'sv-SE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(key + 'T12:00:00Z'));
  const step = offset => { const index = days.findIndex(row => row.day === picked), next = days[index + offset]; if (next) setPickedDay(next.day); };
  const roomName = id => tables.find(room => room.id === id)?.name ?? null;
  const assignment = snapshot.assignment ?? { games: [], dealers: [], lanes: [], backgrounds: [], tables: [] };
  const names = (list, word = item => displayLabel(item.label ?? item)) => list.length ? list.map(word).join(', ') : '—';
  const waiting = [];
  if (snapshot.draft) waiting.push({ key: 'draft', chip: <Badge tone="warn">{t('Utkast', 'Draft')}</Badge>, href: path('rooms'),
    title: t('Ett sparat utkast väntar', 'A saved draft is waiting'), text: t('Granska och publicera under Spelbord.', 'Review and publish under Tables.') });
  if (snapshot.invitations > 0) waiting.push({ key: 'invitations', chip: <Badge tone="info">{t('Inbjudan', 'Invitation')}</Badge>, href: path('team'),
    title: snapshot.invitations === 1 ? t('1 inbjudan väntar på svar', '1 invitation is waiting') : t(`${snapshot.invitations} inbjudningar väntar på svar`, `${snapshot.invitations} invitations are waiting`), text: t('Medlemmen aktiverar kontot via mejlet.', 'The member activates the account from the email.') });
  // Bolaget ser när det senast publicerades och att allt är ute, inte paketets löpnummer (det finns kvar i Admin).
  if (revision) waiting.push({ key: 'published', chip: <Badge tone="accent">{t('Publicerad', 'Published')}</Badge>,
    title: snapshot.draft ? t('Senaste publiceringen', 'Latest publication') : t('Allt är publicerat', 'Everything is published'),
    text: snapshot.publishedAt ? t(`Publicerad av Scoutgaming ${fmtDate(snapshot.publishedAt, language)}.`, `Published by Scoutgaming ${fmtDate(snapshot.publishedAt, language)}.`) : null });
  const stats = [];
  // Öppna spelbord som en rad prickar (en per spelbord, lime när det är öppet); siffran bär innehållet.
  const dots = <StatTrend><span className="ov-dots" aria-hidden="true">{tables.slice(0, 24).map(room => <i key={room.id} data-open={room.state === 'live' || room.status === 'active' ? 'true' : undefined} />)}</span></StatTrend>;
  const trend = key => <StatTrend><Sparkline values={days.map(row => row[key])} /><Delta value={change?.[key] ?? null} versus={versus} /></StatTrend>;
  if (canTables) stats.push(<Card key="open" className="ov-stat"><Stat icon={<Spade size={16} />} value={`${live.length} ${t('av', 'of')} ${tables.length}`} label={t('spelbord öppna i lobbyn', 'tables open in the lobby')} hint={tables.length ? dots : null} /></Card>);
  if (figures) stats.push(<Card key="rounds" className="ov-stat"><Stat icon={<Activity size={16} />} value={fmtInt(figures.rounds, language)} label={t(`rundor senaste ${span} dagarna`, `rounds in the last ${span} days`)} hint={trend('rounds')} /></Card>,
    <Card key="staked" className="ov-stat"><Stat icon={<Coins size={16} />} value={money('staked')} label={t(`insatser · ${span} d`, `stakes · ${span} d`)} hint={trend('staked')} /></Card>,
    <Card key="net" className="ov-stat"><Stat icon={<TrendingUp size={16} />} value={money('net')} label={t(`netto · ${span} d`, `net · ${span} d`)} hint={trend('net')} /></Card>);
  const periods = width >= 30 ? <div className="seg" role="group" aria-label={t('Period', 'Period')}>{[[7, t('7 dagar', '7 days')], [30, t('30 dagar', '30 days')]].map(([value, word]) =>
    <button key={value} type="button" aria-pressed={span === value ? 'true' : 'false'} onClick={() => setPeriod(value)}>{word}</button>)}</div> : null;
  const metrics = <div className="seg" role="group" aria-label={t('Visa', 'Show')}>{[['rounds', t('Rundor', 'Rounds')], ['net', t('Netto', 'Net')]].map(([value, word]) =>
    <button key={value} type="button" aria-pressed={metric === value ? 'true' : 'false'} onClick={() => setMetric(value)}>{word}</button>)}</div>;
  const most = day?.rooms[0]?.rounds || 1;
  const chart = figures && playedDays.length ? <Card className="ov-days" title={t('Rundor och netto per dag', 'Rounds and net per day')} aside={metrics}>
    <div className="ov-days-grid">
      <DayChart data={days} metric={metric} picked={picked} onPick={setPickedDay} height={248}
        money={value => formatMoney(value, currency, language)} rounds={value => fmtInt(value, language)}
        label={t(`Rundor och netto per dag senaste ${span} dagarna`, `Rounds and net per day, last ${span} days`)}
        words={{ rounds: t('Rundor', 'Rounds'), staked: t('Insatser', 'Stakes'), net: t('Netto', 'Net'), long: longDay, pick: t('Klicka för dagens spelbord', 'Click for the day’s tables') }} />
      {day ? <section className="ov-day" aria-label={longDay(day.day)}>
        <header className="ov-day-head">
          <button type="button" className="btn icon ghost" onClick={() => step(-1)} disabled={days[0]?.day === day.day} aria-label={t('Dagen före', 'Previous day')}><ChevronLeft size={16} aria-hidden="true" /></button>
          <h3 aria-live="polite">{longDay(day.day)}</h3>
          <button type="button" className="btn icon ghost" onClick={() => step(1)} disabled={days.at(-1)?.day === day.day} aria-label={t('Dagen efter', 'Next day')}><ChevronRight size={16} aria-hidden="true" /></button>
        </header>
        <dl className="ov-day-figures">
          <div><dt>{t('Rundor', 'Rounds')}</dt><dd>{fmtInt(day.rounds, language)}</dd></div>
          <div><dt>{t('Insatser', 'Stakes')}</dt><dd>{formatMoney(day.staked, currency, language)}</dd></div>
          <div><dt>{t('Netto', 'Net')}</dt><dd>{formatMoney(day.net, currency, language)}</dd></div>
        </dl>
        {day.rooms.length ? <ol className="ov-day-rooms">{day.rooms.slice(0, 5).map(row => <li key={row.roomId}>
          <span className="ov-day-room ellipsis">{roomName(row.roomId) ?? t('Spelbord', 'Table')}</span>
          <span className="ov-day-meter" aria-hidden="true"><i style={{ width: `${Math.max(6, (row.rounds / most) * 100)}%` }} /></span>
          <span className="ov-day-count">{fmtInt(row.rounds, language)}</span>
        </li>)}</ol> : <p className="small muted">{t('Inga rundor den dagen.', 'No rounds that day.')}</p>}
        <a href={path('reports')} className="link-quiet small">{t('Allt per spelbord i Rapporter', 'Everything per table in Reports')} →</a>
      </section> : null}
    </div>
  </Card> : null;
  return <Page title={copy.overview} intro={revision ? t('Var ni är publicerade, hur det går och vad som väntar.', 'Where you are published, how it goes and what is waiting.')
    : t('Inget är publicerat ännu. Scoutgaming publicerar era spelbord först.', 'Nothing is published yet. Scoutgaming publishes your tables first.')}
    actions={<>{figures ? <CurrencySwitch currencies={figures.currencies} value={currency} onChange={setChosen} label={t('Valuta', 'Currency')} /> : null}{figures ? periods : null}<Btn href={path('help')}>{t('Begär material', 'Request material')}</Btn></>}>
    {stats.length ? <div className={`grid c${Math.min(4, stats.length)} stats`}>{stats}</div> : null}
    {figures?.truncated ? <Note tone="warn" role="status">{reportsTruncatedNotice(figures, language)}</Note> : null}
    {chart}
    <div className="grid main-aside">
      <div className="stack">
        {canTables ? <Card title={t('Var ni är publicerade', 'Where you are published')} aside={<a href={path('rooms')} className="link-quiet">{copy.rooms} →</a>}>
          {tables.length ? <div className="scroll-x"><table className="table rows-phone">
            <thead><tr><th>{t('Spelbord', 'Table')}</th><th>{t('Läge', 'State')}</th>{figures ? <th>{t(`Rundor ${span} d`, `Rounds ${span} d`)}</th> : null}<th>{t('Lobby', 'Lobby')}</th></tr></thead>
            <tbody>{tables.map(room => {
              const open = room.state === 'live' || room.status === 'active', figure = figures?.rooms.get(room.id);
              const details = [displayLabel(room.dealer?.label ?? ''), room.settings?.limitPreset ? PRESETS[room.settings.limitPreset] ?? room.settings.limitPreset : null, room.settings?.language === 'sv' ? t('svenska', 'Swedish') : room.settings?.language === 'en' ? t('engelska', 'English') : null].filter(Boolean).join(' · ');
              return <tr key={room.id} className="link ov-room-row">
                <td className="name-cell"><div className="ov-room">
                  <SceneThumb snapshot={snapshot} room={room} />
                  <div className="ov-room-text"><Tip content={room.name}><a href={path('rooms') + '?room=' + encodeURIComponent(room.id)} className="strong ellipsis">{room.name}</a></Tip>{details ? <div className="small muted ellipsis">{details}</div> : null}</div>
                </div></td>
                <td className="state-cell"><Badge tone={open ? 'ok' : 'warn'} dot>{open ? t('öppet', 'open') : t('pausat', 'paused')}</Badge></td>
                {figures ? <td className="bars-cell">{figure ? <Bars values={figure.perDay} label={t(`${figure.rounds} rundor senaste ${span} dagarna`, `${figure.rounds} rounds in the last ${span} days`)} /> : <span className="faint small">—</span>}</td> : null}
                <td className="lobby-cell">{room.playUrl ? <Tip content={room.playUrl}><a className="link-quiet" href={room.playUrl} target="_blank" rel="noopener">{t('Öppna', 'Open')}<ArrowUpRight size={13} aria-hidden="true" /></a></Tip> : <span className="faint small">{t('inte i lobbyn', 'not in the lobby')}</span>}</td>
              </tr>;
            })}</tbody>
          </table></div> : <p className="muted">{t('Inga spelbord ännu. Scoutgaming skapar och publicerar bolagets spelbord.', 'No tables yet. Scoutgaming creates and publishes the company tables.')}</p>}
        </Card> : null}
      </div>
      <div className="stack">
        <Card title={t('Väntar', 'Waiting')} icon={<Inbox size={15} />}>
          {waiting.length ? <Rows>{waiting.map(item => <Row key={item.key} chip={item.chip} title={item.title} text={item.text} href={item.href} />)}</Rows>
            : <p className="muted">{t('Inget väntar just nu.', 'Nothing is waiting right now.')}</p>}
        </Card>
        {canPresentations ? <Card title={t('Dealers och scener', 'Dealers and scenes')}>
          <KV items={[
            [t('Spel', 'Games'), names(assignment.games, game => GAMES[game] ?? game)],
            ['Dealers', names(assignment.dealers)],
            [t('Bakgrunder', 'Backgrounds'), names(assignment.backgrounds)],
            [t('Bordsgrafik', 'Table graphics'), names(assignment.tables)],
            ...(assignment.limitPresets?.length ? [[t('Insatsprofiler', 'Limit presets'), names(assignment.limitPresets, preset => PRESETS[preset] ?? preset)]] : []),
          ]} />
          <p className="small muted mt">{t('Ni väljer inom det här på era spelbord. Vill ni ha mer: ', 'You choose within this on your tables. For more: ')}<a href={path('help')} className="link-quiet">{t('begär material', 'request material')}</a>.</p>
        </Card> : null}
      </div>
    </div>
  </Page>;
}
