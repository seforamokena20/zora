import WebShell from './WebShell';

export const dynamic = 'force-dynamic';

type HomePageProps = { searchParams?: Promise<{ e2eSub?: string }> };

export default async function HomePage({ searchParams }: HomePageProps) {
  const baseUrl = process.env.NEXT_PUBLIC_ZORA_API_BASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const params = searchParams ? await searchParams : {};
  const sub = typeof params.e2eSub === 'string' && params.e2eSub ? params.e2eSub : 'owner';
  let e2eToken: string | undefined;
  const tokenMap = process.env.ZORA_WEB_E2E_TOKENS;
  if (tokenMap) {
    try {
      const parsed = JSON.parse(tokenMap) as Record<string, string>;
      e2eToken = parsed[sub];
    } catch { /* invalid local test token map */ }
  }
  return (
    <WebShell
      baseUrl={baseUrl}
      publishableKey={publishableKey}
      e2eToken={e2eToken}
      e2eLabel={sub}
    />
  );
}
