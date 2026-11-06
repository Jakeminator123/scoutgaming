import { Building2, Spade, UserRound, UsersRound } from 'lucide-react';
import { clipGaps, overviewCounts, plural, waitingRows, wholeNumber } from '@/components/admin/admin-overview.mjs';
import '@/components/admin/admin-overview.css';
import { Badge, Card, Empty, Note, Page, Row, Rows, Stat } from '@/components/portal/ui';
import { dealerCoverage } from '@/client/admin/lib/dealers/dealer-coverage.mjs';
import { adminSession, readAdminCatalog, readAdminSaved, readAdminVideos } from '@/lib/admin-pages';
import { readAdminApi, tryAdminRead } from '@/lib/admin-reads';

export const dynamic = 'force-dynamic';

const UNREADABLE = 'Kunde inte läsas';
const hint = (text: string) => <span className="admin-hint">{text}</span>;

// Översikt: siffrorna och vad som väntar. Varje källa läses för sig, så en som fallerar tar inte ner sidan, och
// "Inget väntar" sägs bara när allt gick att läsa.
export default async function AdminOverviewPage() {
  await adminSession();
  const [catalog, saved, videos, overview] = await Promise.all([
    tryAdminRead('admin/ny catalog', readAdminCatalog), tryAdminRead('admin/ny project', readAdminSaved),
    tryAdminRead('admin/ny videos', readAdminVideos), tryAdminRead('admin/ny overview', () => readAdminApi('overview')),
  ]);
  const administration = catalog?.administration ?? null;
  const gaps = saved && videos ? await tryAdminRead('admin/ny coverage', async () => clipGaps(saved.project.dealers, (id: string) => dealerCoverage(saved.project, videos, id))) : null;
  const counts = administration ? overviewCounts(administration) : null;
  const players = wholeNumber(overview?.players);
  const waiting = administration ? waitingRows(administration, gaps) : [];
  const complete = Boolean(administration && gaps);
  return <Page title="Översikt" intro="Det som väntar. Varje rad leder dit det åtgärdas.">
    <div className="grid c4 stats">
      <Card><Stat icon={<Building2 size={16} />} label="Bolag" value={counts?.companies ?? '–'} hint={counts ? null : hint(UNREADABLE)} /></Card>
      <Card><Stat icon={<Spade size={16} />} label="Spelbord" value={counts?.rooms ?? '–'} hint={hint(counts ? plural(counts.liveRooms, 'öppet', 'öppna') : UNREADABLE)} /></Card>
      <Card><Stat icon={<UserRound size={16} />} label="Dealers" value={counts?.dealers ?? '–'} hint={!counts ? hint(UNREADABLE) : gaps ? hint(gaps.length ? `${gaps.length} saknar klipp` : 'Alla har sina klipp') : null} /></Card>
      <Card><Stat icon={<UsersRound size={16} />} label="Spelare" value={players ?? '–'} hint={players === null ? hint(UNREADABLE) : null} /></Card>
    </div>
    <Card title="Väntar" aside={complete ? plural(waiting.length, 'sak', 'saker') : undefined}>
      {!administration ? <Note tone="danger" role="alert">Bolag och spelbord kunde inte läsas, så listan går inte att visa. Ladda om sidan.</Note> : null}
      {administration && !gaps ? <Note tone="warn" className="admin-gap" role="status">Klippen kunde inte läsas. Dealers med luckor saknas i listan.</Note> : null}
      {waiting.length ? <Rows>{waiting.map(row => <Row key={row.key} chip={<Badge tone={row.tone}>{row.type}</Badge>} title={row.title} text={row.text} href={row.href} />)}</Rows> : null}
      {complete && !waiting.length ? <Empty title="Inget väntar" text="Alla spelbord är publicerade och alla dealers har sina klipp." /> : null}
    </Card>
  </Page>;
}
