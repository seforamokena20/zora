import { useState, type FormEvent } from 'react';
import { KeyRound, Shield, UserPlus, Users } from 'lucide-react';
import type {
  AiProvider,
  ByokCredential,
  MemberRole,
  UsageReservation,
  Workspace,
  WorkspaceMember,
} from '../types/zora';
import { canManageGovernance } from '../lib/api-client';
import { RoleTag } from './ui/Badges';

interface SettingsScreenProps {
  workspace: Workspace;
  activeRole: MemberRole;
  members: WorkspaceMember[];
  byokKeys: ByokCredential[];
  reservations: UsageReservation[];
  onSwitchRole: (role: MemberRole) => void;
  onToggleAiEnabled: () => void;
  onInviteMember: (fullName: string, email: string, role: MemberRole) => void;
  onAddByokKey: (provider: AiProvider, label: string, rawKey: string) => void;
  onRevokeByokKey: (keyId: string) => void;
}

const PROVIDER_LABELS: Record<AiProvider, string> = {
  GOOGLE_GEMINI: 'Google Gemini',
  ANTHROPIC: 'Anthropic Claude',
  OPENAI: 'OpenAI',
};

export function SettingsScreen({
  workspace,
  activeRole,
  members,
  byokKeys,
  reservations,
  onSwitchRole,
  onToggleAiEnabled,
  onInviteMember,
  onAddByokKey,
  onRevokeByokKey,
}: SettingsScreenProps) {
  const isAdminOrOwner = canManageGovernance(activeRole);

  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('EDITOR');

  const [byokProvider, setByokProvider] = useState<AiProvider>('GOOGLE_GEMINI');
  const [byokLabel, setByokLabel] = useState('');
  const [byokSecret, setByokSecret] = useState('');

  const handleInviteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isAdminOrOwner || !inviteName.trim() || !inviteEmail.includes('@')) return;
    onInviteMember(inviteName.trim(), inviteEmail.trim(), inviteRole);
    setInviteName('');
    setInviteEmail('');
  };

  const handleKeySubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isAdminOrOwner || !byokLabel.trim() || byokSecret.trim().length < 8) return;
    onAddByokKey(byokProvider, byokLabel.trim(), byokSecret.trim());
    setByokLabel('');
    setByokSecret('');
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Workspace Settings
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Manage team roles, connected integrations, and workspace usage.
          </p>
        </div>
      </div>

      {/* Live Role Preview Switcher + Workspace AI Control */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#A8442A]" />
            <h2 className="text-lg font-bold text-[#2C2621]">Active Role Preview</h2>
          </div>
          <p className="text-[13px] text-[#6B5F55] leading-relaxed">
            Switch your active role live to test read-only Viewer mode, Editor drafting, and
            Admin/Owner approval gates across the studio.
          </p>
          <div className="grid grid-cols-4 gap-2">
            {(['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'] as MemberRole[]).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => onSwitchRole(role)}
                className={`py-2 px-3 rounded-xl text-[12px] font-medium transition-colors cursor-pointer ${
                  activeRole === role
                    ? 'bg-[#A8442A] text-white'
                    : 'bg-[#F6EFE6] border border-[#E4D8C8] text-[#6B5F55] hover:text-[#2C2621]'
                }`}
              >
                {role[0] + role.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#2C2621]">Strategy Drafting</h2>
            <p className="text-[13px] text-[#6B5F55] leading-relaxed">
              Owners and Admins can pause or enable automated strategy drafting for the entire
              workspace at any time.
            </p>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-[#E4D8C8]">
            <span className="text-sm font-semibold text-[#2C2621]">
              Drafting: {workspace.ai_enabled ? 'Enabled' : 'Paused'}
            </span>
            <button
              type="button"
              disabled={!isAdminOrOwner}
              onClick={onToggleAiEnabled}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                workspace.ai_enabled
                  ? 'bg-[#E3EAD8] text-[#263B1E] border border-[#C6D4B4]'
                  : 'bg-[#F8E4E1] text-[#8C2D19] border border-[#E5C2BC]'
              }`}
            >
              {workspace.ai_enabled ? 'Pause Drafting' : 'Enable Drafting'}
            </button>
          </div>
        </div>
      </section>

      {/* Workspace Members */}
      <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-[#A8442A]" />
          <h2 className="text-lg font-bold text-[#2C2621]">
            Workspace Members ({members.length})
          </h2>
        </div>

        <div className="divide-y divide-[#E4D8C8] border border-[#E4D8C8] rounded-2xl">
          {members.map((m) => (
            <div
              key={m.id}
              className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <div>
                <p className="font-semibold text-[#2C2621]">
                  {m.full_name}
                  {m.is_active_user && (
                    <span className="ml-2 text-xs font-medium text-[#A8442A]">(You)</span>
                  )}
                </p>
                <p className="text-[12px] text-[#6B5F55]">{m.email}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[12px] text-[#6B5F55]">Joined {m.joined_at}</span>
                <RoleTag role={m.is_active_user ? activeRole : m.role} />
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleInviteSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
          <input
            type="text"
            disabled={!isAdminOrOwner}
            value={inviteName}
            onChange={(e) => setInviteName(e.target.value)}
            placeholder="Full name"
            className="px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-xs disabled:opacity-50"
          />
          <input
            type="email"
            disabled={!isAdminOrOwner}
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="colleague@vespera.co"
            className="px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-xs disabled:opacity-50"
          />
          <select
            disabled={!isAdminOrOwner}
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as MemberRole)}
            className="px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-xs font-medium disabled:opacity-50"
          >
            <option value="ADMIN">Admin</option>
            <option value="EDITOR">Editor</option>
            <option value="VIEWER">Viewer</option>
          </select>
          <button
            type="submit"
            disabled={!isAdminOrOwner}
            className="px-4 py-2.5 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Invite Member</span>
          </button>
        </form>
      </section>

      {/* Connected AI Keys (BYOK) */}
      <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#A8442A]" />
            <h2 className="text-lg font-bold text-[#2C2621]">Connected Provider Keys</h2>
          </div>
          <p className="text-[13px] text-[#6B5F55]">
            Only verified provider integrations are supported. Keys are encrypted at rest and only
            their last 4 characters are shown.
          </p>
        </div>

        <div className="divide-y divide-[#E4D8C8] border border-[#E4D8C8] rounded-2xl">
          {byokKeys.map((key) => (
            <div
              key={key.id}
              className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="space-y-0.5">
                <p className="font-semibold text-[#2C2621]">
                  {key.label} · {PROVIDER_LABELS[key.provider]}
                </p>
                <p className="text-[12px] text-[#6B5F55]">
                  Ending in ••••{key.last_four} · Added {key.created_at}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                    key.status === 'ACTIVE'
                      ? 'bg-[#E3EAD8] text-[#263B1E]'
                      : 'bg-[#F6EFE6] text-[#6B5F55]'
                  }`}
                >
                  {key.status === 'ACTIVE' ? 'Active' : 'Revoked'}
                </span>
                {key.status === 'ACTIVE' && (
                  <button
                    type="button"
                    disabled={!isAdminOrOwner}
                    onClick={() => onRevokeByokKey(key.id)}
                    className="text-xs font-semibold text-[#8C2D19] hover:underline cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    Revoke
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleKeySubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
          <select
            disabled={!isAdminOrOwner}
            value={byokProvider}
            onChange={(e) => setByokProvider(e.target.value as AiProvider)}
            className="px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-xs font-medium disabled:opacity-50"
          >
            <option value="GOOGLE_GEMINI">Google Gemini</option>
            <option value="ANTHROPIC">Anthropic Claude</option>
            <option value="OPENAI">OpenAI</option>
          </select>
          <input
            type="text"
            disabled={!isAdminOrOwner}
            value={byokLabel}
            onChange={(e) => setByokLabel(e.target.value)}
            placeholder="Key nickname"
            className="px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-xs disabled:opacity-50"
          />
          <input
            type="password"
            disabled={!isAdminOrOwner}
            value={byokSecret}
            onChange={(e) => setByokSecret(e.target.value)}
            placeholder="Paste API key"
            className="px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-xs disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!isAdminOrOwner}
            className="px-4 py-2.5 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            Encrypt &amp; Save Key
          </button>
        </form>
      </section>

      {/* Usage History */}
      <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-4">
        <h2 className="text-lg font-bold text-[#2C2621]">Usage History</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4D8C8] text-[12px] font-semibold text-[#6B5F55]">
                <th className="py-2.5 pr-4">Date</th>
                <th className="py-2.5 pr-4">Provider</th>
                <th className="py-2.5 pr-4 text-right">Reserved Tokens</th>
                <th className="py-2.5 pr-4 text-right">Used Tokens</th>
                <th className="py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4D8C8] tabular-nums">
              {reservations.map((res) => (
                <tr key={res.id}>
                  <td className="py-3 pr-4 text-[#6B5F55]">{res.created_at}</td>
                  <td className="py-3 pr-4 font-medium text-[#2C2621]">
                    {res.provider}{' '}
                    <span className="text-[11px] text-[#6B5F55]">
                      ({res.mode === 'BYOK' ? 'Your key' : res.mode === 'MOCK' ? 'Mock' : 'Hosted'})
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-right">{res.estimated_tokens}</td>
                  <td className="py-3 pr-4 text-right">
                    {res.settled_tokens !== null ? res.settled_tokens : '—'}
                  </td>
                  <td className="py-3 text-right">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                        res.status === 'SETTLED'
                          ? 'bg-[#E3EAD8] text-[#263B1E]'
                          : res.status === 'RESERVED'
                            ? 'bg-[#F5E2B8] text-[#593E0A]'
                            : 'bg-[#F5E2B8] text-[#593E0A]'
                      }`}
                    >
                      {res.status === 'SETTLED'
                        ? 'Settled'
                        : res.status === 'RESERVED'
                          ? 'Reserved'
                          : 'Outcome unknown'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
