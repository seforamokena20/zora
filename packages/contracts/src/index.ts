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
  primaryMetric: z.string().trim().min(1).max(80),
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
  variants: z.array(z.unknown()),
  slots: z.array(z.unknown()),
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
  ApiResult: apiResultSchema,
} as const;

export const jsonSchemas = Object.fromEntries(
  Object.entries(contractSchemas).map(([name, schema]) => [
    name,
    z.toJSONSchema(schema, { target: 'draft-2020-12' }),
  ]),
);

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
