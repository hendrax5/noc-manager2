import { readdirSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOTS = ["lib", "scripts"];

function collectTests(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectTests(full));
    else if (entry.isFile() && entry.name.endsWith(".test.mjs")) results.push(full);
  }
  return results;
}

const files = ROOTS.flatMap(collectTests).sort();
if (files.length === 0) {
  console.error("No *.test.mjs files found.");
  process.exit(1);
}

const res = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(res.status ?? 1);
