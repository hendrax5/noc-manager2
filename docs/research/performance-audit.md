# Performance Audit: `noc-manager2`

> Date: 2026-12-29 · Primary-source audit of `main` (`102b0b2`). Every finding cites the exact file and line observed in the repository.

## P0 — Quick Wins, High Impact

1. **Fix `next start` vs `output: 'standalone'` & remove boot-time `npm run build`**
   - **Where:** `next.config.mjs:4`, `docker-compose.prod.yml:62`, `Dockerfile:22`, `package.json:13`
   - **Why it's slow:** `next.config.mjs:4` sets `output: 'standalone'`, while `docker-compose.prod.yml:62` runs `npm run build && (node scripts/schedule_cron.js & npm start)` (`next start`) on every container boot (`Dockerfile:22` still defaults to `npm run dev`). `next start` does not support `output: 'standalone'` and rebuilding on every start adds minutes of downtime/CPU spike.
   - **Fix:** Build the standalone artifact during `docker build` (multi-stage `Dockerfile`), copy `.next/standalone`, `.next/static`, and `public`, and set container `command` to `node scripts/schedule_cron.js & node server.js` (remove `npm run build` from `docker-compose.prod.yml:62`).
   - **Impact:** Eliminates multi-minute boot builds and enables proper standalone server execution.

2. **Stop 1-second full-panel re-renders & redundant client fetches**
   - **Where:** `app/dashboard/TeamQueuePanel.js:36,55,64-85`, `app/tickets/[id]/TicketDetailClient.js:200-203,248`, `components/BodRefresh.js:4`
   - **Why it's slow:** `TeamQueuePanel.js:36` runs `setInterval(() => setNow(Date.now()), 1000)`, recomputing filters/sorts and re-rendering the entire team roster every second. `TicketDetailClient.js:200-203` fetches `/api/tickets/${ticket.id}/notes` in `useEffect` even though `app/tickets/[id]/page.js:26` already includes `notes` in SSR props; `line 248` also ticks every 10s on the 1,493-line component. `BodRefresh.js:4` calls `router.refresh()` every 60s, re-executing all dashboard Server Component queries.
   - **Fix:** Move live duration ticking in `TeamQueuePanel` into a tiny leaf `<ElapsedTimer startedAt={...} />` component (or update every 30s); remove the redundant `/notes` `useEffect` fetch in `TicketDetailClient.js`; gate `LiveOpsBoard.js:97`, `TeamQueuePanel.js:55`, and `SlaAudioAlarm.js:100` polling on `document.visibilityState === 'visible'` with `AbortController` to prevent overlapping polls.
   - **Impact:** Cuts dashboard main-thread CPU/React work by >90% and eliminates duplicate API/RSC roundtrips.

3. **Lazy-load `recharts` behind `next/dynamic`**
   - **Where:** `app/dashboard/DashboardCharts.js:3` (imported statically at `app/dashboard/DashboardClient.js:7`), `app/reports/sla/SLAAnalyticsClient.js:3-6`, `app/assets/[id]/ServiceDetailClient.js:11`
   - **Why it's slow:** `recharts` is bundled synchronously into `/dashboard` (even when `currentTab === 'queue'`), `/reports/sla` (even when `showInternal` is `false` at `line 206`), and `/assets/[id]`. (`@uiw/react-md-editor` is already dynamic at `app/knowledge/new/ArticleForm.js:8` and `pdf-parse` is server-only at `app/api/knowledge/articles/import-pdf/route.js:20`.)
   - **Fix:** Dynamically import `DashboardCharts` (`dynamic(() => import('./DashboardCharts'), { ssr: false })`) and extract Recharts blocks in `SLAAnalyticsClient.js` and `ServiceDetailClient.js` into dynamically imported subcomponents.
   - **Impact:** Removes ~150–250 kB parsed JS from initial `/dashboard` and `/reports/sla` route loads.

4. **Cache `getAppConfig()` and `getPersonalCategoryIds()` in-memory / `unstable_cache`**
   - **Where:** `lib/config.js:22-34`, `lib/tickets/personalCategories.js:21-26`, `app/layout.js:14,22`
   - **Why it's slow:** `RootLayout` (`generateMetadata` + `RootLayout`) calls `getAppConfig()` twice per page request, and `/dashboard`, `/tickets`, `/api/dashboard/live-ops`, and `POST /api/tickets` all call `getAppConfig()` and/or `getPersonalCategoryIds()` uncached, hitting Postgres on every request.
   - **Fix:** Wrap reads in Next `unstable_cache` with cache tags (`app-config`, `job-categories`) and call `revalidateTag` in `updateAppConfig()` (`lib/config.js:37`) and job-category mutations (`app/api/settings/job-categories/`).
   - **Impact:** Removes 2–3 DB roundtrips from every authenticated page navigation.

---

## P1 — Medium Effort, High Impact

1. **Add missing PostgreSQL indexes in `prisma/schema.prisma`**
   - **Where:** `prisma/schema.prisma:79-143` (`Ticket`), `160-170` (`Comment`), `211-224` (`TicketHistory`), `343-364` (`Service`), `381-390` (`TicketNote`)
   - **Why it's slow:**
     - `Ticket` only indexes `[externalRef]` and `[workType, createdAt]` (`lines 141-142`). Hot filters/sorts on `status`, `assigneeId`, `departmentId`, `jobCategoryId`, `createdAt`, `updatedAt`, `resolvedAt`, and `(enableSla, nextSlaDeadline)` cause sequential scans (`lib/reports/dashboard.js:36-46,73,194`, `app/tickets/page.js:76,116`, `lib/tickets/board-queue.js:20-21`).
     - `Service` lacks indexes on `customerId` and `templateId` (`lines 346-349`).
     - `Comment`, `TicketHistory`, and `TicketNote` lack `[ticketId, createdAt]` (and `Comment`/`TicketHistory` lack `[authorId, createdAt]` / `[actorId, createdAt]` for `lib/reports/activityScore.js:70-71` and `app/tickets/page.js:77`).
   - **Fix:** Add composite indexes:
     - `Ticket`: `@@index([status, updatedAt])`, `@@index([assigneeId, status])`, `@@index([departmentId, status])`, `@@index([resolvedAt])`, `@@index([jobCategoryId, status])`, `@@index([enableSla, status, nextSlaDeadline])`
     - `Service`: `@@index([customerId])`, `@@index([templateId])`
     - `Comment`: `@@index([ticketId, createdAt])`, `@@index([authorId, createdAt])`
     - `TicketHistory`: `@@index([ticketId, createdAt])`, `@@index([actorId, createdAt])`
     - `TicketNote`: `@@index([ticketId, createdAt])`
   - **Impact:** Turns full-table scans into index scans across dashboard, ticket list, and reports.

2. **Eliminate full-table `Service` & unbounded `Ticket` scans**
   - **Where:** `lib/services/circuitRegistry.js:21`, `lib/services/cidLookup.js:18`, `lib/reports/dashboard.js:43-58,71-88`, `app/tickets/page.js:158-183`, `lib/reports/slaAnalytics.js:94-120`, `lib/reports/leaderboard.js:40-56,97-109`
   - **Why it's slow:**
     - `resolveCircuitIdentifier` (`circuitRegistry.js:21`) and `findServiceIdsByCid` (`cidLookup.js:18`) run `db.service.findMany()` **without a `where` clause**, loading every circuit and JSON `customData` into Node memory on every CID check or ticket search (`app/tickets/page.js:94`).
     - `buildDashboardOverview` (`dashboard.js:43-51`) loads **all** resolved tickets ever just to average TTR in JS (and passes `resolvedData` to `DashboardClient.js:354`), runs `3 * N` count queries per category (`lines 71-88`), and loads all `todayTickets` (`lines 55-58`) just for `.length`.
     - `app/tickets/page.js:158-183` removes `take`/`skip` when `tab === 'expiring'`.
     - `slaAnalytics.js:94-120` fetches all tickets in date range and filters `customer` in JS.
   - **Fix:**
     - Query `Service` using indexed `cid` + `ServiceIdentifier.code` (`contains`/`equals` insensitive) and Postgres JSONB/raw SQL filter for legacy `customData` keys instead of `findMany()`.
     - Replace `resolvedData` JS loop in `dashboard.js` with SQL `AVG(EXTRACT(EPOCH FROM (COALESCE("resolvedAt", "updatedAt") - "createdAt")))` (`$queryRaw`) and replace the `3 * N` category loop with `prisma.ticket.groupBy` / single conditional-aggregate SQL query.
     - Push `customer` filter into the Prisma `where` in `slaAnalytics.js` and bound `leaderboard.js` by date range/pagination.
   - **Impact:** Prevents O(N) memory growth and latency degradation as `Service` and `Ticket` tables grow.

3. **Parallelize sequential `await` waterfalls in Server Components**
   - **Where:** `app/tickets/new/page.js:18-28`, `app/tickets/[id]/page.js:41-46`, `app/assets/page.js:11-29`, `app/dashboard/page.js:74-135`, `lib/reports/dashboard.js:35-72`
   - **Why it's slow:** `new/page.js` runs 7 sequential `await` queries; `[id]/page.js` runs 6 sequential `await` queries; `assets/page.js` runs 4 sequential `await` queries; `dashboard/page.js` awaits `personalCategoryIds` → `buildDashboardOverview` (which itself has 5 sequential awaits) → `myOpenTickets` → `myShifts`.
   - **Fix:** Batch independent Prisma queries with `Promise.all([...])`.
   - **Impact:** Cuts SSR database wait time by 50–70% on `/dashboard`, `/tickets/new`, `/tickets/[id]`, and `/assets`.

---

## P2 — Structural / Long-Term

1. **Paginate `Services` & `Customers` instead of shipping full inventory to client props**
   - **Where:** `app/assets/page.js:11-29`, `app/api/assets/services/route.js:23-33`, `app/tickets/new/page.js:22`, `app/tickets/[id]/page.js:46`
   - **Why it's slow:** Every visit to `/assets`, `/tickets/new`, or `/tickets/[id]` serializes the entire `Service` table (plus `identifiers` and `customer`) into the RSC HTML/Flight payload (`TicketServicePicker` at `components/TicketWorkClassification.js:78-94` filters all services in JS).
   - **Fix:** Replace the preloaded `services` prop in `TicketForm` and `TicketDetailClient` with an async debounced server search endpoint (like `components/CustomerPicker.js:6` already does via `/api/assets/customers/picker`), and add server-side pagination/filtering to `/assets` and `/api/assets/services`.

2. **Eliminate client `useEffect` master-data waterfalls & add HTTP/server caching**
   - **Where:** `app/tickets/TicketAdvancedFilter.js:43-47` (`/api/settings/job-categories`), `components/TicketWorkClassification.js:20-27,102-109` (`/api/trouble-masters`, `/api/service-work-types`), `app/api/settings/job-categories/route.js`, `app/api/settings/fields/route.js`, `app/api/assets/templates/route.js`, `app/api/service-work-types/route.js`, `app/api/trouble-masters/route.js`, `app/api/companies/route.js`
   - **Why it's slow:** Filters and form pickers wait for hydration and fire un-cached API fetches on mount; master-data endpoints return no `Cache-Control` / `ETag` headers and hit Postgres on every call.
   - **Fix:** Pass `jobCategories`, `troubleMasters`, and `serviceWorkTypes` from parent Server Components (cached with `unstable_cache`), and set `Cache-Control: private, max-age=60, stale-while-revalidate=300` on read-mostly master GET endpoints.

3. **Pre-aggregate or bound multi-month KPI scans**
   - **Where:** `app/api/reports/kinerja/overview/route.js:64`, `lib/reports/activityScore.js:110+`
   - **Why it's slow:** `loadTeamOperationalWindow` scans up to 6 months of resolved tickets and comments on every Kinerja overview load/filter change.
   - **Fix:** Cache immutable past-month aggregates (only recompute the current open month) via `PerformancePublication` / `unstable_cache` keyed by month.
