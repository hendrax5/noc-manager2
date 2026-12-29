---
status: accepted
date: 2026-12-29
---

# Personal Access Tokens (PAT) via shared request auth helper

Agents and automation acting on behalf of a specific user (starting with EWO2/SLA workflows) currently have to fall back to browser UI automation because internal API routes only accept NextAuth session cookies, while Integration API v1 uses global `IntegrationApp` keys (`noc_...`) that write `actorId: null` / Admin-fallback comments and block atomic `ServiceWork` / workflow operations.

We decided to introduce per-user Personal Access Tokens (`UserApiToken`, prefix `nocu_...`) resolved through a single shared helper (`resolveApiActor`) alongside NextAuth sessions on operational internal routes, rather than duplicating all internal routes under `/api/v1` or assigning `IntegrationApp` keys to users.

## Considered Options

- **Duplicate operational endpoints under `/api/v1` with `IntegrationApp` keys**: rejected because it duplicates dozens of handlers (including atomic `ServiceWork` resolution and workflow transitions) and still lacks true per-user identity, RBAC, and `ReportAccessGrant` scoping.
- **Automated login via NextAuth credentials + cookie jar**: rejected because it stores raw user passwords in scripts, lacks independent scoping/expiry/revocation, and increases replay risk.
- **Per-user PAT (`nocu_...`) with `resolveApiActor` on operational routes (chosen)**: reuses existing RBAC, department scoping, `ReportAccessGrant`, and atomic transactional logic with real `actorId` attribution.

## Consequences

- Token prefixes are strictly isolated: `nocu_...` is accepted on operational internal routes (`Authorization: Bearer` or `X-API-Key`), while `noc_...` remains restricted to `/api/v1/*`.
- Effective authorization for a PAT is always the intersection of the token's declared domain scopes and the owning user's current role/permissions (`user.active === true`); revoking or deactivating a user immediately invalidates all their tokens.
- Sensitive admin/account routes (`settings`, `integrations`, `roles`, `users`, `departments`, `companies`, `seed`, password changes, and token management itself) remain strictly NextAuth session-only and must never call `resolveApiActor`.
- Audit and rate-limit records reuse `IntegrationAuditLog` via nullable `userId` and `userApiTokenId` columns instead of creating a parallel audit table.
