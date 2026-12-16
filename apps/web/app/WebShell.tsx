'use client';

import { ClerkProvider, SignIn, useAuth, useClerk, useUser } from '@clerk/react';
import { useEffect, useState } from 'react';
import { clearApiClient, configureApiClient } from '../../../packages/api-client/src/index';
import ApiApp from '../../../src/ApiApp';
import App from '../../../src/App';

type Props = {
  baseUrl?: string;
  publishableKey?: string;
  e2eToken?: string;
  e2eLabel: string;
};

function LocalE2eShell({ baseUrl, token, label }: { baseUrl: string; token: string; label: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    configureApiClient({ baseUrl, getToken: async () => token });
    setReady(true);
    return clearApiClient;
  }, [baseUrl, token]);
  if (!ready) return <main className="min-h-screen bg-[#F6EFE6] p-8 text-sm text-[#6B5F55]">Connecting to local API…</main>;
  return <ApiApp userLabel={label} />;
}

function ClerkApiShell({ baseUrl }: { baseUrl: string }) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) {
      setReady(false);
      clearApiClient();
      return;
    }
    configureApiClient({ baseUrl, getToken: () => getToken() });
    setReady(true);
    return clearApiClient;
  }, [baseUrl, getToken, isLoaded, isSignedIn]);

  if (!isLoaded) return <main className="min-h-screen bg-[#F6EFE6] p-8 text-sm text-[#6B5F55]">Loading authentication…</main>;
  if (!isSignedIn) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6EFE6] p-6">
        <div className="rounded-[28px] border border-[#E4D8C8] bg-[#FFFBF5] p-6 shadow-sm">
          <h1 className="mb-4 text-center font-serif text-3xl">Sign in to ZORA</h1>
          <SignIn routing="hash" />
        </div>
      </main>
    );
  }
  if (!ready) return <main className="min-h-screen bg-[#F6EFE6] p-8 text-sm text-[#6B5F55]">Loading workspace…</main>;
  const label = user?.primaryEmailAddress?.emailAddress || user?.fullName || user?.username || 'Signed-in user';
  return <ApiApp userLabel={label} onSignOut={() => { void clerk.signOut(); }} />;
}

export default function WebShell({ baseUrl, publishableKey, e2eToken, e2eLabel }: Props) {
  if (baseUrl && e2eToken) return <LocalE2eShell baseUrl={baseUrl} token={e2eToken} label={e2eLabel} />;
  if (baseUrl && publishableKey) {
    return <ClerkProvider publishableKey={publishableKey}><ClerkApiShell baseUrl={baseUrl} /></ClerkProvider>;
  }
  if (baseUrl) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6EFE6] p-6">
        <div className="max-w-md rounded-2xl border border-[#E4D8C8] bg-[#FFFBF5] p-6 text-sm text-[#6B5F55]">
          Add <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> to enable Clerk sign-in for the API-backed workspace.
        </div>
      </main>
    );
  }
  return <App />;
}
