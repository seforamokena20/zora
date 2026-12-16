import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ProviderCredentialCryptoService } from '../src/security/provider-credential-crypto.service.js';

const originalMasterKey = process.env.PROVIDER_ENCRYPTION_MASTER_KEY;
const originalKeyVersion = process.env.PROVIDER_ENCRYPTION_KEY_VERSION;
const service = new ProviderCredentialCryptoService();
const context = {
  workspaceId: 'workspace-a',
  credentialId: 'credential-a',
  provider: 'OPENAI' as const,
};

before(() => {
  process.env.PROVIDER_ENCRYPTION_MASTER_KEY = Buffer.alloc(32, 7).toString('base64url');
  process.env.PROVIDER_ENCRYPTION_KEY_VERSION = 'test-key-v1';
});

after(() => {
  if (originalMasterKey === undefined) delete process.env.PROVIDER_ENCRYPTION_MASTER_KEY;
  else process.env.PROVIDER_ENCRYPTION_MASTER_KEY = originalMasterKey;
  if (originalKeyVersion === undefined) delete process.env.PROVIDER_ENCRYPTION_KEY_VERSION;
  else process.env.PROVIDER_ENCRYPTION_KEY_VERSION = originalKeyVersion;
});

test('envelope encryption round-trips with fresh DEK and nonce per credential', () => {
  const first = service.encrypt('sk-test-secret-value', context);
  const second = service.encrypt('sk-test-secret-value', context);

  assert.equal(service.decrypt({
    keyCiphertext: first.ciphertext,
    nonce: first.nonce,
    authTag: first.authTag,
    wrappedDek: first.wrappedDek,
    encryptionKeyVersion: first.keyVersion,
  }, context), 'sk-test-secret-value');
  assert.equal(first.lastFour, 'alue');
  assert.equal(first.keyVersion, 'test-key-v1');
  assert.notDeepEqual(first.nonce, second.nonce);
  assert.notDeepEqual(first.wrappedDek, second.wrappedDek);
});

test('authenticated encryption rejects altered context and ciphertext', () => {
  const encrypted = service.encrypt('sk-test-secret-value', context);
  const record = {
    keyCiphertext: encrypted.ciphertext,
    nonce: encrypted.nonce,
    authTag: encrypted.authTag,
    wrappedDek: encrypted.wrappedDek,
    encryptionKeyVersion: encrypted.keyVersion,
  };

  assert.throws(() => service.decrypt(record, { ...context, workspaceId: 'workspace-b' }));
  assert.throws(() => service.decrypt({ ...record, keyCiphertext: Buffer.from('tampered') }, context));
  assert.throws(() => service.decrypt({ ...record, wrappedDek: Buffer.alloc(4) }, context));
});

test('encryption fails closed when master key configuration is invalid', () => {
  process.env.PROVIDER_ENCRYPTION_MASTER_KEY = Buffer.alloc(31).toString('base64url');
  assert.throws(() => service.encrypt('sk-test-secret-value', context));
  process.env.PROVIDER_ENCRYPTION_MASTER_KEY = Buffer.alloc(32, 7).toString('base64url');
  delete process.env.PROVIDER_ENCRYPTION_KEY_VERSION;
  assert.throws(() => service.encrypt('sk-test-secret-value', context));
  process.env.PROVIDER_ENCRYPTION_KEY_VERSION = 'test-key-v1';
});
