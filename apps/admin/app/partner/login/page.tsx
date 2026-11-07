import { PartnerLogin } from '@/components/partner/partner-login';
import { nativeStudioAdminConfiguration } from '@/lib/studio-native-runtime.mjs';
import { notFound } from 'next/navigation';
import { partnerLoginReturnTo } from '@/lib/partner-login-return.mjs';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Logga in · Partnerportalen',
  referrer: 'no-referrer' as const,
  robots: { index: false, follow: false },
};

export default async function Page({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const config = nativeStudioAdminConfiguration();
  if (!config) notFound();
  const authBase = (config.apiBase === '/admin-app/api/admin' ? '/admin-app/api/partner' : '/api/partner') as '/admin-app/api/partner' | '/api/partner';
  const query = searchParams ? await searchParams : {};
  return <PartnerLogin authBase={authBase} returnTo={partnerLoginReturnTo(query.returnTo)} />;
}
