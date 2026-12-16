import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const DEK_BYTES = 32;

type CredentialContext = {
  workspaceId: string;
  credentialId: string;
  provider: 'OPENAI' | 'GOOGLE_GEMINI' | 'ANTHROPIC';
};

export type EncryptedCredential = {
  ciphertext: Buffer;
  nonce: Buffer;
  authTag: Buffer;
  wrappedDek: Buffer;
  keyVersion: string;
  lastFour: string;
};

@Injectable()
export class ProviderCredentialCryptoService {
  private masterKey(): Buffer {
    const encoded = process.env.PROVIDER_ENCRYPTION_MASTER_KEY;
    const key = encoded ? Buffer.from(encoded, 'base64url') : Buffer.alloc(0);
    if (key.byteLength !== DEK_BYTES) {
      throw new ServiceUnavailableException('Provider credential encryption is not configured.');
    }
    return key;
  }

  private keyVersion(): string {
    const version = process.env.PROVIDER_ENCRYPTION_KEY_VERSION;
    if (!version || !/^[A-Za-z0-9._-]{1,40}$/.test(version)) {
      throw new ServiceUnavailableException('Provider credential encryption version is not configured.');
    }
    return version;
  }

  private aad(context: CredentialContext): Buffer {
    return Buffer.from(`zora|provider_credential|${context.workspaceId}|${context.credentialId}|${context.provider}`, 'utf8');
  }

  encrypt(apiKey: string, context: CredentialContext): EncryptedCredential {
    const masterKey = this.masterKey();
    const keyVersion = this.keyVersion();
    const dek = randomBytes(DEK_BYTES);
    const nonce = randomBytes(NONCE_BYTES);
    const aad = this.aad(context);

    const cipher = createCipheriv(ALGORITHM, dek, nonce);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const wrapNonce = randomBytes(NONCE_BYTES);
    const wrapper = createCipheriv(ALGORITHM, masterKey, wrapNonce);
    wrapper.setAAD(Buffer.concat([aad, Buffer.from(`|dek|${keyVersion}`, 'utf8')]));
    const wrapped = Buffer.concat([wrapper.update(dek), wrapper.final()]);
    const wrappedDek = Buffer.concat([wrapNonce, wrapper.getAuthTag(), wrapped]);
    dek.fill(0);
    masterKey.fill(0);

    return { ciphertext, nonce, authTag, wrappedDek, keyVersion, lastFour: apiKey.slice(-4) };
  }

  decrypt(record: {
    keyCiphertext: Uint8Array;
    nonce: Uint8Array;
    authTag: Uint8Array;
    wrappedDek: Uint8Array;
    encryptionKeyVersion: string;
  }, context: CredentialContext): string {
    const masterKey = this.masterKey();
    const aad = this.aad(context);
    const wrapped = Buffer.from(record.wrappedDek);
    if (wrapped.byteLength !== NONCE_BYTES + TAG_BYTES + DEK_BYTES) {
      throw new ServiceUnavailableException('Provider credential ciphertext is invalid.');
    }
    const wrapNonce = wrapped.subarray(0, NONCE_BYTES);
    const wrapTag = wrapped.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES);
    const dekCiphertext = wrapped.subarray(NONCE_BYTES + TAG_BYTES);
    try {
      const unwrap = createDecipheriv(ALGORITHM, masterKey, wrapNonce);
      unwrap.setAAD(Buffer.concat([aad, Buffer.from(`|dek|${record.encryptionKeyVersion}`, 'utf8')]));
      unwrap.setAuthTag(wrapTag);
      const dek = Buffer.concat([unwrap.update(dekCiphertext), unwrap.final()]);
      const decrypt = createDecipheriv(ALGORITHM, dek, Buffer.from(record.nonce));
      decrypt.setAAD(aad);
      decrypt.setAuthTag(Buffer.from(record.authTag));
      const plaintext = Buffer.concat([
        decrypt.update(Buffer.from(record.keyCiphertext)),
        decrypt.final(),
      ]).toString('utf8');
      dek.fill(0);
      return plaintext;
    } catch {
      throw new ServiceUnavailableException('Provider credential could not be decrypted.');
    } finally {
      masterKey.fill(0);
    }
  }
}
