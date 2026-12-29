import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  PAT_PREFIX,
  PAT_SCOPES,
  PAT_PRESETS,
  PAT_EXPIRY_DAYS,
  MAX_ACTIVE_PAT_PER_USER,
  PAT_RATE_LIMIT_PER_MINUTE,
  generatePersonalToken,
  hashPersonalToken,
  buildPatData,
  computePatStatus,
  sanitizePat,
  createUserApiTokenRecord,
  revokeUserApiTokenRecord,
  parsePatHeader,
  createResolveApiActor,
} from "./personalTokens.js";

test("token generation uses nocu_ prefix, deterministic sha256 hash, and safe prefix", () => {
  const fixedBytes = () => Buffer.alloc(24, 0xab);
  const generated = generatePersonalToken(fixedBytes);
  const expectedRaw = `nocu_${"ab".repeat(24)}`;
  const expectedHash = crypto.createHash("sha256").update(expectedRaw).digest("hex");

  assert.equal(PAT_PREFIX, "nocu_");
  assert.equal(generated.raw, expectedRaw);
  assert.equal(generated.keyPrefix, expectedRaw.slice(0, 13));
  assert.equal(generated.keyHash, expectedHash);
  assert.equal(hashPersonalToken(expectedRaw), expectedHash);
});

test("exposes exact 15 agreed scopes and EWO2/SLA presets", () => {
  assert.equal(PAT_SCOPES.length, 15);
  assert.deepEqual([...PAT_SCOPES], [
    "tickets:read",
    "tickets:write",
    "reports:read",
    "assets:read",
    "assets:write",
    "dashboard:read",
    "workflows:read",
    "workflows:write",
    "schedules:read",
    "schedules:write",
    "meetings:read",
    "meetings:write",
    "knowledge:read",
    "knowledge:write",
    "uploads:write",
  ]);
  assert.deepEqual([...PAT_EXPIRY_DAYS], [30, 90, 365]);
  assert.equal(MAX_ACTIVE_PAT_PER_USER, 10);
  assert.equal(PAT_RATE_LIMIT_PER_MINUTE, 120);

  assert.equal(PAT_PRESETS.readonly_sla_tickets.label, "Read-only SLA & Tiket");
  assert.deepEqual([...PAT_PRESETS.readonly_sla_tickets.scopes], [
    "tickets:read",
    "reports:read",
    "dashboard:read",
  ]);
  assert.equal(PAT_PRESETS.ewo2_sla_agent.label, "EWO2 / SLA Agent");
  assert.deepEqual([...PAT_PRESETS.ewo2_sla_agent.scopes], [
    "tickets:read",
    "tickets:write",
    "reports:read",
    "assets:read",
    "dashboard:read",
    "workflows:read",
    "workflows:write",
  ]);
});

test("buildPatData validates name, scopes, and expiry (default 90 days) and sanitizePat strips keyHash", () => {
  const now = new Date("2026-12-29T00:00:00.000Z");
  const { raw, data } = buildPatData({
    userId: 7,
    name: "  Dina EWO2 Agent  ",
    scopes: ["tickets:read", "tickets:read", "reports:read"],
    now,
    randomBytesFn: () => Buffer.alloc(24, 0x01),
  });

  assert.equal(raw.startsWith("nocu_"), true);
  assert.equal(data.userId, 7);
  assert.equal(data.name, "Dina EWO2 Agent");
  assert.deepEqual(JSON.parse(data.scopes), ["tickets:read", "reports:read"]);
  assert.equal(data.expiresAt.toISOString(), "2027-03-29T00:00:00.000Z");

  assert.throws(() => buildPatData({ userId: 7, name: " ", scopes: ["tickets:read"], now }), { status: 400 });
  assert.throws(() => buildPatData({ userId: 7, name: "Bad Scope", scopes: ["admin:all"], now }), { status: 400 });
  assert.throws(() => buildPatData({ userId: 7, name: "Empty Scope", scopes: [], now }), { status: 400 });
  assert.throws(() => buildPatData({ userId: 7, name: "Bad Expiry", scopes: ["tickets:read"], expiresInDays: 14, now }), { status: 400 });

  const sanitized = sanitizePat({ id: 1, ...data, lastUsedAt: null, revokedAt: null, createdAt: now, updatedAt: now }, now);
  assert.equal("keyHash" in sanitized, false);
  assert.equal(sanitized.status, "active");
  assert.deepEqual(sanitized.scopes, ["tickets:read", "reports:read"]);

  assert.equal(computePatStatus({ revokedAt: now, expiresAt: data.expiresAt }, now), "revoked");
  assert.equal(computePatStatus({ revokedAt: null, expiresAt: now }, now), "expired");
});

function createFakeStore(initialTokens = [], initialLogs = []) {
  const tokens = initialTokens.map((t) => ({ ...t }));
  const logs = initialLogs.map((l) => ({ ...l }));
  let nextTokenId = tokens.reduce((max, t) => Math.max(max, t.id || 0), 0) + 1;
  let nextLogId = logs.reduce((max, l) => Math.max(max, l.id || 0), 0) + 1;

  const store = {
    tokens,
    logs,
    userApiToken: {
      async count({ where }) {
        return tokens.filter((t) => {
          if (where.userId !== undefined && t.userId !== where.userId) return false;
          if (where.revokedAt === null && t.revokedAt !== null) return false;
          if (where.expiresAt?.gt && !(new Date(t.expiresAt).getTime() > where.expiresAt.gt.getTime())) {
            return false;
          }
          return true;
        }).length;
      },
      async create({ data }) {
        const record = {
          id: nextTokenId++,
          ...data,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: new Date("2026-12-29T00:00:00.000Z"),
          updatedAt: new Date("2026-12-29T00:00:00.000Z"),
        };
        tokens.push(record);
        return { ...record };
      },
      async findUnique({ where }) {
        let match = null;
        if (where.id !== undefined) match = tokens.find((t) => t.id === where.id);
        if (where.keyHash !== undefined) match = tokens.find((t) => t.keyHash === where.keyHash);
        return match ? { ...match } : null;
      },
      async update({ where, data }) {
        const idx = tokens.findIndex((t) => t.id === where.id);
        if (idx === -1) throw new Error("Token not found");
        tokens[idx] = { ...tokens[idx], ...data };
        return { ...tokens[idx] };
      },
    },
    integrationAuditLog: {
      async count({ where }) {
        return logs.filter((l) => {
          if (where.userApiTokenId !== undefined && l.userApiTokenId !== where.userApiTokenId) return false;
          if (where.createdAt?.gte && new Date(l.createdAt).getTime() < where.createdAt.gte.getTime()) return false;
          if (where.statusCode?.lt !== undefined && !(l.statusCode < where.statusCode.lt)) return false;
          return true;
        }).length;
      },
      async create({ data }) {
        const row = {
          id: nextLogId++,
          ...data,
          createdAt: data.createdAt || new Date("2026-12-29T00:00:00.000Z"),
        };
        logs.push(row);
        return { ...row };
      },
      async update({ where, data }) {
        const idx = logs.findIndex((l) => l.id === where.id);
        if (idx === -1) throw new Error("Log not found");
        logs[idx] = { ...logs[idx], ...data };
        return { ...logs[idx] };
      },
    },
  };
  return store;
}

test("createUserApiTokenRecord enforces max 10 active tokens per user ignoring revoked and expired", async () => {
  const now = new Date("2026-12-29T00:00:00.000Z");
  const future = new Date("2027-02-01T00:00:00.000Z");
  const past = new Date("2026-12-01T00:00:00.000Z");

  const seed = [
    ...Array.from({ length: 9 }, (_, i) => ({
      id: i + 1,
      userId: 5,
      name: `active-${i}`,
      keyPrefix: `nocu_0000000${i}`,
      keyHash: `hash-${i}`,
      scopes: '["tickets:read"]',
      expiresAt: future,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    })),
    {
      id: 20,
      userId: 5,
      name: "revoked",
      keyPrefix: "nocu_revoked0",
      keyHash: "hash-revoked",
      scopes: '["tickets:read"]',
      expiresAt: future,
      revokedAt: now,
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 21,
      userId: 5,
      name: "expired",
      keyPrefix: "nocu_expired0",
      keyHash: "hash-expired",
      scopes: '["tickets:read"]',
      expiresAt: past,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const store = createFakeStore(seed);

  const tenth = await createUserApiTokenRecord(store, {
    userId: 5,
    name: "tenth-active",
    scopes: ["tickets:read"],
    expiresInDays: 30,
    now,
  });
  assert.equal(tenth.rawToken.startsWith("nocu_"), true);
  assert.equal(tenth.token.status, "active");
  assert.equal("keyHash" in tenth.token, false);

  await assert.rejects(
    createUserApiTokenRecord(store, {
      userId: 5,
      name: "eleventh-active",
      scopes: ["tickets:read"],
      expiresInDays: 30,
      now,
    }),
    { status: 409, code: "PAT_QUOTA_EXCEEDED" }
  );

  const revoked = await revokeUserApiTokenRecord(store, {
    tokenId: tenth.token.id,
    userId: 5,
    now,
  });
  assert.equal(revoked.token.status, "revoked");
  assert.equal(revoked.alreadyRevoked, false);

  const revokedAgain = await revokeUserApiTokenRecord(store, {
    tokenId: tenth.token.id,
    userId: 5,
    now,
  });
  assert.equal(revokedAgain.alreadyRevoked, true);

  await assert.rejects(
    revokeUserApiTokenRecord(store, { tokenId: 1, userId: 99, isAdmin: false, now }),
    { status: 403, code: "PAT_FORBIDDEN" }
  );

  const adminRevoke = await revokeUserApiTokenRecord(store, {
    tokenId: 1,
    userId: 99,
    isAdmin: true,
    now,
  });
  assert.equal(adminRevoke.token.status, "revoked");
});

function makeReq({ method = "GET", url = "https://noc.example/api/tickets", headers = {} } = {}) {
  return new Request(url, { method, headers });
}

function makeFakeUser(overrides = {}) {
  return {
    id: 42,
    name: "Dina",
    email: "dina@servicex.id",
    active: true,
    roleId: 2,
    departmentId: 3,
    avatarUrl: null,
    signature: null,
    role: { id: 2, name: "NOC Engineer", permissions: ["tickets.read", "tickets.write"] },
    department: { id: 3, name: "NOC" },
    ...overrides,
  };
}

function createAuthFakeStore({ tokens = [], logs = [], users = {} } = {}) {
  const base = createFakeStore(tokens, logs);
  const origFindUnique = base.userApiToken.findUnique;
  base.userApiToken.findUnique = async (args) => {
    const record = await origFindUnique(args);
    if (!record) return null;
    if (args.include?.user) {
      return { ...record, user: users[record.userId] ? { ...users[record.userId] } : null };
    }
    return record;
  };
  return base;
}

const jsonRespond = (body, status) => ({ status, body });

test("parsePatHeader prefers Authorization Bearer over X-API-Key and rejects non-Bearer Authorization", () => {
  assert.equal(parsePatHeader(makeReq()), null);
  assert.deepEqual(
    parsePatHeader(makeReq({ headers: { authorization: "Bearer nocu_abc123", "x-api-key": "nocu_other" } })),
    { header: "authorization", token: "nocu_abc123" }
  );
  assert.deepEqual(
    parsePatHeader(makeReq({ headers: { "x-api-key": "  nocu_xyz  " } })),
    { header: "x-api-key", token: "nocu_xyz" }
  );
  assert.deepEqual(
    parsePatHeader(makeReq({ headers: { authorization: "bearer nocu_lower" } })),
    { header: "authorization", token: "nocu_lower" }
  );
  assert.equal(
    parsePatHeader(makeReq({ headers: { authorization: "Basic dXNlcjpwYXNz" } })),
    null
  );
});

test("resolveApiActor prefers NextAuth session and accepts Bearer or X-API-Key nocu_ tokens while rejecting noc_ keys", async () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const rawPat = "nocu_11112222333344445555666677778888";
  const user = makeFakeUser();
  const store = createAuthFakeStore({
    tokens: [
      {
        id: 10,
        userId: user.id,
        name: "EWO2",
        keyPrefix: rawPat.slice(0, 13),
        keyHash: hashPersonalToken(rawPat),
        scopes: JSON.stringify(["tickets:read", "tickets:write"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        revokedAt: null,
        lastUsedAt: null,
      },
    ],
    users: { [user.id]: user },
  });

  const existingSession = { user: { id: 1, role: "Admin", permissions: ["all"] } };
  const resolveWithSession = createResolveApiActor({
    store,
    getSession: async () => existingSession,
    respond: jsonRespond,
    now: () => now,
  });
  const sessionResult = await resolveWithSession(
    makeReq({ headers: { authorization: `Bearer ${rawPat}` } }),
    { scope: "tickets:read" }
  );
  assert.equal(sessionResult.ok, true);
  assert.equal(sessionResult.authType, "session");
  assert.equal(sessionResult.user.id, 1);
  assert.equal(sessionResult.tokenId, null);
  assert.equal(store.logs.length, 0);

  const resolveNoSession = createResolveApiActor({
    store,
    getSession: async () => null,
    respond: jsonRespond,
    now: () => now,
  });

  // Missing auth -> 401, no audit noise
  const missing = await resolveNoSession(makeReq(), { scope: "tickets:read" });
  assert.equal(missing.ok, false);
  assert.equal(missing.response.status, 401);
  assert.equal(store.logs.length, 0);

  // noc_ integration key -> 401 + audit row
  const integrationKey = await resolveNoSession(
    makeReq({ headers: { "x-api-key": "noc_deadbeef123456" } }),
    { scope: "tickets:read" }
  );
  assert.equal(integrationKey.ok, false);
  assert.equal(integrationKey.response.status, 401);
  assert.equal(store.logs.length, 1);
  assert.equal(store.logs[0].statusCode, 401);
  assert.equal(store.logs[0].userApiTokenId, null);

  // Valid Bearer nocu_ -> ok with live DB user fields and pending statusCode 0
  const bearerOk = await resolveNoSession(
    makeReq({ headers: { authorization: `Bearer ${rawPat}` } }),
    { scope: "tickets:read" }
  );
  assert.equal(bearerOk.ok, true);
  assert.equal(bearerOk.authType, "pat");
  assert.equal(bearerOk.tokenId, 10);
  assert.deepEqual(bearerOk.tokenScopes, ["tickets:read", "tickets:write"]);
  assert.equal(bearerOk.user.id, 42);
  assert.equal(bearerOk.user.role, "NOC Engineer");
  assert.equal(bearerOk.user.department, "NOC");
  assert.deepEqual(bearerOk.user.permissions, ["tickets.read", "tickets.write"]);
  assert.equal(bearerOk.session.user.id, 42);
  assert.equal(store.logs.at(-1).statusCode, 0);
  assert.equal(store.logs.at(-1).message, "pat read");

  // Valid X-API-Key nocu_ -> ok
  const apiKeyOk = await resolveNoSession(
    makeReq({ headers: { "x-api-key": rawPat } }),
    { scope: "tickets:read" }
  );
  assert.equal(apiKeyOk.ok, true);
  assert.equal(apiKeyOk.authType, "pat");
});

test("resolveApiActor rejects revoked, expired, and inactive-user tokens with 401 audit rows", async () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const activeUser = makeFakeUser({ id: 10, active: true });
  const inactiveUser = makeFakeUser({ id: 11, active: false });

  const rawRevoked = "nocu_revokedtoken1234567890";
  const rawExpired = "nocu_expiredtoken1234567890";
  const rawInactive = "nocu_inactivetoken1234567890";

  const store = createAuthFakeStore({
    tokens: [
      {
        id: 1,
        userId: activeUser.id,
        name: "revoked",
        keyPrefix: "nocu_revokedt",
        keyHash: hashPersonalToken(rawRevoked),
        scopes: '["tickets:read"]',
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        revokedAt: new Date("2026-12-28T00:00:00.000Z"),
        lastUsedAt: null,
      },
      {
        id: 2,
        userId: activeUser.id,
        name: "expired",
        keyPrefix: "nocu_expiredt",
        keyHash: hashPersonalToken(rawExpired),
        scopes: '["tickets:read"]',
        expiresAt: new Date("2026-12-29T09:59:59.000Z"),
        revokedAt: null,
        lastUsedAt: null,
      },
      {
        id: 3,
        userId: inactiveUser.id,
        name: "inactive",
        keyPrefix: "nocu_inactive",
        keyHash: hashPersonalToken(rawInactive),
        scopes: '["tickets:read"]',
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        revokedAt: null,
        lastUsedAt: null,
      },
    ],
    users: {
      [activeUser.id]: activeUser,
      [inactiveUser.id]: inactiveUser,
    },
  });

  const resolve = createResolveApiActor({
    store,
    getSession: async () => null,
    respond: jsonRespond,
    now: () => now,
  });

  for (const [raw, tokenId, userId] of [
    [rawRevoked, 1, activeUser.id],
    [rawExpired, 2, activeUser.id],
    [rawInactive, 3, inactiveUser.id],
  ]) {
    const res = await resolve(makeReq({ headers: { authorization: `Bearer ${raw}` } }), { scope: "tickets:read" });
    assert.equal(res.ok, false);
    assert.equal(res.response.status, 401);
    const lastLog = store.logs.at(-1);
    assert.equal(lastLog.statusCode, 401);
    assert.equal(lastLog.userApiTokenId, tokenId);
    assert.equal(lastLog.userId, userId);
  }
});

test("resolveApiActor enforces required scopes with 403 missingScopes and audit row", async () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const rawPat = "nocu_scopedtoken1234567890";
  const user = makeFakeUser();
  const store = createAuthFakeStore({
    tokens: [
      {
        id: 7,
        userId: user.id,
        name: "ReadOnly",
        keyPrefix: "nocu_scopedto",
        keyHash: hashPersonalToken(rawPat),
        scopes: JSON.stringify(["tickets:read", "reports:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        revokedAt: null,
        lastUsedAt: null,
      },
    ],
    users: { [user.id]: user },
  });

  const resolve = createResolveApiActor({
    store,
    getSession: async () => null,
    respond: jsonRespond,
    now: () => now,
  });

  const denied = await resolve(
    makeReq({ method: "POST", headers: { authorization: `Bearer ${rawPat}` } }),
    { scope: ["tickets:read", "tickets:write"] }
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.response.status, 403);
  assert.deepEqual(denied.response.body, {
    error: "Forbidden",
    missingScopes: ["tickets:write"],
  });
  assert.equal(store.logs.length, 1);
  assert.equal(store.logs[0].statusCode, 403);
  assert.equal(store.logs[0].userId, user.id);
  assert.equal(store.logs[0].userApiTokenId, 7);

  const allowPatFalse = await resolve(
    makeReq({ headers: { authorization: `Bearer ${rawPat}` } }),
    { scope: "tickets:read", allowPat: false }
  );
  assert.equal(allowPatFalse.ok, false);
  assert.equal(allowPatFalse.response.status, 401);
});

test("resolveApiActor enforces 120 req/min rate limit across GET and writes, ignoring old and 5xx rows", async () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const rawPat = "nocu_ratelimittoken12345678";
  const user = makeFakeUser();
  const recent = new Date(now.getTime() - 30_000);
  const older = new Date(now.getTime() - 61_000);

  const seedLogs = [
    ...Array.from({ length: 119 }, () => ({
      userId: user.id,
      userApiTokenId: 8,
      method: "GET",
      path: "/api/tickets",
      statusCode: 200,
      createdAt: recent,
    })),
    {
      userId: user.id,
      userApiTokenId: 8,
      method: "GET",
      path: "/api/tickets",
      statusCode: 200,
      createdAt: older,
    },
    {
      userId: user.id,
      userApiTokenId: 8,
      method: "POST",
      path: "/api/tickets",
      statusCode: 500,
      createdAt: recent,
    },
  ];

  const store = createAuthFakeStore({
    tokens: [
      {
        id: 8,
        userId: user.id,
        name: "RL",
        keyPrefix: "nocu_ratelimi",
        keyHash: hashPersonalToken(rawPat),
        scopes: JSON.stringify(["tickets:read", "tickets:write"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        revokedAt: null,
        lastUsedAt: null,
      },
    ],
    logs: seedLogs,
    users: { [user.id]: user },
  });

  const resolve = createResolveApiActor({
    store,
    getSession: async () => null,
    respond: jsonRespond,
    now: () => now,
  });

  // 120th request succeeds and records 1 pending audit row (statusCode 0)
  const ok120 = await resolve(
    makeReq({ method: "POST", headers: { authorization: `Bearer ${rawPat}` } }),
    { scope: "tickets:write" }
  );
  assert.equal(ok120.ok, true);
  assert.equal(store.logs.length, 122);
  const writeLog = store.logs.at(-1);
  assert.equal(writeLog.userId, user.id);
  assert.equal(writeLog.userApiTokenId, 8);
  assert.equal(writeLog.method, "POST");
  assert.equal(writeLog.statusCode, 0);
  assert.equal(writeLog.message, "pat write (status pending)");

  // Calling actor.audit enriches the existing row without adding a duplicate
  await ok120.audit(201, "ticket created", { ticketId: 55 });
  assert.equal(store.logs.length, 122);
  assert.equal(store.logs.at(-1).statusCode, 201);
  assert.equal(store.logs.at(-1).message, "ticket created");
  assert.equal(store.logs.at(-1).ticketId, 55);

  // 121st request (even GET) returns 429 + audit row
  const blocked = await resolve(
    makeReq({ method: "GET", headers: { authorization: `Bearer ${rawPat}` } }),
    { scope: "tickets:read" }
  );
  assert.equal(blocked.ok, false);
  assert.equal(blocked.response.status, 429);
  assert.equal(store.logs.at(-1).statusCode, 429);
  assert.equal(store.logs.at(-1).userApiTokenId, 8);
  assert.equal(store.logs.at(-1).userId, user.id);
});

test("resolveApiActor reject helper writes 401, 403, and 429 audit rows cleanly", async () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const rawPat = "nocu_rejecthelper1234567890";
  const user = makeFakeUser();
  const store = createAuthFakeStore({
    tokens: [
      {
        id: 15,
        userId: user.id,
        name: "Limited",
        keyPrefix: "nocu_rejecthe",
        keyHash: hashPersonalToken(rawPat),
        scopes: JSON.stringify(["tickets:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        revokedAt: null,
        lastUsedAt: null,
      },
    ],
    users: { [user.id]: user },
  });

  const resolve = createResolveApiActor({
    store,
    getSession: async () => null,
    respond: jsonRespond,
    now: () => now,
    rateLimitPerMinute: 1,
  });

  // 401: unknown token
  const res401 = await resolve(
    makeReq({ headers: { authorization: "Bearer nocu_unknown_token_value" } }),
    { scope: "tickets:read" }
  );
  assert.equal(res401.ok, false);
  assert.equal(res401.response.status, 401);
  assert.equal(store.logs.at(-1).statusCode, 401);
  assert.equal(store.logs.at(-1).message, "invalid personal access token");

  // 403: missing scope
  const res403 = await resolve(
    makeReq({ method: "POST", headers: { authorization: `Bearer ${rawPat}` } }),
    { scope: "tickets:write" }
  );
  assert.equal(res403.ok, false);
  assert.equal(res403.response.status, 403);
  assert.equal(store.logs.at(-1).statusCode, 403);
  assert.equal(store.logs.at(-1).userId, user.id);
  assert.equal(store.logs.at(-1).userApiTokenId, 15);

  // 429: pending statusCode: 0 row from an allowed request counts toward rate limit
  store.logs.length = 0;
  const okReq = await resolve(
    makeReq({ method: "GET", headers: { authorization: `Bearer ${rawPat}` } }),
    { scope: "tickets:read" }
  );
  assert.equal(okReq.ok, true);
  assert.equal(store.logs.at(-1).statusCode, 0);

  const res429 = await resolve(
    makeReq({ method: "GET", headers: { authorization: `Bearer ${rawPat}` } }),
    { scope: "tickets:read" }
  );
  assert.equal(res429.ok, false);
  assert.equal(res429.response.status, 429);
  assert.equal(store.logs.at(-1).statusCode, 429);
  assert.equal(store.logs.at(-1).userId, user.id);
  assert.equal(store.logs.at(-1).userApiTokenId, 15);
});

test("createUserApiTokenRecord acquires per-user pg_advisory_xact_lock inside $transaction before counting", async () => {
  const now = new Date("2026-12-29T00:00:00.000Z");
  const base = createFakeStore();
  const events = [];
  const origCount = base.userApiToken.count;
  const origCreate = base.userApiToken.create;
  base.userApiToken.count = async (args) => {
    events.push("count");
    return origCount(args);
  };
  base.userApiToken.create = async (args) => {
    events.push("create");
    return origCreate(args);
  };
  base.$transaction = async (fn) => {
    const tx = {
      ...base,
      async $executeRaw(strings, ...values) {
        events.push(`lock:${strings.join("?")}:${values.join(",")}`);
        return 1;
      },
    };
    return fn(tx);
  };

  const result = await createUserApiTokenRecord(base, {
    userId: 77,
    name: "Locked Token",
    scopes: ["tickets:read"],
    expiresInDays: 30,
    now,
  });
  assert.equal(result.token.userId, 77);
  assert.deepEqual(events, ["lock:SELECT pg_advisory_xact_lock(?):77", "count", "create"]);
});

test("resolveApiActor updates lastUsedAt with throttling", async () => {
  let current = new Date("2026-12-29T10:00:00.000Z");
  const rawPat = "nocu_lastusedtoken123456789";
  const user = makeFakeUser();
  const store = createAuthFakeStore({
    tokens: [
      {
        id: 12,
        userId: user.id,
        name: "LastUsed",
        keyPrefix: "nocu_lastused",
        keyHash: hashPersonalToken(rawPat),
        scopes: JSON.stringify(["tickets:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        revokedAt: null,
        lastUsedAt: null,
      },
    ],
    users: { [user.id]: user },
  });

  const resolve = createResolveApiActor({
    store,
    getSession: async () => null,
    respond: jsonRespond,
    now: () => current,
  });

  await resolve(makeReq({ headers: { authorization: `Bearer ${rawPat}` } }), { scope: "tickets:read" });
  await new Promise((r) => setImmediate(r));
  assert.equal(store.tokens[0].lastUsedAt.toISOString(), "2026-12-29T10:00:00.000Z");

  // 30s later -> throttled, does not update
  current = new Date("2026-12-29T10:00:30.000Z");
  await resolve(makeReq({ headers: { authorization: `Bearer ${rawPat}` } }), { scope: "tickets:read" });
  await new Promise((r) => setImmediate(r));
  assert.equal(store.tokens[0].lastUsedAt.toISOString(), "2026-12-29T10:00:00.000Z");

  // 61s later -> updates
  current = new Date("2026-12-29T10:01:01.000Z");
  await resolve(makeReq({ headers: { authorization: `Bearer ${rawPat}` } }), { scope: "tickets:read" });
  await new Promise((r) => setImmediate(r));
  assert.equal(store.tokens[0].lastUsedAt.toISOString(), "2026-12-29T10:01:01.000Z");
});
