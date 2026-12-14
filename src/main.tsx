import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ClerkProvider, useAuth, useUser, useClerk } from '@clerk/react';
import App from './App.tsx';
import './index.css';

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

function ClerkConnectedApp() {
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();

  return (
    <App
      clerkAuth={{
        enabled: true,
        isLoaded,
        isSignedIn: Boolean(isSignedIn),
        user: user
          ? {
              id: user.id,
              email: user.primaryEmailAddress?.emailAddress ?? '',
              fullName: user.fullName ?? user.username ?? 'ZORA user',
            }
          : null,
        signOut: () => clerk.signOut(),
      }}
    />
  );
}

function Root() {
  if (!publishableKey) return <App />;

  return (
    <ClerkProvider publishableKey={publishableKey}>
      <ClerkConnectedApp />
    </ClerkProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
