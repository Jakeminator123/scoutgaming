import type { CSSProperties } from 'react';
import { ArrowRight, ArrowUpRight, Building2, CheckCircle2, ImageUp, Inbox, Spade, UserPlus, UserRound, UsersRound } from 'lucide-react';
import { clipGaps, overviewCounts, plural, waitingRows, wholeNumber } from '@/components/admin/admin-overview.mjs';
import { overviewActions, tableBoard, type BoardCompany } from '@/components/admin/admin-overview-board.mjs';
import '@/components/admin/admin-overview.css';
import '@/components/admin/admin-overview-board.css';
import { SceneCover } from '@/components/admin/admin-cards';
import { Badge, Card, Empty, Note, Page, Row, Rows, Stat } from '@/components/portal/ui';
import { CountUp, Lift } from '@/components/portal/motion';
import { dealerCoverage } from '@/components/admin/lib/dealers/dealer-coverage.mjs';
import { adminSession, readAdminCatalog, readAdminSaved, readAdminVideos } from '@/lib/admin-pages';
import { readAdminApi, tryAdminRead } from '@/lib/admin-reads';

export const dynamic = 'force-dynamic';

const UNREADABLE = 'Kunde inte läsas';
const hint = (text: string) => <span className="admin-hint">{text}</span>;
/** Platsen i en grupp som kommer i trappa (motion.css .sg-rise). */
const step = (index: number) => ({ '--i': index }) as CSSProperties;
const ACTION_ICONS = { dealer: UserPlus, table: Spade, background: ImageUp };
const count = (value: number | null | undefined) => typeof value === 'number' ? <CountUp value={value} /> : '–';

// Översikt: sidan man öppnar varje morgon. Genvägarna, siffrorna, vad som väntar och alla spelbord per bolag med scenens
// bild. Varje källa läses för sig, så en som fallerar tar inte ner sidan, och "Inget väntar" sägs bara när allt gick att läsa.
export default async function AdminOverviewPage() {
  await adminSession();
  const [catalog, saved, videos, overview] = await Promise.all([
    tryAdminRead('admin catalog', readAdminCatalog), tryAdminRead('admin project', readAdminSaved),
    tryAdminRead('admin videos', readAdminVideos), tryAdminRead('admin overview', () => readAdminApi('overview')),
  ]);
  const administration = catalog?.administration ?? null;
  const gaps = saved && videos ? await tryAdminRead('admin coverage', async () => clipGaps(saved.project.dealers, (id: string) => dealerCoverage(saved.project, videos, id))) : null;
  const counts = administration ? overviewCounts(administration) : null;
  const players = wholeNumber(overview?.players);
  const waiting = administration ? waitingRows(administration, gaps) : [];
  const complete = Boolean(administration && gaps);
  const actions = overviewActions(administration?.operators ?? []);
  const board: BoardCompany[] = administration ? tableBoard(administration, saved?.project ?? null, videos) : [];
  const intro = counts ? `${plural(counts.rooms, 'spelbord', 'spelbord')} hos ${plural(counts.companies, 'bolag', 'bolag')}, ${plural(counts.liveRooms, 'öppet', 'öppna')}. ${complete ? waiting.length ? `${plural(waiting.length, 'sak väntar', 'saker väntar')}.` : 'Inget väntar.' : ''}`
    : 'Bolag och spelbord kunde inte läsas just nu.';

  return <Page title="Översikt" intro={intro}>
    <nav className="ov-actions" aria-label="Genvägar">{actions.map((action, index) => {
      const Icon = ACTION_ICONS[action.icon];
      const body = <><span className="ov-action-icon" aria-hidden="true"><Icon size={22} /></span>
        <span className="ov-action-text"><span className="ov-action-title">{action.title}</span><span className="ov-action-sub">{action.text}</span></span>
        <ArrowRight size={18} className="ov-action-arrow" aria-hidden="true" /></>;
      return <Lift key={action.id} className={`ov-action sg-rise${index === 0 ? ' primary' : ''}`} style={step(index)}>
        <a className="ov-action-link" href={action.href}>{body}</a>
        {action.companies?.length ? <span className="ov-action-companies">{action.companies.map(company =>
          <a key={company.id} href={company.href} className="ov-chip">{company.name}</a>)}</span> : null}
      </Lift>;
    })}</nav>

    <div className="grid c4 stats">
      <Card className="sg-rise" style={step(3)}><Stat icon={<Building2 size={16} />} label="Bolag" value={count(counts?.companies)} hint={counts ? null : hint(UNREADABLE)} /></Card>
      <Card className="sg-rise" style={step(4)}><Stat icon={<Spade size={16} />} label="Spelbord" value={count(counts?.rooms)} hint={hint(counts ? plural(counts.liveRooms, 'öppet', 'öppna') : UNREADABLE)} /></Card>
      <Card className="sg-rise" style={step(5)}><Stat icon={<UserRound size={16} />} label="Dealers" value={count(counts?.dealers)} hint={!counts ? hint(UNREADABLE) : gaps ? hint(gaps.length ? `${gaps.length} saknar klipp` : 'Alla har sina klipp') : null} /></Card>
      <Card className="sg-rise" style={step(6)}><Stat icon={<UsersRound size={16} />} label="Spelare" value={count(players)} hint={players === null ? hint(UNREADABLE) : null} /></Card>
    </div>

    <div className="ov-board">
      <aside className="ov-aside">
        <Card title="Väntar" icon={<Inbox size={16} />} className="ov-waiting sg-rise" style={step(7)} aside={complete ? plural(waiting.length, 'sak', 'saker') : undefined}>
          {!administration ? <Note tone="danger" role="alert">Bolag och spelbord kunde inte läsas, så listan går inte att visa. Ladda om sidan.</Note> : null}
          {administration && !gaps ? <Note tone="warn" className="admin-gap" role="status">Klippen kunde inte läsas. Dealers med luckor saknas i listan.</Note> : null}
          {waiting.length ? <Rows>{waiting.map(row => <Row key={row.key} chip={<Badge tone={row.tone}>{row.type}</Badge>} title={row.title} text={row.text} href={row.href} />)}</Rows> : null}
          {complete && !waiting.length ? <Empty icon={<CheckCircle2 size={20} />} title="Inget väntar" text="Alla spelbord är publicerade och alla dealers har sina klipp." /> : null}
        </Card>
      </aside>
      <div className="ov-companies">
        {board.map((company, index) => <section key={company.id} className="ov-company sg-rise" style={step(8 + index)} aria-labelledby={`ov-company-${index}`}>
          <header className="ov-company-head">
            <h2 id={`ov-company-${index}`}><a href={company.href}>{company.name}</a></h2>
            <span className="ov-company-meta">{plural(company.tables.length, 'spelbord', 'spelbord')}{company.tables.length ? ` · ${plural(company.open, 'öppet', 'öppna')}` : ''}</span>
            <a className="ov-company-link" href={company.href}>Gå till bolaget<ArrowRight size={14} aria-hidden="true" /></a>
          </header>
          {company.tables.length ? <ul className="ov-tables" aria-label={`Spelbord hos ${company.name}`}>{company.tables.map((table, at) => <li key={table.id}>
            <Lift className="ov-table sg-rise" style={step(9 + index + at)}>
              <a className="ov-table-link" href={company.href} aria-label={`${table.name}, ${table.dealer}, ${table.open ? 'öppet' : 'pausat'}. Gå till ${company.name}`}>
                <span className="ov-table-picture">{table.cover ? <SceneCover cover={table.cover} /> : <span className="scene-thumb" aria-hidden="true"><Spade size={22} /></span>}</span>
                <span className="ov-table-body"><span className="ov-table-name">{table.name}</span><span className="ov-table-dealer">{table.dealer}</span></span>
              </a>
              <span className={table.open ? 'ov-state open' : 'ov-state paused'}>{table.open ? <span className="sg-live" aria-hidden="true" /> : <span className="ov-dot" aria-hidden="true" />}{table.open ? 'Öppet' : 'Pausat'}</span>
              {table.playUrl ? <a className="ov-play" href={table.playUrl} target="_blank" rel="noopener" aria-label={`Spela ${table.name} i spelet`}>Spela<ArrowUpRight size={14} aria-hidden="true" /></a> : null}
            </Lift>
          </li>)}</ul> : <p className="small muted ov-none">Inga spelbord än. Öppna bolaget och tryck Nytt spelbord.</p>}
        </section>)}
        {administration && !board.length ? <Empty title="Inga bolag än" text="Skapa det första under Bolag." /> : null}
      </div>
    </div>
  </Page>;
}
