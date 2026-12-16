import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const repo = process.cwd();
const databaseUrl = process.env.E2E_DATABASE_URL;
const runtimeFile = process.env.E2E_RUNTIME_FILE;
if (!databaseUrl || !runtimeFile) throw new Error('E2E_DATABASE_URL and E2E_RUNTIME_FILE are required.');

const apiDb = new URL(databaseUrl);
apiDb.username = 'zora_app';
const issuer = 'https://zora-api-e2e.clerk.accounts.dev';
const audience = 'zora-api';
const azp = 'http://localhost:3000';
const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'e2e-key', use: 'sig', alg: 'RS256' };

function tokenFor(subject) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', cat: 'cl_B7d4PD111AAA', kid: jwk.kid })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: issuer, sub: subject, sid: `sess_${subject}`, aud: audience, azp,
    iat: now, nbf: now - 1, exp: now + 7200,
  })).toString('base64url');
  const signature = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), pair.privateKey).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const jwksServer = createServer((request, response) => {
  if (request.url === '/v1/jwks') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ keys: [jwk] }));
    return;
  }
  response.writeHead(404);
  response.end();
});
await new Promise((resolve) => jwksServer.listen(0, '127.0.0.1', resolve));
const jwksUrl = `http://127.0.0.1:${jwksServer.address().port}`;
const apiPort = await freePort();
const webPort = await freePort();
const apiBase = `http://127.0.0.1:${apiPort}`;
const webUrl = `http://127.0.0.1:${webPort}`;

const api = spawn(process.execPath, ['apps/api/dist/main.js'], {
  cwd: repo,
  env: {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(apiPort),
    DATABASE_URL: apiDb.toString(),
    ZORA_DATABASE_DRIVER: 'pg',
    CLERK_SECRET_KEY: `sk_test_e2e_${randomBytes(8).toString('hex')}`,
    CLERK_ISSUER: issuer,
    CLERK_AUDIENCE: audience,
    CORS_ALLOWED_ORIGINS: webUrl,
    CLERK_AUTHORIZED_PARTIES: azp,
    CLERK_API_URL: jwksUrl,
    CSV_PREVIEW_SIGNING_KEY: randomBytes(32).toString('base64url'),
    PROVIDER_ENCRYPTION_MASTER_KEY: randomBytes(32).toString('base64url'),
    PROVIDER_ENCRYPTION_KEY_VERSION: 'e2e-1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
api.stdout.on('data', (chunk) => process.stderr.write(chunk));
api.stderr.on('data', (chunk) => process.stderr.write(chunk));

const tokenSubjects = { owner: 'e2e_owner', editor: 'e2e_editor', admin: 'e2e_admin', viewer: 'e2e_viewer', outsider: 'e2e_outsider' };
const tokens = Object.fromEntries(Object.entries(tokenSubjects).map(([key, subject]) => [key, tokenFor(subject)]));

const nextBin = path.join(repo, 'apps/web/node_modules/.bin/next');
const web = spawn(nextBin, ['start', '-p', String(webPort), '-H', '127.0.0.1'], {
  cwd: path.join(repo, 'apps/web'),
  env: {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_PUBLIC_ZORA_API_BASE_URL: apiBase,
    ZORA_WEB_E2E_TOKENS: JSON.stringify(tokens),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
web.stdout.on('data', (chunk) => process.stderr.write(chunk));
web.stderr.on('data', (chunk) => process.stderr.write(chunk));

async function waitFor(url, label) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch { /* retry */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${label} did not become ready at ${url}`);
}

try {
  await waitFor(`${apiBase}/health`, 'API');
  await waitFor(webUrl, 'Next.js web');
  mkdirSync(path.dirname(runtimeFile), { recursive: true });
  writeFileSync(runtimeFile, JSON.stringify({
    apiUrl: apiBase,
    webUrl,
    databaseUrl,
    jwksUrl,
    tokens,
    subjects: tokenSubjects,
    apiPid: api.pid,
    webPid: web.pid,
  }, null, 2));
} catch (error) {
  console.error(error);
  api.kill('SIGKILL');
  web.kill('SIGKILL');
  jwksServer.close();
  process.exit(1);
}

function shutdown() {
  api.kill('SIGTERM');
  web.kill('SIGTERM');
  jwksServer.close();
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
await new Promise(() => {});
