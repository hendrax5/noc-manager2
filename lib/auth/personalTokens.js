import crypto from "node:crypto";

export const PAT_PREFIX = "nocu_";
export const INTEGRATION_KEY_PREFIX = "noc_";
export const PAT_EXPIRY_DAYS = Object.freeze([30, 90, 365]);
export const DEFAULT_PAT_EXPIRY_DAYS = 90;
export const MAX_ACTIVE_PAT_PER_USER = 10;
export const PAT_RATE_LIMIT_PER_MINUTE = 120;
export const PAT_LAST_USED_THROTTLE_MS = 60_000;

export const PAT_SCOPES = Object.freeze([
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

const PAT_SCOPE_SET = new Set(PAT_SCOPES);

export const PAT_PRESETS = Object.freeze({
  readonly_sla_tickets: Object.freeze({
    id: "readonly_sla_tickets",
    label: "Read-only SLA & Tiket",
    scopes: Object.freeze([
      "tickets:read",
      "reports:read",
      "dashboard:read",
    ]),
  }),
  ewo2_sla_agent: Object.freeze({
    id: "ewo2_sla_agent",
    label: "EWO2 / SLA Agent",
    scopes: Object.freeze([
      "tickets:read",
      "tickets:write",
      "reports:read",
      "assets:read",
      "dashboard:read",
      "workflows:read",
      "workflows:write",
    ]),
  }),
});

export class PatError extends Error {
  constructor(message, status = 400, code = "PAT_ERROR") {
    super(message);
    this.name = "PatError";
    this.status = status;
    this.code = code;
  }
}

export function hashPersonalToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

export function generatePersonalToken(randomBytesFn = crypto.randomBytes) {
  const raw = `${PAT_PREFIX}${randomBytesFn(24).toString("hex")}`;
  return {
    raw,
    keyPrefix: raw.slice(0, 13),
    keyHash: hashPersonalToken(raw),
  };
}

export function parseTokenScopes(raw) {
  if (Array.isArray(raw)) return raw.map(String);
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function normalizePatScopes(scopes) {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    throw new PatError("Minimal satu cakupan (scope) wajib dipilih.", 400, "PAT_EMPTY_SCOPES");
  }
  const unique = [];
  const seen = new Set();
  const invalid = [];
  for (const item of scopes) {
    const scope = String(item || "").trim();
    if (!scope || !PAT_SCOPE_SET.has(scope)) {
      invalid.push(scope || "(kosong)");
      continue;
    }
    if (!seen.has(scope)) {
      seen.add(scope);
      unique.push(scope);
    }
  }
  if (invalid.length > 0) {
    throw new PatError(`Scope tidak valid: ${invalid.join(", ")}`, 400, "PAT_INVALID_SCOPES");
  }
  return unique;
}

export function resolvePatExpiryDays(expiresInDays) {
  const value = expiresInDays === undefined || expiresInDays === null
    ? DEFAULT_PAT_EXPIRY_DAYS
    : Number(expiresInDays);
  if (!Number.isInteger(value) || !PAT_EXPIRY_DAYS.includes(value)) {
    throw new PatError(
      `Masa berlaku harus salah satu dari: ${PAT_EXPIRY_DAYS.join(", ")} hari.`,
      400,
      "PAT_INVALID_EXPIRY"
    );
  }
  return value;
}

export function computePatStatus(token, now = new Date()) {
  if (!token) return "revoked";
  if (token.revokedAt) return "revoked";
  if (new Date(token.expiresAt).getTime() <= now.getTime()) return "expired";
  return "active";
}

export function sanitizePat(token, now = new Date()) {
  if (!token) return null;
  return {
    id: token.id,
    userId: token.userId,
    name: token.name,
    keyPrefix: token.keyPrefix,
    scopes: parseTokenScopes(token.scopes),
    expiresAt: token.expiresAt,
    lastUsedAt: token.lastUsedAt ?? null,
    revokedAt: token.revokedAt ?? null,
    createdAt: token.createdAt,
    updatedAt: token.updatedAt,
    status: computePatStatus(token, now),
  };
}

export function buildPatData({
  userId,
  name,
  scopes,
  expiresInDays,
  now = new Date(),
  randomBytesFn = crypto.randomBytes,
}) {
  const parsedUserId = Number(userId);
  if (!Number.isInteger(parsedUserId) || parsedUserId <= 0) {
    throw new PatError("userId tidak valid.", 400, "PAT_INVALID_USER");
  }
  const trimmedName = String(name ?? "").trim();
  if (!trimmedName) {
    throw new PatError("Nama token wajib diisi.", 400, "PAT_EMPTY_NAME");
  }
  if (trimmedName.length > 100) {
    throw new PatError("Nama token maksimal 100 karakter.", 400, "PAT_NAME_TOO_LONG");
  }
  const validScopes = normalizePatScopes(scopes);
  const days = resolvePatExpiryDays(expiresInDays);
  const { raw, keyPrefix, keyHash } = generatePersonalToken(randomBytesFn);
  const expiresAt = new Date(now.getTime() + days * 86_400_000);

  return {
    raw,
    data: {
      userId: parsedUserId,
      name: trimmedName,
      keyPrefix,
      keyHash,
      scopes: JSON.stringify(validScopes),
      expiresAt,
    },
  };
}

export async function createUserApiTokenRecord(
  store,
  {
    userId,
    name,
    scopes,
    expiresInDays,
    now = new Date(),
    maxActive = MAX_ACTIVE_PAT_PER_USER,
    randomBytesFn = crypto.randomBytes,
  }
) {
  const { raw, data } = buildPatData({
    userId,
    name,
    scopes,
    expiresInDays,
    now,
    randomBytesFn,
  });

  const run = async (db) => {
    const activeCount = await db.userApiToken.count({
      where: {
        userId: data.userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
    });
    if (activeCount >= maxActive) {
      throw new PatError(
        `Batas maksimum ${maxActive} token aktif per pengguna telah tercapai.`,
        409,
        "PAT_QUOTA_EXCEEDED"
      );
    }
    return db.userApiToken.create({ data });
  };

  const created =
    typeof store.$transaction === "function"
      ? await store.$transaction(run)
      : await run(store);

  return {
    rawToken: raw,
    token: sanitizePat(created, now),
  };
}

export async function revokeUserApiTokenRecord(
  store,
  { tokenId, userId, isAdmin = false, now = new Date() }
) {
  const parsedId = Number(tokenId);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    throw new PatError("ID token tidak valid.", 400, "PAT_INVALID_ID");
  }

  const existing = await store.userApiToken.findUnique({
    where: { id: parsedId },
  });
  if (!existing) {
    throw new PatError("Token tidak ditemukan.", 404, "PAT_NOT_FOUND");
  }
  if (!isAdmin && existing.userId !== userId) {
    throw new PatError("Tidak memiliki akses untuk mencabut token ini.", 403, "PAT_FORBIDDEN");
  }
  if (existing.revokedAt) {
    return {
      token: sanitizePat(existing, now),
      alreadyRevoked: true,
    };
  }

  const updated = await store.userApiToken.update({
    where: { id: parsedId },
    data: { revokedAt: now },
  });
  return {
    token: sanitizePat(updated, now),
    alreadyRevoked: false,
  };
}

export function parsePatHeader(req) {
  const authHeader = req?.headers?.get?.("authorization");
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1].trim()) {
      return { header: "authorization", token: match[1].trim() };
    }
    return null;
  }

  const apiKey = req?.headers?.get?.("x-api-key");
  if (apiKey && apiKey.trim()) {
    return { header: "x-api-key", token: apiKey.trim() };
  }

  return null;
}

export function isPatFormat(token) {
  return (
    typeof token === "string" &&
    token.startsWith(PAT_PREFIX) &&
    token.length > PAT_PREFIX.length
  );
}

function getClientIp(req) {
  return (
    req?.headers?.get?.("x-forwarded-for")?.split(",")[0]?.trim() ||
    req?.headers?.get?.("x-real-ip") ||
    null
  );
}

function getRequestMeta(req) {
  let path = "/";
  try {
    path = new URL(req.url).pathname;
  } catch {
    path = String(req?.url || "/");
  }
  return {
    method: String(req?.method || "GET").toUpperCase(),
    path,
    ip: getClientIp(req),
  };
}

export async function writePatAudit(
  store,
  {
    userId = null,
    userApiTokenId = null,
    method,
    path,
    statusCode,
    ip = null,
    externalRef = null,
    ticketId = null,
    message = null,
    createdAt,
  }
) {
  try {
    const data = {
      integrationAppId: null,
      userId,
      userApiTokenId,
      method,
      path,
      statusCode,
      ip,
      externalRef,
      ticketId,
      message,
    };
    if (createdAt) data.createdAt = createdAt;
    return await store.integrationAuditLog.create({ data });
  } catch (err) {
    console.warn("[pat:audit]", err.message);
    return null;
  }
}

export async function checkPatRateLimit(
  store,
  { tokenId, now = new Date(), limit = PAT_RATE_LIMIT_PER_MINUTE }
) {
  const since = new Date(now.getTime() - 60_000);
  const count = await store.integrationAuditLog.count({
    where: {
      userApiTokenId: tokenId,
      createdAt: { gte: since },
      statusCode: { lt: 500 },
    },
  });
  return { allowed: count < limit, count, limit };
}

export function buildSessionFromUser(user) {
  return {
    user: {
      id: user.id,
      name: user.name ?? null,
      email: user.email,
      roleId: user.roleId,
      departmentId: user.departmentId,
      role: user.role?.name ?? null,
      permissions: Array.isArray(user.role?.permissions) ? user.role.permissions : [],
      department: user.department?.name ?? null,
      avatarUrl: user.avatarUrl ?? null,
      signature: user.signature ?? null,
    },
  };
}

export function createResolveApiActor({
  store,
  getSession,
  respond,
  now = () => new Date(),
  rateLimitPerMinute = PAT_RATE_LIMIT_PER_MINUTE,
  lastUsedThrottleMs = PAT_LAST_USED_THROTTLE_MS,
}) {
  return async function resolveApiActor(req, { scope, allowPat = true } = {}) {
    const session = await getSession();
    if (session?.user) {
      return {
        ok: true,
        session,
        user: session.user,
        authType: "session",
        tokenId: null,
        tokenScopes: null,
        audit: async () => {},
      };
    }

    const { method, path, ip } = getRequestMeta(req);
    const parsed = parsePatHeader(req);
    if (!parsed) {
      return {
        ok: false,
        response: respond({ error: "Unauthorized" }, 401),
      };
    }

    if (!allowPat) {
      await writePatAudit(store, {
        method,
        path,
        statusCode: 401,
        ip,
        message: "pat not allowed on this route",
        createdAt: now(),
      });
      return {
        ok: false,
        response: respond({ error: "Unauthorized: Personal access token is not allowed on this route" }, 401),
      };
    }

    if (!isPatFormat(parsed.token)) {
      const isIntegrationKey = parsed.token.startsWith(INTEGRATION_KEY_PREFIX);
      await writePatAudit(store, {
        method,
        path,
        statusCode: 401,
        ip,
        message: isIntegrationKey ? "integration key rejected on PAT route" : "invalid pat format",
        createdAt: now(),
      });
      return {
        ok: false,
        response: respond({ error: "Unauthorized: Invalid personal access token" }, 401),
      };
    }

    const currentTime = now();
    const keyHash = hashPersonalToken(parsed.token);
    const tokenRecord = await store.userApiToken.findUnique({
      where: { keyHash },
      include: { user: { include: { role: true, department: true } } },
    });

    if (!tokenRecord) {
      await writePatAudit(store, {
        method,
        path,
        statusCode: 401,
        ip,
        message: "invalid personal access token",
        createdAt: currentTime,
      });
      return {
        ok: false,
        response: respond({ error: "Unauthorized: Invalid personal access token" }, 401),
      };
    }

    if (tokenRecord.revokedAt) {
      await writePatAudit(store, {
        userId: tokenRecord.userId,
        userApiTokenId: tokenRecord.id,
        method,
        path,
        statusCode: 401,
        ip,
        message: "token revoked",
        createdAt: currentTime,
      });
      return {
        ok: false,
        response: respond({ error: "Unauthorized: Token has been revoked" }, 401),
      };
    }

    if (new Date(tokenRecord.expiresAt).getTime() <= currentTime.getTime()) {
      await writePatAudit(store, {
        userId: tokenRecord.userId,
        userApiTokenId: tokenRecord.id,
        method,
        path,
        statusCode: 401,
        ip,
        message: "token expired",
        createdAt: currentTime,
      });
      return {
        ok: false,
        response: respond({ error: "Unauthorized: Token has expired" }, 401),
      };
    }

    if (!tokenRecord.user || tokenRecord.user.active === false) {
      await writePatAudit(store, {
        userId: tokenRecord.userId,
        userApiTokenId: tokenRecord.id,
        method,
        path,
        statusCode: 401,
        ip,
        message: "user inactive",
        createdAt: currentTime,
      });
      return {
        ok: false,
        response: respond({ error: "Unauthorized: User account is inactive" }, 401),
      };
    }

    const rateLimit = await checkPatRateLimit(store, {
      tokenId: tokenRecord.id,
      now: currentTime,
      limit: rateLimitPerMinute,
    });
    if (!rateLimit.allowed) {
      await writePatAudit(store, {
        userId: tokenRecord.userId,
        userApiTokenId: tokenRecord.id,
        method,
        path,
        statusCode: 429,
        ip,
        message: "rate limit exceeded",
        createdAt: currentTime,
      });
      return {
        ok: false,
        response: respond({ error: "Too Many Requests" }, 429),
      };
    }

    const requiredScopes = Array.isArray(scope) ? scope : scope ? [scope] : [];
    const tokenScopes = parseTokenScopes(tokenRecord.scopes);
    const missing = requiredScopes.filter((s) => !tokenScopes.includes(s));
    if (missing.length > 0) {
      await writePatAudit(store, {
        userId: tokenRecord.userId,
        userApiTokenId: tokenRecord.id,
        method,
        path,
        statusCode: 403,
        ip,
        message: `missing scopes: ${missing.join(",")}`,
        createdAt: currentTime,
      });
      return {
        ok: false,
        response: respond({ error: "Forbidden", missingScopes: missing }, 403),
      };
    }

    const isWrite = method !== "GET" && method !== "HEAD";
    const auditRow = await writePatAudit(store, {
      userId: tokenRecord.userId,
      userApiTokenId: tokenRecord.id,
      method,
      path,
      statusCode: 200,
      ip,
      message: isWrite ? "pat write" : "pat read",
      createdAt: currentTime,
    });

    const audit = async (statusCode, message, extra = {}) => {
      if (auditRow?.id && typeof store.integrationAuditLog?.update === "function") {
        try {
          const data = {};
          if (statusCode !== undefined) data.statusCode = statusCode;
          if (message !== undefined) data.message = message;
          if (extra.ticketId !== undefined) data.ticketId = extra.ticketId;
          if (extra.externalRef !== undefined) data.externalRef = extra.externalRef;
          await store.integrationAuditLog.update({
            where: { id: auditRow.id },
            data,
          });
          return;
        } catch (err) {
          console.warn("[pat:audit:update]", err.message);
        }
      }
      await writePatAudit(store, {
        userId: tokenRecord.userId,
        userApiTokenId: tokenRecord.id,
        method,
        path,
        statusCode: statusCode ?? 200,
        ip,
        ticketId: extra.ticketId ?? null,
        externalRef: extra.externalRef ?? null,
        message: message ?? null,
        createdAt: now(),
      });
    };

    const lastUsedMs = tokenRecord.lastUsedAt
      ? new Date(tokenRecord.lastUsedAt).getTime()
      : 0;
    if (!lastUsedMs || currentTime.getTime() - lastUsedMs >= lastUsedThrottleMs) {
      Promise.resolve(
        store.userApiToken.update({
          where: { id: tokenRecord.id },
          data: { lastUsedAt: currentTime },
        })
      ).catch((err) => console.warn("[pat:lastUsedAt]", err.message));
    }

    const builtSession = buildSessionFromUser(tokenRecord.user);
    return {
      ok: true,
      session: builtSession,
      user: builtSession.user,
      authType: "pat",
      tokenId: tokenRecord.id,
      tokenScopes,
      audit,
    };
  };
}
