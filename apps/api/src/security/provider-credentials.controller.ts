import {
  Body, Controller, Delete, Get, NotFoundException, Param, Post,
  Req, UseGuards, BadRequestException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { providerCredentialCreateRequestSchema, providerCredentialRotateRequestSchema } from '@zora/contracts';
import { AuthorizationService } from '../auth/authorization.service.js';
import { requireAction } from '../auth/policy.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';
import { ProviderCredentialCryptoService } from './provider-credential-crypto.service.js';

type ProviderKey = 'OPENAI' | 'GOOGLE_GEMINI' | 'ANTHROPIC';
const bytes = (value: Uint8Array): Uint8Array<ArrayBuffer> => Uint8Array.from(value);

function safeCredential(credential: {
  id: string; provider: string; label: string; lastFour: string | null; status: string;
  createdAt: Date; updatedAt: Date; revokedAt: Date | null;
}) {
  return {
    id: credential.id,
    provider: credential.provider,
    label: credential.label,
    lastFour: credential.lastFour,
    status: credential.status,
    createdAt: credential.createdAt,
    updatedAt: credential.updatedAt,
    revokedAt: credential.revokedAt,
  };
}

@Controller('api/v1/workspaces/:workspaceId/provider-credentials')
@UseGuards(ClerkAuthGuard)
export class ProviderCredentialsController {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly crypto: ProviderCredentialCryptoService,
  ) {}

  @Get()
  list(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withWorkspace(actor.userId, workspaceId, async ({ tx, role }) => {
      requireAction(role, 'MANAGE_CREDENTIALS');
      const credentials = await tx.providerCredential.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true, provider: true, label: true, lastFour: true, status: true,
          createdAt: true, updatedAt: true, revokedAt: true,
        },
      });
      return credentials.map(safeCredential);
    });
  }

  @Post()
  async create(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = providerCredentialCreateRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid provider credential.');
    const id = randomUUID();
    return this.authorization.withWorkspaceWrite(actor.userId, workspaceId, async ({ tx, user, role }) => {
      requireAction(role, 'MANAGE_CREDENTIALS');
      const encrypted = this.crypto.encrypt(parsed.data.apiKey, {
        workspaceId, credentialId: id, provider: parsed.data.provider as ProviderKey,
      });
      const credential = await tx.providerCredential.create({
        data: {
          id, workspaceId, createdBy: user.id, provider: parsed.data.provider,
          label: parsed.data.label, keyCiphertext: bytes(encrypted.ciphertext), nonce: bytes(encrypted.nonce),
          authTag: bytes(encrypted.authTag), wrappedDek: bytes(encrypted.wrappedDek),
          encryptionKeyVersion: encrypted.keyVersion, lastFour: encrypted.lastFour,
        },
        select: {
          id: true, provider: true, label: true, lastFour: true, status: true,
          createdAt: true, updatedAt: true, revokedAt: true,
        },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId, actorType: 'USER', actorId: user.id, action: 'PROVIDER_CREDENTIAL_CREATED',
          resourceType: 'PROVIDER_CREDENTIAL', resourceId: id,
          metadata: { provider: parsed.data.provider, label: parsed.data.label, lastFour: encrypted.lastFour },
        },
      });
      return safeCredential(credential);
    });
  }

  @Post(':credentialId/rotate')
  async rotate(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('credentialId') credentialId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = providerCredentialRotateRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid provider credential rotation.');
    const newId = randomUUID();
    return this.authorization.withWorkspaceWrite(actor.userId, workspaceId, async ({ tx, user, role }) => {
      requireAction(role, 'MANAGE_CREDENTIALS');
      const old = await tx.providerCredential.findFirst({ where: { id: credentialId, workspaceId, status: 'ACTIVE' } });
      if (!old) throw new NotFoundException();
      const encrypted = this.crypto.encrypt(parsed.data.apiKey, {
        workspaceId, credentialId: newId, provider: old.provider as ProviderKey,
      });
      await tx.providerCredential.update({
        where: { id: old.id }, data: { status: 'REVOKED', revokedAt: new Date() },
      });
      const replacement = await tx.providerCredential.create({
        data: {
          id: newId, workspaceId, createdBy: user.id, provider: old.provider, label: old.label,
          keyCiphertext: bytes(encrypted.ciphertext), nonce: bytes(encrypted.nonce), authTag: bytes(encrypted.authTag),
          wrappedDek: bytes(encrypted.wrappedDek), encryptionKeyVersion: encrypted.keyVersion,
          lastFour: encrypted.lastFour,
        },
        select: {
          id: true, provider: true, label: true, lastFour: true, status: true,
          createdAt: true, updatedAt: true, revokedAt: true,
        },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId, actorType: 'USER', actorId: user.id, action: 'PROVIDER_CREDENTIAL_ROTATED',
          resourceType: 'PROVIDER_CREDENTIAL', resourceId: newId,
          metadata: { provider: old.provider, replacesCredentialId: old.id, lastFour: encrypted.lastFour },
        },
      });
      return safeCredential(replacement);
    });
  }

  @Delete(':credentialId')
  async revoke(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('credentialId') credentialId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withWorkspaceWrite(actor.userId, workspaceId, async ({ tx, user, role }) => {
      requireAction(role, 'MANAGE_CREDENTIALS');
      const updated = await tx.providerCredential.updateMany({
        where: { id: credentialId, workspaceId, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: new Date() },
      });
      if (updated.count !== 1) throw new NotFoundException();
      await tx.auditEvent.create({
        data: {
          workspaceId, actorType: 'USER', actorId: user.id, action: 'PROVIDER_CREDENTIAL_REVOKED',
          resourceType: 'PROVIDER_CREDENTIAL', resourceId: credentialId, metadata: {},
        },
      });
      return { id: credentialId, status: 'REVOKED' as const };
    });
  }
}
