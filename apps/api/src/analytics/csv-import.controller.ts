import {
  BadRequestException,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Body,
  Req,
  UseGuards,
  PayloadTooLargeException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  csvConfirmRequestSchema,
  csvPreviewRequestSchema,
  csvColumnMappingSchema,
} from '@zora/contracts';
import { CSV_IMPORT_MAX_BYTES, CSV_IMPORT_MAX_ROWS, computeEngagementRate, parseCsvMetricNumber, parseCsvText, resolveCsvColumnMapping } from '@zora/domain';
import { AuthorizationService } from '../auth/authorization.service.js';
import { requireAction } from '../auth/policy.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';

const MAPPING_VERSION = 'csv-mapping-v1';
function mappingVersionFor(mapping: CsvColumnMapping): string {
  const canonical = Object.entries(mapping).filter(([, value]) => typeof value === 'string').sort(([a], [b]) => a.localeCompare(b));
  return `${MAPPING_VERSION}:${sha256(JSON.stringify(canonical))}`;
}
const IMPORT_LEASE_MS = 90_000;
type CsvColumnMapping = (typeof csvColumnMappingSchema)['_output'];
type PreviewClaims = {
  jti: string;
  fileSha256: string;
  observedAt: string;
  snapshotKind: 'CUMULATIVE' | 'PER_POST';
  engagementDenominator: 'REACH' | 'IMPRESSIONS';
  mappingVersion: string;
  mapping: CsvColumnMapping;
  workspaceId: string;
  brandId: string;
  actorId: string;
  expiresAt: number;
};

function signingKey(): Buffer {
  const key = process.env.CSV_PREVIEW_SIGNING_KEY;
  if (!key || Buffer.byteLength(key, 'utf8') < 32) {
    throw new InternalServerErrorException('CSV preview signing is not configured.');
  }
  return Buffer.from(key, 'utf8');
}

function signClaims(claims: PreviewClaims): string {
  const encoded = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', signingKey()).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

function verifyClaims(token: string): PreviewClaims {
  const [encoded, supplied, extra] = token.split('.');
  if (!encoded || !supplied || extra) throw new BadRequestException('Invalid preview token.');
  const expected = createHmac('sha256', signingKey()).update(encoded).digest();
  let actual: Buffer;
  try { actual = Buffer.from(supplied, 'base64url'); } catch { throw new BadRequestException('Invalid preview token.'); }
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new BadRequestException('Invalid preview token.');
  }
  let claims: PreviewClaims;
  try { claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PreviewClaims; }
  catch { throw new BadRequestException('Invalid preview token.'); }
  if (!claims || typeof claims.jti !== 'string' || typeof claims.fileSha256 !== 'string' ||
      typeof claims.observedAt !== 'string' || typeof claims.workspaceId !== 'string' ||
      typeof claims.brandId !== 'string' || typeof claims.actorId !== 'string' ||
      typeof claims.expiresAt !== 'number' || !claims.mappingVersion.startsWith(`${MAPPING_VERSION}:`) ||
      (claims.snapshotKind !== 'CUMULATIVE' && claims.snapshotKind !== 'PER_POST') ||
      (claims.engagementDenominator !== 'REACH' && claims.engagementDenominator !== 'IMPRESSIONS') ||
      !claims.mapping || claims.mappingVersion !== mappingVersionFor(claims.mapping) || claims.expiresAt <= Date.now()) {
    throw new ConflictException('PREVIEW_TOKEN_EXPIRED');
  }
  return claims;
}

function sha256(value: Uint8Array | string): string {
  return createHash('sha256').update(value).digest('hex');
}

function rowObject(headers: string[], row: string[]): Record<string, string> {
  return Object.fromEntries(headers.map((header, index) => [header, row[index] ?? '']));
}

function parseOptionalMetric(raw: string | undefined): { value: number | null; issue: string | null } {
  if (raw === undefined) return { value: null, issue: null };
  const parsed = parseCsvMetricNumber(raw);
  return { value: parsed.value, issue: parsed.issue };
}

@Controller('api/v1/workspaces/:workspaceId/brands/:brandId/analytics/imports')
@UseGuards(ClerkAuthGuard)
export class CsvImportController {
  constructor(private readonly authorization: AuthorizationService) {}

  @Post('preview')
  async preview(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = csvPreviewRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid CSV preview request.');
    const input = parsed.data;
    const bytes = Buffer.from(input.csv, 'utf8');
    if (bytes.byteLength > CSV_IMPORT_MAX_BYTES) throw new PayloadTooLargeException('CSV exceeds the 5 MB limit.');
    let csv;
    let mapping: Record<string, number>;
    try {
      csv = parseCsvText(bytes);
      mapping = resolveCsvColumnMapping(csv.headers, input.mapping);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'CSV could not be parsed.');
    }
    const observedAt = new Date(input.observedAt);
    if (observedAt.getTime() > Date.now() + 60_000) {
      throw new BadRequestException('observedAt cannot be in the future.');
    }

    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ role, user }) => {
      requireAction(role, 'WRITE_BRAND');
      const claims: PreviewClaims = {
        jti: randomUUID(),
        fileSha256: sha256(bytes),
        observedAt: observedAt.toISOString(),
        snapshotKind: input.snapshotKind,
        engagementDenominator: input.engagementDenominator,
        mappingVersion: mappingVersionFor(input.mapping),
        mapping: input.mapping,
        workspaceId,
        brandId,
        actorId: user.id,
        expiresAt: Date.now() + 15 * 60_000,
      };
      return {
        fileSha256: claims.fileSha256,
        mappingVersion: claims.mappingVersion,
        observedAt: claims.observedAt,
        snapshotKind: claims.snapshotKind,
        engagementDenominator: claims.engagementDenominator,
        rowCount: csv.rows.length,
        headers: csv.headers,
        resolvedMapping: mapping,
        previewRows: csv.rows.slice(0, 10).map((row) => rowObject(csv.headers, row)),
        previewToken: signClaims(claims),
        expiresAt: new Date(claims.expiresAt).toISOString(),
        warnings: ['Formula-like CSV values remain plain text and are never evaluated.'],
      };
    });
  }

  @Post()
  async confirm(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = csvConfirmRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid CSV confirmation request.');
    const { csv: csvText, previewToken } = parsed.data;
    const claims = verifyClaims(previewToken);
    const bytes = Buffer.from(csvText, 'utf8');
    if (bytes.byteLength > CSV_IMPORT_MAX_BYTES) throw new PayloadTooLargeException('CSV exceeds the 5 MB limit.');
    if (claims.workspaceId !== workspaceId || claims.brandId !== brandId) {
      throw new ConflictException('PREVIEW_FILE_MISMATCH');
    }
    if (sha256(bytes) !== claims.fileSha256) throw new ConflictException('PREVIEW_FILE_MISMATCH');

    const claim = await this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, user, role }) => {
      requireAction(role, 'WRITE_BRAND');
      if (claims.actorId !== user.id) throw new ConflictException('PREVIEW_FILE_MISMATCH');
      const now = new Date();
      const leaseExpiresAt = new Date(now.getTime() + IMPORT_LEASE_MS);
      const existing = await tx.csvImport.findFirst({
        where: { workspaceId, brandId, previewTokenId: claims.jti },
      });
      if (!existing) {
        const duplicate = await tx.csvImport.findFirst({
          where: {
            workspaceId, brandId, status: 'CONFIRMED',
            observedAt: new Date(claims.observedAt), mappingVersion: claims.mappingVersion,
            fileSha256: claims.fileSha256,
          },
          select: { id: true, leaseGeneration: true, status: true },
        });
        if (duplicate) return { ...duplicate, duplicate: true };
        const created = await tx.csvImport.create({
          data: {
            workspaceId, brandId, createdBy: user.id, status: 'PROCESSING',
            observedAt: new Date(claims.observedAt), mappingVersion: claims.mappingVersion,
            fileSha256: claims.fileSha256, previewTokenId: claims.jti,
            rowCount: 0, leaseGeneration: 1n, leaseExpiresAt,
          },
          select: { id: true, leaseGeneration: true, status: true },
        });
        return { ...created, duplicate: false };
      }
      if (existing.status === 'CONFIRMED') return { id: existing.id, leaseGeneration: existing.leaseGeneration, status: existing.status, duplicate: true };
      if (existing.status === 'ARCHIVED') throw new ConflictException('IMPORT_ARCHIVED');
      if (existing.status === 'PROCESSING' && existing.leaseExpiresAt && existing.leaseExpiresAt > now) {
        throw new ConflictException('IMPORT_ALREADY_PROCESSING');
      }
      if (existing.status !== 'FAILED' && existing.status !== 'PROCESSING') {
        throw new ConflictException('IMPORT_CANNOT_BE_RECLAIMED');
      }
      const reclaimed = await tx.csvImport.updateMany({
        where: { id: existing.id, status: existing.status, leaseGeneration: existing.leaseGeneration },
        data: { status: 'PROCESSING', leaseGeneration: { increment: 1n }, leaseExpiresAt, errorCode: null },
      });
      if (reclaimed.count !== 1) throw new ConflictException('IMPORT_LEASE_CLAIM_LOST');
      return { id: existing.id, leaseGeneration: existing.leaseGeneration + 1n, status: 'PROCESSING' as const, duplicate: false };
    });
    if (claim.duplicate) return { importId: claim.id, status: 'CONFIRMED', duplicate: true };

    try {
      const parsedCsv = parseCsvText(bytes);
      const positions = resolveCsvColumnMapping(parsedCsv.headers, claims.mapping);
      if (parsedCsv.rows.length > CSV_IMPORT_MAX_ROWS) throw new RangeError('CSV exceeds the 50,000-row limit.');
      const rows = parsedCsv.rows.map((row, index) => {
        const get = (field: keyof CsvColumnMapping) => {
          const position = positions[field];
          return position === undefined ? undefined : row[position] ?? '';
        };
        const platform = (get('platform') ?? '').trim().toUpperCase();
        const publishedRaw = (get('publishedAt') ?? '').trim();
        const parsedPublishedAt = publishedRaw ? new Date(publishedRaw) : null;
        const publishedAt = parsedPublishedAt && Number.isFinite(parsedPublishedAt.getTime()) ? parsedPublishedAt : null;
        const windowRaw = (get('windowDays') ?? '').trim();
        const windowDaysValue = windowRaw === '' ? null : Number(windowRaw);
        const windowDays = windowDaysValue !== null && Number.isInteger(windowDaysValue) && windowDaysValue > 0 ? windowDaysValue : null;
        const likes = parseOptionalMetric(get('likes'));
        const comments = parseOptionalMetric(get('comments'));
        const shares = parseOptionalMetric(get('shares'));
        const saves = parseOptionalMetric(get('saves'));
        const reach = parseOptionalMetric(get('reach'));
        const impressions = parseOptionalMetric(get('impressions'));
        const metricIssues = [likes, comments, shares, saves, reach, impressions].flatMap((metric) => metric.issue ? [metric.issue] : []);
        const dataQualityIssues = [
          !platform ? 'MISSING_PLATFORM' : null,
          publishedRaw && !publishedAt ? 'INVALID_PUBLISHED_AT' : null,
          !publishedAt ? 'AGE_UNKNOWN' : null,
          windowDays === null ? (windowRaw ? 'INVALID_WINDOW_DAYS' : 'WINDOW_UNKNOWN') : null,
        ].filter((issue): issue is string => Boolean(issue));
        const caption = get('caption') ?? '';
        const format = (get('format') ?? '').trim() || 'UNKNOWN';
        const externalPostId = (get('externalPostId') ?? '').trim() || null;
        const dedupIdentity = externalPostId
          ? `external\0${platform}\0${externalPostId}`
          : `weak\0${platform}\0${publishedAt?.toISOString() ?? publishedRaw}\0${format}\0${caption.trim().toLocaleLowerCase('en-US')}`;
        return {
          rowNumber: index + 1,
          rawRow: rowObject(parsedCsv.headers, row),
          rowHash: sha256(JSON.stringify(row)),
          errorCode: [...dataQualityIssues, ...metricIssues].length ? [...dataQualityIssues, ...metricIssues].join(',') : null,
          metricIssues,
          platform,
          publishedAt,
          windowDays,
          format,
          externalPostId,
          postUrl: (get('postUrl') ?? '').trim() || null,
          caption,
          dedupKey: platform ? sha256(dedupIdentity) : null,
          likes: likes.value, comments: comments.value, shares: shares.value,
          saves: saves.value, reach: reach.value, impressions: impressions.value,
        };
      });

      const firstByDedup = new Map<string, (typeof rows)[number]>();
      for (const row of rows) if (row.dedupKey && !firstByDedup.has(row.dedupKey)) firstByDedup.set(row.dedupKey, row);
      const uniqueRows = [...firstByDedup.values()];
      const batchSize = 500;
      let newPostsCreated = 0;
      await this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, role }) => {
        requireAction(role, 'WRITE_BRAND');
        const current = await tx.csvImport.findFirst({ where: { id: claim.id, status: 'PROCESSING', leaseGeneration: claim.leaseGeneration } });
        if (!current) throw new ConflictException('IMPORT_LEASE_LOST');
        for (let offset = 0; offset < uniqueRows.length; offset += batchSize) {
          const batch = uniqueRows.slice(offset, offset + batchSize);
          const created = await tx.publishedPost.createMany({
            data: batch.map((row) => ({
              workspaceId, brandId, platform: row.platform, externalPostId: row.externalPostId,
              dedupKey: row.dedupKey!, postUrl: row.postUrl, caption: row.caption,
              format: row.format, publishedAt: row.publishedAt,
            })),
            skipDuplicates: true,
          });
          newPostsCreated += created.count;
        }
        const postIdByKey = new Map<string, string>();
        for (let offset = 0; offset < uniqueRows.length; offset += batchSize) {
          const keys = uniqueRows.slice(offset, offset + batchSize).map((row) => row.dedupKey!);
          const posts = await tx.publishedPost.findMany({
            where: { workspaceId, brandId, dedupKey: { in: keys } }, select: { id: true, dedupKey: true },
          });
          for (const post of posts) postIdByKey.set(post.dedupKey, post.id);
        }
        const rowRecords = rows.map((row) => {
          const first = row.dedupKey ? firstByDedup.get(row.dedupKey) : undefined;
          const duplicate = Boolean(row.dedupKey && first && first.rowNumber !== row.rowNumber);
          return {
            workspaceId, brandId, importId: claim.id, rowNumber: row.rowNumber,
            rowHash: row.rowHash, rawRow: row.rawRow as never,
            postId: row.dedupKey ? postIdByKey.get(row.dedupKey) ?? null : null,
            errorCode: duplicate ? 'DUPLICATE_POST_ROW' : row.errorCode,
          };
        });
        for (let offset = 0; offset < rowRecords.length; offset += batchSize) {
          await tx.csvImportRow.createMany({ data: rowRecords.slice(offset, offset + batchSize) });
        }

        const snapshotRecords: Array<{
          workspaceId: string; brandId: string; postId: string; importId: string;
          observedAt: Date; windowDays: number | null; snapshotKind: string; metricKind: string; metricValue: number | null;
          numerator: number | null; denominator: number | null; rawMetric: Record<string, unknown>;
          definitionVersion: string;
        }> = [];
        for (const row of uniqueRows) {
          if (!row.dedupKey || !row.publishedAt) continue;
          const postId = postIdByKey.get(row.dedupKey);
          if (!postId) continue;
          const interactions = row.likes !== null && row.comments !== null && row.shares !== null && row.saves !== null
            ? row.likes + row.comments + row.shares + row.saves : null;
          const engagement = computeEngagementRate({
            likes: row.likes, comments: row.comments, shares: row.shares, saves: row.saves,
            reach: row.reach, impressions: row.impressions,
          }, claims.engagementDenominator);
          const metricEntries: Array<[string, number | null, number | null, number | null]> = [
            ['LIKES', row.likes, null, null], ['COMMENTS', row.comments, null, null],
            ['SHARES', row.shares, null, null], ['SAVES', row.saves, null, null],
            ['REACH', row.reach, null, null], ['IMPRESSIONS', row.impressions, null, null],
            ['INTERACTIONS', interactions, null, null],
            ['ENGAGEMENT_RATE', engagement.value, engagement.numerator, engagement.denominator],
          ];
          for (const [metricKind, metricValue, numerator, metricDenominator] of metricEntries) {
            snapshotRecords.push({
              workspaceId, brandId, postId, importId: claim.id,
              observedAt: new Date(claims.observedAt), windowDays: row.windowDays,
              snapshotKind: claims.snapshotKind, metricKind, metricValue, numerator, denominator: metricDenominator,
              rawMetric: { likes: row.likes, comments: row.comments, shares: row.shares, saves: row.saves, reach: row.reach, impressions: row.impressions, denominatorKind: claims.engagementDenominator },
              definitionVersion: 'metric-def-v2',
            });
          }
        }
        for (let offset = 0; offset < snapshotRecords.length; offset += batchSize) {
          await tx.metricSnapshot.createMany({ data: snapshotRecords.slice(offset, offset + batchSize) as never });
        }
        const finalized = await tx.csvImport.updateMany({
          where: { id: claim.id, status: 'PROCESSING', leaseGeneration: claim.leaseGeneration },
          data: { status: 'CONFIRMED', rowCount: rows.length, confirmedAt: new Date(), leaseExpiresAt: null },
        });
        if (finalized.count !== 1) throw new ConflictException('IMPORT_LEASE_LOST');
      });

      const invalidRows = rows.filter((row) => row.errorCode !== null).length;
      const ageUnknownRows = rows.filter((row) => !row.publishedAt).length;
      const windowUnknownRows = rows.filter((row) => row.windowDays === null).length;
      const weakDedupRows = rows.filter((row) => row.dedupKey && !row.externalPostId).length;
      return {
        importId: claim.id,
        status: 'CONFIRMED',
        rowCount: rows.length,
        distinctPosts: uniqueRows.length,
        newPostsCreated,
        invalidRows,
        ageUnknownRows,
        windowUnknownRows,
        weakDedupWarning: weakDedupRows > 0,
        weakDedupRows,
      };
    } catch (error) {
      const errorCode = error instanceof ConflictException ? 'IMPORT_LEASE_LOST' : 'IMPORT_PROCESSING_FAILED';
      await this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, role }) => {
        requireAction(role, 'WRITE_BRAND');
        await tx.csvImport.updateMany({
          where: { id: claim.id, status: 'PROCESSING', leaseGeneration: claim.leaseGeneration },
          data: { status: 'FAILED', errorCode, leaseExpiresAt: null },
        });
      }).catch(() => undefined);
      throw error;
    }
  }

  @Get()
  async listImports(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => tx.csvImport.findMany({
      where: { workspaceId, brandId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true, status: true, observedAt: true, mappingVersion: true, rowCount: true,
        errorCode: true, createdAt: true, confirmedAt: true,
      },
    }));
  }

  @Get(':importId')
  async getImport(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('importId') importId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => {
      const imported = await tx.csvImport.findFirst({
        where: { id: importId, workspaceId, brandId },
        select: { id: true, status: true, observedAt: true, rowCount: true, errorCode: true, createdAt: true, confirmedAt: true },
      });
      if (!imported) throw new NotFoundException();
      const invalidRows = await tx.csvImportRow.count({ where: { importId, workspaceId, brandId, errorCode: { not: null } } });
      return { ...imported, invalidRows };
    });
  }

  @Post(':importId/archive')
  async archiveImport(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('importId') importId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, role }) => {
      requireAction(role, 'WRITE_BRAND');
      const archived = await tx.csvImport.updateMany({
        where: { id: importId, workspaceId, brandId, status: 'CONFIRMED' },
        data: { status: 'ARCHIVED' },
      });
      if (archived.count !== 1) throw new NotFoundException();
      return { id: importId, status: 'ARCHIVED' };
    });
  }
}
