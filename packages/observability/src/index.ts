const SECRET_FIELD = /(?:authorization|api[-_]?key|secret|token|credential|password|ciphertext|wrappedde[k]|auth[-_]?tag)/i;

/** Return a safe copy suitable for structured logs; sensitive values are never retained. */
export function redactSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      SECRET_FIELD.test(key) ? '[REDACTED]' : redactSensitive(item),
    ]));
  }
  if (typeof value === 'string') {
    return value
      .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
      .replace(/\b(?:sk|pk|napi)[_-](?:(?:test|live)[_-])?[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
      .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]');
  }
  return value;
}
