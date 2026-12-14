import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { verifyToken } from '@clerk/backend';
import { ClerkAuthGuard } from '../src/auth/clerk-auth.guard.js';

type TestKey = { publicKey: KeyObject; privateKey: KeyObject };

const issuer = 'https://zora-spike.clerk.accounts.dev';
const audience = 'zora-api';
const authorizedParty = 'http://localhost:3000';
const secretKey = `sk_test_${process.pid}_${Date.now()}`;
let jwksServer: Server;
let apiUrl: string;
let publishedKeys: Array<Record<string, unknown>> = [];
let fetchCount = 0;

function createKey(kid: string): TestKey & { kid: string; jwk: Record<string, unknown> } {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const exported = pair.publicKey.export({ format: 'jwk' });
  return {
    ...pair,
    kid,
    jwk: { ...exported, kid, use: 'sig', alg: 'RS256' },
  };
}

function tokenFor(
  key: TestKey & { kid: string },
  overrides: Record<string, unknown> = {},
  signingKey: KeyObject = key.privateKey,
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({
    alg: 'RS256',
    typ: 'JWT',
    cat: 'cl_B7d4PD111AAA',
    kid: key.kid,
  })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: issuer,
    sub: 'user_spike_test',
    sid: 'sess_spike_test',
    aud: audience,
    azp: authorizedParty,
    iat: now,
    nbf: now - 1,
    exp: now + 60,
    ...overrides,
  })).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const signature = sign('RSA-SHA256', Buffer.from(signingInput), signingKey).toString('base64url');
  return `${signingInput}.${signature}`;
}

async function authorize(token?: string): Promise<boolean> {
  const request = {
    header: (name: string) => name.toLowerCase() === 'authorization' && token
      ? `Bearer ${token}`
      : undefined,
  } as Request;
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return new ClerkAuthGuard().canActivate(context);
}

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.CLERK_SECRET_KEY = secretKey;
  process.env.CLERK_ISSUER = issuer;
  process.env.CLERK_AUDIENCE = audience;
  process.env.CLERK_AUTHORIZED_PARTIES = authorizedParty;
  jwksServer = createServer((request, response) => {
    if (request.url !== '/v1/jwks') {
      response.writeHead(404).end();
      return;
    }
    fetchCount += 1;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ keys: publishedKeys }));
  });
  jwksServer.listen(0, '127.0.0.1');
  await once(jwksServer, 'listening');
  const address = jwksServer.address();
  if (!address || typeof address === 'string') throw new Error('JWKS fixture did not bind');
  apiUrl = `http://127.0.0.1:${address.port}`;
  process.env.CLERK_API_URL = apiUrl;
});

after(async () => {
  delete process.env.CLERK_API_URL;
  delete process.env.CLERK_SECRET_KEY;
  delete process.env.CLERK_ISSUER;
  delete process.env.CLERK_AUDIENCE;
  delete process.env.CLERK_AUTHORIZED_PARTIES;
  if (jwksServer?.listening) {
    jwksServer.close();
    await once(jwksServer, 'close');
  }
});

test('accepts a valid bearer session token and caches the JWKS', async () => {
  const key = createKey('spike-key-1');
  publishedKeys = [key.jwk];
  const beforeFetches = fetchCount;
  await verifyToken(tokenFor(key), {
    secretKey,
    apiUrl,
    issuer,
    audience,
    authorizedParties: [authorizedParty],
  });

  await authorize(tokenFor(key));
  await authorize(tokenFor(key));

  assert.equal(fetchCount - beforeFetches, 1, 'the SDK should reuse the cached signing key');
});

test('rejects missing bearer token and mismatched required claims', async () => {
  const key = createKey('spike-key-1');
  publishedKeys = [key.jwk];
  await assert.rejects(authorize(), { status: 401 });
  await assert.rejects(authorize(tokenFor(key, { iss: 'https://wrong-issuer.test' })), { status: 401 });
  await assert.rejects(authorize(tokenFor(key, { aud: 'wrong-audience' })), { status: 401 });
  await assert.rejects(authorize(tokenFor(key, { azp: 'https://untrusted.test' })), { status: 401 });
  await assert.rejects(authorize(tokenFor(key, { exp: Math.floor(Date.now() / 1000) - 30 })), { status: 401 });
  await assert.rejects(authorize(tokenFor(key, { nbf: Math.floor(Date.now() / 1000) + 120 })), { status: 401 });
  const other = createKey('other-signing-key');
  await assert.rejects(authorize(tokenFor(key, {}, other.privateKey)), { status: 401 });
  await assert.rejects(authorize(tokenFor(other)), { status: 401 });
});

test('refreshes the cached JWKS when a token presents a newly rotated kid', async () => {
  const oldKey = createKey('rotation-old');
  const nextKey = createKey('rotation-new');
  publishedKeys = [oldKey.jwk];
  const firstFetches = fetchCount;

  await authorize(tokenFor(oldKey));
  assert.equal(fetchCount - firstFetches, 1);

  publishedKeys = [oldKey.jwk, nextKey.jwk];
  await authorize(tokenFor(nextKey));
  assert.equal(fetchCount - firstFetches, 2, 'an unknown kid should trigger a JWKS refresh');
});
