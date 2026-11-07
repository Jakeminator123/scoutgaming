import { NewPlayerButton, PlayerActions } from '@/components/admin/account-tools';
import { accountTabs, accountsHref, movedPage, playerList, PLAYER_LIST_LIMIT, searchTerm } from '@/components/admin/admin-accounts.mjs';
import '@/components/admin/admin-overview.css';
import { AdminSearch } from '@/components/admin/admin-search';
import { AdminTabs } from '@/components/admin/admin-tabs';
import { redirect } from 'next/navigation';
import { Badge, Card, Empty, Note, Page } from '@/components/portal/ui';
import { adminSession } from '@/lib/admin-pages';
import { readAdminApi, tryAdminRead } from '@/lib/admin-reads';

export const dynamic = 'force-dynamic';

// Konton: Spelare. Listan läses och söks på servern; sökordet kommer ur adressen. Åtgärderna är klientdelar per rad.
export default async function AdminPlayersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; flik?: string | string[] }> }) {
  const moved = movedPage('accounts', await searchParams);
  if (moved) redirect(moved);
  await adminSession();
  const term = searchTerm((await searchParams).q);
  const list = playerList(await tryAdminRead('admin players', () => readAdminApi('players')), term);
  return <Page title="Konton" intro="Spelarnas konton. Skapa en spelare, spärra eller öppna ett konto, byt lösenord eller stäng ett konto för gott." actions={list?.manage ? <NewPlayerButton /> : undefined}>
    <AdminTabs label="Konton" items={accountTabs('players')} />
    <Card title="Spelare">
      {!list ? <Note tone="danger" role="alert">Spelarna kunde inte läsas. Ladda om sidan.</Note> : <>
        <AdminSearch base={accountsHref} value={term} label="Sök spelare" placeholder="Namn eller spelar-ID" />
        {list.limited ? <Note className="admin-gap">Listan och sökningen gäller de {PLAYER_LIST_LIMIT} senaste spelarna.</Note> : null}
        {!list.rows.length ? <Empty title={term ? 'Ingen träff' : 'Inga spelare ännu'} text={term ? 'Ingen spelare matchar sökningen.' : undefined} /> : <div className="scroll-x"><table className="table">
          <thead><tr><th scope="col">Spelare</th><th scope="col" className="num">Saldo</th><th scope="col">Status</th><th scope="col">Skapad</th><th scope="col"><span className="sr-only">Åtgärder</span></th></tr></thead>
          <tbody>{list.rows.map(row => <tr key={row.id}><td>{row.name}</td><td className="num">{row.balance}</td><td><Badge tone={row.tone}>{row.status}</Badge></td><td>{row.created}</td>
            <td>{list.manage ? <PlayerActions playerId={row.id} name={row.name} status={row.state} passwordAllowed={row.passwordAllowed} /> : null}</td></tr>)}</tbody>
        </table></div>}
      </>}
    </Card>
  </Page>;
}
