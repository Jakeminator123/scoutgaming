import { accountTabs, inviteStaffHref, staffList } from '@/components/admin/admin-accounts.mjs';
import { plural } from '@/components/admin/admin-overview.mjs';
import '@/components/admin/admin-overview.css';
import { AdminTabs } from '@/components/admin/admin-tabs';
import { Badge, Btn, Card, Empty, Note, Page, Row, Rows } from '@/components/portal/ui';
import { adminSession } from '@/lib/admin-pages';
import { readAdminApi, tryAdminRead } from '@/lib/admin-reads';

export const dynamic = 'force-dynamic';

// Konton: Personal. Scoutgamings egna konton; bolagens medlemmar hör till Bolag.
export default async function AdminStaffPage() {
  await adminSession();
  const staff = staffList(await tryAdminRead('admin/ny users', () => readAdminApi('users')));
  return <Page title="Konton" intro="Scoutgamings konton. Här läser du; ändringar görs i gamla Admin." actions={<Btn href={inviteStaffHref} tone="primary">Bjud in</Btn>}>
    <AdminTabs label="Konton" items={accountTabs('staff')} />
    <Card title="Personal" aside={staff ? plural(staff.length, 'konto', 'konton') : undefined}>
      {!staff ? <Note tone="danger" role="alert">Personalen kunde inte läsas. Ladda om sidan.</Note>
        : !staff.length ? <Empty title="Inga konton" />
        : <Rows className="admin-links">{staff.map(row => <Row key={row.username} title={row.username} action={<Badge tone={row.active ? 'ok' : 'warn'}>{row.active ? 'Aktiverat' : 'Väntar på aktivering'}</Badge>} />)}</Rows>}
    </Card>
  </Page>;
}
