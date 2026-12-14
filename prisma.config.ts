import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Prisma CLI always uses the direct URL. Runtime queries use the pooled URL.
    url: env('DIRECT_URL'),
  },
});
