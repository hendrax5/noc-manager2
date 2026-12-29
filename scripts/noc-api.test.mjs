import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseArgs, runCli } from "./noc-api.mjs";

const execFileAsync = promisify(execFile);
const scriptPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "noc-api.mjs");
const TEST_TOKEN = "nocu_test_secret_token_do_not_leak_987654";
const BASE_ENV = {
  NOC_BASE_URL: "https://noc.example.test///",
  NOC_USER_TOKEN: TEST_TOKEN,
};

function createBuffers() {
  let out = "";
  let err = "";
  return {
    stdout: { write(chunk) { out += String(chunk); } },
    stderr: { write(chunk) { err += String(chunk); } },
    get out() { return out; },
    get err() { return err; },
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createMockFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const req = { url: String(url), method: init.method || "GET", headers: init.headers || {}, body: init.body };
    calls.push(req);
    return handler(req, calls.length - 1);
  };
  return { fetchImpl, calls };
}

describe("parseArgs", () => {
  it("parses command, positionals, --flag value, --flag=value, and booleans", () => {
    const parsed = parseArgs([
      "comment",
      "HSK-ABCD-1234",
      "--text",
      "Sedang dicek tim lapangan",
      "--actionType=finish",
      "--internal",
      "--pretty",
    ]);
    assert.equal(parsed.command, "comment");
    assert.deepEqual(parsed.positionals, ["HSK-ABCD-1234"]);
    assert.deepEqual(parsed.flags, {
      text: "Sedang dicek tim lapangan",
      actionType: "finish",
      internal: true,
      pretty: true,
    });
  });

  it("handles --help, -h, and -- end-of-flags marker", () => {
    assert.equal(parseArgs(["--help"]).flags.help, true);
    assert.equal(parseArgs(["-h"]).flags.help, true);
    const parsed = parseArgs(["ticket", "--", "--not-a-flag"]);
    assert.equal(parsed.command, "ticket");
    assert.deepEqual(parsed.positionals, ["--not-a-flag"]);
  });

  it("handles trailing boolean flag and empty argv", () => {
    assert.deepEqual(parseArgs([]), { command: null, positionals: [], flags: {} });
    const parsed = parseArgs(["sla-alerts", "--pretty"]);
    assert.equal(parsed.command, "sla-alerts");
    assert.equal(parsed.flags.pretty, true);
  });
});

describe("help and env validation", () => {
  it("prints help without requiring NOC_BASE_URL or NOC_USER_TOKEN", async () => {
    const io = createBuffers();
    const { fetchImpl, calls } = createMockFetch(() => jsonResponse({}));
    const code = await runCli(["help"], { env: {}, fetchImpl, stdout: io.stdout, stderr: io.stderr });
    assert.equal(code, 0);
    assert.equal(calls.length, 0);
    assert.match(io.out, /NOC_BASE_URL/);
    assert.match(io.out, /NOC_USER_TOKEN/);
    assert.match(io.out, /workflow-complete/);
    assert.equal(io.err, "");
  });

  it("fails loudly when NOC_BASE_URL is missing or invalid", async () => {
    const io1 = createBuffers();
    const code1 = await runCli(["sla-alerts"], {
      env: { NOC_USER_TOKEN: TEST_TOKEN },
      fetchImpl: createMockFetch(() => jsonResponse({})).fetchImpl,
      stdout: io1.stdout,
      stderr: io1.stderr,
    });
    assert.notEqual(code1, 0);
    assert.match(io1.err, /NOC_BASE_URL/);
    assert.doesNotMatch(io1.err, new RegExp(TEST_TOKEN));

    const io2 = createBuffers();
    const code2 = await runCli(["sla-alerts"], {
      env: { NOC_BASE_URL: "ftp://noc.example.test", NOC_USER_TOKEN: TEST_TOKEN },
      fetchImpl: createMockFetch(() => jsonResponse({})).fetchImpl,
      stdout: io2.stdout,
      stderr: io2.stderr,
    });
    assert.notEqual(code2, 0);
    assert.match(io2.err, /NOC_BASE_URL/);
  });

  it("fails loudly when NOC_USER_TOKEN is missing or blank", async () => {
    const io = createBuffers();
    const code = await runCli(["sla-alerts"], {
      env: { NOC_BASE_URL: "https://noc.example.test", NOC_USER_TOKEN: "   " },
      fetchImpl: createMockFetch(() => jsonResponse({})).fetchImpl,
      stdout: io.stdout,
      stderr: io.stderr,
    });
    assert.notEqual(code, 0);
    assert.match(io.err, /NOC_USER_TOKEN/);
  });

  it("rejects plaintext http:// for non-loopback hosts unless --allow-insecure-http is passed", async () => {
    const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ count: 0, tickets: [] }));

    const ioBlocked = createBuffers();
    const blocked = await runCli(["sla-alerts"], {
      env: { NOC_BASE_URL: "http://noc.example.test", NOC_USER_TOKEN: TEST_TOKEN },
      fetchImpl,
      stdout: ioBlocked.stdout,
      stderr: ioBlocked.stderr,
    });
    assert.equal(blocked, 1);
    assert.match(ioBlocked.err, /https/i);
    assert.equal(calls.length, 0);

    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      const ioLoopback = createBuffers();
      const ok = await runCli(["sla-alerts"], {
        env: { NOC_BASE_URL: `http://${host}:3000`, NOC_USER_TOKEN: TEST_TOKEN },
        fetchImpl,
        stdout: ioLoopback.stdout,
        stderr: ioLoopback.stderr,
      });
      assert.equal(ok, 0, `expected loopback ${host} to allow http://`);
    }

    const ioOverride = createBuffers();
    const allowed = await runCli(["sla-alerts", "--allow-insecure-http"], {
      env: { NOC_BASE_URL: "http://noc.example.test", NOC_USER_TOKEN: TEST_TOKEN },
      fetchImpl,
      stdout: ioOverride.stdout,
      stderr: ioOverride.stderr,
    });
    assert.equal(allowed, 0);
    assert.equal(calls.length, 4);
  });
});

describe("read commands and headers", () => {
  it("strips trailing slashes, sends Bearer PAT + Accept JSON, and queries SLA report", async () => {
    const payload = {
      letter: { customer: "PT Maju", periodLabel: "Desember 2026", slaTarget: 99.5 },
      summary: {
        totalTickets: 12,
        resolvedTickets: 11,
        slaBreaches: 1,
        slaComplianceRate: "91.7",
        uptimePercentage: "99.910",
        totalDowntimeHours: "0.65",
        outageCount: 1,
      },
    };
    const { fetchImpl, calls } = createMockFetch(() => jsonResponse(payload));
    const io = createBuffers();

    const code = await runCli(
      ["sla", "--startDate", "2026-12-01", "--endDate", "2026-12-31", "--customer", "PT Maju"],
      { env: BASE_ENV, fetchImpl, stdout: io.stdout, stderr: io.stderr }
    );

    assert.equal(code, 0);
    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].url,
      "https://noc.example.test/api/reports/sla?startDate=2026-12-01&endDate=2026-12-31&customer=PT+Maju"
    );
    assert.equal(calls[0].headers.Authorization, `Bearer ${TEST_TOKEN}`);
    assert.equal(calls[0].headers.Accept, "application/json");
    assert.deepEqual(JSON.parse(io.out), payload);
    assert.doesNotMatch(io.out, new RegExp(TEST_TOKEN));
    assert.doesNotMatch(io.err, new RegExp(TEST_TOKEN));
  });

  it("formats --pretty output for SLA report and SLA alerts", async () => {
    const { fetchImpl: slaFetch } = createMockFetch(() =>
      jsonResponse({
        letter: { customer: "Semua pelanggan", periodLabel: "Desember 2026", slaTarget: 99.5 },
        summary: {
          totalTickets: 5,
          resolvedTickets: 5,
          slaBreaches: 0,
          slaComplianceRate: "100.0",
          uptimePercentage: "99.999",
          totalDowntimeHours: "0.00",
          outageCount: 0,
        },
      })
    );
    const io1 = createBuffers();
    const code1 = await runCli(["sla", "--pretty"], { env: BASE_ENV, fetchImpl: slaFetch, stdout: io1.stdout, stderr: io1.stderr });
    assert.equal(code1, 0);
    assert.match(io1.out, /Desember 2026/);
    assert.match(io1.out, /99\.999%/);

    const { fetchImpl: alertFetch } = createMockFetch(() =>
      jsonResponse({
        triggerAlarm: true,
        count: 1,
        tickets: [{ id: 42, trackingId: "HSK-AA11-BB22", title: "Link down", nextSlaDeadline: "2026-12-29T13:30:00Z" }],
      })
    );
    const io2 = createBuffers();
    const code2 = await runCli(["sla-alerts", "--pretty"], { env: BASE_ENV, fetchImpl: alertFetch, stdout: io2.stdout, stderr: io2.stderr });
    assert.equal(code2, 0);
    assert.match(io2.out, /HSK-AA11-BB22/);
    assert.match(io2.out, /#42/);
  });

  it("passes verified outage report filters", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({
        summary: { tickets: 1, customers: 1, ongoing: 0, longestMinutes: 90, invalidDowntime: 0 },
        rows: [{ dbId: 10, trackingId: "HSK-OUT1-0001", customer: "PT Jaya", services: "CID-01", downtimeMinutes: 90, ongoing: false, status: "Resolved" }],
      })
    );
    const io = createBuffers();
    const code = await runCli(
      [
        "outages",
        "--startDate", "2026-12-01",
        "--endDate", "2026-12-29",
        "--durationOperator", "gte",
        "--durationHours", "1",
        "--outageStatus", "finished",
        "--customer", "PT Jaya",
        "--cid", "CID-01",
        "--cause", "FO Cut",
        "--symptom", "Down",
        "--search", "HSK-OUT1",
        "--pretty",
      ],
      { env: BASE_ENV, fetchImpl, stdout: io.stdout, stderr: io.stderr }
    );
    assert.equal(code, 0);
    const u = new URL(calls[0].url);
    assert.equal(u.pathname, "/api/reports/outages");
    assert.equal(u.searchParams.get("durationOperator"), "gte");
    assert.equal(u.searchParams.get("durationHours"), "1");
    assert.equal(u.searchParams.get("outageStatus"), "finished");
    assert.equal(u.searchParams.get("cid"), "CID-01");
    assert.equal(u.searchParams.get("cause"), "FO Cut");
    assert.equal(u.searchParams.get("symptom"), "Down");
    assert.equal(u.searchParams.get("search"), "HSK-OUT1");
    assert.match(io.out, /HSK-OUT1-0001/);
  });

  it("passes verified live-ops query params", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse([
        { id: 7, trackingId: "HSK-LIVE-0007", status: "Open", priority: "High", title: "BGP flap", assignee: { name: "Dina" } },
      ])
    );
    const io = createBuffers();
    const code = await runCli(
      ["live-ops", "--scope", "all", "--workType", "ServiceWork", "--date", "week", "--category", "BOD", "--status", "Open,In Progress", "--pretty"],
      { env: BASE_ENV, fetchImpl, stdout: io.stdout, stderr: io.stderr }
    );
    assert.equal(code, 0);
    const u = new URL(calls[0].url);
    assert.equal(u.pathname, "/api/dashboard/live-ops");
    assert.equal(u.searchParams.get("scope"), "all");
    assert.equal(u.searchParams.get("workType"), "ServiceWork");
    assert.equal(u.searchParams.get("date"), "week");
    assert.equal(u.searchParams.get("category"), "BOD");
    assert.equal(u.searchParams.get("status"), "Open,In Progress");
    assert.match(io.out, /HSK-LIVE-0007/);
  });

  it("lists tickets via GET /api/tickets with verified filters", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({
        tickets: [{ id: 15, trackingId: "HSK-SW01-0015", status: "In Progress", priority: "Medium", workType: "ServiceWork", title: "Aktivasi EWO2", assignee: { name: "Dina" } }],
        pagination: { total: 1, limit: 10, offset: 0, hasMore: false },
      })
    );
    const io = createBuffers();
    const code = await runCli(
      ["tickets", "--q", "EWO2", "--status", "Open,In Progress", "--priority", "High,Medium", "--workType", "ServiceWork", "--serviceWorkTypeId", "3", "--departmentId", "2", "--assigneeId", "none", "--limit", "10", "--offset", "0", "--pretty"],
      { env: BASE_ENV, fetchImpl, stdout: io.stdout, stderr: io.stderr }
    );
    assert.equal(code, 0);
    const u = new URL(calls[0].url);
    assert.equal(u.pathname, "/api/tickets");
    assert.equal(u.searchParams.get("q"), "EWO2");
    assert.equal(u.searchParams.get("status"), "Open,In Progress");
    assert.equal(u.searchParams.get("priority"), "High,Medium");
    assert.equal(u.searchParams.get("workType"), "ServiceWork");
    assert.equal(u.searchParams.get("serviceWorkTypeId"), "3");
    assert.equal(u.searchParams.get("departmentId"), "2");
    assert.equal(u.searchParams.get("assigneeId"), "none");
    assert.equal(u.searchParams.get("limit"), "10");
    assert.equal(u.searchParams.get("offset"), "0");
    assert.match(io.out, /HSK-SW01-0015/);
  });

  it("fetches ticket detail directly by trackingId or numeric id", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({
        id: 88,
        trackingId: "HSK-EWO2-0088",
        title: "Upgrade 100Mbps",
        status: "Open",
        priority: "Medium",
        workType: "ServiceWork",
        services: [{ id: 5, cid: "CID-9988", name: "Dedicated Internet", customer: { name: "PT Contoh" } }],
        workflowPhases: [{ id: 101, ordinal: 0, state: "Active", definition: { label: "Provisioning" } }],
        notes: [],
        comments: [],
      })
    );
    const io = createBuffers();
    const code = await runCli(["ticket", "HSK-EWO2-0088", "--pretty"], {
      env: BASE_ENV,
      fetchImpl,
      stdout: io.stdout,
      stderr: io.stderr,
    });
    assert.equal(code, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://noc.example.test/api/tickets/HSK-EWO2-0088");
    assert.match(io.out, /HSK-EWO2-0088/);
    assert.match(io.out, /CID-9988/);
    assert.match(io.out, /Provisioning/);
  });

  it("auto-routes assets between /api/assets/services and /api/assets/portfolio", async () => {
    const { fetchImpl, calls } = createMockFetch((req) => {
      if (req.url.includes("/api/assets/services")) {
        return jsonResponse([{ id: 1, cid: "CID-1", name: "Metro-E", status: "Active", customer: { name: "PT A" } }]);
      }
      return jsonResponse({
        details: [{ id: 2, cid: "CID-2", name: "DIA", status: "Active", customerName: "PT B" }],
        detailCount: 1,
        page: 1,
        pageCount: 1,
      });
    });

    const io1 = createBuffers();
    const c1 = await runCli(["assets", "--customerId", "12", "--pretty"], { env: BASE_ENV, fetchImpl, stdout: io1.stdout, stderr: io1.stderr });
    assert.equal(c1, 0);
    assert.equal(calls[0].url, "https://noc.example.test/api/assets/services?customerId=12");
    assert.match(io1.out, /CID-1/);

    const io2 = createBuffers();
    const c2 = await runCli(["assets", "--cid", "CID-2", "--status", "Active", "--company", "SVX", "--page", "1", "--pretty"], { env: BASE_ENV, fetchImpl, stdout: io2.stdout, stderr: io2.stderr });
    assert.equal(c2, 0);
    const u2 = new URL(calls[1].url);
    assert.equal(u2.pathname, "/api/assets/portfolio");
    assert.equal(u2.searchParams.get("q"), "CID-2");
    assert.equal(u2.searchParams.get("status"), "Active");
    assert.equal(u2.searchParams.get("company"), "SVX");
    assert.equal(u2.searchParams.get("page"), "1");
    assert.match(io2.out, /CID-2/);
  });
});

describe("trackingId resolution and mutation commands", () => {
  it("resolves trackingId to numeric id before posting comment, and skips lookup for numeric id", async () => {
    const { fetchImpl, calls } = createMockFetch((req) => {
      if (req.method === "GET") return jsonResponse({ id: 77, trackingId: "HSK-RESV-0077" });
      return jsonResponse({ id: 501, ticketId: 77, isPublic: false, text: "Internal update" }, 201);
    });

    const io1 = createBuffers();
    const c1 = await runCli(["comment", "HSK-RESV-0077", "--text", "Internal update", "--internal"], {
      env: BASE_ENV,
      fetchImpl,
      stdout: io1.stdout,
      stderr: io1.stderr,
    });
    assert.equal(c1, 0);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].method, "GET");
    assert.equal(calls[0].url, "https://noc.example.test/api/tickets/HSK-RESV-0077");
    assert.equal(calls[1].method, "POST");
    assert.equal(calls[1].url, "https://noc.example.test/api/tickets/77/comments");
    assert.deepEqual(JSON.parse(calls[1].body), { text: "Internal update", isPublic: false });

    const io2 = createBuffers();
    const c2 = await runCli(["comment", "77", "--text", "Public update", "--public"], {
      env: BASE_ENV,
      fetchImpl,
      stdout: io2.stdout,
      stderr: io2.stderr,
    });
    assert.equal(c2, 0);
    assert.equal(calls.length, 3);
    assert.equal(calls[2].url, "https://noc.example.test/api/tickets/77/comments");
    assert.deepEqual(JSON.parse(calls[2].body), { text: "Public update", isPublic: true });
  });

  it("rejects conflicting or missing --public/--internal flags on comment", async () => {
    const ioConflict = createBuffers();
    const codeConflict = await runCli(["comment", "77", "--text", "hi", "--public", "--internal"], {
      env: BASE_ENV,
      fetchImpl: createMockFetch(() => jsonResponse({})).fetchImpl,
      stdout: ioConflict.stdout,
      stderr: ioConflict.stderr,
    });
    assert.equal(codeConflict, 2);
    assert.match(ioConflict.err, /public.*internal/i);

    const ioMissing = createBuffers();
    const codeMissing = await runCli(["comment", "77", "--text", "hi"], {
      env: BASE_ENV,
      fetchImpl: createMockFetch(() => jsonResponse({})).fetchImpl,
      stdout: ioMissing.stdout,
      stderr: ioMissing.stderr,
    });
    assert.equal(codeMissing, 2);
    assert.match(ioMissing.err, /--public.*--internal/i);
  });

  it("supports note, sla-follow-up, and snooze with trackingId resolution", async () => {
    const { fetchImpl, calls } = createMockFetch((req) => {
      if (req.method === "GET") return jsonResponse({ id: 55, trackingId: "HSK-NOTE-0055" });
      if (req.url.endsWith("/notes")) return jsonResponse({ id: 9, noteType: "follow_up", content: "Ping vendor" }, 201);
      if (req.url.endsWith("/sla-follow-up")) return jsonResponse({ id: 55, slaBreaches: 2, nextSlaDeadline: "2026-12-29T14:00:00Z" });
      return jsonResponse({ success: true, nextSlaDeadline: "2026-12-29T14:30:00Z" });
    });

    const io1 = createBuffers();
    assert.equal(
      await runCli(["note", "HSK-NOTE-0055", "--text", "Ping vendor", "--type", "follow_up"], {
        env: BASE_ENV, fetchImpl, stdout: io1.stdout, stderr: io1.stderr,
      }),
      0
    );
    assert.equal(calls[1].url, "https://noc.example.test/api/tickets/55/notes");
    assert.deepEqual(JSON.parse(calls[1].body), { content: "Ping vendor", noteType: "follow_up" });

    const io2 = createBuffers();
    assert.equal(
      await runCli(["sla-follow-up", "55"], { env: BASE_ENV, fetchImpl, stdout: io2.stdout, stderr: io2.stderr }),
      0
    );
    assert.equal(calls[2].url, "https://noc.example.test/api/tickets/55/sla-follow-up");

    const io3 = createBuffers();
    assert.equal(
      await runCli(["snooze", "55", "--minutes", "30"], { env: BASE_ENV, fetchImpl, stdout: io3.stdout, stderr: io3.stderr }),
      0
    );
    assert.equal(calls[3].url, "https://noc.example.test/api/tickets/55/sla/snooze");
    assert.deepEqual(JSON.parse(calls[3].body), { minutes: 30 });

    const io4 = createBuffers();
    assert.equal(
      await runCli(["snooze", "55"], { env: BASE_ENV, fetchImpl, stdout: io4.stdout, stderr: io4.stderr }),
      0
    );
    assert.deepEqual(JSON.parse(calls[4].body), {});
  });

  it("supports workflow GET and workflow-complete POST (with auto idempotencyKey and override validation)", async () => {
    const { fetchImpl, calls } = createMockFetch((req) => {
      if (req.url.endsWith("/api/tickets/HSK-WF-0010")) return jsonResponse({ id: 10, trackingId: "HSK-WF-0010" });
      if (req.method === "GET") return jsonResponse([{ id: 301, ordinal: 0, state: "Active", definition: { key: "prov", label: "Provisioning" } }]);
      return jsonResponse({ id: 301, state: "Completed" });
    });

    const io1 = createBuffers();
    assert.equal(
      await runCli(["workflow", "HSK-WF-0010", "--pretty"], { env: BASE_ENV, fetchImpl, stdout: io1.stdout, stderr: io1.stderr }),
      0
    );
    assert.equal(calls[1].url, "https://noc.example.test/api/tickets/10/workflow");
    assert.match(io1.out, /Provisioning/);

    const io2 = createBuffers();
    assert.equal(
      await runCli(["workflow-complete", "10", "--executionId", "301", "--evidence", "Port up 1Gbps"], {
        env: BASE_ENV, fetchImpl, stdout: io2.stdout, stderr: io2.stderr,
      }),
      0
    );
    const body2 = JSON.parse(calls[2].body);
    assert.equal(body2.executionId, 301);
    assert.equal(body2.evidence, "Port up 1Gbps");
    assert.ok(typeof body2.idempotencyKey === "string" && body2.idempotencyKey.length >= 8 && body2.idempotencyKey.length <= 120);

    const io3 = createBuffers();
    assert.notEqual(
      await runCli(["workflow-complete", "10", "--executionId", "301", "--evidence", "Done", "--overrideCategoryId", "4"], {
        env: BASE_ENV, fetchImpl, stdout: io3.stdout, stderr: io3.stderr,
      }),
      0
    );
    assert.match(io3.err, /reason/i);

    const io4 = createBuffers();
    assert.notEqual(
      await runCli(["workflow-complete", "10", "--executionId", "301", "--evidence", "Done", "--idempotencyKey", "short"], {
        env: BASE_ENV, fetchImpl, stdout: io4.stdout, stderr: io4.stderr,
      }),
      0
    );
    assert.match(io4.err, /idempotencyKey/i);
  });

  it("supports resolve PATCH with default status and --json ServiceWork payload", async () => {
    const { fetchImpl, calls } = createMockFetch((req) => {
      if (req.method === "GET") return jsonResponse({ id: 91, trackingId: "HSK-SW-0091" });
      return jsonResponse({ id: 91, trackingId: "HSK-SW-0091", status: "Resolved" });
    });

    const io = createBuffers();
    const payload = {
      completion: { finishedAt: "2026-12-29T13:00:00+07:00", evidence: "Speedtest 100Mbps OK" },
      serviceChange: { operation: "Upgrade" },
    };
    const code = await runCli(
      ["resolve", "HSK-SW-0091", "--json", JSON.stringify(payload), "--pretty"],
      { env: BASE_ENV, fetchImpl, stdout: io.stdout, stderr: io.stderr }
    );
    assert.equal(code, 0);
    assert.equal(calls[1].method, "PATCH");
    assert.equal(calls[1].url, "https://noc.example.test/api/tickets/91");
    assert.deepEqual(JSON.parse(calls[1].body), { ...payload, status: "Resolved" });
    assert.match(io.out, /Resolved/);

    const ioBad = createBuffers();
    const badCode = await runCli(["resolve", "91", "--json", "[1,2,3]"], {
      env: BASE_ENV, fetchImpl, stdout: ioBad.stdout, stderr: ioBad.stderr,
    });
    assert.notEqual(badCode, 0);
    assert.match(ioBad.err, /JSON object/i);
  });
});

describe("error handling and no-secret-leakage", () => {
  it("scrubs raw and URL-encoded token from HTTP error responses and thrown network errors", async () => {
    const encoded = encodeURIComponent(TEST_TOKEN);
    const { fetchImpl: errFetch } = createMockFetch(() =>
      jsonResponse({ error: `Unauthorized bearer ${TEST_TOKEN} / ${encoded}` }, 401)
    );
    const io1 = createBuffers();
    const c1 = await runCli(["sla-alerts"], { env: BASE_ENV, fetchImpl: errFetch, stdout: io1.stdout, stderr: io1.stderr });
    assert.equal(c1, 1);
    assert.match(io1.err, /401/);
    assert.match(io1.err, /\[REDACTED\]/);
    assert.doesNotMatch(io1.err, new RegExp(TEST_TOKEN));
    assert.doesNotMatch(io1.err, new RegExp(encoded));

    const { fetchImpl: netFetch } = createMockFetch(async () => {
      throw new Error(`network fail with token=${TEST_TOKEN}`);
    });
    const io2 = createBuffers();
    const c2 = await runCli(["sla-alerts"], { env: BASE_ENV, fetchImpl: netFetch, stdout: io2.stdout, stderr: io2.stderr });
    assert.equal(c2, 1);
    assert.match(io2.err, /\[REDACTED\]/);
    assert.doesNotMatch(io2.err, new RegExp(TEST_TOKEN));
  });

  it("scrubs token even if a 200 JSON response echoes it", async () => {
    const { fetchImpl } = createMockFetch(() =>
      jsonResponse({ echo: `leaked ${TEST_TOKEN}` })
    );
    const io = createBuffers();
    const code = await runCli(["sla-alerts"], { env: BASE_ENV, fetchImpl, stdout: io.stdout, stderr: io.stderr });
    assert.equal(code, 0);
    assert.match(io.out, /\[REDACTED\]/);
    assert.doesNotMatch(io.out, new RegExp(TEST_TOKEN));
  });

  it("handles unknown command and missing required ticket ref", async () => {
    const io1 = createBuffers();
    assert.notEqual(
      await runCli(["nonexistent"], { env: BASE_ENV, fetchImpl: createMockFetch(() => jsonResponse({})).fetchImpl, stdout: io1.stdout, stderr: io1.stderr }),
      0
    );
    assert.match(io1.err, /nonexistent/);

    const io2 = createBuffers();
    assert.notEqual(
      await runCli(["ticket"], { env: BASE_ENV, fetchImpl: createMockFetch(() => jsonResponse({})).fetchImpl, stdout: io2.stdout, stderr: io2.stderr }),
      0
    );
    assert.match(io2.err, /trackingId|id/i);
  });

  it("runs cleanly as a standalone CLI process for --help", async () => {
    const { stdout, stderr } = await execFileAsync(process.execPath, [scriptPath, "--help"]);
    assert.match(stdout, /noc-api\.mjs/);
    assert.equal(stderr, "");
  });
});
