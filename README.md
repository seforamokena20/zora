# ZORA

ZORA is an evidence-led social media strategy workspace. The Vite app remains a prototype with in-memory sample state. The Next.js App Router shell reuses those screens; customer workflows are not yet connected to the NestJS API.

## Local development

**Prerequisites:** Node.js 22 and pnpm 11.

1. Install workspace dependencies with `pnpm install`.
2. Copy `.env.example` into ignored local environment files and configure development Clerk and Neon values. Keep secrets out of `NEXT_PUBLIC_*` variables.
3. Run `pnpm dev` for the Vite prototype, or `pnpm dev:web` for the Next.js shell.
4. Run `pnpm --filter @zora/api dev` from the API package after configuring its local environment file.

Build commands: `pnpm build` for Vite, `pnpm --filter @zora/web build` for Next.js, and `pnpm --filter @zora/api build` for the API and its shared packages.

See [`AGENTS.md`](AGENTS.md) and the [Phase 1 setup runbook](docs/runbooks/phase1-local-setup.md) for architecture and environment constraints. Do not apply local migrations to Neon until migration history is reconciled.
