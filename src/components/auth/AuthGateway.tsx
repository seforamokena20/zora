import { SignIn } from '@clerk/react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import type { AuthMethod, MemberRole } from '../../types/zora';

interface AuthGatewayProps {
  clerkEnabled: boolean;
  onAuthenticate: (params: {
    email: string;
    fullName: string;
    method: AuthMethod;
    role: MemberRole;
    workspaceId?: string;
    brandId?: string;
  }) => Promise<void>;
}

export function AuthGateway({ clerkEnabled, onAuthenticate }: AuthGatewayProps) {
  const openDemoWorkspace = () =>
    onAuthenticate({
      email: 'maya@vespera.co',
      fullName: 'Maya Lin',
      method: 'DEMO_SANDBOX',
      role: 'OWNER',
      workspaceId: 'ws_vespera_demo',
      brandId: 'brand_vespera',
    });

  return (
    <main className="min-h-screen bg-[#F6EFE6] px-4 py-8 text-[#2C2621] sm:px-6 lg:px-10">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-6xl flex-col items-center justify-center gap-8">
        <section className="w-full max-w-xl text-center">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#A8442A]">
            ZORA · Evidence-led strategy
          </p>
          <h1 className="mt-5 font-serif text-5xl leading-[1.05] tracking-tight sm:text-6xl">
            Make clearer marketing decisions.
          </h1>
          <p className="mx-auto mt-5 max-w-lg text-base leading-7 text-[#6B5F55]">
            Bring your brand context, comparable evidence, and team approvals into one
            thoughtful workspace.
          </p>
          <div className="mx-auto mt-8 inline-flex items-center gap-2 rounded-full border border-[#E4D8C8] bg-[#FFFBF5] px-4 py-2 text-sm text-[#6B5F55]">
            <ShieldCheck className="h-4 w-4 text-[#263B1E]" />
            Secure sign-in powered by Clerk
          </div>
        </section>

        <section className="flex w-full max-w-[500px] flex-col items-center rounded-[28px] border border-[#E4D8C8] bg-[#FFFBF5] p-5 shadow-[0_18px_60px_rgba(44,38,33,0.06)] sm:p-7">
          {clerkEnabled ? (
            <SignIn
              routing="hash"
              appearance={{
                variables: {
                  colorPrimary: '#A8442A',
                  colorBackground: '#FFFBF5',
                  colorForeground: '#2C2621',
                  colorMutedForeground: '#6B5F55',
                  colorInput: '#F6EFE6',
                  colorInputForeground: '#2C2621',
                  borderRadius: '0.75rem',
                },
                elements: {
                  rootBox: 'mx-auto flex w-full justify-center',
                  card: 'mx-auto w-full border-0 bg-transparent p-0 shadow-none',
                  headerTitle: 'font-serif',
                  footerActionLink: 'text-[#A8442A]',
                },
              }}
            />
          ) : (
            <div className="py-8 text-center">
              <h2 className="font-serif text-2xl">Sign-in needs a publishable key</h2>
              <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-[#6B5F55]">
                Add <code className="rounded bg-[#F6EFE6] px-1.5 py-0.5">VITE_CLERK_PUBLISHABLE_KEY</code>{' '}
                to your local environment to enable Clerk sign-in.
              </p>
            </div>
          )}

          <div className="mt-5 border-t border-[#E4D8C8] pt-5">
            <p className="text-center text-xs leading-5 text-[#6B5F55]">
              Want to explore the prototype first?
            </p>
            <button
              type="button"
              onClick={openDemoWorkspace}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#E4D8C8] bg-[#F6EFE6] px-5 py-3 text-sm font-semibold text-[#2C2621] transition hover:border-[#A8442A] hover:text-[#A8442A]"
            >
              Open sample workspace
              <ArrowRight className="h-4 w-4" />
            </button>
            <p className="mt-2 text-center font-mono text-[10px] tracking-wide text-[#8B7968]">
              SAMPLE DATA — NOT A REAL BRAND · MOCK OUTPUT
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
