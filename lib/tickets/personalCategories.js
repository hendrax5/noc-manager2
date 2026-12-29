/**
 * Personal job categories (Daily Report / Laporan Harian).
 * Staff only see their own tickets; Admin/Manager see all.
 * These tickets are excluded from the Live Operations Board.
 */

const PERSONAL_NAME_MARKERS = ["daily report", "laporan harian", "dailyreport"];

export function isPersonalCategoryName(name) {
  const n = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
  if (!n) return false;
  const compact = n.replace(/\s/g, "");
  return PERSONAL_NAME_MARKERS.some((marker) => n.includes(marker) || compact.includes(marker.replace(/\s/g, "")));
}

export function canViewAllPersonalTickets(user) {
  const role = user?.role;
  return role === "Admin" || role === "Manager";
}

const PERSONAL_CAT_CACHE_TTL_MS = 30_000;
const personalCategoryCache = new WeakMap();

export async function getPersonalCategoryIds(prisma) {
  if (prisma && typeof prisma === "object") {
    const cached = personalCategoryCache.get(prisma);
    if (cached && Date.now() < cached.expiresAt) return cached.ids;
  }
  const cats = await prisma.jobCategory.findMany({
    select: { id: true, name: true },
  });
  const ids = cats.filter((c) => isPersonalCategoryName(c.name)).map((c) => c.id);
  if (prisma && typeof prisma === "object") {
    personalCategoryCache.set(prisma, { ids, expiresAt: Date.now() + PERSONAL_CAT_CACHE_TTL_MS });
  }
  return ids;
}

/** Group clauses with AND without clobbering OR/AND conditions inside them. */
export function andWhere(...clauses) {
  const parts = clauses.filter(
    (c) => c && typeof c === "object" && Object.keys(c).length > 0
  );
  if (parts.length === 0) return {};
  if (parts.length === 1) return parts[0];
  return { AND: parts };
}

/**
 * Staff cannot see other people's personal-category tickets.
 * Admin/Manager are unrestricted (still subject to the caller's other scope).
 */
function legacyPersonalTicketGuard({ user, personalCategoryIds }) {
  if (!personalCategoryIds?.length) return {};
  if (canViewAllPersonalTickets(user)) return {};
  const userId = parseInt(user?.id, 10);
  if (!Number.isInteger(userId)) {
    return {
      OR: [
        { jobCategoryId: null },
        { jobCategoryId: { notIn: personalCategoryIds } },
      ],
    };
  }
  return {
    OR: [
      { jobCategoryId: null },
      { jobCategoryId: { notIn: personalCategoryIds } },
      { assigneeId: userId },
    ],
  };
}

/** Always hide personal tickets from Live Operations Board. */
function legacyExcludePersonalFromLiveOps(personalCategoryIds) {
  if (!personalCategoryIds?.length) return {};
  return {
    OR: [
      { jobCategoryId: null },
      { jobCategoryId: { notIn: personalCategoryIds } },
    ],
  };
}

export function canAccessPersonalTicket(user, ticket) {
  if (!ticket) return false;
  if (ticket.purpose === 'PersonalMonthlyReport') return user?.role === 'Admin' || Number(user?.id) === ticket.assigneeId || user?.reportUserIds?.includes(ticket.assigneeId);
  if (!isPersonalCategoryName(ticket.jobCategory?.name)) return true;
  if (canViewAllPersonalTickets(user)) return true;
  const userId = parseInt(user?.id, 10);
  return Number.isInteger(userId) && ticket.assigneeId === userId;
}

export function personalTicketGuard(args) {
 return andWhere(legacyPersonalTicketGuard(args), {purpose:{not:'PersonalMonthlyReport'}});
}
export function excludePersonalFromLiveOps(ids) {
 return andWhere(legacyExcludePersonalFromLiveOps(ids), {purpose:{not:'PersonalMonthlyReport'}});
}
