import { createHinder, integrationKeys, integrationPermissions, SYSTEM_HREF } from '@/components/admin/integration-keys.mjs';
import { KeyActions, NewKeyButton } from '@/components/admin/integration-tools';
import '@/components/admin/admin-overview.css';
import { Badge, Card, Crumbs, Empty, Note, Page } from '@/components/portal/ui';
import { adminSession } from '@/lib/admin-pages';
import { readAdminApi, tryAdminRead } from '@/lib/admin-reads';

export const dynamic = 'force-dynamic';

// System › Integration: bolagens nycklar till spelet. Listan läses på servern utan nyckel och hemlighet;
// behörigheten per åtgärd är densamma som /admin-app/api/auth/session ger webbläsaren.
export default async function AdminIntegrationPage() {
  const { native, session } = await adminSession();
  const permissions = integrationPermissions({ availableActions: native.api.availableActions(session), gameOrigin: native.config.allowedOrigins[0] });
  const list = integrationKeys(await tryAdminRead('admin apikeys', () => readAdminApi('apikeys')));
  const hinder = createHinder(list, permissions);
  const notes = [!list || list.binding === 'pending' ? '' : hinder,permissions.launchHinder && list?.keys.some(key => key.launch) ? permissions.launchHinder : '',
    permissions.canRevoke ? '' : 'Din inloggning får inte återkalla nycklar.'].filter(Boolean);
  return <Page eyebrow={<Crumbs items={[{ label: 'System', href: SYSTEM_HREF }, { label: 'Integration' }]} />} title="Integration"
    intro="Nycklar som låter ett bolags system starta spel hos oss."
    actions={list && permissions.canCreate ? <NewKeyButton companies={list.companies} permissions={permissions} hinder={hinder} /> : undefined}>
    {list?.binding === 'pending' ? <Note tone="warn" role="status">Nya nycklar kan inte skapas ännu: databasen saknar kopplingen mellan nyckel och bolag. Befintliga nycklar visas utan bolag.</Note> : null}
    {notes.map(note => <Note key={note} className="admin-gap" role="status">{note}</Note>)}
    <Card title="Nycklar">
      {!list ? <Note tone="danger" role="alert">Nycklarna kunde inte läsas. Ladda om sidan.</Note>
        : !list.keys.length ? <Empty title="Inga nycklar ännu" text={permissions.canCreate ? 'Skapa en med Ny nyckel.' : undefined} />
        : <div className="scroll-x"><table className="table">
          <thead><tr><th scope="col">Namn</th><th scope="col">Bolag</th><th scope="col">Rättigheter</th><th scope="col">Skapad</th><th scope="col">Senast använd</th><th scope="col">Egen plånbok</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Åtgärder</span></th></tr></thead>
          <tbody>{list.keys.map(key => <tr key={key.id}><td>{key.name}</td><td>{key.company}</td><td className="small">{key.rights}</td><td>{key.created}</td><td>{key.lastUsed}</td><td>{key.ownWallet ? 'Ja' : 'Nej'}</td>
            <td>{key.revoked ? <Badge>{key.revokedOn ? `Återkallad ${key.revokedOn}` : 'Återkallad'}</Badge> : <Badge tone="ok">Aktiv</Badge>}</td>
            <td><KeyActions keyRow={key} permissions={permissions} /></td></tr>)}</tbody>
        </table></div>}
      <p className="small muted mt">Nyckel och hemlighet visas bara en gång, när nyckeln skapas. En roterad hemlighet visas också bara en gång.</p>
    </Card>
  </Page>;
}
