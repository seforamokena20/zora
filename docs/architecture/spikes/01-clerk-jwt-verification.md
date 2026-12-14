# Spike 1 — Clerk JWT Verification

**Status:** PARTIAL — local NestJS/JWKS fixture and Clerk application discovery passed; live session-token verification remains open
**Decision:** Provisional fit for NestJS; do not mark Phase 0 Spike 1 complete until live Clerk configuration and operational measurements are recorded.
**Last checked:** 2026-12-14

## Question

Can the planned NestJS API verify Clerk session JWTs using the instance JWKS, validate the required claims, tolerate JWKS key rotation, and reject expired or otherwise invalid tokens with a repeatable local test strategy?

## Findings from current Clerk documentation

- Clerk documents `authenticateRequest()` as the higher-level request authentication API and `verifyToken()` for lower-level verification. `verifyToken()` accepts an issuer, audience, and authorized-party allowlist; the latter protects against cross-origin cookie leakage. See [Clerk `verifyToken()`](https://clerk.com/docs/reference/backend/verify-token) and [Clerk `authenticateRequest()`](https://clerk.com/docs/reference/backend/authenticate-request).
- Session tokens are verified with the instance signing key/JWKS. Clerk documents expiry and `nbf` checks, and recommends explicitly validating `azp` against known frontend origins. See [Manual JWT verification](https://clerk.com/docs/guides/sessions/manual-jwt-verification).
- The Clerk SDK can obtain JWKS through its Backend API when a key is not cached. A supplied `jwtKey` supports networkless verification; Clerk currently requires `@clerk/backend` 3.36.0+ on 3.x (or 2.35.0+ on 2.x) for 3072-bit RSA keys. A live rotation/cache behavior check is still required for the chosen integration.
- The repository currently has no `apps/api`, NestJS setup, Clerk SDK, Clerk instance configuration, or auth test harness. No Clerk credentials or project JWKS URL are present in the checked-in environment example.

## Execution record

| Check | Result | Evidence |
|---|---|---|
| Validate signature, issuer, audience, and `azp` in NestJS | PASS (synthetic fixture) | `apps/api/src/auth/clerk-auth.guard.ts`; signed RS256 JWT fixture and local JWKS server. |
| Confirm JWKS fetch and cache behavior | PASS (synthetic fixture) | Repeated valid verification caused one JWKS fetch for the same `kid`. |
| Confirm key rotation / unknown `kid` behavior | PASS (synthetic fixture) | An unknown `kid` caused a JWKS refresh and the newly published key verified. An unpublished key was rejected. |
| Confirm expiry and not-before rejection | PASS (synthetic fixture) | Expired and future-`nbf` fixtures both returned 401. |
| Invalid signature and unknown `kid` | PASS (synthetic fixture) | A token with the expected `kid` but different signing key returned 401; a token with an unpublished `kid` also returned 401. |
| Local test strategy | PASS | `node --import tsx --test apps/api/tests/clerk-jwt-spike.test.ts`; ephemeral RSA-2048 keys and a loopback mock Clerk Backend `/v1/jwks`. No production Clerk secret used. |
| Measured runtime | PARTIAL | Node 22.23.2, `@clerk/backend` 3.39.0, NestJS 12.6.3; three tests passed in 757 ms total in the recorded run. Per-test durations: 67 ms, 140 ms, and 71 ms. These are local fixture timings, not production latency. CPU and peak RSS were not measured. |
| Selected Clerk application | PASS | Clerk MCP lists app `zora` (`app_3NQTYZRJeck5LmfMB6Y9M0vkHXM`) with a development instance (`ins_3NQTYXnwWrX56Mt0SakvMKFlifk`). No settings were changed during this read-only check. |
| Live session JWT | NOT RUN | No live development bearer token was available for the API guard check. The app's JWT audience/authorized-party behavior was not confirmed from a real session token. |

## Proposed acceptance criteria

1. The API accepts only `Authorization: Bearer <token>` for protected routes and returns 401 for absent or invalid tokens.
2. Verification is restricted to the Clerk SDK's accepted signing algorithm, configured Clerk issuer, and required `zora-api` audience. Configure Clerk session tokens to include that audience before enabling the production API.
3. `azp` is checked against an explicit environment-specific frontend-origin allowlist.
4. `exp` and `nbf` are enforced with a documented, bounded clock-skew allowance.
5. A token signed by a newly published key succeeds after the documented cache refresh behavior; an unknown key or JWKS outage fails closed.
6. Tests use generated keys and never include live tokens, API secrets, or customer data.

## Blocking items and next action

The NestJS guard and generated-key harness exist, and the selected development app is confirmed. Before accepting the Clerk decision, obtain a real development session token, verify its issuer/audience/authorized-party claims through the guard, confirm the audience is `zora-api`, and measure latency/memory in the intended deployment region. Synthetic tests cover key rotation and claim rejection, but live Clerk JWKS cache/rotation behavior has not been verified. The release checklist remains unchecked until those checks are recorded.

## Source notes

Documentation checked 2026-12-13. Clerk configuration and SDK behavior can change; re-check the linked docs when implementing the verifier.
