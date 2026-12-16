const allowSeed = process.env.ALLOW_DEMO_SEED === 'true';
if (!allowSeed) throw new Error('Set ALLOW_DEMO_SEED=true to run the synthetic demo seed.');
if (process.env.NODE_ENV === 'production') throw new Error('The demo seed is disabled in production.');
if (!process.env.DIRECT_URL) throw new Error('DIRECT_URL must point to a disposable development database.');

// Use a direct, operator-authorized connection so the DEMO-only insert policies
// remain unavailable to the ordinary zora_app runtime role.
process.env.DATABASE_URL = process.env.DIRECT_URL;
const { database } = await import('../packages/db/src/index.js');

const seedSubject = 'zora_synthetic_demo_seed';
const workspaceSlug = 'vespera-demo-sample';

try {
  const result = await database.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { clerkSubject: seedSubject },
      create: { clerkSubject: seedSubject, displayName: 'ZORA Synthetic Demo Seed' },
      update: { displayName: 'ZORA Synthetic Demo Seed' },
      select: { id: true },
    });

    const existingWorkspace = await tx.workspace.findUnique({ where: { slug: workspaceSlug } });
    if (existingWorkspace && (existingWorkspace.kind !== 'DEMO' || existingWorkspace.status !== 'ACTIVE')) {
      throw new Error('The demo seed slug exists with a non-demo or inactive workspace.');
    }
    const workspace = existingWorkspace ?? await tx.workspace.create({
      data: {
        name: 'Vespera Skincare (Sample)', slug: workspaceSlug, kind: 'DEMO',
        createdBy: user.id, aiEnabled: false, dailyTokenLimit: 0, monthlyTokenLimit: 0, dailyRequestLimit: 0,
      },
    });
    await tx.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.id } },
      create: { workspaceId: workspace.id, userId: user.id, role: 'OWNER', status: 'ACTIVE' },
      update: { role: 'OWNER', status: 'ACTIVE' },
    });

    let brand = await tx.brand.findFirst({ where: { workspaceId: workspace.id, name: 'Vespera Skincare' } });
    if (!brand) {
      brand = await tx.brand.create({
        data: {
          workspaceId: workspace.id,
          name: 'Vespera Skincare',
          industry: 'Botanical Clinical Skincare',
          description: 'Synthetic sample brand for product demonstrations. No real company or customer data.',
          websiteUrl: 'https://vespera.example',
          timezone: 'Asia/Kolkata',
          primaryLanguage: 'en',
        },
      });
    }

    const latestMemory = await tx.brandMemoryVersion.findFirst({
      where: { workspaceId: workspace.id, brandId: brand.id },
      orderBy: { version: 'desc' },
    });
    if (!latestMemory) {
      const fact = await tx.brandFact.create({
        data: {
          workspaceId: workspace.id,
          brandId: brand.id,
          factKey: 'brand_profile',
          value: {
            name: brand.name,
            industry: brand.industry,
            description: brand.description,
            websiteUrl: brand.websiteUrl,
            timezone: brand.timezone,
            primaryLanguage: brand.primaryLanguage,
            sampleData: true,
          },
          provenance: 'USER_PROFILE',
          verificationStatus: 'CONFIRMED',
          createdBy: user.id,
        },
        select: { id: true },
      });
      const memory = await tx.brandMemoryVersion.create({
        data: {
          workspaceId: workspace.id,
          brandId: brand.id,
          version: 1,
          source: 'USER_PROFILE',
          changeSummary: 'Synthetic sample brand profile.',
          createdBy: user.id,
        },
        select: { id: true },
      });
      await tx.memoryVersionFact.create({
        data: { workspaceId: workspace.id, brandId: brand.id, memoryVersionId: memory.id, factId: fact.id },
      });
    }
    return { workspaceId: workspace.id, brandId: brand.id, kind: workspace.kind };
  });
  process.stdout.write(`Seeded synthetic DEMO workspace ${result.workspaceId} and brand ${result.brandId}.\n`);
} finally {
  await database.$disconnect();
}
