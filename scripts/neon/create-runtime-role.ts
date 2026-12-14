import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { database as client } from '../../packages/db/src/index.js';

const ownerUrl = process.env.DATABASE_URL;
if (!ownerUrl) throw new Error('DATABASE_URL must be set to the Neon owner connection for this one-time setup.');

const owner = new URL(ownerUrl);
if (!owner.hostname.includes('neon.tech') || owner.username === 'zora_app') {
  throw new Error('This setup script only accepts the Neon owner URL, never the app runtime role.');
}

const runtimeRole = 'zora_app';
const secretPath = resolve('apps/api/.env.neon.local');
if (existsSync(secretPath)) throw new Error('apps/api/.env.neon.local already exists; refusing to overwrite it.');

const password = randomBytes(32).toString('base64url');
const runtimeUrl = new URL(ownerUrl);
runtimeUrl.username = runtimeRole;
runtimeUrl.password = password;
let roleCreated = false;
let secretWritten = false;

try {
  writeFileSync(
    secretPath,
    `# Neon development runtime credential. Ignored by git.\nDATABASE_URL="${runtimeUrl.toString()}"\n`,
    { flag: 'wx', mode: 0o600 },
  );
  chmodSync(secretPath, 0o600);
  secretWritten = true;

  await client.$executeRawUnsafe(
    `CREATE ROLE ${runtimeRole} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD '${password}'`,
  );
  roleCreated = true;
  await client.$executeRawUnsafe(`GRANT CONNECT ON DATABASE neondb TO ${runtimeRole}`);
  await client.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${runtimeRole}`);
  await client.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${runtimeRole}`);
  await client.$executeRawUnsafe(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${runtimeRole}`);
  await client.$executeRawUnsafe(
    `ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${runtimeRole}`,
  );
  await client.$executeRawUnsafe(
    `ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${runtimeRole}`,
  );

  const role = await client.$queryRaw<Array<{ rolbypassrls: boolean; rolsuper: boolean; rolcreaterole: boolean }>>`
    SELECT rolbypassrls, rolsuper, rolcreaterole FROM pg_roles WHERE rolname = ${runtimeRole}
  `;
  if (role.length !== 1 || role[0].rolbypassrls || role[0].rolsuper || role[0].rolcreaterole) {
    throw new Error('Runtime role did not receive the expected restricted flags.');
  }

  console.log('Created restricted Neon development role; connection URL stored in ignored apps/api/.env.neon.local.');
} catch {
  if (roleCreated) await client.$executeRawUnsafe(`DROP ROLE IF EXISTS ${runtimeRole}`).catch(() => undefined);
  if (secretWritten) unlinkSync(secretPath);
  throw new Error('Neon runtime-role setup failed; details withheld to protect credentials.');
} finally {
  await client.$disconnect();
}
