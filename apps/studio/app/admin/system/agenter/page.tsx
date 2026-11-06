import { SystemAgentsLoader } from '@/components/admin/system-tool-loader';
import { adminSession } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminSystemAgentsPage() {
  await adminSession();
  return <SystemAgentsLoader />;
}
