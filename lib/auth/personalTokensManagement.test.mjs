import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PAT_SCOPES,
  PAT_EXPIRY_DAYS,
  DEFAULT_PAT_EXPIRY_DAYS,
  MAX_ACTIVE_PAT_PER_USER,
  hashPersonalToken,
} from "./personalTokens.js";
import {
  canManageUsers,
  handleProfileTokensGet,
  handleProfileTokensPost,
  handleProfileTokenDelete,
  handleAdminUserTokensGet,
  handleAdminUserTokenDelete,
} from "../../app/api/profile/tokens/shared.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");

function createFakeStore({ tokens = [], users = {} } = {}) {
  const rows = tokens.map((t) => ({ ...t }));
  const logs = [];
  const findUniqueCalls = [];
  let nextId = rows.reduce((max, t) => Math.max(max, t.id || 0), 0) + 1;
  let nextLogId = 1;

  return {
    rows,
    logs,
    findUniqueCalls,
    integrationAuditLog: {
      async create({ data }) {
        const row = { id: nextLogId++, ...data };
        logs.push(row);
        return { ...row };
      },
    },
    user: {
      async findUnique({ where }) {
        const user = users[where.id];
        return user ? { ...user } : null;
      },
    },
    userApiToken: {
      async findMany({ where, orderBy }) {
        let result = rows.filter((t) =>
          where?.userId !== undefined ? t.userId === where.userId : true
        );
        if (orderBy?.createdAt === "desc") {
          result = [...result].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
        }
        return result.map((t) => ({ ...t }));
      },
      async count({ where }) {
        return rows.filter((t) => {
          if (where.userId !== undefined && t.userId !== where.userId) return false;
          if (where.revokedAt === null && t.revokedAt !== null) return false;
          if (
            where.expiresAt?.gt &&
            !(new Date(t.expiresAt).getTime() > where.expiresAt.gt.getTime())
          ) {
            return false;
          }
          return true;
        }).length;
      },
      async create({ data }) {
        const created = {
          id: nextId++,
          ...data,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: new Date("2026-12-29T10:00:00.000Z"),
          updatedAt: new Date("2026-12-29T10:00:00.000Z"),
        };
        rows.push(created);
        return { ...created };
      },
      async findUnique(args) {
        findUniqueCalls.push(args);
        const found = rows.find((t) => t.id === args.where.id);
        if (!found) return null;
        if (args.select) {
          const picked = {};
          for (const [k, v] of Object.entries(args.select)) {
            if (v) picked[k] = found[k];
          }
          return picked;
        }
        return { ...found };
      },
      async update({ where, data }) {
        const idx = rows.findIndex((t) => t.id === where.id);
        if (idx === -1) throw new Error("Token not found");
        rows[idx] = { ...rows[idx], ...data, updatedAt: new Date("2026-12-29T11:00:00.000Z") };
        return { ...rows[idx] };
      },
    },
  };
}

function makeReq({ method = "GET", url = "https://noc.example/api/profile/tokens", headers = {}, body } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    if (!init.headers["content-type"]) init.headers["content-type"] = "application/json";
  }
  return new Request(url, init);
}

const respond = (body, status = 200) => ({ status, body });

test("canManageUsers accepts Admin role only", () => {
  assert.equal(canManageUsers(null), false);
  assert.equal(canManageUsers({ user: { id: 1, role: "NOC Engineer", permissions: ["tickets.read"] } }), false);
  assert.equal(canManageUsers({ user: { id: 3, role: "Manager", permissions: ["manage_users"] } }), false);
  assert.equal(canManageUsers({ user: { id: 2, role: "Admin", permissions: [] } }), true);
});

test("all PAT management endpoints strictly reject requests without session even with Bearer nocu_ token", async () => {
  const rawPat = "nocu_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const store = createFakeStore({
    tokens: [
      {
        id: 1,
        userId: 7,
        name: "Existing",
        keyPrefix: rawPat.slice(0, 13),
        keyHash: hashPersonalToken(rawPat),
        scopes: JSON.stringify(["tickets:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-12-29T00:00:00.000Z"),
        updatedAt: new Date("2026-12-29T00:00:00.000Z"),
      },
    ],
    users: { 7: { id: 7, email: "dina@servicex.id" } },
  });
  const deps = { store, getSession: async () => null, respond };
  const patHeaders = { authorization: `Bearer ${rawPat}` };

  const checks = [
    await handleProfileTokensGet(deps)(makeReq({ headers: patHeaders })),
    await handleProfileTokensPost(deps)(
      makeReq({ method: "POST", headers: patHeaders, body: { name: "New", scopes: ["tickets:read"] } })
    ),
    await handleProfileTokenDelete(deps)(
      makeReq({ method: "DELETE", headers: patHeaders }),
      { params: Promise.resolve({ id: "1" }) }
    ),
    await handleAdminUserTokensGet(deps)(
      makeReq({ url: "https://noc.example/api/users/7/tokens", headers: patHeaders }),
      { params: Promise.resolve({ id: "7" }) }
    ),
    await handleAdminUserTokenDelete(deps)(
      makeReq({ method: "DELETE", url: "https://noc.example/api/users/7/tokens/1", headers: patHeaders }),
      { params: Promise.resolve({ id: "7", tokenId: "1" }) }
    ),
  ];

  for (const res of checks) {
    assert.equal(res.status, 401);
  }
  assert.equal(store.rows.length, 1);
  assert.equal(store.rows[0].revokedAt, null);
});

test("profile GET lists only caller tokens sanitized with metadata and configuration options", async () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const store = createFakeStore({
    tokens: [
      {
        id: 1,
        userId: 7,
        name: "Active Token",
        keyPrefix: "nocu_11111111",
        keyHash: "secret-hash-1",
        scopes: JSON.stringify(["tickets:read", "reports:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        lastUsedAt: new Date("2026-12-29T09:00:00.000Z"),
        revokedAt: null,
        createdAt: new Date("2026-12-20T00:00:00.000Z"),
        updatedAt: new Date("2026-12-29T09:00:00.000Z"),
      },
      {
        id: 2,
        userId: 7,
        name: "Revoked Token",
        keyPrefix: "nocu_22222222",
        keyHash: "secret-hash-2",
        scopes: JSON.stringify(["tickets:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        lastUsedAt: null,
        revokedAt: new Date("2026-12-25T00:00:00.000Z"),
        createdAt: new Date("2026-12-21T00:00:00.000Z"),
        updatedAt: new Date("2026-12-25T00:00:00.000Z"),
      },
      {
        id: 3,
        userId: 7,
        name: "Expired Token",
        keyPrefix: "nocu_33333333",
        keyHash: "secret-hash-3",
        scopes: JSON.stringify(["dashboard:read"]),
        expiresAt: new Date("2026-12-28T00:00:00.000Z"),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-12-22T00:00:00.000Z"),
        updatedAt: new Date("2026-12-22T00:00:00.000Z"),
      },
      {
        id: 4,
        userId: 99,
        name: "Someone Else Token",
        keyPrefix: "nocu_99999999",
        keyHash: "secret-hash-99",
        scopes: JSON.stringify(["tickets:write"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-12-23T00:00:00.000Z"),
        updatedAt: new Date("2026-12-23T00:00:00.000Z"),
      },
    ],
  });

  const res = await handleProfileTokensGet({
    store,
    getSession: async () => ({ user: { id: 7, role: "NOC Engineer", permissions: [] } }),
    respond,
    now: () => now,
  })(makeReq());

  assert.equal(res.status, 200);
  assert.equal(res.body.tokens.length, 3);
  assert.equal(res.body.activeCount, 1);
  assert.equal(res.body.maxActive, MAX_ACTIVE_PAT_PER_USER);
  assert.deepEqual(res.body.availableScopes, [...PAT_SCOPES]);
  assert.deepEqual(res.body.expiryOptions, [...PAT_EXPIRY_DAYS]);
  assert.equal(res.body.defaultExpiryDays, DEFAULT_PAT_EXPIRY_DAYS);
  assert.equal(res.body.presets.length, 2);
  assert.deepEqual(
    res.body.tokens.map((t) => [t.id, t.status]),
    [
      [3, "expired"],
      [2, "revoked"],
      [1, "active"],
    ]
  );

  for (const token of res.body.tokens) {
    assert.equal("keyHash" in token, false);
    assert.equal("token" in token, false);
  }
});

test("profile POST returns 201 with raw token once, validates input, and enforces 10-active quota", async () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const store = createFakeStore({
    tokens: Array.from({ length: 9 }, (_, i) => ({
      id: i + 1,
      userId: 5,
      name: `active-${i}`,
      keyPrefix: `nocu_0000000${i}`,
      keyHash: `hash-${i}`,
      scopes: JSON.stringify(["tickets:read"]),
      expiresAt: new Date("2027-02-01T00:00:00.000Z"),
      lastUsedAt: null,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    })),
  });

  const post = handleProfileTokensPost({
    store,
    getSession: async () => ({ user: { id: 5, role: "NOC Engineer", permissions: [] } }),
    respond,
    now: () => now,
  });

  const badJson = await post(makeReq({ method: "POST", body: "{invalid" }));
  assert.equal(badJson.status, 400);

  const emptyName = await post(
    makeReq({ method: "POST", body: { name: "  ", scopes: ["tickets:read"] } })
  );
  assert.equal(emptyName.status, 400);

  const badScope = await post(
    makeReq({ method: "POST", body: { name: "Bad", scopes: ["admin:all"] } })
  );
  assert.equal(badScope.status, 400);

  const badExpiry = await post(
    makeReq({ method: "POST", body: { name: "Bad Exp", scopes: ["tickets:read"], expiresInDays: 7 } })
  );
  assert.equal(badExpiry.status, 400);

  const created = await post(
    makeReq({
      method: "POST",
      body: { name: "EWO2 Agent", scopes: ["tickets:read", "reports:read"], expiresInDays: 30 },
    })
  );
  assert.equal(created.status, 201);
  assert.equal(created.body.token.startsWith("nocu_"), true);
  assert.equal(created.body.keyPrefix, created.body.token.slice(0, 13));
  assert.equal(created.body.status, "active");
  assert.equal("keyHash" in created.body, false);
  assert.deepEqual(created.body.scopes, ["tickets:read", "reports:read"]);
  assert.equal(store.logs.length, 1);
  assert.equal(store.logs[0].statusCode, 201);
  assert.equal(store.logs[0].message, "pat created");
  assert.equal(store.logs[0].userId, 5);
  assert.equal(store.logs[0].userApiTokenId, created.body.id);

  // 11th active token hits quota
  const overQuota = await post(
    makeReq({ method: "POST", body: { name: "Overflow", scopes: ["tickets:read"] } })
  );
  assert.equal(overQuota.status, 409);
  assert.equal(overQuota.body.code, "PAT_QUOTA_EXCEEDED");

  // Subsequent GET never exposes the raw token or keyHash
  const listRes = await handleProfileTokensGet({
    store,
    getSession: async () => ({ user: { id: 5, role: "NOC Engineer", permissions: [] } }),
    respond,
    now: () => now,
  })(makeReq());
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.activeCount, 10);
  const found = listRes.body.tokens.find((t) => t.id === created.body.id);
  assert.ok(found);
  assert.equal("token" in found, false);
  assert.equal("keyHash" in found, false);
});

test("profile DELETE enforces ownership and handles invalid, missing, and already-revoked tokens", async () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const store = createFakeStore({
    tokens: [
      {
        id: 10,
        userId: 5,
        name: "Mine",
        keyPrefix: "nocu_55555555",
        keyHash: "hash-5",
        scopes: JSON.stringify(["tickets:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 20,
        userId: 9,
        name: "Other",
        keyPrefix: "nocu_99999999",
        keyHash: "hash-9",
        scopes: JSON.stringify(["tickets:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
  });

  const del = handleProfileTokenDelete({
    store,
    getSession: async () => ({ user: { id: 5, role: "NOC Engineer", permissions: [] } }),
    respond,
    now: () => now,
  });

  const invalid = await del(makeReq({ method: "DELETE" }), { params: Promise.resolve({ id: "abc" }) });
  assert.equal(invalid.status, 400);

  const missing = await del(makeReq({ method: "DELETE" }), { params: Promise.resolve({ id: "999" }) });
  assert.equal(missing.status, 404);

  const forbidden = await del(makeReq({ method: "DELETE" }), { params: Promise.resolve({ id: "20" }) });
  assert.equal(forbidden.status, 403);
  assert.equal(store.rows[1].revokedAt, null);

  const revoked = await del(makeReq({ method: "DELETE" }), { params: Promise.resolve({ id: "10" }) });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.token.status, "revoked");
  assert.equal(revoked.body.alreadyRevoked, false);
  assert.equal("keyHash" in revoked.body.token, false);
  assert.equal(store.logs.length, 1);
  assert.equal(store.logs[0].statusCode, 200);
  assert.equal(store.logs[0].message, "pat revoked");
  assert.equal(store.logs[0].userId, 5);
  assert.equal(store.logs[0].userApiTokenId, 10);

  const second = await del(makeReq({ method: "DELETE" }), { params: Promise.resolve({ id: "10" }) });
  assert.equal(second.status, 200);
  assert.equal(second.body.alreadyRevoked, true);
  assert.equal(store.logs.length, 1);
});

test("admin user tokens GET & DELETE require Admin role only, omit keyHash select, verify ownership, and audit revoke", async () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const store = createFakeStore({
    users: {
      10: { id: 10, email: "user10@servicex.id" },
      11: { id: 11, email: "user11@servicex.id" },
    },
    tokens: [
      {
        id: 101,
        userId: 10,
        name: "User10 Agent",
        keyPrefix: "nocu_10101010",
        keyHash: "hash-101",
        scopes: JSON.stringify(["tickets:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 202,
        userId: 11,
        name: "User11 Agent",
        keyPrefix: "nocu_20202020",
        keyHash: "hash-202",
        scopes: JSON.stringify(["reports:read"]),
        expiresAt: new Date("2027-03-01T00:00:00.000Z"),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
  });

  // Non-admin gets 403 on both GET and DELETE
  const nonAdminDeps = {
    store,
    getSession: async () => ({ user: { id: 10, role: "NOC Engineer", permissions: ["tickets.read"] } }),
    respond,
    now: () => now,
  };
  assert.equal(
    (await handleAdminUserTokensGet(nonAdminDeps)(makeReq(), { params: Promise.resolve({ id: "11" }) })).status,
    403
  );
  assert.equal(
    (
      await handleAdminUserTokenDelete(nonAdminDeps)(makeReq({ method: "DELETE" }), {
        params: Promise.resolve({ id: "11", tokenId: "202" }),
      })
    ).status,
    403
  );

  // Admin role can list sanitized tokens for user 10
  const adminDeps = {
    store,
    getSession: async () => ({ user: { id: 1, role: "Admin", permissions: [] } }),
    respond,
    now: () => now,
  };
  const missingUser = await handleAdminUserTokensGet(adminDeps)(makeReq(), {
    params: Promise.resolve({ id: "999" }),
  });
  assert.equal(missingUser.status, 404);

  const list = await handleAdminUserTokensGet(adminDeps)(makeReq(), {
    params: Promise.resolve({ id: "10" }),
  });
  assert.equal(list.status, 200);
  assert.equal(list.body.userId, 10);
  assert.equal(list.body.tokens.length, 1);
  assert.equal(list.body.activeCount, 1);
  assert.equal("keyHash" in list.body.tokens[0], false);

  // Mismatched userId and tokenId returns 404 and does not revoke token 202
  const mismatch = await handleAdminUserTokenDelete(adminDeps)(makeReq({ method: "DELETE" }), {
    params: Promise.resolve({ id: "10", tokenId: "202" }),
  });
  assert.equal(mismatch.status, 404);
  assert.equal(store.rows[1].revokedAt, null);

  // Non-Admin with manage_users permission is also rejected with 403
  const managerDeps = {
    store,
    getSession: async () => ({ user: { id: 2, role: "Manager", permissions: ["manage_users"] } }),
    respond,
    now: () => now,
  };
  assert.equal(
    (await handleAdminUserTokensGet(managerDeps)(makeReq(), { params: Promise.resolve({ id: "10" }) })).status,
    403
  );
  assert.equal(
    (
      await handleAdminUserTokenDelete(managerDeps)(makeReq({ method: "DELETE" }), {
        params: Promise.resolve({ id: "10", tokenId: "101" }),
      })
    ).status,
    403
  );
  assert.equal(store.rows[0].revokedAt, null);

  // Admin role revokes user 10's token 101 without selecting keyHash and writes audit log
  const revoked = await handleAdminUserTokenDelete(adminDeps)(makeReq({ method: "DELETE" }), {
    params: Promise.resolve({ id: "10", tokenId: "101" }),
  });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.token.status, "revoked");
  assert.equal(revoked.body.alreadyRevoked, false);
  assert.equal("keyHash" in revoked.body.token, false);
  assert.deepEqual(store.findUniqueCalls[0].select, { id: true, userId: true });
  assert.equal(store.logs.length, 1);
  assert.equal(store.logs[0].statusCode, 200);
  assert.equal(store.logs[0].message, "pat admin revoked");
  assert.equal(store.logs[0].userId, 1);
  assert.equal(store.logs[0].userApiTokenId, 101);
});

test("route files under profile/tokens and users/[id]/tokens never reference resolveApiActor", () => {
  const routeFiles = [
    "app/api/profile/tokens/shared.js",
    "app/api/profile/tokens/route.js",
    "app/api/profile/tokens/[id]/route.js",
    "app/api/users/[id]/tokens/route.js",
    "app/api/users/[id]/tokens/[tokenId]/route.js",
  ];
  for (const rel of routeFiles) {
    const abs = path.join(repoRoot, rel);
    assert.equal(fs.existsSync(abs), true, `missing route file: ${rel}`);
    const content = fs.readFileSync(abs, "utf8");
    assert.equal(
      content.includes("resolveApiActor"),
      false,
      `${rel} must never reference resolveApiActor`
    );
  }
});
