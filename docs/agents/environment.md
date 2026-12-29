# Environment & Repo Conventions

Reference for commands, database migrations, and runtime layout in `noc-manager2`.

## Tests & Lint

- `npm test` runs all `*.test.mjs` unit and guardrail tests under `lib/` and `scripts/` via `scripts/run-tests.mjs` (cross-platform, works on Node 20+).
- Modules imported directly by `*.test.mjs` must use explicit `.js` extensions on relative imports and avoid `@/` path aliases or `next/*` imports.
- `npm run lint` checks `no-undef` across `app/`, `lib/`, `components/`, `middleware.js`, and the maintained ESM scripts (`scripts/noc-api.mjs`, `scripts/run-tests.mjs`) with `--max-warnings 0`.
- CI (`.github/workflows/lint.yml`) runs `npm run lint`, `npm test`, and `npm run changelog:check`.

## Database & Migrations

- Additive schema changes are committed as manual SQL files under `prisma/changes/YYYYMMDD_<slug>.sql` (there is no `prisma/migrations/` directory).
- Without a local `.env`, pass a dummy `DATABASE_URL` when running `npx prisma validate`.
- Production (`ewo2.hsp.net.id`) runs Docker Compose at `/home/nochspnet/noc-manager2` (`noc-manager2-app-1`, `noc-manager2-db-1`, `noc-manager2-shift-solver-1`). The Vercel GitHub preview check is not the live production host.
- Apply additive SQL migrations to the target DB **before** recreating the app container (`docker compose -f docker-compose.prod.yml up -d --no-deps app`).

## API & Spec Checks

- Some pages fetch data in Server Components directly from Prisma without corresponding `GET /api/...` handlers. Before writing specs or CLI/client tickets, verify which HTTP methods (`export async function GET/POST/PATCH/DELETE`) actually exist on each target route.

## Windows PowerShell 5.1

- Use `npm.cmd` / `npx.cmd` when script execution policy blocks `.ps1` shims.
- Pass `-LiteralPath` to `Select-String` / `Get-Content` for Next.js dynamic route paths containing brackets (for example `app/api/tickets/[id]/route.js`).
- Avoid bash-only chaining (`&&`) and heredocs in PowerShell 5.1.
