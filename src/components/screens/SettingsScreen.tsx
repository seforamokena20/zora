import { useState, type FormEvent } from 'react';
import {
  Building2,
  KeyRound,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AiProvider,
  Brand,
  ByokCredential,
  MemberRole,
  UsageReservation,
  Workspace,
  WorkspaceKind,
  WorkspaceMember,
} from '../../types/zora';
import {
  canDeleteBrand,
  canDeleteWorkspace,
  canManageGovernance,
} from '../../lib/api-client';
import { RoleTag, StatusTag } from '../ui/Badges';

interface SettingsScreenProps {
  workspace: Workspace;
  activeBrand: Brand;
  activeRole: MemberRole;
  members: WorkspaceMember[];
  brands: Brand[];
  byokKeys: ByokCredential[];
  reservations: UsageReservation[];
  onSwitchRole: (role: MemberRole) => void;
  onToggleAiEnabled: () => void;
  onCreateWorkspace: (name: string, kind: WorkspaceKind) => void;
  onCreateBrand: (params: {
    name: string;
    industry: string;
    description: string;
    timezone: string;
  }) => void;
  onArchiveBrand: (brandId: string) => void;
  onDeleteWorkspace: (workspaceId: string) => void;
  onInviteMember: (fullName: string, email: string, role: MemberRole) => void;
  onAddByokKey: (provider: AiProvider, label: string, rawKey: string) => void;
  onRotateByokKey: (keyId: string, newRawKey: string) => void;
  onRevokeByokKey: (keyId: string) => void;
}

const PROVIDER_LABELS: Record<AiProvider, string> = {
  GOOGLE_GEMINI: 'Google Gemini',
  ANTHROPIC: 'Anthropic Claude',
  OPENAI: 'OpenAI',
};

export function SettingsScreen({
  workspace,
  activeBrand,
  activeRole,
  members,
  brands,
  byokKeys,
  reservations,
  onSwitchRole,
  onToggleAiEnabled,
  onCreateWorkspace,
  onCreateBrand,
  onArchiveBrand,
  onDeleteWorkspace,
  onInviteMember,
  onAddByokKey,
  onRotateByokKey,
  onRevokeByokKey,
}: SettingsScreenProps) {
  const isAdminOrOwner = canManageGovernance(activeRole);
  const canRemoveBrand = canDeleteBrand(activeRole);
  const canRemoveWorkspace = canDeleteWorkspace(activeRole);

  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('EDITOR');

  const [byokProvider, setByokProvider] = useState<AiProvider>('GOOGLE_GEMINI');
  const [byokLabel, setByokLabel] = useState('');
  const [byokSecret, setByokSecret] = useState('');
  const [rotatingId, setRotatingId] = useState<string | null>(null);
  const [rotateSecret, setRotateSecret] = useState('');

  const [newWsName, setNewWsName] = useState('');
  const [newWsKind, setNewWsKind] = useState<WorkspaceKind>('CUSTOMER');
  const [newBrandName, setNewBrandName] = useState('');
  const [newBrandIndustry, setNewBrandIndustry] = useState('');
  const [newBrandDesc, setNewBrandDesc] = useState('');

  const usedTokensToday = reservations.reduce(
    (sum, r) =>
      sum +
      (r.actual_input_tokens ?? r.reserved_input_tokens) +
      (r.actual_output_tokens ?? r.reserved_output_tokens),
    0
  );
  const usedRequestsToday = reservations.reduce(
    (sum, r) => sum + (r.actual_requests ?? r.reserved_requests),
    0
  );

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

  const handleCreateWsSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    onCreateWorkspace(newWsName.trim(), newWsKind);
    setNewWsName('');
  };

  const handleCreateBrandSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isAdminOrOwner || !newBrandName.trim()) return;
    onCreateBrand({
      name: newBrandName.trim(),
      industry: newBrandIndustry.trim() || 'Consumer Brand',
      description: newBrandDesc.trim() || 'Brand workspace profile',
      timezone: 'Asia/Kolkata',
    });
    setNewBrandName('');
    setNewBrandIndustry('');
    setNewBrandDesc('');
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Settings &amp; AI Usage
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Workspace governance, immutable tenant kind ({workspace.kind}), BYOK credentials, and
            token/request ledger.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <StatusTag status={workspace.status} />
          <span className="px-2.5 py-0.5 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] font-mono text-[11px] text-[#6B5F55]">
            write_generation={workspace.write_generation}
          </span>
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
            Switch your active workspace role to verify VIEWER read-only enforcement, EDITOR
            drafting/non-author low-risk limits, and ADMIN/OWNER governance gates.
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
            <h2 className="text-lg font-bold text-[#2C2621]">
              Workspace AI Toggle (<span className="font-mono text-sm">workspaces.ai_enabled</span>)
            </h2>
            <p className="text-[13px] text-[#6B5F55] leading-relaxed">
              Only OWNER and ADMIN may toggle AI execution for this workspace. VIEWER can never
              invoke AI or consume a stored BYOK key.
            </p>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-[#E4D8C8]">
            <span className="text-sm font-semibold text-[#2C2621]">
              ai_enabled: {workspace.ai_enabled ? 'true (Enabled)' : 'false (Disabled)'}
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
              {workspace.ai_enabled ? 'Disable AI' : 'Enable AI'}
            </button>
          </div>
        </div>
      </section>

      {/* Workspace & Brand Lifecycle (§5.3, §9.1, §14.1) */}
      <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#A8442A]" />
            <h2 className="text-lg font-bold text-[#2C2621]">
              Workspaces, Brands &amp; Controlled Erasure (§14.1)
            </h2>
          </div>
          <span className="text-xs text-[#6B5F55]">
            Active Brand: <strong>{activeBrand.name}</strong> ({activeBrand.status})
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleCreateWsSubmit}
            className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4 space-y-3"
          >
            <p className="text-xs font-bold text-[#2C2621]">
              Create Workspace (kind immutable after creation)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="Workspace name"
                className="sm:col-span-2 px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs"
              />
              <select
                value={newWsKind}
                onChange={(e) => setNewWsKind(e.target.value as WorkspaceKind)}
                className="px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs font-medium"
              >
                <option value="CUSTOMER">CUSTOMER</option>
                <option value="DEMO">DEMO</option>
              </select>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-full bg-[#A8442A] text-white text-xs font-semibold cursor-pointer"
            >
              Create Workspace
            </button>
          </form>

          <form
            onSubmit={handleCreateBrandSubmit}
            className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4 space-y-3"
          >
            <p className="text-xs font-bold text-[#2C2621]">
              Add Brand in {workspace.name}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                disabled={!isAdminOrOwner}
                value={newBrandName}
                onChange={(e) => setNewBrandName(e.target.value)}
                placeholder="Brand name"
                className="px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs disabled:opacity-50"
              />
              <input
                type="text"
                disabled={!isAdminOrOwner}
                value={newBrandIndustry}
                onChange={(e) => setNewBrandIndustry(e.target.value)}
                placeholder="Industry"
                className="px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs disabled:opacity-50"
              />
            </div>
            <input
              type="text"
              disabled={!isAdminOrOwner}
              value={newBrandDesc}
              onChange={(e) => setNewBrandDesc(e.target.value)}
              placeholder="Short brand profile description"
              className="w-full px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!isAdminOrOwner}
              className="px-4 py-2 rounded-full bg-[#A8442A] text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
            >
              Create Brand &amp; Memory v1
            </button>
          </form>
        </div>

        <div className="divide-y divide-[#E4D8C8] border border-[#E4D8C8] rounded-2xl">
          {brands.map((b) => (
            <div
              key={b.id}
              className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div>
                <span className="font-semibold text-[#2C2621]">{b.name}</span>
                <span className="text-[#6B5F55] ml-2">
                  {b.industry} · {b.timezone}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <StatusTag status={b.status} />
                {b.status === 'ACTIVE' && brands.length > 1 && (
                  <button
                    type="button"
                    disabled={!canRemoveBrand}
                    onClick={() => onArchiveBrand(b.id)}
                    className="px-3 py-1 rounded-full border border-[#E5C2BC] bg-[#F8E4E1] text-[#8C2D19] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Archive Brand
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl bg-[#F8E4E1]/70 border border-[#E5C2BC] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <p className="font-bold text-[#8C2D19]">
              Controlled Workspace Erasure Fence (OWNER only)
            </p>
            <p className="text-[#2C2621]">
              Transitions workspace <span className="font-mono">ACTIVE → DELETING → DELETED</span>,
              increments <span className="font-mono">write_generation</span>, revokes keys, and
              preserves minimal billing metadata on tombstone.
            </p>
          </div>
          <button
            type="button"
            disabled={!canRemoveWorkspace || workspace.status !== 'ACTIVE'}
            onClick={() => onDeleteWorkspace(workspace.id)}
            className="px-4 py-2 rounded-full bg-[#8C2D19] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>
              {workspace.status === 'ACTIVE'
                ? 'Request Workspace Deletion'
                : `Workspace ${workspace.status}`}
            </span>
          </button>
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
            <h2 className="text-lg font-bold text-[#2C2621]">
              BYOK Provider Credentials (AES-256-GCM Envelope Encrypted)
            </h2>
          </div>
          <p className="text-[13px] text-[#6B5F55]">
            Only OWNER/ADMIN may add, rotate, or revoke keys. BYOK charges the user&apos;s provider
            account, not ZORA&apos;s; no free hosted default exists in MVP.
          </p>
        </div>

        <div className="divide-y divide-[#E4D8C8] border border-[#E4D8C8] rounded-2xl">
          {byokKeys.map((key) => (
            <div key={key.id} className="px-4 py-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="font-semibold text-[#2C2621]">
                    {key.label} · {PROVIDER_LABELS[key.provider]}
                  </p>
                  <p className="text-[12px] text-[#6B5F55]">
                    ••••{key.last_four} · {key.encryption_key_version} · Added {key.created_at}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                      key.status === 'ACTIVE'
                        ? 'bg-[#E3EAD8] text-[#263B1E]'
                        : key.status === 'ROTATION_REQUIRED'
                          ? 'bg-[#F5E2B8] text-[#593E0A]'
                          : 'bg-[#F6EFE6] text-[#6B5F55]'
                    }`}
                  >
                    {key.status}
                  </span>
                  {key.status !== 'REVOKED' && (
                    <>
                      <button
                        type="button"
                        disabled={!isAdminOrOwner}
                        onClick={() => {
                          setRotatingId(rotatingId === key.id ? null : key.id);
                          setRotateSecret('');
                        }}
                        className="text-xs font-semibold text-[#593E0A] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Rotate</span>
                      </button>
                      <button
                        type="button"
                        disabled={!isAdminOrOwner}
                        onClick={() => onRevokeByokKey(key.id)}
                        className="text-xs font-semibold text-[#8C2D19] hover:underline cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        Revoke
                      </button>
                    </>
                  )}
                </div>
              </div>

              {rotatingId === key.id && (
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <input
                    type="password"
                    value={rotateSecret}
                    onChange={(e) => setRotateSecret(e.target.value)}
                    placeholder="Paste replacement API key"
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-xs"
                  />
                  <button
                    type="button"
                    disabled={rotateSecret.trim().length < 8}
                    onClick={() => {
                      onRotateByokKey(key.id, rotateSecret.trim());
                      setRotatingId(null);
                      setRotateSecret('');
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#A8442A] text-white font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Save Rotated Key
                  </button>
                </div>
              )}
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
            placeholder="Paste API key (min 8 chars)"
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

      {/* Usage Reservations Ledger (§5.10, §8.3) */}
      <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#2C2621]">
              Usage Reservations &amp; Budget Limits
            </h2>
            <p className="text-xs text-[#6B5F55]">
              Token/request gating is enforced transactionally; cost estimates are display-only.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs tabular-nums">
            <span className="px-3 py-1 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] text-[#2C2621]">
              Tokens: {usedTokensToday.toLocaleString()} /{' '}
              {workspace.daily_token_limit.toLocaleString()} daily
            </span>
            <span className="px-3 py-1 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] text-[#2C2621]">
              Requests: {usedRequestsToday} / {workspace.daily_request_limit} daily
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4D8C8] text-[12px] font-semibold text-[#6B5F55]">
                <th className="py-2.5 pr-4">Date</th>
                <th className="py-2.5 pr-4">Provider / Model</th>
                <th className="py-2.5 pr-4 text-right">Reserved (In/Out/Req)</th>
                <th className="py-2.5 pr-4 text-right">Actual (In/Out)</th>
                <th className="py-2.5 pr-4">Display Note</th>
                <th className="py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4D8C8] tabular-nums">
              {reservations.map((res) => (
                <tr key={res.id}>
                  <td className="py-3 pr-4 text-[#6B5F55]">{res.created_at}</td>
                  <td className="py-3 pr-4 font-medium text-[#2C2621]">
                    {res.provider} · {res.model}{' '}
                    <span className="text-[11px] text-[#6B5F55]">({res.mode})</span>
                  </td>
                  <td className="py-3 pr-4 text-right">
                    {res.reserved_input_tokens} / {res.reserved_output_tokens} /{' '}
                    {res.reserved_requests}
                  </td>
                  <td className="py-3 pr-4 text-right">
                    {res.actual_input_tokens !== null
                      ? `${res.actual_input_tokens} / ${res.actual_output_tokens}`
                      : '—'}
                  </td>
                  <td className="py-3 pr-4 text-[#6B5F55]">
                    {res.estimated_cost_display ?? '—'}
                  </td>
                  <td className="py-3 text-right">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                        res.status === 'SETTLED'
                          ? 'bg-[#E3EAD8] text-[#263B1E]'
                          : 'bg-[#F5E2B8] text-[#593E0A]'
                      }`}
                    >
                      {res.status}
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
