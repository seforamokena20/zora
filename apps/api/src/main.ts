import 'reflect-metadata';
import {
  ArgumentsHost,
  BadRequestException,
  Body,
  Catch,
  ConflictException,
  Controller,
  Delete,
  ExceptionFilter,
  Get,
  Inject,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { APP_INTERCEPTOR, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { database, WorkspaceAccessDeniedError } from '@zora/db';
import {
  createBrandRequestSchema,
  createWorkspaceRequestSchema,
  deleteWorkspaceRequestSchema,
  updateWorkspaceAiRequestSchema,
  updateBrandRequestSchema,
  updateWorkspaceRequestSchema,
} from '@zora/contracts';
import { AuthorizationService } from './auth/authorization.service.js';
import { requireAction } from './auth/policy.js';
import { ClerkAuthGuard, type ClerkRequest } from './auth/clerk-auth.guard.js';
import { CsvImportController } from './analytics/csv-import.controller.js';
import { AnalyticsController } from './analytics/analytics.controller.js';
import { AnalysisResultsController } from './analytics/analysis-results.controller.js';
import { ExperimentsController } from './experiments/experiments.controller.js';
import { ContentPillarsController } from './analytics/content-pillars.controller.js';
import { ApprovalsController } from './approvals/approvals.controller.js';
import { BrandMemoryController } from './brands/brand-memory.controller.js';
import { ProviderCredentialsController } from './security/provider-credentials.controller.js';
import { ProviderCredentialCryptoService } from './security/provider-credential-crypto.service.js';
import { ProviderAdapterService } from './security/provider-adapter.service.js';
import { StrategiesController } from './strategies/strategies.controller.js';
import { WorkspaceMembersController } from './workspaces/members.controller.js';
import { IdempotencyInterceptor } from './idempotency/idempotency.interceptor.js';
import { IdempotencyService } from './idempotency/idempotency.service.js';

function requestActor(request: ClerkRequest): { userId: string; sessionId?: string } {
  if (!request.clerk) throw new NotFoundException();
  return request.clerk;
}

async function hideWorkspaceAccess<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof WorkspaceAccessDeniedError) throw new NotFoundException();
    throw error;
  }
}

@Controller('api/v1')
class MeController {
  constructor(@Inject(AuthorizationService) private readonly authorization: AuthorizationService) {}

  @Get('me')
  @UseGuards(ClerkAuthGuard)
  me(@Req() request: ClerkRequest) {
    const actor = requestActor(request);
    return this.authorization.withActor(actor.userId, async ({ user }) => ({
      userId: user.id,
      sessionId: actor.sessionId ?? null,
    }));
  }
}

@Controller('api/v1/workspaces')
@UseGuards(ClerkAuthGuard)
class WorkspaceController {
  constructor(@Inject(AuthorizationService) private readonly authorization: AuthorizationService) {}

  @Get()
  list(@Req() request: ClerkRequest) {
    const actor = requestActor(request);
    return this.authorization.withActor(actor.userId, async ({ tx, user }) => {
      const memberships = await tx.workspaceMember.findMany({
        where: { userId: user.id, status: 'ACTIVE' },
        select: {
          role: true,
          workspace: {
            select: { id: true, name: true, slug: true, kind: true, createdAt: true },
          },
        },
        orderBy: { joinedAt: 'asc' },
      });
      return memberships.map(({ role, workspace }) => ({ ...workspace, role }));
    });
  }

  @Post()
  create(@Req() request: ClerkRequest, @Body() body: unknown) {
    const actor = requestActor(request);
    const parsed = createWorkspaceRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid workspace request.');
    const { name } = parsed.data;
    const baseSlug = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 45) || 'workspace';
    const slug = `${baseSlug}-${randomUUID().slice(0, 8)}`;
    return this.authorization.withActor(actor.userId, async ({ tx, user }) => {
      const workspace = await tx.workspace.create({
        data: { name, slug, kind: 'CUSTOMER', createdBy: user.id },
        select: { id: true, name: true, slug: true, kind: true, createdAt: true },
      });
      const membership = await tx.workspaceMember.create({
        data: { workspaceId: workspace.id, userId: user.id, role: 'OWNER', status: 'ACTIVE' },
        select: { role: true },
      });
      return { ...workspace, role: membership.role };
    });
  }

  @Patch(':workspaceId')
  update(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
  ) {
    const actor = requestActor(request);
    const parsed = updateWorkspaceRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid workspace request.');
    return hideWorkspaceAccess(() => this.authorization.withWorkspaceWrite(
      actor.userId,
      workspaceId,
      async ({ tx, user, role }) => {
        requireAction(role, 'MANAGE_SETTINGS');
        const workspace = await tx.workspace.update({
          where: { id: workspaceId },
          data: parsed.data,
          select: { id: true, name: true, slug: true, kind: true, createdAt: true },
        });
        return { ...workspace, role };
      },
    ));
  }

  @Patch(':workspaceId/ai-settings')
  updateAiSettings(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const actor = requestActor(request);
    const parsed = updateWorkspaceAiRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid workspace AI settings.');
    return hideWorkspaceAccess(() => this.authorization.withWorkspaceWrite(actor.userId, workspaceId, async ({ tx, user, role }) => {
      requireAction(role, 'MANAGE_SETTINGS');
      const workspace = await tx.workspace.update({ where: { id: workspaceId }, data: { aiEnabled: parsed.data.aiEnabled }, select: { id: true, aiEnabled: true } });
      await tx.auditEvent.create({ data: {
        workspaceId, actorType: 'USER', actorId: user.id, action: 'WORKSPACE_AI_SETTINGS_UPDATED',
        resourceType: 'WORKSPACE', resourceId: workspaceId, metadata: { aiEnabled: workspace.aiEnabled },
      } });
      return workspace;
    }));
  }

  @Post(':workspaceId/deletion')
  startDeletion(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const actor = requestActor(request);
    const parsed = deleteWorkspaceRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid workspace deletion request.');
    return hideWorkspaceAccess(() => this.authorization.withWorkspace(actor.userId, workspaceId, async ({ tx, user, role }) => {
      requireAction(role, 'DELETE_WORKSPACE');
      const workspace = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { name: true, status: true } });
      if (!workspace || workspace.name !== parsed.data.confirmationName || workspace.status !== 'ACTIVE') throw new ConflictException('WORKSPACE_DELETION_CONFIRMATION_FAILED');
      const transition = await tx.workspace.updateMany({
        where: { id: workspaceId, name: parsed.data.confirmationName, status: 'ACTIVE' },
        data: { status: 'DELETING', aiEnabled: false, writeGeneration: { increment: 1 }, deletionStartedAt: new Date() },
      });
      if (transition.count !== 1) throw new ConflictException('WORKSPACE_DELETION_ALREADY_STARTED');
      await tx.providerCredential.updateMany({ where: { workspaceId, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: new Date() } });
      await tx.auditEvent.create({ data: {
        workspaceId, actorType: 'USER', actorId: user.id, action: 'WORKSPACE_DELETION_STARTED',
        resourceType: 'WORKSPACE', resourceId: workspaceId, metadata: { contentErasurePending: true },
      } });
      return { id: workspaceId, status: 'DELETING' as const, message: 'Writes are fenced and provider credentials are revoked. Tenant content erasure must complete before DELETED.' };
    }));
  }

  @Get(':workspaceId/brands')
  listBrands(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string) {
    const actor = requestActor(request);
    return hideWorkspaceAccess(() => this.authorization.withWorkspace(
      actor.userId,
      workspaceId,
      async ({ tx }) => tx.brand.findMany({
        where: { workspaceId, status: 'ACTIVE' },
        select: {
          id: true,
          workspaceId: true,
          name: true,
          industry: true,
          description: true,
          websiteUrl: true,
          timezone: true,
          primaryLanguage: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    ));
  }

  @Post(':workspaceId/brands')
  createBrand(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown,
  ) {
    const actor = requestActor(request);
    const parsed = createBrandRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid brand request.');
    const {
      name,
      industry,
      description,
      websiteUrl = null,
      timezone = 'UTC',
      primaryLanguage = 'en',
    } = parsed.data;
    return hideWorkspaceAccess(() => this.authorization.withWorkspaceWrite(
      actor.userId,
      workspaceId,
      async ({ tx, user, role }) => {
        requireAction(role, 'WRITE_BRAND');
        const brand = await tx.brand.create({
          data: { workspaceId, name, industry, description, websiteUrl, timezone, primaryLanguage },
          select: {
            id: true,
            workspaceId: true,
            name: true,
            industry: true,
            description: true,
            websiteUrl: true,
            timezone: true,
            primaryLanguage: true,
            createdAt: true,
            updatedAt: true,
          },
        });
        const fact = await tx.brandFact.create({
          data: {
            workspaceId, brandId: brand.id, factKey: 'brand_profile',
            value: { name, industry, description, websiteUrl, timezone, primaryLanguage },
            provenance: 'USER_PROFILE', verificationStatus: 'CONFIRMED', createdBy: user.id,
          },
          select: { id: true },
        });
        const memory = await tx.brandMemoryVersion.create({
          data: {
            workspaceId, brandId: brand.id, version: 1, source: 'USER_PROFILE',
            changeSummary: 'Initial brand profile confirmed by workspace member.', createdBy: user.id,
          },
          select: { id: true, version: true },
        });
        await tx.memoryVersionFact.create({
          data: { workspaceId, brandId: brand.id, memoryVersionId: memory.id, factId: fact.id },
        });
        await tx.auditEvent.create({
          data: {
            workspaceId, brandId: brand.id, actorType: 'USER', actorId: user.id,
            action: 'BRAND_CREATED', resourceType: 'BRAND', resourceId: brand.id,
            metadata: { initialMemoryVersion: 1 },
          },
        });
        return brand;
      },
    ));
  }

  @Get(':workspaceId/brands/:brandId')
  getBrand(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
  ) {
    const actor = requestActor(request);
    return hideWorkspaceAccess(() => this.authorization.withBrand(
      actor.userId,
      workspaceId,
      brandId,
      async ({ tx }) => tx.brand.findFirst({
        where: { id: brandId, workspaceId, status: 'ACTIVE' },
        select: {
          id: true,
          workspaceId: true,
          name: true,
          industry: true,
          description: true,
          websiteUrl: true,
          timezone: true,
          primaryLanguage: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ));
  }

  @Patch(':workspaceId/brands/:brandId')
  updateBrand(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    const actor = requestActor(request);
    const parsed = updateBrandRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid brand request.');
    return hideWorkspaceAccess(() => this.authorization.withBrandWrite(
      actor.userId,
      workspaceId,
      brandId,
      async ({ tx, user, role }) => {
        requireAction(role, 'WRITE_BRAND');
        const updated = await tx.brand.update({
          where: { id: brandId },
          data: parsed.data,
          select: {
            id: true,
            workspaceId: true,
            name: true,
            industry: true,
            description: true,
            websiteUrl: true,
            timezone: true,
            primaryLanguage: true,
            createdAt: true,
            updatedAt: true,
          },
        });
        const latestMemory = await tx.brandMemoryVersion.findFirst({
          where: { workspaceId, brandId }, orderBy: { version: 'desc' },
          select: { version: true, factLinks: { where: { fact: { factKey: 'brand_profile' } }, select: { factId: true } } },
        });
        const previousFactId = latestMemory?.factLinks[0]?.factId;
        const fact = await tx.brandFact.create({
          data: {
            workspaceId, brandId, factKey: 'brand_profile',
            value: {
              name: updated.name, industry: updated.industry, description: updated.description,
              websiteUrl: updated.websiteUrl, timezone: updated.timezone, primaryLanguage: updated.primaryLanguage,
            },
            provenance: 'USER_EDIT', verificationStatus: 'CONFIRMED', createdBy: user.id,
            supersedesFactId: previousFactId, validFrom: new Date(),
          },
          select: { id: true },
        });
        const memory = await tx.brandMemoryVersion.create({
          data: {
            workspaceId, brandId, version: (latestMemory?.version ?? 0) + 1, source: 'USER_EDIT',
            changeSummary: 'Brand profile updated by workspace member.', createdBy: user.id,
          },
          select: { id: true, version: true },
        });
        const factIds = new Set(latestMemory?.factLinks.map(({ factId }) => factId) ?? []);
        if (previousFactId) factIds.delete(previousFactId);
        factIds.add(fact.id);
        await tx.memoryVersionFact.createMany({ data: [...factIds].map((factId) => ({ workspaceId, brandId, memoryVersionId: memory.id, factId })) });
        await tx.auditEvent.create({ data: {
          workspaceId, brandId, actorType: 'USER', actorId: user.id, action: 'BRAND_PROFILE_UPDATED',
          resourceType: 'BRAND_FACT', resourceId: fact.id, metadata: { memoryVersion: memory.version },
        } });
        return { ...updated, memoryVersion: memory.version };
      },
    ));
  }

  @Delete(':workspaceId/brands/:brandId')
  archiveBrand(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
  ) {
    const actor = requestActor(request);
    return hideWorkspaceAccess(() => this.authorization.withBrandWrite(
      actor.userId,
      workspaceId,
      brandId,
      async ({ tx, role }) => {
        requireAction(role, 'DELETE_BRAND');
        await tx.brand.update({ where: { id: brandId }, data: { status: 'ARCHIVED' } });
        return { id: brandId, status: 'ARCHIVED' as const };
      },
    ));
  }
}

@Catch(WorkspaceAccessDeniedError)
class WorkspaceAccessDeniedFilter implements ExceptionFilter {
  catch(_exception: WorkspaceAccessDeniedError, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    const notFound = new NotFoundException();
    response.status(notFound.getStatus()).json(notFound.getResponse());
  }
}

@Controller()
class HealthController {
  @Get('health')
  health() {
    return { status: 'ok' };
  }
}

@Module({
  controllers: [HealthController, MeController, WorkspaceController, CsvImportController, AnalyticsController, AnalysisResultsController, ExperimentsController, ContentPillarsController, ApprovalsController, BrandMemoryController, ProviderCredentialsController, StrategiesController, WorkspaceMembersController],
  providers: [
    ClerkAuthGuard,
    AuthorizationService,
    ProviderCredentialCryptoService,
    ProviderAdapterService,
    IdempotencyService,
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
})
class ApiModule {}

const app = await NestFactory.create<NestExpressApplication>(ApiModule, { bodyParser: false });
const corsOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
if (corsOrigins.length > 0) {
  app.enableCors({
    origin: corsOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['authorization', 'content-type', 'idempotency-key'],
  });
}
app.useBodyParser('json', { limit: '6mb' });
app.useGlobalFilters(new WorkspaceAccessDeniedFilter());
app.enableShutdownHooks();
await database.$connect();
await app.listen(
  Number(process.env.PORT ?? 4000),
  process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
);
