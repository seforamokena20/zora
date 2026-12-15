import 'reflect-metadata';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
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
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { database, WorkspaceAccessDeniedError } from '@zora/db';
import {
  createBrandRequestSchema,
  createWorkspaceRequestSchema,
  updateBrandRequestSchema,
  updateWorkspaceRequestSchema,
} from '@zora/contracts';
import { AuthorizationService } from './auth/authorization.service.js';
import { ClerkAuthGuard, type ClerkRequest } from './auth/clerk-auth.guard.js';
import { CsvImportController } from './analytics/csv-import.controller.js';
import { AnalyticsController } from './analytics/analytics.controller.js';
import { AnalysisResultsController } from './analytics/analysis-results.controller.js';
import { ExperimentsController } from './experiments/experiments.controller.js';
import { ContentPillarsController } from './analytics/content-pillars.controller.js';
import { ApprovalsController } from './approvals/approvals.controller.js';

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

function requireWriter(role: string): void {
  if (role !== 'OWNER' && role !== 'ADMIN' && role !== 'EDITOR') {
    throw new ForbiddenException();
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
    return hideWorkspaceAccess(() => this.authorization.withWorkspace(
      actor.userId,
      workspaceId,
      async ({ tx, role }) => {
        if (role !== 'OWNER' && role !== 'ADMIN') throw new ForbiddenException();
        const workspace = await tx.workspace.update({
          where: { id: workspaceId },
          data: parsed.data,
          select: { id: true, name: true, slug: true, kind: true, createdAt: true },
        });
        return { ...workspace, role };
      },
    ));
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
    return hideWorkspaceAccess(() => this.authorization.withWorkspace(
      actor.userId,
      workspaceId,
      async ({ tx, role }) => {
        requireWriter(role);
        return tx.brand.create({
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
    return hideWorkspaceAccess(() => this.authorization.withBrand(
      actor.userId,
      workspaceId,
      brandId,
      async ({ tx, role }) => {
        requireWriter(role);
        return tx.brand.update({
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
    return hideWorkspaceAccess(() => this.authorization.withBrand(
      actor.userId,
      workspaceId,
      brandId,
      async ({ tx, role }) => {
        requireWriter(role);
        await tx.brand.update({ where: { id: brandId }, data: { status: 'ARCHIVED' } });
        return { id: brandId, status: 'ARCHIVED' as const };
      },
    ));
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
  controllers: [HealthController, MeController, WorkspaceController, CsvImportController, AnalyticsController, AnalysisResultsController, ExperimentsController, ContentPillarsController, ApprovalsController],
  providers: [ClerkAuthGuard, AuthorizationService],
})
class ApiModule {}

const app = await NestFactory.create<NestExpressApplication>(ApiModule, { bodyParser: false });
app.useBodyParser('json', { limit: '6mb' });
app.enableShutdownHooks();
await database.$connect();
await app.listen(
  Number(process.env.PORT ?? 4000),
  process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
);
