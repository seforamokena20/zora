import { Controller, Get, NotFoundException, Param, Req, UseGuards } from '@nestjs/common';
import { computeGroupedDescriptiveAnalytics, METRIC_DEFINITION_VERSION } from '@zora/domain';
import { AuthorizationService } from '../auth/authorization.service.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';

const MAX_SUMMARY_SNAPSHOTS = 200_000;

@Controller('api/v1/workspaces/:workspaceId/brands/:brandId/analytics')
@UseGuards(ClerkAuthGuard)
export class AnalyticsController {
  constructor(private readonly authorization: AuthorizationService) {}

  @Get('summary')
  async summary(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => {
      const snapshots = await tx.metricSnapshot.findMany({
        where: {
          workspaceId,
          brandId,
          metricKind: { in: ['REACH', 'IMPRESSIONS', 'SAVES', 'INTERACTIONS'] },
          import: { status: 'CONFIRMED' },
        },
        orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
        take: MAX_SUMMARY_SNAPSHOTS + 1,
        select: {
          id: true,
          postId: true,
          observedAt: true,
          windowDays: true,
          snapshotKind: true,
          metricKind: true,
          metricValue: true,
          rawMetric: true,
          post: {
            select: {
              platform: true,
              format: true,
              publishedAt: true,
              tags: {
                where: { status: 'CONFIRMED' },
                select: { pillar: { select: { normalizedName: true } } },
              },
            },
          },
        },
      });
      if (snapshots.length > MAX_SUMMARY_SNAPSHOTS) {
        return {
          computationStatus: 'NOT_COMPUTED',
          errorCode: 'ANALYSIS_BUDGET_EXCEEDED',
          methodVersion: METRIC_DEFINITION_VERSION,
          guidance: ['Narrow the date range or archive old imports before recomputing this summary.'],
        };
      }

      type Accumulator = {
        postId: string;
        platform: string;
        format: string;
        observedAt: string;
        publishedAt: string | null;
        windowKey: string | null;
        denominatorKind: 'REACH' | 'IMPRESSIONS' | null;
        metricKind: 'CUMULATIVE' | 'PER_POST';
        pillars: string[];
        reach: number | null;
        impressions: number | null;
        saves: number | null;
        interactions: number | null;
      };
      const byPostObservation = new Map<string, Accumulator>();
      for (const snapshot of snapshots) {
        const observedAt = snapshot.observedAt.toISOString();
        const metricKind = snapshot.snapshotKind === 'PER_POST' ? 'PER_POST' : 'CUMULATIVE';
        const raw = snapshot.rawMetric && typeof snapshot.rawMetric === 'object' ? snapshot.rawMetric as Record<string, unknown> : {};
        const denominatorKind = raw.denominatorKind === 'REACH' || raw.denominatorKind === 'IMPRESSIONS' ? raw.denominatorKind : null;
        const key = JSON.stringify([snapshot.postId, observedAt, snapshot.windowDays, denominatorKind, metricKind]);
        const current = byPostObservation.get(key) ?? {
          postId: snapshot.postId,
          platform: snapshot.post.platform,
          format: snapshot.post.format ?? 'UNKNOWN',
          observedAt,
          publishedAt: snapshot.post.publishedAt?.toISOString() ?? null,
          windowKey: snapshot.windowDays === null ? null : `${snapshot.windowDays}D`,
          denominatorKind,
          metricKind,
          pillars: snapshot.post.tags.map((tag) => tag.pillar.normalizedName).sort(),
          reach: null,
          impressions: null,
          saves: null,
          interactions: null,
        };
        const value = snapshot.metricValue === null ? null : Number(snapshot.metricValue);
        if (snapshot.metricKind === 'REACH') current.reach = value;
        if (snapshot.metricKind === 'IMPRESSIONS') current.impressions = value;
        if (snapshot.metricKind === 'SAVES') current.saves = value;
        if (snapshot.metricKind === 'INTERACTIONS') current.interactions = value;
        byPostObservation.set(key, current);
      }

      const input = [...byPostObservation.values()].flatMap((item) => {
        const pillars = item.pillars.length > 0 ? item.pillars : [null];
        return pillars.map((pillarKey) => ({
          postId: item.postId,
          platform: item.platform,
          format: item.format,
          pillarKey,
          pillarConfirmed: pillarKey !== null,
          publishedAt: item.publishedAt,
          observedAt: item.observedAt,
          windowKey: item.windowKey,
          denominatorKind: item.denominatorKind,
          metricKind: item.metricKind,
          reach: item.reach,
          impressions: item.impressions,
          saves: item.saves,
          interactions: item.interactions,
        }));
      });
      const groups = computeGroupedDescriptiveAnalytics(input);
      const guidance = groups.length === 0
        ? ['Import comparable post metrics with an explicit observation date, denominator, and window.']
        : [
            ...(groups.some((group) => group.eligibilityCounts.AGE_UNKNOWN > 0)
              ? ['Add publication dates for posts with unknown maturity.'] : []),
            ...(groups.some((group) => group.eligibilityCounts.WINDOW_UNKNOWN > 0)
              ? ['Add a measurement window so snapshots can be compared.'] : []),
            ...(groups.some((group) => group.dataQuality.missingReach > 0 && group.dataQuality.missingImpressions > 0)
              ? ['Collect reach or impressions for every post.'] : []),
            ...(groups.every((group) => group.matureCount < 20)
              ? ['Collect more mature posts in comparable groups before exploratory analysis.'] : []),
          ];
      return {
        computationStatus: 'COMPLETED',
        methodVersion: METRIC_DEFINITION_VERSION,
        groups,
        guidance: guidance.length ? guidance : ['Comparable descriptive data is available.'],
      };
    });
  }
}
