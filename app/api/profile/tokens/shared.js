import {
  PAT_SCOPES,
  PAT_PRESETS,
  PAT_EXPIRY_DAYS,
  DEFAULT_PAT_EXPIRY_DAYS,
  MAX_ACTIVE_PAT_PER_USER,
  PatError,
  sanitizePat,
  createUserApiTokenRecord,
  revokeUserApiTokenRecord,
  writePatAudit,
} from "../../../../lib/auth/personalTokens.js";

const SAFE_TOKEN_SELECT = {
  id: true,
  userId: true,
  name: true,
  keyPrefix: true,
  scopes: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
  updatedAt: true,
};

export function parsePositiveInt(raw) {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  const str = String(raw ?? "").trim();
  if (!/^\d+$/.test(str)) return null;
  const value = Number(str);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function canManageUsers(session) {
  return session?.user?.role === "Admin";
}

function getAuditMeta(req, fallbackMethod, fallbackPath) {
  let path = fallbackPath;
  try {
    if (req?.url) path = new URL(req.url).pathname;
  } catch {
    path = fallbackPath;
  }
  const ip =
    req?.headers?.get?.("x-forwarded-for")?.split(",")[0]?.trim() ||
    req?.headers?.get?.("x-real-ip") ||
    null;
  return {
    method: String(req?.method || fallbackMethod).toUpperCase(),
    path,
    ip,
  };
}

function handlePatError(err, respond, fallbackMessage = "Internal Server Error") {
  if (err instanceof PatError || (err && typeof err.status === "number" && err.name === "PatError")) {
    return respond({ error: err.message, code: err.code }, err.status);
  }
  console.error("[pat:management]", err);
  return respond({ error: fallbackMessage }, 500);
}

export async function listUserTokens(store, userId, now = new Date()) {
  const rows = await store.userApiToken.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: SAFE_TOKEN_SELECT,
  });
  return rows.map((row) => sanitizePat(row, now));
}

export function handleProfileTokensGet({ store, getSession, respond, now = () => new Date() }) {
  return async function GET() {
    try {
      const session = await getSession();
      if (!session?.user) {
        return respond({ error: "Unauthorized" }, 401);
      }
      const userId = parsePositiveInt(session.user.id);
      if (!userId) {
        return respond({ error: "Unauthorized" }, 401);
      }

      const currentTime = now();
      const tokens = await listUserTokens(store, userId, currentTime);
      const activeCount = tokens.filter((t) => t.status === "active").length;

      return respond(
        {
          tokens,
          activeCount,
          maxActive: MAX_ACTIVE_PAT_PER_USER,
          availableScopes: [...PAT_SCOPES],
          presets: Object.values(PAT_PRESETS).map((preset) => ({
            id: preset.id,
            label: preset.label,
            scopes: [...preset.scopes],
          })),
          expiryOptions: [...PAT_EXPIRY_DAYS],
          defaultExpiryDays: DEFAULT_PAT_EXPIRY_DAYS,
        },
        200
      );
    } catch (err) {
      return handlePatError(err, respond, "Gagal memuat daftar token.");
    }
  };
}

export function handleProfileTokensPost({ store, getSession, respond, now = () => new Date() }) {
  return async function POST(req) {
    try {
      const session = await getSession();
      if (!session?.user) {
        return respond({ error: "Unauthorized" }, 401);
      }
      const userId = parsePositiveInt(session.user.id);
      if (!userId) {
        return respond({ error: "Unauthorized" }, 401);
      }

      let body;
      try {
        body = await req.json();
      } catch {
        return respond({ error: "Format JSON tidak valid." }, 400);
      }

      const currentTime = now();
      const created = await createUserApiTokenRecord(store, {
        userId,
        name: body?.name,
        scopes: body?.scopes,
        expiresInDays: body?.expiresInDays,
        now: currentTime,
      });

      await writePatAudit(store, {
        userId,
        userApiTokenId: created.token.id,
        ...getAuditMeta(req, "POST", "/api/profile/tokens"),
        statusCode: 201,
        message: "pat created",
        createdAt: currentTime,
      });

      return respond({ ...created.token, token: created.rawToken }, 201);
    } catch (err) {
      return handlePatError(err, respond, "Gagal membuat token.");
    }
  };
}

export function handleProfileTokenDelete({ store, getSession, respond, now = () => new Date() }) {
  return async function DELETE(req, context) {
    try {
      const session = await getSession();
      if (!session?.user) {
        return respond({ error: "Unauthorized" }, 401);
      }
      const userId = parsePositiveInt(session.user.id);
      if (!userId) {
        return respond({ error: "Unauthorized" }, 401);
      }

      const resolvedParams = await context?.params;
      const tokenId = parsePositiveInt(resolvedParams?.id);
      if (!tokenId) {
        return respond({ error: "ID token tidak valid.", code: "PAT_INVALID_ID" }, 400);
      }

      const currentTime = now();
      const result = await revokeUserApiTokenRecord(store, {
        tokenId,
        userId,
        isAdmin: false,
        now: currentTime,
      });

      if (!result.alreadyRevoked) {
        await writePatAudit(store, {
          userId,
          userApiTokenId: result.token.id,
          ...getAuditMeta(req, "DELETE", `/api/profile/tokens/${tokenId}`),
          statusCode: 200,
          message: "pat revoked",
          createdAt: currentTime,
        });
      }

      return respond({ token: result.token, alreadyRevoked: result.alreadyRevoked }, 200);
    } catch (err) {
      return handlePatError(err, respond, "Gagal mencabut token.");
    }
  };
}

export function handleAdminUserTokensGet({ store, getSession, respond, now = () => new Date() }) {
  return async function GET(_req, context) {
    try {
      const session = await getSession();
      if (!session?.user) {
        return respond({ error: "Unauthorized" }, 401);
      }
      if (!canManageUsers(session)) {
        return respond({ error: "Forbidden" }, 403);
      }

      const resolvedParams = await context?.params;
      const targetUserId = parsePositiveInt(resolvedParams?.id);
      if (!targetUserId) {
        return respond({ error: "ID pengguna tidak valid." }, 400);
      }

      if (typeof store.user?.findUnique === "function") {
        const targetUser = await store.user.findUnique({
          where: { id: targetUserId },
          select: { id: true },
        });
        if (!targetUser) {
          return respond({ error: "Pengguna tidak ditemukan." }, 404);
        }
      }

      const currentTime = now();
      const tokens = await listUserTokens(store, targetUserId, currentTime);
      const activeCount = tokens.filter((t) => t.status === "active").length;

      return respond(
        {
          userId: targetUserId,
          tokens,
          activeCount,
          maxActive: MAX_ACTIVE_PAT_PER_USER,
        },
        200
      );
    } catch (err) {
      return handlePatError(err, respond, "Gagal memuat daftar token pengguna.");
    }
  };
}

export function handleAdminUserTokenDelete({ store, getSession, respond, now = () => new Date() }) {
  return async function DELETE(req, context) {
    try {
      const session = await getSession();
      if (!session?.user) {
        return respond({ error: "Unauthorized" }, 401);
      }
      if (!canManageUsers(session)) {
        return respond({ error: "Forbidden" }, 403);
      }

      const resolvedParams = await context?.params;
      const targetUserId = parsePositiveInt(resolvedParams?.id);
      if (!targetUserId) {
        return respond({ error: "ID pengguna tidak valid." }, 400);
      }
      const tokenId = parsePositiveInt(resolvedParams?.tokenId);
      if (!tokenId) {
        return respond({ error: "ID token tidak valid.", code: "PAT_INVALID_ID" }, 400);
      }

      const existing = await store.userApiToken.findUnique({
        where: { id: tokenId },
        select: { id: true, userId: true },
      });
      if (!existing || existing.userId !== targetUserId) {
        return respond({ error: "Token tidak ditemukan.", code: "PAT_NOT_FOUND" }, 404);
      }

      const actorId = parsePositiveInt(session.user.id) ?? 0;
      const currentTime = now();
      const result = await revokeUserApiTokenRecord(store, {
        tokenId,
        userId: actorId,
        isAdmin: true,
        now: currentTime,
      });

      if (!result.alreadyRevoked) {
        await writePatAudit(store, {
          userId: actorId,
          userApiTokenId: result.token.id,
          ...getAuditMeta(req, "DELETE", `/api/users/${targetUserId}/tokens/${tokenId}`),
          statusCode: 200,
          message: "pat admin revoked",
          createdAt: currentTime,
        });
      }

      return respond({ token: result.token, alreadyRevoked: result.alreadyRevoked }, 200);
    } catch (err) {
      return handlePatError(err, respond, "Gagal mencabut token pengguna.");
    }
  };
}
