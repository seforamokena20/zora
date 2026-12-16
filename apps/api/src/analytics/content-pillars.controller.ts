import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { contentPillarRequestSchema, postPillarTagRequestSchema } from '@zora/contracts';
import { AuthorizationService } from '../auth/authorization.service.js';
import { requireAction } from '../auth/policy.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';

function normalizePillarName(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ');
}

@Controller('api/v1/workspaces/:workspaceId/brands/:brandId')
@UseGuards(ClerkAuthGuard)
export class ContentPillarsController {
  constructor(private readonly authorization: AuthorizationService) {}

  @Get('content-pillars')
  async list(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => tx.contentPillar.findMany({
      where: { workspaceId, brandId },
      orderBy: { normalizedName: 'asc' },
    }));
  }

  @Post('content-pillars')
  async create(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = contentPillarRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid content pillar.');
    return this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, role }) => {
      requireAction(role, 'WRITE_BRAND');
      try {
        return await tx.contentPillar.create({
          data: {
            workspaceId, brandId, name: parsed.data.name,
            normalizedName: normalizePillarName(parsed.data.name),
            description: parsed.data.description ?? null,
          },
        });
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
          throw new ConflictException('CONTENT_PILLAR_ALREADY_EXISTS');
        }
        throw error;
      }
    });
  }

  @Get('posts')
  async listPosts(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => tx.publishedPost.findMany({
      where: { workspaceId, brandId },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
      select: {
        id: true, platform: true, format: true, externalPostId: true, caption: true,
        publishedAt: true, createdAt: true,
        tags: {
          select: {
            status: true, source: true,
            pillar: { select: { id: true, name: true } },
          },
        },
      },
    }));
  }

  @Get('posts/:postId/pillar-tags')
  async listPostTags(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('postId') postId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => {
      const post = await tx.publishedPost.findFirst({ where: { id: postId, workspaceId, brandId }, select: { id: true } });
      if (!post) throw new NotFoundException();
      return tx.postPillarTag.findMany({
        where: { workspaceId, brandId, postId },
        include: { pillar: { select: { id: true, name: true, normalizedName: true } } },
      });
    });
  }

  @Post('posts/:postId/pillar-tags')
  async addTag(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('postId') postId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = postPillarTagRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid post pillar tag.');
    return this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, role }) => {
      requireAction(role, 'WRITE_BRAND');
      const post = await tx.publishedPost.findFirst({ where: { id: postId, workspaceId, brandId }, select: { id: true } });
      const pillar = await tx.contentPillar.findFirst({ where: { id: parsed.data.pillarId, workspaceId, brandId }, select: { id: true } });
      if (!post || !pillar) throw new NotFoundException();
      const humanConfirmed = parsed.data.source === 'USER';
      try {
        return await tx.postPillarTag.create({
          data: {
            workspaceId, brandId, postId, pillarId: pillar.id,
            status: humanConfirmed ? 'CONFIRMED' : 'PENDING',
            source: parsed.data.source,
            decidedAt: humanConfirmed ? new Date() : null,
          },
        });
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
          throw new ConflictException('POST_PILLAR_TAG_ALREADY_EXISTS');
        }
        throw error;
      }
    });
  }

  @Post('posts/:postId/pillar-tags/:pillarId/confirm')
  async confirmTag(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('postId') postId: string,
    @Param('pillarId') pillarId: string,
  ) {
    return this.decideTag(request, workspaceId, brandId, postId, pillarId, 'CONFIRMED');
  }

  @Post('posts/:postId/pillar-tags/:pillarId/reject')
  async rejectTag(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('postId') postId: string,
    @Param('pillarId') pillarId: string,
  ) {
    return this.decideTag(request, workspaceId, brandId, postId, pillarId, 'REJECTED');
  }

  private async decideTag(
    request: ClerkRequest,
    workspaceId: string,
    brandId: string,
    postId: string,
    pillarId: string,
    status: 'CONFIRMED' | 'REJECTED',
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, role }) => {
      requireAction(role, 'WRITE_BRAND');
      const result = await tx.postPillarTag.updateMany({
        where: { workspaceId, brandId, postId, pillarId, status: 'PENDING' },
        data: { status, decidedAt: new Date() },
      });
      if (result.count !== 1) throw new NotFoundException();
      return { postId, pillarId, status };
    });
  }
}
