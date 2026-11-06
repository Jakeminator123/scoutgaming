import { InviteStaffButton, StaffActions } from '@/components/admin/account-tools';
import { accountTabs, staffList } from '@/components/admin/admin-accounts.mjs';
import { plural } from '@/components/admin/admin-overview.mjs';
import '@/components/admin/admin-overview.css';
import { AdminTabs } from '@/components/admin/admin-tabs';
import { Badge, Card, Empty, Note, Page, Row, Rows } from '@/components/portal/ui';
import { adminSession } from '@/lib/admin-pages';
import { readAdminApi, tryAdminRead } from '@/lib/admin-reads';

export const dynamic = 'force-dynamic';

// Konton: Personal. Scoutgamings egna konton; bolagens medlemmar hör till Bolag.
export default async function AdminStaffPage() {
  const session = await adminSession();
  const staff = staffList(await tryAdminRead('admin/ny users', () => readAdminApi('users')), String(session.session.user ?? ''));
  return <Page title="Konton" intro="Scoutgamings konton. Ett konto ger åtkomst till Admin, Partnerportalen och spelet. Bjud in med e-post; mottagaren väljer sitt lösenord via mejlet." actions={<InviteStaffButton />}>
    <AdminTabs label="Konton" items={accountTabs('staff')} />
    <Card title="Personal" aside={staff ? plural(staff.length, 'konto', 'konton') : undefined}>
      {!staff ? <Note tone="danger" role="alert">Personalen kunde inte läsas. Ladda om sidan.</Note>
        : !staff.length ? <Empty title="Inga konton" />
        : <Rows className="admin-links">{staff.map(row => <Row key={row.username} title={row.username} text={row.self ? 'Ditt konto' : undefined} chip={<Badge tone={row.active ? 'ok' : 'warn'}>{row.active ? 'Aktiverat' : 'Väntar på aktivering'}</Badge>}
          action={<StaffActions username={row.username} active={row.active} self={row.self} />} />)}</Rows>}
    </Card>
  </Page>;
}
