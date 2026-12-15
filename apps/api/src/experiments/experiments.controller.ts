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
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { bindExperimentPostRequestSchema, createExperimentRequestSchema, experimentOutcomeRequestSchema } from '@zora/contracts';
import { planExperimentSampleSize, runExploratoryLocationShift, evaluatePostMaturity } from '@zora/domain';
import { AuthorizationService } from '../auth/authorization.service.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';

function requireWriter(role: string): void {
  if (role !== 'OWNER' && role !== 'ADMIN' && role !== 'EDITOR') throw new ForbiddenException();
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  const result = [...items];
  let state = seed >>> 0;
  const random = () => {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

@Controller('api/v1/workspaces/:workspaceId/brands/:brandId/experiments')
@UseGuards(ClerkAuthGuard)
export class ExperimentsController {
  constructor(private readonly authorization: AuthorizationService) {}

  @Post()
  async create(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = createExperimentRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid experiment design.');
    const input = parsed.data;
    const plan = planExperimentSampleSize({
      baselineRateFraction: input.baselineRateFraction,
      mdeRelativePct: input.mdeRelativePct,
      weeklySlots: input.weeklySlots,
      maxWeeksHorizon: input.maxWeeksHorizon,
    });
    const designStatus = plan.designStatus === 'ESTIMABLE' && plan.totalRequiredN !== null && input.plannedSlots < plan.totalRequiredN
      ? 'INCONCLUSIVE' : plan.designStatus;
    const planner = {
      ...plan,
      designStatus,
      requestedSlotCount: input.plannedSlots,
      reason: designStatus === 'INCONCLUSIVE' && plan.designStatus === 'ESTIMABLE' && input.plannedSlots < (plan.totalRequiredN ?? Infinity)
        ? `The requested ${input.plannedSlots} slots are below the ${plan.totalRequiredN} planned observations required by the design.`
        : plan.reason,
    };
    const seed = randomBytes(4).readUInt32BE(0);
    const experimentId = randomUUID();
    const variantRows = input.variants.map((variant) => ({ id: randomUUID(), ...variant }));
    const control = variantRows.find((variant) => variant.isControl)!;
    const treatment = variantRows.find((variant) => !variant.isControl)!;
    const plannedVariantIds = deterministicShuffle(
      Array.from({ length: input.plannedSlots }, (_, index) => index % 2 === 0 ? control.id : treatment.id),
      seed,
    );
    const startsAt = new Date(input.plannedStartAt);
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx, user, role }) => {
      requireWriter(role);
      await tx.experiment.create({
        data: {
          id: experimentId, workspaceId, brandId, name: input.name, designStatus,
          primaryMetric: input.primaryMetric,
          guardrailsJson: input.guardrails as never,
          plannerJson: planner as never,
          randomizationMethod: 'SEEDED_BALANCED_SHUFFLE_V1',
          randomizationSeed: BigInt(seed),
          plannedStartAt: startsAt,
          createdBy: user.id,
        },
      });
      await tx.experimentVariant.createMany({
        data: variantRows.map((variant) => ({
          id: variant.id, workspaceId, brandId, experimentId, name: variant.name,
          isControl: variant.isControl, treatmentJson: variant.treatment as never,
        })),
      });
      const slots = plannedVariantIds.map((variantId, index) => {
        const week = Math.floor(index / input.weeklySlots);
        const positionInWeek = index % input.weeklySlots;
        const dayOffset = Math.floor(positionInWeek * 7 / input.weeklySlots);
        return {
          id: randomUUID(), workspaceId, brandId, experimentId, variantId,
          slotNumber: index + 1,
          plannedAt: new Date(startsAt.getTime() + (week * 7 + dayOffset) * 86_400_000),
        };
      });
      for (let offset = 0; offset < slots.length; offset += 500) {
        await tx.experimentPlannedSlot.createMany({ data: slots.slice(offset, offset + 500) });
      }
      return {
        id: experimentId,
        name: input.name,
        status: 'DRAFT',
        designStatus,
        primaryMetric: input.primaryMetric,
        planner,
        randomization: { method: 'SEEDED_BALANCED_SHUFFLE_V1', seed },
        variants: variantRows.map(({ id, name, isControl }) => ({ id, name, isControl })),
        plannedSlots: slots.length,
      };
    });
  }

  @Get()
  async list(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => tx.experiment.findMany({
      where: { workspaceId, brandId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { variants: true, _count: { select: { slots: true, assignments: true } } },
    }));
  }

  @Post(':experimentId/submit')
  async submit(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('experimentId') experimentId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx, user, role }) => {
      requireWriter(role);
      const experiment = await tx.experiment.findFirst({
        where: { id: experimentId, workspaceId, brandId, status: 'DRAFT' },
        include: { variants: { orderBy: { id: 'asc' } }, slots: { orderBy: { slotNumber: 'asc' } } },
      });
      if (!experiment) throw new NotFoundException();
      const subject = {
        id: experiment.id,
        name: experiment.name,
        primaryMetric: experiment.primaryMetric,
        designStatus: experiment.designStatus,
        planner: experiment.plannerJson,
        guardrails: experiment.guardrailsJson,
        variants: experiment.variants.map((item) => ({ name: item.name, isControl: item.isControl, treatment: item.treatmentJson })),
        slots: experiment.slots.map((item) => ({ number: item.slotNumber, at: item.plannedAt.toISOString(), variantId: item.variantId })),
      };
      const payloadHash = createHash('sha256').update(canonicalJson(subject)).digest('hex');
      await tx.approval.create({
        data: {
          workspaceId, brandId, subjectType: 'EXPERIMENT', subjectId: experiment.id,
          subjectVersion: '1', payloadHash, status: 'PENDING', requestedBy: user.id,
        },
      });
      const updated = await tx.experiment.updateMany({
        where: { id: experimentId, workspaceId, brandId, status: 'DRAFT' },
        data: { status: 'PENDING_APPROVAL' },
      });
      if (updated.count !== 1) throw new ConflictException('EXPERIMENT_SUBMIT_CONFLICT');
      return { id: experimentId, status: 'PENDING_APPROVAL', approvalPayloadHash: payloadHash };
    });
  }

  @Post(':experimentId/slots/:slotId/bind')
  async bindPost(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('experimentId') experimentId: string,
    @Param('slotId') slotId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = bindExperimentPostRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid experiment post binding.');
    const { postId } = parsed.data;
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx, role }) => {
      requireWriter(role);
      const slot = await tx.experimentPlannedSlot.findFirst({
        where: {
          id: slotId, experimentId, workspaceId, brandId, status: 'PLANNED',
          experiment: { status: { in: ['APPROVED', 'RUNNING'] } },
        },
      });
      if (!slot) throw new NotFoundException();
      const post = await tx.publishedPost.findFirst({
        where: { id: postId, workspaceId, brandId, snapshots: { some: { import: { status: 'CONFIRMED' } } } },
        select: { id: true },
      });
      if (!post) throw new NotFoundException();
      await tx.experimentAssignment.create({
        data: { workspaceId, brandId, experimentId, slotId, variantId: slot.variantId, postId },
      });
      await tx.experimentPlannedSlot.update({
        where: { id: slotId },
        data: { status: 'BOUND', boundPostId: postId },
      });
      return { experimentId, slotId, postId, variantId: slot.variantId, status: 'BOUND' };
    });
  }

  @Post(':experimentId/evaluate')
  async evaluateOutcome(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('experimentId') experimentId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = experimentOutcomeRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid experiment evaluation request.');
    const { observedAt, snapshotKind, denominatorKind, windowDays } = parsed.data;
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx, role }) => {
      requireWriter(role);
      const experiment = await tx.experiment.findFirst({
        where: { id: experimentId, workspaceId, brandId, status: { in: ['APPROVED', 'RUNNING'] } },
        select: { id: true, primaryMetric: true, randomizationSeed: true },
      });
      if (!experiment) throw new NotFoundException();
      const assignments = await tx.experimentAssignment.findMany({
        where: { experimentId, workspaceId, brandId },
        include: {
          variant: { select: { id: true, name: true, isControl: true } },
          post: {
            select: {
              publishedAt: true,
              snapshots: {
                where: {
                  observedAt: new Date(observedAt),
                  windowDays,
                  snapshotKind,
                  metricKind: experiment.primaryMetric,
                  import: { status: 'CONFIRMED' },
                },
                orderBy: { createdAt: 'desc' },
                take: 1,
                select: { metricValue: true, denominator: true, rawMetric: true },
              },
            },
          },
        },
      });
      const controlValues: Array<number | null> = [];
      const treatmentValues: Array<number | null> = [];
      let controlHasDenominator = false;
      let treatmentHasDenominator = false;
      let missingSnapshotCount = 0;
      let denominatorMismatchCount = 0;
      let immatureCount = 0;
      for (const assignment of assignments) {
        const snapshot = assignment.post.snapshots[0];
        if (!snapshot) missingSnapshotCount += 1;
        const rawMetric = snapshot?.rawMetric && typeof snapshot.rawMetric === 'object' ? snapshot.rawMetric as Record<string, unknown> : {};
        if (snapshot && rawMetric.denominatorKind !== denominatorKind) denominatorMismatchCount += 1;
        const denominatorValid = snapshot?.denominator !== null && snapshot?.denominator !== undefined &&
          Number(snapshot.denominator) > 0 && rawMetric.denominatorKind === denominatorKind;
        const maturity = evaluatePostMaturity({
          publishedAt: assignment.post.publishedAt?.toISOString() ?? null,
          observedAt,
          hasRequiredDenominator: denominatorValid,
          isWindowKnown: windowDays > 0,
        });
        if (maturity.eligibility !== 'MATURE') {
          immatureCount += 1;
          continue;
        }
        const value = snapshot?.metricValue === null || snapshot?.metricValue === undefined ? null : Number(snapshot.metricValue);
        if (assignment.variant.isControl) {
          controlValues.push(value);
          controlHasDenominator ||= denominatorValid;
        } else {
          treatmentValues.push(value);
          treatmentHasDenominator ||= denominatorValid;
        }
      }
      const result = runExploratoryLocationShift({
        groupAValues: controlValues,
        groupBValues: treatmentValues,
        samePlatformAndWindow: true,
        hasRequiredDenominator: controlHasDenominator && treatmentHasDenominator,
        hasValidObservationDates: Number.isFinite(Date.parse(observedAt)),
        seed: Number(experiment.randomizationSeed & 0xffff_ffffn),
      });
      const status = result.eligible && result.computationStatus === 'COMPLETED' ? 'COMPLETED' : 'INCONCLUSIVE';
      const outcome = {
        evaluationType: 'EXPLORATORY_DESCRIPTIVE',
        isConfirmatory: false,
        methodVersion: result.methodVersion,
        observedAt,
        snapshotKind,
        denominatorKind,
        windowDays,
        primaryMetric: experiment.primaryMetric,
        control: result.descriptiveA,
        treatment: result.descriptiveB,
        locationShift: result.hodgesLehmannShift,
        interval95: result.ci95Low === null || result.ci95High === null ? null : { low: result.ci95Low, high: result.ci95High },
        exploratoryPValue: result.pValueExploratory,
        confidenceLabel: result.confidenceLabel,
        computationStatus: result.computationStatus,
        ineligibilityReasons: result.ineligibilityReasons,
        diagnostics: { assignedPosts: assignments.length, missingSnapshotCount, denominatorMismatchCount, immatureCount },
        notice: 'Descriptive exploratory evidence only; no confirmatory significance or causal claim.',
      };
      await tx.experiment.update({ where: { id: experimentId }, data: { status, outcomeJson: outcome as never } });
      return { id: experimentId, status, outcome };
    });
  }
}
