import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..");

const SENSITIVE_ROUTE_DIRS = [
  "app/api/settings",
  "app/api/integrations",
  "app/api/roles",
  "app/api/users",
  "app/api/departments",
  "app/api/companies",
  "app/api/seed",
  "app/api/profile",
];

const MIGRATED_ROUTE_DIRS = [
  "app/api/tickets",
  "app/api/reports",
  "app/api/workflows",
  "app/api/dashboard",
];

const MUTATING_METHODS = ["POST", "PATCH", "PUT", "DELETE"];
const ALL_METHODS = ["GET", ...MUTATING_METHODS];

function listJsFiles(relDir) {
  const absDir = path.join(REPO_ROOT, relDir);
  if (!fs.existsSync(absDir)) return [];
  const results = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(js|mjs|cjs|ts|tsx|jsx)$/.test(entry.name)) {
        results.push(fullPath);
      }
    }
  };
  walk(absDir);
  return results.sort();
}

function toRel(absPath) {
  return path.relative(REPO_ROOT, absPath).split(path.sep).join("/");
}

/**
 * Splits a route file's exported HTTP method handlers into { method, params, body }.
 */
function extractHandlers(source) {
  const declRe = /export\s+async\s+function\s+(GET|POST|PATCH|PUT|DELETE)\s*\(([^)]*)\)/g;
  const matches = [...source.matchAll(declRe)];
  return matches.map((match, index) => {
    const start = match.index;
    const end = index + 1 < matches.length ? matches[index + 1].index : source.length;
    return {
      method: match[1],
      params: match[2].trim(),
      body: source.slice(start, end),
    };
  });
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

test("sensitive route groups never import or reference resolveApiActor or requestAuth", () => {
  const violations = [];
  let scannedFiles = 0;

  for (const relDir of SENSITIVE_ROUTE_DIRS) {
    const files = listJsFiles(relDir);
    assert.ok(files.length > 0, `Expected at least one file under ${relDir}`);
    for (const file of files) {
      scannedFiles += 1;
      const content = fs.readFileSync(file, "utf8");
      const codeOnly = stripComments(content);
      if (/\bresolveApiActor\b/.test(codeOnly) || /\brequestAuth\b/.test(codeOnly)) {
        violations.push(toRel(file));
      }
    }
  }

  assert.ok(scannedFiles > 0, "Expected to scan sensitive route files");
  assert.deepEqual(
    violations,
    [],
    `Sensitive routes must remain strictly session-only, but referenced PAT auth: ${violations.join(", ")}`
  );
});

test("every GET handler under tickets, reports, workflows, and dashboard accepts req and uses PAT-aware auth", () => {
  const missingReq = [];
  const missingPatAuth = [];
  let checkedGetCount = 0;

  for (const relDir of MIGRATED_ROUTE_DIRS) {
    const files = listJsFiles(relDir).filter((f) => f.endsWith(`${path.sep}route.js`));
    assert.ok(files.length > 0, `Expected route files under ${relDir}`);
    for (const file of files) {
      const rel = toRel(file);
      const source = fs.readFileSync(file, "utf8");
      const handlers = extractHandlers(source);
      for (const handler of handlers) {
        if (handler.method !== "GET") continue;
        checkedGetCount += 1;

        const firstParam = handler.params.split(",")[0]?.trim() || "";
        if (!firstParam || firstParam.startsWith("_")) {
          missingReq.push(`${rel} GET(${handler.params})`);
        }

        const hasDirectResolve = /resolveApiActor\s*\(/.test(handler.body);
        const hasWorkflowAccess =
          rel === "app/api/tickets/[id]/workflow/route.js" &&
          /access\s*\(\s*req\s*,\s*params\s*,\s*["']workflows:read["']\s*\)/.test(handler.body);
        const hasSharedReportOptIn =
          /(?:evaluationAccess|kinerjaAccess)\s*\(\s*req\s*,\s*\{\s*allowPat\s*:\s*true\s*\}\s*\)/.test(
            handler.body
          );

        if (!hasDirectResolve && !hasWorkflowAccess && !hasSharedReportOptIn) {
          missingPatAuth.push(rel);
        }
      }
    }
  }

  assert.ok(checkedGetCount >= 15, `Expected at least 15 GET handlers, found ${checkedGetCount}`);
  assert.deepEqual(
    missingReq,
    [],
    `GET handlers missing request parameter: ${missingReq.join(", ")}`
  );
  assert.deepEqual(
    missingPatAuth,
    [],
    `GET handlers missing PAT-aware auth: ${missingPatAuth.join(", ")}`
  );
});

test("no mutating handler under tickets, reports, workflows, or dashboard uses reports:read", () => {
  const violations = [];

  for (const relDir of MIGRATED_ROUTE_DIRS) {
    const files = listJsFiles(relDir).filter((f) => f.endsWith(`${path.sep}route.js`));
    for (const file of files) {
      const rel = toRel(file);
      const source = fs.readFileSync(file, "utf8");
      for (const handler of extractHandlers(source)) {
        if (!MUTATING_METHODS.includes(handler.method)) continue;
        const codeOnly = stripComments(handler.body);
        if (/["']reports:read["']/.test(codeOnly) || /allowPat\s*:\s*true/.test(codeOnly)) {
          violations.push(`${rel} ${handler.method}`);
        }
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Mutating handlers must never authorize writes with reports:read: ${violations.join(", ")}`
  );
});

test("migrated route groups use exact domain scopes and report mutations stay session-only", () => {
  const scopeMismatches = [];

  const expectedDirectScopes = (rel, method) => {
    if (rel === "app/api/tickets/[id]/workflow/route.js") {
      return method === "GET" ? "workflows:read" : "workflows:write";
    }
    if (rel.startsWith("app/api/tickets/")) {
      return method === "GET" ? "tickets:read" : "tickets:write";
    }
    if (rel.startsWith("app/api/workflows/")) {
      return method === "GET" ? "workflows:read" : "workflows:write";
    }
    if (rel.startsWith("app/api/dashboard/")) {
      return "dashboard:read";
    }
    if (rel.startsWith("app/api/reports/") && method === "GET") {
      return "reports:read";
    }
    return null;
  };

  for (const relDir of MIGRATED_ROUTE_DIRS) {
    const files = listJsFiles(relDir).filter((f) => f.endsWith(`${path.sep}route.js`));
    for (const file of files) {
      const rel = toRel(file);
      const source = fs.readFileSync(file, "utf8");
      for (const handler of extractHandlers(source)) {
        if (!ALL_METHODS.includes(handler.method)) continue;
        const codeOnly = stripComments(handler.body);

        // Mutations under reports/** must remain session-only (no PAT opt-in)
        if (rel.startsWith("app/api/reports/") && MUTATING_METHODS.includes(handler.method)) {
          if (/allowPat\s*:\s*true/.test(codeOnly) || /scope\s*:\s*["']/.test(codeOnly) || /resolveApiActor\s*\(/.test(codeOnly)) {
            scopeMismatches.push(`${rel} ${handler.method}: report mutation must stay session-only`);
          }
          continue;
        }

        const expected = expectedDirectScopes(rel, handler.method);
        if (!expected) continue;

        if (rel === "app/api/tickets/[id]/workflow/route.js") {
          const re = new RegExp(`access\\s*\\(\\s*req\\s*,\\s*params\\s*,\\s*["']${expected}["']\\s*\\)`);
          if (!re.test(codeOnly)) {
            scopeMismatches.push(`${rel} ${handler.method}: expected ${expected}`);
          }
          continue;
        }

        const usesSharedReport =
          rel.startsWith("app/api/reports/") &&
          /(?:evaluationAccess|kinerjaAccess)\s*\(\s*req\s*,\s*\{\s*allowPat\s*:\s*true\s*\}\s*\)/.test(
            codeOnly
          );
        if (usesSharedReport) continue;

        const directRe = new RegExp(`resolveApiActor\\s*\\([^)]*scope\\s*:\\s*["']${expected}["']`);
        if (!directRe.test(codeOnly)) {
          scopeMismatches.push(`${rel} ${handler.method}: expected scope "${expected}"`);
        }
      }
    }
  }

  // Shared report helpers must default to allowPat = false and use reports:read only when opted in
  for (const sharedRel of [
    "app/api/reports/evaluations/shared.js",
    "app/api/reports/kinerja/shared.js",
  ]) {
    const content = fs.readFileSync(path.join(REPO_ROOT, sharedRel), "utf8");
    const codeOnly = stripComments(content);
    if (!/allowPat\s*=\s*false/.test(codeOnly)) {
      scopeMismatches.push(`${sharedRel}: must default allowPat = false`);
    }
    if (!/allowPat\s*\?\s*\{\s*scope\s*:\s*["']reports:read["']\s*\}\s*:\s*\{\s*allowPat\s*:\s*false\s*\}/.test(codeOnly)) {
      scopeMismatches.push(`${sharedRel}: must pass reports:read only when allowPat is true`);
    }
  }

  assert.deepEqual(scopeMismatches, [], `Scope mismatches: ${scopeMismatches.join("; ")}`);
});
