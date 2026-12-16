import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { canRole, requireAction } from '../src/auth/policy.js';

test('workspace policy grants each action only to its specified roles', () => {
  const actions = {
    READ: ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'],
    WRITE_BRAND: ['OWNER', 'ADMIN', 'EDITOR'],
    INVOKE_AI: ['OWNER', 'ADMIN', 'EDITOR'],
    MANAGE_MEMBERS: ['OWNER', 'ADMIN'],
    MANAGE_SETTINGS: ['OWNER', 'ADMIN'],
    MANAGE_CREDENTIALS: ['OWNER', 'ADMIN'],
    DELETE_BRAND: ['OWNER', 'ADMIN'],
    DELETE_WORKSPACE: ['OWNER'],
  } as const;
  const roles = ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'] as const;

  for (const [action, allowedRoles] of Object.entries(actions) as [keyof typeof actions, readonly string[]][]) {
    for (const role of roles) assert.equal(canRole(role, action, true), allowedRoles.includes(role), `${role} ${action}`);
  }
});

test('AI invocation fails closed when workspace AI is disabled and unsupported roles are denied', () => {
  assert.equal(canRole('OWNER', 'INVOKE_AI', false), false);
  assert.equal(canRole('EDITOR', 'INVOKE_AI', false), false);
  assert.equal(canRole('VIEWER', 'INVOKE_AI', true), false);
  assert.throws(() => requireAction('VIEWER', 'WRITE_BRAND'), ForbiddenException);
  assert.throws(() => requireAction('EDITOR', 'MANAGE_CREDENTIALS'), ForbiddenException);
  assert.throws(() => requireAction('OWNER', 'INVOKE_AI', false), ForbiddenException);
});
