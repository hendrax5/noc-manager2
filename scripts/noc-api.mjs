#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

const VALID_NOTE_TYPES = new Set([
  "internal",
  "follow_up",
  "escalation",
  "customer_update",
]);

const HELP_TEXT = `noc-api.mjs — CLI helper berbasis Token Akses Pribadi (PAT) untuk NOC Manager

Environment wajib (kecuali perintah help):
  NOC_BASE_URL     URL dasar aplikasi (contoh: https://noc.example.com)
  NOC_USER_TOKEN   Token Akses Pribadi (prefix nocu_...)

Opsi umum:
  --pretty               Tampilkan ringkasan yang mudah dibaca (default: JSON ke stdout)
  --allow-insecure-http  Izinkan HTTP non-TLS untuk host non-loopback
  --help, -h             Tampilkan panduan ini

Perintah:
  help
  sla [--startDate YYYY-MM-DD] [--endDate YYYY-MM-DD] [--customer NAMA]
  sla-alerts
  outages [--startDate YYYY-MM-DD] [--endDate YYYY-MM-DD]
          [--durationOperator all|gt|gte|lt|lte] [--durationHours N]
          [--outageStatus all|ongoing|finished] [--customer NAMA]
          [--cid CID] [--cause TEKS] [--symptom TEKS] [--search TEKS]
  live-ops [--scope me|dept|all] [--date today|week|all]
           [--workType TIPE] [--category KATEGORI] [--status STATUS,...]
  tickets [--q TEKS] [--status STATUS,...] [--priority PRIO,...]
          [--workType TIPE] [--serviceWorkTypeId ID] [--departmentId ID]
          [--assigneeId ID|none] [--limit 1-100] [--offset N]
  ticket <id|trackingId>
  assets [--customerId ID] [--q TEKS] [--cid CID]
         [--status Active|Pending|Suspended|Terminated] [--company NAMA]
         [--detailTemplateId ID] [--page N]
  comment <id|trackingId> --text TEKS (--public | --internal) [--actionType finish]
  note <id|trackingId> --text TEKS [--type internal|follow_up|escalation|customer_update]
  sla-follow-up <id|trackingId>
  snooze <id|trackingId> [--minutes N]
  workflow <id|trackingId>
  workflow-complete <id|trackingId> --executionId ID --evidence TEKS
                    [--idempotencyKey KEY] [--overrideCategoryId ID --reason TEKS]
  resolve <id|trackingId> [--status Resolved] [--json '{"completion":{...}}']
`;

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "UsageError";
    this.exitCode = 2;
  }
}

class ApiError extends Error {
  constructor(message) {
    super(message);
    this.name = "ApiError";
    this.exitCode = 1;
  }
}

export function parseArgs(argv = []) {
  const positionals = [];
  const flags = {};
  let endOfFlags = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i]);
    if (endOfFlags) {
      positionals.push(arg);
      continue;
    }
    if (arg === "--") {
      endOfFlags = true;
      continue;
    }
    if (arg === "-h") {
      flags.help = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const body = arg.slice(2);
      const eqIdx = body.indexOf("=");
      if (eqIdx !== -1) {
        const key = body.slice(0, eqIdx);
        flags[key] = body.slice(eqIdx + 1);
      } else {
        const next = argv[i + 1];
        if (next === undefined || String(next).startsWith("--") || String(next) === "-h") {
          flags[body] = true;
        } else {
          flags[body] = String(next);
          i += 1;
        }
      }
      continue;
    }
    positionals.push(arg);
  }

  const command = positionals.length > 0 ? positionals.shift() : null;
  return { command, positionals, flags };
}

function scrubSecret(value, token) {
  let text = String(value ?? "");
  if (!token) return text;
  const variants = new Set([token, encodeURIComponent(token)]);
  for (const secret of variants) {
    if (secret) text = text.split(secret).join("[REDACTED]");
  }
  return text;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function isLoopbackHost(hostname) {
  return LOOPBACK_HOSTS.has(String(hostname || "").toLowerCase());
}

function resolveConfig(env, flags = {}) {
  const rawBaseUrl = String(env?.NOC_BASE_URL ?? "").trim();
  if (!rawBaseUrl) {
    throw new ApiError("Environment NOC_BASE_URL belum diset.");
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw new ApiError("NOC_BASE_URL bukan URL yang valid.");
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new ApiError("NOC_BASE_URL harus menggunakan protokol http:// atau https://.");
  }
  if (
    parsedUrl.protocol === "http:" &&
    !isLoopbackHost(parsedUrl.hostname) &&
    !flags["allow-insecure-http"]
  ) {
    throw new ApiError(
      "NOC_BASE_URL non-loopback wajib menggunakan https:// (atau sertakan --allow-insecure-http jika disengaja)."
    );
  }
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");

  const token = String(env?.NOC_USER_TOKEN ?? "").trim();
  if (!token) {
    throw new ApiError("Environment NOC_USER_TOKEN belum diset.");
  }

  return { baseUrl, token };
}

function buildUrl(baseUrl, pathname, query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "" && value !== false) {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return `${baseUrl}${pathname}${qs ? `?${qs}` : ""}`;
}

function extractErrorMessage(bodyText, contentType) {
  if (!bodyText) return "";
  if (contentType.includes("application/json")) {
    try {
      const parsed = JSON.parse(bodyText);
      const msg = parsed?.error || parsed?.message;
      if (msg) return String(msg);
    } catch {
      // Fall back to raw text snippet below.
    }
  }
  return bodyText.replace(/\s+/g, " ").trim().slice(0, 300);
}

async function apiRequest({ fetchImpl, baseUrl, token }, method, pathname, { query, body } = {}) {
  const url = buildUrl(baseUrl, pathname, query);
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  const init = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetchImpl(url, init);
  } catch (err) {
    throw new ApiError(
      `Gagal menghubungi ${method} ${pathname}: ${scrubSecret(err?.message || err, token)}`
    );
  }

  const contentType = response.headers?.get?.("content-type") || "";
  const rawText = await response.text();
  if (!response.ok) {
    const detail = extractErrorMessage(rawText, contentType);
    const suffix = detail ? ` — ${detail}` : "";
    throw new ApiError(
      scrubSecret(`HTTP ${response.status} pada ${method} ${pathname}${suffix}`, token)
    );
  }

  if (!rawText) return null;
  if (contentType.includes("application/json")) {
    try {
      return JSON.parse(rawText);
    } catch {
      throw new ApiError(`Respons JSON tidak valid dari ${method} ${pathname}.`);
    }
  }
  return { raw: rawText };
}

function isPositiveNumericId(value) {
  const str = String(value ?? "").trim();
  if (!/^\d+$/.test(str)) return false;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0;
}

function requireStringFlag(flags, name) {
  const val = flags[name];
  if (typeof val !== "string" || !val.trim()) {
    throw new UsageError(`Flag --${name} wajib diisi.`);
  }
  return val.trim();
}

function parsePositiveInt(value, label) {
  if (!isPositiveNumericId(value)) {
    throw new UsageError(`${label} harus berupa angka bulat positif.`);
  }
  return Number(String(value).trim());
}

function requireTicketRef(positionals) {
  const ref = positionals[0] ? String(positionals[0]).trim() : "";
  if (!ref) {
    throw new UsageError("Argumen <id|trackingId> wajib diisi.");
  }
  return ref;
}

async function resolveNumericTicketId(ctx, ref) {
  if (isPositiveNumericId(ref)) return Number(ref);
  const ticket = await apiRequest(ctx, "GET", `/api/tickets/${encodeURIComponent(ref)}`);
  if (!ticket || !isPositiveNumericId(ticket.id)) {
    throw new ApiError(`Tidak dapat menemukan ID numerik untuk tiket "${ref}".`);
  }
  return Number(ticket.id);
}

function pickFlags(flags, keys) {
  const query = {};
  for (const key of keys) {
    if (typeof flags[key] === "string" && flags[key] !== "") {
      query[key] = flags[key];
    }
  }
  return query;
}

function formatPretty(command, data, context = {}) {
  if (!data) return "(kosong)";
  switch (command) {
    case "sla": {
      const s = data.summary || {};
      const l = data.letter || {};
      return [
        `SLA Report — ${l.customer || "Semua pelanggan"} (${l.periodLabel || "-"})`,
        `  Target SLA     : ${l.slaTarget ?? "-"}%`,
        `  Uptime         : ${s.uptimePercentage ?? "-"}%`,
        `  Compliance     : ${s.slaComplianceRate ?? "-"}%`,
        `  Tiket          : ${s.resolvedTickets ?? 0}/${s.totalTickets ?? 0} selesai (breach: ${s.slaBreaches ?? 0})`,
        `  Total Downtime : ${s.totalDowntimeHours ?? "0.00"} jam (${s.outageCount ?? 0} gangguan)`,
      ].join("\n");
    }
    case "sla-alerts": {
      const list = Array.isArray(data.tickets) ? data.tickets : [];
      const header = `SLA Alerts: ${data.count ?? list.length} tiket (alarm: ${data.triggerAlarm ? "YA" : "TIDAK"})`;
      if (list.length === 0) return header;
      return [
        header,
        ...list.map((t) => `  - #${t.id} ${t.trackingId || "-"} | due ${t.nextSlaDeadline || "-"} | ${t.title || ""}`),
      ].join("\n");
    }
    case "outages": {
      const s = data.summary || {};
      const rows = Array.isArray(data.rows) ? data.rows : [];
      const header = `Outage Report: ${s.tickets ?? rows.length} baris, ${s.customers ?? 0} customer, ongoing: ${s.ongoing ?? 0}, terlama: ${s.longestMinutes ?? "-"} mnt`;
      if (rows.length === 0) return header;
      return [
        header,
        ...rows.map((r) => `  - ${r.trackingId || r.dbId} | ${r.customer || "-"} | ${r.services || "-"} | ${r.downtimeMinutes ?? 0} mnt | ${r.ongoing ? "Berjalan" : "Selesai"} | ${r.status || "-"}`),
      ].join("\n");
    }
    case "live-ops": {
      const rows = Array.isArray(data) ? data : [];
      if (rows.length === 0) return "Live Ops: tidak ada tiket.";
      return [
        `Live Ops: ${rows.length} tiket`,
        ...rows.map((t) => `  - #${t.id} ${t.trackingId || "-"} [${t.status || "-"} / ${t.priority || "-"}] ${t.assignee?.name || "Unassigned"} — ${t.title || ""}`),
      ].join("\n");
    }
    case "tickets": {
      const rows = Array.isArray(data.tickets) ? data.tickets : [];
      const p = data.pagination || {};
      const header = `Tickets: ${rows.length} ditampilkan (total: ${p.total ?? rows.length}, offset: ${p.offset ?? 0}, hasMore: ${Boolean(p.hasMore)})`;
      if (rows.length === 0) return header;
      return [
        header,
        ...rows.map((t) => `  - #${t.id} ${t.trackingId || "-"} [${t.status || "-"} / ${t.priority || "-"}] ${t.workType || "-"} | ${t.assignee?.name || "Unassigned"} — ${t.title || ""}`),
      ].join("\n");
    }
    case "ticket": {
      const lines = [
        `#${data.id} ${data.trackingId || "-"} — ${data.title || ""}`,
        `  Status    : ${data.status || "-"} | Priority: ${data.priority || "-"} | WorkType: ${data.workType || "-"}`,
        `  Dept/PIC  : ${data.department?.name || "-"} / ${data.assignee?.name || "Unassigned"}`,
        `  Category  : ${data.jobCategory?.name || "-"}`,
      ];
      if (Array.isArray(data.services) && data.services.length > 0) {
        lines.push(`  Services  : ${data.services.map((s) => `${s.cid || s.id} (${s.customer?.name || "-"})`).join(", ")}`);
      }
      if (Array.isArray(data.workflowPhases) && data.workflowPhases.length > 0) {
        lines.push("  Workflow  :");
        for (const phase of data.workflowPhases) {
          lines.push(`    - [${phase.id}] #${phase.ordinal + 1} ${phase.definition?.label || phase.definition?.key || "-"} (${phase.state})`);
        }
      }
      lines.push(`  Comments  : ${Array.isArray(data.comments) ? data.comments.length : 0} | Notes: ${Array.isArray(data.notes) ? data.notes.length : 0}`);
      return lines.join("\n");
    }
    case "assets": {
      if (context.assetsMode === "services") {
        const rows = Array.isArray(data) ? data : [];
        if (rows.length === 0) return "Assets (services): tidak ada layanan.";
        return [
          `Assets (services): ${rows.length} layanan`,
          ...rows.map((s) => `  - #${s.id} ${s.cid || "-"} [${s.status || "-"}] ${s.name || "-"} — ${s.customer?.name || "-"}`),
        ].join("\n");
      }
      const rows = Array.isArray(data.details) ? data.details : [];
      const header = `Assets (portfolio): ${rows.length} baris (total: ${data.detailCount ?? rows.length}, hal ${data.page ?? 1}/${data.pageCount ?? 1})`;
      if (rows.length === 0) return header;
      return [
        header,
        ...rows.map((s) => `  - #${s.id} ${s.cid || "-"} [${s.status || "-"}] ${s.name || "-"} — ${s.customerName || s.customer?.name || "-"}`),
      ].join("\n");
    }
    case "workflow": {
      const phases = Array.isArray(data) ? data : [];
      if (phases.length === 0) return "Workflow: tidak ada fase.";
      return [
        `Workflow: ${phases.length} fase`,
        ...phases.map((p) => `  - [${p.id}] #${(p.ordinal ?? 0) + 1} ${p.definition?.label || p.definition?.key || "-"} — ${p.state}`),
      ].join("\n");
    }
    case "comment":
      return `Comment #${data.id} ditambahkan (${data.isPublic ? "publik" : "internal"}) pada tiket #${data.ticketId}.`;
    case "note":
      return `Note #${data.id} (${data.noteType || "internal"}) ditambahkan.`;
    case "sla-follow-up":
      return `SLA follow-up dicatat untuk tiket #${data.id} (breaches: ${data.slaBreaches ?? "-"}, deadline: ${data.nextSlaDeadline || "-"}).`;
    case "snooze":
      return `SLA di-snooze. Deadline baru: ${data.nextSlaDeadline || "-"}.`;
    case "workflow-complete":
      return `Workflow phase #${data.id} status: ${data.state || "Completed"}.`;
    case "resolve":
      return `Tiket #${data.id} ${data.trackingId || ""} diperbarui ke status: ${data.status || "-"}.`;
    default:
      return JSON.stringify(data, null, 2);
  }
}

async function dispatch(ctx, command, positionals, flags) {
  switch (command) {
    case "sla":
      return {
        data: await apiRequest(ctx, "GET", "/api/reports/sla", {
          query: pickFlags(flags, ["startDate", "endDate", "customer"]),
        }),
      };

    case "sla-alerts":
      return {
        data: await apiRequest(ctx, "GET", "/api/tickets/sla-alert"),
      };

    case "outages":
      return {
        data: await apiRequest(ctx, "GET", "/api/reports/outages", {
          query: pickFlags(flags, [
            "startDate",
            "endDate",
            "durationOperator",
            "durationHours",
            "outageStatus",
            "customer",
            "cid",
            "cause",
            "symptom",
            "search",
          ]),
        }),
      };

    case "live-ops":
      return {
        data: await apiRequest(ctx, "GET", "/api/dashboard/live-ops", {
          query: pickFlags(flags, ["scope", "workType", "date", "category", "status"]),
        }),
      };

    case "tickets":
      return {
        data: await apiRequest(ctx, "GET", "/api/tickets", {
          query: pickFlags(flags, [
            "q",
            "status",
            "priority",
            "workType",
            "serviceWorkTypeId",
            "departmentId",
            "assigneeId",
            "limit",
            "offset",
          ]),
        }),
      };

    case "ticket": {
      const ref = requireTicketRef(positionals);
      return {
        data: await apiRequest(ctx, "GET", `/api/tickets/${encodeURIComponent(ref)}`),
      };
    }

    case "assets": {
      if (flags.customerId !== undefined) {
        const customerId = parsePositiveInt(flags.customerId, "--customerId");
        return {
          data: await apiRequest(ctx, "GET", "/api/assets/services", {
            query: { customerId },
          }),
          context: { assetsMode: "services" },
        };
      }
      const query = pickFlags(flags, ["q", "status", "company", "detailTemplateId", "page"]);
      if (!query.q && typeof flags.cid === "string" && flags.cid.trim()) {
        query.q = flags.cid.trim();
      }
      return {
        data: await apiRequest(ctx, "GET", "/api/assets/portfolio", { query }),
        context: { assetsMode: "portfolio" },
      };
    }

    case "comment": {
      const ref = requireTicketRef(positionals);
      if (flags.public && flags.internal) {
        throw new UsageError("Gunakan salah satu saja: --public atau --internal.");
      }
      if (!flags.public && !flags.internal) {
        throw new UsageError("Flag --public atau --internal wajib disertakan pada perintah comment.");
      }
      const text = requireStringFlag(flags, "text");
      const body = { text, isPublic: Boolean(flags.public) };
      if (typeof flags.actionType === "string" && flags.actionType.trim()) {
        body.actionType = flags.actionType.trim();
      }
      const ticketId = await resolveNumericTicketId(ctx, ref);
      return {
        data: await apiRequest(ctx, "POST", `/api/tickets/${ticketId}/comments`, { body }),
      };
    }

    case "note": {
      const ref = requireTicketRef(positionals);
      const content = requireStringFlag(flags, "text");
      const noteType = typeof flags.type === "string" ? flags.type.trim() : "internal";
      if (!VALID_NOTE_TYPES.has(noteType)) {
        throw new UsageError(
          `--type tidak valid: "${noteType}". Pilihan: ${[...VALID_NOTE_TYPES].join(", ")}.`
        );
      }
      const ticketId = await resolveNumericTicketId(ctx, ref);
      return {
        data: await apiRequest(ctx, "POST", `/api/tickets/${ticketId}/notes`, {
          body: { content, noteType },
        }),
      };
    }

    case "sla-follow-up": {
      const ref = requireTicketRef(positionals);
      const ticketId = await resolveNumericTicketId(ctx, ref);
      return {
        data: await apiRequest(ctx, "POST", `/api/tickets/${ticketId}/sla-follow-up`),
      };
    }

    case "snooze": {
      const ref = requireTicketRef(positionals);
      const body = {};
      if (flags.minutes !== undefined) {
        body.minutes = parsePositiveInt(flags.minutes, "--minutes");
      }
      const ticketId = await resolveNumericTicketId(ctx, ref);
      return {
        data: await apiRequest(ctx, "POST", `/api/tickets/${ticketId}/sla/snooze`, { body }),
      };
    }

    case "workflow": {
      const ref = requireTicketRef(positionals);
      const ticketId = await resolveNumericTicketId(ctx, ref);
      return {
        data: await apiRequest(ctx, "GET", `/api/tickets/${ticketId}/workflow`),
      };
    }

    case "workflow-complete": {
      const ref = requireTicketRef(positionals);
      const executionId = parsePositiveInt(flags.executionId, "--executionId");
      const evidence = requireStringFlag(flags, "evidence");
      if (evidence.length > 4000) {
        throw new UsageError("--evidence maksimal 4000 karakter.");
      }
      const idempotencyKey =
        flags.idempotencyKey !== undefined
          ? String(flags.idempotencyKey).trim()
          : randomUUID();
      if (idempotencyKey.length < 8 || idempotencyKey.length > 120) {
        throw new UsageError("--idempotencyKey harus sepanjang 8 sampai 120 karakter.");
      }
      const body = { executionId, evidence, idempotencyKey };
      if (flags.overrideCategoryId !== undefined) {
        body.overrideCategoryId = parsePositiveInt(
          flags.overrideCategoryId,
          "--overrideCategoryId"
        );
        body.reason = requireStringFlag(flags, "reason");
      } else if (typeof flags.reason === "string" && flags.reason.trim()) {
        body.reason = flags.reason.trim();
      }
      const ticketId = await resolveNumericTicketId(ctx, ref);
      return {
        data: await apiRequest(ctx, "POST", `/api/tickets/${ticketId}/workflow`, { body }),
      };
    }

    case "resolve": {
      const ref = requireTicketRef(positionals);
      let extra = {};
      if (flags.json !== undefined) {
        if (typeof flags.json !== "string") {
          throw new UsageError("--json membutuhkan string JSON object.");
        }
        let parsed;
        try {
          parsed = JSON.parse(flags.json);
        } catch {
          throw new UsageError("--json bukan JSON yang valid.");
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new UsageError("--json harus berupa JSON object.");
        }
        extra = parsed;
      }
      const status =
        typeof flags.status === "string" && flags.status.trim()
          ? flags.status.trim()
          : extra.status || "Resolved";
      const body = { ...extra, status };
      const ticketId = await resolveNumericTicketId(ctx, ref);
      return {
        data: await apiRequest(ctx, "PATCH", `/api/tickets/${ticketId}`, { body }),
      };
    }

    default:
      throw new UsageError(`Perintah tidak dikenal: "${command}". Jalankan "help" untuk daftar perintah.`);
  }
}

export async function runCli(
  argv = [],
  {
    env = process.env,
    fetchImpl = globalThis.fetch,
    stdout = process.stdout,
    stderr = process.stderr,
  } = {}
) {
  const rawToken = String(env?.NOC_USER_TOKEN ?? "").trim();
  const { command, positionals, flags } = parseArgs(argv);

  if (!command || command === "help" || flags.help) {
    stdout.write(HELP_TEXT);
    return 0;
  }

  try {
    const config = resolveConfig(env, flags);
    const { data, context } = await dispatch(
      { fetchImpl, ...config },
      command,
      positionals,
      flags
    );
    const output = flags.pretty
      ? formatPretty(command, data, context)
      : JSON.stringify(data, null, 2);
    stdout.write(`${scrubSecret(output, config.token)}\n`);
    return 0;
  } catch (err) {
    const safeMessage = scrubSecret(err?.message || "Terjadi kesalahan.", rawToken);
    stderr.write(`Error: ${safeMessage}\n`);
    return err?.exitCode || 1;
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
