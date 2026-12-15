import { z } from 'zod';

export const workspaceKindSchema = z.enum(['CUSTOMER', 'DEMO']);
export const memberRoleSchema = z.enum(['OWNER', 'ADMIN', 'EDITOR', 'VIEWER']);

export const meResponseSchema = z.object({
  userId: z.uuid(),
  sessionId: z.string().nullable(),
}).strict();

export const createWorkspaceRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
}).strict();
export const updateWorkspaceRequestSchema = createWorkspaceRequestSchema.partial()
  .refine((value) => Object.values(value).some((field) => field !== undefined));

export const workspaceResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  kind: workspaceKindSchema,
  createdAt: z.iso.datetime(),
  role: memberRoleSchema,
}).strict();

export const createBrandRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  industry: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(4000),
  websiteUrl: z.string().url().nullable().optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
  primaryLanguage: z.string().trim().min(1).max(20).optional(),
}).strict();
export const updateBrandRequestSchema = createBrandRequestSchema.partial()
  .refine((value) => Object.values(value).some((field) => field !== undefined));

export const brandResponseSchema = z.object({
  id: z.uuid(),
  workspaceId: z.uuid(),
  name: z.string(),
  industry: z.string(),
  description: z.string(),
  websiteUrl: z.string().nullable(),
  timezone: z.string(),
  primaryLanguage: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
}).strict();

export const workspaceListResponseSchema = z.array(workspaceResponseSchema);
export const brandListResponseSchema = z.array(brandResponseSchema);

export const createExperimentRequestSchema = z.object({
  name: z.string().trim().min(1).max(160),
  primaryMetric: z.literal('ENGAGEMENT_RATE'),
  baselineRateFraction: z.number().min(0).max(1).nullable(),
  mdeRelativePct: z.number().positive().max(500),
  weeklySlots: z.number().int().positive().max(100),
  maxWeeksHorizon: z.number().int().positive().max(52).default(26),
  plannedStartAt: z.iso.datetime(),
  guardrails: z.array(z.string().trim().min(1).max(200)).max(10),
  variants: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    isControl: z.boolean(),
    treatment: z.record(z.string(), z.unknown()),
  }).strict()).length(2),
  plannedSlots: z.number().int().min(2).max(3000),
}).strict().superRefine((value, ctx) => {
  if (value.variants.filter((variant) => variant.isControl).length !== 1) {
    ctx.addIssue({ code: 'custom', path: ['variants'], message: 'Exactly one control variant is required.' });
  }
});

export const experimentResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  status: z.string(),
  designStatus: z.string(),
  primaryMetric: z.string(),
  planner: z.unknown(),
  randomization: z.object({ method: z.string(), seed: z.number().int() }).strict(),
  variants: z.array(z.unknown()),
  plannedSlots: z.number().int().nonnegative(),
}).strict();

export const csvColumnMappingSchema = z.object({
  platform: z.string().trim().min(1),
  publishedAt: z.string().trim().min(1).optional(),
  windowDays: z.string().trim().min(1).optional(),
  format: z.string().trim().min(1).optional(),
  externalPostId: z.string().trim().min(1).optional(),
  postUrl: z.string().trim().min(1).optional(),
  caption: z.string().trim().min(1).optional(),
  likes: z.string().trim().min(1).optional(),
  comments: z.string().trim().min(1).optional(),
  shares: z.string().trim().min(1).optional(),
  saves: z.string().trim().min(1).optional(),
  reach: z.string().trim().min(1).optional(),
  impressions: z.string().trim().min(1).optional(),
}).strict().refine((mapping) => Boolean(mapping.reach || mapping.impressions), {
  message: 'Map at least one explicit denominator column: reach or impressions.',
});

export const csvPreviewRequestSchema = z.object({
  csv: z.string().min(1),
  observedAt: z.iso.datetime(),
  snapshotKind: z.enum(['CUMULATIVE', 'PER_POST']),
  engagementDenominator: z.enum(['REACH', 'IMPRESSIONS']),
  mapping: csvColumnMappingSchema,
}).strict().superRefine((value, ctx) => {
  if (!value.mapping[value.engagementDenominator === 'REACH' ? 'reach' : 'impressions']) {
    ctx.addIssue({ code: 'custom', path: ['mapping'], message: 'Map the selected engagement denominator column.' });
  }
});

export const csvConfirmRequestSchema = z.object({
  csv: z.string().min(1),
  previewToken: z.string().min(20).max(4096),
}).strict();

export const exploratoryAnalysisRequestSchema = z.object({
  observedAt: z.iso.datetime(),
  platform: z.string().trim().min(1).max(80),
  snapshotKind: z.enum(['CUMULATIVE', 'PER_POST']),
  metricKind: z.enum(['REACH', 'IMPRESSIONS', 'SAVES', 'INTERACTIONS', 'ENGAGEMENT_RATE']),
  denominatorKind: z.enum(['REACH', 'IMPRESSIONS']),
  windowDays: z.number().int().positive().max(365),
  groupAPillar: z.string().trim().min(1).max(120),
  groupBPillar: z.string().trim().min(1).max(120),
  seed: z.number().int().min(0).max(2_147_483_647),
}).strict().refine((value) => value.groupAPillar !== value.groupBPillar, {
  message: 'Choose two different confirmed content pillars.',
});

export const experimentOutcomeRequestSchema = z.object({
  observedAt: z.iso.datetime(),
  snapshotKind: z.enum(['CUMULATIVE', 'PER_POST']),
  denominatorKind: z.enum(['REACH', 'IMPRESSIONS']),
  windowDays: z.number().int().positive().max(365),
}).strict();

export const contentPillarRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).nullable().optional(),
}).strict();

export const postPillarTagRequestSchema = z.object({
  pillarId: z.uuid(),
  source: z.enum(['USER', 'AI_SUGGESTED']),
}).strict();

export const approvalDecisionRequestSchema = z.object({
  decisionNote: z.string().trim().max(1000).optional(),
}).strict();

export const recommendationGenerateRequestSchema = z.object({
  analysisResultId: z.uuid(),
}).strict();

export const bindExperimentPostRequestSchema = z.object({
  postId: z.uuid(),
}).strict();

export const apiResultSchema = z.discriminatedUnion('result', [
  z.object({ result: z.literal('ok'), data: z.unknown() }).strict(),
  z.object({ result: z.literal('error'), code: z.string(), message: z.string() }).strict(),
]);

export const contractSchemas = {
  MeResponse: meResponseSchema,
  CreateWorkspaceRequest: createWorkspaceRequestSchema,
  UpdateWorkspaceRequest: updateWorkspaceRequestSchema,
  WorkspaceResponse: workspaceResponseSchema,
  CreateBrandRequest: createBrandRequestSchema,
  UpdateBrandRequest: updateBrandRequestSchema,
  BrandResponse: brandResponseSchema,
  WorkspaceListResponse: workspaceListResponseSchema,
  BrandListResponse: brandListResponseSchema,
  CreateExperimentRequest: createExperimentRequestSchema,
  ExperimentResponse: experimentResponseSchema,
  CsvPreviewRequest: csvPreviewRequestSchema,
  CsvConfirmRequest: csvConfirmRequestSchema,
  ExploratoryAnalysisRequest: exploratoryAnalysisRequestSchema,
  ExperimentOutcomeRequest: experimentOutcomeRequestSchema,
  ContentPillarRequest: contentPillarRequestSchema,
  PostPillarTagRequest: postPillarTagRequestSchema,
  ApprovalDecisionRequest: approvalDecisionRequestSchema,
  RecommendationGenerateRequest: recommendationGenerateRequestSchema,
  BindExperimentPostRequest: bindExperimentPostRequestSchema,
  ApiResult: apiResultSchema,
} as const;

export const jsonSchemas = Object.fromEntries(
  Object.entries(contractSchemas).map(([name, schema]) => [
    name,
    z.toJSONSchema(schema, { target: 'draft-2020-12' }),
  ]),
);

const workspaceBrandPathParameters = [
  { name: 'workspaceId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
  { name: 'brandId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
];
const tenantSuccess = { '200': { description: 'Tenant-scoped result.' } };
const requestSchema = (schemaName: string) => ({
  required: true,
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${schemaName}` } } },
});

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'ZORA API',
    version: '1.0.0',
    description: 'ZORA workspace and brand API contracts.',
  },
  paths: {
    '/api/v1/me': {
      get: {
        operationId: 'getMe',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Authenticated ZORA user and Clerk session.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/MeResponse' } } },
          },
        },
      },
    },
    '/api/v1/workspaces': {
      get: {
        operationId: 'listWorkspaces',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Active workspaces for the authenticated user.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/WorkspaceListResponse' } } },
          },
        },
      },
      post: {
        operationId: 'createWorkspace',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateWorkspaceRequest' } } },
        },
        responses: {
          '201': {
            description: 'Created customer workspace and owner membership.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/WorkspaceResponse' } } },
          },
        },
      },
    },
    '/api/v1/workspaces/{workspaceId}': {
      patch: {
        operationId: 'updateWorkspace',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'workspaceId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateWorkspaceRequest' } } },
        },
        responses: {
          '200': {
            description: 'Updated workspace.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/WorkspaceResponse' } } },
          },
        },
      },
    },
    '/api/v1/workspaces/{workspaceId}/brands': {
      get: {
        operationId: 'listBrands',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'workspaceId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': {
            description: 'Active brands in the authorized workspace.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/BrandListResponse' } } },
          },
        },
      },
      post: {
        operationId: 'createBrand',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'workspaceId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateBrandRequest' } } },
        },
        responses: {
          '201': {
            description: 'Created brand in the authorized workspace.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/BrandResponse' } } },
          },
        },
      },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}': {
      get: {
        operationId: 'getBrand',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'workspaceId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'brandId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            description: 'Brand in the authorized workspace.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/BrandResponse' } } },
          },
        },
      },
      patch: {
        operationId: 'updateBrand',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'workspaceId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'brandId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateBrandRequest' } } },
        },
        responses: {
          '200': {
            description: 'Updated brand.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/BrandResponse' } } },
          },
        },
      },
      delete: {
        operationId: 'archiveBrand',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'workspaceId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'brandId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: { '200': { description: 'Brand archived.' } },
      },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/analytics/imports/preview': {
      parameters: workspaceBrandPathParameters,
      post: { operationId: 'previewCsvImport', security: [{ bearerAuth: [] }], requestBody: requestSchema('CsvPreviewRequest'), responses: { ...tenantSuccess, '413': { description: 'CSV exceeds the 5 MB limit.' } } },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/analytics/imports': {
      parameters: workspaceBrandPathParameters,
      post: { operationId: 'confirmCsvImport', security: [{ bearerAuth: [] }], requestBody: requestSchema('CsvConfirmRequest'), responses: { ...tenantSuccess, '409': { description: 'Preview token does not match this CSV or import is already processing.' } } },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/analytics/imports/{importId}': {
      parameters: [...workspaceBrandPathParameters, { name: 'importId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: { operationId: 'getCsvImport', security: [{ bearerAuth: [] }], responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/analytics/imports/{importId}/archive': {
      parameters: [...workspaceBrandPathParameters, { name: 'importId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: { operationId: 'archiveCsvImport', security: [{ bearerAuth: [] }], responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/analytics/summary': {
      parameters: workspaceBrandPathParameters,
      get: { operationId: 'getAnalyticsSummary', security: [{ bearerAuth: [] }], responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/analysis-results': {
      parameters: workspaceBrandPathParameters,
      get: { operationId: 'listAnalysisResults', security: [{ bearerAuth: [] }], responses: tenantSuccess },
      post: { operationId: 'computeExploratoryAnalysis', security: [{ bearerAuth: [] }], requestBody: requestSchema('ExploratoryAnalysisRequest'), responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/analysis-results/{analysisResultId}': {
      parameters: [...workspaceBrandPathParameters, { name: 'analysisResultId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: { operationId: 'getAnalysisResult', security: [{ bearerAuth: [] }], responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/recommendations/generate': {
      parameters: workspaceBrandPathParameters,
      post: { operationId: 'generateRecommendation', security: [{ bearerAuth: [] }], requestBody: requestSchema('RecommendationGenerateRequest'), responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/recommendations': {
      parameters: workspaceBrandPathParameters,
      get: { operationId: 'listRecommendations', security: [{ bearerAuth: [] }], responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/content-pillars': {
      parameters: workspaceBrandPathParameters,
      get: { operationId: 'listContentPillars', security: [{ bearerAuth: [] }], responses: tenantSuccess },
      post: { operationId: 'createContentPillar', security: [{ bearerAuth: [] }], requestBody: requestSchema('ContentPillarRequest'), responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/posts/{postId}/pillar-tags': {
      parameters: [...workspaceBrandPathParameters, { name: 'postId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: { operationId: 'listPostPillarTags', security: [{ bearerAuth: [] }], responses: tenantSuccess },
      post: { operationId: 'addPostPillarTag', security: [{ bearerAuth: [] }], requestBody: requestSchema('PostPillarTagRequest'), responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/posts/{postId}/pillar-tags/{pillarId}/confirm': {
      parameters: [
        ...workspaceBrandPathParameters,
        { name: 'postId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        { name: 'pillarId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
      ],
      post: { operationId: 'confirmPostPillarTag', security: [{ bearerAuth: [] }], responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/posts/{postId}/pillar-tags/{pillarId}/reject': {
      parameters: [
        ...workspaceBrandPathParameters,
        { name: 'postId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        { name: 'pillarId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
      ],
      post: { operationId: 'rejectPostPillarTag', security: [{ bearerAuth: [] }], responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/experiments': {
      parameters: workspaceBrandPathParameters,
      get: { operationId: 'listExperiments', security: [{ bearerAuth: [] }], responses: tenantSuccess },
      post: { operationId: 'createExperiment', security: [{ bearerAuth: [] }], requestBody: requestSchema('CreateExperimentRequest'), responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/experiments/{experimentId}/submit': {
      parameters: [...workspaceBrandPathParameters, { name: 'experimentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: { operationId: 'submitExperiment', security: [{ bearerAuth: [] }], responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/experiments/{experimentId}/slots/{slotId}/bind': {
      parameters: [
        ...workspaceBrandPathParameters,
        { name: 'experimentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        { name: 'slotId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
      ],
      post: { operationId: 'bindExperimentPost', security: [{ bearerAuth: [] }], requestBody: requestSchema('BindExperimentPostRequest'), responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/experiments/{experimentId}/evaluate': {
      parameters: [...workspaceBrandPathParameters, { name: 'experimentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: { operationId: 'evaluateExperiment', security: [{ bearerAuth: [] }], requestBody: requestSchema('ExperimentOutcomeRequest'), responses: tenantSuccess },
    },
    '/api/v1/workspaces/{workspaceId}/brands/{brandId}/approvals/{approvalId}/approve': {
      parameters: [...workspaceBrandPathParameters, { name: 'approvalId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: { operationId: 'approveExperiment', security: [{ bearerAuth: [] }], requestBody: requestSchema('ApprovalDecisionRequest'), responses: tenantSuccess },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: jsonSchemas,
  },
} as const;

export type CreateWorkspaceRequest = z.infer<typeof createWorkspaceRequestSchema>;
export type UpdateWorkspaceRequest = z.infer<typeof updateWorkspaceRequestSchema>;
export type WorkspaceResponse = z.infer<typeof workspaceResponseSchema>;
export type CreateBrandRequest = z.infer<typeof createBrandRequestSchema>;
export type UpdateBrandRequest = z.infer<typeof updateBrandRequestSchema>;
export type BrandResponse = z.infer<typeof brandResponseSchema>;
export type MeResponse = z.infer<typeof meResponseSchema>;
