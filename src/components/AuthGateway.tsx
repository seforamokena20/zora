import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import type { AuthMethod, MemberRole } from '../types/zora';

interface AuthGatewayProps {
  onAuthenticate: (params: {
    email: string;
    fullName: string;
    method: AuthMethod;
    role: MemberRole;
    workspaceId?: string;
    brandId?: string;
  }) => Promise<void>;
}

type CredentialTab = 'otp' | 'password' | 'passkey' | 'sso';

export function AuthGateway({ onAuthenticate }: AuthGatewayProps) {
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [tab, setTab] = useState<CredentialTab>('otp');
  const [selectedRole, setSelectedRole] = useState<MemberRole>('OWNER');
  const [loadingMethod, setLoadingMethod] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Email + OTP state
  const [otpEmail, setOtpEmail] = useState('maya@vespera.co');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');

  // Email + Password state
  const [pwFullName, setPwFullName] = useState('Maya Lin');
  const [pwEmail, setPwEmail] = useState('maya@vespera.co');
  const [pwValue, setPwValue] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [recoverySent, setRecoverySent] = useState(false);

  // Passkey state
  const [passkeyEmail, setPasskeyEmail] = useState('maya@vespera.co');
  const [passkeyPrompting, setPasskeyPrompting] = useState(false);

  // Enterprise SSO state
  const [ssoDomain, setSsoDomain] = useState('vespera.co');
  const [ssoTenant, setSsoTenant] = useState<{
    name: string;
    workspaceId: string;
    brandId: string;
  } | null>(null);

  const passwordStrength = (() => {
    if (!pwValue) return { score: 0, label: 'Enter password' };
    let score = 0;
    if (pwValue.length >= 8) score += 1;
    if (/[A-Z]/.test(pwValue) && /[a-z]/.test(pwValue)) score += 1;
    if (/\d/.test(pwValue)) score += 1;
    if (/[^A-Za-z0-9]/.test(pwValue)) score += 1;
    const labels = ['Weak', 'Fair', 'Good', 'Strong', 'Very strong'];
    return { score, label: labels[score] ?? 'Weak' };
  })();

  const handleOAuth = async (providerLabel: string, method: AuthMethod) => {
    setErrorMsg(null);
    setLoadingMethod(providerLabel);
    try {
      await onAuthenticate({
        email: 'maya@vespera.co',
        fullName: 'Maya Lin',
        method,
        role: selectedRole,
      });
    } finally {
      setLoadingMethod(null);
    }
  };

  const handleDemoEnter = async () => {
    setErrorMsg(null);
    setLoadingMethod('DEMO');
    try {
      await onAuthenticate({
        email: 'maya@vespera.co',
        fullName: 'Maya Lin',
        method: 'DEMO_SANDBOX',
        role: selectedRole,
        workspaceId: 'ws_vespera_demo',
        brandId: 'brand_vespera',
      });
    } finally {
      setLoadingMethod(null);
    }
  };

  const handleOtpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!otpEmail.includes('@')) {
      setErrorMsg('Enter a valid work email address.');
      return;
    }
    if (!otpSent) {
      setOtpSent(true);
      setOtpCode('482910');
      return;
    }
    if (otpCode.trim().length !== 6) {
      setErrorMsg('Enter the 6-digit verification code.');
      return;
    }
    setLoadingMethod('OTP');
    try {
      await onAuthenticate({
        email: otpEmail.trim(),
        fullName: otpEmail.startsWith('maya') ? 'Maya Lin' : otpEmail.split('@')[0],
        method: 'EMAIL_OTP',
        role: selectedRole,
      });
    } finally {
      setLoadingMethod(null);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (forgotMode) {
      if (!pwEmail.includes('@')) {
        setErrorMsg('Enter your account email to send a recovery link.');
        return;
      }
      setRecoverySent(true);
      return;
    }
    if (!pwEmail.includes('@') || pwValue.length < 6) {
      setErrorMsg('Enter a valid email and a password of at least 6 characters.');
      return;
    }
    setLoadingMethod('PASSWORD');
    try {
      await onAuthenticate({
        email: pwEmail.trim(),
        fullName: authMode === 'signup' && pwFullName.trim() ? pwFullName.trim() : 'Maya Lin',
        method: 'EMAIL_PASSWORD',
        role: selectedRole,
      });
    } finally {
      setLoadingMethod(null);
    }
  };

  const handlePasskeyAuth = async () => {
    setErrorMsg(null);
    setPasskeyPrompting(true);
    setLoadingMethod('PASSKEY');
    try {
      await new Promise((r) => setTimeout(r, 450));
      await onAuthenticate({
        email: passkeyEmail.trim() || 'maya@vespera.co',
        fullName: 'Maya Lin',
        method: 'PASSKEY_WEBAUTHN',
        role: selectedRole,
      });
    } finally {
      setPasskeyPrompting(false);
      setLoadingMethod(null);
    }
  };

  const handleSsoLookup = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const domain = ssoDomain.trim().toLowerCase();
    if (!domain.includes('.')) {
      setErrorMsg('Enter a valid organization domain (e.g. vespera.co).');
      return;
    }
    if (!ssoTenant) {
      if (domain === 'ateliersolis.studio') {
        setSsoTenant({
          name: 'Atelier Solis SAML 2.0 (Okta)',
          workspaceId: 'ws_solis_solo',
          brandId: 'brand_solis',
        });
      } else {
        setSsoTenant({
          name: `${domain.split('.')[0].toUpperCase()} Entra ID / SAML 2.0`,
          workspaceId: 'ws_vespera_demo',
          brandId: 'brand_vespera',
        });
      }
      return;
    }
    setLoadingMethod('SSO');
    try {
      await onAuthenticate({
        email: `maya@${domain}`,
        fullName: 'Maya Lin',
        method: 'ENTERPRISE_SSO',
        role: selectedRole,
        workspaceId: ssoTenant.workspaceId,
        brandId: ssoTenant.brandId,
      });
    } finally {
      setLoadingMethod(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6EFE6] text-[#2C2621] flex flex-col">
      <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 pt-5 lg:pt-8">
        {/* Sunlit Pill Header */}
        <header className="bg-[#FFFBF5] border border-[#E4D8C8] rounded-full px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-4">
            <span className="font-serif text-[21px] font-bold tracking-[-0.02em] text-[#A8442A] whitespace-nowrap">
              ZORA
            </span>
            <span className="hidden sm:inline text-xs font-medium text-[#6B5F55] whitespace-nowrap">
              Brand &amp; Social Strategy Studio
            </span>
          </div>
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#6B5F55] whitespace-nowrap">
            <Lock className="w-3.5 h-3.5 text-[#A8442A]" />
            <span>Private Session</span>
          </div>
        </header>
      </div>

      {/* Main Split Editorial Auth Canvas */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left Column: Hero Positioning + Instant Demo Sandbox */}
        <section className="lg:col-span-5 space-y-8">
          <div className="space-y-4">
            <span className="inline-block px-3 py-1 rounded-full bg-[#F5E2B8] text-[#593E0A] text-[12px] font-medium">
              Brand Studio
            </span>
            <h1 className="font-serif font-semibold text-4xl sm:text-[42px] leading-[1.12] tracking-[-0.02em] text-[#2C2621] text-balance">
              Every creative recommendation anchored to mature proof.
            </h1>
            <p className="text-[15px] leading-relaxed text-[#6B5F55]">
              Zora connects your brand voice, content performance, and team approvals in one calm
              studio workspace.
            </p>
          </div>

          {/* Instant Demo Sandbox Card */}
          <div className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-7 space-y-5">
            <div>
              <p className="text-[12px] font-semibold text-[#593E0A]">
                SAMPLE WORKSPACE
              </p>
              <h2 className="text-xl font-bold text-[#2C2621] mt-1">
                Instant Demo Workspace
              </h2>
            </div>

            <p className="text-[14px] text-[#6B5F55] leading-relaxed">
              Jump directly into the isolated <strong>Vespera Skincare</strong> demo workspace with
              28 mature posts, an Insufficient Reels cohort, and pending team approvals.
            </p>

            {/* Quick Role Preview Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#2C2621]">Quick Role Preview</span>
                <span className="text-[12px] text-[#6B5F55]">Test permissions live</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#F6EFE6] border border-[#E4D8C8]">
                {(['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'] as MemberRole[]).map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setSelectedRole(role)}
                    className={`py-1.5 px-2 rounded-lg text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      selectedRole === role
                        ? 'bg-[#F5E2B8] text-[#593E0A] border border-[#E5CE9A]'
                        : 'text-[#6B5F55] hover:text-[#2C2621] border border-transparent'
                    }`}
                  >
                    {role[0] + role.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleDemoEnter}
              disabled={loadingMethod !== null}
              className="w-full py-2.5 px-5 rounded-full bg-[#A8442A] hover:bg-[#8F3721] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <span>
                {loadingMethod === 'DEMO'
                  ? 'Opening Demo Workspace...'
                  : 'Explore Live Demo Workspace'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="border-t border-[#E4D8C8] pt-5 space-y-1.5 text-xs text-[#6B5F55]">
            <div className="flex items-center gap-2 font-semibold text-[#2C2621]">
              <ShieldCheck className="w-4 h-4 text-[#263B1E]" />
              <span>Clerk-compatible session security</span>
            </div>
            <p className="leading-relaxed">
              Auth tokens stay strictly in memory (never saved to browser storage) and resolve your
              active workspace membership automatically.
            </p>
          </div>
        </section>

        {/* Right Column: Universal Sign-In / Sign-Up Card */}
        <section className="lg:col-span-7 bg-[#FFFBF5] border border-[#E4D8C8] rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
            <div>
              <h2 className="text-2xl font-bold text-[#2C2621]">
                {authMode === 'signin' ? 'Sign in to Zora' : 'Create your Zora account'}
              </h2>
              <p className="text-sm text-[#6B5F55] mt-0.5">
                Sign in with social providers, magic code, password, passkey, or Work SSO.
              </p>
            </div>
            <div className="inline-flex p-1 rounded-full bg-[#F6EFE6] border border-[#E4D8C8]">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setForgotMode(false);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  authMode === 'signin'
                    ? 'bg-[#FFFBF5] text-[#2C2621] border border-[#E4D8C8]'
                    : 'text-[#6B5F55] hover:text-[#2C2621]'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setForgotMode(false);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  authMode === 'signup'
                    ? 'bg-[#FFFBF5] text-[#2C2621] border border-[#E4D8C8]'
                    : 'text-[#6B5F55] hover:text-[#2C2621]'
                }`}
              >
                Sign up
              </button>
            </div>
          </div>

          {/* 1. Universal OAuth Providers */}
          <div className="space-y-2.5">
            <p className="text-[12px] font-semibold text-[#6B5F55]">Continue with</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  { label: 'Google', method: 'GOOGLE_OAUTH', mark: 'G' },
                  { label: 'Apple', method: 'APPLE_OAUTH', mark: '' },
                  { label: 'Microsoft', method: 'MICROSOFT_OAUTH', mark: 'M' },
                  { label: 'GitHub', method: 'GITHUB_OAUTH', mark: 'GH' },
                ] as { label: string; method: AuthMethod; mark: string }[]
              ).map((provider) => (
                <button
                  key={provider.label}
                  type="button"
                  onClick={() => handleOAuth(provider.label, provider.method)}
                  disabled={loadingMethod !== null}
                  className="py-2.5 px-3 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] hover:bg-[#F5E2B8] hover:border-[#E5CE9A] transition-colors flex items-center justify-center gap-2 text-xs font-semibold text-[#2C2621] cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <span className="text-xs font-bold text-[#A8442A]">{provider.mark}</span>
                  <span>{loadingMethod === provider.label ? 'Connecting...' : provider.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-[#E4D8C8]" />
            <span className="px-3 text-[12px] font-medium text-[#6B5F55]">
              Or use another sign-in method
            </span>
            <div className="flex-grow border-t border-[#E4D8C8]" />
          </div>

          {/* 2. Credential Method Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8]">
            {[
              { id: 'otp' as CredentialTab, label: 'Magic / OTP', icon: Mail },
              { id: 'password' as CredentialTab, label: 'Password', icon: KeyRound },
              { id: 'passkey' as CredentialTab, label: 'Passkey', icon: Fingerprint },
              { id: 'sso' as CredentialTab, label: 'Work SSO', icon: Building2 },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#F5E2B8] text-[#593E0A] border border-[#E5CE9A]'
                      : 'text-[#6B5F55] hover:text-[#2C2621] border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-[#E5C2BC] bg-[#F8E4E1] px-3.5 py-2.5 text-xs text-[#8C2D19]">
              {errorMsg}
            </div>
          )}

          {/* Tab Panels */}
          {tab === 'otp' && (
            <form onSubmit={handleOtpSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
                  Work email address
                </label>
                <input
                  type="email"
                  value={otpEmail}
                  onChange={(e) => setOtpEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm focus:outline-none focus:border-[#A8442A]"
                />
              </div>

              {otpSent && (
                <div className="space-y-2 p-4 rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#2C2621]">
                      6-digit code sent to {otpEmail}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOtpCode('482910')}
                      className="text-[#A8442A] hover:underline font-medium text-[12px] cursor-pointer"
                    >
                      Fill preview code
                    </button>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-base tracking-[0.35em] text-center font-semibold focus:outline-none focus:border-[#A8442A]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loadingMethod !== null}
                className="w-full py-2.5 px-5 rounded-full bg-[#A8442A] hover:bg-[#8F3721] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {otpSent
                  ? loadingMethod === 'OTP'
                    ? 'Verifying code...'
                    : 'Verify 6-digit code & Continue'
                  : 'Send 6-digit code / Magic link'}
              </button>
            </form>
          )}

          {tab === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              {authMode === 'signup' && !forgotMode && (
                <div>
                  <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
                    Full name
                  </label>
                  <input
                    type="text"
                    value={pwFullName}
                    onChange={(e) => setPwFullName(e.target.value)}
                    placeholder="Maya Lin"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm focus:outline-none focus:border-[#A8442A]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
                  Email address
                </label>
                <input
                  type="email"
                  value={pwEmail}
                  onChange={(e) => setPwEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm focus:outline-none focus:border-[#A8442A]"
                />
              </div>

              {!forgotMode && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-[#2C2621]">Password</label>
                    {authMode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => {
                          setForgotMode(true);
                          setRecoverySent(false);
                        }}
                        className="text-xs font-medium text-[#A8442A] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={pwValue}
                      onChange={(e) => setPwValue(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm focus:outline-none focus:border-[#A8442A]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B5F55] hover:text-[#2C2621] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {authMode === 'signup' && (
                    <div className="mt-2 space-y-1">
                      <div className="grid grid-cols-4 gap-1">
                        {[1, 2, 3, 4].map((step) => (
                          <div
                            key={step}
                            className={`h-1 rounded-full ${
                              passwordStrength.score >= step ? 'bg-[#A8442A]' : 'bg-[#E4D8C8]'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="text-[12px] text-[#6B5F55]">
                        Strength: {passwordStrength.label}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {forgotMode && recoverySent && (
                <div className="rounded-xl border border-[#C6D4B4] bg-[#E3EAD8] px-3.5 py-2.5 text-xs text-[#263B1E] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Password reset instructions dispatched to {pwEmail}.</span>
                </div>
              )}

              <div className="flex items-center gap-3">
                {forgotMode && (
                  <button
                    type="button"
                    onClick={() => setForgotMode(false)}
                    className="py-2.5 px-4 rounded-full border border-[#E4D8C8] text-xs font-medium text-[#6B5F55] hover:text-[#2C2621] cursor-pointer"
                  >
                    Back
                  </button>
                )}
                <button
                  type="submit"
                  disabled={loadingMethod !== null}
                  className="flex-1 py-2.5 px-5 rounded-full bg-[#A8442A] hover:bg-[#8F3721] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {forgotMode
                    ? 'Send recovery link'
                    : authMode === 'signup'
                      ? 'Create account & Continue'
                      : 'Sign in with password'}
                </button>
              </div>
            </form>
          )}

          {tab === 'passkey' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
                  Account email (optional for passkeys)
                </label>
                <input
                  type="email"
                  value={passkeyEmail}
                  onChange={(e) => setPasskeyEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm focus:outline-none focus:border-[#A8442A]"
                />
              </div>

              <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-full bg-[#F5E2B8] border border-[#E5CE9A] flex items-center justify-center shrink-0">
                  <Fingerprint className="w-5 h-5 text-[#593E0A]" />
                </div>
                <div className="text-xs text-[#6B5F55] leading-relaxed">
                  {passkeyPrompting
                    ? 'Verifying Touch ID / Face ID credential...'
                    : 'Sign in quickly and securely with your device passkey.'}
                </div>
              </div>

              <button
                type="button"
                onClick={handlePasskeyAuth}
                disabled={loadingMethod !== null}
                className="w-full py-2.5 px-5 rounded-full bg-[#A8442A] hover:bg-[#8F3721] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {passkeyPrompting
                  ? 'Verifying Passkey...'
                  : 'Sign in with Passkey / Touch ID / Face ID'}
              </button>
            </div>
          )}

          {tab === 'sso' && (
            <form onSubmit={handleSsoLookup} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
                  Work domain (try <strong>vespera.co</strong> or{' '}
                  <strong>ateliersolis.studio</strong>)
                </label>
                <input
                  type="text"
                  value={ssoDomain}
                  onChange={(e) => {
                    setSsoDomain(e.target.value);
                    setSsoTenant(null);
                  }}
                  placeholder="company.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm focus:outline-none focus:border-[#A8442A]"
                />
              </div>

              {ssoTenant && (
                <div className="rounded-2xl bg-[#F5E2B8] border border-[#E5CE9A] p-3.5 text-xs space-y-1">
                  <p className="text-[12px] font-medium text-[#593E0A]">Workspace Found</p>
                  <p className="font-semibold text-[#2C2621]">{ssoTenant.name}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={loadingMethod !== null}
                className="w-full py-2.5 px-5 rounded-full bg-[#A8442A] hover:bg-[#8F3721] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {ssoTenant
                  ? loadingMethod === 'SSO'
                    ? 'Signing in via SSO...'
                    : `Continue with ${ssoTenant.name}`
                  : 'Lookup Work SSO'}
              </button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
